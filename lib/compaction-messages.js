/**
 * Build the replayed conversation prefix for pruning and strip historical
 * reasoning blocks from the copy sent to the pruning model.
 */

/** Return a complete provider/model route, or undefined. */
export function completeRoute(route) {
  if (route === null || route === undefined || typeof route !== 'object') return undefined
  if (typeof route.provider !== 'string' || route.provider.length === 0) return undefined
  if (typeof route.model !== 'string' || route.model.length === 0) return undefined
  return { provider: route.provider, model: route.model }
}

/** Route recorded on the latest assistant message, or undefined before one exists. */
export function answeredRoute(session) {
  for (let seq = session.seq - 1; seq >= 0; seq -= 1) {
    const event = session.eventAt(seq)
    if (event === undefined || event.type !== 'assistant/message') continue
    const source = event.data?.message?.source
    const route = completeRoute(source)
    if (route !== undefined) return route
  }
  return undefined
}

/**
 * Resolve the route that summarizes the conversation: latest answered route,
 * then the latest request header, then the agent options.
 */
export function conversationTarget(agent) {
  const session = agent.session
  return answeredRoute(session)
    ?? completeRoute(session.requestHeader()?.config)
    ?? completeRoute(agent.options)
}

/**
 * Reconstruct the cacheable prefix for the shadowed region: the system head
 * (when present), the header's tool schemas, and the region's derived messages
 * in surface order.
 */
export function buildSummarizationInput(session, shadowedSeqs) {
  const header = session.requestHeader()
  const nodes = session.surface?.nodes ?? []
  const headEvent = nodes.length > 0 ? session.eventAt(nodes[0]) : undefined
  const head = headEvent !== undefined && headEvent.type === 'system/message' ? headEvent : undefined
  const system = head === undefined ? null : session.deriveEventMessage(head)
  const regionMessages = []
  for (const seq of shadowedSeqs) {
    const event = session.eventAt(seq)
    if (event === undefined) continue
    const message = session.deriveEventMessage(event)
    if (message !== null && message !== undefined) regionMessages.push(message)
  }
  return {
    ...(header?.tools === undefined ? {} : { tools: header.tools }),
    messages: system === null ? regionMessages : [system, ...regionMessages],
  }
}

/** Whether this message's reasoning could be replayed to the summary target. */
function shouldStripMessage(message, target) {
  if (target === undefined || target === null) return true
  const source = message.source
  if (source === null || typeof source !== 'object' || source.kind !== 'model') return true
  if (typeof source.provider !== 'string' || typeof source.model !== 'string') return true
  return source.provider === target.provider && source.model === target.model
}

/** Remove replayState from a copied source without mutating the original. */
function withoutReplayState(source) {
  const copy = { ...source }
  delete copy.replayState
  return copy
}

/**
 * Keep replay metadata aligned with the filtered content blocks. When the
 * block metadata cannot be aligned, drop replayState so the adapter degrades
 * to provider-neutral history instead of rejecting the request.
 */
function filterReplayState(source, originalLength, keepIndices) {
  if (source.replayState === undefined) return source
  const state = source.replayState
  if (state === null || typeof state !== 'object' || Array.isArray(state)) {
    return withoutReplayState(source)
  }
  if (!Object.prototype.hasOwnProperty.call(state, 'blocks') || state.blocks === undefined) {
    return source
  }
  if (!Array.isArray(state.blocks) || state.blocks.length !== originalLength) {
    return withoutReplayState(source)
  }
  const blocks = keepIndices.map(index => {
    const entry = state.blocks[index]
    if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)
      && entry.type === 'tool-call' && Object.prototype.hasOwnProperty.call(entry, 'thoughtSignature')) {
      const copy = { ...entry }
      delete copy.thoughtSignature
      return copy
    }
    return entry
  })
  return { ...source, replayState: { ...state, blocks } }
}

/**
 * Strip reasoning blocks from assistant messages that would replay them to the
 * summary target. Returns new message objects; inputs are never mutated.
 * Reasoning-only messages are dropped entirely.
 * @param {readonly object[]} messages - derived conversation messages.
 * @param {{provider: string, model: string}|undefined} target - summary route.
 * @returns {object[]} filtered message copies.
 */
export function stripReasoningForSummary(messages, target) {
  const out = []
  for (const message of messages) {
    if (message === null || typeof message !== 'object') continue
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      out.push(message)
      continue
    }
    const hasReasoning = message.content.some(block => block !== null && typeof block === 'object' && block.type === 'reasoning')
    if (!hasReasoning || !shouldStripMessage(message, target)) {
      out.push(message)
      continue
    }
    const keepIndices = []
    for (let index = 0; index < message.content.length; index += 1) {
      const block = message.content[index]
      if (block !== null && typeof block === 'object' && block.type === 'reasoning') continue
      keepIndices.push(index)
    }
    if (keepIndices.length === 0) continue
    const content = keepIndices.map(index => message.content[index])
    const source = message.source
    let nextSource = source
    if (source !== null && typeof source === 'object' && source.kind === 'model') {
      nextSource = filterReplayState(source, message.content.length, keepIndices)
    }
    out.push({
      ...message,
      content,
      ...(nextSource === source ? {} : { source: nextSource }),
    })
  }
  return out
}
