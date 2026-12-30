/**
 * freehand-like 设置表单的 Schemastery schema。
 *
 * 所有字段都标记为 volatile，表示修改后无需重启插件，由 loader 热更新触发重新读取。
 */

import Schema from '@deepseek-ai/schemastery'

// 宿主 BasicCompactionEngine 的比例规则是有限数 (0, 1]。
// Schemastery 的 min 含边界，这里用 Number.MIN_VALUE 表示“大于 0”；
// step(Number.MIN_VALUE) 同时拒绝 NaN（宿主 assertRatio 也拒绝非有限数）。
function ratioSchema() {
  return Schema.number().min(Number.MIN_VALUE).max(1).step(Number.MIN_VALUE)
}

// 单个模型覆盖项；未填写的字段继承全局值。
export const ModelPolicy = Schema.object({
  provider: Schema.string().required().min(1),
  model: Schema.string().required().min(1),
  thresholdRatio: ratioSchema(),
  headroomTokens: Schema.number().step(1).min(0),
  retainRatio: ratioSchema(),
  retainTokens: Schema.number().step(1).min(0),
  maxTokens: Schema.number().step(1).min(1),
  summarizationProvider: Schema.string(),
  summarizationModel: Schema.string(),
  planRetries: Schema.number().step(1).min(0),
  compactionRetries: Schema.number().step(1).min(0),
  maxOverflowRetries: Schema.number().step(1).min(0),
})

// 设置页顶层字段；auto 与压缩参数都可热更新。
export const Config = Schema.object({
  auto: Schema.boolean().volatile(),
  mcpAllowEager: Schema.boolean().volatile(),
  mcpAllowOnDemand: Schema.boolean().volatile(),
  thresholdRatio: ratioSchema().volatile(),
  headroomTokens: Schema.number().step(1).min(0).volatile(),
  retainRatio: ratioSchema().volatile(),
  retainTokens: Schema.number().step(1).min(0).volatile(),
  maxTokens: Schema.number().step(1).min(1).volatile(),
  summarizationProvider: Schema.string().volatile(),
  summarizationModel: Schema.string().volatile(),
  planRetries: Schema.number().step(1).min(0).volatile(),
  compactionRetries: Schema.number().step(1).min(0).volatile(),
  maxOverflowRetries: Schema.number().step(1).min(0).volatile(),
  modelPolicies: Schema.array(ModelPolicy).volatile(),
})
