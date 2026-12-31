/**
 * freehand-like 水位提示。
 *
 * 在用户输入、时间上下文或运行上下文注入后，追加一条 <system-reminder> 形式的 token 水位；
 * 同一批消息中多个触发源同时出现时只注入一条，并清理重复的技能目录/指令注入。
 *
 * 宿主的 agent-loop 还会在 pre-step 之后（step() 刷新 system prompt 上下文时）自行追加
 * runtime-context。插件在那条 user/message 落盘后、本步尚未计划水位时，用 microtask
 * 紧跟其后补一条水位；它赶不上已经同步构建好的本次请求，但会按顺序进入下一步请求。
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { createPresetScope } from './preset-agents.js'

export const name = 'freehand-like-meter'
export const inject = ['sessionProjections']

// 消息 source 标记：用于识别水位消息、用户消息、时间上下文、运行上下文与技能调用。
export const METER_SOURCE_KIND = 'freehand-like-meter'
export const USER_SOURCE_KIND = 'user'
export const TIME_CONTEXT_SOURCE_KIND = 'time-context'
export const RUNTIME_CONTEXT_SOURCE_KIND = 'runtime-context'
export const SKILL_INVOCATION_SOURCE_KIND = 'skill-invocation'

// 校验并规范化 meter 配置。
function validateConfig(config) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('freehand-like/meter: config must be an object')
  }
  for (const key of ['enabled', 'includeContextWindow', 'includeCacheWrite']) {
    if (config[key] !== undefined && typeof config[key] !== 'boolean') {
      throw new TypeError(`freehand-like/meter: ${key} must be a boolean`)
    }
  }
  return {
    enabled: config.enabled !== false,
    includeContextWindow: config.includeContextWindow !== false,
    includeCacheWrite: config.includeCacheWrite === true,
  }
}

// 只接受有限非负数；无效值统一返回 undefined。
function nonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function positiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

/** 给整数加千位分隔符，例如 12345 -> "12,345"。 */
export function formatInteger(value) {
  const rounded = Math.trunc(value)
  const sign = rounded < 0 ? '-' : ''
  return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * 生成单行水位文本，例如：
 * [dsh-meter] turn 1 step 1 | context ~1,234 / 128,000 tokens | in 900 out 120
 */
export function formatMeterLine(input) {
  const parts = [`turn ${input.turn} step ${input.step}`]

  if (input.contextTokens !== undefined) {
    let context = `context ~${formatInteger(input.contextTokens)}`
    if (input.includeContextWindow && input.contextWindow !== undefined) {
      context += ` / ${formatInteger(input.contextWindow)}`
    }
    context += ' tokens'
    parts.push(context)
  }

  const usage = []
  if (input.inputTokens !== undefined) {
    let text = `in ${formatInteger(input.inputTokens)}`
    const cache = []
    if (input.cachedTokens !== undefined) cache.push(`cached ${formatInteger(input.cachedTokens)}`)
    if (input.includeCacheWrite && input.cacheWriteTokens !== undefined) {
      cache.push(`cache write ${formatInteger(input.cacheWriteTokens)}`)
    }
    if (cache.length > 0) text += ` (${cache.join(', ')})`
    usage.push(text)
  }
  if (input.outputTokens !== undefined) {
    usage.push(`out ${formatInteger(input.outputTokens)}`)
  }
  if (usage.length > 0) parts.push(usage.join(' '))

  return `[dsh-meter] ${parts.join(' | ')}`
}

// 从 sessionProjections 读取上下文压力与 token 用量；失败时回退到 tokenMeter 测量。
function readMetrics(ctx, agent) {
  let pressure
  let usage
  try {
    const snapshot = ctx.sessionProjections.getProjections(agent.session, ['contextPressure', 'tokenUsage'])
    pressure = snapshot.values?.contextPressure
    usage = snapshot.values?.tokenUsage
  } catch (error) {
    ctx.logger?.warn?.(`freehand-like/meter: could not read session projections: ${error instanceof Error ? error.message : String(error)}`)
  }

  let contextTokens = nonNegativeNumber(pressure?.projectedTokens)
  if (contextTokens === undefined) contextTokens = nonNegativeNumber(pressure?.pressureTokens)
  if (contextTokens === undefined) {
    try {
      const tokenMeter = ctx.get?.('tokenMeter')
      const measurement = tokenMeter?.measure?.(agent.session)
      contextTokens = nonNegativeNumber(measurement?.surfaceTokens)
    } catch (error) {
      ctx.logger?.warn?.(`freehand-like/meter: fallback surface measurement failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const contextWindow = positiveNumber(pressure?.contextWindow)

  let inputTokens
  let cachedTokens
  let cacheWriteTokens
  let outputTokens
  if (usage !== undefined && usage !== null) {
    const uncached = nonNegativeNumber(usage.uncachedInputTokens) ?? 0
    const cacheRead = nonNegativeNumber(usage.cacheReadTokens) ?? 0
    const cacheWrite = nonNegativeNumber(usage.cacheWriteTokens) ?? 0
    const output = nonNegativeNumber(usage.outputTokens) ?? 0
    const input = uncached + cacheRead + cacheWrite
    if (input > 0) inputTokens = input
    if (cacheRead > 0) cachedTokens = cacheRead
    if (cacheWrite > 0) cacheWriteTokens = cacheWrite
    if (output > 0) outputTokens = output
  }

  return { contextTokens, contextWindow, inputTokens, cachedTokens, cacheWriteTokens, outputTokens }
}

/** 创建一条带 source 标记的水位用户消息。 */
export function createMeterMessage(ctx, agent, turn, step, options) {
  const metrics = readMetrics(ctx, agent)
  const line = formatMeterLine({
    turn,
    step,
    contextTokens: metrics.contextTokens,
    contextWindow: metrics.contextWindow,
    includeContextWindow: options.includeContextWindow,
    inputTokens: metrics.inputTokens,
    cachedTokens: metrics.cachedTokens,
    cacheWriteTokens: metrics.cacheWriteTokens,
    includeCacheWrite: options.includeCacheWrite,
    outputTokens: metrics.outputTokens,
  })
  return createUserMessage({
    content: [{ type: 'text', text: `<system-reminder>\n${line}\n</system-reminder>` }],
    source: { kind: METER_SOURCE_KIND },
  })
}

function isSkillInvocation(message) {
  return message?.source?.kind === SKILL_INVOCATION_SOURCE_KIND
}

function isMeter(message) {
  return message?.source?.kind === METER_SOURCE_KIND
}

function messageText(message) {
  return (message?.content ?? [])
    .filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

/**
 * 去重注入内容：
 * - 技能目录只保留最新一份（由 skills 插件管理）；
 * - 同一技能的同一种调用形式只保留一次；
 * - 相同的 agent-instructions 文本只保留一次。
 */
function sanitizeInjectedContext(messages) {
  const seenInvocations = new Set()
  const seenInstructions = new Set()
  const kept = []
  for (const message of messages) {
    const source = message?.source

    if (source?.kind === 'skill-catalog') continue
    if (source?.kind === SKILL_INVOCATION_SOURCE_KIND) {
      const key = `${typeof source.name === 'string' ? source.name : ''}\u0000${typeof source.form === 'string' ? source.form : ''}`
      if (seenInvocations.has(key)) continue
      seenInvocations.add(key)
    }

    if (source?.kind === 'agent-instructions') {
      const text = messageText(message)
      if (seenInstructions.has(text)) continue
      seenInstructions.add(text)
    }
    kept.push(message)
  }
  return kept
}

/**
 * 插件入口：给本预设作用域内的每个 agent 挂载 pre-step 监听。
 */
export function apply(ctx, config = {}) {
  const options = validateConfig(config)
  const presetAgents = createPresetScope(ctx)

  // agent -> { state }；不在 agent.ctx 上挂监听，统一由 preset 作用域监听处理。
  const attached = new Map()
  // session -> agent，供 session/event 反查。
  const bySession = new Map()
  let pluginDisposed = false

  // 只登记本预设作用域内的 agent 状态。
  const attach = (agent) => {
    if (pluginDisposed || attached.has(agent) || !presetAgents.isOwned(agent)) return
    attached.set(agent, {
      state: {
        ready: false,
        turn: 0,
        step: 0,
        meterPlanned: false,
        pending: false,
      },
    })
    bySession.set(agent.session, agent)
  }

  // 清掉状态；监听属于 preset 作用域，不会留到别的模式。
  const detach = (agent) => {
    const entry = attached.get(agent)
    if (entry === undefined) return
    entry.state.pending = false
    attached.delete(agent)
    if (bySession.get(agent.session) === agent) bySession.delete(agent.session)
  }

  // 单一 preset 作用域监听：DSH 只会把属于本预设的 agent 事件投递到这里。
  // payload.agent 由 agentEvents 注入，无需在 agent.ctx 上挂监听。
  ctx.on('agent/pre-step', async (payload, next) => {
    if (pluginDisposed) return next()
    const agent = payload.agent
    if (agent === undefined || !presetAgents.isOwned(agent)) return next()
    if (!attached.has(agent)) attach(agent)
    const entry = attached.get(agent)
    if (entry === undefined) return next()
    const { state } = entry

    const decision = await next()
    if (decision.kind === 'reject') {
      state.pending = false
      return decision
    }
    payload.signal.throwIfAborted()

    const messages = sanitizeInjectedContext(decision.messages)
    let meterMessage
    if (options.enabled && !messages.some(isMeter)) {
      const triggered = messages.some(message => message?.source?.kind === USER_SOURCE_KIND)
        || messages.some(message => message?.source?.kind === TIME_CONTEXT_SOURCE_KIND)
        || messages.some(message => message?.source?.kind === RUNTIME_CONTEXT_SOURCE_KIND)
      if (triggered) {
        meterMessage = createMeterMessage(ctx, agent, payload.turn, payload.step, options)
      }
    }

    // 记录本步水位是否已经计划，供 step() 之后落盘的 runtime-context 判重。
    state.ready = true
    state.turn = payload.turn
    state.step = payload.step
    state.pending = false
    state.meterPlanned = meterMessage !== undefined || messages.some(isMeter)

    if (meterMessage === undefined && messages.length === decision.messages.length
      && !messages.some(isSkillInvocation)) {
      return decision
    }

    const skillMessages = messages.filter(isSkillInvocation)
    const baseMessages = messages.filter(message => !isSkillInvocation(message))
    const nextMessages = meterMessage === undefined
      ? [...baseMessages, ...skillMessages]
      : [...baseMessages, meterMessage, ...skillMessages]
    return { ...decision, messages: nextMessages }
  }, { prepend: true })

  // 让 attached 集合与当前存活的受管 agent 保持一致。
  const reconcile = () => {
    if (pluginDisposed || presetAgents.ownScope === undefined) return
    const live = new Set(presetAgents.live())
    for (const agent of [...attached.keys()]) {
      if (!presetAgents.isOwned(agent) || !live.has(agent)) detach(agent)
    }
    for (const agent of live) attach(agent)
  }

  // agent 创建/销毁及工具变更时同步状态集合。
  ctx.on('agent/created', ({ agent }) => {
    if (presetAgents.ownScope === undefined || presetAgents.isOwned(agent)) attach(agent)
    reconcile()
  })

  ctx.on('tools/change', () => { reconcile() })

  ctx.on('agent/disposed', ({ agent }) => { detach(agent) })

  // 宿主在 step() 刷新后才落盘的 runtime-context：紧跟其后补一条水位（本步尚无水位时）。
  ctx.on('session/event', (session, event) => {
    if (pluginDisposed || !options.enabled) return
    if (event?.type !== 'user/message') return
    if (event.data?.source?.kind !== RUNTIME_CONTEXT_SOURCE_KIND) return
    const agent = bySession.get(session)
    if (agent === undefined || !presetAgents.isOwned(agent)) return
    const entry = attached.get(agent)
    if (entry === undefined) return
    const { state } = entry
    if (!state.ready || state.pending || state.meterPlanned) return

    state.pending = true
    const turn = state.turn
    const step = state.step
    queueMicrotask(() => {
      if (!state.pending) return
      state.pending = false
      if (pluginDisposed || !options.enabled) return
      if (!presetAgents.isOwned(agent)) return
      if (attached.get(agent)?.state !== state) return
      if (state.turn !== turn || state.step !== step) return
      try {
        const meterMessage = createMeterMessage(ctx, agent, turn, step, options)
        agent.session.append('user/message', meterMessage, { surfaceOp: 'append' })
        state.meterPlanned = true
      } catch (error) {
        ctx.logger?.warn?.(`freehand-like/meter: failed to append late runtime-context meter: ${error instanceof Error ? error.message : String(error)}`)
      }
    })
  })

  // 插件卸载时解除全部监听。
  ctx.effect(() => () => {
    pluginDisposed = true
    for (const agent of [...attached.keys()]) detach(agent)
    attached.clear()
  }, 'freehand-like/meter.cleanup')

  reconcile()
}
