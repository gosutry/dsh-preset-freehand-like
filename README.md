# dsh-preset-freehand-like

DSH 的“仿 Freehand 模式”Agent preset。提供原生 Shell 与后台 jobs、`read_image`、按需 MCP 加载器、受控提示词/skills/水位、完整工具输出日志，以及可配置压缩点与日志清理的 Web 设置页。

## 功能

- **Agent preset `freehand-like`**：原生 shell 工具（如 `bash` / `pwsh`，按实际注册名识别）、后台作业、`job_output` / `job_list` / `job_kill`、`read_image`、文件系统 skills、agent instructions、时间上下文。预设自身按平台声明 `tool-bash` / `tool-pwsh`，并与 profile 顶层已启用的 shell 注册共同生效。
- **设置页与服务解耦**：`freehand-like-settings` 行只承载 Web 设置页 UI；关闭它只隐藏设置页，`preset-freehand-like` 行仍读取该行配置并让设置生效。
- **受控提示词**：默认读取官方 minimal preset 的 persona prefix，也可用 `prompt.basePrompt` 覆盖；关闭宿主运行时上下文，只保留人设段与 MCP 工具说明段。
- **工具门禁**：从预设加载器树推导基础工具（`read_image` / `job_*`），合并顶层与当前 preset 作用域实际注册的 shell 工具名（集合去重，不写死 `bash` / `pwsh`），再额外放行匹配 `loaderPattern` 的 MCP 按需加载器；agent 创建或工具变化时重新施加 `tools.restrict`。
- **Token 水位**：在用户消息、时间上下文或运行上下文注入后追加 `[dsh-meter]` 行（宿主在 pre-step 之后才落盘的运行上下文也会紧跟补一条），同一批消息只注入一条，同时去重技能目录、技能调用和 agent instructions。
- **Skills**：自动注入可用技能目录，内容变化时才更新；支持 `/skill-name` 斜杠展开。
- **完整输出日志**：按同一套“顶层 + 当前 preset 作用域”的 shell 实际注册名识别作业，把完整输出写入 `$DSH_HOME/freehand-like/logs/<session>/jobs/<job>.log`，补拷 spill 文件，并在工具结果中附加日志路径。
- **压缩设置**：自动压缩开关、触发比例、安全余量、保留比例/固定 token、摘要输出上限、摘要模型、重试次数，以及按模型覆盖。
- **设置页与清理**：Web 设置分区可视化上下文预算；清理接口只处理插件登记输出目录中的 `<session>/jobs/*.log` 文件，并跳过仍在写入的活动文件。

## 环境要求

- DSH `>=0.3.0-rc.2 <1.0.0-0`
- 必需 peer 依赖：`@deepseek-ai/cordis-plugin-include`、`@deepseek-ai/dsh-llm`、`@deepseek-ai/dsh-scope`、`@deepseek-ai/dsh-skill`、`@deepseek-ai/dsh-compaction-basic`、`@deepseek-ai/schemastery`
- `@deepseek-ai/dsh` 为宿主运行时 peer，当前元数据中标记为可选
- 发布/CI 使用 Node 22

## 安装

作为 DSH preset bundle 安装到 profile，由 `package.json` 的 `dsh.bundle.patch` 自动应用 `cordis.patch.yml`：

```bash
npm install dsh-preset-freehand-like
```

从源码本地打包：

```bash
npm pack
# 将生成的 dsh-preset-freehand-like-0.1.0.tgz 安装到目标 DSH profile
```

## 配置

`cordis.patch.yml` 会插入两个组件行：`freehand-like-settings`（仅设置页 UI）与 `preset-freehand-like`（Agent preset，同时承载设置服务与 HTTP API）。关闭前者只隐藏设置页，不影响后者读取配置。

`freehand-like` 预设自身也声明 `tool-bash` / `tool-pwsh`，条件与官方模式一致：Windows 默认启用 `tool-pwsh`、禁用 `tool-bash`，其它平台相反。DSH 会把顶层已启用的 shell 工具与当前 preset 自己注册的 shell 工具合并（同名时作用域更近者覆盖）；插件的 `shell-registry` 记录实际注册出来的 `tool.name`，gate 与 output-log 都按这个名字集合处理，不按包名猜名。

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

压缩参数在设置页中配置，最终由官方 `BasicCompactionEngine` 校验并补齐默认值。可配置字段：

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
| `cordis.patch.yml` | 注入设置服务与 `freehand-like` preset 及其插件顺序 |
| `lib/index.js` | 设置页 UI 宿主行、自动表单策略 |
| `lib/preset.js` | 预设包装器：提供设置服务、挂载 API、注册 `freehand-like` preset |
| `lib/settings-service.js` | 设置读取/校验、热更新、模型查询、路由挂载 |
| `lib/prompt.js` | 人设前缀加载与系统提示词裁剪 |
| `lib/gate.js` | 工具白名单推导与 `tools.restrict` 门禁 |
| `lib/shell-registry.js` | 记录顶层与各 preset 作用域实际注册的 shell 工具名；gate / output-log 共用 |
| `lib/compaction.js` | 继承官方压缩引擎并接入实时设置 |
| `lib/official-compaction.js` | 用官方引擎解析默认压缩配置 |
| `lib/preset-agents.js` | 判断 agent 是否属于当前 preset scope |
| `lib/meter.js` | token 水位注入与重复上下文清理 |
| `lib/skills.js` | 技能目录注入与 `/skill-name` 展开 |
| `lib/output-log.js` | 按作用域 shell 实际注册名识别作业，完整输出落盘并提示结果路径 |
| `lib/log-cleanup.js` | 日志扫描、清理与活动文件保护 |
| `lib/settings-schema.js` | 设置表单 Schemastery schema |
| `lib/settings.js` | 设置读取、校验与解析 |
| `lib/settings-route.js` | 设置页 HTTP 路由 |
| `locale/`、`locale/preset/` | 根行与 preset 行的多语言组件介绍 |
| `client.js` | Web 设置页 UI、预算可视化与清理确认框 |

## 安全边界

- 工具门禁只放行预设树基础工具、顶层与当前 preset 作用域内实际注册的 shell 工具名，以及匹配 `loaderPattern` 的 MCP 加载器；不按包名映射工具名。
- 门禁通过 `tools.restrict` 约束继承工具；宿主插件直接挂到 agent 自身作用域的其它工具（例如启用 `dsh-cua` 时的 `cua_run_code`）不在本插件门禁范围内。
- 日志清理只处理插件登记输出目录下 `<session>/jobs/*.log` 命名的文件，不删除会话、设置、skills 或其他目录。
- 活动日志通过 `registerActiveLog` 登记，清理时跳过。
- `/freehand-like-settings/clear-logs` 拒绝跨站请求。

## 开发检查

```bash
find . -path ./node_modules -prune -o -path ./logs -prune -o \
  \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 -n1 node --check
```

CI 还会校验 `package.json`、声明文件是否存在以及 `npm pack --dry-run`。

## License

MIT
