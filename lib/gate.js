/**
 * freehand-like 工具门禁。
 *
 * 从预设加载器树中推导“基础工具”（文件读取/图片、jobs 控制、启用 skills 时的 skill、
 * 启用时 workspace-dependencies 提供的 load_workspace_dependencies），
 * 原生 shell 取顶层与当前 preset 作用域内实际注册的工具名（按作用域链合并），
 * 再额外允许 MCP 按需加载器。通过 agent.ctx.tools.restrict 限制每个 agent 可见工具，
 * 并在工具变更时刷新，防止插件或 MCP 偷偷暴露未授权工具。
 */

import { createPresetScope } from './preset-agents.js'
import { getShellToolNamesForScope } from './shell-registry.js'
import { mcpServerName, readMcpPolicy, readServerModes } from './mcp-modes.js'

export const name = 'freehand-like-gate'

// 默认只放行形如 mcp__<server>__load_tools 的按需加载工具。
export const DEFAULT_LOADER_PATTERN = '^mcp__[A-Za-z0-9_-]+__load_tools$'

// 需要从加载器树里识别的工具插件名。
export const TOOL_FS_PLUGIN = '@deepseek-ai/dsh-tool-fs'
export const TOOL_JOBS_PLUGIN = '@deepseek-ai/dsh-tool-jobs'
export const TOOL_SKILLS_PLUGIN = 'dsh-preset-freehand-like/skills'
export const SKILL_TOOL_NAME = 'skill'
// workspace-dependencies 插件只注册这一个工具；这里按包名识别并放行。
export const TOOL_WORKSPACE_DEPENDENCIES_PLUGIN = '@deepseek-ai/dsh-tool-workspace-dependencies'
export const WORKSPACE_DEPENDENCIES_TOOL_NAME = 'load_workspace_dependencies'
// 只读运行时 API 检视（cordis_inspect）：仅 PTC 模式挂载并放行。
export const TOOL_CORDIS_PLUGIN = '@deepseek-ai/dsh-tool-cordis'
export const CORDIS_INSPECT_TOOL_NAME = 'cordis_inspect'

// 原生模式（非 PTC）即使预设树里出现这些工具也不放行。
export const NATIVE_BLOCKED_TOOLS = Object.freeze([
  SKILL_TOOL_NAME,
  WORKSPACE_DEPENDENCIES_TOOL_NAME,
  CORDIS_INSPECT_TOOL_NAME,
])

// 后台任务控制工具。
export const JOB_CONTROL_TOOLS = Object.freeze(['job_output', 'job_list', 'job_kill'])

/** 某个工具是否对该模式（PTC / 原生）放行；原生挡掉 NATIVE_BLOCKED_TOOLS。 */
export function isToolAllowedInMode(toolName, ptc) {
  return ptc === true || !NATIVE_BLOCKED_TOOLS.includes(toolName)
}

// 非布尔值（缺失、配置包装对象、未知类型）一律回退 false，门禁失败时关闭。
function switchValue(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback
}

/**
 * 根据 @deepseek-ai/dsh-tool-fs 的配置推导它实际暴露的工具名。
 */
export function toolFsToolNames(config) {
  const value = config !== null && typeof config === 'object' ? config : {}
  const read = switchValue(value.read)
  const readImage = switchValue(value.readImage)
  const write = switchValue(value.write)
  const edit = switchValue(value.edit)
  const applyPatch = value.applyPatch === undefined ? edit : switchValue(value.applyPatch)
  const names = []
  if (read) names.push('read')
  if (readImage) names.push('read_image')
  if (write) names.push('write')
  if (edit) names.push('edit')
  if (applyPatch) names.push('apply_patch')
  return names
}

function entryDisabled(entry) {
  try {
    return entry?.disabled === true
  } catch {

    return true
  }
}

/**
 * 遍历预设加载器树，收集当前启用且属于白名单插件的基础工具。
 */
export function deriveBaseToolsFromTree(tree) {
  const allowed = new Set()
  if (tree === undefined || tree === null || typeof tree.entries !== 'function') return allowed
  for (const entry of tree.entries()) {
    const options = entry?.options
    if (options === undefined || options.group === true) continue
    if (entryDisabled(entry)) continue
    if (options.name === TOOL_FS_PLUGIN) {
      const config = entry.fiber?.effectiveConfig ?? options.config
      for (const toolName of toolFsToolNames(config)) allowed.add(toolName)
      continue
    }
    if (options.name === TOOL_JOBS_PLUGIN) {
      for (const toolName of JOB_CONTROL_TOOLS) allowed.add(toolName)
    }
    if (options.name === TOOL_SKILLS_PLUGIN) {
      const config = entry.fiber?.effectiveConfig ?? options.config
      if (config?.enabled !== false) allowed.add(SKILL_TOOL_NAME)
    }
    if (options.name === TOOL_WORKSPACE_DEPENDENCIES_PLUGIN) {
      allowed.add(WORKSPACE_DEPENDENCIES_TOOL_NAME)
    }
    if (options.name === TOOL_CORDIS_PLUGIN) {
      allowed.add(CORDIS_INSPECT_TOOL_NAME)
    }
  }
  return allowed
}

// 校验并规范化 gate 配置。
function validateConfig(config) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('freehand-like/gate: config must be an object')
  }
  if (config.allowLoadTools !== undefined && typeof config.allowLoadTools !== 'boolean') {
    throw new TypeError('freehand-like/gate: allowLoadTools must be a boolean')
  }
  if (config.loaderPattern !== undefined && typeof config.loaderPattern !== 'string') {
    throw new TypeError('freehand-like/gate: loaderPattern must be a string')
  }
  const source = config.loaderPattern ?? DEFAULT_LOADER_PATTERN
  let loaderPattern
  try {
    loaderPattern = new RegExp(source)
  } catch (error) {
    throw new TypeError(`freehand-like/gate: invalid loaderPattern ${JSON.stringify(source)}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return {
    allowLoadTools: config.allowLoadTools !== false,
    loaderPattern,
  }
}

/**
 * 插件入口：监听 agent 生命周期与工具变更，对每个受管 agent 施加工具限制。
 */
export function apply(ctx, config = {}) {
  const options = validateConfig(config)

  // 受管 agent -> 当前限制句柄；presetAgents 用来判断 agent 是否属于本预设作用域。
  const agents = new Map()
  const presetAgents = createPresetScope(ctx)
  const gateEntry = ctx.fiber?.entry
  const gateTree = gateEntry?.parent?.tree
  let warnedMissingTree = false
  let warnedNamesUnavailable = false
  let refreshing = false
  let pluginDisposed = false

  const warnNamesUnavailable = (reason) => {
    if (warnedNamesUnavailable) return
    warnedNamesUnavailable = true
    ctx.logger?.warn?.(
      'freehand-like/gate: tools.names() unavailable (' + reason
      + '); falling back to base/shell tools; dynamically loaded MCP tools may be blocked',
    )
  }

  // 读取“可被 restrict() 限制的工具名集合”；0.4.1 里它是 TS private 方法，运行时仍存在。
  // 拿不到时只告警一次并返回 undefined，由调用方走保守兜底。
  const readRestrictable = (tools, agent) => {
    if (tools === null || tools === undefined || typeof tools.names !== 'function') {
      warnNamesUnavailable('not a function')
      return undefined
    }
    try {
      const info = tools.names(agent)
      if (info?.restrictable !== undefined) return info.restrictable
      warnNamesUnavailable('missing restrictable')
      return undefined
    } catch (error) {
      warnNamesUnavailable(error instanceof Error ? error.message : String(error))
      return undefined
    }
  }

  // 释放一次工具限制；即使卸载过程中出错也只记录警告。
  const disposeRestriction = (state) => {
    const dispose = state.dispose
    state.dispose = undefined
    if (dispose === undefined) return
    try {
      dispose()
    } catch (error) {
      if (!pluginDisposed) {
        ctx.logger?.warn?.(`freehand-like/gate: failed to release tool restriction: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  // 摘掉归属于单个 agent 的跨模式归属守卫。
  const disposeGuard = (state) => {
    const dispose = state.disposeGuard
    state.disposeGuard = undefined
    if (dispose === undefined) return
    try {
      dispose()
    } catch (error) {
      if (!pluginDisposed) {
        ctx.logger?.warn?.(`freehand-like/gate: failed to detach ownership guard: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  // 同时撤销限制和守卫，并移出受管集合。
  // deferGuard=true 用于从 agent/status 回调里释放，避免在事件派发中 splice 监听数组。
  const releaseAgent = (agent, state, deferGuard = false) => {
    if (state.disposed) return
    state.disposed = true
    if (agents.get(agent) === state) agents.delete(agent)
    disposeRestriction(state)
    if (!deferGuard) {
      disposeGuard(state)
      return
    }
    const dispose = state.disposeGuard
    state.disposeGuard = undefined
    if (dispose !== undefined) {
      queueMicrotask(() => {
        try {
          dispose()
        } catch (error) {
          if (!pluginDisposed) {
            ctx.logger?.warn?.(`freehand-like/gate: failed to detach ownership guard: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      })
    }
  }

  // 守卫只认 preset 归属：agent 离开本 preset 后，下一次 agent/status
  // 在 ToolStep.capture 之前同步撤销工具限制，并随后摘掉守卫本身。
  const ensureGuard = (agent, state) => {
    if (state.disposed || state.disposeGuard !== undefined) return
    state.disposeGuard = agent.ctx.on('agent/status', () => {
      if (state.disposed || presetAgents.isOwned(agent)) return
      releaseAgent(agent, state, true)
    })
  }

  // 每次重新从加载器树计算基础工具，保证配置热更新后生效。
  const baseAllowed = () => {
    if (gateTree === undefined) {
      if (!warnedMissingTree) {
        warnedMissingTree = true
        ctx.logger?.warn?.('freehand-like/gate: preset loader tree unavailable; base tool policy is empty')
      }
      return new Set()
    }
    return deriveBaseToolsFromTree(gateTree)
  }

  // 列出该 agent 的底层可限制工具名。
  //
  // 原生根下 getAll() 直接返回全部可见工具；PTC 根下 getAll() 只返回
  // 保留入口 run_code，底层工具名要从 tools.names(agent).restrictable
  // 读取。这里只取名字，不改变限制机制：真正的过滤仍由 tools.restrict()
  // 施加，PTC 绑定在每次解析时读取过滤后的注册项。
  const candidateNames = (agent) => {
    const tools = agent.ctx.tools
    const visible = tools.getAll(agent)
    const names = []
    let ptcRoot = false
    for (const definition of visible) {
      const toolName = typeof definition?.name === 'string' ? definition.name : undefined
      if (toolName === undefined) continue
      names.push(toolName)
      if (toolName === 'run_code') ptcRoot = true
    }
    if (!ptcRoot) return { names, ptc: false }

    // tools.names() 是 dsh-tools 的内部方法；拿不到时退回保守的已知项。
    const restrictable = readRestrictable(tools, agent)
    if (restrictable !== undefined) return { names: [...restrictable], ptc: true }
    return { names: [], ptc: true }
  }

  // 计算该 agent 可见且被允许的工具名：基础工具 + 本预设 shell 名 +
  // MCP 工具（按设置页开关放行 eager / on-demand；eager 默认放行，on-demand 默认放行）。
  const allowedNames = (agent) => {

    const base = baseAllowed()
    // 只看本 preset 作用域链（含顶层），其他 preset 的 scope 不在链上。
    const shellTools = getShellToolNamesForScope(presetAgents.ownScope)
    const { names: candidates, ptc } = candidateNames(agent)
    // allow 只能列继承层（restrictable）的名字；agent 自己 scope 里的工具（如按需加载出的 MCP 工具）
    // 本来就不受限制，放进 allow 会让 tools.restrict() 因未知名字抛错、旧限制已释放导致门禁失效。
    const restrictableInfo = readRestrictable(agent.ctx.tools, agent)
    const restrictable = restrictableInfo !== undefined && typeof restrictableInfo.has === 'function'
      ? restrictableInfo
      : undefined
    // 从配置读每台服务器是 eager 还是 on-demand；配置里没有的服务器，
    // 再用“有没有加载器工具”兜底（mcp-client 只为 on-demand 服务器注册加载器）。
    const policy = readMcpPolicy(ctx)
    const serverModes = readServerModes(ctx)
    const onDemandServers = new Set()
    const eagerServers = new Set()
    if (options.allowLoadTools) {
      for (const [serverName, mode] of serverModes) {
        if (mode === 'on-demand') onDemandServers.add(serverName)
        else eagerServers.add(serverName)
      }
      for (const toolName of candidates) {
        if (!options.loaderPattern.test(toolName)) continue
        const serverName = mcpServerName(toolName)
        if (serverName !== undefined && !serverModes.has(serverName)) onDemandServers.add(serverName)
      }
      for (const toolName of candidates) {
        const serverName = mcpServerName(toolName)
        if (serverName === undefined || serverModes.has(serverName) || onDemandServers.has(serverName)) continue
        eagerServers.add(serverName)
      }
      if (!policy.allowEager) eagerServers.clear()
      if (!policy.allowOnDemand) onDemandServers.clear()
    }
    const allowed = []
    const seen = new Set()
    for (const toolName of candidates) {
      if (seen.has(toolName)) continue
      // 原生（非 PTC）模式不提供 skill / load_workspace_dependencies / cordis_inspect。
      if (!isToolAllowedInMode(toolName, ptc)) continue
      const serverName = mcpServerName(toolName)
      const mcpAllowed = serverName !== undefined
        && (onDemandServers.has(serverName) || eagerServers.has(serverName))
      if (base.has(toolName) || shellTools.has(toolName) || mcpAllowed) {
        if (restrictable !== undefined && !restrictable.has(toolName)) continue
        seen.add(toolName)
        allowed.push(toolName)
      }
    }
    // 极旧运行时若无法列出底层名，至少保留已知的 base/shell 白名单项；
    // 后续正常情况下 tools.restrict 会校验这些名字是否真实存在。
    if (allowed.length === 0) {
      for (const toolName of [...base, ...shellTools]) {
        if (seen.has(toolName)) continue
        if (!isToolAllowedInMode(toolName, ptc)) continue
        // 0.4.1 公开了 getRegistration(name, scope)；能用时先确认真实存在，避免 restrict 报未知名字。
        if (typeof agent.ctx.tools.getRegistration === 'function'
          && agent.ctx.tools.getRegistration(toolName, agent) === undefined) continue
        seen.add(toolName)
        allowed.push(toolName)
      }
    }
    return allowed
  }

  // 对单个 agent 重建限制；tools.restrict 在工具变化时可能短暂失败，因此重试 3 次。
  const refreshOne = (agent, state) => {
    if (state.disposed || pluginDisposed) return
    if (!presetAgents.isOwned(agent)) {
      releaseAgent(agent, state)
      return
    }

    disposeRestriction(state)
    ensureGuard(agent, state)

    let lastError
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (state.disposed || pluginDisposed) return
      let allow
      try {
        allow = allowedNames(agent)
      } catch (error) {
        lastError = error
        continue
      }
      try {
        state.dispose = agent.ctx.tools.restrict({ allow })
        return
      } catch (error) {

        lastError = error
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error(`freehand-like/gate: failed to restrict tools: ${String(lastError)}`)
  }

  // 同步所有受管 agent：先剔除已销毁的，再重建其余 agent 的限制。
  const refreshAll = (strict) => {
    if (refreshing || pluginDisposed) return
    refreshing = true
    try {

      if (presetAgents.ownScope !== undefined) {
        const live = new Set(presetAgents.live())
        for (const [agent, state] of [...agents]) {
          if (!presetAgents.isOwned(agent) || !live.has(agent)) {
            releaseAgent(agent, state)
          }
        }
        for (const agent of live) {
          if (!presetAgents.isOwned(agent)) continue
          if (!agents.has(agent)) agents.set(agent, { disposed: false })
        }
      }

      for (const [agent, state] of [...agents]) {
        if (state.disposed) continue
        try {
          refreshOne(agent, state)
        } catch (error) {
          if (strict) throw error
          ctx.logger?.warn?.(`freehand-like/gate: tool refresh failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    } finally {
      refreshing = false
    }
  }

  // 新 agent 创建后立即加限制；失败则回滚并抛出，避免出现无门禁 agent。
  ctx.on('agent/created', ({ agent }) => {
    if (pluginDisposed) return
    if (!presetAgents.isOwned(agent)) return
    const state = { disposed: false }
    agents.set(agent, state)
    try {
      refreshAll(true)
    } catch (error) {
      releaseAgent(agent, state)
      throw error
    }
  })

  // 工具集合变化时刷新（非严格模式，单个失败不拖垮其他 agent）。
  ctx.on('tools/change', () => {
    refreshAll(false)
  })

  // preset 作用域的 agent/status：agent 回到本 preset 时，在工具捕获前补回门禁。
  // 其他 preset 的 agent 事件不会投递到这里。
  ctx.on('agent/status', ({ agent }) => {
    if (pluginDisposed || !presetAgents.isOwned(agent) || agents.has(agent)) return
    const state = { disposed: false }
    agents.set(agent, state)
    try {
      refreshOne(agent, state)
    } catch (error) {
      releaseAgent(agent, state)
      ctx.logger?.warn?.(`freehand-like/gate: tool refresh after preset re-entry failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  })

  // 设置页两个 MCP 放行开关变化后重算门禁。
  ctx.inject(['freehandLikeSettings'], (settingsCtx) => {
    const service = settingsCtx.freehandLikeSettings
    if (service === undefined || typeof service.subscribe !== 'function') return
    settingsCtx.effect(() => service.subscribe(() => {
      try {
        refreshAll(false)
      } catch (error) {
        ctx.logger?.warn?.(`freehand-like/gate: refresh after settings change failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }), 'freehand-like/gate.settings')
  })

  // agent 销毁时释放其限制句柄。
  ctx.on('agent/disposed', ({ agent }) => {
    const state = agents.get(agent)
    if (state === undefined) return
    releaseAgent(agent, state)
  })

  // 插件卸载时清理全部限制。
  ctx.effect(() => () => {
    pluginDisposed = true
    for (const [agent, state] of [...agents]) releaseAgent(agent, state)
    agents.clear()
  }, 'freehand-like/gate.cleanup')

  refreshAll(false)
}
