/**
 * 工具契约上下文消息。
 *
 * PTC 的 tools:sdk 系统提示词段与原生模式的 compact native registry 都只保留调用框架；
 * 工具与参数注释由本模块渲染为持久的 <tool-contract> 用户角色上下文消息。内容来自
 * 同一次 systemPrompt 组装捕获的工具快照，变化时沿用系统提示词的报旧语义：
 *   The following replaces the earlier instructions from <section>.
 *   The earlier instructions from <section> no longer apply.
 * 压缩把旧消息遮蔽后，会在下一步按当前快照重新建立（不附加旧的替换通知）。
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'

export const name = 'freehand-like-tool-contract'

export const CONTRACT_SOURCE_KIND = 'freehand-like-tool-contract'
export const CONTRACT_SECTION_NAME = 'tools:sdk'
export const RETIRED_DIGEST = 'retired'

export function contractReplacementNotice(sectionName) {
  return 'The following replaces the earlier instructions from ' + sectionName + '.'
}

export function contractRetirementNotice(sectionName) {
  return 'The earlier instructions from ' + sectionName + ' no longer apply.'
}

export const CONTRACT_REPLACEMENT_NOTICE = contractReplacementNotice(CONTRACT_SECTION_NAME)
export const CONTRACT_RETIREMENT_NOTICE = contractRetirementNotice(CONTRACT_SECTION_NAME)

const OPEN_TAG = '<tool-contract>'
const CLOSE_TAG = '</tool-contract>'
const CLOSING_TAG_RE = /<\/tool-contract\s*>/gi

/** Prevent tool descriptions from closing the wrapper tag. */
function escapeContractBody(text) {
  return String(text).replace(CLOSING_TAG_RE, function (match) {
    return '<\\' + match.slice(1)
  })
}

function scanContractHistory(session) {
  const visible = new Set(session.surface.nodes)
  let published = false
  for (let seq = session.seq - 1; seq >= 0; seq -= 1) {
    const event = session.eventAt(seq)
    if (event?.type !== 'user/message') continue
    const source = event.data?.source
    if (source?.kind !== CONTRACT_SOURCE_KIND) continue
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

function stateFor(sessionStates, session) {
  const replaceGeneration = session.surface.replaceGeneration
  const existing = sessionStates.get(session)
  if (existing !== undefined && existing.replaceGeneration === replaceGeneration) return existing
  const history = scanContractHistory(session)
  const next = {
    published: history.published,
    visibleDigest: history.visibleDigest,
    replaceGeneration,
  }
  sessionStates.set(session, next)
  return next
}

function renderContractText(docs, replaces, retired, sectionName) {
  const body = []
  if (retired) {
    body.push(contractRetirementNotice(sectionName))
  } else {
    if (replaces) body.push(contractReplacementNotice(sectionName))
    if (typeof docs === 'string' && docs.length > 0) {
      if (body.length > 0) body.push('')
      body.push(docs)
    }
  }
  return [OPEN_TAG, escapeContractBody(body.join('\n')), CLOSE_TAG].join('\n')
}

function createContractMessage(docs, digest, options, sectionName) {
  const replaces = options !== undefined && options.replaces === true
  const retired = options !== undefined && options.retired === true
  return createUserMessage({
    content: [{
      type: 'text',
      text: renderContractText(docs, replaces, retired, sectionName),
    }],
    source: {
      kind: CONTRACT_SOURCE_KIND,
      form: 'contract',
      section: sectionName,
      digest,
      ...(replaces ? { replaces: true } : {}),
      ...(retired ? { retired: true } : {}),
    },
  })
}

/**
 * Install the pre-step injector. getSnapshot(agent) returns the snapshot captured
 * while the same step's systemPrompt assembled its tool definitions.
 * options.sectionName defaults to tools:sdk (PTC); native mode passes tools:native.
 */
export function installToolContract(ctx, getSnapshot, options = {}) {
  const sectionName = typeof options.sectionName === 'string' && options.sectionName.length > 0
    ? options.sectionName
    : CONTRACT_SECTION_NAME
  const sessionStates = new WeakMap()

  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    signal.throwIfAborted()

    const snapshot = getSnapshot(agent)
    if (snapshot === undefined) return decision

    const docs = typeof snapshot.contract === 'string' ? snapshot.contract : ''
    const currentDigest = docs.length > 0
      ? (typeof snapshot.digest === 'string' ? snapshot.digest : '')
      : RETIRED_DIGEST
    const state = stateFor(sessionStates, agent.session)
    const visible = state.visibleDigest

    if (visible === currentDigest) return decision

    if (docs.length === 0) {
      if (visible === undefined) return decision
      const message = createContractMessage('', RETIRED_DIGEST, { replaces: true, retired: true }, sectionName)
      state.published = true
      state.visibleDigest = RETIRED_DIGEST
      return { ...decision, messages: [...decision.messages, message] }
    }

    const replaces = visible !== undefined && visible !== currentDigest
    const message = createContractMessage(docs, currentDigest, { replaces }, sectionName)
    state.published = true
    state.visibleDigest = currentDigest
    return { ...decision, messages: [...decision.messages, message] }
  })
}

