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

