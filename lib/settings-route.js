/**
 * freehand-like 设置页 HTTP 路由。
 *
 * 提供：
 * - GET  /freehand-like-settings/state       模型目录、默认模型、日志统计与按默认模型计算的压缩默认值
 * - GET  /freehand-like-settings/model-info  单个模型的窗口信息与对应默认值
 * - POST /freehand-like-settings/clear-logs  清理本插件生成的工具输出日志
 */

import { modelDefaultsFromInfo } from './compaction-config.js'

// 路由前缀；与客户端 ROUTE 常量保持一致。
export const ROUTE_PREFIX = '/freehand-like-settings'

const MAX_PROVIDER_LENGTH = 256
const MAX_MODEL_LENGTH = 512

// 统一的 JSON 响应与错误响应辅助。
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(body)
}

function methodNotAllowed(res, allow) {
  res.statusCode = 405
  res.setHeader('allow', allow)
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify({ ok: false, code: 'method-not-allowed', message: `Method not allowed; use ${allow}` }))
}

function notFound(res) {
  sendJson(res, 404, { ok: false, code: 'not-found', message: 'Unknown freehand-like settings path' })
}

// 拒绝跨站 POST；优先看 Sec-Fetch-Site，再比对 Origin 与 Host。
function sameOriginRejected(req) {
  const headers = req !== null && typeof req === 'object' ? req.headers : undefined
  if (headers === null || typeof headers !== 'object') return false
  const site = headers['sec-fetch-site']
  if (site === 'cross-site') return true
  const origin = headers.origin
  const host = headers.host
  if (typeof origin === 'string' && origin !== '' && origin !== 'null'
    && typeof host === 'string' && host !== '') {
    try {
      if (new URL(origin).host !== host) return true
    } catch {
      return true
    }
  }
  return false
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 创建路由处理函数。
 * @param {object} deps 注入的设置服务与模型查询函数
 */
export function createSettingsRouteHandler({ service, getModelState, getModelInfo }) {
  return async function freehandLikeSettingsRoute(req, res) {
    let url
    try {
      url = new URL(String(req?.url ?? '/'), 'http://localhost')
    } catch {
      sendJson(res, 400, { ok: false, code: 'bad-url', message: 'Invalid request URL' })
      return
    }
    const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET'
    const sub = url.pathname.slice(ROUTE_PREFIX.length) || '/'

    // 设置页初始化：一次返回模型列表、默认模型、日志统计与默认压缩参数。
    if (sub === '/state') {
      if (method !== 'GET' && method !== 'HEAD') {
        methodNotAllowed(res, 'GET')
        return
      }
      let state = { models: [], defaultModel: null }
      try {
        state = await getModelState()
      } catch (error) {
        state = { models: [], defaultModel: null, error: errorMessage(error) }
      }
      let logs
      try {
        logs = await service.scanLogs()
      } catch (error) {
        sendJson(res, 500, { ok: false, code: 'log-scan-failed', message: errorMessage(error) })
        return
      }

      // 默认值随模型窗口与最大输出变化：按默认模型（或目录首个模型）计算。
      let resolvedDefaults = null
      let resolvedDefaultsError
      const models = Array.isArray(state?.models) ? state.models : []
      const defaultTarget = state?.defaultModel ?? (models.length > 0
        ? { provider: models[0].provider, model: models[0].model }
        : null)
      if (defaultTarget === null) {
        resolvedDefaultsError = '模型目录中没有可用模型'
      } else {
        let info
        try {
          info = await getModelInfo(defaultTarget.provider, defaultTarget.model)
        } catch (error) {
          info = { found: false, reason: errorMessage(error) }
        }
        resolvedDefaults = modelDefaultsFromInfo(info)
        if (resolvedDefaults === null) {
          resolvedDefaultsError = typeof info?.reason === 'string' && info.reason.length > 0
            ? info.reason
            : '模型窗口信息不可用'
        }
      }

      const payload = {
        ok: true,
        models,
        defaultModel: state?.defaultModel ?? null,
        ...(typeof state?.error === 'string' ? { modelCatalogError: state.error } : {}),
        logs,
        defaults: resolvedDefaults,
        ...(resolvedDefaultsError === undefined ? {} : { defaultsError: resolvedDefaultsError }),
      }
      sendJson(res, 200, payload)
      return
    }

    // 按 provider + model 查询窗口大小；参数长度设上限防止滥用。
    if (sub === '/model-info') {
      if (method !== 'GET' && method !== 'HEAD') {
        methodNotAllowed(res, 'GET')
        return
      }
      const provider = url.searchParams.get('provider') ?? ''
      const model = url.searchParams.get('model') ?? ''
      if (provider.length === 0 || model.length === 0
        || provider.length > MAX_PROVIDER_LENGTH || model.length > MAX_MODEL_LENGTH) {
        sendJson(res, 400, { ok: false, code: 'bad-model', message: 'provider and model are required' })
        return
      }
      let info
      try {
        info = await getModelInfo(provider, model)
      } catch (error) {
        info = { found: false, provider, model, reason: errorMessage(error) }
      }
      sendJson(res, 200, {
        ok: true,
        provider,
        model,
        ...info,
        defaults: modelDefaultsFromInfo(info),
      })
      return
    }

    // 清理日志：仅接受同源 POST，清理后返回最新统计。
    if (sub === '/clear-logs') {
      if (method !== 'POST') {
        methodNotAllowed(res, 'POST')
        return
      }
      if (sameOriginRejected(req)) {
        sendJson(res, 403, { ok: false, code: 'forbidden', message: 'Cross-origin request refused' })
        return
      }
      let result
      try {
        result = await service.clearLogs()
      } catch (error) {
        sendJson(res, 500, { ok: false, code: 'clear-failed', message: errorMessage(error) })
        return
      }
      let logs
      try {
        logs = await service.scanLogs()
      } catch (error) {
        sendJson(res, 200, { ok: true, result, logScanError: errorMessage(error) })
        return
      }
      sendJson(res, 200, { ok: true, result, logs })
      return
    }

    notFound(res)
  }
}
