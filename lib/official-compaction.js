/**
 * 官方压缩默认值解析。
 *
 * 用最小化的 stub 上下文实例化 BasicCompactionEngine，让官方 schema 自行补齐默认值，
 * 避免在本插件里复制一份容易过期的默认配置。
 */

import BasicCompactionEngine from '@deepseek-ai/dsh-compaction-basic'

// BasicCompactionEngine 构造时只需要少量 ctx 方法；这里提供无副作用的桩。
const STUB_CTX = Object.freeze({
  reflect: { provide() {} },
  sessionProjections: { register: () => Promise.resolve({}) },
  on: () => () => {},
  logger: { info() {}, warn() {} },
  waterfall: () => false,
})

/** 递归克隆配置对象/数组，隔离官方默认值与运行中配置。 */
export function cloneOfficialConfig(value) {
  if (Array.isArray(value)) return value.map(entry => cloneOfficialConfig(entry))
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const [key, entry] of Object.entries(value)) {
      out[key] = cloneOfficialConfig(entry)
    }
    return out
  }
  return value
}

/**
 * 用官方引擎解析原始配置并返回完整默认值。
 */
export function resolveOfficialCompactionConfig(raw = {}) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('official compaction config must be an object')
  }
  const engine = new BasicCompactionEngine(STUB_CTX, raw)
  return engine.config
}

// 官方默认值只计算一次，之后返回副本。
let cachedDefaults

/** 返回官方压缩默认值的深拷贝；首次调用时计算并缓存。 */
export function getOfficialCompactionDefaults() {
  if (cachedDefaults === undefined) {
    cachedDefaults = cloneOfficialConfig(resolveOfficialCompactionConfig({}))
  }
  return cloneOfficialConfig(cachedDefaults)
}
