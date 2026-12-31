/**
 * Selection-plan pruning: build the selectable item index, validate the
 * model's retain plan, and assemble retained history from original messages.
 *
 * The selectable-item list shows role labels in square brackets, content/type
 * labels in angle brackets, and Turn/Step annotations. Tool calls and their
 * results form one [tool] item; assistant text is a separate item.
 */

export class PruningPlanError extends Error {
  constructor(message, details = {}) {
    super(message)
    this.name = 'PruningPlanError'
    this.code = 'INVALID_PRUNING_PLAN'
    this.details = details
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const ROLE_MARKERS = Object.freeze({
  user: '<|User|>',
  assistant: '<|Assistant|>',
  tool: '<|Tool|>',
  system: '<|System|>',
})

/** Map a content block to the angle-bracket type label used by the prompt index. */
function blockTypeLabel(block) {
  if (block === null || typeof block !== 'object') return undefined
  switch (block.type) {
    case 'text':
      return '<text>'
    case 'image':
      return '<image>'
    case 'file':
      return '<file>'
    case 'reasoning':
    case 'tool-call':
      return undefined
    default:
      return typeof block.type === 'string' && block.type.length > 0
        ? '<' + block.type + '>'
        : '<unknown>'
  }
}

/** Visible content type labels for one message, in block order and de-duplicated. */
function contentLabels(message) {
  const content = Array.isArray(message?.content) ? message.content : []
  const labels = []
  const seen = new Set()
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    if (block.type === 'reasoning' || block.type === 'tool-call') continue
    if (block.type === 'text' && (typeof block.text !== 'string' || block.text.trim().length === 0)) continue
    const label = blockTypeLabel(block)
    if (label === undefined || seen.has(label)) continue
    seen.add(label)
    labels.push(label)
  }
  return labels
}

function toolCallsOf(message) {
  const calls = []
  const content = Array.isArray(message?.content) ? message.content : []
  for (const block of content) {
    if (block === null || typeof block !== 'object' || block.type !== 'tool-call') continue
    const id = typeof block.id === 'string' && block.id.length > 0
      ? block.id
      : (typeof block.toolCallId === 'string' ? block.toolCallId : '')
    calls.push({ id, name: typeof block.name === 'string' ? block.name : '' })
  }
  return calls
}

function toolResultCallId(message) {
  return typeof message?.toolCallId === 'string'
    ? message.toolCallId
    : (typeof message?.source?.callId === 'string' ? message.source.callId : '')
}

function formatStep(item) {
  const turn = item?.turn === null || item?.turn === undefined ? '?' : item.turn
  const step = item?.step === null || item?.step === undefined ? '?' : item.step
  return 'Turn ' + turn + ' Step ' + step
}

/**
 * Build the selectable items for one pruning input.
 *
 * - user: one item `[user] <content labels>`
 * - assistant with visible content: one item `[assistant] <content labels>`
 * - tool call + result: one item `[tool]`; when the calling assistant had no
 *   visible content, the first such item is `<assistant> [tool]`
 * - assistant tool calls never add <tool> to the assistant item
 */
export function buildPruningItems(entries) {
  const list = Array.isArray(entries) ? entries : []
  const pendingResults = new Map()
  for (let index = 0; index < list.length; index += 1) {
    const message = list[index]?.message
    if (message?.role !== 'tool') continue
    const callId = toolResultCallId(message)
    if (callId.length === 0) continue
    const queue = pendingResults.get(callId)
    if (queue !== undefined) queue.push(index)
    else pendingResults.set(callId, [index])
  }

  const consumedResults = new Set()
  const takeResult = (callId) => {
    if (callId.length === 0) return null
    const queue = pendingResults.get(callId)
    if (queue === undefined || queue.length === 0) return null
    const index = queue.shift()
    consumedResults.add(index)
    return index
  }

  const items = []
  for (let index = 0; index < list.length; index += 1) {
    const entry = list[index]
    const message = entry?.message
    const role = message?.role
    if (role === 'system') {
      const labels = contentLabels(message)
      items.push({
        kind: 'system',
        labels: ['[system]', ...labels],
        messageIndex: index,
        turn: null,
        step: null,
      })
      continue
    }
    if (role === 'user') {
      const labels = contentLabels(message)
      if (labels.length === 0) continue
      const rawSourceKind = typeof message?.source?.kind === 'string' ? message.source.kind.trim() : ''
      const sourceKind = rawSourceKind.length > 0 ? rawSourceKind.replace(/\s+/g, '_') : undefined
      items.push({
        kind: 'user',
        sourceKind,
        labels: [
          '[user]',
          ...labels,
          ...sourceKind !== undefined && sourceKind !== 'user' ? ['<kind:' + sourceKind + '>'] : [],
        ],
        messageIndex: index,
        turn: entry.turn ?? null,
        step: entry.step ?? null,
      })
      continue
    }
    if (role === 'assistant') {
      const labels = contentLabels(message)
      const calls = toolCallsOf(message)
      if (labels.length > 0) {
        items.push({
          kind: 'assistant',
          labels: ['[assistant]', ...labels],
          messageIndex: index,
          turn: entry.turn ?? null,
          step: entry.step ?? null,
        })
      }
      let firstTool = true
      for (const call of calls) {
        const resultIndex = takeResult(call.id)
        const showEmptyAssistant = labels.length === 0 && firstTool
        items.push({
          kind: 'tool',
          labels: showEmptyAssistant ? ['<assistant>', '[tool]'] : ['[tool]'],
          messageIndex: resultIndex === null ? index : resultIndex,
          assistantMessageIndex: index,
          resultMessageIndex: resultIndex,
          toolCallId: call.id,
          toolName: call.name,
          turn: entry.turn ?? null,
          step: entry.step ?? null,
        })
        firstTool = false
      }
      continue
    }
    if (role === 'tool') {
      if (consumedResults.has(index)) continue
      items.push({
        kind: 'tool',
        labels: ['[tool]'],
        messageIndex: index,
        assistantMessageIndex: null,
        resultMessageIndex: index,
        toolCallId: toolResultCallId(message),
        toolName: '',
        turn: entry.turn ?? null,
        step: entry.step ?? null,
      })
    }
  }
  let nextId = 1
  let headSystemSeen = false
  for (const item of items) {
    if (item.kind === 'system' && !headSystemSeen) {
      item.id = 0
      headSystemSeen = true
    } else {
      item.id = nextId++
    }
  }
  return items
}

const RESERVED_BOUNDARY_LINES = new Set([
  '<|User|>',
  '<|Assistant|>',
  '<|Tool|>',
  '<|System|>',
  '<session-history>',
  '</session-history>',
])

/**
 * Escape lines in retained text that would otherwise be parsed as a role or
 * session-history boundary. Only those lines are changed.
 */
export function escapeRetainedText(text) {
  if (typeof text !== 'string' || text.length === 0) return text
  return text.split('\n').map(line => {
    if (!RESERVED_BOUNDARY_LINES.has(line.trim())) return line
    const leading = line.match(/^\s*/)[0]
    return leading + '\\' + line.slice(leading.length)
  }).join('\n')
}

/** Render the numbered item index included in the pruning prompt. */
export function formatItemIndex(items) {
  const lines = []
  for (const item of items) {
    if (item.kind === 'system' && item.id === 0) {
      lines.push('Session start #0 ' + item.labels.join(' '))
    } else {
      lines.push(formatStep(item) + ' #' + item.id + ' ' + item.labels.join(' '))
    }
  }
  return lines
}

/** Parse and structurally validate the model's JSON retain plan. */
export function parsePruningPlan(text) {
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new PruningPlanError('pruning plan is empty')
  }
  const trimmed = text.trim()
  let parsed
  try {
    parsed = JSON.parse(trimmed)
  } catch (error) {
    throw new PruningPlanError(
      'response is not valid JSON: ' + (error instanceof Error ? error.message : String(error)),
      { preview: trimmed.slice(0, 200) },
    )
  }
  if (!isPlainObject(parsed)) {
    throw new PruningPlanError('plan must be a JSON object')
  }
  const topKeys = Object.keys(parsed)
  if (topKeys.length !== 1 || topKeys[0] !== 'retain') {
    throw new PruningPlanError('plan must contain only the "retain" field')
  }
  if (!Array.isArray(parsed.retain) || parsed.retain.length === 0) {
    throw new PruningPlanError('"retain" must be a non-empty array')
  }
  const retain = []
  let previous = -1
  for (let index = 0; index < parsed.retain.length; index += 1) {
    const entry = parsed.retain[index]
    if (!isPlainObject(entry)) {
      throw new PruningPlanError('retain item #' + (index + 1) + ' must be an object')
    }
    for (const key of Object.keys(entry)) {
      if (key !== 'id' && key !== 'summary') {
        throw new PruningPlanError('retain item #' + (index + 1) + ' has unknown field ' + key)
      }
    }
    if (!Number.isInteger(entry.id) || entry.id < 0) {
      throw new PruningPlanError('retain item #' + (index + 1) + ' must have a non-negative integer id')
    }
    if (entry.id <= previous) {
      throw new PruningPlanError('retain ids must be strictly increasing without duplicates')
    }
    previous = entry.id
    if (entry.summary !== undefined) {
      if (typeof entry.summary !== 'string' || entry.summary.trim().length === 0) {
        throw new PruningPlanError('summary for id ' + entry.id + ' must be a non-empty string')
      }
      retain.push({ id: entry.id, summary: entry.summary.trim() })
    } else {
      retain.push({ id: entry.id })
    }
  }
  return { retain }
}

/** Validate plan ids and summary ownership against the selectable items. */
export function validatePruningPlan(plan, items) {
  const byId = new Map(items.map(item => [item.id, item]))
  const entries = []
  for (const entry of plan.retain) {
    const item = byId.get(entry.id)
    if (item === undefined) {
      const ids = items.map(item => item.id)
      const first = ids.length > 0 ? Math.min(...ids) : 0
      const last = ids.length > 0 ? Math.max(...ids) : 0
      throw new PruningPlanError(
        'retain id ' + entry.id + ' is not in the selectable list (valid ids: ' + first + '..' + last + ')',
      )
    }
    const checkpointUser = item.kind === 'user' && item.sourceKind === 'compact-checkpoint'
    if (entry.summary !== undefined && item.kind !== 'tool' && !checkpointUser) {
      throw new PruningPlanError(
        'summary is only allowed on Tool items and compact-checkpoint User items; id ' + entry.id + ' is ' + item.kind,
      )
    }
    if (entry.summary !== undefined && item.kind === 'tool'
      && (item.resultMessageIndex === null || item.resultMessageIndex === undefined)) {
      throw new PruningPlanError('tool item #' + item.id + ' has no result to summarize')
    }
    if (item.kind === 'tool' && item.assistantMessageIndex === null && item.resultMessageIndex === null) {
      throw new PruningPlanError('tool item #' + item.id + ' has no paired call or result in the pruning input')
    }
    entries.push({
      id: entry.id,
      item,
      ...entry.summary === undefined ? {} : { summary: entry.summary },
    })
  }
  return entries
}

function escapedTextBlock(text) {
  return { type: 'text', text: escapeRetainedText(text) }
}

/**
 * Content blocks restored for one retained message. Reasoning and tool-call
 * blocks are not part of the retained history; text and other visible blocks
 * (image/file/etc.) are preserved. A Tool summary replaces the result text.
 */
function restoredMessageBlocks(message, summary) {
  const content = Array.isArray(message?.content) ? message.content : []
  const restored = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    if (block.type === 'reasoning' || block.type === 'tool-call') continue
    if (block.type === 'text') {
      if (typeof block.text !== 'string' || block.text.trim().length === 0) continue
      restored.push(escapedTextBlock(block.text))
    } else {
      restored.push(block)
    }
  }
  if (typeof summary === 'string') {
    const nonText = restored.filter(block => block.type !== 'text')
    return [escapedTextBlock(summary), ...nonText]
  }
  return restored
}

/**
 * Assemble the retained history from the selected items. Assistant text and
 * tool items are separate choices: selecting a tool item only adds the
 * assistant role marker (empty when assistant text was not selected) and the
 * tool result; selecting an assistant text item only adds its visible blocks.
 */
export function assemblePrunedHistory(entries, _items, messages) {
  const list = Array.isArray(messages) ? messages : []
  const blocks = []
  let previousRole
  const emittedAssistant = new Set()
  const appendSegment = (role, content) => {
    const marker = ROLE_MARKERS[role]
    if (marker === undefined) return
    if (blocks.length > 0) {
      blocks.push({ type: 'text', text: previousRole === role ? '\n' : '\n\n' })
    }
    blocks.push({ type: 'text', text: marker + (content.length > 0 ? '\n' : '') })
    for (let index = 0; index < content.length; index += 1) {
      if (index > 0) blocks.push({ type: 'text', text: '\n' })
      blocks.push(content[index])
    }
    previousRole = role
  }

  for (const entry of entries) {
    const item = entry.item
    if (item.kind === 'system') {
      if (item.id === 0) continue
      appendSegment('system', restoredMessageBlocks(list[item.messageIndex], entry.summary))
      continue
    }
    if (item.kind === 'user') {
      appendSegment('user', restoredMessageBlocks(list[item.messageIndex], entry.summary))
      continue
    }
    if (item.kind === 'assistant') {
      emittedAssistant.add(item.messageIndex)
      appendSegment('assistant', restoredMessageBlocks(list[item.messageIndex]))
      continue
    }
    if (item.kind === 'tool') {
      const assistantIndex = item.assistantMessageIndex
      if (assistantIndex !== null && assistantIndex !== undefined && !emittedAssistant.has(assistantIndex)) {
        emittedAssistant.add(assistantIndex)
        appendSegment('assistant', [])
      }
      if (item.resultMessageIndex !== null && item.resultMessageIndex !== undefined) {
        appendSegment('tool', restoredMessageBlocks(list[item.resultMessageIndex], entry.summary))
      }
    }
  }
  if (blocks.length === 0) {
    throw new PruningPlanError('the selected plan produced no retained messages')
  }
  return blocks
}
