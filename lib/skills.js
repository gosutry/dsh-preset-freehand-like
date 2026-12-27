/**
 * freehand-like 技能目录、斜杠调用与 skill 工具接线。
 *
 * 在 pre-step 阶段把可用技能目录注入为 system-reminder（内容变化时才更新），
 * 并支持在用户消息中写 /skill-name 直接展开对应 SKILL.md 内容；skill 工具由 skill-tool.js 注册。
 */

import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { isModelInvocable, isUserInvocable, renderSkillContent } from '@deepseek-ai/dsh-skill'
import { installSkillTool } from './skill-tool.js'

export const name = 'freehand-like-skills'

// 消息 source 标记：技能目录与技能调用展开内容。
export const CATALOG_SOURCE_KIND = 'freehand-like-skill-catalog'
export const SKILL_INVOCATION_SOURCE_KIND = 'skill-invocation'

// 匹配 /skill-name 形式的斜杠调用；只接受小写字母、数字和连字符。
export const SKILL_GESTURE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/g

const DEFAULT_MAX_DESCRIPTION_CHARS = 500

// 校验并规范化 skills 配置。
function validateConfig(config) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('freehand-like/skills: config must be an object')
  }
  if (config.enabled !== undefined && typeof config.enabled !== 'boolean') {
    throw new TypeError('freehand-like/skills: enabled must be a boolean')
  }
  if (config.slashInvocation !== undefined && typeof config.slashInvocation !== 'boolean') {
    throw new TypeError('freehand-like/skills: slashInvocation must be a boolean')
  }
  const maxDescriptionChars = config.maxDescriptionChars ?? DEFAULT_MAX_DESCRIPTION_CHARS
  if (!Number.isSafeInteger(maxDescriptionChars) || maxDescriptionChars < 3) {
    throw new TypeError('freehand-like/skills: maxDescriptionChars must be an integer >= 3')
  }
  return {
    enabled: config.enabled !== false,
    slashInvocation: config.slashInvocation !== false,
    maxDescriptionChars,
  }
}

/** 压缩空白并按上限截断技能描述。 */
export function catalogDescription(value, maxLength) {
  const normalized = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, maxLength - 3)}...`
}

// 把路径里的换行替换为空格，保证目录条目单行可读。
function cleanInlinePath(value) {
  return String(value).replace(/[\r\n]+/g, ' ').trim()
}

/** 应用归档（asar）内的路径不是独立的明文文件目录。 */
const ARCHIVE_LOCATION = /[\\/][^\\/]*\.asar[\\/]/i

/**
 * 技能是否来自真实的文件系统目录（明文 SKILL.md，不在 asar 等归档内）。
 * 原生模式只保留这类技能；PTC 模式不限制。
 */
export function isDirectorySkill(skill) {
  const base = skill?.resourceBase
  if (typeof skill?.path === 'string' && skill.path.length > 0) return !ARCHIVE_LOCATION.test(skill.path)
  if (base?.kind === 'directory' && typeof base.path === 'string' && base.path.length > 0) return !ARCHIVE_LOCATION.test(base.path)
  return false
}

/** 返回技能位置：优先 path，其次目录 resourceBase，最后 URL。 */
export function skillLocation(skill) {
  if (typeof skill.path === 'string' && skill.path.trim().length > 0) return skill.path
  const base = skill.resourceBase
  if (base?.kind === 'directory') return join(base.path, 'SKILL.md')
  if (base?.kind === 'url') return base.url
  return undefined
}

// 生成单条技能目录项："- 名称: 描述 (位置)"。
function catalogEntry(skill, maxDescriptionChars) {
  const description = catalogDescription(skill.description, maxDescriptionChars)
  const location = skillLocation(skill)
  const head = description.length > 0 ? `${skill.name}: ${description}` : skill.name
  return location === undefined
    ? `- ${head}`
    : `- ${head} (${cleanInlinePath(location)})`
}

// 对目录内容取 SHA-256，用于判断是否需要重新注入。
function digestEntries(entries, hint) {
  const lf = String.fromCharCode(10)
  return createHash('sha256').update(hint + lf + entries.join(lf)).digest('hex')
}

// 技能目录提示：按当前模式给出实际加载指令（原生直接调 skill；PTC 在 run_code 里调 tools.skill）。
const SKILL_LOAD_NATIVE = 'Read the listed SKILL.md with the shell to load the matching skill before using it.'
const SKILL_LOAD_PTC = 'Inside run_code, call await tools.skill({ name: "<name>" }) to load the matching skill before using it.'

// PTC 根注册表只提供 run_code 入口；原生根没有该工具。
function isPtcAgent(ctx, agent) {
  try {
    const tools = typeof ctx?.get === 'function' ? ctx.get('tools') : ctx?.tools
    if (tools === undefined || tools === null || typeof tools.get !== 'function') return false
    return tools.get('run_code', agent) !== undefined
  } catch {
    return false
  }
}

function skillLoadHint(ctx, agent) {
  return isPtcAgent(ctx, agent) ? SKILL_LOAD_PTC : SKILL_LOAD_NATIVE
}

// 渲染技能目录 system-reminder；update 为 true 时说明替换旧列表。
function renderCatalogMessage(entries, update, hint) {
  const intro = (update
    ? 'Available skills (updated). This list replaces earlier available-skill lists. '
    : 'Available skills. ') + hint
  return [
    '<system-reminder>',
    intro,
    ...entries,
    '</system-reminder>',
  ].join(String.fromCharCode(10))
}

// 从用户消息中提取所有 /skill-name 调用（保持出现顺序并去重）。
function invokedSkillNames(messages) {
  const names = []
  for (const message of messages) {
    if (message?.source?.kind !== 'user') continue
    for (const block of message.content ?? []) {
      if (block?.type !== 'text' || typeof block.text !== 'string') continue
      for (const match of block.text.matchAll(SKILL_GESTURE)) {
        const skillName = match[2]
        if (skillName !== undefined && !names.includes(skillName)) names.push(skillName)
      }
    }
  }
  return names
}

// 构造 skills.list/get 所需的查询上下文（工作目录与 host 信息）。
async function lookupFor(ctx, agent, signal) {
  const workingDirectory = ctx.get?.('workingDirectory')
  if (workingDirectory === undefined) return { scope: agent, signal }
  const host = workingDirectory.host(agent.session)
  if (host === undefined) {
    return { cwd: await workingDirectory.ensure(agent, signal), scope: agent, signal }
  }
  return { cwd: host.cwd, host: host.id, scope: agent, signal }
}

// 当宿主禁止切换 host 时，过滤掉其他 host 上的目录技能。
function usable(ctx, lookup, skill) {
  if (lookup.host === undefined || ctx.get?.('toolExecHosts')?.allowHostSwitch !== false) return true
  const base = skill.resourceBase
  return base === undefined
    || base.kind === 'url'
    || (base.kind === 'directory' && base.host === lookup.host)
}

// 按 host 能力补齐技能资源目录的 host 信息。
function locatedResourceBase(ctx, base) {
  if (base === undefined) return {}
  if (base.kind !== 'directory') return { resourceBase: { ...base } }
  const toolExecHosts = ctx.get?.('toolExecHosts')
  if (toolExecHosts?.allowHostSwitch !== true) {
    return { resourceBase: { kind: 'directory', path: base.path } }
  }
  return {
    resourceBase: {
      kind: 'directory',
      path: base.path,
      host: base.host ?? toolExecHosts.localAlias,
    },
  }
}

// 回溯会话历史，判断技能目录是否发布过，以及当前可见版本的摘要。
function scanCatalogHistory(session) {
  const visible = new Set(session.surface.nodes)
  let published = false
  for (let seq = session.seq - 1; seq >= 0; seq -= 1) {

    const event = session.eventAt(seq)
    if (event?.type !== 'user/message') continue
    const source = event.data?.source
    if (source?.kind !== CATALOG_SOURCE_KIND) continue
    published = true
    if (visible.has(event.seq)) {
      return {
        published: true,
        visibleDigest: typeof source.digest === 'string' ? source.digest : undefined,
      }
    }
  }
  return { published, visibleDigest: undefined }
}

// 缓存每个会话的目录发布状态；surface 替换后重新扫描。
function stateFor(sessionStates, session) {
  const replaceGeneration = session.surface.replaceGeneration
  const existing = sessionStates.get(session)
  if (existing !== undefined && existing.replaceGeneration === replaceGeneration) return existing
  const history = scanCatalogHistory(session)
  const next = {
    published: history.published,
    visibleDigest: history.visibleDigest,
    replaceGeneration,
  }
  sessionStates.set(session, next)
  return next
}

/**
 * 插件入口：注入技能目录，并处理斜杠调用的内容展开。
 */
export function apply(ctx, config = {}) {
  const options = validateConfig(config)
  if (!options.enabled) return

  installSkillTool(ctx)

  // 每个 session 的目录发布状态；WeakMap 避免持有会话引用。
  const sessionStates = new WeakMap()

  // 第一个 pre-step：发现技能并注入/更新技能目录。
  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    signal.throwIfAborted()

    const skills = ctx.get?.('skills')
    if (skills === undefined) return decision

    let lookup
    try {
      lookup = await lookupFor(ctx, agent, signal)
    } catch (error) {
      if (signal.aborted) throw error
      ctx.logger?.warn?.(`freehand-like/skills: working directory lookup failed: ${error instanceof Error ? error.message : String(error)}`)
      return decision
    }
    signal.throwIfAborted()

    let visibleSkills
    const ptc = isPtcAgent(ctx, agent)
    try {
      visibleSkills = (await skills.list(lookup))
        .filter(skill => isModelInvocable(skill) && usable(ctx, lookup, skill) && (ptc || isDirectorySkill(skill)))
    } catch (error) {
      if (signal.aborted) throw error
      ctx.logger?.warn?.(`freehand-like/skills: catalog discovery failed: ${error instanceof Error ? error.message : String(error)}`)
      return decision
    }
    signal.throwIfAborted()

    if (visibleSkills.length === 0) return decision

    const entries = visibleSkills.map(skill => catalogEntry(skill, options.maxDescriptionChars))
    const hint = skillLoadHint(ctx, agent)
    const digest = digestEntries(entries, hint)
    const state = stateFor(sessionStates, agent.session)
    if (state.visibleDigest === digest) return decision

    const update = state.published
    const message = createUserMessage({
      content: [{
        type: 'text',
        text: renderCatalogMessage(entries, update, hint),
      }],
      source: {
        kind: CATALOG_SOURCE_KIND,
        digest,
        ...(update ? { update: true } : {}),
      },
    })
    state.published = true
    state.visibleDigest = digest
    return { ...decision, messages: [...decision.messages, message] }
  })

  // 第二个 pre-step：把用户输入的 /skill-name 展开为技能说明。
  if (!options.slashInvocation) return

  // 只在用户消息包含斜杠调用时追加技能内容；用户显式调用仍要求技能可被用户调用。
  ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    signal.throwIfAborted()

    const names = invokedSkillNames(messages)
    if (names.length === 0) return decision

    const skills = ctx.get?.('skills')
    if (skills === undefined) return decision

    let lookup
    try {
      lookup = await lookupFor(ctx, agent, signal)
    } catch (error) {
      if (signal.aborted) throw error
      ctx.logger?.warn?.(`freehand-like/skills: working directory lookup failed: ${error instanceof Error ? error.message : String(error)}`)
      return decision
    }

    const injections = []
    for (const skillName of names) {
      signal.throwIfAborted()
      let skill
      try {
        skill = await skills.get(skillName, lookup)
      } catch (error) {
        if (signal.aborted) throw error
        ctx.logger?.warn?.(`freehand-like/skills: loading "${skillName}" failed: ${error instanceof Error ? error.message : String(error)}`)
        continue
      }
      signal.throwIfAborted()
      if (skill === undefined || !isUserInvocable(skill) || !usable(ctx, lookup, skill)) continue
      injections.push(createUserMessage({
        content: [{
          type: 'text',
          text: renderSkillContent({ ...skill, ...locatedResourceBase(ctx, skill.resourceBase) }),
        }],
        source: {
          kind: SKILL_INVOCATION_SOURCE_KIND,
          name: skillName,
          form: 'instructions',
        },
      }))
    }

    if (injections.length === 0) return decision
    return { ...decision, messages: [...decision.messages, ...injections] }
  }, { prepend: true })
}
