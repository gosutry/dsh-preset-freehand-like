/**
 * 执行主机策略适配。
 *
 * 0.4.1 起宿主提供 execHostPolicy.canSwitchHosts(session) 与 localAlias；
 * 0.3 使用 toolExecHosts.allowHostSwitch / localAlias。本地别名最后回退 execHosts。
 */

export function canSwitchHosts(ctx, agent) {
  const session = agent?.session
  const policy = ctx.get?.('execHostPolicy')
  if (policy !== undefined && typeof policy.canSwitchHosts === 'function') {
    try {
      return policy.canSwitchHosts(session) === true
    } catch (error) {
      ctx.logger?.warn?.(`freehand-like/host-policy: execHostPolicy.canSwitchHosts failed: ${error instanceof Error ? error.message : String(error)}`)
      return false
    }
  }
  const legacy = ctx.get?.('toolExecHosts')
  if (legacy !== undefined && typeof legacy.allowHostSwitch === 'boolean') return legacy.allowHostSwitch
  return true
}

export function localHostAlias(ctx) {
  const legacy = ctx.get?.('toolExecHosts')
  if (typeof legacy?.localAlias === 'string' && legacy.localAlias.length > 0) return legacy.localAlias
  const policy = ctx.get?.('execHostPolicy')
  if (typeof policy?.localAlias === 'string' && policy.localAlias.length > 0) return policy.localAlias
  const hosts = ctx.get?.('execHosts')
  if (typeof hosts?.localAlias === 'string' && hosts.localAlias.length > 0) return hosts.localAlias
  return undefined
}

export function usableSkill(ctx, agent, lookup, skill) {
  if (lookup.host === undefined || canSwitchHosts(ctx, agent)) return true
  const base = skill.resourceBase
  return base === undefined
    || base.kind === 'url'
    || (base.kind === 'directory' && base.host === lookup.host)
}

export function locatedResourceBase(ctx, agent, base, canSwitch) {
  if (base === undefined) return {}
  if (base.kind !== 'directory') return { resourceBase: { ...base } }
  const switching = canSwitch ?? canSwitchHosts(ctx, agent)
  if (!switching) return { resourceBase: { kind: 'directory', path: base.path } }
  const alias = localHostAlias(ctx)
  return {
    resourceBase: {
      kind: 'directory',
      path: base.path,
      ...(base.host !== undefined ? { host: base.host } : alias !== undefined ? { host: alias } : {}),
    },
  }
}
