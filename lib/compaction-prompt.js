/**
 * Context-pruning compaction prompt and replacement framing.
 *
 * The summarizer is told to prune the conversation itself, not to write a
 * handoff summary. The returned text is wrapped in a bare <session-history>
 * tag so the resumed model recognizes it as its own earlier context.
 */

export const SESSION_HISTORY_OPEN_TAG = '<session-history>'
export const SESSION_HISTORY_CLOSE_TAG = '</session-history>'

export const PRUNING_INSTRUCTION = [
  'You are performing a CONTEXT PRUNING COMPACTION. Replace the context above with the history you choose to keep for continuing the task.',
  '',
  'Delete:',
  '- Outdated, repeated, superseded, irrelevant, or tiring messages and blocks, including user rants and messages you are done with',
  '- Any tool call or result you no longer need',
  '',
  'Keep:',
  '- Messages, tool calls, and tool results that still help you continue the task, unchanged',
  '- Exact file paths, identifiers, commands, error messages, user requirements, decisions, and open questions',
  '',
  'This output becomes your own context: anything you leave out will no longer be visible to you. Choose carefully.',
  '',
  '- Output only the retained history: do not call any tool.',
  '- Keep the same role-marked format: each retained message begins with <|User|>, <|Assistant|>, or <|Tool|>; line breaks inside a message are part of it. Do not output <|System|>, headings, commentary, or code fences.',
  '- Keep each tool call paired with its result.',
  '- Never invent or rewrite facts.',
  '- If an earlier <session-history> block appears, prune it along with the rest.',
].join('\n')

/**
 * Wrap the model's retained-history text in the bare session-history tag.
 * @param {readonly object[]} summary - text-only model output blocks.
 * @returns {object[]} content blocks for the replacement user message.
 */
export function framePrunedHistory(summary) {
  return [
    { type: 'text', text: `${SESSION_HISTORY_OPEN_TAG}\n` },
    ...summary,
    { type: 'text', text: `\n${SESSION_HISTORY_CLOSE_TAG}` },
  ]
}
