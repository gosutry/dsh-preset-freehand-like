/**
 * MCP 服务器加载模式（eager / on-demand）与放行策略的共享读取。
 *
 * 设置页两个开关存在 freehand-like-settings 行里（mcpAllowEager / mcpAllowOnDemand），
 * 这里统一读取；服务器模式来自 mcp-manager 的配置行。
 */

/** 从公开工具名 mcp__<server>__<tool> 里取服务器名；不是 MCP 工具时返回 undefined。 */
export function mcpServerName(toolName) {
  if (typeof toolName !== 'string') return undefined
  const match = /^mcp__([A-Za-z0-9_-]+)__/.exec(toolName)
  return match === null ? undefined : match[1]
}

// 配置里的 volatile 字段可能是带 get() 的包装对象；拆掉包装（最多两层）取实际值。
function unwrapValue(value) {
  try {
    let current = value
    for (let depth = 0; depth < 2; depth += 1) {
      if (current === null || current === undefined || typeof current !== 'object'
        || typeof current.get !== 'function') break
      current = current.get()
    }
    return current
  } catch {
    return undefined
  }
}

function serverModeOf(entry) {
  return unwrapValue(entry?.toolLoading) === 'on-demand' ? 'on-demand' : 'eager'
}

// 只有 on-demand 服务器会注册这个加载器工具；用于模式未知时的兜底判定。
const LOADER_TOOL_NAME = /^mcp__[A-Za-z0-9_-]+__load_tools$/

/**
 * 读取每台 MCP 服务器声明的加载模式（eager / on-demand）：以配置里的 toolLoading 为准。
 * 配置服务不可用时返回空表，由调用方用加载器工具兜底识别 on-demand 服务器。
 */
export function readServerModes(ctx) {
  const modes = new Map()
  // 1) 配置行：优先读 fiber 当前生效配置，再退回原始 options.config。
  try {
    const editor = ctx.get('configEditor')
    if (editor !== undefined && typeof editor.configuration === 'function') {
      for (const row of editor.configuration()) {
        const options = row?.entry?.options
        if (options === undefined || options === null) continue
        const config = unwrapValue(row?.entry?.fiber?.effectiveConfig)
          ?? unwrapValue(options.config)
        if (config === null || config === undefined || typeof config !== 'object') continue
        if (options.name === '@deepseek-ai/dsh-mcp-manager/server' || options.name === '@deepseek-ai/dsh-mcp-client') {
          const serverName = unwrapValue(config.serverName)
          if (typeof serverName !== 'string' || serverName.length === 0) continue
          modes.set(serverName, serverModeOf(config))
        } else if (options.name === '@deepseek-ai/dsh-mcp-manager') {
          const servers = unwrapValue(config.servers)
          if (servers === null || servers === undefined || typeof servers !== 'object') continue
          for (const [serverName, entry] of Object.entries(servers)) {
            modes.set(serverName, serverModeOf(unwrapValue(entry)))
          }
        }
      }
    }
  } catch (error) {
    ctx.logger?.warn?.(`freehand-like/mcp-modes: failed to read MCP server modes: ${error instanceof Error ? error.message : String(error)}`)
  }
  // 2) 运行时由插件用 ctx.mcpManager.register() 注册的服务器不在配置行里，从管理器补齐；
  //    与配置冲突时以配置为准。这是内部方法，缺失时由加载器工具名兜底。
  try {
    const manager = ctx.get('mcpManager')
    const entries = manager !== undefined && typeof manager.entries === 'function' ? manager.entries() : undefined
    if (entries !== null && typeof entries === 'object') {
      for (const [serverName, entry] of Object.entries(entries)) {
        if (modes.has(serverName)) continue
        modes.set(serverName, serverModeOf(unwrapValue(entry)))
      }
    }
  } catch {
    // 管理器不可用时忽略：配置行与加载器工具名仍可覆盖大部分服务器。
  }
  return modes
}

/** 读取设置页两个 MCP 放行开关，默认都开。 */
export function readMcpPolicy(ctx) {
  try {
    const service = typeof ctx.get === 'function' ? ctx.get('freehandLikeSettings') : ctx.freehandLikeSettings
    if (service !== undefined && typeof service.getMcpPolicy === 'function') {
      const policy = service.getMcpPolicy()
      return {
        allowEager: policy?.allowEager !== false,
        allowOnDemand: policy?.allowOnDemand !== false,
      }
    }
  } catch (error) {
    ctx.logger?.warn?.(`freehand-like/mcp-modes: failed to read MCP policy: ${error instanceof Error ? error.message : String(error)}`)
  }
  return { allowEager: true, allowOnDemand: true }
}

/**
 * 按当前开关与服务器模式生成一个“该工具是否可见”的判定函数。
 * 非 MCP 工具放行；模式未知时与 gate 兜底保持一致：加载器按 on-demand，其余工具按 eager。
 */
export function createMcpVisibilityFilter(ctx) {
  const modes = readServerModes(ctx)
  const policy = readMcpPolicy(ctx)
  return (toolName) => {
    const serverName = mcpServerName(toolName)
    if (serverName === undefined) return true
    const mode = modes.get(serverName)
    if (mode === 'eager') return policy.allowEager
    if (mode === 'on-demand') return policy.allowOnDemand
    return LOADER_TOOL_NAME.test(toolName) ? policy.allowOnDemand : policy.allowEager
  }
}
