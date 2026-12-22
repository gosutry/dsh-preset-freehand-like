/**
 * freehand-like 压缩引擎。
 *
 * 继承官方 BasicCompactionEngine，增加“自动压缩开关”和实时设置同步：
 * 自动模式受 freehandLikeSettings.auto 控制，手动 /compact 始终可用。
 */

import BasicCompactionEngine from '@deepseek-ai/dsh-compaction-basic'
import Schema from '@deepseek-ai/schemastery'

/**
 * 在官方压缩引擎之上接入 freehand-like 的可配置参数。
 * 构造函数以 auto:true 注册监听以支持运行时开关，实际默认关闭，是否自动执行由 autoEnabled 决定。
 */
export class FreehandLikeCompactionEngine extends BasicCompactionEngine {
  static inject = ['llm', 'tokenMeter', 'sessions', 'sessionProjections', 'freehandLikeSettings']

  static Config = Schema.object({})

  constructor(ctx, config = {}) {

    super(ctx, { auto: true })
    this.freehandSettings = ctx.freehandLikeSettings

    this.autoEnabled = false
    this.refreshEngineConfig(false)
    ctx.effect(
      () => this.freehandSettings.subscribe(() => { this.refreshEngineConfig(true) }),
      'freehand-like-compaction.settings',
    )
  }

  // 从设置服务读取解析后的 engineConfig 并替换当前配置。
  refreshEngineConfig(warn) {
    try {
      const next = this.freehandSettings?.getEngineConfig?.()
      if (next !== null && typeof next === 'object') {
        this.config = next
        this.autoEnabled = next.auto === true
      }

    } catch (error) {
      if (warn) {
        this.ctx.logger?.warn?.(
          `freehand-like/compaction: failed to apply settings: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
  }

  // 自动压力压缩：关闭自动模式时直接跳过。
  async compactIfNeeded(agent, trigger, signal) {
    this.refreshEngineConfig(true)
    if (!this.autoEnabled) return null
    return super.compactIfNeeded(agent, trigger, signal)
  }

  // 自动压力压缩的另一种入口，同样受自动开关控制。
  async compactPressure(agent, header, signal, requireBelowThreshold) {
    this.refreshEngineConfig(true)
    if (!this.autoEnabled) return null
    return super.compactPressure(agent, header, signal, requireBelowThreshold)
  }

  // 手动压缩不受自动开关影响。
  compactNow(agent, signal, sourceCommandId, ...rest) {
    this.refreshEngineConfig(true)
    return super.compactNow(agent, signal, sourceCommandId, ...rest)
  }
}

export default FreehandLikeCompactionEngine
