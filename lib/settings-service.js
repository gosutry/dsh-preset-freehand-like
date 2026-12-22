/**
 * freehand-like 设置服务实现。
 *
 * 由 preset-freehand-like 行加载，负责读取设置行配置、向压缩引擎暴露解析后的配置，
 * 以及挂载设置页所需的 HTTP 路由和模型信息查询接口。
 */

import { DEFAULT_OUTPUT_DIR, clearOwnedLogs, scanOwnedLogs } from './log-cleanup.js'
import { cloneOfficialConfig, getOfficialCompactionDefaults } from './official-compaction.js'
import { SettingsValidationError, readRawSettings, validateAndResolve } from './settings.js'
import { ROUTE_PREFIX, createSettingsRouteHandler } from './settings-route.js'

export { DEFAULT_OUTPUT_DIR }

export const name = 'freehand-like-settings-service'

// 模型窗口信息成功结果缓存 5 分钟；失败结果只缓存 15 秒，避免反复打爆上游。
const MODEL_INFO_TTL_MS = 5 * 60 * 1000
const MODEL_INFO_ERROR_TTL_MS = 15 * 1000

// 返回配置副本，防止调用方直接修改服务内部状态。
function cloneEngineConfig(resolved) {
  return cloneOfficialConfig(resolved.engineConfig)
}

/**
 * 挂载设置服务、热更新监听、模型查询与 HTTP 路由。
 * @param {object} ctx Cordis 上下文
 * @param {() => object} readRawConfig 每次读取原始设置配置的回调
 * @returns 提供给压缩引擎和日志插件的设置服务
 */
export function applySettingsService(ctx, readRawConfig) {
  const logWarn = (message) => ctx.logger?.warn?.(`freehand-like/settings: ${message}`)
  const readRaw = typeof readRawConfig === 'function' ? readRawConfig : () => readRawConfig

  // 订阅者（压缩引擎）与日志登记表；后者用于清理时跳过正在写入的文件。
  const listeners = new Set()

  const outputDirs = new Set()

  const activeLogPaths = new Set()

  const modelInfoCache = new Map()

  let current

  let validationError

  let officialDefaults = null
  let officialDefaultsError
  try {
    officialDefaults = getOfficialCompactionDefaults()
  } catch (error) {
    officialDefaultsError = error instanceof Error ? error.message : String(error)
    logWarn(`could not resolve official compaction defaults: ${officialDefaultsError}`)
  }

  // 重新读取配置并校验；校验失败时保留上一次有效配置，避免运行中把设置清空。
  const readCurrent = (notify) => {
    try {
      const raw = readRawSettings(readRaw())
      current = validateAndResolve(raw)
      validationError = undefined
      if (notify) {
        for (const listener of [...listeners]) {
          try {
            listener(current)
          } catch (error) {
            logWarn(`settings listener failed: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      }
      return current
    } catch (error) {
      validationError = error instanceof Error ? error.message : String(error)
      logWarn(`invalid settings ignored: ${validationError}`)

      return current
    }
  }

  readCurrent(false)

  // 暴露给其他插件使用的设置服务。所有返回值都做克隆或只读转换。
  const settingsService = {

    getEngineConfig() {
      readCurrent(false)
      return current === undefined ? undefined : cloneEngineConfig(current)
    },

    isAutoEnabled() {
      readCurrent(false)
      return current === undefined ? false : current.auto === true
    },

    getOfficialDefaults() {
      return officialDefaults === null ? null : cloneOfficialConfig(officialDefaults)
    },

    getOfficialDefaultsError() {
      return officialDefaultsError
    },

    getValidationError() {
      return validationError
    },

    subscribe(listener) {
      if (typeof listener !== 'function') return () => {}
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },

    registerOutputDir(dir) {
      if (typeof dir === 'string' && dir.length > 0) outputDirs.add(dir)
    },

    registerActiveLog(path) {
      if (typeof path !== 'string' || path.length === 0) return () => {}
      activeLogPaths.add(path)
      return () => { activeLogPaths.delete(path) }
    },

    scanLogs() {
      return scanOwnedLogs([...outputDirs], activeLogPaths)
    },

    clearLogs() {
      return clearOwnedLogs([...outputDirs], activeLogPaths)
    },
  }

  ctx.provide('freehandLikeSettings', settingsService)

  // profile 热更新后重新读取设置，并通知订阅者。
  ctx.on('loader/volatile-update', () => {
    readCurrent(true)
  })

  ctx.effect(() => () => {
    listeners.clear()
  }, 'freehand-like-settings.cleanup')


  // 兼容不同的 Cordis 宿主服务访问方式（ctx.get 或直接属性）。
  const resolveHostService = (serviceName) => {
    try {
      if (typeof ctx.get === 'function') return ctx.get(serviceName)
      return ctx[serviceName]
    } catch {
      return undefined
    }
  }

  // 读取模型目录并展平为 [{ provider, providerName, model, name }]。
  const readModelState = async () => {
    const controller = resolveHostService('modelController')
    if (controller === undefined || typeof controller.catalog !== 'function') {
      return { models: [], defaultModel: null, error: '模型目录服务不可用' }
    }
    try {
      const catalog = await controller.catalog()
      const models = []
      for (const group of Array.isArray(catalog?.groups) ? catalog.groups : []) {
        const provider = typeof group?.id === 'string' ? group.id : undefined
        if (provider === undefined || provider.length === 0) continue
        const providerName = typeof group?.name === 'string' && group.name.length > 0 ? group.name : provider
        for (const model of Array.isArray(group?.models) ? group.models : []) {
          if (typeof model?.id !== 'string' || model.id.length === 0) continue
          models.push({
            provider,
            providerName,
            model: model.id,
            name: typeof model.name === 'string' && model.name.length > 0 ? model.name : model.id,
          })
        }
      }
      const selected = catalog?.default
      const defaultModel = selected !== null && typeof selected === 'object'
        && typeof selected.provider === 'string' && typeof selected.model === 'string'
        ? { provider: selected.provider, model: selected.model }
        : null
      return { models, defaultModel }
    } catch (error) {
      return {
        models: [],
        defaultModel: null,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  // 查询单个模型的上下文窗口与默认最大输出，带 TTL 缓存。
  const readModelInfo = async (provider, model) => {
    const key = `${provider}\u0000${model}`
    const cached = modelInfoCache.get(key)
    if (cached !== undefined && cached.expires > Date.now()) return cached.value

    const llm = resolveHostService('llm')
    if (llm === undefined || typeof llm.resolveModelInfo !== 'function') {
      return { found: false, provider, model, reason: '模型信息查询服务不可用' }
    }
    try {
      const info = await llm.resolveModelInfo(provider, model)
      const value = {
        found: true,
        provider,
        model,
        contextWindow: typeof info?.context?.contextWindow === 'number' ? info.context.contextWindow : null,
        defaultMaxTokens: typeof info?.defaultMaxTokens === 'number' ? info.defaultMaxTokens : null,
      }
      modelInfoCache.set(key, { value, expires: Date.now() + MODEL_INFO_TTL_MS })
      return value
    } catch (error) {
      const value = {
        found: false,
        provider,
        model,
        reason: error instanceof Error ? error.message : String(error),
      }
      modelInfoCache.set(key, { value, expires: Date.now() + MODEL_INFO_ERROR_TTL_MS })
      return value
    }
  }

  // 注册设置页 API：状态查询、模型信息与日志清理。
  ctx.inject(['webServer'], (webCtx) => {
    try {
      const handler = createSettingsRouteHandler({
        service: settingsService,
        getModelState: readModelState,
        getModelInfo: readModelInfo,
        defaults: () => settingsService.getOfficialDefaults(),
        defaultsError: () => settingsService.getOfficialDefaultsError(),
      })
      webCtx.effect(
        () => webCtx.webServer.register({
          kind: 'prefix',
          path: ROUTE_PREFIX,
          handler,
        }),
        'freehand-like-settings.routes',
      )
    } catch (error) {
      logWarn(`failed to register settings route: ${error instanceof Error ? error.message : String(error)}`)
    }
  })

  return settingsService
}

export { SettingsValidationError }
