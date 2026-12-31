# dsh-preset-freehand-like

[简体中文](README.md) | [English](docs/README.en.md) | [日本語](docs/README.ja.md) | [Deutsch](docs/README.de.md) | [Español](docs/README.es.md) | [Français](docs/README.fr.md) | [Português](docs/README.pt.md) | [Русский](docs/README.ru.md)

DeepSeek Harness（DSH）的极简 Agent 预设插件。启用后，新建会话的预设列表会多出两个选项：

- **仿 Freehand 模式**（`freehand-like`）：直接使用平台 shell、后台作业和 `read_image`。
- **仿 Freehand PTC 模式**（`freehand-like-ptc`）：只暴露 `run_code`，在程序里调用同一组能力。

两个预设都附带受控系统提示词、技能目录、token 水位、完整工具输出日志、上下文裁剪式压缩（CONTEXT PRUNING）、压缩设置页和日志清理。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

> 灵感上游：<https://github.com/microsoft/FreeHand>

适用 DSH：`>=0.3.0-rc.2 <1.0.0-0`。

## 安装与启用

在 DSH 插件页安装本目录/仓库，或通过 CLI 加入 profile：

```bash
dsh plugin --profile <profile> add <本插件目录或仓库地址>
```

也可以直接从 npm 按包名安装（不写版本号时安装最新版）：

```bash
dsh plugin --profile <profile> add dsh-preset-freehand-like
```

`<profile>` 例如 `desktop` 或 `web`。安装并启用后重启或刷新 DSH，新建会话时在 Agent 预设中选择 **仿 Freehand 模式** 或 **仿 Freehand PTC 模式**。插件不修改其他预设。

## 实际效果

### 预设与可用工具

| 能力 | 仿 Freehand 模式 | 仿 Freehand PTC 模式 |
| --- | --- | --- |
| 直接工具 | 平台 shell（Windows 用 `pwsh`，其他平台用 `bash`）、`read_image`、`job_output`、`job_list`、`job_kill`、匹配规则的 MCP 加载器 | 仅 `run_code` |
| Shell | 直接调用 | 在程序内调用 `tools.pwsh` 或 `tools.bash` |
| 图片读取 | `read_image` | `tools.read_image` |
| 后台作业 | `job_output` / `job_list` / `job_kill` | `tools.job_output` / `tools.job_list` / `tools.job_kill` |
| 技能加载 | 无 `skill` 工具；目录给出技能位置，文本文件由 shell 读取 | `tools.skill({ name })` |
| 运行时依赖 | 不提供 | `tools.load_workspace_dependencies`（仅桌面 profile 且存在 `DSH_PRIMARY_RUNTIME` 时挂载） |
| 运行时 API 检视 | 不提供 | `tools.cordis_inspect`（只读） |
| MCP | 按设置页两个开关放行：eager 服务器（全量类）与 on-demand 服务器（加载类）可分别开关，默认都放行；关掉加载类时已加载工具一并收回 | 同一加载器与已加载工具可在程序内调用 |
| 文件读写/编辑 | 不提供 `read` / `write` / `edit` / `apply_patch`；文本文件操作走 shell | 同左 |

说明：

- 两条模式只启用 `tool-fs` 的 `readImage`，所以图片可以读，文本文件读写必须走 shell。
- 顶层 profile 与当前 preset 作用域内已注册的 shell 工具会按实际注册名识别并合并进白名单。
- PTC 模式下，模型只看到 `run_code`；其他能力只在程序内作为 `tools.*` 绑定出现。

### 系统提示词

- 默认读取 DSH 官方 minimal 预设中的人设前缀（`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` 或 `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`）。
- 可用插件配置 `prompt.basePrompt` 覆盖为固定文本。
- 关闭宿主默认的 runtime-context 系统段注入。
- 系统提示词组装时只保留：人设前缀（只出现一次）、`behavior:progress-updates`（宿主提供该插件时）、`tools:sdk`（PTC 工具签名）、`ui:deliverable-file-references`（仅 PTC，去掉含 present 的句子）。其他额外系统提示段收进 `<tool-contract>`。

### 工具契约 `<tool-contract>`

- 原生模式：模型看到的工具定义去掉 `description`，其余 schema 保留；工具与参数说明、行为提示由 `<tool-contract>` 提供。
- PTC 模式：`tools:sdk` 只保留官方固定说明和紧凑的 `declare const tools` 类型签名；`run_code` 的 `description` 与参数描述为空；工具说明、参数说明、默认值与示例、行为提示放 `<tool-contract>`。
- PTC 受限运行时（`confine`）下，内层 `tools.*` 绑定不暴露逐调用沙箱升级参数（`sandbox_permissions`、`justification` 等）；升级字段及 `required` 同名项从绑定 schema 中剔除。
- 工具集合变化时，契约消息会带替换说明重新发布；工具被移除时发布失效说明；压缩把旧契约消息遮蔽后，下一步按当前工具快照重新建立。
- 契约内容用 SHA-256 摘要去重，内容未变时不重复注入。

### Token 水位

每轮在用户消息、时间上下文或运行上下文触发时注入一条 `<system-reminder>`，例如：

```text
<system-reminder>
[dsh-meter] turn 1 step 1 | context ~12,345 / 128,000 tokens | in 900 (cached 500) out 120
</system-reminder>
```

- 显示 turn/step、估算上下文 token、上下文窗口（可关）、输入 token（含缓存读取，缓存写入可开）、输出 token。
- 同一批消息只注入一条水位；重复的技能调用和相同的 `AGENTS.md` 指令会被去掉。
- 技能调用展开消息会被移到水位之后。
- 不包含费用和耗时字段。
- 上下文压力数据取自 `sessionProjections`；取不到时回退到 `tokenMeter.measure()`。

### 技能目录与 `/skill-name`

- 每个受管 agent 在 pre-step 阶段获取可用技能；技能列表变化时才注入或更新一条 `<system-reminder>` 目录，条目格式为 `- 名称: 描述 (位置)`，描述默认截断到 500 字符。
- 原生模式只保留文件系统目录中的技能（排除 `.asar` 归档内的技能）；PTC 模式保留所有模型可调用的技能。
- 用户消息中的 `/skill-name`（小写字母、数字、连字符）会展开为对应技能的完整说明；要求技能可被用户调用，同名同形式只展开一次。
- PTC 模式可通过 `tools.skill({ name })` 按需加载技能全文；原生模式不暴露 `skill` 工具，目录会给出 `SKILL.md` 路径，通过 shell 读取。
- 宿主禁止切换执行主机且当前有主机信息时，技能目录只保留无位置、URL 或位于当前主机的技能，技能位置不带跨机 host；允许切换时，缺失的 host 用本机别名补齐。

### 完整输出日志

默认目录：`$DSH_HOME/freehand-like/logs`（未设置 `DSH_HOME` 时为 `~/.dsh/freehand-like/logs`）。

- 后台作业日志：`<输出目录>/<sessionId>/jobs/<jobId>.log`
  - 头部记录 `job_id`、`session_id`、`kind`、`started_at`、`tool_call_id`、命令。
  - 正文按游标持续写入完整输出。
  - 尾部记录 `status`、`finished_at`、`exit_code`、`detail`、`cause` 和 spill 旁路文件路径。
- 内存环形缓冲丢失时，自动复制宿主的 spill 文件到同目录旁路文件：
  - `<jobId>.stdout.log`
  - `<jobId>.stderr.log`
  - 多个流时为 `<jobId>.stream-N.log`
- 没有子工具调用且有实际输出的纯 `run_code` 输出，会写到 `<输出目录>/<sessionId>/jobs/run_code-<callId>.log`，包含 description、代码和输出。
- 工具结果第一个文本块前会插入日志提示：
  - 运行中：`[freehand-like live output: <path>]`
  - 完整：`[freehand-like full output: <path>]`
  - 主日志残缺但有旁路文件：`[freehand-like full output: <sidecar>]` 加 `[freehand-like main log (partial): <main>]`
  - 残缺且无旁路文件：`[freehand-like output log (incomplete; no spill file): <path>]`
- 日志文件以 `0600` 权限创建；正在写入的活动文件在清理时跳过。

### 上下文裁剪式压缩（CONTEXT PRUNING）

- **裁剪范围与输入**：从第一条非系统消息到近期保留尾部前；初始 system 不进范围，不拆工具调用/结果，至少保留最新一条。输入为系统消息、请求工具定义和被裁区间的原始消息，末尾追加裁剪指令。
- **清单格式**：`#0` 是 `Session start [system]`（有正文时带 `<text>`，可选择但不会写入保留历史）；之后按内容顺序连续编号 `#1`、`#2`…，每项标 `Turn x Step y`，不显示正文。角色用 `[system]`、`[user]`、`[assistant]`、`[tool]`；其余 system 消息继续编号并标 `[system]`，轮步为 `Turn ? Step ?`，被保留时在 `<session-history>` 内写成 `<|System|>` 段。类型用 `<text>`、`<image>`、`<file>`、`<unknown>`、其他类型名；空文本不输出 `<text>`；助手无内容用 `<assistant>`；User 项若带有 `source.kind` 且不是 `user`，末尾追加 `<kind:<source.kind>>`（如 `<kind:agent-instructions>`、`<kind:freehand-like-meter>`）。
- **条目拆分**：有文字的助手是单独的 `[assistant] <text>` 项，工具调用和结果合成单独的 `[tool]` 项；助手无文字时工具项为 `<assistant> [tool]`。助手文字项和工具项分开选择、分开删留。
- **提示词导引**：编号只是可选项序号，用 Turn/Step 对应消息轮步；删除只限过期、重复或被取代的内容；仍相关的工具结果要保留，长的可用 `summary` 压缩。
- **计划与替换**：模型只输出 JSON 保留计划，`summary` 仅允许用于 Tool 项和带 `<kind:compact-checkpoint>` 的 User 项；计划与重试规则不变。按原顺序拼回保留历史，用 `<session-history>` 包成一条用户消息替换原区间。示例：
  ```text
  Session start #0 [system] <text>
  Turn 1 Step 1 #1 [user] <image> <text>
  Turn 1 Step 1 #2 [user] <text> <kind:agent-instructions>
  Turn 1 Step 1 #3 [user] <text> <kind:freehand-like-meter>
  Turn 1 Step 1 #4 [assistant] <text>
  Turn 1 Step 1 #5 [tool]
  Turn 1 Step 2 #6 <assistant> [tool]
  ```

### 压缩与设置页

设置页注册在设置区，名称 **仿 Freehand 模式**，顺序 60。关闭设置页 UI 行只会隐藏页面，不影响已保存的设置和预设本身。

- **自动压缩**：默认开启。关闭后不做自动压力压缩与超限补救；手动 `/compact` 始终可用；请求因 `max-tokens` 截断结束且有可裁剪历史时，会重发（次数受 `maxOverflowRetries` 限制），重发前不执行压缩。总开关切换立即生效，不随「保存设置」提交，也不影响其他压缩设置。
- **MCP 工具放行**：两个开关，切换后立即生效（默认都开，不随「保存设置」提交）。放行全量类（eager）控制 eager 服务器的全部工具能否直接进工具表；放行加载类（on-demand）控制 on-demand 服务器的加载器能否使用，关掉时加载器与已经加载出来的工具一并收回。
- **默认参数**：触发比例 100%，安全余量 `max(0, 窗口 − 2×输出预留)`，保留 0，压缩结果过大重试、压缩请求超限重试、压缩计划重试各 1 次；摘要输出上限未显式设置时，先采用同层或全局显式填写的安全余量，都没有才用当前会话模型的输出预留（另设摘要模型时取该模型的默认最大输出）。
- **输出预留 O**：优先取请求头的 `maxTokens`，否则取模型 `defaultMaxTokens`；引擎在 O 缺失或为 0 时回退 `floor(窗口 / 3)`，并要求 `0 < O < 窗口`。
- **触发与保留**：触发比例（%）、安全余量（tokens）、原文保留比例（%）或固定保留（tokens）、摘要输出上限（tokens）。
- **摘要与重试**：摘要模型（provider/model 成对选择；单模型方案卡留空时使用该卡片选择的模型；没有对应方案卡时使用全局显式设置，全局也留空则使用当前会话模型）、压缩结果过大重试次数、压缩请求超限重试次数、压缩计划重试次数。
- **按模型自定义**：每个模型一张压缩方案卡，可添加、编辑、移除；摘要模型留空时直接使用该卡片选择的模型，其余未填写字段先继承全局显式值，否则用该模型自己的默认值；摘要输出上限留空时，先采用同一模型卡或全局显式填写的安全余量，再回退模型输出预留。
- **上下文预算预览**：按当前会话模型（取不到时用目录默认模型）绘制窗口上限、模型最大输出、安全余量、触发比例线、实际触发点、原文保留、摘要上限。
  - 消息预算 = 上下文窗口 − 模型最大输出
  - 压力预算 = 消息预算 − 安全余量
  - 实际触发点 = `min(floor(窗口 × 触发比例), 压力预算)`
  - 原文保留为固定 token 或 `floor(实际触发点 × 保留比例)`
  - 原文保留不小于实际触发点时显示警告。
- **保存行为**：只把显式填写的字段写入配置，空字段以 `unset` 清除覆盖并继承默认值；保存前校验输入和模型覆盖唯一性；配置版本冲突时拒绝保存并提示重试。
- **恢复默认 / 放弃修改 / 保存设置**：分别清空全部覆盖、回到最近一次已保存快照、提交表单修改。
- **清理缓存**：显示本插件日志的文件数、总大小、活动文件数和日志目录；刷新统计；确认后只删除本插件生成的日志文件，跳过活动日志，并尝试移除空的 `jobs/` 与 session 目录；不触碰会话、设置、skills 或其他插件缓存。

设置页后端接口：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | 返回模型目录、默认模型、日志统计、按默认模型计算的压缩默认值和错误信息 |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | 查询模型上下文窗口与默认最大输出 |
| `POST` | `/freehand-like-settings/clear-logs` | 同源清理日志并返回最新统计 |

## 配置项

以下配置位于 `cordis.patch.yml` 的对应插件行；压缩参数由设置页管理。

| 配置路径 | 默认值 | 效果 |
| --- | --- | --- |
| `prompt.basePrompt` | `null` | `null` 时读取官方 minimal 人设前缀；非空字符串时使用该文本 |
| `gate.allowLoadTools` | `true` | MCP 放行总开关：关闭时两类 MCP 工具都不放行；设置页两个开关只在它开启时起作用 |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | MCP 加载器工具名匹配正则（配置读不到时用于兜底识别 on-demand 服务器） |
| `skills.enabled` | `true` | 注册技能工具、目录注入与斜杠展开 |
| `skills.slashInvocation` | `true` | 是否展开 `/skill-name` |
| `skills.maxDescriptionChars` | `500` | 技能目录中描述的最大字符数（最小 3） |
| `meter.enabled` | `true` | 是否注入 token 水位 |
| `meter.includeContextWindow` | `true` | 水位中是否显示 `/ 上下文窗口` |
| `meter.includeCacheWrite` | `false` | 水位中是否显示 `cache write` |
| `output-log.enabled` | `true` | 是否写完整输出日志 |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | 日志根目录；相对路径按包根目录解析 |

`freehand-like-settings` 行的压缩字段（`auto`、`thresholdRatio`、`headroomTokens`、`retainRatio`、`retainTokens`、`maxTokens`、`planRetries`、`summarizationProvider`、`summarizationModel`、`compactionRetries`、`maxOverflowRetries`、`modelPolicies`）由设置页写入，不列在上表固定默认值中；`auto` 默认 `true`。行里的 MCP 放行字段（`mcpAllowEager`、`mcpAllowOnDemand`）由设置页的两个开关即时写入，默认都 `true`。

## 兼容与限制

- 适用 DSH `>=0.3.0-rc.2 <1.0.0-0`。
- 无额外 npm `dependencies`；宿主包声明为 optional `peerDependencies`，由 DSH 宿主提供。
- 两种模式都不提供文本文件读写/编辑工具；读写文件必须通过 shell。
- 原生模式不暴露 `skill`、`load_workspace_dependencies`、`cordis_inspect`；后两者只在 PTC 模式挂载。
- `load_workspace_dependencies` 仅在桌面 profile 且 DSH 主运行时环境变量 `DSH_PRIMARY_RUNTIME` 存在时挂载。
- MCP 工具按设置页两个开关放行：eager 服务器（全量类）与 on-demand 服务器（加载类）可分别开关，默认都放行；关掉加载类时加载器与已经加载出来的工具一并收回；配置读不到时用加载器工具判断 on-demand。
- 自动压缩默认开启；不需要时可在设置页关闭。
- 上下文裁剪压缩会重写历史：被模型删掉的事实、约束、工具结果和思考过程不再可见，工具结果还可能被缩短、总结或改写，也可能漏掉重要细节；需要长期保留的约束请写进 `AGENTS.md` 等工作区文件。
- 裁剪后的消息必须严格小于被替换内容，否则本次压缩失败、不写入替换；自动重试次数用完仍高于触发点时也会报错。
- 裁剪输出因 `maxTokens` 被截断（`MAX_TOKENS`）或输出图片内容时，本次压缩失败，不会写入半截历史。
- 裁剪计划在 `planRetries` 次重试后仍不合法时，本次压缩失败、不写入替换，原历史保留。 每次失败尝试的用量（输入/输出/缓存读/缓存写 tokens）会记入日志，并在最终错误信息中给出汇总。
- 原文保留比例 `retainRatio` 必须小于 1，固定保留量不得达到触发点；安全余量与输出预留吃满窗口（没有可用压力预算）时，该模型的压缩配置会被拒绝。
- 手动 `/compact` 需要空闲的 agent；存在打开中的轮次或排队工作时会被拒绝。
- 输出日志会持续占用磁盘，需在设置页手动清理；活动日志无法删除。
- `prompt.basePrompt` 为 `null` 时依赖官方 minimal 预设；如果宿主没有 `@deepseek-ai/dsh-web-app` 或 `@deepseek-ai/dsh-sdk-preset`，且未显式配置 `basePrompt`，插件会加载失败。
- PTC 模式依赖官方 `PtcToolRegistry` 的入口结构；上游结构变化时，插件会在激活阶段直接报错，而不是静默降级。
- 宿主工具独立的行为提示收进 `<tool-contract>`。
- 预算预览用模型 `defaultMaxTokens`；引擎的输出预留优先取请求头 `maxTokens`，两者不一致时触发点会不同。
- 设置页按 Schemastery schema 提交，插件运行时会再按更严格规则校验；手工 patch 写出不合法组合时，`/state` 不回报运行时的 `validationError`，页面可能显示已保存而引擎沿用旧配置。
- 门禁在 `tools/change` 刷新失败时会先释放旧限制并只记录警告；若宿主或自定义插件导致刷新失败，该 agent 可能暂时不受白名单约束。
- `jobs` 服务重载后，输出日志闭包中的 `disposed` 不会复位，后续日志可能停止记录；重载插件或重启宿主可恢复。
- 完整输出日志会记录命令和原始输出，可能包含敏感信息；仅按文件权限 `0600` 保护，需在设置页手动清理。

## 技术实现

### 插件行与预设注册

- `cordis.patch.yml` 插入两行：`preset-freehand-like`（设置服务、HTTP 路由、原生/PTC 预设注册）与 `freehand-like-settings`（只承载 Web 设置页 UI 行策略）。
- `lib/preset.js` 的 `FreehandLikePreset` 在初始化时：
  1. 安装 shell 注册观察器与系统提示段观察器；
  2. 挂载设置服务；
  3. 注册原生预设；
  4. 通过 `derivePtcPlugins` 把基础插件表中的原生根注册表替换为 `ptc-registry`，再追加 PTC 专属插件（`workspace-dependencies`、`tool-cordis`）；
  5. 注册 PTC 预设；
  6. 卸载时同时释放两个预设。
- 设置行即使被禁用，预设行仍会从 Loader entry 的配置读取设置，因此设置继续生效。

### 提示词控制

- `lib/prompt.js` 通过 `createRequire` / `import.meta.resolve` 定位并解析官方 minimal 预设 YAML，提取 `persona.config.prefix`。
- 调用 `systemPrompt.suppressRuntimeContext()` 关闭宿主 runtime-context 系统段。
- 在 `system-prompt/assemble` 上以 prepend 优先级过滤 section：只保留 `deployment:persona-prefix`、`behavior:progress-updates`、`tools:sdk`、`ui:deliverable-file-references`（仅 PTC，去掉含 present 的句子）；人设前缀只保留一份并强制替换为解析出的文本。

### 工具门禁

- `lib/shell-registry.js` 包装 `tools.register` 与 `systemPrompt.section`：记录 shell 工具实际注册名（按 Cordis scope 分组，顶层名与 scope 链取并集），并记录 `tool:*` / `mcp:<server>:tools` 行为提示段的归属与文本。
- `lib/mcp-modes.js` 读取 MCP 服务器的 eager/on-demand 模式（配置行 `toolLoading`，其次 `mcpManager`）与设置页两个放行开关；门禁和原生/PTC 根注册表共用这套判定。
- `lib/gate.js` 从预设 Loader 树推导基础工具：`tool-fs` 配置对应的工具、jobs 三个工具、skills 的 `skill`、`workspace-dependencies` 的 `load_workspace_dependencies`、`tool-cordis` 的 `cordis_inspect`。
- 每次 `agent/created` 和 `tools/change` 时，对当前预设作用域的 agent 计算白名单并调用 `agent.ctx.tools.restrict({ allow })`；创建时严格失败回滚，工具变化时非严格重试 3 次；并订阅 `freehandLikeSettings`，设置变更时重算限制。
- 原生模式通过 `NATIVE_BLOCKED_TOOLS` 排除 `skill`、`load_workspace_dependencies`、`cordis_inspect`。

### 紧凑工具定义与工具契约

- `lib/ptc-sdk.js`：用官方 `renderToolsSdk` 取固定开头，在官方输出的 TypeScript 声明围栏处截断；自行渲染紧凑的 JSON Schema → TypeScript 类型签名；同时生成工具/参数注释与行为提示（`- guidance:` 条目）文本。宿主提供 `projectBindingSchema` 时使用该导出并传入 `confine`；否则使用 `projectToolSchema`，并在 `confine` 下按宿主 `ESCALATION_SCHEMA_FIELDS`（读取失败时用 `sandbox_permissions`、`justification`）递归剔除升级字段及 `required` 同名项。
- `lib/ptc-registry.js`：继承官方 `PtcToolRegistry`，替换模型可见的 `run_code` 入口为空描述、无参数描述；`renderSdk` 返回紧凑签名，并把同一次 bindings 快照的注释存入 per-agent snapshot；`bindings` / `declaredBindings` 按 MCP 开关过滤，`system-prompt/assemble` 后用本次实际 sections 重建契约快照。
- `lib/native-registry.js`：继承官方 `NativeToolRegistry`，对模型可见定义做 `description: ''` 与递归剥离 schema `description`，并按 MCP 开关过滤 `get` / `getAll`；执行回调保持原定义不变，在 `system-prompt/assemble` 阶段通过 `origin` 链或同名加参数结构校验找回原始定义并生成契约快照（含行为提示，section 名 `tools:native`）。
- `lib/tool-contract.js`：在 `agent/pre-step` 读取同一步的快照，若摘要与当前可见契约不同，追加 `<tool-contract>` 用户消息；支持替换通知、失效通知，并结合 `session.surface.replaceGeneration` 在压缩/替换后重新发布（PTC section 名 `tools:sdk`，原生 `tools:native`）。

### 技能

- `lib/skills.js` 复用宿主 `skills` 服务，不加载官方 `dsh-tool-skill`，避免重复技能目录和重复 `/name` 逻辑。
- `lib/skill-tool.js` 注册 `skill` 工具：校验技能名、检查模型可调用与可用性、返回 `name`、`provider`、`resourceBase`、`content`。
- `lib/host-policy.js`：`canSwitchHosts` 在存在 `execHostPolicy.canSwitchHosts` 时以它为准；否则读取 `toolExecHosts.allowHostSwitch`；都没有时返回 `true`；调用异常时记录警告并返回 `false`。`localHostAlias` 依次取 `toolExecHosts.localAlias`、`execHostPolicy.localAlias`、`execHosts.localAlias`。`skills.js` / `skill-tool.js` 共用 `usableSkill` 与 `locatedResourceBase`：当前有主机且禁止切换时，查询带 `hostIsOnlyMachine: true`，只放行无 `resourceBase`、`kind: 'url'` 或目录 host 等于当前主机的技能；目录位置在禁止切换时不写 host，允许切换时保留原 host，缺失时用本机别名回填。
- 目录注入与斜杠展开都在 `agent/pre-step` 完成；目录摘要基于 SHA-256，未变化不重复注入；技能调用消息由水位插件去重并移到末尾。

### Token 水位

- `lib/meter.js` 通过 preset scope 只给本预设 agent 挂监听。
- 指标优先读取 `sessionProjections` 的 `contextPressure` / `tokenUsage`，失败时回退 `tokenMeter.measure()`。
- 水位消息带 `source.kind = 'freehand-like-meter'`；宿主在 step 之后补写 runtime-context 时，用 microtask 追加一条晚到水位，进入下一步请求。
- 同一批消息中移除宿主官方技能目录（`skill-catalog`）、重复的技能调用和相同文本的 `agent-instructions`；本插件自己的技能目录（`freehand-like-skill-catalog`）不在此清理，由 skills 插件按摘要维护。

### 输出日志

- `lib/output-log.js` 订阅当前 preset scope 的 jobs 事件流。
- 通过 `session/event` 的 `tool/call`、`tool/ptc-dispatch-start`、`job/registered` 把 toolCallId 与 jobId 关联起来。
- 用 `jobs.readAt(jobId, cursor, owner)` 增量读取输出，写入日志；`lossy` 时写标记并复制 spill 旁路文件。
- 在 `tools/post-execute` 阶段根据 job 状态、旁路文件和纯 `run_code` 情况，把日志提示插到工具结果第一个文本块前。
- 内存中的 `logRecords`、`jobPaths`、`pendingCallIds` 各最多保留 4096 条。
- `lib/log-cleanup.js` 只识别白名单文件名 `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`，只遍历 `<root>/<session>/jobs`，跳过活动文件后删除并回收空目录。设置服务通过 `scanOwnedLogsAsync` / `clearOwnedLogsAsync` 异步扫描与清理。

### 压缩、设置与国际化

- lib/compaction.js 定义 FreehandLikeCompactionEngine，继承官方公开的 CompactionEngine 服务基类；自动监听（agent/pre-step、agent/status、session/event、agent/request-error、agent/request-finish）由 lib/compaction-runtime.js 注册，不读写宿主私有 this.config；压力策略、裁剪输入、裁剪指令、替换框架与手动事务均由插件接管。自动压缩开关由 `freehandLikeSettings.getEngineConfig().auto` 控制，`compactNow` 不受自动开关限制。
- 自动路径由五个监听入口组成：`agent/pre-step` 在 auto 开启时处理模型切换与常规 `pressure` 压缩——切换时按目标请求头做压力压缩，失败时抛 `MODEL_SWITCH_COMPACTION_FAILED` 并保留原模型，未切换时按常规压力触发压缩；`agent/status`（idle）与 `session/event`（`assistant/message`）清理 `overflowRetries`；`agent/request-error` 在 auto 开启时处理 `CONTEXT_WINDOW_EXCEEDED` 恢复；`agent/request-finish` 同时处理 `CONTEXT_WINDOW_EXCEEDED` 恢复与 `max-tokens` 截断重发，截断分支不检查 auto 开关，重发前调用 `compactIfNeeded`（auto 关闭时直接返回 `null`）。触发前若宿主提供 `toolResultPruner`，先裁剪旧工具结果并重新测量：压力路径仍达触发点才选区间裁剪，上下文溢出恢复直接选可裁剪区间。手动 `/compact` 选择整段可压缩区间（保留 0），在维护事务中执行。
- `lib/compaction-config.js` 按目标模型窗口与输出预留计算默认触发点、安全余量、摘要上限与保留量，并合并全局/按模型覆盖；保留量按触发点换算（`floor(触发点 × retainRatio)`）且必须小于触发点。命中模型方案卡时，摘要模型留空使用卡片模型；未命中方案卡时才回退到全局显式摘要模型。
- `lib/compaction.js` 在 `summarize()` 内构建可选项索引、校验计划并在本次压缩内按 `planRetries` 重试，再由插件按原消息拼装历史；`lib/compaction-plan.js` 负责索引、计划解析/校验与历史拼装；`lib/compaction-prompt.js` 提供计划裁剪提示词（含编号/轮步说明、工具结果保留与 `summary` 压缩导引）与 `<session-history>` 包裹；`lib/compaction-messages.js` 重建裁剪输入并解析摘要目标；`lib/compaction-transaction.js` 负责选区、锁、事务提交/回滚与 flush，替换消息是带 `compactCheckpointSource` 的用户消息，并校验裁剪后严格变小。压缩请求沿用最近请求头的 `reasoningEffort`（有则带），保持与正常请求的缓存前缀一致。
- `lib/settings.js` 做严格字段校验、成对摘要模型校验、模型覆盖唯一性校验，返回 `overrides` 与 `engineConfig`；`auto` 未填写时默认为 `true`。压缩参数由插件按模型容量与显式设置解析。
- `lib/settings-service.js` 提供 `freehandLikeSettings` 服务、校验错误保留、模型目录/窗口查询缓存（成功 5 分钟、失败 15 秒）、MCP 开关查询（`getMcpPolicy`）、日志目录与活动日志登记、`loader/volatile-update` 热更新。
- `lib/settings-route.js` 挂载 `/freehand-like-settings` 前缀路由；POST 清理日志检查 `Sec-Fetch-Site` 与 `Origin`/`Host` 同源。
- `client.js` 以 `window.__ModuleLoader__` 模块加载，注册 `settings.section`；通过 `ctx.configForms` 读取/提交配置，用 React 渲染预算条、模型覆盖卡、校验提示和清理确认框（缺少 React 时设置页不注册）。
- `locale/*.json`、`locale/preset/*.json`、`locale/settings/*.json` 与 `client.js` 内置文案覆盖 8 种语言：`zh`、`en`、`ja`、`de`、`fr`、`es`、`pt`、`ru`。

### 文件结构

| 路径 | 作用 |
| --- | --- |
| `cordis.patch.yml` | 插件行、预设插件表、PTC 专属插件、基础配置 |
| `lib/index.js` | `freehand-like-settings` UI 行入口与自动表单禁用 |
| `lib/preset.js` | 原生/PTC 预设注册与设置读取 |
| `lib/preset-agents.js` | preset scope 归属与存活 agent 辅助 |
| `lib/prompt.js` | 官方 minimal 人设解析与系统提示词过滤 |
| `lib/gate.js` | 工具白名单与 `tools.restrict` 刷新 |
| `lib/mcp-modes.js` | MCP 加载模式与放行开关判定 |
| `lib/shell-registry.js` | 观察 shell 工具注册名与行为提示段归属 |
| `lib/native-registry.js` | 原生紧凑工具注册表与契约快照 |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | PTC 紧凑注册表、SDK 签名与契约（含行为提示）渲染 |
| `lib/tool-contract.js` | `<tool-contract>` 上下文注入与报旧（PTC `tools:sdk` / 原生 `tools:native`） |
| `lib/skills.js` / `lib/skill-tool.js` | 技能目录、斜杠调用、`skill` 工具 |
| `lib/host-policy.js` | 执行主机策略与技能位置适配 |
| `lib/meter.js` | token 水位注入与晚到 runtime-context 处理 |
| `lib/output-log.js` | 完整工具输出日志与结果提示 |
| `lib/log-cleanup.js` | 日志扫描、活动文件跳过与清理 |
| `lib/compaction.js` | 上下文裁剪压缩引擎、自动开关与裁剪调用 |
| `lib/compaction-runtime.js` | 自动压缩监听与重试预算 |
| `lib/compaction-config.js` | 按模型窗口/输出预留解析压缩参数 |
| `lib/compaction-messages.js` | 裁剪输入重建与摘要目标解析 |
| `lib/compaction-prompt.js` | 计划裁剪提示词与 `<session-history>` 包裹 |
| `lib/compaction-plan.js` | 可选项索引、计划校验与历史拼装 |
| `lib/compaction-transaction.js` | 选区、锁、事务提交/回滚与 flush |
| `lib/settings-schema.js` | 设置表单 Schemastery schema |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | 设置校验、服务与 HTTP 路由 |
| `client.js` | Web 设置页 |
| `locale/` | 8 种语言元数据与设置页文案 |

源码树包含 `client-src/01-runtime.js` 至 `07-app.js` 与 `scripts/build-client.mjs`，由构建脚本生成 `client.js`；发布包只包含 `client.js`。

## License

MIT
