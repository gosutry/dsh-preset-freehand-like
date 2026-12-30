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
import { createMcpVisibilityFilter } from './mcp-modes.js'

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
    // 由 apply() 设置：返回一个按当前 MCP 开关判断工具是否可见的过滤函数。
    this.toolFilter = undefined
    this.compactByOriginal = new WeakMap()
    this.originalByCompact = new WeakMap()
    this.originalByName = new Map()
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
    if (typeof definition.name === 'string' && definition.name.length > 0) {
      this.originalByName.set(definition.name, definition)
    }
    return compact
  }

  // 沿 exec-host 等包装层的 origin 链找回本注册表的压缩版，再映射回原始定义。
  originalOf(definition) {
    let current = definition
    const seen = new Set()
    while (current !== null && typeof current === 'object' && !seen.has(current)) {
      const original = this.originalByCompact.get(current)
      if (original !== undefined) return original
      seen.add(current)
      current = current.origin
    }
    return definition
  }

  // 解析模型声明对应的原始定义：origin 链 → 同名 + 参数结构校验。
  resolveDeclaration(definition) {
    const byOrigin = this.originalOf(definition)
    if (byOrigin !== definition) return { original: byOrigin, resolved: true }
    const name = definition !== null && typeof definition === 'object' ? definition.name : undefined
    if (typeof name === 'string' && name.length > 0) {
      const candidate = this.originalByName.get(name)
      if (candidate !== undefined && candidate !== definition && compatibleParameters(definition, candidate)) {
        return { original: candidate, resolved: true }
      }
    }
    return { original: definition, resolved: false }
  }

  get(name, scope) {
    if (this.allowed !== undefined && !this.allowed.has(name)) return undefined
    const filter = this.toolFilter?.()
    if (filter !== undefined && !filter(name)) return undefined
    return this.compactDefinition(super.get(name, scope))
  }

  getAll(scope) {
    let all = super.getAll(scope)
    if (this.allowed !== undefined) all = all.filter(definition => this.allowed.has(definition.name))
    const filter = this.toolFilter?.()
    if (filter !== undefined) all = all.filter(definition => filter(definition.name))
    return all.map(definition => this.compactDefinition(definition))
  }

  recordContractSnapshot(agent, snapshot) {
    this.contractSnapshots.set(agent, snapshot)
  }

  contractSnapshot(agent) {
    return this.contractSnapshots.get(agent)
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// 同名兜底的结构校验：类型、required 相同，原定义已有的参数在声明里都存在（允许包装层附加参数）。
function compatibleParameters(declaration, original) {
  const declared = declaration?.parameters
  const base = original?.parameters
  if (!isRecord(declared) || !isRecord(base)) return false
  if (declared.type !== base.type) return false
  const sortNames = value => [...new Set(Array.isArray(value) ? value : [])].sort()
  const want = sortNames(base.required)
  const have = sortNames(declared.required)
  if (want.length !== have.length || want.some((name, index) => name !== have[index])) return false
  const haveProps = isRecord(declared.properties) ? declared.properties : {}
  const wantProps = isRecord(base.properties) ? base.properties : {}
  return Object.keys(wantProps).every(name => Object.prototype.hasOwnProperty.call(haveProps, name))
}

// 把源 schema 里被剥掉的 description 补回目标 schema；目标已有的非空描述不覆盖，不增删字段。
function fillSchemaDescriptions(target, source) {
  if (target === null || typeof target !== 'object' || source === null || typeof source !== 'object') return target
  if (Array.isArray(target)) {
    if (!Array.isArray(source)) return target
    return target.map((child, index) => fillSchemaDescriptions(child, source[index]))
  }
  const out = { ...target }
  if ((typeof out.description !== 'string' || out.description.length === 0)
    && typeof source.description === 'string' && source.description.length > 0) {
    out.description = source.description
  }
  if (isRecord(out.properties) && isRecord(source.properties)) {
    const properties = {}
    for (const [name, child] of Object.entries(out.properties)) {
      properties[name] = Object.prototype.hasOwnProperty.call(source.properties, name)
        ? fillSchemaDescriptions(child, source.properties[name])
        : child
    }
    out.properties = properties
  }
  if (out.items !== null && typeof out.items === 'object' && source.items !== null && typeof source.items === 'object') {
    out.items = fillSchemaDescriptions(out.items, source.items)
  }
  if (out.additionalProperties !== null && typeof out.additionalProperties === 'object'
    && source.additionalProperties !== null && typeof source.additionalProperties === 'object') {
    out.additionalProperties = fillSchemaDescriptions(out.additionalProperties, source.additionalProperties)
  }
  for (const key of ['oneOf', 'anyOf', 'allOf']) {
    if (Array.isArray(out[key]) && Array.isArray(source[key])) {
      out[key] = fillSchemaDescriptions(out[key], source[key])
    }
  }
  return out
}

// 以模型看到的声明为骨架，只回填原始定义里的描述。
function rehydrateDeclaration(original, declaration) {
  return {
    ...declaration,
    ...declaration.guidance === undefined && original.guidance !== undefined ? { guidance: original.guidance } : {},
    description: typeof declaration.description === 'string' && declaration.description.length > 0
      ? declaration.description
      : (typeof original.description === 'string' ? original.description : ''),
    parameters: fillSchemaDescriptions(declaration.parameters, original.parameters),
  }
}

const missingWarned = new Set()

function captureContractSnapshot(root, context, warnMissing, sections) {
  const agent = context?.agent
  const toolStep = context?.toolStep
  if (agent === undefined || toolStep === undefined) return

  const declarations = toolStep.declarations.map((definition) => {
    const resolved = root.resolveDeclaration(definition)
    const original = resolved.original
    const name = typeof original?.name === 'string' && original.name.length > 0
      ? original.name
      : (definition !== null && typeof definition === 'object' && typeof definition.name === 'string'
        ? definition.name : '')
    if (resolved.resolved) return rehydrateDeclaration(original, definition)
    if (name.length > 0 && (typeof definition.description !== 'string' || definition.description.length === 0)) {
      warnMissing?.(name)
    }
    return definition
  })
  const parts = renderCompactSdkParts(declarations, { includeMetadata: false, sections })
  const digest = snapshotDigest(parts.framework, parts.contract)
  root.recordContractSnapshot(agent, {
    framework: parts.framework,
    contract: parts.contract,
    digest,
  })
}

export function apply(ctx, config = {}) {
  const root = new CompactNativeToolRegistry('freehand-like native tool registry', config)
  root.toolFilter = () => createMcpVisibilityFilter(ctx)
  ctx.tools.setRoot(root)

  const warnMissing = (name) => {
    if (missingWarned.has(name)) return
    missingWarned.add(name)
    ctx.logger?.warn?.(
      'freehand-like/native-registry: no original definition for tool "' + name
      + '"; its description may be missing from <tool-contract>',
    )
  }

  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const result = await next()
    try {
      captureContractSnapshot(root, context, warnMissing, result?.sections)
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

