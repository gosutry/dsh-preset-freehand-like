/**
 * 记录 shell 插件实际注册出来的工具名，并按作用域分组。
 *
 * DSH 的工具表由顶层（无作用域）注册和当前作用域链上的注册合并而成；
 * 同名时更近的作用域覆盖更远的。工具注册表本身不保存“工具来自哪个加载器
 * 条目”的来源信息，因此这里包装 tools.register：注册发生时从调用上下文取
 * fiber.inject，只记录依赖 shell/terminals 服务的条目实际注册出的 tool.name。
 * 顶层名单独保存，带作用域的注册按 scope key 保存；gate 与 output-log 再按
 * 当前 preset 的作用域链取并集，不按包名猜测，也不跨 preset。
 */

import { scopeChainOf, scopeOf } from '@deepseek-ai/dsh-scope'

const STATE_KEY = Symbol.for('dsh-preset-freehand-like.shell-registry')
const SHELL_SERVICES = Object.freeze(['shell', 'terminals'])

function createState() {
  return {
    // 顶层（scopeOf === undefined）实际注册名。
    toolNames: new Set(),
    // 作用域对象 -> 该作用域内实际注册的 shell 工具名。
    scopedToolNames: new WeakMap(),
    // DSH 的 ScopeKey 是对象；保留原始 Map 兜底极少数非对象 key。
    primitiveScopedToolNames: new Map(),
    entries: new Map(),
    wrappers: new WeakMap(),
    // 注册归属：owner -> 该 owner 注册过的工具名；section 名 -> 注册它的 owner 集合。
    ownerTools: new WeakMap(),
    sectionOwners: new Map(),
    sectionWrappers: new WeakMap(),
    sectionTexts: new Map(),
  }
}

function getState() {
  let state = globalThis[STATE_KEY]
  if (state === undefined || state === null || typeof state !== 'object') {
    state = createState()
    globalThis[STATE_KEY] = state
    return state
  }
  // 兼容热更新前旧版本留下的状态对象。
  if (!(state.toolNames instanceof Set)) state.toolNames = new Set()
  if (!(state.scopedToolNames instanceof WeakMap)) state.scopedToolNames = new WeakMap()
  if (!(state.primitiveScopedToolNames instanceof Map)) state.primitiveScopedToolNames = new Map()
  if (!(state.entries instanceof Map)) state.entries = new Map()
  if (!(state.wrappers instanceof WeakMap)) state.wrappers = new WeakMap()
  if (!(state.ownerTools instanceof WeakMap)) state.ownerTools = new WeakMap()
  if (!(state.sectionOwners instanceof Map)) state.sectionOwners = new Map()
  if (!(state.sectionWrappers instanceof WeakMap)) state.sectionWrappers = new WeakMap()
  if (!(state.sectionTexts instanceof Map)) state.sectionTexts = new Map()
  return state
}

/**
 * 段名 → 工具名 的兜底映射：仅用于注册归属观察不到、段名又和工具名对不上的直接 section。
 * 例：{ 'tool:forecast': ['weather'] }
 */
export const GUIDANCE_SECTION_TOOLS = {
  // 'tool:forecast': ['weather'],
}

export function isGuidanceSectionName(name) {
  return typeof name === 'string'
    && (name.startsWith('tool:') || /^mcp:.+:tools$/.test(name) || Array.isArray(GUIDANCE_SECTION_TOOLS[name]))
}

function singular(name) {
  return name.length > 1 && name.endsWith('s') ? name.slice(0, -1) : name
}

function toolNamesMatchingSection(sectionName, allowedToolNames, matched) {
  if (!sectionName.startsWith('tool:')) return
  const suffix = sectionName.slice('tool:'.length)
  if (suffix.length === 0) return
  if (allowedToolNames.has(suffix)) matched.add(suffix)
  const base = singular(suffix)
  if (base !== suffix) {
    for (const toolName of allowedToolNames) {
      if (toolName === base || toolName.startsWith(base + '_')) matched.add(toolName)
    }
  }
  const head = suffix.split('-')[0]
  if (head.length > 0 && head !== suffix && allowedToolNames.has(head)) matched.add(head)
}

/** 返回与该 guidance section 关联、且当前在放行集合里的工具名。 */
export function guidanceToolsForSection(sectionName, allowedToolNames) {
  const matched = new Set()
  if (typeof sectionName !== 'string' || sectionName.length === 0) return matched
  if (allowedToolNames === undefined || allowedToolNames === null) return matched
  const state = getState()
  const owners = state.sectionOwners.get(sectionName)
  if (owners !== undefined) {
    for (const owner of owners) {
      const tools = state.ownerTools.get(owner)
      if (tools === undefined) continue
      for (const toolName of tools) {
        if (allowedToolNames.has(toolName)) matched.add(toolName)
      }
    }
  }
  toolNamesMatchingSection(sectionName, allowedToolNames, matched)
  const mapped = GUIDANCE_SECTION_TOOLS[sectionName]
  if (Array.isArray(mapped)) {
    for (const toolName of mapped) {
      if (allowedToolNames.has(toolName)) matched.add(toolName)
    }
  }
  return matched
}

/** 当前已观察到的直接注册 guidance section 文本副本。 */
export function getGuidanceSectionTexts() {
  return new Map(getState().sectionTexts)
}

function ownerKeyOf(caller) {
  const fiber = caller?.fiber
  return fiber?.entry ?? fiber ?? caller
}

function isObjectKey(value) {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

/** 取某个精确作用域的 shell 名集合；create 为 true 时按需创建。 */
function scopedNamesFor(state, scope, create) {
  if (isObjectKey(scope)) {
    let set = state.scopedToolNames.get(scope)
    if (set === undefined && create) {
      set = new Set()
      state.scopedToolNames.set(scope, set)
    }
    return set
  }
  let set = state.primitiveScopedToolNames.get(scope)
  if (set === undefined && create) {
    set = new Set()
    state.primitiveScopedToolNames.set(scope, set)
  }
  return set
}

function isShellProviderFiber(fiber) {
  const inject = fiber?.inject
  if (inject === null || inject === undefined || typeof inject !== 'object') return false
  for (const service of SHELL_SERVICES) {
    if (Object.hasOwn(inject, service)) return true
  }
  return false
}

function findMethodOwner(service, method) {
  let owner = service
  while (owner !== null && owner !== undefined) {
    if (Object.hasOwn(owner, method)) return owner
    owner = Object.getPrototypeOf(owner)
  }
  return undefined
}

function findRegisterOwner(tools) {
  return findMethodOwner(tools, 'register')
}

function recordRegistration(service, tool) {
  try {
    const caller = service?.ctx
    if (caller === null || caller === undefined) return
    const toolName = typeof tool?.name === 'string' ? tool.name : undefined
    if (toolName === undefined || toolName.length === 0) return

    const state = getState()
    const owner = ownerKeyOf(caller)
    if (owner !== undefined && owner !== null) {
      let names = state.ownerTools.get(owner)
      if (names === undefined) {
        names = new Set()
        state.ownerTools.set(owner, names)
      }
      names.add(toolName)
    }

    const fiber = caller.fiber
    if (!isShellProviderFiber(fiber)) return
    const scope = scopeOf(caller)
    if (scope === undefined) {
      state.toolNames.add(toolName)
    } else {
      scopedNamesFor(state, scope, true)?.add(toolName)
    }

    const entry = fiber?.entry
    if (entry !== undefined) {
      let row = state.entries.get(entry)
      if (row === undefined) {
        row = {
          entryId: entry.options?.id,
          entryName: entry.options?.name,
          toolNames: new Set(),
        }
        state.entries.set(entry, row)
      }
      row.toolNames.add(toolName)
    }
  } catch {
    // 观察逻辑绝不能影响真正的工具注册。
  }
}

/**
 * 在宿主行启动时安装注册观察器；返回可释放的清理函数。
 * 包装状态放在 globalThis，避免 HMR 时重复包层或在重载后丢记录。
 */
export function installShellRegistry(ctx) {
  let tools
  try {
    tools = ctx?.tools
  } catch {
    return () => {}
  }
  const owner = findRegisterOwner(tools)
  if (owner === undefined || typeof owner.register !== 'function') return () => {}
  const state = getState()
  let wrapper = state.wrappers.get(owner)
  if (wrapper === undefined) {
    const original = owner.register
    const wrapped = function registerWithShellTracking(tool) {
      // 先记录再交给原注册：原注册可能同步触发 tools/change，gate 需要已能看到新名字。
      recordRegistration(this, tool)
      return original.call(this, tool)
    }
    wrapper = { original, wrapped, refs: 0 }
    state.wrappers.set(owner, wrapper)
    owner.register = wrapped
  }
  wrapper.refs += 1
  let released = false
  return () => {
    if (released) return
    released = true
    wrapper.refs -= 1
    if (wrapper.refs === 0 && owner.register === wrapper.wrapped) {
      owner.register = wrapper.original
      state.wrappers.delete(owner)
    }
  }
}

function recordSection(service, section) {
  try {
    const caller = service?.ctx
    if (caller === null || caller === undefined) return
    const name = typeof section?.name === 'string' ? section.name : undefined
    if (name === undefined || name.length === 0) return
    const owner = ownerKeyOf(caller)
    if (owner === undefined || owner === null) return
    const state = getState()
    let owners = state.sectionOwners.get(name)
    if (owners === undefined) {
      owners = new Set()
      state.sectionOwners.set(name, owners)
    }
    owners.add(owner)
    if (typeof section?.text === 'string' && section.text.trim().length > 0 && isGuidanceSectionName(name)) {
      state.sectionTexts.set(name, section.text)
    }
  } catch {
    // 观察逻辑绝不能影响真正的 section 注册。
  }
}

/** 包装 systemPrompt.section，记录每个提示段的注册归属。 */
export function installSectionRegistry(ctx) {
  let systemPrompt
  try {
    systemPrompt = typeof ctx?.get === 'function' ? ctx.get('systemPrompt') : ctx?.systemPrompt
  } catch {
    return () => {}
  }
  const owner = findMethodOwner(systemPrompt, 'section')
  if (owner === undefined || typeof owner.section !== 'function') return () => {}
  const state = getState()
  let wrapper = state.sectionWrappers.get(owner)
  if (wrapper === undefined) {
    const original = owner.section
    const wrapped = function sectionWithOwnerTracking(section) {
      recordSection(this, section)
      return original.call(this, section)
    }
    wrapper = { original, wrapped, refs: 0 }
    state.sectionWrappers.set(owner, wrapper)
    owner.section = wrapped
  }
  wrapper.refs += 1
  let released = false
  return () => {
    if (released) return
    released = true
    wrapper.refs -= 1
    if (wrapper.refs === 0 && owner.section === wrapper.wrapped) {
      owner.section = wrapper.original
      state.sectionWrappers.delete(owner)
    }
  }
}

/** 返回顶层（无作用域）shell 条目实际注册出来的工具名副本。 */
export function getTopLevelShellToolNames() {
  return new Set(getState().toolNames)
}

/** 返回某一个精确作用域内注册的 shell 工具名副本（不含顶层）。 */
export function getScopedShellToolNames(scope) {
  if (scope === undefined) return new Set()
  const set = scopedNamesFor(getState(), scope, false)
  return set === undefined ? new Set() : new Set(set)
}

/**
 * 返回某个查看作用域能看到的 shell 工具名集合：
 * 顶层全局名 + 该作用域自身及祖先作用域内注册的 shell 名。
 *
 * 这里按作用域链取并集，其他 preset 的 scope key 不在链上，因此不会串入。
 */
export function getShellToolNamesForScope(scope) {
  const state = getState()
  const names = new Set(state.toolNames)
  if (scope === undefined) return names
  if (isObjectKey(scope)) {
    for (const key of scopeChainOf(scope)) {
      const set = scopedNamesFor(state, key, false)
      if (set === undefined) continue
      for (const name of set) names.add(name)
    }
  } else {
    const set = scopedNamesFor(state, scope, false)
    if (set !== undefined) for (const name of set) names.add(name)
  }
  return names
}

/** 供测试查看条目归属与名称；返回可序列化快照。 */
export function getShellRegistrySnapshot() {
  const state = getState()
  return {
    tools: [...state.toolNames],
    entries: [...state.entries.values()].map(row => ({
      entryId: row.entryId,
      entryName: row.entryName,
      toolNames: [...row.toolNames],
    })),
  }
}
