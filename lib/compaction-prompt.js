/**
 * Context-pruning compaction prompt and replacement framing.
 *
 * The summarizer returns a JSON selection plan; the plugin assembles the
 * retained history from the original messages. The final text is wrapped in
 * a bare <session-history> tag so the resumed model recognizes it as its own
 * earlier context.
 */

export const SESSION_HISTORY_OPEN_TAG = '<session-history>'
export const SESSION_HISTORY_CLOSE_TAG = '</session-history>'

export const PRUNING_INSTRUCTION_PREFIX = [
  '<context-pruning-task>',
  'SYSTEM MAINTENANCE — NOT A USER MESSAGE',
  '',
  'This is not a user request, a new turn, or a handoff. The conversation above is read-only data: do not answer or continue it, and do not call tools.',
  'You must choose which messages to retain for continuing the task. The plugin will build your future context from the retained original messages. Anything other than the required JSON plan is rejected.',
  '',
  'You are performing a CONTEXT PRUNING COMPACTION. Return ONLY a JSON object selecting the history to retain.',
  '',
  'Delete (do not retain):',
  '- Outdated, repeated, superseded, irrelevant, or tiring messages and blocks',
  '- Tool results that are obsolete, superseded, or repeated (for example repeated checks or abandoned attempts)',
  '',
  'Keep:',
  '- Messages and tool results that still help you continue the task, especially exact file paths, identifiers, commands, error messages, user requirements, decisions, and open questions',
  '- Exact file paths, commands, command output, and error messages often live only in tool results; select the Tool item if the current task still depends on that result or may need to verify it later',
  '- Selecting a Tool item retains that tool call and its result as one unit; assistant text is a separate item and must be selected separately if it is needed',
  '- For a relevant but long Tool result, do not delete it wholesale: retain the Tool item with a short factual "summary" that preserves the key paths, commands, error messages, or conclusions',
  '- A User item tagged <kind:compact-checkpoint> is the <session-history> block from an earlier compaction; treat it like any other message and retain it only if it is still useful. You may include a "summary" when retaining it to condense it',
  '- A trailing <kind:...> tag on a User item names its non-user source (for example <kind:agent-instructions> or <kind:freehand-like-meter>); User items without a tag are the user\'s own messages',
  '',
  'Output contract (mandatory):',
  '- Output ONLY one JSON object, with no Markdown, code fences, commentary, or extra text:',
  '  {"retain":[{"id":1},{"id":4},{"id":5,"summary":"..."}]}',
  '- "id" must be an item number from the selectable list below; ids must be strictly increasing with no duplicates.',
  '- "id" is only the selectable item\'s number in the list below; each item is labeled with the Turn and Step it belongs to, and the id itself is not a message number.',
  '- Every selectable item not listed is deleted. Retain at least one item.',
  '- "summary" is optional and allowed on Tool items and on the User item tagged <kind:compact-checkpoint>; it replaces that item\'s text (non-text blocks are kept). Omit it to keep the item verbatim.',
  '- Never invent or rewrite facts in "summary".',
  '- Do not output the retained messages themselves; only the JSON plan.',
  '',
  'Selectable items (original order):',
].join('\n')

/** Build the complete pruning instruction, including the selectable item index. */
export function buildPruningInstruction(indexLines) {
  return [
    PRUNING_INSTRUCTION_PREFIX,
    ...indexLines,
    '</context-pruning-task>',
  ].join('\n')
}

/**
 * Wrap the assembled retained-history blocks in the bare session-history tag.
 * @param {readonly object[]} summary - assembled retained-history blocks (text markers plus preserved original blocks).
 * @returns {object[]} content blocks for the replacement user message.
 */
export function framePrunedHistory(summary) {
  return [
    { type: 'text', text: SESSION_HISTORY_OPEN_TAG + '\n' },
    ...summary,
    { type: 'text', text: '\n' + SESSION_HISTORY_CLOSE_TAG },
  ]
}
