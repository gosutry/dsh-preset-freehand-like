# dsh-preset-freehand-like

[简体中文](../README.md) | **English** | [日本語](README.ja.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

A minimal Agent preset plugin for DeepSeek Harness (DSH). Once enabled, new sessions gain two options in the agent preset picker:

- **Freehand-like mode** (`freehand-like`): directly uses the platform shell, background jobs, and `read_image`.
- **Freehand-like PTC mode** (`freehand-like-ptc`): exposes only `run_code` and calls the same capabilities inside programs.

Both presets include a controlled system prompt, skill catalog, token meter, full tool output logs, context-pruning compaction (CONTEXT PRUNING), a compaction settings page, and log cleanup.

Requires DSH: `>=0.3.0-rc.2 <1.0.0-0`.

## Installation and enablement

Install this directory/repository from the DSH Plugins page, or add it to a profile via CLI:

```bash
dsh plugin --profile <profile> add <plugin-directory-or-repository>
```

`<profile>` is e.g. `desktop` or `web`. After installing and enabling, restart or refresh DSH, then select **Freehand-like mode** or **Freehand-like PTC mode** as the Agent preset for a new session. The plugin does not modify other presets.

## Actual behavior

### Presets and available tools

| Capability | Freehand-like mode | Freehand-like PTC mode |
| --- | --- | --- |
| Direct tools | Platform shell (Windows: `pwsh`, other platforms: `bash`), `read_image`, `job_output`, `job_list`, `job_kill`, matching MCP loaders | `run_code` only |
| Shell | Direct call | Call `tools.pwsh` or `tools.bash` inside a program |
| Image reading | `read_image` | `tools.read_image` |
| Background jobs | `job_output` / `job_list` / `job_kill` | `tools.job_output` / `tools.job_list` / `tools.job_kill` |
| Skill loading | No `skill` tool; the catalog gives skill locations, text files are read via shell | `tools.skill({ name })` |
| Runtime dependencies | Not provided | `tools.load_workspace_dependencies` (only mounted on desktop profile when `DSH_PRIMARY_RUNTIME` exists) |
| Runtime API inspection | Not provided | `tools.cordis_inspect` (read-only) |
| MCP | Only allows on-demand loaders matching `mcp__<server>__load_tools` | The same loader can be called inside programs |
| File read/write/edit | No `read` / `write` / `edit` / `apply_patch`; text file operations go through the shell | Same |

Notes:

- Both modes enable only `readImage` in `tool-fs`, so images can be read; reading and writing text files must go through the shell.
- Shell tools already registered in the top-level profile are recognized by their actual registered names and merged into the allowlist; no tool names are hardcoded.
- In PTC mode, the model sees only `run_code`; other capabilities appear only as `tools.*` bindings inside programs.

### System prompt

- By default, reads the persona prefix from the official DSH minimal preset (`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` or `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`).
- Can be overridden with fixed text via the `prompt.basePrompt` config.
- Disables the host's default runtime-context system section injection.
- During system prompt assembly, keeps only: persona prefix (once), `behavior:progress-updates` (when the host provides that plugin), `tools:sdk` (PTC tool signatures), `ui:deliverable-file-references` (PTC only, sentences mentioning present stripped), and `mcp:<server>:tools` (on-demand MCP guidance). Other plugin-injected system prompt sections are dropped, including standalone guidance sections such as `tool:bash` and `tool:jobs` provided by host tools.

### Tool contract `<tool-contract>`

- Native mode: in model-visible tool definitions, the top-level `description` and parameter `description` annotations are stripped; types, `required`, `enum`, `const`, `default`, and `examples` remain. Tool and parameter descriptions are provided by a `<tool-contract>` user message instead; that message does not duplicate `default`/`examples`.
- PTC mode: `tools:sdk` keeps only the official preamble and compact `declare const tools` type signatures (official `ToolArgsMap`/`ToolOutputMap`/`Image`/`ToolCallError` declarations are not kept; the runtime does not depend on these types); `run_code`'s own `description` and parameter descriptions are empty; tool descriptions, parameter descriptions, defaults, and examples live in the `<tool-contract>` message.
- When the tool set changes, the contract message is republished with a replacement notice; when tools are removed, a retirement notice is published; after compaction hides the old contract message, it is rebuilt from the current tool snapshot on the next step.
- Contract content is deduplicated by SHA-256 digest; it is not injected again when unchanged.

### Token meter

Once per turn, when triggered by a user message, time context, or runtime context, a `<system-reminder>` is injected, for example:

```text
<system-reminder>
[dsh-meter] turn 1 step 1 | context ~12,345 / 128,000 tokens | in 900 (cached 500) out 120
</system-reminder>
```

- Shows turn/step, estimated context tokens, context window (optional), input tokens (including cached reads; cache writes optional), and output tokens.
- Only one meter is injected per batch; duplicate skill invocations and identical `AGENTS.md` instructions are removed.
- Skill invocation expansion messages are moved after the meter.
- Contains no cost or elapsed-time fields.
- Context pressure comes from `sessionProjections`; falls back to `tokenMeter.measure()` when unavailable.

### Skill catalog and `/skill-name`

- Each managed agent fetches available skills at pre-step; only when the skill list changes is a `<system-reminder>` catalog injected or updated, with entries formatted as `- name: description (location)` and descriptions truncated to 500 characters by default.
- Native mode keeps only skills in filesystem directories (excluding skills inside `.asar` archives); PTC mode keeps all model-invocable skills.
- `/skill-name` in user messages (lowercase letters, digits, hyphens) expands to the skill's full instructions; the skill must be user-invocable, and the same name and form are expanded only once.
- In PTC mode, `tools.skill({ name })` loads the full skill text on demand; native mode does not expose the `skill` tool, and the catalog gives the `SKILL.md` path, which the model reads with the shell.

### Full output logs

Default directory: `$DSH_HOME/freehand-like/logs` (or `~/.dsh/freehand-like/logs` when `DSH_HOME` is unset).

- Background job log: `<output-dir>/<sessionId>/jobs/<jobId>.log`
  - Header records `job_id`, `session_id`, `kind`, `started_at`, `tool_call_id`, and the command.
  - Body continuously writes full output by cursor.
  - Footer records `status`, `finished_at`, `exit_code`, `detail`, `cause`, and spill sidecar paths.
- When the in-memory ring buffer loses data, automatically copies host spill files to sidecars in the same directory:
  - `<jobId>.stdout.log`
  - `<jobId>.stderr.log`
  - `<jobId>.stream-N.log` for multiple streams
- Pure `run_code` output with meaningful output and no sub-tool calls is written to `<output-dir>/<sessionId>/jobs/run_code-<callId>.log`, containing the description, code, and output.
- A log notice is inserted before the first text block of the tool result:
  - Running: `[freehand-like live output: <path>]`
  - Complete: `[freehand-like full output: <path>]`
  - Main log partial but sidecar exists: `[freehand-like full output: <sidecar>]` plus `[freehand-like main log (partial): <main>]`
  - Incomplete without spill file: `[freehand-like output log (incomplete; no spill file): <path>]`
- Log files are created with `0600` permissions; active files being written are skipped during cleanup.

### Context-pruning compaction (CONTEXT PRUNING)

Compaction no longer writes a handoff summary. Instead, the model returns a retention plan: the selectable-item list shows only bracketed type names (no message text), and the model returns only the ids to retain plus optional Tool summaries; the plugin restores the history from the original content for those ids (User/Tool messages keep their original content blocks, Assistant messages keep only their text; pure tool-call assistant turns are auto-paired, with an empty `<|Assistant|>` inserted when they have no text) and replaces the original range.

- **Range**: starts at the first non-system message and ends before the retained recent tail; the initial system message is never included, the range never splits a tool call/result pair, and at least the newest message is kept.
- **Input**: the system message at the start of the session, the current request's tool definitions, and the original messages in the selected range, followed by a pruning instruction.
- **Pruning instruction**: wrapped in `<context-pruning-task>`, declares system maintenance, not a user message, read-only data, and no answering/continuing/tool calls; lists the selectable item ids and type names (`[Text]`, `[File]`, `[Image]`, `[Tool]`, `[Result]`, `[Assistant]`; new blocks `[<type>]`; no message text or previews; pure tool-call assistant turns are not numbered separately) and asks the model for only a JSON plan `{"retain":[{"id":1},{"id":5,"summary":"..."}]}`; ids increase without duplicates, unlisted items are deleted, and `summary` is allowed only on Tool items.
- **Replacement**: the model returns only the JSON plan; the plugin assembles the retained history in original order: User/Tool messages keep their original content blocks, Assistant messages keep only their original text blocks (an empty `<|Assistant|>` marker when there is no text), and a Tool summary replaces only that Tool item's text; type names never enter the final history. Use a single newline inside a message and a blank line between role changes, wrap the result in bare `<session-history>` tags, and replace the original range with one user message. Standalone role-marker or `<session-history>` tag lines inside retained text are escaped with a leading backslash so they cannot be mistaken for real boundaries.
- **Plan validation**: the plugin validates the JSON plan: `retain` is non-empty, `id` values exist in the selectable list and increase without duplicates, and `summary` is allowed only on Tool items; retained history is assembled in original order. An invalid plan is retried with feedback inside this same compaction, up to `planRetries` times; when exhausted, compaction fails, no replacement is written, and the original history is kept.
- **Triggers**: automatic compaction runs when the estimated context reaches the trigger point (pressure) or actually overflows; when the host provides a tool result pruner, old tool results are pruned first and the context is re-measured. Manual `/compact` compacts the whole currently compactable history.

### Compaction and settings page

The settings page is registered in the settings area as **Freehand-like mode**, order 60. Disabling the settings page UI row only hides the page; it does not affect saved settings or the preset itself.

- **Auto compaction**: on by default. When off, no automatic pressure compaction or overflow recovery is performed; manual `/compact` always works.
- **Default parameters**: trigger ratio 100%, safety headroom `max(0, window − 2×output reserve)`, retention 0, and 1 each for result-too-large retries, compaction-request overflow retries, and compaction-plan retries; when the summary output cap is not set explicitly, it first uses the explicitly set safety headroom at the same level or globally; only when neither is set does it use the current session model's output reserve (or the summary model's default max output when a separate summary model is configured).
- **Output reserve O**: prefer the request header's `maxTokens`, otherwise the model `defaultMaxTokens`; when O is missing or 0 the engine falls back to `floor(window / 3)` and requires `0 < O < window`.
- **Trigger and retention**: trigger ratio (%), safety headroom (tokens), verbatim retention ratio (%) or fixed retention (tokens), summary output limit (tokens).
- **Summary and retries**: summary model (provider/model selected as a pair; when blank in a per-model card, it uses the model selected in that card; when there is no matching card, it uses the explicit global setting, and if that is also blank, the current session model), result-too-large retry count, compaction-request overflow retry count, and compaction-plan retry count.
- **Per-model overrides**: one compaction scheme card per model; add, edit, or remove; when the summary model is blank it uses the model selected in that card directly, while other blank fields first inherit explicit global values, otherwise that model's own defaults; when the summary output cap is blank, it first uses the explicitly set safety headroom of the same model card or globally, then falls back to the model's output reserve.
- **Context budget preview**: based on the current session model (falling back to the catalog default model), draws the window limit, model max output, safety headroom, trigger ratio line, actual trigger point, verbatim retention, and summary cap.
  - Message budget = context window − model max output
  - Pressure budget = message budget − safety headroom
  - Actual trigger point = `min(floor(window × trigger ratio), pressure budget)`
  - Verbatim retention is fixed tokens or `floor(actual trigger point × retention ratio)`
  - Warns when verbatim retention is not less than the actual trigger point.
- **Save behavior**: only explicitly filled fields are written to config; empty fields use `unset` to clear overrides and inherit defaults; inputs and model override uniqueness are validated before saving; a config revision conflict rejects the save and prompts a retry.
- **Reset to defaults / Discard changes / Save settings**: clear all overrides, return to the last saved snapshot, and submit form changes respectively.
- **Clear cache**: shows this plugin's log file count, total size, active file count, and log directories; refreshes stats; after confirmation deletes only logs generated by this plugin, skips active logs, and tries to remove empty `jobs/` and session directories; does not touch sessions, settings, skills, or other plugin caches.

Settings page backend APIs:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Returns model catalog, default model, log stats, compaction defaults computed for the default model, and errors |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Queries a model's context window and default max output |
| `POST` | `/freehand-like-settings/clear-logs` | Clears logs on same-origin requests and returns updated stats |

## Configuration

These settings live on the corresponding plugin rows in `cordis.patch.yml`; compaction parameters are managed by the settings page.

| Config path | Default | Effect |
| --- | --- | --- |
| `prompt.basePrompt` | `null` | When `null`, reads the official minimal persona prefix; a non-empty string overrides it |
| `gate.allowLoadTools` | `true` | Whether to allow MCP on-demand loaders matching the pattern |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | Regex matching MCP loader tool names |
| `skills.enabled` | `true` | Registers the skill tool, catalog injection, and slash expansion |
| `skills.slashInvocation` | `true` | Whether to expand `/skill-name` |
| `skills.maxDescriptionChars` | `500` | Maximum description characters in the skill catalog (minimum 3) |
| `meter.enabled` | `true` | Whether to inject the token meter |
| `meter.includeContextWindow` | `true` | Whether the meter shows `/ context window` |
| `meter.includeCacheWrite` | `false` | Whether the meter shows `cache write` |
| `output-log.enabled` | `true` | Whether to write full output logs |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | Log root; relative paths resolve against the package root |

`freehand-like-settings` compaction fields (`auto`, `thresholdRatio`, `headroomTokens`, `retainRatio`, `retainTokens`, `maxTokens`, `planRetries`, `summarizationProvider`, `summarizationModel`, `compactionRetries`, `maxOverflowRetries`, `modelPolicies`) are written by the settings page and are not listed in the fixed defaults table above; `auto` defaults to `true`.

## Compatibility and limitations

- Requires DSH `>=0.3.0-rc.2 <1.0.0-0`.
- Neither mode provides text file read/write/edit tools; file I/O must go through the shell.
- Native mode does not expose `skill`, `load_workspace_dependencies`, or `cordis_inspect`; the latter two are mounted only in PTC mode.
- `load_workspace_dependencies` is mounted only on desktop profile when the DSH primary runtime env var `DSH_PRIMARY_RUNTIME` exists.
- MCP only allows loaders matching `loaderPattern`; other MCP tools are blocked by the gate.
- Auto compaction is on by default; turn it off in the settings page when not needed.
- Context-pruning compaction rewrites history: facts, constraints, tool results, and reasoning removed by the model are no longer visible, and tool results may also be shortened, summarized, or rewritten, so important details may be missed; write constraints that must persist into workspace files such as `AGENTS.md`.
- The pruned message must be strictly smaller than the replaced content, otherwise compaction fails and no replacement is written; automatic compaction also errors when the context is still above the trigger point after retries are exhausted.
- When pruning output is truncated at `maxTokens` (`MAX_TOKENS`) or contains image output, compaction fails and no partial history is written.
- When the pruning plan is still invalid after `planRetries` retries, compaction fails and no replacement is written; the original history is kept. Each failed attempt logs its usage (input/output/cache-read/cache-write tokens), and the final error includes a usage summary.
- The verbatim retention ratio `retainRatio` must be less than 1, and fixed retention must stay below the trigger point; when the safety headroom and output reserve exhaust the window (no pressure budget left), that model's compaction configuration is rejected.
- Manual `/compact` requires an idle agent; it is rejected while a turn is open or queued work is pending.
- Output logs keep consuming disk; clean them up manually in the settings page; active logs cannot be deleted.
- When `prompt.basePrompt` is `null`, the plugin depends on the official minimal preset; if the host lacks `@deepseek-ai/dsh-web-app` or `@deepseek-ai/dsh-sdk-preset` and `basePrompt` is not explicitly configured, plugin loading fails.
- PTC mode depends on the official `PtcToolRegistry` entry structure; if upstream changes it, the plugin fails at activation instead of silently degrading.
- The prompt whitelist filters standalone guidance sections from host tools (`tool:bash`, `tool:jobs`, etc.); tool descriptions still come from compact definitions and `<tool-contract>`, but the corresponding behavior guidance does not enter the system prompt.
- The budget preview uses the model's raw `defaultMaxTokens`; the engine falls back to `floor(window / 3)` when `defaultMaxTokens` is missing or 0, so the displayed trigger points may differ.
- The settings page submits through the Schemastery schema and the plugin runtime revalidates with stricter rules; when a manual patch writes an invalid combination, `/state` does not report the runtime `validationError`, so the page may show saved while the engine keeps the old config.
- On a `tools/change` gate refresh failure, the old restriction is released first and only a warning is logged; if the host or a custom plugin causes the refresh to fail, that agent may temporarily be unconstrained by the allowlist.
- After the `jobs` service reloads, the `disposed` flag in the output-log closure is not reset, so later logging may stop; reload the plugin or restart the host to recover.
- Full output logs record commands and raw output and may contain sensitive information; they are protected only by `0600` file permissions and must be cleaned manually from the settings page.

## Technical implementation

### Plugin rows and preset registration

- `cordis.patch.yml` inserts two rows: `preset-freehand-like` (settings service, HTTP routes, native/PTC preset registration) and `freehand-like-settings` (only carries Web settings page UI row policy).
- `FreehandLikePreset` in `lib/preset.js`, on initialization:
  1. installs the shell registration observer;
  2. mounts the settings service;
  3. registers the native preset;
  4. through `derivePtcPlugins`, replaces the native root registry in the base plugin table with `ptc-registry`, then appends PTC-only plugins (`workspace-dependencies`, `tool-cordis`);
  5. registers the PTC preset;
  6. releases both presets on unload.
- Even when the settings row is disabled, the preset row still reads settings from the Loader entry's config, so settings continue to apply.

### Prompt control

- `lib/prompt.js` locates and parses the official minimal preset YAML via `createRequire` / `import.meta.resolve`, extracting `persona.config.prefix`.
- Calls `systemPrompt.suppressRuntimeContext()` to disable the host runtime-context system section.
- On `system-prompt/assemble` with prepend priority, filters sections to keep only `deployment:persona-prefix`, `behavior:progress-updates`, `tools:sdk`, `ui:deliverable-file-references` (PTC only, sentences mentioning present stripped), and sections matching `^mcp:.+:tools$`; keeps a single persona prefix and forces it to the resolved text.

### Tool gate

- `lib/shell-registry.js` wraps `tools.register`, records actual tool names registered by entries depending on the `shell` / `terminals` services, and groups them by Cordis scope; merges top-level names with the scope chain.
- `lib/gate.js` derives base tools from the preset Loader tree: tools from `tool-fs` config, the three jobs tools, skills' `skill`, `workspace-dependencies`' `load_workspace_dependencies`, and `tool-cordis`' `cordis_inspect`.
- On every `agent/created` and `tools/change`, computes the allowlist for agents in the current preset scope and calls `agent.ctx.tools.restrict({ allow })`; strict failure rollback on creation, non-strict retries (3) on tool changes.
- Native mode excludes `skill`, `load_workspace_dependencies`, and `cordis_inspect` via `NATIVE_BLOCKED_TOOLS`.

### Compact tool definitions and tool contract

- `lib/ptc-sdk.js`: takes the official `renderToolsSdk` fixed preamble, truncates at the TypeScript declaration fence; renders compact JSON Schema → TypeScript type signatures itself; also generates tool/parameter annotation text.
- `lib/ptc-registry.js`: extends official `PtcToolRegistry`, replaces the model-visible `run_code` entry with an empty description and no parameter descriptions; `renderSdk` returns compact signatures and stores annotations from the same bindings snapshot in a per-agent snapshot.
- `lib/native-registry.js`: extends official `NativeToolRegistry`, sets `description: ''` on model-visible definitions and recursively strips schema `description`; execution callbacks remain unchanged from the original definition, and when capturing a contract snapshot it resolves the original via the `origin` chain or same-name + parameter-structure validation and rehydrates descriptions.
- `lib/tool-contract.js`: reads the same-step snapshot at `agent/pre-step`; if the digest differs from the currently visible contract, appends a `<tool-contract>` user message; supports replacement and retirement notices, and republishes after compaction/replacement using `session.surface.replaceGeneration`.

### Skills

- `lib/skills.js` reuses the host `skills` service and does not load official `dsh-tool-skill`, avoiding duplicate skill catalogs and duplicate `/name` logic.
- `lib/skill-tool.js` registers the `skill` tool: validates skill name, checks model invocability and availability, returns `name`, `provider`, `resourceBase`, and `content`.
- Catalog injection and slash expansion both happen at `agent/pre-step`; the catalog digest is SHA-256-based and unchanged catalogs are not re-injected; skill invocation messages are deduplicated and moved to the end by the meter plugin.

### Token meter

- `lib/meter.js` attaches listeners only to agents in this preset via preset scope.
- Metrics prefer `sessionProjections`' `contextPressure` / `tokenUsage`, falling back to `tokenMeter.measure()` on failure.
- Meter messages carry `source.kind = 'freehand-like-meter'`; when the host writes runtime-context after the step, a microtask appends a late meter for the next request.
- In the same batch, the host's official skill catalog (`skill-catalog`), duplicate skill invocations, and identical `agent-instructions` text are removed; this plugin's own skill catalog (`freehand-like-skill-catalog`) is not cleaned up here and is maintained by the skills plugin by digest.

### Output logs

- `lib/output-log.js` subscribes to the jobs event stream for the current preset scope.
- Associates toolCallId with jobId via `session/event`' `tool/call`, `tool/ptc-dispatch-start`, and `job/registered`.
- Uses `jobs.readAt(jobId, cursor, owner)` to incrementally read output and write logs; on `lossy`, writes a marker and copies spill sidecar files.
- At `tools/post-execute`, inserts the log notice before the first text block of the tool result based on job status, sidecars, and pure `run_code` cases.
- `lib/log-cleanup.js` only recognizes whitelisted file names `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`, only traverses `<root>/<session>/jobs`, skips active files, then deletes and reclaims empty directories.

### Compaction, settings, and internationalization

- `lib/compaction.js` extends the official `BasicCompactionEngine` and only uses `super(ctx, { auto: true })` to register the automatic listeners; the pressure policy, pruning input, pruning instruction, replacement framing, and manual transaction are all taken over by the plugin. The auto-compaction switch is controlled by `freehandLikeSettings.getEngineConfig().auto`; `compactNow` is not restricted by the auto switch.
- The automatic path handles only the `pressure` and `context-overflow` triggers; before triggering, if the host provides `toolResultPruner`, old tool results are pruned and the context is re-measured, and a range is selected only if the trigger point is still reached. Manual `/compact` selects the whole compactable range (retention 0) and runs in a maintenance transaction.
- `lib/compaction-config.js` computes default trigger, safety headroom, summary cap, and retention per target model window/output reserve and merges global/per-model overrides; retention is derived from the trigger point (`floor(trigger × retainRatio)`) and must be less than the trigger point. When a per-model card matches, a blank summary model uses the card's model; only when no card matches does it fall back to the explicit global summary model.
- `lib/compaction.js` builds the selectable-item index inside `summarize()`, validates the plan with up to `planRetries` in-compaction retries, and lets the plugin assemble history from original messages; `lib/compaction-plan.js` builds the item index, parses/validates plans, and assembles history; `lib/compaction-prompt.js` provides the plan pruning prompt and `<session-history>` wrapping; `lib/compaction-messages.js` rebuilds the pruning input and resolves the summarization target; `lib/compaction-transaction.js` handles selection, locks, transaction commit/rollback, and flush; the replacement message is a user message carrying `compactCheckpointSource`, and the pruned result is verified to be strictly smaller. The compaction request inherits the latest request header's `reasoningEffort` when present, keeping the cache prefix aligned with normal requests.
- `lib/settings.js` performs strict field validation, paired summarization model validation, and model override uniqueness validation, returning `overrides` and `engineConfig`; `auto` defaults to `true` when unset. The plugin no longer uses the host `BasicCompactionEngine` `0.8 / 65536 / 0.16` defaults to resolve compaction parameters.
- `lib/settings-service.js` provides the `freehandLikeSettings` service, validation error retention, model catalog/window query caches (5 minutes success, 15 seconds failure), log directory and active log registration, and `loader/volatile-update` hot reload.
- `lib/settings-route.js` mounts routes under `/freehand-like-settings`; POST clear-logs checks `Sec-Fetch-Site` and `Origin`/`Host` same-origin.
- `client.js` loads as a `window.__ModuleLoader__` module and registers `settings.section`; reads/submits config through `ctx.configForms`; uses React or native DOM fallback to render budget bars, model override cards, validation hints, and the cleanup confirmation dialog.
- `locale/*.json`, `locale/preset/*.json`, `locale/settings/*.json`, and built-in `client.js` strings cover 8 languages: `zh`, `en`, `ja`, `de`, `fr`, `es`, `pt`, `ru`.

### File structure

| Path | Purpose |
| --- | --- |
| `cordis.patch.yml` | Plugin rows, preset plugin tables, PTC-only plugins, base config |
| `lib/index.js` | `freehand-like-settings` UI row entry and automatic form disabling |
| `lib/preset.js` | Native/PTC preset registration and settings reading |
| `lib/preset-agents.js` | Preset scope ownership and live agent helper |
| `lib/prompt.js` | Official minimal persona resolution and system prompt filtering |
| `lib/gate.js` | Tool allowlist and `tools.restrict` refresh |
| `lib/shell-registry.js` | Observes actual registered shell/terminals tool names |
| `lib/native-registry.js` | Native compact tool registry |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | PTC compact registry, SDK signatures, and contract rendering |
| `lib/tool-contract.js` | `<tool-contract>` context injection and replacement notices |
| `lib/skills.js` / `lib/skill-tool.js` | Skill catalog, slash invocation, and `skill` tool |
| `lib/meter.js` | Token meter injection and late runtime-context handling |
| `lib/output-log.js` | Full tool output logs and result notices |
| `lib/log-cleanup.js` | Log scanning, active file skipping, and cleanup |
| `lib/compaction.js` | Context-pruning compaction engine, auto switch, and pruning call |
| `lib/compaction-config.js` | Resolves compaction parameters from model window/output reserve |
| `lib/compaction-messages.js` | Pruning input reconstruction and summarization target resolution |
| `lib/compaction-prompt.js` | Plan pruning prompt and `<session-history>` wrapping |
| `lib/compaction-plan.js` | Selectable item index, plan validation, and history assembly |
| `lib/compaction-transaction.js` | Selection, lock, transaction commit/rollback, and flush |
| `lib/settings-schema.js` | Settings form Schemastery schema |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | Settings validation, service, and HTTP routes |
| `client.js` | Web settings page |
| `locale/` | Metadata and settings page strings for 8 languages |

## License

MIT

