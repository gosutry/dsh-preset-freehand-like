/**
 * 紧凑 PTC SDK 提示词渲染。
 *
 * 渲染数据完全来自当前 step 的实际 bindings：
 * - 不写死任何工具名，shell 改名、MCP 按需加载/卸载都会自动跟随；
 * - 保留每个工具的原生 description、默认值与全部参数说明；
 * - 去掉官方 SDK 的 output schema、ToolOutputMap 和固定样板声明。
 */

import { projectToolSchema } from '@deepseek-ai/dsh-tools'

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

export const PTC_USAGE_RULES = [
  '`run_code` runs the TypeScript `code` argument (top-level await supported); `description` is the UI label.',
  'Inside it, call tools as `await tools.<name>(args)` (or `tools["name"](args)` if not an identifier).',
  'Args are lossless JSON; failures reject with `ToolCallError(toolName, message)`;',
  'independent read-only calls may use `Promise.all`; use `inspect(...values)` to show',
  'selected results/images (other intermediate results stay out of context).',
].join(' ')

function collapse(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim()
}

function literal(value) {
  return JSON.stringify(value)
}

function annotationText(schema) {
  if (schema === null || typeof schema !== 'object') return ''
  const parts = []
  const description = collapse(schema.description)
  if (description.length > 0) parts.push(description)
  if (Object.hasOwn(schema, 'default')) parts.push(`default=${literal(schema.default)}`)
  if (Object.hasOwn(schema, 'examples')) {
    const examples = JSON.stringify(schema.examples)
    if (examples.length <= 160) parts.push(`examples=${examples}`)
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
        const annotation = annotationText(child)
        const comment = annotation.length > 0 ? ` // ${annotation}` : ''
        lines.push(`${childPad}${propertyKey(name)}${optional}: ${type};${comment}`)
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

/** Render one already-projected `{ name, description, parameters }` schema. */
export function renderToolSchema(schema) {
  const name = typeof schema?.name === 'string' ? schema.name : ''
  if (name.length === 0) {
    throw new TypeError('freehand-like/ptc-sdk: tool schema must have a non-empty name')
  }

  const lines = []
  const description = annotationText(schema)
  if (description.length > 0) lines.push(`  // ${description}`)

  const args = renderSchemaType(schema.parameters, 1)
  lines.push(`  ${propertyKey(name)}: (args: ${args}) => Promise<unknown>;`)
  return lines.join('\n')
}

/** Render the compact `tools:sdk` section from actual PTC bindings. */
export function renderCompactSdk(bindings) {
  const schemas = []
  for (const binding of bindings ?? []) {
    schemas.push(projectToolSchema(binding, false))
  }
  schemas.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

  if (schemas.length === 0) {
    return `${PTC_USAGE_RULES}\n\ndeclare const tools: {}`
  }

  const entries = schemas.map(renderToolSchema)
  return `${PTC_USAGE_RULES}\n\ndeclare const tools: {\n${entries.join('\n')}\n}`
}
