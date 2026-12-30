/**
 * 紧凑 PTC root registry。
 *
 * 继承官方 PtcToolRegistry，保留相同的注册、绑定与执行语义；只在本实例上：
 * - 把 tools:sdk 的模型可见文本拆成：官方固定前半截 + 紧凑签名/类型，移除全部工具与参数注释；
 * - 把同一份 bindings 快照渲染出的注释交给 <tool-contract> 上下文消息，与 tools:sdk
 *   使用同一 section 身份与同一套报旧语义，压缩后按当前快照重建；
 * - 把模型可见的 run_code 入口压成最小框架（空 description、参数结构保留但
 *   去掉全部 description 文案）；execute / output / presentCall 等执行回调不变。
 */

import { createHash } from 'node:crypto'
import { RUN_CODE_NAME } from '@deepseek-ai/dsh-tools'
import { Config as PtcConfig, PtcToolRegistry } from '@deepseek-ai/dsh-tool-registry-ptc'
import { renderCompactSdkParts } from './ptc-sdk.js'
import { installToolContract } from './tool-contract.js'
import { createMcpVisibilityFilter } from './mcp-modes.js'

export { PtcConfig as Config }
export const name = 'freehand-like-ptc-registry'
export const inject = ['tools', 'systemPrompt', 'ptcRuntime']

export const MINIMAL_RUN_CODE_DESCRIPTION = ''

/** Resolve the active PTC runtime program format for the official SDK preamble; fall back when unavailable. */
function resolveProgramFormat(registry) {
  let runtime
  try {
    runtime = registry.options?.runtime ?? registry.ctx?.get?.('ptcRuntime')
  } catch {
    runtime = undefined
  }
  const format = runtime?.programFormat
  return typeof format === 'string' && format.length > 0 ? format : 'function-body'
}

/** 0.4.1 受限 PTC 运行时下，内层绑定不暴露逐调用沙箱升级参数（由最外层 run_code 统一升级）。 */
function resolveConfine(registry) {
  try {
    const runtime = registry.options?.runtime ?? registry.ctx?.get?.('ptcRuntime')
    return runtime?.sandboxMode !== undefined
  } catch {
    return false
  }
}

/**
 * Recursively remove schema-node description annotations while preserving the
 * properties map itself (a parameter may legitimately be named description).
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

/** Detect any schema-node description annotation that survived compaction. */
export function hasDescriptionAnnotation(value) {
  if (Array.isArray(value)) return value.some(hasDescriptionAnnotation)
  if (value === null || typeof value !== 'object') return false
  for (const [key, child] of Object.entries(value)) {
    if (key === 'description' && typeof child === 'string') return true
    if (hasDescriptionAnnotation(child)) return true
  }
  return false
}

/** Build the minimal model-facing copy of run_code; execution callbacks stay untouched. */
export function compactRunCodeEntry(entry) {
  return {
    ...entry,
    description: MINIMAL_RUN_CODE_DESCRIPTION,
    parameters: stripSchemaDescriptions(entry.parameters),
  }
}

function snapshotDigest(framework, contract) {
  return createHash('sha256')
    .update(framework)
    .update('\0')
    .update(contract)
    .digest('hex')
}

export class CompactPtcToolRegistry extends PtcToolRegistry {
  constructor(ctx, options) {
    super(ctx, options)
    const original = this.entry
    if (original === undefined || original === null) {
      throw new Error('freehand-like-ptc-registry: official PtcToolRegistry no longer exposes a replaceable run_code entry')
    }

    // Base methods (get/getAll/declaredBy and the visible callback) read this.entry
    // dynamically, so replacing it before mount keeps one stable identity everywhere.
    this.entry = compactRunCodeEntry(original)

    // Per-agent snapshot rendered during the same systemPrompt assembly that builds
    // tools:sdk. The pre-step injector reads it without recomputing bindings.
    this.contractSnapshots = new WeakMap()

    // 由 apply() 设置：返回一个按当前 MCP 开关判断工具是否可见的过滤函数。
    this.toolFilter = undefined

    // Fail loudly at preset activation if an upstream registry change makes this
    // model-facing compaction stop taking effect.
    const visible = this.get(RUN_CODE_NAME)
    if (visible !== this.entry) {
      throw new Error('freehand-like-ptc-registry: run_code entry replacement did not take effect')
    }
    if (visible.description !== MINIMAL_RUN_CODE_DESCRIPTION
      || hasDescriptionAnnotation(visible.parameters)) {
      throw new Error('freehand-like-ptc-registry: run_code description compaction failed')
    }
  }

  /** Return the contract snapshot captured for this agent's current step. */
  contractSnapshot(agent) {
    return this.contractSnapshots.get(agent)
  }

  // 隐藏被当前 MCP 开关挡掉的工具（含已加载到 agent 作用域里的工具）。
  declaredBindings(toolStep) {
    const declared = super.declaredBindings(toolStep)
    const filter = this.toolFilter?.()
    if (filter === undefined) return declared
    const visible = new Map()
    for (const [name, definition] of declared) {
      if (filter(name)) visible.set(name, definition)
    }
    return visible
  }

  bindings(scope, toolStep) {
    const list = super.bindings(scope, toolStep)
    const filter = this.toolFilter?.()
    if (filter === undefined) return list
    return list.filter(definition => filter(definition.name))
  }

  renderSdk(toolStep) {
    const programFormat = resolveProgramFormat(this)
    if (toolStep === undefined) return renderCompactSdkParts([], { programFormat }).framework

    const bindings = this.bindings(toolStep.agent, toolStep)
    const parts = renderCompactSdkParts(bindings, { programFormat, confine: resolveConfine(this) })
    if (toolStep.agent !== undefined) {
      this.contractSnapshots.set(toolStep.agent, {
        framework: parts.framework,
        contract: parts.contract,
        digest: snapshotDigest(parts.framework, parts.contract),
      })
    }
    return parts.framework
  }
}

export function apply(ctx, config = {}) {
  const registry = new CompactPtcToolRegistry(ctx, {
    name: RUN_CODE_NAME,
    config,
    host: 'bound',
  })
  registry.toolFilter = () => createMcpVisibilityFilter(ctx)
  registry.mountRoot()

  // assembly 完成后（在 prompt.js 白名单删段之前）用本次实际 sections 重建契约，
  // 让直接注册的 guidance section（如 tool:bash、tool:jobs）跟着放行工具进入各自契约条目。
  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const result = await next()
    try {
      const agent = context?.agent
      const toolStep = context?.toolStep
      if (agent !== undefined && toolStep !== undefined && registry.contractSnapshot(agent) !== undefined) {
        const bindings = registry.bindings(agent, toolStep)
        const parts = renderCompactSdkParts(bindings, {
          programFormat: resolveProgramFormat(registry),
          confine: resolveConfine(registry),
          sections: result?.sections,
        })
        registry.contractSnapshots.set(agent, {
          framework: parts.framework,
          contract: parts.contract,
          digest: snapshotDigest(parts.framework, parts.contract),
        })
      }
    } catch (error) {
      ctx.logger?.warn?.('freehand-like/ptc-registry: contract rebuild failed: '
        + (error instanceof Error ? error.message : String(error)))
    }
    return result
  })

  installToolContract(ctx, (agent) => registry.contractSnapshot(agent))
}

