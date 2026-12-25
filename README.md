# dsh-preset-freehand-like

**简体中文** | [English](docs/README.en.md) | [日本語](docs/README.ja.md) | [Deutsch](docs/README.de.md) | [Español](docs/README.es.md) | [Français](docs/README.fr.md) | [Português](docs/README.pt.md) | [Русский](docs/README.ru.md)

DSH 的“仿 Freehand”Agent preset 套件，提供两种模式：

| 模式 | id | 调用方式 |
| --- | --- | --- |
| 仿 Freehand 模式 | `freehand-like` | 原生直接工具调用 |
| 仿 Freehand PTC 模式 | `freehand-like-ptc` | 模型只直接调用 `run_code`，程序内通过 `tools.*` 调用工具 |

两个模式共用同一套 Shell、后台 jobs、`read_image`、按需 MCP 加载器、skills、提示词、token 水位、完整输出日志与压缩设置。PTC 模式额外挂载 `workspace-dependencies`（`load_workspace_dependencies`）与 `@deepseek-ai/dsh-tool-cordis`（`cordis_inspect`）；原生模式不挂载它们，也不放行 `skill` 工具。

## 功能

- **原生模式 `freehand-like`**：原生 shell 工具（如 `bash` / `pwsh`，按实际注册名识别）、后台作业、`job_output` / `job_list` / `job_kill`、`read_image`、文件系统 skills、agent instructions、时间上下文；工具定义里的 description 会剥离到 `<tool-contract>`（被 host 包装过的声明沿 `origin` 链或同名+结构校验找回原定义并回填描述，未命中 warn 一次），`default` / `examples` 留在原生参数 schema 中且不在 contract 重复注入。
- **PTC 模式 `freehand-like-ptc`**：把根注册表换成插件自带的紧凑 PTC registry，模型直接看到的入口只有 `run_code`，程序内通过生成的 `tools.*` 声明调用同一批工具；`tools:sdk` 系统提示词前半截取官方 `renderToolsSdk` 的固定说明，后半截只保留紧凑签名/类型，工具与参数注释改由 `<tool-contract>` 上下文消息承载。
- **受控提示词**：默认读取官方 minimal preset 的 persona prefix，也可用 `prompt.basePrompt` 覆盖；关闭宿主运行时上下文，只保留人设段、MCP 工具说明段，以及官方固定前半截 + 本插件生成的紧凑 `tools:sdk` 签名。工具/参数注释由同一次 bindings 快照渲染成 `<tool-contract>` 持久上下文消息：变化时沿用系统提示词的报旧语义，压缩遮蔽后按当前快照重建。
- **工具门禁**：原生和 PTC 两种根使用同一套白名单（基础工具：`tool-fs` 按配置推导、`tool-jobs`、启用 `workspace-dependencies` 时的 `load_workspace_dependencies`、`tool-cordis` 的 `cordis_inspect`，均按包名识别；当前 preset 作用域内实际注册的 shell 工具；MCP 按需加载器）。原生（非 PTC）模式额外挡掉 `skill`、`load_workspace_dependencies`、`cordis_inspect`；PTC 下约束的是程序内的 `tools.*` 绑定。
- **Skills**：通过 `skill-filesystem` 的 `customSkillDirs` 附带官方 `@deepseek-ai/dsh-agent-preset/skills`（`dsh-doc`、`dsh-upgrade-plugin`）。原生模式的技能目录只展示明文落在真实文件系统目录里的技能（排除 app.asar 内的内置技能，以及 `official-plugins`、`personalized-pages` 这类由插件动态注册、没有明文目录的技能）；`/skill-name` 斜杠展开不经过该过滤（用户可手动触发展开任意 userInvocable 技能，如 `/dsh-doc`、`/office`）；PTC 模式不限制。自动注入可用技能目录，内容变化时才更新；目录提示按模式给出实际加载指令（原生 `skill({ name: "<name>" })`，PTC 在 `run_code` 里 `await tools.skill({ name: "<name>" })`）；支持 `/skill-name` 斜杠展开，并提供 `skill({ name })` 加载工具（沿用官方 `dsh-tool-skill` 的工具定义与调用语义；不加载其技能目录与 `/name` 处理，目录仍由本插件维护）。
- **Token 水位**：在用户消息、时间上下文或运行上下文注入后追加 `[dsh-meter]` 行；同一批消息只注入一条，并去重技能目录、技能调用和 agent instructions。
- **完整输出日志**：shell 作业写入 `$DSH_HOME/freehand-like/logs/<session>/jobs/<job>.log`，补拷 spill 文件，并在结果中提示路径。PTC 子调用按 `subCallId` 关联；独立且有输出的 `run_code` 才额外写 `run_code-*.log`。
- **压缩设置**：设置页可配置自动压缩开关、触发比例、安全余量、保留策略、摘要模型与按模型覆盖；两个模式共用同一套配置。
- **设置页与清理**：Web 设置页可视化上下文预算；清理接口只处理插件登记输出目录中的 `<session>/jobs/*.log`，并跳过仍在写入的活动文件。

## 环境要求

- DSH `>=0.3.0-rc.2 <1.0.0-0`
- Node 22（开发/打包）
- 插件不安装宿主包；`@deepseek-ai/*` 由 DSH 提供，仅声明可选 peer `@deepseek-ai/dsh`。

## 安装

发布到 npm 或私有 registry 后：

```bash
dsh plugin --profile web add dsh-preset-freehand-like
```

从源码本地打包：

```bash
pnpm pack
# 然后用 dsh plugin --profile web add 安装生成的 tgz
```

## 配置

`cordis.patch.yml` 插入两个组件行：

- `freehand-like-settings`：仅提供 Web 设置页 UI
- `preset-freehand-like`：提供设置服务与 HTTP API，并注册两个 Agent preset

`preset-freehand-like` 的 `config.plugins` 是原生模式的插件表；`lib/preset.js` 会注册 `freehand-like`，再复用同一插件表、仅把 `tool-registry-native` 换成插件自带的 PTC registry（`lib/ptc-registry.js`）注册 `freehand-like-ptc`。关闭 `freehand-like-settings` 只隐藏设置页，不影响两个模式读取配置。

`freehand-like` 预设按平台声明 `tool-bash` / `tool-pwsh`：Windows 默认启用 `tool-pwsh`，其它平台默认启用 `tool-bash`。DSH 会把它与顶层已启用的 shell 工具合并；`shell-registry` 记录实际注册出来的工具名，gate 与 output-log 都按实际名字处理。

```yaml
# 提示词
freehand-like-prompt:
  basePrompt: null          # null 表示读取官方 minimal preset 的 persona prefix

# 工具门禁
freehand-like-gate:
  allowLoadTools: true
  loaderPattern: '^mcp__[A-Za-z0-9_-]+__load_tools$'

# 水位
freehand-like-meter:
  enabled: true
  includeContextWindow: true
  includeCacheWrite: false

# 技能目录与斜杠调用
freehand-like-skills:
  enabled: true
  maxDescriptionChars: 500
  slashInvocation: true

# 完整输出日志
freehand-like-output-log:
  enabled: true
  # outputDir 省略时使用 $DSH_HOME/freehand-like/logs
  # 相对路径以包根目录为基准
```

压缩参数在设置页中配置，最终由官方 `BasicCompactionEngine` 校验并补齐默认值：

| 字段 | 说明 |
| --- | --- |
| `auto` | 是否启用自动压缩；手动 `/compact` 不受影响 |
| `thresholdRatio` | 上下文窗口触发比例，`(0, 1]` |
| `headroomTokens` | 安全余量，非负整数 |
| `retainRatio` / `retainTokens` | 原文保留策略，二选一 |
| `maxTokens` | 摘要输出上限，正整数 |
| `summarizationProvider` / `summarizationModel` | 摘要模型，成对填写 |
| `compactionRetries` | 未压到位后的重试次数 |
| `maxOverflowRetries` | 真正超限后的恢复次数 |
| `modelPolicies` | 按 `provider + model` 覆盖上述字段 |

## HTTP API

设置页使用以下同源接口：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | 模型目录、默认模型、日志统计、官方默认压缩值 |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | 单模型上下文窗口与默认最大输出 |
| `POST` | `/freehand-like-settings/clear-logs` | 清理本插件生成的日志；跨站请求返回 403 |

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `cordis.patch.yml` | 注入设置页行、基础 preset 配置与插件顺序 |
| `lib/index.js` | 设置页 UI 宿主行、自动表单策略 |
| `lib/preset.js` | 注册 `freehand-like` / `freehand-like-ptc`，提供设置服务与 HTTP API |
| `lib/settings-service.js` | 设置读取/校验、热更新、模型查询、路由挂载 |
| `lib/prompt.js` | 人设前缀、系统提示词裁剪与 PTC 提示段保留 |
| `lib/ptc-sdk.js` | 截取官方 `tools:sdk` 固定前半截，并渲染紧凑签名与 `<tool-contract>` 注释文本 |
| `lib/ptc-registry.js` | 紧凑 PTC root registry；缓存同一步 bindings 快照并挂载工具契约注入 |
| `lib/native-registry.js` | 原生 compact root registry；剥 description、保留 `default` / `examples`；采集快照时沿 `origin` 链或同名+结构校验找回原定义并回填描述，未命中 warn 一次，供 `<tool-contract>` |
| `lib/tool-contract.js` | `<tool-contract>` 上下文注入、按 section 报旧（`tools:sdk` / `tools:native`）与压缩后重建 |
| `lib/gate.js` | 原生/PTC 工具白名单与 `tools.restrict` 门禁 |
| `lib/shell-registry.js` | 记录各 scope 实际注册的 shell 工具名；gate / output-log 共用 |
| `lib/compaction.js` | 继承官方压缩引擎并接入实时设置 |
| `lib/official-compaction.js` | 用官方引擎解析默认压缩配置 |
| `lib/preset-agents.js` | 判断 agent 是否属于当前 preset scope |
| `lib/meter.js` | token 水位注入与重复上下文清理 |
| `lib/skills.js` | 技能目录注入（提示按模式给出加载指令）、`/skill-name` 展开与 `skill` 工具接线 |
| `lib/skill-tool.js` | 插件内注册的 `skill({ name })` 工具，沿用官方 `dsh-tool-skill` 的定义与语义，复用本插件技能目录与 `ctx.skills` |
| `lib/output-log.js` | shell 与 PTC 子调用的完整输出日志 |
| `lib/log-cleanup.js` | 日志扫描、清理与活动文件保护 |
| `lib/settings-schema.js` | 设置表单 Schemastery schema |
| `lib/settings.js` | 设置读取、校验与解析 |
| `lib/settings-route.js` | 设置页 HTTP 路由 |
| `locale/`、`locale/preset/` | 根行与 preset 行的多语言组件介绍 |
| `client.js` | Web 设置页 UI、预算可视化与清理确认框 |

## 安全边界

- 工具门禁只放行预设树基础工具（`tool-fs` 按配置推导、`tool-jobs` 的作业工具、启用本插件 skills 组件时含 `skill`、启用 `workspace-dependencies` 时含 `load_workspace_dependencies`、启用 `tool-cordis` 时含 `cordis_inspect`，均按包名识别）、当前 preset 作用域内实际注册的 shell 工具，以及匹配 `loaderPattern` 的 MCP 加载器；shell 工具不按包名猜测。原生模式挡掉 `skill`、`load_workspace_dependencies`、`cordis_inspect`。PTC 下约束的是 `tools.*` 绑定，`run_code` 是入口本身。
- 宿主插件直接挂到 agent 自身作用域的其它工具（例如启用 `dsh-cua` 时的 `cua_run_code`）不在本插件门禁范围内。
- 日志清理只处理插件登记输出目录下 `<session>/jobs/*.log` 命名的文件，不删除会话、设置、skills 或其他目录。
- 活动日志通过 `registerActiveLog` 登记，清理时跳过。
- `/freehand-like-settings/clear-logs` 拒绝跨站请求。

## 开发检查

```bash
find . -path ./node_modules -prune -o -path ./logs -prune -o \
  \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 -n1 node --check
```

## License

MIT
