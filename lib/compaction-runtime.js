/**
 * Automatic compaction listeners owned by the plugin.
 *
 * Behavioral port of the automatic listeners in @deepseek-ai/dsh-compaction-basic
 * 0.3.0-rc.2 (`agent/pre-step`, `agent/status`, `session/event`,
 * `agent/request-error`) and 0.4.1-alpha.1 (`agent/pre-step`, `agent/status`,
 * `session/event`, `agent/request-finish`). The plugin never reads the host
 * engine's private config; every trigger still routes through the plugin's own
 * compactIfNeeded / compactPressure and respects the plugin auto switch.
 */

import { CONTEXT_WINDOW_EXCEEDED_CODE, LlmError } from '@deepseek-ai/dsh-llm'
import { resolveTargetOverrides } from './compaction-config.js'
import { completeRoute } from './compaction-messages.js'
import { selectCompactableRange } from './compaction-transaction.js'

function routedTarget(session) {
  return completeRoute(session.requestHeader()?.config)
}

function switchedHeader(previous, selection) {
  if (previous === undefined || completeRoute(previous.config) === undefined) return undefined
  if (previous.config.provider === selection.provider && previous.config.model === selection.model) return undefined
  const config = { ...previous.config, ...selection }
  if (selection.reasoningEffort === undefined) delete config.reasoningEffort
  if (previous.adapterDefaults?.maxTokens === true) delete config.maxTokens
  const header = { ...previous, config }
  delete header.adapterDefaults
  return header
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Register the plugin's automatic compaction listeners on the plugin context.
 * `ctx.on` effects are owned by the plugin fiber and released when it unloads.
 */
export function installAutomaticHooks(engine, ctx) {
  const logResult = (result, trigger) => {
    ctx.logger.info(
      `compaction (${trigger}): shadowed ${result.shadowedSeqs.length} surface nodes `
      + `(seqs ${result.shadowedRange.start}-${result.shadowedRange.end}, `
      + `~${result.shadowedTokenCount} tokens)`,
    )
  }
  const maxOverflowRetries = target =>
    resolveTargetOverrides(engine.settingsConfig, target).maxOverflowRetries

  ctx.on('agent/pre-step', async ({ agent, signal, modelSelection }, next) => {
    if (signal.aborted) return next()
    engine.refreshEngineConfig(true)
    if (!engine.autoEnabled) return next()
    const switched = switchedHeader(agent.session.requestHeader(), modelSelection)
    if (switched !== undefined) {
      try {
        const result = await engine.compactPressure(agent, switched, signal, true)
        if (result !== null) logResult(result, 'model switch')
      } catch (error) {
        signal.throwIfAborted()
        throw new LlmError(
          `Cannot switch to ${modelSelection.provider}/${modelSelection.model}: context compaction failed: ${errorMessage(error)}. `
          + 'The previous request model is preserved; retry or select a model with a larger context window.',
          'MODEL_SWITCH_COMPACTION_FAILED',
          { cause: error },
        )
      }
      return next()
    }
    try {
      const result = await engine.compactIfNeeded(agent, 'pressure', signal)
      if (result !== null) logResult(result, 'step pressure')
    } catch (error) {
      ctx.logger.warn(`step compaction failed: ${errorMessage(error)}; continuing the turn`)
    }
    return next()
  })

  ctx.on('agent/status', ({ agent, status }) => {
    if (status === 'idle') engine.overflowRetries.delete(agent)
  })

  // A successful response starts a fresh overflow-recovery sequence even when
  // tool calls continue the same turn into another request.
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'assistant/message') return
    const agent = engine.overflowAgents.get(session)
    if (agent !== undefined) engine.overflowRetries.delete(agent)
  })

  // 0.3 hosts report a failed request through `agent/request-error`.
  ctx.on('agent/request-error', async ({ agent, failure, signal }, next) => {
    if (failure.code !== CONTEXT_WINDOW_EXCEEDED_CODE || signal.aborted) return next()
    engine.refreshEngineConfig(true)
    if (!engine.autoEnabled) return next()
    engine.overflowAgents.set(agent.session, agent)
    const target = routedTarget(agent.session)
    if (target === undefined) return next()
    const retries = engine.overflowRetries.get(agent) ?? 0
    if (retries >= maxOverflowRetries(target)) return next()

    const generation = agent.session.surface.replaceGeneration
    let result
    try {
      result = await engine.compactIfNeeded(agent, 'context-overflow', signal)
    } catch (recoveryError) {
      const message = errorMessage(recoveryError)
      // A model-free prune can land before later summary work fails. That
      // durable reduction is sufficient retry proof; cancellation still wins.
      if (!signal.aborted && agent.session.surface.replaceGeneration > generation) {
        ctx.logger.warn(
          `context-overflow compaction failed after durable surface progress: ${message}; `
          + 'retrying from the replacement surface',
        )
        engine.overflowRetries.set(agent, retries + 1)
        return { kind: 'retry' }
      }
      ctx.logger.warn(
        `context-overflow compaction failed: ${message}; ${signal.aborted
          ? 'cancellation prevents retry'
          : 'preserving the original request error'}`,
      )
      return next()
    }
    if (signal.aborted || agent.session.surface.replaceGeneration <= generation) return next()
    if (result !== null) logResult(result, 'context overflow recovery')
    engine.overflowRetries.set(agent, retries + 1)
    return { kind: 'retry' }
  })

  // 0.4.1 hosts report a finished request through `agent/request-finish`.
  ctx.on('agent/request-finish', async ({ agent, reason, signal }, next) => {
    const cut = reason.kind === 'max-tokens' && reason.maxTokens !== undefined
    const overflowed = (reason.kind === 'error' || reason.kind === 'aborted')
      && reason.failure.code === CONTEXT_WINDOW_EXCEEDED_CODE
    if ((!cut && !overflowed) || signal.aborted) return next()
    engine.refreshEngineConfig(true)
    // 保持 0.4.5 旧行为：旧引擎继承的 0.4.1 request-finish 监听入口不按 auto 早退。
    // auto=false 时 compactIfNeeded 自行返回 null，但 max-tokens cut 分支仍返回一次 retry/beforeResend；
    // 上下文溢出的自动关闭仍由 compactIfNeeded 的 autoEnabled 门控负责。
    engine.overflowAgents.set(agent.session, agent)
    const target = routedTarget(agent.session)
    if (target === undefined) return next()
    const retries = engine.overflowRetries.get(agent) ?? 0
    if (retries >= maxOverflowRetries(target)) return next()

    // Resolves whether the compaction replaced the surface the retry is built from.
    const recover = async () => {
      const generation = agent.session.surface.replaceGeneration
      let result
      try {
        result = await engine.compactIfNeeded(agent, 'context-overflow', signal)
      } catch (recoveryError) {
        const message = errorMessage(recoveryError)
        if (!signal.aborted && agent.session.surface.replaceGeneration > generation) {
          ctx.logger.warn(
            `context-overflow compaction failed after durable surface progress: ${message}; `
            + 'retrying from the replacement surface',
          )
          return true
        }
        const unrecovered = cut ? 'sending the request again unchanged' : 'preserving the original request error'
        ctx.logger.warn(
          `context-overflow compaction failed: ${message}; ${signal.aborted
            ? 'cancellation prevents retry'
            : unrecovered}`,
        )
        return false
      }
      if (signal.aborted || agent.session.surface.replaceGeneration <= generation) return false
      if (result !== null) logResult(result, 'context overflow recovery')
      return true
    }

    if (cut) {
      if (selectCompactableRange(agent.session, ctx.tokenMeter.measure(agent.session), 0) === null) {
        return next()
      }
      // A reply cut at a lowered output cap is sent again once, whether or not the compaction succeeds.
      engine.overflowRetries.set(agent, retries + 1)
      return { kind: 'retry', beforeResend: async () => { await recover() } }
    }
    if (!await recover()) return next()
    engine.overflowRetries.set(agent, retries + 1)
    return { kind: 'retry' }
  })
}
