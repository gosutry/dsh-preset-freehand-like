/**
 * freehand-like 提示词控制。
 *
 * 用官方 minimal preset 的 persona prefix（或显式 basePrompt）替换运行时上下文，
 * 只保留基础人设段、官方进度汇报段（0.4.0+）、PTC 工具提示段、PTC 模式下的交付文件
 * 引用提示（去掉含 present 的句子）和 MCP 工具说明段，避免第三方 bundle 注入额外提示词。
 */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve as resolvePath } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'

export const name = 'freehand-like-prompt'
export const inject = ['systemPrompt']

// 固定段名：与官方 minimal preset 的人设前缀段保持一致。
export const PERSONA_PREFIX_SECTION = 'deployment:persona-prefix'

// 只放行按需加载的 MCP 工具说明段，其余动态段一律丢弃。
export const MCP_TOOL_GUIDANCE_SECTION = /^mcp:.+:tools$/

// PTC 根注册表注入的工具提示段：只保留程序内 tools.* 声明；
// tools:ptc-only 那段固定入口提示在 freehand-like-ptc 中不发送。
export const PTC_TOOL_SECTIONS = Object.freeze(['tools:sdk'])
const PTC_TOOL_SECTION_SET = new Set(PTC_TOOL_SECTIONS)

// 官方 0.4.0+ 的进度汇报提示段：由 @deepseek-ai/dsh-progress-updates 注册。
export const PROGRESS_UPDATES_SECTION = 'behavior:progress-updates'

// 官方交付文件引用提示段：只在 PTC 模式放行，整段去掉任何提到 present 的句子。
export const DELIVERABLE_FILE_REFERENCES_SECTION = 'ui:deliverable-file-references'
export const DELIVERABLE_FILE_REFERENCES_PRESENT = /present/i

// 依次尝试官方 Web / SDK 包的 minimal preset；找不到时允许用 basePrompt 覆盖。
export const OFFICIAL_PRESET_SPECIFIERS = Object.freeze([
  '@deepseek-ai/dsh-web-app/presets/minimal.patch.yml',
  '@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml',
])

/**
 * 从官方 minimal preset 的 YAML patch 中提取 persona.config.prefix。
 */
export function extractMinimalPersonaPrefix(document, source = '<official minimal preset>') {
  if (!Array.isArray(document)) {
    throw new Error(`freehand-like: ${source} did not parse as a YAML patch list`)
  }

  const inserted = []
  for (const patch of document) {
    if (patch !== null && typeof patch === 'object' && Array.isArray(patch.insert)) {
      inserted.push(...patch.insert)
    }
  }
  const rows = inserted.length > 0
    ? inserted
    : document.filter(row => row !== null && typeof row === 'object' && typeof row.name === 'string')

  const presets = rows.filter(row =>
    row !== null && typeof row === 'object'
    && row.config !== null && typeof row.config === 'object'
    && Array.isArray(row.config.plugins))

  const preset = presets.find(row => row.id === 'preset-minimal' && row.config.id === 'minimal')
    ?? presets.find(row => row.id === 'preset-minimal')
    ?? presets.find(row => row.config.id === 'minimal')
  if (preset === undefined) {
    throw new Error(`freehand-like: ${source} has no minimal agent-preset declaration`)
  }

  const persona = preset.config.plugins.find(row =>
    row !== null && typeof row === 'object'
    && (row.id === 'persona' || row.name === '@deepseek-ai/dsh-persona'))
  const prefix = persona?.config?.prefix
  if (typeof prefix !== 'string') {
    throw new Error(`freehand-like: ${source} has no string persona.config.prefix`)
  }
  return prefix
}

// 解析官方包的锚点：优先 profile 安装目录，其次当前进程入口。
function resolutionAnchors(ctx) {
  const anchors = []
  try {
    const profile = typeof ctx.get === 'function' ? ctx.get('profileContext') : undefined
    if (typeof profile?.installAnchor === 'string' && profile.installAnchor.length > 0) {
      anchors.push(profile.installAnchor)
    }
  } catch {

  }
  if (typeof process.argv[1] === 'string' && process.argv[1].length > 0) {
    anchors.push(resolvePath(process.argv[1]))
  }
  return anchors
}

/**
 * 用 createRequire / import.meta.resolve 解析官方包的导出文件路径。
 */
export function resolveOfficialExport(specifier, ctx) {
  const failures = []
  for (const anchor of resolutionAnchors(ctx)) {
    try {
      const resolved = createRequire(anchor).resolve(specifier)
      return resolved
    } catch (error) {
      failures.push(`${anchor}: ${error?.code ?? error?.message ?? String(error)}`)
    }
  }
  try {
    const resolved = import.meta.resolve(specifier)
    if (typeof resolved === 'string' && resolved.startsWith('file:')) {
      return fileURLToPath(resolved)
    }
    failures.push(`import.meta.resolve returned non-file URL ${String(resolved)}`)
  } catch (error) {
    failures.push(`import.meta.resolve: ${error?.code ?? error?.message ?? String(error)}`)
  }
  throw new Error(`cannot resolve ${specifier} (${failures.join('; ')})`)
}

/**
 * 读取并解析官方 minimal preset，返回人设前缀文本与来源路径。
 */
export function loadOfficialMinimalPrompt(ctx) {
  const failures = []
  for (const specifier of OFFICIAL_PRESET_SPECIFIERS) {
    let file
    try {
      file = resolveOfficialExport(specifier, ctx)
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error))
      continue
    }

    let content
    try {
      content = readFileSync(file, 'utf8')
    } catch (error) {
      throw new Error(`freehand-like: cannot read official minimal preset ${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }

    let document
    try {
      document = parseEntryYaml(content)
    } catch (error) {
      throw new Error(`freehand-like: cannot parse official minimal preset ${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }

    return {
      text: extractMinimalPersonaPrefix(document, file),
      path: file,
      specifier,
    }
  }
  throw new Error(
    'freehand-like: no official DSH minimal preset could be resolved. '
    + `Tried ${OFFICIAL_PRESET_SPECIFIERS.join(', ')}. `
    + `Failures: ${failures.join(' | ')}. `
    + 'Set prompt.basePrompt explicitly to override, or install @deepseek-ai/dsh-web-app / @deepseek-ai/dsh-sdk-preset.',
  )
}

// 确定最终人设前缀：显式 basePrompt 优先，否则读取官方 minimal preset。
function resolveBasePrompt(ctx, config) {
  if (config.basePrompt === undefined || config.basePrompt === null) {
    return loadOfficialMinimalPrompt(ctx)
  }
  if (typeof config.basePrompt !== 'string' || config.basePrompt.trim().length === 0) {
    throw new TypeError('freehand-like: prompt.basePrompt must be a non-empty string, or null/omitted to read the official DSH minimal preset')
  }
  return { text: config.basePrompt, path: '<prompt.basePrompt>', specifier: '<configured>' }
}

/**
 * 按句拆分并滤掉提到 present 的句子（含 presented），其余句子原序拼回。
 * 官方 FILE_REFERENCE_PROMPT 是单段文本；按句号后的空白与句首大写分句，不会切开 URL 里的 .png。
 */
export function dropPresentSentences(text) {
  if (typeof text !== 'string' || text.length === 0) return ''
  return text.split(/(?<=\.)\s+(?=[A-Z])/)
    .filter(sentence => !DELIVERABLE_FILE_REFERENCES_PRESENT.test(sentence))
    .join(' ')
}

/**
 * 插件入口：替换系统提示词的人设段，并在组装阶段过滤掉非白名单段。
 */
export function apply(ctx, config = {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('freehand-like/prompt: config must be an object')
  }
  if (config.basePrompt !== undefined && config.basePrompt !== null && typeof config.basePrompt !== 'string') {
    throw new TypeError('freehand-like/prompt: basePrompt must be a string or null')
  }

  const base = resolveBasePrompt(ctx, config)
  const baseOrder = ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') ?? 0

  // 关闭宿主默认的运行时上下文注入，提示词完全由本插件接管。
  ctx.systemPrompt.suppressRuntimeContext()
  ctx.systemPrompt.section({
    name: PERSONA_PREFIX_SECTION,
    order: baseOrder,
    text: base.text,
    interpolate: false,
  })

  // 组装完成后再次裁剪：只留人设前缀、官方进度汇报段、PTC 工具提示、PTC 模式下的交付文件引用提示（去掉含 present 的句子）与 MCP 工具说明，且人设只出现一次。
  ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
    const result = await next()
    const sections = []
    // tools:sdk 只在 PTC 模式存在，用它判断是否给交付文件引用提示放行。
    const isPtc = result.sections.some(section => PTC_TOOL_SECTION_SET.has(section.name))
    let sawBase = false
    for (const section of result.sections) {
      if (section.name === PERSONA_PREFIX_SECTION) {
        if (sawBase) continue
        sawBase = true

        sections.push({ ...section, text: base.text, interpolate: false })
      } else if (section.name === PROGRESS_UPDATES_SECTION) {
        sections.push(section)
      } else if (isPtc && section.name === DELIVERABLE_FILE_REFERENCES_SECTION) {
        sections.push({ ...section, text: dropPresentSentences(section.text) })
      } else if (PTC_TOOL_SECTION_SET.has(section.name)) {
        sections.push(section)
      } else if (MCP_TOOL_GUIDANCE_SECTION.test(section.name)) {
        sections.push(section)
      }
    }
    if (!sawBase) {
      sections.unshift({
        name: PERSONA_PREFIX_SECTION,
        order: baseOrder,
        text: base.text,
        interpolate: false,
      })
    }
    return { ...result, sections }
  }, { prepend: true })
}
