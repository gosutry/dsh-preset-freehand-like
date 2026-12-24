/**
 * 原生模式的紧凑工具根注册表。
 *
 * 继承官方 NativeToolRegistry，保留注册、约束、ToolStep 身份与执行语义；只把模型可见的
 * 工具定义映射成 compact 拷贝：
 * - 去掉工具顶层描述与参数/嵌套参数中的 description 字段；
 * - 保留参数类型、required、enum、const、default、examples；
 * - 同一原始定义始终映射到同一拷贝，保证 get() / getAll() 与 ToolStep 身份一致。
 *
 * 原始定义中的工具说明与参数 description 会在 systemPrompt 组装时被捕获，交给
 * <tool-contract> 上下文注入；该上下文只渲染 description（不重复注入 default/examples）。
 */

import { createHash } from 'node:crypto'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { renderCompactSdkParts } from './ptc-sdk.js'
import { installToolContract } from './tool-contract.js'

export const name = 'freehand-like-native-registry'
export const inject = ['tools']
export const CONTRACT_SECTION_NAME = 'tools:native'

/**
 * Remove description annotations recursively while preserving a property literally
 * named "description". default / examples are parameter metadata and stay intact.
 */
export function stripSchemaDescriptions(schema) {
  if (Array.isArray(schema)) return schema.map(stripSchemaDescriptions)
  if (schema === null || typeof schema !== 'object') return schema

  const out = {}
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'description') continue
    if (key === 'properties' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const properties = {}
      for (const [property, child] of Object.entries(value)) {
        properties[property] = stripSchemaDescriptions(child)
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

function snapshotDigest(framework, contract) {
  return createHash('sha256')
    .update(framework)
    .update('\0')
    .update(contract)
    .digest('hex')
}

export class CompactNativeToolRegistry extends NativeToolRegistry {
  constructor(label = 'a compact native tool registry', config = {}) {
    super(label)
    this.allowed = Array.isArray(config?.allow) ? new Set(config.allow) : undefined
    this.compactByOriginal = new WeakMap()
    this.originalByCompact = new WeakMap()
    this.contractSnapshots = new WeakMap()
  }

  compactDefinition(definition) {
    if (definition === undefined) return undefined
    const cached = this.compactByOriginal.get(definition)
    if (cached !== undefined) return cached

    const compact = {
      ...definition,
      description: '',
      parameters: stripSchemaDescriptions(definition.parameters),
    }
    this.compactByOriginal.set(definition, compact)
    this.originalByCompact.set(compact, definition)
    return compact
  }

  originalOf(definition) {
    return this.originalByCompact.get(definition) ?? definition
  }

  get(name, scope) {
    if (this.allowed !== undefined && !this.allowed.has(name)) return undefined
    return this.compactDefinition(super.get(name, scope))
  }

  getAll(scope) {
    let all = super.getAll(scope)
    if (this.allowed !== undefined) all = all.filter(definition => this.allowed.has(definition.name))
    return all.map(definition => this.compactDefinition(definition))
  }

  recordContractSnapshot(agent, snapshot) {
    this.contractSnapshots.set(agent, snapshot)
  }

  contractSnapshot(agent) {
    return this.contractSnapshots.get(agent)
  }
}

function captureContractSnapshot(root, context) {
  const agent = context?.agent
  const toolStep = context?.toolStep
  if (agent === undefined || toolStep === undefined) return

  const originals = toolStep.declarations.map(definition => root.originalOf(definition))
  const parts = renderCompactSdkParts(originals, { includeMetadata: false })
  const digest = snapshotDigest(parts.framework, parts.contract)
  root.recordContractSnapshot(agent, {
    framework: parts.framework,
    contract: parts.contract,
    digest,
  })
}

export function apply(ctx, config = {}) {
  const root = new CompactNativeToolRegistry('freehand-like native tool registry', config)
  ctx.tools.setRoot(root)

  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const result = await next()
    try {
      captureContractSnapshot(root, context)
    } catch (error) {
      ctx.logger?.warn?.(
        'freehand-like/native-registry: contract snapshot failed: '
        + (error instanceof Error ? error.message : String(error)),
      )
    }
    return result
  })

  installToolContract(
    ctx,
    (agent) => root.contractSnapshot(agent),
    { sectionName: CONTRACT_SECTION_NAME },
  )
}

