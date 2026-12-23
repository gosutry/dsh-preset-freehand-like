# dsh-preset-freehand-like

DSH 的“仿 Freehand”Agent preset 套件，提供两种模式：

| 模式 | id | 调用方式 |
| --- | --- | --- |
| 仿 Freehand 模式 | `freehand-like` | 原生直接工具调用 |
| 仿 Freehand PTC 模式 | `freehand-like-ptc` | 模型只直接调用 `run_code`，程序内通过 `tools.*` 调用工具 |

两个模式共用同一套 Shell、后台 jobs、`read_image`、按需 MCP 加载器、skills、提示词、token 水位、完整输出日志与压缩设置。

## 功能

- **原生模式 `freehand-like`**：原生 shell 工具（如 `bash` / `pwsh`，按实际注册名识别）、后台作业、`job_output` / `job_list` / `job_kill`、`read_image`、文件系统 skills、agent instructions、时间上下文。
- **PTC 模式 `freehand-like-ptc`**：把根注册表换成 `tool-registry-ptc`，模型直接看到的入口只有 `run_code`，程序内通过生成的 `tools.*` SDK 调用同一批工具。
- **受控提示词**：默认读取官方 minimal preset 的 persona prefix，也可用 `prompt.basePrompt` 覆盖；关闭宿主运行时上下文，只保留人设段、MCP 工具说明段，以及 PTC 根提供的 `tools:ptc-only` / `tools:sdk` 段。
- **紧凑 PTC SDK**：PTC 模式下按当前 step 实际 bindings 现场生成 `tools.*` 声明，保留工具描述、参数类型、必填/可选、参数说明、枚举与默认值，去掉官方 SDK 的 output schema 和固定样板；工具改名、MCP 按需加载/卸载自动跟随，不写死工具名。
- **最小 run_code 框架**：仅在本插件的 `freehand-like-ptc` 模式下，模型可见的 `run_code` 工具定义只保留参数结构：`description` 为空、参数说明全部去掉；执行回调、校验、输出与展示逻辑完全沿用官方实现。其他 preset / 原生模式不受影响。
- **工具门禁**：原生和 PTC 两种根使用同一套白名单（基础工具、当前 preset 的 shell 工具、MCP 按需加载器）；PTC 下约束的是程序内的 `tools.*` 绑定。
- **Skills**：自动注入可用技能目录，内容变化时才更新；支持 `/skill-name` 斜杠展开。
- **Token 水位**：在用户消息、时间上下文或运行上下文注入后追加 `[dsh-meter]` 行；同一批消息只注入一条，并去重技能目录、技能调用和 agent instructions。
- **完整输出日志**：shell 作业写入 `$DSH_HOME/freehand-like/logs/<session>/jobs/<job>.log`，补拷 spill 文件，并在结果中提示路径。PTC 子调用按 `subCallId` 关联；独立且有输出的 `run_code` 才额外写 `run_code-*.log`。
- **压缩设置**：设置页可配置自动压缩开关、触发比例、安全余量、保留策略、摘要模型与按模型覆盖；两个模式共用同一套配置。
- **设置页与清理**：Web 设置页可视化上下文预算；清理接口只处理插件登记输出目录中的 `<session>/jobs/*.log`，并跳过仍在写入的活动文件。

## 环境要求

- DSH `>=0.3.0-rc.2 <1.0.0-0`
- Node 22（开发/打包）
- 运行依赖以 npm 包名和版本写在 `package.json` 的 `dependencies` 中；`@deepseek-ai/dsh` 为可选宿主 peer。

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

`preset-freehand-like` 的 `config.plugins` 是原生模式的插件表；`lib/preset.js` 会注册 `freehand-like`，再复用同一插件表、仅把 `tool-registry-native` 换成插件自带的紧凑 PTC registry（`lib/ptc-registry.js`）注册 `freehand-like-ptc`。关闭 `freehand-like-settings` 只隐藏设置页，不影响两个模式读取配置。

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
| `lib/ptc-sdk.js` | 从当前实际 PTC bindings 渲染紧凑 `tools:sdk` 声明 |
| `lib/ptc-registry.js` | 继承官方 `PtcToolRegistry`，替换 `renderSdk()` 并把本实例的 `run_code` 压成最小模型可见框架；PTC preset 使用它作为 root registry |
| `lib/gate.js` | 原生/PTC 工具白名单与 `tools.restrict` 门禁 |
| `lib/shell-registry.js` | 记录各 scope 实际注册的 shell 工具名；gate / output-log 共用 |
| `lib/compaction.js` | 继承官方压缩引擎并接入实时设置 |
| `lib/official-compaction.js` | 用官方引擎解析默认压缩配置 |
| `lib/preset-agents.js` | 判断 agent 是否属于当前 preset scope |
| `lib/meter.js` | token 水位注入与重复上下文清理 |
| `lib/skills.js` | 技能目录注入与 `/skill-name` 展开 |
| `lib/output-log.js` | shell 与 PTC 子调用的完整输出日志 |
| `lib/log-cleanup.js` | 日志扫描、清理与活动文件保护 |
| `lib/settings-schema.js` | 设置表单 Schemastery schema |
| `lib/settings.js` | 设置读取、校验与解析 |
| `lib/settings-route.js` | 设置页 HTTP 路由 |
| `locale/`、`locale/preset/` | 根行与 preset 行的多语言组件介绍 |
| `client.js` | Web 设置页 UI、预算可视化与清理确认框 |

## 安全边界

- 工具门禁只放行预设树基础工具、当前 preset 作用域内实际注册的 shell 工具，以及匹配 `loaderPattern` 的 MCP 加载器；不按包名映射工具名。PTC 下约束的是 `tools.*` 绑定，`run_code` 是入口本身。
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
