/**
 * Context-pruning compaction defaults and per-target policy resolution.
 *
 * The plugin no longer inherits the official 0.8 / 65536 / 0.16 defaults.
 * For a target model with context window W and reserved output O:
 *   - safety headroom B defaults to max(0, W - 2O)
 *   - threshold ratio defaults to 1, so the trigger T = W - O - B = O
 *     whenever O <= W / 2 (and T = W - O when O > W / 2)
 *   - compaction output cap defaults to O
 *   - verbatim retention ratio is a fraction of the resolved trigger threshold T
 *     (retainTokens = floor(T * retainRatio)), not of the message budget
 *   - verbatim retention defaults to 0 tokens
  * Explicit settings always override these defaults.
 */

export const DEFAULT_THRESHOLD_RATIO = 1
export const DEFAULT_RETAIN_TOKENS = 0
export const DEFAULT_PLAN_RETRIES = 1
export const DEFAULT_COMPACTION_RETRIES = 1
export const DEFAULT_MAX_OVERFLOW_RETRIES = 1

/** Target-specific configuration failure, mirroring the official error shape. */
export class CompactionConfigError extends Error {
  constructor(targetKey, message) {
    super(message)
    this.name = 'CompactionConfigError'
    this.targetKey = targetKey
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Deep-clone plain objects/arrays so callers cannot mutate shared config. */
export function cloneConfigValue(value) {
  if (Array.isArray(value)) return value.map(entry => cloneConfigValue(entry))
  if (isPlainObject(value)) {
    const out = {}
    for (const [key, entry] of Object.entries(value)) out[key] = cloneConfigValue(entry)
    return out
  }
  return value
}

function isPositiveInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function isNonNegativeInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isRatio(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1
}

/**
 * Normalize one model's capacity into the plugin's default budgets.
 * @param {number} contextWindow - model context window W.
 * @param {number|undefined} rawOutputTokens - reserved output O (header cap or adapter default).
 * @param {string} targetKey - provider/model label for diagnostics.
 * @returns normalized capacity and default budgets.
 */
export function normalizeCapacity(contextWindow, rawOutputTokens, targetKey = '') {
  if (!isPositiveInteger(contextWindow)) {
    throw new CompactionConfigError(
      targetKey,
      `compaction: contextWindow (${String(contextWindow)}) must be a positive integer`,
    )
  }
  let outputTokens = typeof rawOutputTokens === 'number' && Number.isFinite(rawOutputTokens)
    ? Math.floor(rawOutputTokens)
    : 0
  if (outputTokens < 0) {
    throw new CompactionConfigError(
      targetKey,
      `compaction: reserved output tokens (${String(rawOutputTokens)}) must be a non-negative integer`,
    )
  }
  if (outputTokens === 0) {
    // Adapters without a declared output cap still need a positive cap for the
    // pruning call; fall back to one third of the window, matching the
    // headroom intuition behind the default formula.
    outputTokens = Math.max(1, Math.floor(contextWindow / 3))
  }
  if (outputTokens >= contextWindow) {
    throw new CompactionConfigError(
      targetKey,
      `compaction: ${targetKey || 'target'} reserves ${outputTokens} output tokens of its `
      + `${contextWindow}-token context window, leaving no message budget`,
    )
  }
  const messageBudget = contextWindow - outputTokens
  const defaultHeadroomTokens = Math.max(0, contextWindow - 2 * outputTokens)
  const defaultThresholdTokens = contextWindow - outputTokens - defaultHeadroomTokens
  return {
    contextWindow,
    outputTokens,
    messageBudget,
    defaultHeadroomTokens,
    defaultThresholdTokens,
    defaultMaxTokens: outputTokens,
  }
}

/**
 * Compute the settings-page defaults for one model's resolved window info.
 * @param {object|null|undefined} info - result of llm.resolveModelInfo or /model-info.
 * @returns defaults object, or null when the window is unavailable.
 */
export function modelDefaultsFromInfo(info) {
  if (!isPlainObject(info) || info.found === false) return null
  const contextWindow = info.contextWindow
  if (!isPositiveInteger(contextWindow) || contextWindow <= 1) return null
  const rawOutput = typeof info.defaultMaxTokens === 'number' && Number.isFinite(info.defaultMaxTokens)
    ? Math.floor(info.defaultMaxTokens)
    : 0
  let outputTokens = rawOutput > 0 && rawOutput < contextWindow
    ? rawOutput
    : Math.max(1, Math.floor(contextWindow / 3))
  if (outputTokens >= contextWindow) outputTokens = Math.max(1, Math.floor(contextWindow / 3))
  const headroomTokens = Math.max(0, contextWindow - 2 * outputTokens)
  return {
    thresholdRatio: DEFAULT_THRESHOLD_RATIO,
    headroomTokens,
    retainTokens: DEFAULT_RETAIN_TOKENS,
    maxTokens: outputTokens,
    summarizationProvider: '',
    summarizationModel: '',
    planRetries: DEFAULT_PLAN_RETRIES,
    compactionRetries: DEFAULT_COMPACTION_RETRIES,
    maxOverflowRetries: DEFAULT_MAX_OVERFLOW_RETRIES,
    auto: true,
  }
}

/**
 * Merge global settings and an exact provider/model policy into explicit
 * overrides. Undefined fields mean "use the model-dependent default".
 * The maxTokens cascade mirrors the existing settings-page preview:
 * an explicit maxTokens wins; otherwise an explicit headroom at the same
 * scope becomes the cap; otherwise the model default O applies.
 */
export function resolveTargetOverrides(rawConfig, target) {
  const global = isPlainObject(rawConfig) ? rawConfig : {}
  const policies = Array.isArray(global.modelPolicies) ? global.modelPolicies : []
  const matchedPolicy = policies.find(entry => (
    isPlainObject(entry) && entry.provider === target.provider && entry.model === target.model
  ))
  const policy = matchedPolicy ?? {}

  const thresholdRatio = policy.thresholdRatio ?? global.thresholdRatio
  const headroomTokens = policy.headroomTokens ?? global.headroomTokens

  let retention
  if (policy.retainTokens !== undefined) retention = { retainTokens: policy.retainTokens }
  else if (policy.retainRatio !== undefined) retention = { retainRatio: policy.retainRatio }
  else if (global.retainTokens !== undefined) retention = { retainTokens: global.retainTokens }
  else if (global.retainRatio !== undefined) retention = { retainRatio: global.retainRatio }

  let maxTokens
  if (policy.maxTokens !== undefined) maxTokens = policy.maxTokens
  else if (global.maxTokens !== undefined) maxTokens = global.maxTokens
  else if (policy.headroomTokens !== undefined) maxTokens = policy.headroomTokens
  else if (global.headroomTokens !== undefined) maxTokens = global.headroomTokens

  // 单模型方案卡：摘要模型留空时默认就是该卡片选择的模型，不继承全局摘要模型；
  // 没有命中方案卡时，才回退到全局显式摘要模型（再留空则由调用方回退到当前会话模型）。
  const policySummaryProvider = typeof policy.summarizationProvider === 'string' ? policy.summarizationProvider : ''
  const policySummaryModel = typeof policy.summarizationModel === 'string' ? policy.summarizationModel : ''
  const globalSummaryProvider = typeof global.summarizationProvider === 'string' ? global.summarizationProvider : ''
  const globalSummaryModel = typeof global.summarizationModel === 'string' ? global.summarizationModel : ''
  let summarizationProvider = ''
  let summarizationModel = ''
  if (matchedPolicy !== undefined) {
    if (policySummaryProvider.length > 0 && policySummaryModel.length > 0) {
      summarizationProvider = policySummaryProvider
      summarizationModel = policySummaryModel
    } else {
      summarizationProvider = typeof policy.provider === 'string' ? policy.provider : ''
      summarizationModel = typeof policy.model === 'string' ? policy.model : ''
    }
  } else if (globalSummaryProvider.length > 0 && globalSummaryModel.length > 0) {
    summarizationProvider = globalSummaryProvider
    summarizationModel = globalSummaryModel
  }
  return {
    thresholdRatio,
    headroomTokens,
    retention,
    maxTokens,
    summarizationProvider,
    summarizationModel,
    planRetries: policy.planRetries ?? global.planRetries ?? DEFAULT_PLAN_RETRIES,
    compactionRetries: policy.compactionRetries ?? global.compactionRetries ?? DEFAULT_COMPACTION_RETRIES,
    maxOverflowRetries: policy.maxOverflowRetries ?? global.maxOverflowRetries ?? DEFAULT_MAX_OVERFLOW_RETRIES,
  }
}

/**
 * Resolve one target's concrete pressure/retention/output budgets.
 * @param {object} rawConfig - validated raw settings overrides.
 * @param {{provider: string, model: string}} target - routed conversation model.
 * @param {{contextWindow: number, outputTokens?: number}} capacityInput - model capacity.
 * @returns concrete spec used by the engine.
 */
export function resolveTargetSpec(rawConfig, target, capacityInput) {
  const targetKey = `${target.provider}/${target.model}`
  const capacity = normalizeCapacity(capacityInput.contextWindow, capacityInput.outputTokens, targetKey)
  const merged = resolveTargetOverrides(rawConfig, target)

  const thresholdRatio = merged.thresholdRatio ?? DEFAULT_THRESHOLD_RATIO
  const headroomTokens = merged.headroomTokens ?? capacity.defaultHeadroomTokens
  const retention = merged.retention ?? { retainTokens: DEFAULT_RETAIN_TOKENS }
  const maxTokens = merged.maxTokens ?? capacity.defaultMaxTokens
  const planRetries = merged.planRetries
  const compactionRetries = merged.compactionRetries
  const maxOverflowRetries = merged.maxOverflowRetries

  if (!isRatio(thresholdRatio)) {
    throw new CompactionConfigError(targetKey, `compaction: thresholdRatio (${String(thresholdRatio)}) must be a number in (0, 1]`)
  }
  if (!isNonNegativeInteger(headroomTokens)) {
    throw new CompactionConfigError(targetKey, `compaction: headroomTokens (${String(headroomTokens)}) must be a non-negative integer`)
  }
  if (!isPositiveInteger(maxTokens)) {
    throw new CompactionConfigError(targetKey, `compaction: maxTokens (${String(maxTokens)}) must be a positive integer`)
  }
  if (!isNonNegativeInteger(planRetries)) {
    throw new CompactionConfigError(targetKey, 'compaction: planRetries (' + String(planRetries) + ') must be a non-negative integer')
  }
  if (!isNonNegativeInteger(compactionRetries)) {
    throw new CompactionConfigError(targetKey, `compaction: compactionRetries (${String(compactionRetries)}) must be a non-negative integer`)
  }
  if (!isNonNegativeInteger(maxOverflowRetries)) {
    throw new CompactionConfigError(targetKey, `compaction: maxOverflowRetries (${String(maxOverflowRetries)}) must be a non-negative integer`)
  }

  const pressureBudget = capacity.messageBudget - headroomTokens
  if (pressureBudget <= 0) {
    throw new CompactionConfigError(
      targetKey,
      `compaction: ${targetKey} reserves ${capacity.outputTokens} output tokens and ${headroomTokens} `
      + `headroom tokens of its ${capacity.contextWindow}-token context window, leaving no pressure budget`,
    )
  }
  const thresholdTokens = Math.floor(Math.min(capacity.contextWindow * thresholdRatio, pressureBudget))

  let retainTokens
  if (retention.retainTokens !== undefined) {
    if (!isNonNegativeInteger(retention.retainTokens)) {
      throw new CompactionConfigError(targetKey, `compaction: retainTokens (${String(retention.retainTokens)}) must be a non-negative integer`)
    }
    retainTokens = retention.retainTokens
  } else {
    if (!isRatio(retention.retainRatio)) {
      throw new CompactionConfigError(targetKey, `compaction: retainRatio (${String(retention.retainRatio)}) must be a number in (0, 1]`)
    }
    retainTokens = Math.floor(thresholdTokens * retention.retainRatio)
  }

  if (retainTokens >= thresholdTokens) {
    throw new CompactionConfigError(
      targetKey,
      `compaction: ${targetKey} retainTokens (${retainTokens}) must be less than threshold tokens ${thresholdTokens}`,
    )
  }

  return {
    target: { provider: target.provider, model: target.model },
    contextWindow: capacity.contextWindow,
    outputTokens: capacity.outputTokens,
    thresholdRatio,
    headroomTokens,
    thresholdTokens,
    retainTokens,
    summarizationProvider: merged.summarizationProvider,
    summarizationModel: merged.summarizationModel,
    maxTokens,
    planRetries,
    compactionRetries,
    maxOverflowRetries,
  }
}

/**
 * Build the shape BasicCompactionEngine's inherited automatic listeners read
 * from `this.config` (notably per-target maxOverflowRetries). Capacity-dependent
 * defaults are placeholders here because the plugin resolves them per target.
 */
export function legacyEngineConfig(rawConfig) {
  const raw = isPlainObject(rawConfig) ? rawConfig : {}
  const retention = raw.retainTokens !== undefined
    ? { retainTokens: raw.retainTokens }
    : raw.retainRatio !== undefined
      ? { retainRatio: raw.retainRatio }
      : { retainTokens: DEFAULT_RETAIN_TOKENS }
  return {
    thresholdRatio: raw.thresholdRatio ?? DEFAULT_THRESHOLD_RATIO,
    headroomTokens: raw.headroomTokens ?? 0,
    ...retention,
    summarizationProvider: raw.summarizationProvider ?? '',
    summarizationModel: raw.summarizationModel ?? '',
    maxTokens: raw.maxTokens ?? 1,
    planRetries: raw.planRetries ?? DEFAULT_PLAN_RETRIES,
    compactionRetries: raw.compactionRetries ?? DEFAULT_COMPACTION_RETRIES,
    maxOverflowRetries: raw.maxOverflowRetries ?? DEFAULT_MAX_OVERFLOW_RETRIES,
    modelPolicies: Array.isArray(raw.modelPolicies) ? cloneConfigValue(raw.modelPolicies) : [],
    auto: raw.auto !== false,
  }
}
