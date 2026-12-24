/**
 * 紧凑 PTC SDK 与工具契约渲染。
 *
 * 系统提示词里的 `tools:sdk` 由两部分组成：
 * - 官方 renderToolsSdk 的固定前半截（标题、run_code 说明、bash 示例、
 *   Inside the program 规则，到 Program-only SDK bindings: 为止），在 TS 声明围栏前截断；
 * - 插件生成的紧凑 declare const tools 签名/类型。
 * 所有工具描述、参数描述、默认值与示例拆到 `<tool-contract>` 上下文消息中。
 * 系统提示词与工具契约来自同一次 bindings 快照，系统提示词的工具 section 报旧时，
 * 工具契约使用同一 section 名与同一套报旧语义同步更新。
 */

import { projectToolSchema } from '@deepseek-ai/dsh-tools'
import { renderToolsSdk } from '@deepseek-ai/dsh-tool-registry-ptc'

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

const OFFICIAL_SDK_FENCE = '```ts'

/**
 * 取官方 tools:sdk 的固定前半截：调用官方 renderToolsSdk，在 TypeScript 声明围栏前截断。
 * 官方文案、bash 示例条件与 programFormat 分支随宿主升级自动同步。
 */
function officialSdkPreamble(schemas, programFormat) {
  const rendered = renderToolsSdk(schemas, programFormat)
  const fence = rendered.indexOf(OFFICIAL_SDK_FENCE)
  if (fence < 0) {
    throw new Error('freehand-like/ptc-sdk: official renderToolsSdk output has no fenced TypeScript declaration block')
  }
  return rendered.slice(0, fence).replace(/\s+$/, '')
}

function collapse(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim()
}

function literal(value) {
  return JSON.stringify(value)
}

function annotationText(schema, includeMetadata = true) {
  if (schema === null || typeof schema !== 'object') return ''
  const parts = []
  const description = collapse(schema.description)
  if (description.length > 0) parts.push(description)
  if (includeMetadata) {
    if (Object.hasOwn(schema, 'default')) parts.push(`default=${literal(schema.default)}`)
    if (Object.hasOwn(schema, 'examples')) {
      const examples = JSON.stringify(schema.examples)
      if (examples.length <= 160) parts.push(`examples=${examples}`)
    }
  }
  return parts.join(' ')
}

function propertyKey(name) {
  return IDENTIFIER.test(name) ? name : JSON.stringify(name)
}

function isSimpleType(type) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*(?:\[\])*$/.test(type)
}

/**
 * Render one JSON-Schema node as compact TypeScript type text.
 * The first line is unindented; continuation lines use two spaces per `indent`.
 */
export function renderSchemaType(schema, indent = 0) {
  if (schema === null || typeof schema !== 'object') return 'unknown'

  if (Object.hasOwn(schema, 'const')) return literal(schema.const)
  if (Array.isArray(schema.enum)) {
    return schema.enum.map(value => literal(value)).join(' | ')
  }
  if (Array.isArray(schema.oneOf)) {
    const branches = schema.oneOf.map(child => renderSchemaType(child, indent))
    return branches.length === 0 ? 'unknown' : branches.join(' | ')
  }

  switch (schema.type) {
    case 'string':
    case 'number':
    case 'boolean':
    case 'null':
      return schema.type
    case 'integer':
      return 'number'
    case 'array': {
      if (schema.items === undefined) return 'unknown[]'
      const item = renderSchemaType(schema.items, indent + 1)
      if (item.includes('\n')) return `Array<${item}>`
      return isSimpleType(item) ? `${item}[]` : `Array<${item}>`
    }
    case 'object': {
      const properties = schema.properties ?? {}
      const names = Object.keys(properties)
      const open = schema.additionalProperties !== false
      if (names.length === 0) return open ? 'Record<string, unknown>' : '{}'

      const required = new Set(Array.isArray(schema.required) ? schema.required : [])
      const pad = '  '.repeat(indent)
      const childPad = '  '.repeat(indent + 1)
      const lines = ['{']

      for (const name of names) {
        const child = properties[name]
        const optional = required.has(name) ? '' : '?'
        const type = renderSchemaType(child, indent + 1)
        lines.push(`${childPad}${propertyKey(name)}${optional}: ${type};`)
      }

      lines.push(`${pad}}`)
      let rendered = lines.join('\n')
      if (open) rendered += ' & Record<string, unknown>'
      return rendered
    }
    default:
      return 'unknown'
  }
}

/** Render one already-projected `{ name, description, parameters }` schema (framework only). */
export function renderToolSchema(schema) {
  const name = typeof schema?.name === 'string' ? schema.name : ''
  if (name.length === 0) {
    throw new TypeError('freehand-like/ptc-sdk: tool schema must have a non-empty name')
  }

  const args = renderSchemaType(schema.parameters, 1)
  return `  ${propertyKey(name)}: (args: ${args}) => Promise<unknown>;`
}

function projectSchemas(bindings) {
  const schemas = []
  for (const binding of bindings ?? []) {
    schemas.push(projectToolSchema(binding, false))
  }
  schemas.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  return schemas
}

function renderFramework(schemas, programFormat) {
  const preamble = officialSdkPreamble(schemas, programFormat)
  if (schemas.length === 0) {
    return `${preamble}\n\ndeclare const tools: {}`
  }
  const entries = schemas.map(renderToolSchema)
  return `${preamble}\n\ndeclare const tools: {\n${entries.join('\n')}\n}`
}

function collectParameterAnnotations(schema, path, out) {
  const includeMetadata = out.includeMetadata !== false
  if (schema === null || typeof schema !== 'object') return
  if (Array.isArray(schema)) {
    schema.forEach((child, index) => collectParameterAnnotations(child, `${path}[${index}]`, out))
    return
  }

  const text = annotationText(schema, includeMetadata)
  if (path.length > 0 && text.length > 0) out.push({ path, text })

  if (schema.properties !== null && typeof schema.properties === 'object' && !Array.isArray(schema.properties)) {
    for (const [name, child] of Object.entries(schema.properties)) {
      const childPath = path.length > 0 ? `${path}.${name}` : name
      collectParameterAnnotations(child, childPath, out)
    }
  }
  if (schema.items !== undefined) {
    collectParameterAnnotations(schema.items, path.length > 0 ? `${path}[]` : '[]', out)
  }
  for (const key of ['oneOf', 'anyOf', 'allOf']) {
    if (!Array.isArray(schema[key])) continue
    schema[key].forEach((child, index) => {
      collectParameterAnnotations(child, path.length > 0 ? `${path}<${index}>` : `<${index}>`, out)
    })
  }
  if (schema.additionalProperties !== null
    && typeof schema.additionalProperties === 'object'
    && !Array.isArray(schema.additionalProperties)) {
    collectParameterAnnotations(schema.additionalProperties, path.length > 0 ? `${path}{}` : '{}', out)
  }
}

function renderContractFromSchemas(schemas, includeMetadata = true) {
  const blocks = []
  for (const schema of schemas) {
    const name = typeof schema?.name === 'string' ? schema.name : ''
    if (name.length === 0) {
      throw new TypeError('freehand-like/ptc-sdk: tool schema must have a non-empty name')
    }

    const top = annotationText(schema, includeMetadata)
    const annotations = []
    if (includeMetadata === false) annotations.includeMetadata = false
    collectParameterAnnotations(schema.parameters, '', annotations)
    if (top.length === 0 && annotations.length === 0) continue

    const lines = ["- " + name + (top.length > 0 ? ": " + top : "")]
    for (const { path, text } of annotations) {
      lines.push("  - " + path + ": " + text)
    }
    blocks.push(lines.join('\n'))
  }
  return blocks.join('\n')
}

/**
 * Render both visible parts for the same PTC bindings snapshot:
 * - framework: goes into the `tools:sdk` system-prompt section;
 * - contract: goes into the durable `<tool-contract>` context message.
 */
export function renderCompactSdkParts(bindings, options = {}) {
  const schemas = projectSchemas(bindings)
  const includeMetadata = options.includeMetadata !== false
  const programFormat = typeof options.programFormat === 'string' && options.programFormat.length > 0
    ? options.programFormat
    : 'function-body'
  return {
    framework: renderFramework(schemas, programFormat),
    contract: renderContractFromSchemas(schemas, includeMetadata),
  }
}

/** Render the compact `tools:sdk` section (framework only; comments live in `<tool-contract>`). */
export function renderCompactSdk(bindings, options = {}) {
  return renderCompactSdkParts(bindings, options).framework
}

/** Render the tool/parameter annotations that accompany the framework. */
export function renderToolContract(bindings, options = {}) {
  return renderCompactSdkParts(bindings, options).contract
}


