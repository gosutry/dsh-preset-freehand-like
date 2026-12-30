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

/**
 * 读取每台 MCP 服务器声明的加载模式（eager / on-demand）：以配置里的 toolLoading 为准。
 * 配置服务不可用时返回空表，由调用方用加载器工具兜底识别 on-demand 服务器。
 */
export function readServerModes(ctx) {
  const modes = new Map()
  try {
    const editor = ctx.get('configEditor')
    if (editor !== undefined && typeof editor.configuration === 'function') {
      for (const row of editor.configuration()) {
      const options = row?.entry?.options
      const config = options?.config
      if (options?.name === '@deepseek-ai/dsh-mcp-manager/server' || options?.name === '@deepseek-ai/dsh-mcp-client') {
        if (typeof config?.serverName !== 'string') continue
        modes.set(config.serverName, config.toolLoading === 'on-demand' ? 'on-demand' : 'eager')
      } else if (options?.name === '@deepseek-ai/dsh-mcp-manager') {
        const servers = config?.servers
        if (servers === null || typeof servers !== 'object') continue
        for (const [serverName, entry] of Object.entries(servers)) {
          modes.set(serverName, entry?.toolLoading === 'on-demand' ? 'on-demand' : 'eager')
        }
      }
      }
    }
    // 运行时由插件用 ctx.mcpManager.register() 注册的服务器不在配置行里，从管理器读取。
    try {
      const manager = ctx.get('mcpManager')
      const entries = manager !== undefined && typeof manager.entries === 'function' ? manager.entries() : undefined
      if (entries !== null && typeof entries === 'object') {
        for (const [serverName, entry] of Object.entries(entries)) {
          if (modes.has(serverName)) continue
          modes.set(serverName, entry?.toolLoading === 'on-demand' ? 'on-demand' : 'eager')
        }
      }
    } catch {
      // 管理器不可用时忽略：静态配置行已覆盖其余服务器。
    }
  } catch (error) {
    ctx.logger?.warn?.(`freehand-like/mcp-modes: failed to read MCP server modes: ${error instanceof Error ? error.message : String(error)}`)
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
 * 非 MCP 工具、模式未知的服务器一律放行（未知按 on-demand 处理）。
 */
export function createMcpVisibilityFilter(ctx) {
  const modes = readServerModes(ctx)
  const policy = readMcpPolicy(ctx)
  return (toolName) => {
    const serverName = mcpServerName(toolName)
    if (serverName === undefined) return true
    const mode = modes.get(serverName)
    if (mode === 'eager') return policy.allowEager
    return policy.allowOnDemand
  }
}
