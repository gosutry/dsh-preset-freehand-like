/**
 * freehand-like 设置读取、校验与解析。
 *
 * 原始值先做严格校验；不再用官方 BasicCompactionEngine 填充 0.8 / 65536 / 0.16
 * 那套默认值。未填写的字段保持未设置，由压缩引擎按目标模型的窗口与最大输出
 * 动态解析（见 compaction-config.js）。
 */

import { cloneConfigValue } from './compaction-config.js'

// 设置行 ID，与 cordis.patch.yml 及前端 configForms 保持一致。
export const SETTINGS_ROW_ID = 'freehand-like-settings'

// 模型覆盖中允许出现的可选字段；其余字段视为未知字段。
export const POLICY_OPTIONAL_KEYS = Object.freeze([
  'thresholdRatio',
  'headroomTokens',
  'retainRatio',
  'retainTokens',
  'summarizationProvider',
  'summarizationModel',
  'maxTokens',
  'planRetries',
  'compactionRetries',
  'maxOverflowRetries',
])

const POLICY_KEYS = new Set(['provider', 'model', ...POLICY_OPTIONAL_KEYS])

// 顶层设置允许的字段。
const CONFIG_KEYS = new Set([
  'auto',
  'mcpAllowEager',
  'mcpAllowOnDemand',
  'thresholdRatio',
  'headroomTokens',
  'retainRatio',
  'retainTokens',
  'maxTokens',
  'summarizationProvider',
  'summarizationModel',
  'planRetries',
  'compactionRetries',
  'maxOverflowRetries',
  'modelPolicies',
])

/**
 * 设置校验错误：携带全部错误消息，HTTP 路由会将其转换为可读响应。
 */
export class SettingsValidationError extends Error {

  constructor(messages, options) {
    super(messages.join('; '), options)
    this.name = 'SettingsValidationError'
    this.code = 'INVALID_FREEHAND_LIKE_SETTINGS'
    this.messages = [...messages]
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function isRatio(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1
}

function isNonNegativeInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isPositiveInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

// 摘要服务商与模型必须同时填写或同时留空；与宿主一致，不 trim 字符串。
function checkSummarizationPair(messages, prefix, source) {
  const provider = source.summarizationProvider
  const model = source.summarizationModel
  let invalidType = false
  if (provider !== undefined && typeof provider !== 'string') {
    messages.push(`${prefix}summarizationProvider 必须是字符串`)
    invalidType = true
  }
  if (model !== undefined && typeof model !== 'string') {
    messages.push(`${prefix}summarizationModel 必须是字符串`)
    invalidType = true
  }
  if (invalidType) return
  if (provider === undefined && model === undefined) return
  if (provider === undefined || model === undefined
    || (provider.length === 0) !== (model.length === 0)) {
    messages.push(`${prefix}summarizationProvider 和 summarizationModel 必须成对填写`)
  }
}

// 校验比例、token 上限、重试次数等公共字段。
function checkPolicyFields(messages, prefix, source, allowedKeys) {
  if (!isPlainObject(source)) {
    messages.push(`${prefix}必须是对象`)
    return
  }
  if (allowedKeys !== undefined) {
    for (const key of Object.keys(source)) {
      if (!allowedKeys.has(key)) messages.push(`${prefix}包含未知字段 ${key}`)
    }
  }
  if (source.thresholdRatio !== undefined && !isRatio(source.thresholdRatio)) {
    messages.push(`${prefix}thresholdRatio 必须是 (0, 1] 之间的数字`)
  }
  if (source.headroomTokens !== undefined && !isNonNegativeInteger(source.headroomTokens)) {
    messages.push(`${prefix}headroomTokens 必须是非负整数`)
  }
  if (source.retainRatio !== undefined && !isRatio(source.retainRatio)) {
    messages.push(`${prefix}retainRatio 必须是 (0, 1] 之间的数字`)
  }
  if (source.retainTokens !== undefined && !isNonNegativeInteger(source.retainTokens)) {
    messages.push(`${prefix}retainTokens 必须是非负整数`)
  }
  if (source.retainRatio !== undefined && source.retainTokens !== undefined) {
    messages.push(`${prefix}retainRatio 和 retainTokens 不能同时设置`)
  }
  if (source.maxTokens !== undefined && !isPositiveInteger(source.maxTokens)) {
    messages.push(`${prefix}maxTokens 必须是正整数`)
  }
  if (source.planRetries !== undefined && !isNonNegativeInteger(source.planRetries)) {
    messages.push(prefix + 'planRetries 必须是非负整数')
  }
  if (source.compactionRetries !== undefined && !isNonNegativeInteger(source.compactionRetries)) {
    messages.push(`${prefix}compactionRetries 必须是非负整数`)
  }
  if (source.maxOverflowRetries !== undefined && !isNonNegativeInteger(source.maxOverflowRetries)) {
    messages.push(`${prefix}maxOverflowRetries 必须是非负整数`)
  }
  checkSummarizationPair(messages, prefix, source)
}

// 去掉值为 undefined 的键，避免覆盖层里出现无意义字段。
function explicitObject(source) {
  const out = {}
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) out[key] = value
  }
  return out
}

/**
 * 从 Cordis 配置对象读取原始设置；兼容值本身是带 get() 的配置包装器。
 */
export function readRawSettings(config) {
  const raw = {}
  raw.auto = valueOf(config, 'auto')
  raw.mcpAllowEager = valueOf(config, 'mcpAllowEager')
  raw.mcpAllowOnDemand = valueOf(config, 'mcpAllowOnDemand')
  raw.thresholdRatio = valueOf(config, 'thresholdRatio')
  raw.headroomTokens = valueOf(config, 'headroomTokens')
  raw.retainRatio = valueOf(config, 'retainRatio')
  raw.retainTokens = valueOf(config, 'retainTokens')
  raw.maxTokens = valueOf(config, 'maxTokens')
  raw.planRetries = valueOf(config, 'planRetries')
  raw.summarizationProvider = valueOf(config, 'summarizationProvider')
  raw.summarizationModel = valueOf(config, 'summarizationModel')
  raw.compactionRetries = valueOf(config, 'compactionRetries')
  raw.maxOverflowRetries = valueOf(config, 'maxOverflowRetries')
  const policies = valueOf(config, 'modelPolicies')
  raw.modelPolicies = Array.isArray(policies)
    ? policies.map(entry => isPlainObject(entry) ? { ...entry } : entry)
    : policies
  for (const key of Object.keys(raw)) {
    if (raw[key] === undefined) delete raw[key]
  }
  return raw
}

// 兼容配置字段是包装对象（有 get()）或普通值。
function valueOf(config, key) {
  const holder = config !== null && config !== undefined ? config[key] : undefined
  if (holder !== null && typeof holder === 'object' && typeof holder.get === 'function') {
    return holder.get()
  }
  return holder
}

/**
 * 校验原始设置并解析为原始覆盖层（不填充模型相关默认值）。
 * @returns 规范化设置视图 + 引擎使用的 engineConfig
 */
export function validateAndResolve(raw = {}) {
  if (!isPlainObject(raw)) throw new SettingsValidationError(['设置必须是对象'])
  const messages = []
  const overrides = {}

  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue
    if (!CONFIG_KEYS.has(key)) {
      messages.push(`未知字段 ${key}`)
      continue
    }
    if (key === 'modelPolicies') {
      if (!Array.isArray(value)) {
        messages.push('modelPolicies 必须是数组')
      } else {
        overrides.modelPolicies = value.map((entry, index) => {
          if (!isPlainObject(entry)) {
            messages.push(`modelPolicies[${index}] 必须是对象`)
            return entry
          }
          return explicitObject(entry)
        })
      }
      continue
    }
    overrides[key] = value
  }

  if (overrides.auto !== undefined && typeof overrides.auto !== 'boolean') {
    messages.push('auto 必须是布尔值')
  }
  if (overrides.mcpAllowEager !== undefined && typeof overrides.mcpAllowEager !== 'boolean') {
    messages.push('mcpAllowEager 必须是布尔值')
  }
  if (overrides.mcpAllowOnDemand !== undefined && typeof overrides.mcpAllowOnDemand !== 'boolean') {
    messages.push('mcpAllowOnDemand 必须是布尔值')
  }
  checkPolicyFields(messages, '', overrides)

  if (Array.isArray(overrides.modelPolicies)) {
    const seen = new Set()
    for (let index = 0; index < overrides.modelPolicies.length; index += 1) {
      const policy = overrides.modelPolicies[index]
      const prefix = `modelPolicies[${index}].`
      if (!isPlainObject(policy)) continue
      if (typeof policy.provider !== 'string' || policy.provider.length === 0) {
        messages.push(`${prefix}provider 必须是非空字符串`)
      }
      if (typeof policy.model !== 'string' || policy.model.length === 0) {
        messages.push(`${prefix}model 必须是非空字符串`)
      }
      checkPolicyFields(messages, prefix, policy, POLICY_KEYS)
      if (typeof policy.provider === 'string' && policy.provider.length > 0
        && typeof policy.model === 'string' && policy.model.length > 0) {
        const key = `${policy.provider}\u0000${policy.model}`
        if (seen.has(key)) messages.push(`${prefix}重复的模型 ${policy.provider}/${policy.model}`)
        seen.add(key)
      }
    }
  }

  // 原文保留比例是触发点的比例：100% 会等于触发点，必须小于 1。
  const globalRetention = overrides.retainTokens !== undefined
    ? { retainTokens: overrides.retainTokens }
    : overrides.retainRatio !== undefined
      ? { retainRatio: overrides.retainRatio }
      : { retainTokens: 0 }
  if (globalRetention.retainRatio !== undefined && isRatio(globalRetention.retainRatio)
    && globalRetention.retainRatio >= 1) {
    messages.push(`retainRatio (${globalRetention.retainRatio}) 必须小于 1`)
  }
  if (Array.isArray(overrides.modelPolicies)) {
    for (let index = 0; index < overrides.modelPolicies.length; index += 1) {
      const policy = overrides.modelPolicies[index]
      if (!isPlainObject(policy)) continue
      const policyRetention = policy.retainTokens !== undefined
        ? { retainTokens: policy.retainTokens }
        : policy.retainRatio !== undefined
          ? { retainRatio: policy.retainRatio }
          : globalRetention
      if (policyRetention.retainRatio !== undefined && isRatio(policyRetention.retainRatio)
        && policyRetention.retainRatio >= 1) {
        messages.push(`modelPolicies[${index}].retainRatio (${policyRetention.retainRatio}) 必须小于 1`)
      }
    }
  }

  if (messages.length > 0) throw new SettingsValidationError(messages)

  // 插件默认开启自动压缩；只有用户显式设置了 auto: false 才关闭。
  // MCP 放行开关只给门禁/注册表用，不进压缩引擎的配置。
  const { mcpAllowEager: _mcpAllowEager, mcpAllowOnDemand: _mcpAllowOnDemand, ...compactionOverrides } = overrides
  const engineConfig = cloneConfigValue({
    ...compactionOverrides,
    auto: overrides.auto !== false,
  })
  return {
    ...cloneConfigValue(engineConfig),
    overrides: cloneConfigValue(overrides),
    engineConfig,
  }
}

/** 返回 engineConfig 的深拷贝。 */
export function cloneEngineConfig(resolved) {
  return cloneConfigValue(resolved.engineConfig)
}
