/**
 * freehand-like 设置页 UI 宿主行。
 *
 * 该行只承载 Web 设置页的浏览器半侧（由 package.json 的 dsh.client 绑定）和
 * 自动表单策略。真正的设置服务、Web API 与 preset 注册都在
 * preset-freehand-like 行中，因此禁用本行只会关闭设置页，不会让设置失效。
 */

import { DEFAULT_OUTPUT_DIR } from './log-cleanup.js'
import { Config } from './settings-schema.js'

export { Config }
export { DEFAULT_OUTPUT_DIR }
export { SettingsValidationError } from './settings.js'

export const name = 'freehand-like-ui'

/**
 * 插件入口：仅配置设置行的表单呈现策略。
 * 配置数据本身仍保存在本行 config 中，供 preset 行的设置服务读取。
 */
export function apply(ctx) {
  const logWarn = (message) => ctx.logger?.warn?.(`freehand-like/ui: ${message}`)

  // 设置行由本插件自己的表单渲染和保存，禁用 Host 的自动表单策略。
  ctx.inject(['settings'], (settingsCtx) => {
    try {
      settingsCtx.effect(
        () => settingsCtx.settings.configure({ auto: false }, ctx.fiber),
        'freehand-like-settings.form-policy',
      )
    } catch (error) {
      logWarn(`failed to configure settings form policy: ${error instanceof Error ? error.message : String(error)}`)
    }
  })
}
