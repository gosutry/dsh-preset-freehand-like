/**
 * freehand-like 预设行。
 *
 * 该行同时承载三件事：
 * 1. 读取 freehand-like-settings 行的配置并提供 freehandLikeSettings 服务；
 * 2. 挂载设置页 HTTP API；
 * 3. 向 agentPresets 注册 freehand-like 预设。
 *
 * 这样设置页 UI 行可以独立开关：关闭 UI 行时，本行仍继续读取其 config 并生效。
 */

import Schema from '@deepseek-ai/schemastery'
import { applySettingsService } from './settings-service.js'
import { installSectionRegistry, installShellRegistry } from './shell-registry.js'

const GROUP_KEY = Symbol.for('cordis.group')
const INIT_KEY = Symbol.for('cordis.init')
const SETTINGS_ENTRY_ID = 'freehand-like-settings'

export const name = 'freehand-like-preset'

export const Config = Schema.object({
  id: Schema.string().required(),
  name: Schema.string(),
  description: Schema.string(),
  order: Schema.number(),
  ptcId: Schema.string(),
  ptcName: Schema.string(),
  ptcDescription: Schema.string(),
  ptcOrder: Schema.number(),
  plugins: Schema.array(Schema.any()).required(),
  // PTC 模式专属追加的插件行（原生模式不挂载）。
  ptcPlugins: Schema.array(Schema.any()),
})

const NATIVE_REGISTRY_ID = "tool-registry-native"
const NATIVE_REGISTRY_NAMES = new Set([
  "@deepseek-ai/dsh-tool-registry-native",
  "dsh-preset-freehand-like/native-registry",
])
const PTC_REGISTRY_ID = "tool-registry-ptc"
const PTC_REGISTRY_NAME = "dsh-preset-freehand-like/ptc-registry"

/**
 * 从基础（原生）插件表派生 PTC 模式：只替换根注册表条目。
 * 找不到原生根注册表时返回 undefined，避免悄悄注册一个错误的模式。
 */
export function derivePtcPlugins(plugins, extraPlugins = []) {
  let replaced = false
  const derived = []
  for (const entry of plugins) {
    if (entry !== null && typeof entry === "object"
      && (entry.id === NATIVE_REGISTRY_ID || NATIVE_REGISTRY_NAMES.has(entry.name))) {
      replaced = true
      const next = { ...entry, id: PTC_REGISTRY_ID, name: PTC_REGISTRY_NAME }
      delete next.config
      derived.push(next)
    } else {
      derived.push(entry)
    }
  }
  if (!replaced) return undefined
  return [...derived, ...(Array.isArray(extraPlugins) ? extraPlugins : [])]
}

/**
 * 读取设置行当前配置。
 *
 * 设置页 UI 行被禁用时，Loader 仍保留该 entry 及其 options.config；
 * 启用时优先读取 fiber 上已解析的 volatile 配置。
 */
function readSettingsConfig(ctx, fallback) {
  try {
    const loader = ctx.loader ?? (typeof ctx.get === 'function' ? ctx.get('loader') : undefined)
    if (loader !== undefined && typeof loader.entries === 'function') {
      for (const entry of loader.entries()) {
        if (entry?.options?.id !== SETTINGS_ENTRY_ID) continue
        const config = entry.options?.config ?? entry.fiber?.effectiveConfig
        if (config !== undefined) return config
      }
    }
  } catch {
    // Loader 不可用时退回 preset 行自己的 config，至少保证默认值可用。
  }
  return fallback
}

export class FreehandLikePreset {
  static inject = ['tools', 'agentPresets']
  static [GROUP_KEY] = true
  static Config = Config

  constructor(ctx, config) {
    this.ctx = ctx
    this.config = config
  }

  async *[INIT_KEY]() {
    this.ctx.effect(() => {
      const disposeShell = installShellRegistry(this.ctx)
      const disposeSection = installSectionRegistry(this.ctx)
      return () => {
        disposeSection()
        disposeShell()
      }
    }, 'freehand-like.shell-registry')
    applySettingsService(this.ctx, () => readSettingsConfig(this.ctx, this.config))

    const definition = {
      id: this.config.id,
      plugins: this.config.plugins,
      ...(typeof this.config.name === "string" ? { name: this.config.name } : {}),
      ...(typeof this.config.description === "string" ? { description: this.config.description } : {}),
      ...(typeof this.config.order === "number" ? { order: this.config.order } : {}),
    }
    const disposeNative = await this.ctx.agentPresets.register(definition)

    const ptcPlugins = derivePtcPlugins(this.config.plugins, this.config.ptcPlugins)
    let disposePtc
    if (ptcPlugins !== undefined) {
      const ptcDefinition = {
        id: typeof this.config.ptcId === "string" && this.config.ptcId.trim().length > 0
          ? this.config.ptcId
          : this.config.id + "-ptc",
        plugins: ptcPlugins,
        name: typeof this.config.ptcName === "string" ? this.config.ptcName : "仿 Freehand PTC 模式",
        description: typeof this.config.ptcDescription === "string"
          ? this.config.ptcDescription
          : "通过 run_code 程序调用 shell、后台作业和 read_image，适合批量执行工具后筛选、整理、统计或汇总；提示词、skills、水位和完整输出日志由插件统一管理。",
        ...(typeof this.config.ptcOrder === "number"
          ? { order: this.config.ptcOrder }
          : typeof this.config.order === "number" ? { order: this.config.order + 1 } : {}),
      }
      try {
        disposePtc = await this.ctx.agentPresets.register(ptcDefinition)
      } catch (error) {
        await disposeNative()
        throw error
      }
    }
    yield async () => {
      if (disposePtc !== undefined) await disposePtc()
      await disposeNative()
    }
  }
}

export default FreehandLikePreset
