/**
 * freehand-like context-pruning compaction engine.
 *
 * Extends the official BasicCompactionEngine for its automatic listener
 * registration, but replaces the pressure policy, summarization input,
 * pruning prompt, replacement framing, and manual transaction with the
 * plugin's context-pruning behavior. Automatic compaction remains controlled
 * by freehandLikeSettings.auto; manual /compact is always available.
 */

import BasicCompactionEngine from '@deepseek-ai/dsh-compaction-basic'
import Schema from '@deepseek-ai/schemastery'
import { ManualCompactionError } from '@deepseek-ai/dsh-compaction'
import { BlockAssembler, LlmError, contentHasImage } from '@deepseek-ai/dsh-llm'
import { PRUNING_INSTRUCTION, framePrunedHistory } from './compaction-prompt.js'
import {
  cloneConfigValue,
  legacyEngineConfig,
  normalizeCapacity,
  resolveTargetOverrides,
  resolveTargetSpec,
} from './compaction-config.js'
import {
  buildSummarizationInput,
  completeRoute,
  conversationTarget,
  stripReasoningForSummary,
} from './compaction-messages.js'
import {
  assertNoActiveCompaction,
  compactSurfaceRegion,
  selectCompactableRange,
} from './compaction-transaction.js'

function routedTarget(session) {
  return completeRoute(session.requestHeader()?.config)
}

function reservedCompletionTokens(header, defaultMaxTokens) {
  return header?.config?.maxTokens ?? defaultMaxTokens ?? 0
}

function finishError(finish) {
  switch (finish.kind) {
    case 'error':
    case 'aborted':
      return LlmError.fromFailure(finish.failure)
    case 'max-tokens': {
      const error = new Error('summarization truncated at the token cap (incomplete checkpoint)')
      error.code = 'MAX_TOKENS'
      return error
    }
    default:
      return undefined
  }
}

function summaryText(blocks) {
  if (contentHasImage(blocks)) {
    throw new LlmError('compaction summary cannot contain image output', 'UNSUPPORTED_CONTENT')
  }
  return blocks.filter(block => block.type === 'text')
}

async function resolveModelInfoSafe(llm, provider, model, signal) {
  try {
    return await llm.resolveModelInfo(provider, model, signal)
  } catch {
    return undefined
  }
}

function capacityFromInfo(info, header, targetKey) {
  if (info === null || info === undefined || info.context === undefined) return null
  const contextWindow = info.context.contextWindow
  const outputTokens = reservedCompletionTokens(header, info.defaultMaxTokens)
  try {
    return normalizeCapacity(contextWindow, outputTokens, targetKey)
  } catch {
    return null
  }
}

/**
 * Resolve the generation cap for one pruning call. Explicit maxTokens wins;
 * otherwise the summary model's own max output is used (which is the
 * conversation model's O when no separate summary route is configured).
 */
async function resolveSummaryMaxTokens(llm, rawConfig, target, summaryTarget, capacity, signal) {
  const merged = resolveTargetOverrides(rawConfig, target)
  if (merged.maxTokens !== undefined) return merged.maxTokens
  if (target.provider === summaryTarget.provider && target.model === summaryTarget.model) {
    return capacity === null ? 65536 : capacity.defaultMaxTokens
  }
  const summaryInfo = await resolveModelInfoSafe(llm, summaryTarget.provider, summaryTarget.model, signal)
  const summaryWindow = summaryInfo?.context?.contextWindow
  const summaryOutput = summaryInfo?.defaultMaxTokens
  if (typeof summaryOutput === 'number' && Number.isFinite(summaryOutput) && summaryOutput > 0
    && (!Number.isInteger(summaryWindow) || summaryWindow <= 0 || summaryOutput < summaryWindow)) {
    return Math.floor(summaryOutput)
  }
  if (Number.isInteger(summaryWindow) && summaryWindow > 1) {
    try {
      return normalizeCapacity(summaryWindow, summaryOutput ?? 0, `${summaryTarget.provider}/${summaryTarget.model}`).defaultMaxTokens
    } catch {
      // Fall through to the conversation capacity or a safe fixed cap.
    }
  }
  return capacity === null ? 65536 : capacity.defaultMaxTokens
}

/**
 * Context-pruning compaction engine.
 */
export class FreehandLikeCompactionEngine extends BasicCompactionEngine {
  static inject = ['llm', 'tokenMeter', 'sessions', 'sessionProjections', 'freehandLikeSettings']

  static Config = Schema.object({})

  constructor(ctx, config = {}) {
    // Register the official automatic listeners once; the plugin's auto switch
    // gates them at call time through compactIfNeeded/compactPressure.
    super(ctx, { auto: true })
    this.freehandSettings = ctx.freehandLikeSettings
    this.autoEnabled = false
    this.settingsConfig = {}
    this.refreshEngineConfig(false)
    ctx.effect(
      () => this.freehandSettings.subscribe(() => { this.refreshEngineConfig(true) }),
      'freehand-like-compaction.settings',
    )
  }

  /** Read the latest validated raw settings and refresh the engine view. */
  refreshEngineConfig(warn) {
    try {
      const next = this.freehandSettings?.getEngineConfig?.()
      if (next !== null && typeof next === 'object') {
        this.settingsConfig = cloneConfigValue(next)
        this.config = legacyEngineConfig(this.settingsConfig)
        this.autoEnabled = this.settingsConfig.auto === true
      }
    } catch (error) {
      if (warn) {
        this.ctx.logger?.warn?.(
          `freehand-like/compaction: failed to apply settings: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
  }

  /** Automatic pressure/overflow compaction; skipped when auto is disabled. */
  async compactIfNeeded(agent, trigger, signal) {
    this.refreshEngineConfig(true)
    if (!this.autoEnabled) return null
    const header = agent.session.requestHeader()
    if (header === undefined || routedTarget(agent.session) === undefined) return null
    switch (trigger) {
      case 'pressure':
        return this.compactPressure(agent, header, signal, false)
      case 'context-overflow': {
        this.ctx.get('toolResultPruner')?.pruneSession(agent.session)
        const measurement = this.ctx.tokenMeter.measure(agent.session)
        const range = selectCompactableRange(agent.session, measurement, 0)
        if (range === null) return null
        return this.compactRegion(range.start, range.end, agent, signal)
      }
      default:
        return null
    }
  }

  /** Price the proposed header with the plugin's dynamic defaults. */
  async compactPressure(agent, header, signal, requireBelowThreshold) {
    this.refreshEngineConfig(true)
    if (!this.autoEnabled) return null
    const target = completeRoute(header?.config)
    if (target === undefined) return null
    const meter = this.ctx.tokenMeter
    let measurement = meter.measure(agent.session, header)
    const prune = this.ctx.get('toolResultPruner')
    const info = await this.ctx.llm.resolveModelInfo(target.provider, target.model, signal)
    assertNoActiveCompaction(agent.session, 'automatic pressure compaction')
    const targetKey = `${target.provider}/${target.model}`
    if (info.context === undefined) {
      throw new Error(
        `compaction: no context capacity for ${targetKey}; configure contextWindow on that adapter model`,
      )
    }
    const spec = resolveTargetSpec(this.settingsConfig, target, {
      contextWindow: info.context.contextWindow,
      outputTokens: reservedCompletionTokens(header, info.defaultMaxTokens),
    })
    if (measurement.totalTokens < spec.thresholdTokens) return null

    if (prune !== undefined) {
      prune.pruneSession(agent.session)
      measurement = meter.measure(agent.session, header)
    }
    if (measurement.totalTokens < spec.thresholdTokens) return null

    let result = null
    for (let attempt = 0; attempt <= spec.compactionRetries; attempt += 1) {
      const range = selectCompactableRange(agent.session, measurement, spec.retainTokens)
      if (range === null) {
        if (result === null && !requireBelowThreshold) return null
        throw new Error(
          'no safe compaction range can reduce context below threshold '
          + `(${measurement.totalTokens} estimated tokens >= threshold ${spec.thresholdTokens})`,
        )
      }
      result = await this.compactRegion(range.start, range.end, agent, signal)
      measurement = meter.measure(agent.session, header)
      if (measurement.totalTokens < spec.thresholdTokens) return result
    }

    throw new Error(
      `compaction still above threshold after ${spec.compactionRetries + 1} compaction attempts `
      + `(${measurement.totalTokens} estimated tokens >= threshold ${spec.thresholdTokens})`,
    )
  }

  /** Compact one inclusive surface range using the pruning transaction. */
  async compactRegion(start, end, agent, signal) {
    return compactSurfaceRegion(
      this.transactionDependencies(),
      agent.session,
      start,
      end,
      agent,
      { owner: 'current-turn', stability: 'whole-surface' },
      signal,
    )
  }

  /** Manual /compact: always available, independent of the auto switch. */
  compactNow(agent, signal, sourceCommandId) {
    this.refreshEngineConfig(true)
    signal.throwIfAborted()
    try {
      return agent.runMaintenance(async (agentSignal) => {
        const operationSignal = AbortSignal.any([agentSignal, signal])
        try {
          operationSignal.throwIfAborted()
          const range = selectCompactableRange(
            agent.session,
            this.ctx.tokenMeter.measure(agent.session),
            0,
          )
          if (range === null) return null
          return await compactSurfaceRegion(
            this.transactionDependencies(),
            agent.session,
            range.start,
            range.end,
            agent,
            {
              owner: null,
              stability: 'selected-span',
              ...sourceCommandId === undefined ? {} : { sourceCommandId },
              flush: async () => {
                await this.ctx.sessions.flush(agent.session)
              },
            },
            operationSignal,
          )
        } catch (error) {
          if (agentSignal.aborted && operationSignal.reason === agentSignal.reason) {
            throw new ManualCompactionError('cancelled', 'manual compaction was cancelled', { cause: error })
          }
          operationSignal.throwIfAborted()
          throw error
        }
      })
    } catch (error) {
      throw new ManualCompactionError(
        'busy',
        'manual compaction requires an idle agent with no waking queued work',
        { cause: error },
      )
    }
  }

  /** Bind the token meter, pruning summarizer, recovery waterfall, and framing. */
  transactionDependencies() {
    return {
      meter: this.ctx.tokenMeter,
      summarize: (input, owner, abort) => this.summarize(input, owner, abort),
      recover: (error, agent, sourceEventSeqs, signal) => this.ctx.waterfall('compaction/summary-error', {
        session: agent.session,
        sourceEventSeqs,
        error,
        ...signal === undefined ? {} : { signal },
      }, () => false),
      frameSummary: framePrunedHistory,
    }
  }

  /**
   * Run one pruning call: replay the selected prefix without replayable
   * historical reasoning, append the pruning directive, and keep only text.
   */
  async summarize(input, agent, signal) {
    this.refreshEngineConfig(true)
    const conversationRoute = conversationTarget(agent)
    const policyTarget = conversationRoute ?? { provider: '', model: '' }
    const merged = resolveTargetOverrides(this.settingsConfig, policyTarget)
    const configured = merged.summarizationProvider.length > 0 && merged.summarizationModel.length > 0
      ? { provider: merged.summarizationProvider, model: merged.summarizationModel }
      : undefined
    const summaryTarget = configured ?? conversationRoute
    if (summaryTarget === undefined) {
      throw new Error(
        'no provider/model available for summarization: set both summarization fields, route one request, or set both AgentOptions fields',
      )
    }

    const header = agent.session.requestHeader()
    let capacity = null
    if (conversationRoute !== undefined) {
      const info = await resolveModelInfoSafe(this.ctx.llm, conversationRoute.provider, conversationRoute.model, signal)
      capacity = capacityFromInfo(info, header, `${conversationRoute.provider}/${conversationRoute.model}`)
    }
    const maxTokens = await resolveSummaryMaxTokens(
      this.ctx.llm,
      this.settingsConfig,
      policyTarget,
      summaryTarget,
      capacity,
      signal,
    )

    const messages = [
      ...stripReasoningForSummary(input.messages, summaryTarget),
      { role: 'user', content: [{ type: 'text', text: PRUNING_INSTRUCTION }] },
    ]
    const assembler = new BlockAssembler()
    const options = {
      provider: summaryTarget.provider,
      model: summaryTarget.model,
      messages,
      toolHistory: agent.session.toolHistory(),
      ...input.tools === undefined ? {} : { tools: [...input.tools] },
      maxTokens,
      sessionId: agent.session.id,
      purpose: 'compaction',
      ...signal === undefined ? {} : { signal },
    }
    for await (const chunk of this.ctx.llm.stream(options)) assembler.push(chunk)
    const error = finishError(assembler.finish)
    if (error !== undefined) throw error

    const rawOutput = assembler.blocks()
    const summary = summaryText(rawOutput)
    if (!summary.some(block => block.text.trim().length > 0)) {
      throw new Error('summarization produced no text summary content')
    }
    return {
      summary,
      rawOutput,
      llmStreamCall: true,
      provider: options.provider,
      model: options.model,
      maxTokens: options.maxTokens,
      ...assembler.usage === undefined ? {} : { usage: assembler.usage },
    }
  }
}

export default FreehandLikeCompactionEngine
