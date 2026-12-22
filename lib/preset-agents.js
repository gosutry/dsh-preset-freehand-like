/**
 * 预设作用域辅助。
 *
 * 一个 preset 可能同时运行多个 agent；这里通过 Cordis scope 链判断 agent
 * 是否由当前 preset 创建，避免误操作其他预设的 agent。
 */

import { scopeChainOf, scopeOf } from '@deepseek-ai/dsh-scope'

/**
 * 创建当前 preset 的作用域视图。
 * @returns {{ ownScope: unknown, isOwned: (agent: object) => boolean, live: () => object[] }}
 */
export function createPresetScope(ctx) {
  const ownScope = scopeOf(ctx)

  const isOwned = (agent) => {
    if (ownScope === undefined) return false
    const agentScope = scopeOf(agent?.ctx)
    return agentScope !== undefined && scopeChainOf(agentScope).includes(ownScope)
  }

  const live = () => {
    if (ownScope === undefined) return []
    const registry = ctx.get?.('agents')
    if (registry === undefined || typeof registry.list !== 'function') return []
    return registry.list().filter(isOwned)
  }

  return { ownScope, isOwned, live }
}
