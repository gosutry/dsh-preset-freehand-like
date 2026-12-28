/**
 * Build the replayed conversation prefix for pruning.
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

/** Build turn/step metadata for every event up to the requested sequence. */
function buildSeqTimeline(session, maxSeq) {
  const metadata = new Map()
  let turn = null
  let step = null
  for (let seq = 0; seq <= maxSeq; seq += 1) {
    const event = session.eventAt(seq)
    if (event === undefined || event === null) continue
    if (event.type === 'turn/start') {
      if (typeof event.data?.turn === 'number') turn = event.data.turn
      step = null
    } else if (event.type === 'step/start') {
      if (typeof event.data?.step === 'number') step = event.data.step
      if (typeof event.data?.turn === 'number') turn = event.data.turn
    }
    metadata.set(seq, {
      turn: typeof event.data?.turn === 'number' ? event.data.turn : turn,
      step: typeof event.data?.step === 'number' ? event.data.step : step,
    })
  }
  return metadata
}

/**
 * Reconstruct the cacheable prefix for the shadowed region: the system head
 * (when present), the header's tool schemas, and the region's derived messages
 * in surface order, together with their turn/step metadata.
 */
export function buildSummarizationInput(session, shadowedSeqs) {
  const header = session.requestHeader()
  const nodes = session.surface?.nodes ?? []
  const shadowed = Array.isArray(shadowedSeqs) ? shadowedSeqs : []
  const headEvent = nodes.length > 0 ? session.eventAt(nodes[0]) : undefined
  const head = headEvent !== undefined && headEvent.type === 'system/message' ? headEvent : undefined
  const maxSeq = Math.max(head !== undefined ? head.seq : -1, ...shadowed)
  const timeline = buildSeqTimeline(session, maxSeq)
  const entryFor = (seq, event, message) => ({
    seq,
    eventType: event.type,
    turn: timeline.get(seq)?.turn ?? null,
    step: timeline.get(seq)?.step ?? null,
    message,
  })
  const system = head === undefined ? null : session.deriveEventMessage(head)
  const systemEntry = system === null || system === undefined ? null : entryFor(head.seq, head, system)
  const regionEntries = []
  for (const seq of shadowed) {
    const event = session.eventAt(seq)
    if (event === undefined) continue
    const message = session.deriveEventMessage(event)
    if (message !== null && message !== undefined) {
      regionEntries.push(entryFor(seq, event, message))
    }
  }
  const entries = systemEntry === null ? regionEntries : [systemEntry, ...regionEntries]
  return {
    ...(header?.tools === undefined ? {} : { tools: header.tools }),
    messages: entries.map(entry => entry.message),
    entries,
    systemEntry,
  }
}
