/**
 * 紧凑 PTC root registry。
 *
 * 继承官方 PtcToolRegistry，保留相同的注册、绑定与执行语义；只在本实例上：
 * - 把 tools:sdk 换成本地紧凑渲染；
 * - 把模型可见的 run_code 入口压成最小框架（空 description、参数结构保留但
 *   去掉全部 description 文案）；execute / output / presentCall 等执行回调不变。
 */

import { RUN_CODE_NAME } from '@deepseek-ai/dsh-tools'
import { Config as PtcConfig, PtcToolRegistry } from '@deepseek-ai/dsh-tool-registry-ptc'
import { renderCompactSdk } from './ptc-sdk.js'

export { PtcConfig as Config }
export const name = 'freehand-like-ptc-registry'
export const inject = ['tools', 'systemPrompt', 'ptcRuntime']

export const MINIMAL_RUN_CODE_DESCRIPTION = ''

/**
 * Recursively remove schema-node `description` annotations while preserving the
 * `properties` map itself (a parameter may legitimately be named `description`).
 */
export function stripSchemaDescriptions(schema) {
  if (Array.isArray(schema)) return schema.map(stripSchemaDescriptions)
  if (schema === null || typeof schema !== 'object') return schema

  const out = {}
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'description') continue
    if (key === 'properties' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const properties = {}
      for (const [name, child] of Object.entries(value)) {
        properties[name] = stripSchemaDescriptions(child)
      }
      out[key] = properties
      continue
    }
    if (key === 'items' || key === 'additionalProperties') {
      out[key] = typeof value === 'boolean' ? value : stripSchemaDescriptions(value)
      continue
    }
    if (key === 'oneOf' || key === 'anyOf' || key === 'allOf') {
      out[key] = Array.isArray(value) ? value.map(stripSchemaDescriptions) : value
      continue
    }
    out[key] = value
  }
  return out
}

/** Build the minimal model-facing copy of run_code; execution callbacks stay untouched. */
export function compactRunCodeEntry(entry) {
  return {
    ...entry,
    description: MINIMAL_RUN_CODE_DESCRIPTION,
    parameters: stripSchemaDescriptions(entry.parameters),
  }
}

export class CompactPtcToolRegistry extends PtcToolRegistry {
  constructor(ctx, options) {
    super(ctx, options)
    // Base methods (get/getAll/declaredBy and the visible callback) read this.entry
    // dynamically, so replacing it before mount keeps one stable identity everywhere.
    this.entry = compactRunCodeEntry(this.entry)
  }

  renderSdk(toolStep) {
    if (toolStep === undefined) return renderCompactSdk([])
    return renderCompactSdk(this.bindings(toolStep.agent, toolStep))
  }
}

export function apply(ctx, config = {}) {
  new CompactPtcToolRegistry(ctx, {
    name: RUN_CODE_NAME,
    config,
    host: 'bound',
  }).mountRoot()
}
