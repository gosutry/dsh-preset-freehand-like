/**
 * Selection-plan pruning: build the selectable item index, validate the
 * model's retain plan, and assemble retained history from original messages.
 *
 * The selectable-item list shown to the model contains only bracketed type
 * names (no message text or previews). Assembly restores the original message
 * content for the retained items: User/Tool messages keep their original
 * content blocks, Assistant messages keep only their text blocks, and Tool
 * summaries replace only that Tool result's text.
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
})

/** Map one content block to the bracketed type name used by the prompt index. */
function blockTypeLabel(block) {
  if (block === null || typeof block !== 'object') return undefined
  switch (block.type) {
    case 'text':
      return '[Text]'
    case 'image':
      return '[Image]'
    case 'file':
      return '[File]'
    case 'tool-call':
      return '[Tool]'
    case 'reasoning':
      return undefined
    default:
      return typeof block.type === 'string' && block.type.length > 0
        ? '[' + block.type + ']'
        : '[Unknown]'
  }
}

function nonEmptyTextBlocks(message) {
  const content = Array.isArray(message?.content) ? message.content : []
  return content.filter(block =>
    block !== null && typeof block === 'object'
    && block.type === 'text' && typeof block.text === 'string'
    && block.text.trim().length > 0)
}

function hasNonEmptyText(message) {
  return nonEmptyTextBlocks(message).length > 0
}

function hasNonTextBlock(message, excludedTypes = []) {
  const content = Array.isArray(message?.content) ? message.content : []
  return content.some(block =>
    block !== null && typeof block === 'object'
    && block.type !== 'text' && !excludedTypes.includes(block.type))
}

function hasSelectableContent(message, excludedTypes = []) {
  return hasNonEmptyText(message) || hasNonTextBlock(message, excludedTypes)
}

function uniqueBlockLabels(message, options = {}) {
  const content = Array.isArray(message?.content) ? message.content : []
  const labels = []
  const seen = new Set()
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    if (options.skipText === true && block.type === 'text') continue
    if (block.type === 'text' && (typeof block.text !== 'string' || block.text.trim().length === 0)) continue
    const label = blockTypeLabel(block)
    if (label === undefined || seen.has(label)) continue
    seen.add(label)
    labels.push(label)
  }
  return labels
}

function toolCallIds(message) {
  const ids = []
  const content = Array.isArray(message?.content) ? message.content : []
  for (const block of content) {
    if (block === null || typeof block !== 'object' || block.type !== 'tool-call') continue
    const id = typeof block.id === 'string' && block.id.length > 0
      ? block.id
      : (typeof block.toolCallId === 'string' ? block.toolCallId : '')
    if (id.length > 0) ids.push(id)
  }
  return ids
}

/**
 * Build the selectable items for one pruning input. User messages and Tool
 * results are selectable when they carry content; Assistant messages are
 * selectable only when they have text. Assistant messages that only call
 * tools are not selectable; their Tool results remember the parent assistant
 * message so it can be paired back.
 */
export function buildPruningItems(messages) {
  const list = Array.isArray(messages) ? messages : []
  const callOwner = new Map()
  for (let index = 0; index < list.length; index += 1) {
    const message = list[index]
    if (message?.role !== 'assistant') continue
    for (const id of toolCallIds(message)) callOwner.set(id, index)
  }

  const items = []
  let lastCallAssistant = null
  for (let index = 0; index < list.length; index += 1) {
    const message = list[index]
    const role = message?.role
    if (role === 'user') {
      if (!hasSelectableContent(message, ['reasoning'])) continue
      items.push({
        id: items.length + 1,
        role: 'User',
        messageIndex: index,
        types: uniqueBlockLabels(message),
        parentMessageIndex: null,
        parentItemId: null,
      })
      continue
    }
    if (role === 'assistant') {
      const callIds = toolCallIds(message)
      if (hasNonEmptyText(message)) {
        const types = ['[Assistant]', ...uniqueBlockLabels(message)]
        items.push({
          id: items.length + 1,
          role: 'Assistant',
          messageIndex: index,
          types: [...new Set(types)],
          parentMessageIndex: null,
          parentItemId: null,
        })
      }
      if (callIds.length > 0) lastCallAssistant = index
      continue
    }
    if (role === 'tool') {
      if (!hasSelectableContent(message, ['reasoning', 'tool-call'])) continue
      const callId = typeof message.toolCallId === 'string'
        ? message.toolCallId
        : (typeof message.source?.callId === 'string' ? message.source.callId : '')
      const mapped = callId.length > 0 ? callOwner.get(callId) : undefined
      const parentMessageIndex = mapped === undefined ? lastCallAssistant : mapped
      const parentItem = parentMessageIndex === null || parentMessageIndex === undefined
        ? undefined
        : items.find(item => item.role === 'Assistant' && item.messageIndex === parentMessageIndex)
      const types = []
      if (parentMessageIndex !== null && parentMessageIndex !== undefined && parentItem === undefined) {
        // The calling Assistant has no text and therefore no item of its own.
        types.push('[Tool]')
      }
      types.push('[Result]', ...uniqueBlockLabels(message, { skipText: true }))
      items.push({
        id: items.length + 1,
        role: 'Tool',
        messageIndex: index,
        types: [...new Set(types)],
        parentMessageIndex: parentMessageIndex === undefined ? null : parentMessageIndex,
        parentItemId: parentItem === undefined ? null : parentItem.id,
      })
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

/** Render the numbered selectable-item index included in the pruning prompt. */
export function formatItemIndex(items) {
  return items.map(item => '#' + item.id + ' ' + item.types.join(' '))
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
  let previous = 0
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
    if (!Number.isInteger(entry.id) || entry.id <= 0) {
      throw new PruningPlanError('retain item #' + (index + 1) + ' must have a positive integer id')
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
      throw new PruningPlanError(
        'retain id ' + entry.id + ' is not in the selectable list (valid ids: 1..' + items.length + ')',
      )
    }
    if (entry.summary !== undefined && item.role !== 'Tool') {
      throw new PruningPlanError(
        'summary is only allowed on Tool items; id ' + entry.id + ' is ' + item.role,
      )
    }
    if (item.role === 'Tool' && (item.parentMessageIndex === null || item.parentMessageIndex === undefined)) {
      throw new PruningPlanError('tool item #' + item.id + ' has no paired assistant message in the pruning input')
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
 * Content blocks restored for one retained message.
 * - User and Tool messages keep their original blocks (text, image, file, new
 *   blocks), in order; reasoning/tool-call blocks are not part of them.
 * - Assistant messages keep only their original text blocks.
 * - A Tool summary replaces that Tool result's text; non-text blocks remain.
 */
function restoredMessageBlocks(message, summary) {
  const content = Array.isArray(message?.content) ? message.content : []
  if (message?.role === 'assistant') {
    const texts = []
    for (const block of content) {
      if (block === null || typeof block !== 'object' || block.type !== 'text') continue
      if (typeof block.text === 'string' && block.text.length > 0) texts.push(block.text)
    }
    return texts.length > 0 ? [escapedTextBlock(texts.join('\n'))] : []
  }
  const restored = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    if (block.type === 'text') {
      if (typeof block.text !== 'string' || block.text.length === 0) continue
      restored.push(escapedTextBlock(block.text))
    } else if (block.type === 'reasoning' || block.type === 'tool-call') {
      continue
    } else {
      restored.push(block)
    }
  }
  if (message?.role === 'tool' && typeof summary === 'string') {
    const nonText = restored.filter(block => block.type !== 'text')
    return [escapedTextBlock(summary), ...nonText]
  }
  return restored
}

/**
 * Assemble the retained history from the original messages. Selecting a Tool
 * item automatically includes its assistant call message once; assistant
 * messages with no text become an empty <|Assistant|> marker before their Tool
 * results. Tool summaries replace only that Tool item's text.
 *
 * The result is an array of ContentBlocks: role markers and single newlines
 * are text blocks; retained original image/file/new blocks are preserved as
 * their original block objects. Consecutive messages of different roles are
 * separated by a blank line, same-role messages by a single newline.
 */
export function assemblePrunedHistory(entries, items, messages) {
  const list = Array.isArray(messages) ? messages : []
  const summaryByMessage = new Map()
  const included = new Set()
  for (const entry of entries) {
    included.add(entry.item.messageIndex)
    if (entry.summary !== undefined) summaryByMessage.set(entry.item.messageIndex, entry.summary)
    if (entry.item.role === 'Tool') {
      if (entry.item.parentMessageIndex === null || entry.item.parentMessageIndex === undefined) {
        throw new PruningPlanError('tool item #' + entry.item.id + ' has no paired assistant message in the pruning input')
      }
      included.add(entry.item.parentMessageIndex)
    }
  }

  const blocks = []
  let previousRole
  for (const messageIndex of [...included].sort((left, right) => left - right)) {
    const message = list[messageIndex]
    const role = message?.role
    const marker = ROLE_MARKERS[role]
    if (marker === undefined) continue
    const summary = role === 'tool' ? summaryByMessage.get(messageIndex) : undefined
    const content = restoredMessageBlocks(message, summary)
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
  if (blocks.length === 0) {
    throw new PruningPlanError('the selected plan produced no retained messages')
  }
  return blocks
}
