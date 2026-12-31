# dsh-preset-freehand-like

[简体中文](../README.md) | **English** | [日本語](README.ja.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

A minimal Agent preset plugin for DeepSeek Harness (DSH). Once enabled, new sessions gain two options in the agent preset picker:

- **Freehand-like mode** (`freehand-like`): directly uses the platform shell, background jobs, and `read_image`.
- **Freehand-like PTC mode** (`freehand-like-ptc`): exposes only `run_code` and calls the same capabilities inside programs.

Both presets include a controlled system prompt, skill catalog, token meter, full tool output logs, context-pruning compaction (CONTEXT PRUNING), a compaction settings page, and log cleanup.

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

> Upstream inspiration: <https://github.com/microsoft/FreeHand>

Requires DSH: `>=0.3.0-rc.2 <1.0.0-0`.

## Installation and enablement

Install this directory/repository from the DSH Plugins page, or add it to a profile via CLI:

```bash
dsh plugin --profile <profile> add <plugin-directory-or-repository>
```

You can also install it directly from npm by package name (without a version, the latest version is installed):

```bash
dsh plugin --profile <profile> add dsh-preset-freehand-like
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
| MCP | Allows by the two switches on the settings page: eager servers and on-demand servers can be toggled separately, both allowed by default; turning off on-demand also takes back already loaded tools | The same loader and loaded tools can be called inside programs |
| File read/write/edit | No `read` / `write` / `edit` / `apply_patch`; text file operations go through the shell | Same |

Notes:

- Both modes enable only `readImage` in `tool-fs`, so images can be read; reading and writing text files must go through the shell.
- Shell tools registered in the top-level profile and the current preset scope are recognized by their actual registered names and merged into the allowlist.
- In PTC mode, the model sees only `run_code`; other capabilities appear only as `tools.*` bindings inside programs.

### System prompt

- By default, reads the persona prefix from the official DSH minimal preset (`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` or `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`).
- Can be overridden with fixed text via the `prompt.basePrompt` config.
- Disables the host's default runtime-context system section injection.
- During system prompt assembly, keeps only: persona prefix (once), `behavior:progress-updates` (when the host provides that plugin), `tools:sdk` (PTC tool signatures), `ui:deliverable-file-references` (PTC only, sentences mentioning present stripped). Other extra system prompt sections go into `<tool-contract>`.

### Tool contract `<tool-contract>`

- Native mode: model-visible tool definitions drop `description`, the rest of the schema is kept; tool/parameter descriptions and behavior guidance are provided by `<tool-contract>`.
- PTC mode: `tools:sdk` keeps only the official preamble and compact `declare const tools` type signatures; `run_code`'s `description` and parameter descriptions are empty; tool descriptions, parameter descriptions, defaults, examples, and behavior guidance go into `<tool-contract>`.
- In the confined PTC runtime (`confine`), inner `tools.*` bindings do not expose per-call sandbox escalation parameters (`sandbox_permissions`, `justification`, etc.); escalation fields and same-named `required` entries are stripped from the binding schema.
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
- When the host forbids switching execution hosts and a current host is known, the skill catalog keeps only skills with no location, a URL, or a location on the current host; skill locations do not include a cross-host `host`. When switching is allowed, a missing `host` is filled with the local alias.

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

- **Range and input**: from the first non-system message to before the retained recent tail; the initial system message is never included, the range never splits a tool call/result pair, and at least the newest message is kept. Input is the system message, the request's tool definitions, and the original messages in the range, followed by the pruning instruction.
- **List format**: `#0` is `Session start [system]` (with `<text>` when it has body text; selectable but not written into the retained history); the remaining items are numbered consecutively from `#1` in content order and labeled `Turn x Step y`, without body text. Roles use `[system]`, `[user]`, `[assistant]`, `[tool]`; other system messages continue numbering and are labeled `[system]`, with `Turn ? Step ?` as their turn/step, and when retained are written as a `<|System|>` segment inside `<session-history>`. Types use `<text>`, `<image>`, `<file>`, `<unknown>`, or another type name; empty text emits no `<text>`; an empty assistant uses `<assistant>`; a User item with a `source.kind` other than `user` appends `<kind:<source.kind>>` (for example `<kind:agent-instructions>`, `<kind:freehand-like-meter>`).
- **Item split**: an assistant with text is a separate `[assistant] <text>` item; a tool call and its result form one separate `[tool]` item; for an assistant with no text, the tool item is `<assistant> [tool]`. Assistant text and tool items are selected and kept or deleted separately.
- **Prompt guidance**: ids are only selectable-item numbers, with Turn/Step mapping to the message step; deletion is limited to obsolete, repeated, or superseded content; still-relevant tool results should be retained, and long ones can be compressed with `summary`.
- **Plan and replacement**: the model returns only a JSON retention plan; `summary` is allowed only for Tool items and User items tagged `<kind:compact-checkpoint>`; plan and retry rules are unchanged. Reassemble the retained history in original order and wrap it in `<session-history>` as one user message replacing the original range. Example:
  ```text
  Session start #0 [system] <text>
  Turn 1 Step 1 #1 [user] <image> <text>
  Turn 1 Step 1 #2 [user] <text> <kind:agent-instructions>
  Turn 1 Step 1 #3 [user] <text> <kind:freehand-like-meter>
  Turn 1 Step 1 #4 [assistant] <text>
  Turn 1 Step 1 #5 [tool]
  Turn 1 Step 2 #6 <assistant> [tool]
  ```

### Compaction and settings page

The settings page is registered in the settings area as **Freehand-like mode**, order 60. Disabling the settings page UI row only hides the page; it does not affect saved settings or the preset itself.

- **Auto compaction**: on by default. When off, no automatic pressure compaction or overflow recovery is performed; manual `/compact` always works; when a request ends with `max-tokens` truncation and compactable history exists, it is resent (bounded by `maxOverflowRetries`) with no compaction performed before the resend. The master switch takes effect as soon as it is toggled; it is not submitted by Save settings and does not affect the other compaction settings.
- **MCP tool access**: two switches, effective immediately when toggled (both on by default, not submitted by Save settings). Allow eager servers controls whether an eager server's tools go directly into the tool list; Allow on-demand servers controls whether on-demand servers' loader can be used, and turning it off also takes back the loader and already loaded tools.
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
| `gate.allowLoadTools` | `true` | Master MCP switch: when off, neither kind of MCP tools is allowed; the settings page switches only take effect while it is on |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | Regex matching MCP loader tool names (fallback for detecting on-demand servers when config is unavailable) |
| `skills.enabled` | `true` | Registers the skill tool, catalog injection, and slash expansion |
| `skills.slashInvocation` | `true` | Whether to expand `/skill-name` |
| `skills.maxDescriptionChars` | `500` | Maximum description characters in the skill catalog (minimum 3) |
| `meter.enabled` | `true` | Whether to inject the token meter |
| `meter.includeContextWindow` | `true` | Whether the meter shows `/ context window` |
| `meter.includeCacheWrite` | `false` | Whether the meter shows `cache write` |
| `output-log.enabled` | `true` | Whether to write full output logs |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | Log root; relative paths resolve against the package root |

`freehand-like-settings` compaction fields (`auto`, `thresholdRatio`, `headroomTokens`, `retainRatio`, `retainTokens`, `maxTokens`, `planRetries`, `summarizationProvider`, `summarizationModel`, `compactionRetries`, `maxOverflowRetries`, `modelPolicies`) are written by the settings page and are not listed in the fixed defaults table above; `auto` defaults to `true`. The row also holds the MCP access fields (`mcpAllowEager`, `mcpAllowOnDemand`), written immediately by the two switches on the settings page and defaulting to `true`.

## Compatibility and limitations

- Requires DSH `>=0.3.0-rc.2 <1.0.0-0`.
- No extra npm `dependencies`; host packages are declared as optional `peerDependencies` supplied by the DSH host.
- Neither mode provides text file read/write/edit tools; file I/O must go through the shell.
- Native mode does not expose `skill`, `load_workspace_dependencies`, or `cordis_inspect`; the latter two are mounted only in PTC mode.
- `load_workspace_dependencies` is mounted only on desktop profile when the DSH primary runtime env var `DSH_PRIMARY_RUNTIME` exists.
- MCP tools follow the two switches on the settings page: eager servers and on-demand servers can be toggled separately and both are allowed by default; turning off on-demand also takes back the loader and already loaded tools; when config is unavailable, the loader tool is used to detect on-demand.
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
- Standalone behavior guidance from host tools goes into `<tool-contract>`.
- The budget preview uses the model's `defaultMaxTokens`; the engine's reserved output prefers the request header's `maxTokens`, so trigger points differ when the two disagree.
- The settings page submits through the Schemastery schema and the plugin runtime revalidates with stricter rules; when a manual patch writes an invalid combination, `/state` does not report the runtime `validationError`, so the page may show saved while the engine keeps the old config.
- On a `tools/change` gate refresh failure, the old restriction is released first and only a warning is logged; if the host or a custom plugin causes the refresh to fail, that agent may temporarily be unconstrained by the allowlist.
- After the `jobs` service reloads, the `disposed` flag in the output-log closure is not reset, so later logging may stop; reload the plugin or restart the host to recover.
- Full output logs record commands and raw output and may contain sensitive information; they are protected only by `0600` file permissions and must be cleaned manually from the settings page.

## Technical implementation

### Plugin rows and preset registration

- `cordis.patch.yml` inserts two rows: `preset-freehand-like` (settings service, HTTP routes, native/PTC preset registration) and `freehand-like-settings` (only carries Web settings page UI row policy).
- `FreehandLikePreset` in `lib/preset.js`, on initialization:
  1. installs the shell registration observer and the system prompt section observer;
  2. mounts the settings service;
  3. registers the native preset;
  4. through `derivePtcPlugins`, replaces the native root registry in the base plugin table with `ptc-registry`, then appends PTC-only plugins (`workspace-dependencies`, `tool-cordis`);
  5. registers the PTC preset;
  6. releases both presets on unload.
- Even when the settings row is disabled, the preset row still reads settings from the Loader entry's config, so settings continue to apply.

### Prompt control

- `lib/prompt.js` locates and parses the official minimal preset YAML via `createRequire` / `import.meta.resolve`, extracting `persona.config.prefix`.
- Calls `systemPrompt.suppressRuntimeContext()` to disable the host runtime-context system section.
- On `system-prompt/assemble` with prepend priority, filters sections to keep only `deployment:persona-prefix`, `behavior:progress-updates`, `tools:sdk`, `ui:deliverable-file-references` (PTC only, sentences mentioning present stripped); keeps a single persona prefix and forces it to the resolved text.

### Tool gate

- `lib/shell-registry.js` wraps `tools.register` and `systemPrompt.section`: records actual shell tool names (grouped by Cordis scope, merging top-level names with the scope chain), and records the ownership and text of `tool:*` / `mcp:<server>:tools` behavior-guidance sections.
- `lib/mcp-modes.js` reads each MCP server's eager/on-demand mode (config row `toolLoading`, then `mcpManager`) and the two settings-page switches; the gate and both the native/PTC root registries share this decision.
- `lib/gate.js` derives base tools from the preset Loader tree: tools from `tool-fs` config, the three jobs tools, skills' `skill`, `workspace-dependencies`' `load_workspace_dependencies`, and `tool-cordis`' `cordis_inspect`.
- On every `agent/created` and `tools/change`, computes the allowlist for agents in the current preset scope and calls `agent.ctx.tools.restrict({ allow })`; strict failure rollback on creation, non-strict retries (3) on tool changes; also subscribes to `freehandLikeSettings` and recomputes restrictions on settings changes.
- Native mode excludes `skill`, `load_workspace_dependencies`, and `cordis_inspect` via `NATIVE_BLOCKED_TOOLS`.

### Compact tool definitions and tool contract

- `lib/ptc-sdk.js`: takes the official `renderToolsSdk` fixed preamble, truncates at the TypeScript declaration fence; renders compact JSON Schema → TypeScript type signatures itself; also generates tool/parameter annotations and behavior guidance (`- guidance:` entries). When the host provides `projectBindingSchema`, that export is used with `confine`; otherwise `projectToolSchema` is used, and under `confine` escalation fields and same-named `required` entries are recursively removed according to the host's `ESCALATION_SCHEMA_FIELDS` (falling back to `sandbox_permissions`, `justification` when it cannot be read).
- `lib/ptc-registry.js`: extends official `PtcToolRegistry`, replaces the model-visible `run_code` entry with an empty description and no parameter descriptions; `renderSdk` returns compact signatures and stores annotations from the same bindings snapshot in a per-agent snapshot; `bindings` / `declaredBindings` filter by the MCP switches, and the contract snapshot is rebuilt after `system-prompt/assemble` with the actual sections.
- `lib/native-registry.js`: extends official `NativeToolRegistry`, sets `description: ''` on model-visible definitions and recursively strips schema `description`, and filters `get` / `getAll` by the MCP switches; execution callbacks remain unchanged from the original definition, and during `system-prompt/assemble` it resolves the original via the `origin` chain or same-name + parameter-structure validation and generates a contract snapshot (including behavior guidance, section name `tools:native`).
- `lib/tool-contract.js`: reads the same-step snapshot at `agent/pre-step`; if the digest differs from the currently visible contract, appends a `<tool-contract>` user message; supports replacement and retirement notices, and republishes after compaction/replacement using `session.surface.replaceGeneration` (PTC section name `tools:sdk`, native `tools:native`).

### Skills

- `lib/skills.js` reuses the host `skills` service and does not load official `dsh-tool-skill`, avoiding duplicate skill catalogs and duplicate `/name` logic.
- `lib/skill-tool.js` registers the `skill` tool: validates skill name, checks model invocability and availability, returns `name`, `provider`, `resourceBase`, and `content`.
- `lib/host-policy.js`: `canSwitchHosts` uses `execHostPolicy.canSwitchHosts(session)` when present; otherwise it reads `toolExecHosts.allowHostSwitch`; if neither exists it returns `true`; on a call exception it logs a warning and returns `false`. `localHostAlias` takes `toolExecHosts.localAlias`, then `execHostPolicy.localAlias`, then `execHosts.localAlias`. `skills.js` / `skill-tool.js` share `usableSkill` and `locatedResourceBase`: when a current host is known and switching is forbidden, queries carry `hostIsOnlyMachine: true`, and only skills with no `resourceBase`, `kind: 'url'`, or a directory host equal to the current host are allowed; directory locations omit `host` when switching is forbidden, and when switching is allowed they keep the original host or fill it from the local alias.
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
- The in-memory association maps `logRecords`, `jobPaths`, and `pendingCallIds` each retain at most the most recent 4096 entries.
- `lib/log-cleanup.js` only recognizes whitelisted file names `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`, only traverses `<root>/<session>/jobs`, skips active files, then deletes and reclaims empty directories. The settings service scans and cleans asynchronously via `scanOwnedLogsAsync` / `clearOwnedLogsAsync`.

### Compaction, settings, and internationalization

- lib/compaction.js defines FreehandLikeCompactionEngine, which extends the official public CompactionEngine service base class; lib/compaction-runtime.js registers the automatic listeners (agent/pre-step, agent/status, session/event, agent/request-error, agent/request-finish) without reading or writing the host's private this.config; the pressure policy, pruning input, pruning instruction, replacement framing, and manual transaction are all taken over by the plugin. The auto-compaction switch is controlled by `freehandLikeSettings.getEngineConfig().auto`; `compactNow` is not restricted by the auto switch.
- The automatic path consists of five listener entry points: `agent/pre-step` handles model switching and regular `pressure` compaction when auto is on — on a switch it performs pressure compaction against the target request header and throws `MODEL_SWITCH_COMPACTION_FAILED` while keeping the original model if it fails, and when there is no switch it triggers compaction on regular pressure; `agent/status` (idle) and `session/event` (`assistant/message`) clear `overflowRetries`; `agent/request-error` handles `CONTEXT_WINDOW_EXCEEDED` recovery when auto is on; `agent/request-finish` handles both `CONTEXT_WINDOW_EXCEEDED` recovery and `max-tokens` truncation resend, and its truncation branch does not check the auto switch and calls `compactIfNeeded` before resending (auto off returns `null` directly). If the host provides `toolResultPruner`, old tool results are pruned and re-measured before triggering: the pressure path selects a range only if the trigger point is still reached, while context-overflow recovery selects a compactable range directly. Manual `/compact` selects the whole compactable range (retention 0) and runs in a maintenance transaction.
- `lib/compaction-config.js` computes default trigger, safety headroom, summary cap, and retention per target model window/output reserve and merges global/per-model overrides; retention is derived from the trigger point (`floor(trigger × retainRatio)`) and must be less than the trigger point. When a per-model card matches, a blank summary model uses the card's model; only when no card matches does it fall back to the explicit global summary model.
- `lib/compaction.js` builds the selectable-item index inside `summarize()`, validates the plan with up to `planRetries` in-compaction retries, and lets the plugin assemble history from original messages; `lib/compaction-plan.js` builds the item index, parses/validates plans, and assembles history; `lib/compaction-prompt.js` provides the plan pruning prompt (covering item ids/Turn-Step, tool-result retention, and `summary` compression guidance) and `<session-history>` wrapping; `lib/compaction-messages.js` rebuilds the pruning input and resolves the summarization target; `lib/compaction-transaction.js` handles selection, locks, transaction commit/rollback, and flush; the replacement message is a user message carrying `compactCheckpointSource`, and the pruned result is verified to be strictly smaller. The compaction request inherits the latest request header's `reasoningEffort` when present, keeping the cache prefix aligned with normal requests.
- `lib/settings.js` performs strict field validation, paired summarization model validation, and model override uniqueness validation, returning `overrides` and `engineConfig`; `auto` defaults to `true` when unset. Compaction parameters are resolved by the plugin from model capacity and explicit settings.
- `lib/settings-service.js` provides the `freehandLikeSettings` service, validation error retention, model catalog/window query caches (5 minutes success, 15 seconds failure), MCP switch query (`getMcpPolicy`), log directory and active log registration, and `loader/volatile-update` hot reload.
- `lib/settings-route.js` mounts routes under `/freehand-like-settings`; POST clear-logs checks `Sec-Fetch-Site` and `Origin`/`Host` same-origin.
- `client.js` loads as a `window.__ModuleLoader__` module and registers `settings.section`; reads/submits config through `ctx.configForms`; renders budget bars, model override cards, validation hints, and the cleanup confirmation dialog with React (the settings page is not registered when React is missing).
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
| `lib/mcp-modes.js` | MCP load modes and allow-switch checks |
| `lib/shell-registry.js` | Observes shell tool names and behavior-guidance section ownership |
| `lib/native-registry.js` | Native compact tool registry and contract snapshots |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | PTC compact registry, SDK signatures, and contract (with behavior guidance) rendering |
| `lib/tool-contract.js` | `<tool-contract>` context injection and replacement notices (PTC `tools:sdk` / native `tools:native`) |
| `lib/skills.js` / `lib/skill-tool.js` | Skill catalog, slash invocation, and `skill` tool |
| `lib/host-policy.js` | Execution host policy and skill location adaptation |
| `lib/meter.js` | Token meter injection and late runtime-context handling |
| `lib/output-log.js` | Full tool output logs and result notices |
| `lib/log-cleanup.js` | Log scanning, active file skipping, and cleanup |
| `lib/compaction.js` | Context-pruning compaction engine, auto switch, and pruning call |
| `lib/compaction-runtime.js` | Automatic compaction listeners and retry budget |
| `lib/compaction-config.js` | Resolves compaction parameters from model window/output reserve |
| `lib/compaction-messages.js` | Pruning input reconstruction and summarization target resolution |
| `lib/compaction-prompt.js` | Plan pruning prompt and `<session-history>` wrapping |
| `lib/compaction-plan.js` | Selectable item index, plan validation, and history assembly |
| `lib/compaction-transaction.js` | Selection, lock, transaction commit/rollback, and flush |
| `lib/settings-schema.js` | Settings form Schemastery schema |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | Settings validation, service, and HTTP routes |
| `client.js` | Web settings page |
| `locale/` | Metadata and settings page strings for 8 languages |

The source tree contains `client-src/01-runtime.js` through `07-app.js` and `scripts/build-client.mjs`, which builds `client.js`; the published package contains only `client.js`.

## License

MIT
