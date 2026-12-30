/**
 * dsh-preset-freehand-like Web 设置页客户端。
 *
 * 以 window.__ModuleLoader__ 模块形式加载，向 DSH Web 设置页注册
 * “仿 Freehand 模式”配置行：自动压缩参数、按模型覆盖、上下文预算可视化
 * 以及本插件工具输出日志的清理入口。
 */

window.__ModuleLoader__.load({
  id: 'dsh-preset-freehand-like',
  factory: function freehandLikeClientFactory(require) {
    'use strict'
    // React 与 DSH 原生 UI 组件都是可选依赖；缺少 React 时设置页不注册。
    let React = null
    try {
      React = require('react')
    } catch {
      React = null
    }
    if (React === null || typeof React.createElement !== 'function') {
      return { inject: [], apply() {} }
    }

    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    let primitives = null
    try {
      primitives = require('@deepseek-ai/dsh-client-ui-primitives/client')
    } catch {
      primitives = null
    }
    const DshSwitch = primitives !== null && typeof primitives.Switch === 'function' ? primitives.Switch : null
    // DSH 的 Button 是 forwardRef 组件对象；保持使用自带 .fh-btn 样式以维持页面按钮边框一致。
    const DshButton = primitives !== null && typeof primitives.Button === 'function' ? primitives.Button : null
    const DshModal = primitives !== null && typeof primitives.Modal === 'function' ? primitives.Modal : null

    // 与 Host 约定一致的命名空间、设置行 ID、路由前缀和 preset ID。
    const NS = 'settings.freehandLike'
    const ROW_ID = 'freehand-like-settings'
    const ROUTE = '/freehand-like-settings'

    const DANGER = 'var(--dsw-alias-state-error-primary, #b42318)'
    const SUCCESS = 'var(--dsw-alias-state-success-primary, #1a7f37)'

    // 中英文文案表；宿主 locale 未提供翻译时用 zh 兜底。
    const zh = {
      "title": "仿 Freehand 模式",
      "loading": "正在读取设置…",
      "unavailable": "当前 profile 没有提供仿 Freehand 模式的设置行。",
      "readonly": "当前部署的设置为只读。",
      "sectionAuto": "自动压缩",
      "autoLabel": "启用自动压缩",
      "autoHint": "关闭后不做自动压力压缩、模型切换压缩与超限补救；手动 /compact 仍可用。",
      "sectionMcp": "MCP 工具放行",
      "allowEagerLabel": "放行全量类（eager）",
      "allowEagerHint": "全量类服务器一连上，就把自己的所有工具直接交给模型，模型不用另行加载就能用。这个开关关掉时，这些工具会被全部挡掉；打开时，它们就能正常使用。",
      "allowOnDemandLabel": "放行加载类（on-demand）",
      "allowOnDemandHint": "加载类服务器平时只给模型一份工具目录和一个加载入口，模型要用哪个工具，才去加载哪个。这个开关关掉时，加载入口会被挡掉，已经加载出来的工具也会被收回；打开时，就能按需加载工具。",
      "sectionTrigger": "触发与保留",
      "previewTokens": "预计 {tokens} tokens 触发压缩",
      "previewLoading": "读取模型窗口…",
      "previewUnavailable": "窗口信息不可用",
      "previewNoRoom": "容量不足，无法压缩",
      "previewModelUnavailable": "模型不可用",
      "followCustom": "跟随自定义",
      "thresholdRatio": "触发比例 (%)",
      "headroomTokens": "安全余量 (tokens)",
      "retainRatio": "原文保留比例 (%)",
      "retainTokens": "固定保留 (tokens)",
      "maxTokens": "摘要输出上限 (tokens)",
      "sectionSummary": "摘要与重试",
      "summaryModel": "摘要模型",
      "planRetries": "压缩计划重试次数",
      "compactionRetries": "压缩结果过大重试",
      "maxOverflowRetries": "压缩请求超限重试",
      "sectionCustom": "按模型自定义",
      "customHint": "每个模型一张压缩方案卡；未填写的数值使用上面已填或在灰字中显示的数值。",
      "addPolicy": "添加模型覆盖",
      "noPolicies": "还没有单模型覆盖。",
      "policyScheme": "压缩方案",
      "chooseModel": "选择模型…",
      "edit": "编辑",
      "collapse": "收起",
      "remove": "移除",
      "policyModel": "模型",
      "budgetTitle": "上下文预算",
      "budgetLegend": "图例",
      "budgetLoading": "读取模型窗口…",
      "budgetNoInfo": "选择模型后显示预算条",
      "budgetNoWindow": "该模型未提供窗口信息，无法按比例展示",
      "budgetNoRoom": "最大输出与安全余量占满了窗口，没有可压缩空间",
      "budgetGroupThreshold": "压缩阈值",
      "budgetGroupBehavior": "压缩行为",
      "retainWarning": "原文保留 {tokens} tokens 不小于触发点 {threshold} tokens",
      "barRetain": "原文保留",
      "barHeadroom": "安全余量",
      "barSummaryLimit": "摘要输出上限",
      "barRatioLine": "触发比例线",
      "barThreshold": "压缩触发点",
      "barActualSuffix": "（实际）",
      "barMaxOutput": "模型最大输出",
      "chipTrigger": "触发比例",
      "chipRetain": "保留",
      "chipSummaryLimit": "摘要上限",
      "chipSummaryModel": "摘要模型",
      "chipRetries": "过大重试 / 请求重试",
      "chipWindow": "窗口",
      "chipMaxOutput": "最大输出",
      "reset": "恢复默认",
      "discard": "放弃修改",
      "save": "保存设置",
      "saving": "保存中…",
      "saved": "设置已保存，下一步生效",
      "unsaved": "有未保存的修改",
      "validationTitle": "请先修正：",
      "saveFailed": "保存失败：{message}",
      "conflict": "保存被拒绝：配置可能已变化，或 Host 校验未通过；请检查后重试。",
      "cleanupTitle": "清理缓存",
      "cleanupDesc": "只删除本模式生成的工具输出日志，不动会话、设置和其他缓存。",
      "cleanupStats": "{files} 个文件 · {bytes}",
      "cleanupActive": "其中 {count} 个活动日志会跳过",
      "cleanupDirs": "日志目录：{dirs}",
      "cleanupButton": "清理缓存",
      "cleanupRefresh": "刷新",
      "cleanupWorking": "清理中…",
      "cleanupConfirmTitle": "清理工具输出日志",
      "cleanupConfirmBody": "将删除 {files} 个文件（{bytes}）。操作不可恢复。",
      "cleanupConfirmBodyActive": "将删除 {files} 个文件（{bytes}）；{count} 个正在写入的活动日志会跳过。操作不可恢复。",
      "cleanupModalScope": "不会删除会话、设置、skills 或其他插件缓存。",
      "cleanupConfirm": "确认清理",
      "cleanupCancel": "取消",
      "close": "关闭",
      "cleanupDone": "已清理 {files} 个文件，释放 {bytes}",
      "cleanupSkipped": "；跳过 {count} 个活动日志",
      "cleanupPartial": "；{count} 个文件未能删除",
      "cleanupError": "清理失败：{message}",
      "cleanupNoLogs": "没有可清理的日志",
      "modelCatalogError": "模型目录不可用：{message}",
      "stateError": "读取状态失败：{message}",
      "modelUnavailable": "模型不可用",
      "defaultsUnavailable": "无法读取官方压缩默认值：{message}",
      "defaultsUnavailableShort": "不可用",
      "helpLabel": "说明",
      "budgetLimit": "上限 {tokens} tokens",
    }

    const en = {
      "title": "Freehand-like mode",
      "loading": "Loading settings…",
      "unavailable": "This profile does not mount the Freehand-like settings row.",
      "readonly": "Settings are read-only in this deployment.",
      "sectionAuto": "Auto compaction",
      "autoLabel": "Enable auto compaction",
      "autoHint": "Off stops automatic pressure/model-switch compaction and overflow recovery; manual /compact still works.",
      "sectionMcp": "MCP tool access",
      "allowEagerLabel": "Allow eager servers",
      "allowEagerHint": "An eager server hands all its tools directly to the model as soon as it connects; the model can use them without loading anything. With this switch off, those tools are all blocked; with it on, they work as usual.",
      "allowOnDemandLabel": "Allow on-demand servers",
      "allowOnDemandHint": "An on-demand server gives the model a tool catalog and one loading entry; the model loads a tool only when it needs it. With this switch off, the loading entry is blocked and tools already loaded are also taken back; with it on, tools can be loaded on demand.",
      "sectionTrigger": "Trigger and retention",
      "previewTokens": "About {tokens} tokens to trigger compaction",
      "previewLoading": "Reading model window…",
      "previewUnavailable": "Window metadata unavailable",
      "previewNoRoom": "No room left for compaction",
      "previewModelUnavailable": "Model unavailable",
      "followCustom": "Follow custom",
      "thresholdRatio": "Trigger ratio (%)",
      "headroomTokens": "Safety headroom (tokens)",
      "retainRatio": "Verbatim retention ratio (%)",
      "retainTokens": "Fixed retention (tokens)",
      "maxTokens": "Summary output limit (tokens)",
      "sectionSummary": "Summary and retries",
      "summaryModel": "Summary model",
      "planRetries": "Compaction plan retries",
      "compactionRetries": "Result-too-large retries",
      "maxOverflowRetries": "Compaction request overflow retries",
      "sectionCustom": "Per-model overrides",
      "customHint": "Each model gets a compact scheme card; empty fields use the concrete values shown in the placeholders.",
      "addPolicy": "Add model override",
      "noPolicies": "No per-model overrides yet.",
      "policyScheme": "Compaction scheme",
      "chooseModel": "Choose a model…",
      "edit": "Edit",
      "collapse": "Collapse",
      "remove": "Remove",
      "policyModel": "Model",
      "budgetTitle": "Context budget",
      "budgetLegend": "Legend",
      "budgetLoading": "Reading model window…",
      "budgetNoInfo": "Choose a model to show the budget bars",
      "budgetNoWindow": "This model provides no window metadata, so ratios cannot be drawn",
      "budgetNoRoom": "Max output and safety headroom consume the whole window, leaving no room for compaction",
      "budgetGroupThreshold": "Compaction thresholds",
      "budgetGroupBehavior": "Compaction behavior",
      "retainWarning": "Verbatim retention {tokens} tokens is not below trigger {threshold} tokens",
      "barRetain": "Verbatim retention",
      "barHeadroom": "Safety headroom",
      "barSummaryLimit": "Summary output limit",
      "barRatioLine": "Trigger ratio line",
      "barThreshold": "Compaction trigger",
      "barActualSuffix": " (actual)",
      "barMaxOutput": "Max model output",
      "chipTrigger": "Trigger ratio",
      "chipRetain": "Retention",
      "chipSummaryLimit": "Summary cap",
      "chipSummaryModel": "Summary model",
      "chipRetries": "Too-large / Overflow retries",
      "chipWindow": "Window",
      "chipMaxOutput": "Max output",
      "reset": "Reset defaults",
      "discard": "Discard changes",
      "save": "Save settings",
      "saving": "Saving…",
      "saved": "Settings saved; effective from the next step",
      "unsaved": "Unsaved changes",
      "validationTitle": "Fix these first:",
      "saveFailed": "Save failed: {message}",
      "conflict": "Save refused: settings may have changed or Host validation rejected them; review and retry.",
      "cleanupTitle": "Clear cache",
      "cleanupDesc": "Deletes only this mode's tool-output logs; sessions, settings and other caches stay untouched.",
      "cleanupStats": "{files} files · {bytes}",
      "cleanupActive": "{count} active logs will be skipped",
      "cleanupDirs": "Log directory: {dirs}",
      "cleanupButton": "Clear cache",
      "cleanupRefresh": "Refresh",
      "cleanupWorking": "Clearing…",
      "cleanupConfirmTitle": "Clear tool-output logs",
      "cleanupConfirmBody": "{files} files ({bytes}) will be deleted. This cannot be undone.",
      "cleanupConfirmBodyActive": "{files} files ({bytes}) will be deleted; {count} active logs being written will be skipped. This cannot be undone.",
      "cleanupModalScope": "Sessions, settings, skills and other plugin caches are not touched.",
      "cleanupConfirm": "Clear now",
      "cleanupCancel": "Cancel",
      "close": "Close",
      "cleanupDone": "Cleared {files} files and freed {bytes}",
      "cleanupSkipped": "; skipped {count} active logs",
      "cleanupPartial": "; {count} files could not be removed",
      "cleanupError": "Cleanup failed: {message}",
      "cleanupNoLogs": "No logs to clear",
      "modelCatalogError": "Model catalog unavailable: {message}",
      "stateError": "Failed to load state: {message}",
      "modelUnavailable": "Model unavailable",
      "defaultsUnavailable": "Official compaction defaults unavailable: {message}",
      "defaultsUnavailableShort": "Unavailable",
      "helpLabel": "Help",
      "budgetLimit": "Limit {tokens} tokens",
    }

    const ja = {
      "title": "Freehand 風モード",
      "loading": "設定を読み込み中…",
      "unavailable": "このプロファイルには Freehand 風モードの設定行がありません。",
      "readonly": "このデプロイの設定は読み取り専用です。",
      "sectionAuto": "自動圧縮",
      "autoLabel": "自動圧縮を有効にする",
      "autoHint": "オフにすると、圧力による自動圧縮、モデル切替時の圧縮、上限超過時の復旧を行いません。手動の /compact は引き続き使用できます。",
      "sectionMcp": "MCP ツールの許可",
      "allowEagerLabel": "一括型（eager）を許可",
      "allowEagerHint": "一括型サーバーは接続するとすべてのツールをそのままモデルに渡し、読み込み不要で使えます。このスイッチをオフにするとそれらのツールはすべて遮断され、オンにすると通常どおり使えます。",
      "allowOnDemandLabel": "オンデマンド型（on-demand）を許可",
      "allowOnDemandHint": "オンデマンド型サーバーは通常、ツール一覧と読み込み口だけをモデルに渡し、使うツールをその都度読み込みます。このスイッチをオフにすると読み込み口が遮断され、すでに読み込まれたツールも取り戻されます。オンにするとオンデマンドで読み込めます。",
      "sectionTrigger": "トリガーと保持",
      "previewTokens": "約 {tokens} tokens で圧縮をトリガー",
      "previewLoading": "モデルウィンドウを読み込み中…",
      "previewUnavailable": "ウィンドウ情報を利用できません",
      "previewNoRoom": "容量不足のため圧縮できません",
      "previewModelUnavailable": "モデルを利用できません",
      "followCustom": "カスタム設定に従う",
      "thresholdRatio": "トリガー比率 (%)",
      "headroomTokens": "安全余量 (tokens)",
      "retainRatio": "原文保持比率 (%)",
      "retainTokens": "固定保持 (tokens)",
      "maxTokens": "要約出力上限 (tokens)",
      "sectionSummary": "要約と再試行",
      "summaryModel": "要約モデル",
      "planRetries": "圧縮計画の再試行回数",
      "compactionRetries": "圧縮結果過大の再試行回数",
      "maxOverflowRetries": "圧縮リクエスト上限超過の再試行回数",
      "sectionCustom": "モデル別カスタマイズ",
      "customHint": "モデルごとに圧縮設定カードを 1 枚用意します。空欄の値は上で入力した値、またはグレー表示の値を使用します。",
      "addPolicy": "モデル上書きを追加",
      "noPolicies": "モデル別の上書きはまだありません。",
      "policyScheme": "圧縮設定",
      "chooseModel": "モデルを選択…",
      "edit": "編集",
      "collapse": "閉じる",
      "remove": "削除",
      "policyModel": "モデル",
      "budgetTitle": "コンテキスト予算",
      "budgetLegend": "凡例",
      "budgetLoading": "モデルウィンドウを読み込み中…",
      "budgetNoInfo": "モデルを選択すると予算バーを表示します",
      "budgetNoWindow": "このモデルにはウィンドウ情報がないため、比率を表示できません",
      "budgetNoRoom": "最大出力と安全余量がウィンドウを埋め尽くし、圧縮の余地がありません",
      "budgetGroupThreshold": "圧縮しきい値",
      "budgetGroupBehavior": "圧縮動作",
      "retainWarning": "原文保持 {tokens} tokens がトリガー {threshold} tokens 未満ではありません",
      "barRetain": "原文保持",
      "barHeadroom": "安全余量",
      "barSummaryLimit": "要約出力上限",
      "barRatioLine": "トリガー比率ライン",
      "barThreshold": "圧縮トリガー",
      "barActualSuffix": "（実際）",
      "barMaxOutput": "モデル最大出力",
      "chipTrigger": "トリガー比率",
      "chipRetain": "保持",
      "chipSummaryLimit": "要約上限",
      "chipSummaryModel": "要約モデル",
      "chipRetries": "過大再試行 / リクエスト再試行",
      "chipWindow": "ウィンドウ",
      "chipMaxOutput": "最大出力",
      "reset": "デフォルトに戻す",
      "discard": "変更を破棄",
      "save": "設定を保存",
      "saving": "保存中…",
      "saved": "設定を保存しました。次のステップから有効です",
      "unsaved": "未保存の変更があります",
      "validationTitle": "先に修正してください：",
      "saveFailed": "保存に失敗しました：{message}",
      "conflict": "保存が拒否されました：設定が変更されたか、Host の検証に失敗しました。確認して再試行してください。",
      "cleanupTitle": "キャッシュを削除",
      "cleanupDesc": "このモードが生成したツール出力ログだけを削除し、セッション・設定・その他のキャッシュには触れません。",
      "cleanupStats": "{files} ファイル · {bytes}",
      "cleanupActive": "うち {count} 件のアクティブなログはスキップされます",
      "cleanupDirs": "ログディレクトリ：{dirs}",
      "cleanupButton": "キャッシュを削除",
      "cleanupRefresh": "更新",
      "cleanupWorking": "削除中…",
      "cleanupConfirmTitle": "ツール出力ログを削除",
      "cleanupConfirmBody": "{files} 個のファイル（{bytes}）を削除します。この操作は元に戻せません。",
      "cleanupConfirmBodyActive": "{files} 個のファイル（{bytes}）を削除します。書き込み中のアクティブなログ {count} 件はスキップされます。この操作は元に戻せません。",
      "cleanupModalScope": "セッション、設定、skills、その他のプラグインキャッシュは削除しません。",
      "cleanupConfirm": "削除する",
      "cleanupCancel": "キャンセル",
      "close": "閉じる",
      "cleanupDone": "{files} 個のファイルを削除し、{bytes} を解放しました",
      "cleanupSkipped": "／アクティブなログ {count} 件をスキップ",
      "cleanupPartial": "／{count} 個のファイルを削除できませんでした",
      "cleanupError": "削除に失敗しました：{message}",
      "cleanupNoLogs": "削除できるログはありません",
      "modelCatalogError": "モデルカタログを利用できません：{message}",
      "stateError": "状態の読み込みに失敗しました：{message}",
      "modelUnavailable": "モデルを利用できません",
      "defaultsUnavailable": "公式の圧縮デフォルト値を読み込めません：{message}",
      "defaultsUnavailableShort": "利用不可",
      "helpLabel": "説明",
      "budgetLimit": "上限 {tokens} tokens",
    }

    const de = {
      "title": "Freehand-like-Modus",
      "loading": "Einstellungen werden geladen…",
      "unavailable": "Dieses Profil stellt die Freehand-like-Einstellungszeile nicht bereit.",
      "readonly": "Die Einstellungen sind in dieser Bereitstellung schreibgeschützt.",
      "sectionAuto": "Automatische Kompression",
      "autoLabel": "Automatische Kompression aktivieren",
      "autoHint": "Ausgeschaltet entfallen automatische Druckkompression, Modellwechsel-Kompression und Überlaufwiederherstellung; manuelles /compact bleibt verfügbar.",
      "sectionMcp": "MCP-Werkzeugfreigabe",
      "allowEagerLabel": "Eager-Server freigeben",
      "allowEagerHint": "Ein Eager-Server übergibt beim Verbinden sofort alle seine Werkzeuge an das Modell; es kann sie ohne Laden nutzen. Ausgeschaltet werden diese Werkzeuge blockiert; eingeschaltet funktionieren sie wie gewohnt.",
      "allowOnDemandLabel": "On-Demand-Server freigeben",
      "allowOnDemandHint": "Ein On-Demand-Server gibt dem Modell nur einen Werkzeugkatalog und einen Ladezugang; es lädt ein Werkzeug erst bei Bedarf. Ausgeschaltet wird der Ladezugang blockiert und bereits geladene Werkzeuge zurückgenommen; eingeschaltet lassen sie sich bei Bedarf laden.",
      "sectionTrigger": "Auslöser und Aufbewahrung",
      "previewTokens": "Etwa {tokens} tokens bis zur Kompression",
      "previewLoading": "Modellfenster wird gelesen…",
      "previewUnavailable": "Fensterinformationen nicht verfügbar",
      "previewNoRoom": "Kein Platz für Kompression",
      "previewModelUnavailable": "Modell nicht verfügbar",
      "followCustom": "Benutzerdefiniert folgen",
      "thresholdRatio": "Auslöseanteil (%)",
      "headroomTokens": "Sicherheitsreserve (tokens)",
      "retainRatio": "Anteil unveränderter Inhalte (%)",
      "retainTokens": "Feste Aufbewahrung (tokens)",
      "maxTokens": "Obergrenze für Zusammenfassung (tokens)",
      "sectionSummary": "Zusammenfassung und Wiederholungen",
      "summaryModel": "Zusammenfassungsmodell",
      "planRetries": "Wiederholungen für Kompressionsplan",
      "compactionRetries": "Wiederholungen bei zu großem Ergebnis",
      "maxOverflowRetries": "Wiederholungen bei Überschreitung der Kompressionsanfrage",
      "sectionCustom": "Modellspezifische Überschreibungen",
      "customHint": "Jedes Modell erhält eine Kompressionskarte; leere Felder verwenden die oben eingetragenen oder grau angezeigten Werte.",
      "addPolicy": "Modellüberschreibung hinzufügen",
      "noPolicies": "Noch keine modellspezifischen Überschreibungen.",
      "policyScheme": "Kompressionsschema",
      "chooseModel": "Modell auswählen…",
      "edit": "Bearbeiten",
      "collapse": "Einklappen",
      "remove": "Entfernen",
      "policyModel": "Modell",
      "budgetTitle": "Kontextbudget",
      "budgetLegend": "Legende",
      "budgetLoading": "Modellfenster wird gelesen…",
      "budgetNoInfo": "Modell auswählen, um die Budgetbalken anzuzeigen",
      "budgetNoWindow": "Dieses Modell liefert keine Fensterinformationen, daher sind keine Anteile darstellbar",
      "budgetNoRoom": "Maximale Ausgabe und Sicherheitsreserve füllen das Fenster, kein Platz für Kompression",
      "budgetGroupThreshold": "Kompressionsschwellen",
      "budgetGroupBehavior": "Kompressionsverhalten",
      "retainWarning": "Aufbewahrung {tokens} tokens ist nicht kleiner als der Auslöser {threshold} tokens",
      "barRetain": "Aufbewahrung",
      "barHeadroom": "Sicherheitsreserve",
      "barSummaryLimit": "Obergrenze Zusammenfassung",
      "barRatioLine": "Auslöseanteil-Linie",
      "barThreshold": "Kompressionsauslöser",
      "barActualSuffix": " (tatsächlich)",
      "barMaxOutput": "Maximale Modellausgabe",
      "chipTrigger": "Auslöseanteil",
      "chipRetain": "Aufbewahrung",
      "chipSummaryLimit": "Zusammenfassungslimit",
      "chipSummaryModel": "Zusammenfassungsmodell",
      "chipRetries": "Zu groß / Anfrage-Überlauf",
      "chipWindow": "Fenster",
      "chipMaxOutput": "Maximale Ausgabe",
      "reset": "Standard wiederherstellen",
      "discard": "Änderungen verwerfen",
      "save": "Einstellungen speichern",
      "saving": "Speichern…",
      "saved": "Einstellungen gespeichert; ab dem nächsten Schritt wirksam",
      "unsaved": "Nicht gespeicherte Änderungen",
      "validationTitle": "Bitte zuerst beheben:",
      "saveFailed": "Speichern fehlgeschlagen: {message}",
      "conflict": "Speichern abgelehnt: Einstellungen wurden möglicherweise geändert oder die Host-Prüfung schlug fehl; prüfen und erneut versuchen.",
      "cleanupTitle": "Cache leeren",
      "cleanupDesc": "Löscht nur die Tool-Ausgabelogs dieses Modus; Sitzungen, Einstellungen und andere Caches bleiben unberührt.",
      "cleanupStats": "{files} Dateien · {bytes}",
      "cleanupActive": "Davon werden {count} aktive Logs übersprungen",
      "cleanupDirs": "Log-Verzeichnis: {dirs}",
      "cleanupButton": "Cache leeren",
      "cleanupRefresh": "Aktualisieren",
      "cleanupWorking": "Wird geleert…",
      "cleanupConfirmTitle": "Tool-Ausgabelogs löschen",
      "cleanupConfirmBody": "{files} Dateien ({bytes}) werden gelöscht. Dies kann nicht rückgängig gemacht werden.",
      "cleanupConfirmBodyActive": "{files} Dateien ({bytes}) werden gelöscht; {count} aktive, gerade geschriebene Logs werden übersprungen. Dies kann nicht rückgängig gemacht werden.",
      "cleanupModalScope": "Sitzungen, Einstellungen, skills und andere Plugin-Caches werden nicht gelöscht.",
      "cleanupConfirm": "Jetzt leeren",
      "cleanupCancel": "Abbrechen",
      "close": "Schließen",
      "cleanupDone": "{files} Dateien gelöscht und {bytes} freigegeben",
      "cleanupSkipped": "; {count} aktive Logs übersprungen",
      "cleanupPartial": "; {count} Dateien konnten nicht entfernt werden",
      "cleanupError": "Leeren fehlgeschlagen: {message}",
      "cleanupNoLogs": "Keine Logs zum Leeren",
      "modelCatalogError": "Modellkatalog nicht verfügbar: {message}",
      "stateError": "Status konnte nicht geladen werden: {message}",
      "modelUnavailable": "Modell nicht verfügbar",
      "defaultsUnavailable": "Offizielle Kompressionsstandardwerte nicht verfügbar: {message}",
      "defaultsUnavailableShort": "Nicht verfügbar",
      "helpLabel": "Hilfe",
      "budgetLimit": "Limit {tokens} tokens",
    }

    const fr = {
      "title": "Mode Freehand-like",
      "loading": "Chargement des paramètres…",
      "unavailable": "Ce profil ne fournit pas la ligne de paramètres Freehand-like.",
      "readonly": "Les paramètres sont en lecture seule dans ce déploiement.",
      "sectionAuto": "Compression automatique",
      "autoLabel": "Activer la compression automatique",
      "autoHint": "Désactivé, plus de compression automatique sur pression, de changement de modèle ni de récupération de dépassement ; /compact manuel reste disponible.",
      "sectionMcp": "Accès aux outils MCP",
      "allowEagerLabel": "Autoriser les serveurs eager",
      "allowEagerHint": "Un serveur eager remet tous ses outils directement au modèle dès la connexion ; le modèle peut les utiliser sans rien charger. Éteint, ces outils sont bloqués ; allumé, ils fonctionnent normalement.",
      "allowOnDemandLabel": "Autoriser les serveurs on-demand",
      "allowOnDemandHint": "Un serveur on-demand ne donne au modèle qu'un catalogue d'outils et un point d'entrée de chargement ; le modèle charge un outil seulement quand il en a besoin. Éteint, le point d'entrée est bloqué et les outils déjà chargés sont aussi retirés ; allumé, les outils peuvent être chargés à la demande.",
      "sectionTrigger": "Déclenchement et rétention",
      "previewTokens": "Environ {tokens} tokens avant compression",
      "previewLoading": "Lecture de la fenêtre du modèle…",
      "previewUnavailable": "Informations de fenêtre indisponibles",
      "previewNoRoom": "Espace insuffisant pour compresser",
      "previewModelUnavailable": "Modèle indisponible",
      "followCustom": "Suivre la personnalisation",
      "thresholdRatio": "Ratio de déclenchement (%)",
      "headroomTokens": "Marge de sécurité (tokens)",
      "retainRatio": "Ratio de rétention du texte (%)",
      "retainTokens": "Rétention fixe (tokens)",
      "maxTokens": "Limite de sortie du résumé (tokens)",
      "sectionSummary": "Résumé et nouvelles tentatives",
      "summaryModel": "Modèle de résumé",
      "planRetries": "Tentatives du plan de compaction",
      "compactionRetries": "Tentatives si le résultat est trop volumineux",
      "maxOverflowRetries": "Tentatives en cas de dépassement de la requête de compaction",
      "sectionCustom": "Personnalisation par modèle",
      "customHint": "Chaque modèle a sa carte de compression ; les champs vides utilisent les valeurs saisies ci-dessus ou affichées en gris.",
      "addPolicy": "Ajouter une personnalisation de modèle",
      "noPolicies": "Aucune personnalisation par modèle pour l’instant.",
      "policyScheme": "Schéma de compression",
      "chooseModel": "Choisir un modèle…",
      "edit": "Modifier",
      "collapse": "Réduire",
      "remove": "Supprimer",
      "policyModel": "Modèle",
      "budgetTitle": "Budget de contexte",
      "budgetLegend": "Légende",
      "budgetLoading": "Lecture de la fenêtre du modèle…",
      "budgetNoInfo": "Choisissez un modèle pour afficher les barres de budget",
      "budgetNoWindow": "Ce modèle ne fournit pas d’informations de fenêtre, impossible d’afficher les proportions",
      "budgetNoRoom": "La sortie max et la marge de sécurité remplissent la fenêtre, aucune place pour compresser",
      "budgetGroupThreshold": "Seuils de compression",
      "budgetGroupBehavior": "Comportement de compression",
      "retainWarning": "La rétention {tokens} tokens n’est pas inférieure au déclencheur {threshold} tokens",
      "barRetain": "Rétention du texte",
      "barHeadroom": "Marge de sécurité",
      "barSummaryLimit": "Limite de sortie du résumé",
      "barRatioLine": "Ligne de ratio de déclenchement",
      "barThreshold": "Déclencheur de compression",
      "barActualSuffix": " (réel)",
      "barMaxOutput": "Sortie max du modèle",
      "chipTrigger": "Ratio de déclenchement",
      "chipRetain": "Rétention",
      "chipSummaryLimit": "Limite du résumé",
      "chipSummaryModel": "Modèle de résumé",
      "chipRetries": "Trop volumineux / Dépassement",
      "chipWindow": "Fenêtre",
      "chipMaxOutput": "Sortie max",
      "reset": "Rétablir les valeurs par défaut",
      "discard": "Abandonner les modifications",
      "save": "Enregistrer les paramètres",
      "saving": "Enregistrement…",
      "saved": "Paramètres enregistrés ; effectifs à partir de la prochaine étape",
      "unsaved": "Modifications non enregistrées",
      "validationTitle": "Corrigez d’abord :",
      "saveFailed": "Échec de l’enregistrement : {message}",
      "conflict": "Enregistrement refusé : les paramètres ont peut-être changé ou la validation de l’hôte a échoué ; vérifiez et réessayez.",
      "cleanupTitle": "Vider le cache",
      "cleanupDesc": "Supprime uniquement les journaux de sortie d’outils de ce mode ; sessions, paramètres et autres caches ne sont pas touchés.",
      "cleanupStats": "{files} fichiers · {bytes}",
      "cleanupActive": "{count} journaux actifs seront ignorés",
      "cleanupDirs": "Répertoire des journaux : {dirs}",
      "cleanupButton": "Vider le cache",
      "cleanupRefresh": "Actualiser",
      "cleanupWorking": "Nettoyage…",
      "cleanupConfirmTitle": "Supprimer les journaux de sortie d’outils",
      "cleanupConfirmBody": "{files} fichiers ({bytes}) seront supprimés. Action irréversible.",
      "cleanupConfirmBodyActive": "{files} fichiers ({bytes}) seront supprimés ; {count} journaux actifs en cours d’écriture seront ignorés. Action irréversible.",
      "cleanupModalScope": "Les sessions, paramètres, skills et autres caches de plugins ne sont pas supprimés.",
      "cleanupConfirm": "Vider maintenant",
      "cleanupCancel": "Annuler",
      "close": "Fermer",
      "cleanupDone": "{files} fichiers supprimés et {bytes} libérés",
      "cleanupSkipped": " ; {count} journaux actifs ignorés",
      "cleanupPartial": " ; {count} fichiers n’ont pas pu être supprimés",
      "cleanupError": "Échec du nettoyage : {message}",
      "cleanupNoLogs": "Aucun journal à supprimer",
      "modelCatalogError": "Catalogue de modèles indisponible : {message}",
      "stateError": "Échec du chargement de l’état : {message}",
      "modelUnavailable": "Modèle indisponible",
      "defaultsUnavailable": "Valeurs par défaut officielles de compression indisponibles : {message}",
      "defaultsUnavailableShort": "Indisponible",
      "helpLabel": "Aide",
      "budgetLimit": "Limite {tokens} tokens",
    }

    const es = {
      "title": "Modo Freehand-like",
      "loading": "Cargando ajustes…",
      "unavailable": "Este perfil no proporciona la fila de ajustes de Freehand-like.",
      "readonly": "Los ajustes son de solo lectura en esta implementación.",
      "sectionAuto": "Compresión automática",
      "autoLabel": "Activar compresión automática",
      "autoHint": "Desactivado, no se hace compresión automática por presión, cambio de modelo ni recuperación por desbordamiento; /compact manual sigue disponible.",
      "sectionMcp": "Acceso a herramientas MCP",
      "allowEagerLabel": "Permitir servidores eager",
      "allowEagerHint": "Un servidor eager entrega todas sus herramientas directamente al modelo en cuanto se conecta; el modelo puede usarlas sin cargarlas. Apagado, esas herramientas se bloquean todas; encendido, funcionan con normalidad.",
      "allowOnDemandLabel": "Permitir servidores on-demand",
      "allowOnDemandHint": "Un servidor on-demand solo da al modelo un catálogo de herramientas y una entrada de carga; el modelo carga cada herramienta cuando la necesita. Apagado, la entrada se bloquea y las herramientas ya cargadas también se retiran; encendido, se pueden cargar a demanda.",
      "sectionTrigger": "Disparo y retención",
      "previewTokens": "Aproximadamente {tokens} tokens para activar la compresión",
      "previewLoading": "Leyendo ventana del modelo…",
      "previewUnavailable": "Información de ventana no disponible",
      "previewNoRoom": "No queda espacio para comprimir",
      "previewModelUnavailable": "Modelo no disponible",
      "followCustom": "Seguir personalizado",
      "thresholdRatio": "Proporción de disparo (%)",
      "headroomTokens": "Margen de seguridad (tokens)",
      "retainRatio": "Proporción de retención literal (%)",
      "retainTokens": "Retención fija (tokens)",
      "maxTokens": "Límite de salida del resumen (tokens)",
      "sectionSummary": "Resumen y reintentos",
      "summaryModel": "Modelo de resumen",
      "planRetries": "Reintentos del plan de compactación",
      "compactionRetries": "Reintentos por resultado demasiado grande",
      "maxOverflowRetries": "Reintentos por desbordamiento de la solicitud de compactación",
      "sectionCustom": "Personalización por modelo",
      "customHint": "Cada modelo tiene una tarjeta de compresión; los campos vacíos usan los valores indicados arriba o en gris.",
      "addPolicy": "Añadir anulación de modelo",
      "noPolicies": "Aún no hay anulaciones por modelo.",
      "policyScheme": "Esquema de compresión",
      "chooseModel": "Elegir un modelo…",
      "edit": "Editar",
      "collapse": "Contraer",
      "remove": "Eliminar",
      "policyModel": "Modelo",
      "budgetTitle": "Presupuesto de contexto",
      "budgetLegend": "Leyenda",
      "budgetLoading": "Leyendo ventana del modelo…",
      "budgetNoInfo": "Elige un modelo para mostrar las barras de presupuesto",
      "budgetNoWindow": "Este modelo no proporciona información de ventana, no se pueden dibujar proporciones",
      "budgetNoRoom": "La salida máxima y el margen de seguridad llenan la ventana, no hay espacio para comprimir",
      "budgetGroupThreshold": "Umbrales de compresión",
      "budgetGroupBehavior": "Comportamiento de compresión",
      "retainWarning": "La retención {tokens} tokens no es menor que el disparo {threshold} tokens",
      "barRetain": "Retención literal",
      "barHeadroom": "Margen de seguridad",
      "barSummaryLimit": "Límite de salida del resumen",
      "barRatioLine": "Línea de proporción de disparo",
      "barThreshold": "Disparador de compresión",
      "barActualSuffix": " (real)",
      "barMaxOutput": "Salida máxima del modelo",
      "chipTrigger": "Proporción de disparo",
      "chipRetain": "Retención",
      "chipSummaryLimit": "Límite del resumen",
      "chipSummaryModel": "Modelo de resumen",
      "chipRetries": "Demasiado grande / Desbordamiento",
      "chipWindow": "Ventana",
      "chipMaxOutput": "Salida máxima",
      "reset": "Restablecer valores predeterminados",
      "discard": "Descartar cambios",
      "save": "Guardar ajustes",
      "saving": "Guardando…",
      "saved": "Ajustes guardados; se aplican desde el siguiente paso",
      "unsaved": "Cambios sin guardar",
      "validationTitle": "Corrige primero:",
      "saveFailed": "Error al guardar: {message}",
      "conflict": "Guardado rechazado: los ajustes pueden haber cambiado o la validación del host falló; revisa e inténtalo de nuevo.",
      "cleanupTitle": "Limpiar caché",
      "cleanupDesc": "Solo elimina los registros de salida de herramientas de este modo; sesiones, ajustes y otras cachés no se tocan.",
      "cleanupStats": "{files} archivos · {bytes}",
      "cleanupActive": "Se omitirán {count} registros activos",
      "cleanupDirs": "Directorio de registros: {dirs}",
      "cleanupButton": "Limpiar caché",
      "cleanupRefresh": "Actualizar",
      "cleanupWorking": "Limpiando…",
      "cleanupConfirmTitle": "Eliminar registros de salida de herramientas",
      "cleanupConfirmBody": "Se eliminarán {files} archivos ({bytes}). Esta acción no se puede deshacer.",
      "cleanupConfirmBodyActive": "Se eliminarán {files} archivos ({bytes}); se omitirán {count} registros activos en escritura. Esta acción no se puede deshacer.",
      "cleanupModalScope": "No se eliminan sesiones, ajustes, skills ni otras cachés de plugins.",
      "cleanupConfirm": "Limpiar ahora",
      "cleanupCancel": "Cancelar",
      "close": "Cerrar",
      "cleanupDone": "Se eliminaron {files} archivos y se liberaron {bytes}",
      "cleanupSkipped": "; se omitieron {count} registros activos",
      "cleanupPartial": "; no se pudieron eliminar {count} archivos",
      "cleanupError": "Error al limpiar: {message}",
      "cleanupNoLogs": "No hay registros para limpiar",
      "modelCatalogError": "Catálogo de modelos no disponible: {message}",
      "stateError": "Error al cargar el estado: {message}",
      "modelUnavailable": "Modelo no disponible",
      "defaultsUnavailable": "Valores predeterminados oficiales de compresión no disponibles: {message}",
      "defaultsUnavailableShort": "No disponible",
      "helpLabel": "Ayuda",
      "budgetLimit": "Límite {tokens} tokens",
    }

    const pt = {
      "title": "Modo Freehand-like",
      "loading": "Carregando configurações…",
      "unavailable": "Este perfil não fornece a linha de configurações do Freehand-like.",
      "readonly": "As configurações são somente leitura nesta implantação.",
      "sectionAuto": "Compactação automática",
      "autoLabel": "Ativar compactação automática",
      "autoHint": "Desativado, não faz compactação automática por pressão, troca de modelo nem recuperação de estouro; /compact manual continua disponível.",
      "sectionMcp": "Acesso a ferramentas MCP",
      "allowEagerLabel": "Permitir servidores eager",
      "allowEagerHint": "Um servidor eager entrega todas as suas ferramentas diretamente ao modelo assim que conecta; o modelo pode usá-las sem carregar nada. Desligado, essas ferramentas são todas bloqueadas; ligado, funcionam normalmente.",
      "allowOnDemandLabel": "Permitir servidores on-demand",
      "allowOnDemandHint": "Um servidor on-demand só dá ao modelo um catálogo de ferramentas e uma entrada de carregamento; o modelo carrega cada ferramenta quando precisa. Desligado, a entrada é bloqueada e as ferramentas já carregadas também são recolhidas; ligado, podem ser carregadas sob demanda.",
      "sectionTrigger": "Gatilho e retenção",
      "previewTokens": "Cerca de {tokens} tokens para acionar a compactação",
      "previewLoading": "Lendo janela do modelo…",
      "previewUnavailable": "Informações da janela indisponíveis",
      "previewNoRoom": "Sem espaço para compactar",
      "previewModelUnavailable": "Modelo indisponível",
      "followCustom": "Seguir personalizado",
      "thresholdRatio": "Proporção de gatilho (%)",
      "headroomTokens": "Margem de segurança (tokens)",
      "retainRatio": "Proporção de retenção literal (%)",
      "retainTokens": "Retenção fixa (tokens)",
      "maxTokens": "Limite de saída do resumo (tokens)",
      "sectionSummary": "Resumo e novas tentativas",
      "summaryModel": "Modelo de resumo",
      "planRetries": "Novas tentativas do plano de compactação",
      "compactionRetries": "Novas tentativas por resultado grande demais",
      "maxOverflowRetries": "Novas tentativas por estouro da solicitação de compactação",
      "sectionCustom": "Personalização por modelo",
      "customHint": "Cada modelo tem um cartão de compactação; campos vazios usam os valores preenchidos acima ou exibidos em cinza.",
      "addPolicy": "Adicionar substituição de modelo",
      "noPolicies": "Ainda não há substituições por modelo.",
      "policyScheme": "Esquema de compactação",
      "chooseModel": "Escolher um modelo…",
      "edit": "Editar",
      "collapse": "Recolher",
      "remove": "Remover",
      "policyModel": "Modelo",
      "budgetTitle": "Orçamento de contexto",
      "budgetLegend": "Legenda",
      "budgetLoading": "Lendo janela do modelo…",
      "budgetNoInfo": "Escolha um modelo para exibir as barras de orçamento",
      "budgetNoWindow": "Este modelo não fornece informações da janela, não é possível desenhar proporções",
      "budgetNoRoom": "A saída máxima e a margem de segurança ocupam a janela, sem espaço para compactar",
      "budgetGroupThreshold": "Limites de compactação",
      "budgetGroupBehavior": "Comportamento de compactação",
      "retainWarning": "A retenção {tokens} tokens não é menor que o gatilho {threshold} tokens",
      "barRetain": "Retenção literal",
      "barHeadroom": "Margem de segurança",
      "barSummaryLimit": "Limite de saída do resumo",
      "barRatioLine": "Linha de proporção de gatilho",
      "barThreshold": "Gatilho de compactação",
      "barActualSuffix": " (real)",
      "barMaxOutput": "Saída máxima do modelo",
      "chipTrigger": "Proporção de gatilho",
      "chipRetain": "Retenção",
      "chipSummaryLimit": "Limite do resumo",
      "chipSummaryModel": "Modelo de resumo",
      "chipRetries": "Grande demais / Estouro",
      "chipWindow": "Janela",
      "chipMaxOutput": "Saída máxima",
      "reset": "Restaurar padrões",
      "discard": "Descartar alterações",
      "save": "Salvar configurações",
      "saving": "Salvando…",
      "saved": "Configurações salvas; valem a partir do próximo passo",
      "unsaved": "Alterações não salvas",
      "validationTitle": "Corrija primeiro:",
      "saveFailed": "Falha ao salvar: {message}",
      "conflict": "Gravação recusada: as configurações podem ter mudado ou a validação do host falhou; verifique e tente novamente.",
      "cleanupTitle": "Limpar cache",
      "cleanupDesc": "Exclui apenas os logs de saída de ferramentas deste modo; sessões, configurações e outros caches não são tocados.",
      "cleanupStats": "{files} arquivos · {bytes}",
      "cleanupActive": "{count} logs ativos serão ignorados",
      "cleanupDirs": "Diretório de logs: {dirs}",
      "cleanupButton": "Limpar cache",
      "cleanupRefresh": "Atualizar",
      "cleanupWorking": "Limpando…",
      "cleanupConfirmTitle": "Excluir logs de saída de ferramentas",
      "cleanupConfirmBody": "{files} arquivos ({bytes}) serão excluídos. Esta ação não pode ser desfeita.",
      "cleanupConfirmBodyActive": "{files} arquivos ({bytes}) serão excluídos; {count} logs ativos em gravação serão ignorados. Esta ação não pode ser desfeita.",
      "cleanupModalScope": "Sessões, configurações, skills e outros caches de plugins não são excluídos.",
      "cleanupConfirm": "Limpar agora",
      "cleanupCancel": "Cancelar",
      "close": "Fechar",
      "cleanupDone": "{files} arquivos excluídos e {bytes} liberados",
      "cleanupSkipped": "; {count} logs ativos ignorados",
      "cleanupPartial": "; {count} arquivos não puderam ser removidos",
      "cleanupError": "Falha na limpeza: {message}",
      "cleanupNoLogs": "Não há logs para limpar",
      "modelCatalogError": "Catálogo de modelos indisponível: {message}",
      "stateError": "Falha ao carregar o estado: {message}",
      "modelUnavailable": "Modelo indisponível",
      "defaultsUnavailable": "Padrões oficiais de compactação indisponíveis: {message}",
      "defaultsUnavailableShort": "Indisponível",
      "helpLabel": "Ajuda",
      "budgetLimit": "Limite {tokens} tokens",
    }

    const ru = {
      "title": "Режим Freehand-like",
      "loading": "Загрузка настроек…",
      "unavailable": "В этом профиле нет строки настроек Freehand-like.",
      "readonly": "Настройки в этом развёртывании доступны только для чтения.",
      "sectionAuto": "Автосжатие",
      "autoLabel": "Включить автосжатие",
      "autoHint": "При выключении отключаются автосжатие по давлению, при смене модели и восстановление при переполнении; ручной /compact остаётся доступен.",
      "sectionMcp": "Доступ к инструментам MCP",
      "allowEagerLabel": "Разрешить серверы eager",
      "allowEagerHint": "Eager-сервер сразу после подключения передаёт модели все свои инструменты; модель может ими пользоваться без загрузки. Выключено — все эти инструменты блокируются; включено — работают как обычно.",
      "allowOnDemandLabel": "Разрешить серверы on-demand",
      "allowOnDemandHint": "On-demand-сервер обычно даёт модели каталог инструментов и одну точку загрузки; модель загружает инструмент, когда он нужен. Выключено — точка загрузки блокируется, а уже загруженные инструменты тоже отбираются; включено — инструменты можно загружать по требованию.",
      "sectionTrigger": "Триггер и удержание",
      "previewTokens": "Примерно {tokens} tokens до сжатия",
      "previewLoading": "Чтение окна модели…",
      "previewUnavailable": "Данные окна недоступны",
      "previewNoRoom": "Недостаточно места для сжатия",
      "previewModelUnavailable": "Модель недоступна",
      "followCustom": "Следовать настройкам модели",
      "thresholdRatio": "Доля срабатывания (%)",
      "headroomTokens": "Запас безопасности (tokens)",
      "retainRatio": "Доля сохранённого текста (%)",
      "retainTokens": "Фиксированное удержание (tokens)",
      "maxTokens": "Лимит вывода сводки (tokens)",
      "sectionSummary": "Сводка и повторы",
      "summaryModel": "Модель для сводки",
      "planRetries": "Повторы плана сжатия",
      "compactionRetries": "Повторы при слишком большом результате",
      "maxOverflowRetries": "Повторы при переполнении запроса сжатия",
      "sectionCustom": "Настройки по моделям",
      "customHint": "Для каждой модели своя карточка сжатия; пустые поля берут значения, указанные выше или серым.",
      "addPolicy": "Добавить переопределение модели",
      "noPolicies": "Переопределений для моделей пока нет.",
      "policyScheme": "Схема сжатия",
      "chooseModel": "Выбрать модель…",
      "edit": "Изменить",
      "collapse": "Свернуть",
      "remove": "Удалить",
      "policyModel": "Модель",
      "budgetTitle": "Бюджет контекста",
      "budgetLegend": "Легенда",
      "budgetLoading": "Чтение окна модели…",
      "budgetNoInfo": "Выберите модель, чтобы показать полосы бюджета",
      "budgetNoWindow": "Для этой модели нет данных окна, поэтому пропорции недоступны",
      "budgetNoRoom": "Максимальный вывод и запас безопасности заполнили окно, места для сжатия нет",
      "budgetGroupThreshold": "Пороги сжатия",
      "budgetGroupBehavior": "Поведение сжатия",
      "retainWarning": "Удержание {tokens} tokens не меньше триггера {threshold} tokens",
      "barRetain": "Сохранённый текст",
      "barHeadroom": "Запас безопасности",
      "barSummaryLimit": "Лимит вывода сводки",
      "barRatioLine": "Линия доли срабатывания",
      "barThreshold": "Триггер сжатия",
      "barActualSuffix": " (фактически)",
      "barMaxOutput": "Макс. вывод модели",
      "chipTrigger": "Доля срабатывания",
      "chipRetain": "Удержание",
      "chipSummaryLimit": "Лимит сводки",
      "chipSummaryModel": "Модель сводки",
      "chipRetries": "Слишком большой / Переполнение",
      "chipWindow": "Окно",
      "chipMaxOutput": "Макс. вывод",
      "reset": "Сбросить настройки",
      "discard": "Отменить изменения",
      "save": "Сохранить настройки",
      "saving": "Сохранение…",
      "saved": "Настройки сохранены; вступят в силу со следующего шага",
      "unsaved": "Есть несохранённые изменения",
      "validationTitle": "Сначала исправьте:",
      "saveFailed": "Не удалось сохранить: {message}",
      "conflict": "Сохранение отклонено: настройки могли измениться или проверка Host не прошла; проверьте и повторите.",
      "cleanupTitle": "Очистить кеш",
      "cleanupDesc": "Удаляет только логи вывода инструментов этого режима; сессии, настройки и другие кеши не затрагиваются.",
      "cleanupStats": "{files} файлов · {bytes}",
      "cleanupActive": "{count} активных логов будут пропущены",
      "cleanupDirs": "Каталог логов: {dirs}",
      "cleanupButton": "Очистить кеш",
      "cleanupRefresh": "Обновить",
      "cleanupWorking": "Очистка…",
      "cleanupConfirmTitle": "Удалить логи вывода инструментов",
      "cleanupConfirmBody": "Будут удалены {files} файлов ({bytes}). Действие необратимо.",
      "cleanupConfirmBodyActive": "Будут удалены {files} файлов ({bytes}); {count} активных записываемых логов будут пропущены. Действие необратимо.",
      "cleanupModalScope": "Сессии, настройки, skills и другие кеши плагинов не удаляются.",
      "cleanupConfirm": "Очистить",
      "cleanupCancel": "Отмена",
      "close": "Закрыть",
      "cleanupDone": "Удалено {files} файлов, освобождено {bytes}",
      "cleanupSkipped": "; пропущено {count} активных логов",
      "cleanupPartial": "; не удалось удалить {count} файлов",
      "cleanupError": "Ошибка очистки: {message}",
      "cleanupNoLogs": "Нет логов для очистки",
      "modelCatalogError": "Каталог моделей недоступен: {message}",
      "stateError": "Не удалось загрузить состояние: {message}",
      "modelUnavailable": "Модель недоступна",
      "defaultsUnavailable": "Официальные значения сжатия по умолчанию недоступны: {message}",
      "defaultsUnavailableShort": "Недоступно",
      "helpLabel": "Справка",
      "budgetLimit": "Лимит {tokens} tokens",
    }

    const CSS = `
.fh-settings {
  --fh-retain: #10b981;
  --fh-headroom: #8b5cf6;
  --fh-summary: #06b6d4;
  --fh-max-output: #3b82f6;
  --fh-ratio: #f97316;
  --fh-threshold: #ef4444;
  --fh-warn: var(--dsw-alias-state-warn-primary, #b45309);
  --fh-border: var(--dsw-alias-border-l3, rgba(127,127,127,0.28));
  --fh-border-soft: var(--dsw-alias-border-l4, rgba(127,127,127,0.18));
  --fh-text: var(--dsw-alias-label-primary, #1f2329);
  --fh-text-2: var(--dsw-alias-label-secondary, #61666b);
  --fh-text-3: var(--dsw-alias-label-tertiary, #8b9097);
  --fh-bg: var(--dsw-alias-bg-layer-1, transparent);
  --fh-bg-2: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1, #fff));
  --fh-hover: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,0.09));
  --fh-radius: var(--dsw-radius-md, 8px);
  --fh-radius-panel: var(--dsw-radius-panel, 12px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 980px;
  box-sizing: border-box;
  color: var(--fh-text);
  font-size: 13px;
  line-height: 18px;
}
.fh-settings *, .fh-settings *::before, .fh-settings *::after { box-sizing: border-box; }
.fh-header { display: flex; flex-direction: column; gap: 2px; }
.fh-title { margin: 0; font-size: 18px; line-height: 26px; font-weight: 600; }
.fh-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 16px;
  border: 0.5px solid var(--fh-border);
  border-radius: var(--fh-radius-panel);
  background: var(--fh-bg);
}
.fh-section { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
.fh-section + .fh-section { padding-top: 14px; border-top: 0.5px solid var(--fh-border-soft); }
.fh-section-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.fh-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.fh-help { position: relative; display: inline-flex; flex: none; }
.fh-help-btn { width: 18px; height: 18px; padding: 0; border: 0.5px solid var(--fh-border, rgba(127,127,127,0.28)); border-radius: 50%; background: transparent; color: var(--fh-text-2, var(--dsw-alias-label-secondary, #61666b)); font: inherit; font-size: 11px; line-height: 16px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.fh-help-btn:hover { background: var(--fh-hover, rgba(127,127,127,0.09)); }
.fh-help-bubble { position: absolute; z-index: 30; top: calc(100% + 6px); left: 0; width: min(280px, calc(100vw - 48px)); padding: 8px 10px; border: 0.5px solid var(--fh-border, rgba(127,127,127,0.28)); border-radius: var(--fh-radius, var(--dsw-radius-md, 8px)); background: var(--fh-bg-2, var(--dsw-alias-bg-layer-2, #fff)); color: var(--fh-text, var(--dsw-alias-label-primary, #1f2329)); font-size: 12px; line-height: 18px; box-shadow: 0 8px 24px rgba(0,0,0,0.16); white-space: normal; }
.fh-section-title { margin: 0; font-size: 14px; line-height: 20px; font-weight: 600; color: var(--fh-text); }
.fh-switch-label { font-size: 13px; line-height: 20px; font-weight: 500; color: var(--fh-text); }
.fh-muted { margin: 0; font-size: 12px; line-height: 18px; color: var(--fh-text-2); }
.fh-hint { margin: 0; font-size: 11px; line-height: 16px; color: var(--fh-text-3); }
.fh-spacer { flex: 1 1 auto; }
.fh-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.fh-switch-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.fh-preview { margin: -2px 0 0; display: flex; align-items: center; flex-wrap: wrap; gap: 5px 7px; font-size: 12px; line-height: 18px; color: var(--fh-text-2); }
.fh-model-badge {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--fh-hover);
  color: var(--fh-text);
  font-size: 11px;
  line-height: 17px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fh-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 10px 9px; min-width: 0; }
.fh-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.fh-field-wide { grid-column: 1 / -1; }
.fh-label { font-size: 12px; line-height: 16px; color: var(--fh-text-2); }
.fh-input, .fh-select {
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l4, rgba(127,127,127,0.32));
  border-radius: var(--fh-radius);
  background: var(--fh-bg);
  color: var(--fh-text);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  outline: none;
  appearance: none;
  -webkit-appearance: none;
}
.fh-select {
  padding-right: 26px;
  background-image: linear-gradient(45deg, transparent 50%, var(--fh-text-3) 50%), linear-gradient(135deg, var(--fh-text-3) 50%, transparent 50%);
  background-position: calc(100% - 13px) 14px, calc(100% - 9px) 14px;
  background-size: 4px 4px, 4px 4px;
  background-repeat: no-repeat;
}
.fh-select.is-default { color: var(--fh-text-3); }
.fh-input.is-default { color: var(--fh-text-3); }
.fh-select option { color: var(--fh-text); background: var(--fh-bg-2); }
.fh-input::placeholder { color: var(--fh-text-3); opacity: 1; }
.fh-input:focus, .fh-select:focus {
  border-color: var(--dsw-alias-state-business-primary, #3b82f6);
  box-shadow: 0 0 0 2px var(--fh-hover);
}
.fh-input:disabled, .fh-select:disabled { opacity: 0.45; cursor: not-allowed; }
.fh-inline { display: flex; align-items: center; gap: 6px; min-width: 0; }
.fh-inline > * { min-width: 0; }
.fh-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 30px;
  padding: 0 11px;
  border: 0.5px solid var(--fh-border, rgba(127,127,127,0.28));
  border-radius: var(--fh-radius, var(--dsw-radius-md, 8px));
  background: transparent;
  color: var(--fh-text, var(--dsw-alias-label-primary, #1f2329));
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  white-space: nowrap;
}
.fh-btn:hover:not(:disabled) { background: var(--fh-hover, rgba(127,127,127,0.09)); }
.fh-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.fh-btn-primary { background: var(--dsw-alias-button-primary-fill, #2563eb); border-color: transparent; color: var(--dsw-alias-label-primary-foreground, #fff); }
.fh-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, #1d4ed8); }
.fh-btn-danger { color: var(--dsw-alias-state-error-primary, #b42318); }
.fh-switch-fallback {
  position: relative;
  flex: 0 0 auto;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3, rgba(127,127,127,0.35));
  cursor: pointer;
}
.fh-switch-fallback.is-on { background: var(--dsw-alias-brand-primary, #2563eb); }
.fh-switch-thumb { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground, #fff); transition: transform 120ms ease; }
.fh-switch-fallback.is-on .fh-switch-thumb { transform: translateX(16px); }
.fh-switch-fallback:disabled { opacity: 0.45; cursor: not-allowed; }
.fh-policy-list { display: flex; flex-direction: column; gap: 9px; }
.fh-policy {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px 12px;
  border: 0.5px solid var(--fh-border-soft);
  border-radius: var(--fh-radius);
  background: var(--fh-bg);
}
.fh-policy-summary { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.fh-policy-head { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.fh-policy-heading { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }
.fh-policy-name-row { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
.fh-policy-name { font-size: 13px; line-height: 20px; font-weight: 600; color: var(--fh-text); overflow-wrap: anywhere; }
.fh-pill { display: inline-flex; align-items: center; padding: 0 6px; border-radius: 999px; background: var(--fh-hover); color: var(--fh-text-2); font-size: 10px; line-height: 17px; white-space: nowrap; }
.fh-policy-meta { font-size: 11px; line-height: 16px; color: var(--fh-text-3); overflow-wrap: anywhere; }
.fh-policy-actions { display: flex; align-items: center; gap: 2px; flex: none; }
.fh-policy-editor { display: flex; flex-direction: column; gap: 9px; padding-top: 9px; border-top: 0.5px dashed var(--fh-border-soft); }
.fh-budget { display: flex; flex-direction: column; gap: 6px; padding: 7px 8px; border-radius: var(--fh-radius); background: var(--fh-hover); }
.fh-budget-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.fh-budget-title { font-size: 11px; line-height: 16px; font-weight: 600; color: var(--fh-text-2); }
.fh-budget-scale { font-size: 10px; line-height: 14px; color: var(--fh-text-3); font-variant-numeric: tabular-nums; }
.fh-budget-rows { display: flex; flex-direction: column; gap: 6px; }
.fh-budget-group { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.fh-budget-group + .fh-budget-group { padding-top: 6px; border-top: 0.5px dashed var(--fh-border-soft); }
.fh-budget-group-title { font-size: 10px; line-height: 14px; font-weight: 600; color: var(--fh-text-3); }
.fh-bar-row { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.fh-bar-meta { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.fh-bar-label { display: inline-flex; align-items: center; gap: 4px; min-width: 0; font-size: 10px; line-height: 14px; color: var(--fh-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fh-bar-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; }
.fh-bar-value { flex: none; font-size: 10px; line-height: 14px; color: var(--fh-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.fh-bar-track { position: relative; height: 6px; border-radius: 999px; background: var(--dsw-alias-border-l4, rgba(127,127,127,0.16)); overflow: hidden; }
.fh-bar-track.is-behavior { display: flex; align-items: stretch; height: 10px; }
.fh-bar-fill { display: block; height: 100%; border-radius: 999px; min-width: 0; }
.fh-bar-seg { display: block; flex: 0 1 auto; min-width: 0; height: 100%; }
.fh-bar-spacer { flex: 1 1 0; min-width: 0; }
.fh-legend { display: flex; flex-wrap: wrap; gap: 3px 9px; padding-top: 4px; border-top: 0.5px solid var(--fh-border-soft); }
.fh-legend-title { font-size: 10px; line-height: 15px; color: var(--fh-text-3); }
.fh-legend-item { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; line-height: 15px; color: var(--fh-text-3); }
.fh-legend-val { color: var(--fh-text-2); font-variant-numeric: tabular-nums; }
.fh-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.fh-chip { display: inline-flex; align-items: baseline; gap: 4px; padding: 2px 7px; border-radius: var(--fh-radius); background: var(--fh-hover); font-size: 10px; line-height: 16px; min-width: 0; }
.fh-chip-label { color: var(--fh-text-3); white-space: nowrap; }
.fh-chip-value { color: var(--fh-text); font-weight: 500; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.fh-warn { margin: 0; font-size: 11px; line-height: 16px; color: var(--fh-warn, #b45309); }
.fh-footer { display: flex; align-items: center; gap: 8px; padding-top: 12px; border-top: 0.5px solid var(--fh-border-soft); }
.fh-footer-status { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fh-actions { flex: 0 0 auto; display: flex; align-items: center; justify-content: flex-end; gap: 7px; flex-wrap: nowrap; }
.fh-banner { margin: 0; padding: 7px 9px; border-radius: var(--fh-radius); font-size: 12px; line-height: 18px; border: 0.5px solid transparent; }
.fh-banner-error { color: var(--dsw-alias-state-error-primary, #b42318); border-color: var(--dsw-alias-state-error-primary, #b42318); }
.fh-banner-success { color: var(--dsw-alias-state-success-primary, #1a7f37); border-color: var(--dsw-alias-state-success-primary, #1a7f37); }
.fh-banner-warn { color: var(--fh-text-2); border-color: var(--fh-border); }
.fh-banner ul { margin: 4px 0 0; padding-left: 18px; }
.fh-cleanup-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.fh-cleanup-copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.fh-cleanup-stats { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; line-height: 18px; color: var(--fh-text-2); }
.fh-cleanup-stats strong { color: var(--fh-text); font-weight: 600; font-variant-numeric: tabular-nums; }
.fh-path { margin: 0; font-family: var(--dsw-font-markdown-code-font-family, ui-monospace, monospace); font-size: 10px; line-height: 15px; color: var(--fh-text-3); overflow-wrap: anywhere; }
.fh-modal-root { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 24px; }
.fh-modal-mask { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.28); }
.fh-modal-dialog { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 10px; width: min(380px, 100%); padding: 18px 20px 16px; border-radius: var(--fh-radius-panel); background: var(--fh-bg-2); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.22); color: var(--fh-text); }
.fh-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.fh-modal-title { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
.fh-modal-close { width: 28px; height: 28px; border: 0; border-radius: var(--fh-radius); background: transparent; color: var(--fh-text-2); font-size: 18px; line-height: 20px; cursor: pointer; }
.fh-modal-desc { margin: 0; font-size: 13px; line-height: 20px; color: var(--fh-text); }
.fh-modal-body { display: flex; flex-direction: column; gap: 6px; }
.fh-modal-error { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary, #b42318); }
.fh-modal-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 4px; flex-wrap: wrap; }
.fh-empty-pad { padding: 16px 0; }
@media (max-width: 420px) {
  .fh-card { padding: 12px; }
  .fh-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .fh-section:first-child .fh-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .fh-chip { max-width: 100%; }
}
@media (pointer: coarse) {
  .fh-input, .fh-select { font-size: 16px; }
}
`

    /** 将文案中的 {name} 占位符替换为 vars 中的值。 */
    function interpolate(text, vars) {
      if (vars === undefined || vars === null) return String(text)
      return String(text).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
        Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match)
    }

    /** 生成模型唯一键，使用 NUL 分隔避免 provider/model 含分隔符时冲突。 */
    function routeKey(provider, model) {
      return `${provider}\u0000${model}`
    }

    /** 把模型编码成 <select> option 的值；JSON 数组可避免分隔符歧义。 */
    function encodeRoute(provider, model) {
      return JSON.stringify([provider, model])
    }

    /** 解码 <select> 的模型值；格式不合法时返回 null。 */
    function decodeRoute(value) {
      try {
        const parts = JSON.parse(value)
        if (Array.isArray(parts) && parts.length === 2
          && typeof parts[0] === 'string' && typeof parts[1] === 'string') {
          return { provider: parts[0], model: parts[1] }
        }
      } catch {

      }
      return null
    }

    /** 千分位数字格式化；非有限数显示破折号。 */
    function formatNumber(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      try {
        return value.toLocaleString('en-US')
      } catch {
        return String(value)
      }
    }

    /** 将字节数格式化为 B / KiB / MiB / GiB。 */
    function formatBytes(bytes) {
      const value = typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? bytes : 0
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10240 ? 1 : 0)} KiB`
      if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MiB`
      return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GiB`
    }

    /** 判断是否为普通对象（排除 null 和数组）。 */
    function isPlainObject(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }

    /** 判断对象自身是否定义了非 undefined 的字段。 */
    function hasOwnValue(object, key) {
      return isPlainObject(object) && Object.prototype.hasOwnProperty.call(object, key) && object[key] !== undefined
    }

    /** 仅对字符串做 trim，其他类型返回空串。 */
    function trim(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /** 返回有限数字，否则 undefined。 */
    function finiteNumber(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined
    }

    /** 比例 -> 输入框百分比文本（去掉浮点尾差）。 */
    function ratioInputText(ratio) {
      if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return ''
      const pct = Math.round(ratio * 100 * 1e6) / 1e6
      return String(pct)
    }

    /** 比例 -> 展示用百分比文本，例如 0.85 -> 85%。 */
    function ratioText(ratio) {
      if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return '—'
      const pct = Math.round(ratio * 1000) / 10
      return `${pct}%`
    }

    /** 计算 value/total 的百分比并夹在 [0, 100]；无效输入返回 null。 */
    function percentNumber(value, total) {
      if (typeof value !== 'number' || !Number.isFinite(value)
        || typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return null
      const pct = (value / total) * 100
      if (!Number.isFinite(pct)) return null
      return Math.max(0, Math.min(100, pct))
    }

    /** 百分比展示文本；无效输入显示破折号。 */
    function percentOf(value, total) {
      const pct = percentNumber(value, total)
      if (pct === null) return '—'
      return `${Math.round(pct * 10) / 10}%`
    }

    /** 生成 CSS width 百分比。 */
    function widthPercent(value, total) {
      const pct = percentNumber(value, total)
      if (pct === null) return '0%'
      return `${Math.round(pct * 10000) / 10000}%`
    }

    /** 安全地把比例转成输入框文本。 */
    function safeRatioText(value) {
      return typeof value === 'number' && Number.isFinite(value) ? ratioInputText(value) : ''
    }

    /** 安全地把整数转成输入框文本。 */
    function safeIntText(value) {
      return typeof value === 'number' && Number.isInteger(value) ? String(value) : ''
    }

    /** 取设置快照中的用户覆盖层（snapshot.user）。 */
    function readUserLayer(snapshot) {
      return snapshot !== null && snapshot !== undefined && isPlainObject(snapshot.user) ? snapshot.user : {}
    }

    /** 读取用户覆盖的比例字段；未设置时返回空串表示继承默认值。 */
    function initialTopPercent(user, key) {
      if (!hasOwnValue(user, key)) return ''
      const value = finiteNumber(user[key])
      return value === undefined ? '' : ratioInputText(value)
    }

    /** 读取用户覆盖的整数字段；未设置时返回空串。 */
    function initialTopInt(user, key) {
      if (!hasOwnValue(user, key)) return ''
      const value = finiteNumber(user[key])
      return value === undefined || !Number.isInteger(value) ? '' : String(value)
    }

    /** 保留原始整数文本；语义与 initialTopInt 一致。 */
    function initialTopRawInt(user, key) {
      return initialTopInt(user, key)
    }

    /** 读取用户覆盖的字符串字段。 */
    function initialTopString(user, key) {
      return hasOwnValue(user, key) && typeof user[key] === 'string' ? user[key] : ''
    }

    /** 把已保存的模型覆盖行转换成表单草稿。 */
    function policyDraftFromUser(row) {
      const source = isPlainObject(row) ? row : {}
      return {
        provider: typeof source.provider === 'string' ? source.provider : '',
        model: typeof source.model === 'string' ? source.model : '',
        thresholdRatio: hasOwnValue(source, 'thresholdRatio') ? safeRatioText(source.thresholdRatio) : '',
        headroomTokens: hasOwnValue(source, 'headroomTokens') ? safeIntText(source.headroomTokens) : '',
        retainRatio: hasOwnValue(source, 'retainRatio') ? safeRatioText(source.retainRatio) : '',
        retainTokens: hasOwnValue(source, 'retainTokens') ? safeIntText(source.retainTokens) : '',
        maxTokens: hasOwnValue(source, 'maxTokens') ? safeIntText(source.maxTokens) : '',
        summarizationProvider: typeof source.summarizationProvider === 'string' ? source.summarizationProvider : '',
        summarizationModel: typeof source.summarizationModel === 'string' ? source.summarizationModel : '',
        planRetries: hasOwnValue(source, 'planRetries') ? safeIntText(source.planRetries) : '',
        compactionRetries: hasOwnValue(source, 'compactionRetries') ? safeIntText(source.compactionRetries) : '',
        maxOverflowRetries: hasOwnValue(source, 'maxOverflowRetries') ? safeIntText(source.maxOverflowRetries) : '',
      }
    }

    /** 新建一条空的模型覆盖草稿。 */
    function emptyPolicyDraft() {
      return {
        provider: '',
        model: '',
        thresholdRatio: '',
        headroomTokens: '',
        retainRatio: '',
        retainTokens: '',
        maxTokens: '',
        summarizationProvider: '',
        summarizationModel: '',
        planRetries: '',
        compactionRetries: '',
        maxOverflowRetries: '',
      }
    }

    /** 从设置快照生成表单草稿；空字符串代表“沿用默认值”。 */
    function draftFromSnapshot(snapshot, defaults) {
      const user = readUserLayer(snapshot)
      const rawPolicies = Array.isArray(user.modelPolicies) ? user.modelPolicies : []
      return {

        thresholdRatio: initialTopPercent(user, 'thresholdRatio'),
        headroomTokens: initialTopInt(user, 'headroomTokens'),
        retainRatio: initialTopPercent(user, 'retainRatio'),
        retainTokens: initialTopRawInt(user, 'retainTokens'),
        maxTokens: initialTopRawInt(user, 'maxTokens'),
        summarizationProvider: initialTopString(user, 'summarizationProvider'),
        summarizationModel: initialTopString(user, 'summarizationModel'),
        planRetries: initialTopInt(user, 'planRetries'),
        compactionRetries: initialTopInt(user, 'compactionRetries'),
        maxOverflowRetries: initialTopInt(user, 'maxOverflowRetries'),
        modelPolicies: rawPolicies.filter(isPlainObject).map(policyDraftFromUser),
      }
    }

    /** 点击“恢复默认”时使用的空草稿。 */
    function defaultsDraft() {
      return {
        thresholdRatio: '',
        headroomTokens: '',
        retainRatio: '',
        retainTokens: '',
        maxTokens: '',
        summarizationProvider: '',
        summarizationModel: '',
        planRetries: '',
        compactionRetries: '',
        maxOverflowRetries: '',
        modelPolicies: [],
      }
    }

    /** 解析可选整数输入；空串合法且 present=false，正数模式要求 >0。 */
    function parseOptionalInt(text, options) {
      const positive = options !== undefined && options.positive === true
      const raw = String(text === undefined || text === null ? '' : text).trim()
      if (raw === '') return { ok: true, present: false }
      if (positive ? !/^[1-9][0-9]*$/.test(raw) : !/^(?:0|[1-9][0-9]*)$/.test(raw)) {
        return { ok: false, present: true, message: positive ? '必须是正整数' : '必须是非负整数' }
      }
      const value = Number(raw)
      if (!Number.isInteger(value)) return { ok: false, present: true, message: '数值过大' }
      return { ok: true, present: true, value }
    }

    /** 解析可选百分比输入（0, 100]，返回 0-1 比例。 */
    function parseOptionalPercent(text) {
      const raw = String(text === undefined || text === null ? '' : text).trim()
      if (raw === '') return { ok: true, present: false }
      if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) return { ok: false, present: true, message: '必须是数字' }
      const number = Number(raw)
      if (!Number.isFinite(number) || number <= 0 || number > 100) {
        return { ok: false, present: true, message: '必须在 0 到 100 之间（不含 0）' }
      }
      return { ok: true, present: true, value: number / 100 }
    }

    /** 宽松解析整数，仅用于实时预算预览，不产生错误。 */
    function looseInt(text, positive) {
      const parsed = parseOptionalInt(text, { positive: positive === true })
      return parsed.ok && parsed.present ? parsed.value : undefined
    }

    /** 宽松解析百分比，仅用于实时预算预览。 */
    function loosePercent(text) {
      const parsed = parseOptionalPercent(text)
      return parsed.ok && parsed.present ? parsed.value : undefined
    }

    /** 从官方默认值中推导原文保留策略（固定 token 优先）。 */
    function retentionFromDefaults(defaults) {
      if (!isPlainObject(defaults)) return null
      if (typeof defaults.retainTokens === 'number' && Number.isFinite(defaults.retainTokens)) {
        return { mode: 'tokens', tokens: defaults.retainTokens }
      }
      if (typeof defaults.retainRatio === 'number' && Number.isFinite(defaults.retainRatio)) {
        return { mode: 'ratio', ratio: defaults.retainRatio }
      }
      return null
    }

    /** 合并全局草稿与默认值，得到预算预览使用的有效全局参数。 */
    function effectiveGlobalsFromDraft(draft, defaults) {
      if (!isPlainObject(draft) || !isPlainObject(defaults)) return null
      const thresholdRatio = loosePercent(draft.thresholdRatio) ?? defaults.thresholdRatio
      const explicitHeadroom = looseInt(draft.headroomTokens)
      const headroomTokens = explicitHeadroom ?? defaults.headroomTokens
      const rawMaxTokens = looseInt(draft.maxTokens, true)
      const maxTokens = rawMaxTokens !== undefined
        ? rawMaxTokens
        : (explicitHeadroom !== undefined ? explicitHeadroom : defaults.maxTokens)
      const ratioRaw = trim(draft.retainRatio)
      const tokensRaw = trim(draft.retainTokens)
      let retention
      if (tokensRaw !== '') {
        const parsed = looseInt(tokensRaw)
        retention = parsed === undefined ? retentionFromDefaults(defaults) : { mode: 'tokens', tokens: parsed }
      } else if (ratioRaw !== '') {
        const parsed = loosePercent(ratioRaw)
        retention = parsed === undefined ? retentionFromDefaults(defaults) : { mode: 'ratio', ratio: parsed }
      } else {
        retention = retentionFromDefaults(defaults)
      }
      if (retention === null
        || (retention.mode === 'ratio' && typeof retention.ratio !== 'number')
        || (retention.mode === 'tokens' && typeof retention.tokens !== 'number')) return null
      const summaryProvider = trim(draft.summarizationProvider)
        || (typeof defaults.summarizationProvider === 'string' ? defaults.summarizationProvider : '')
      const summaryModel = trim(draft.summarizationModel)
        || (typeof defaults.summarizationModel === 'string' ? defaults.summarizationModel : '')
      const planRetries = looseInt(draft.planRetries) ?? defaults.planRetries
      const compactionRetries = looseInt(draft.compactionRetries) ?? defaults.compactionRetries
      const maxOverflowRetries = looseInt(draft.maxOverflowRetries) ?? defaults.maxOverflowRetries
      return {
        thresholdRatio,
        headroomTokens,
        rawMaxTokens,
        maxTokens,
        retention,
        summaryProvider,
        summaryModel,
        planRetries,
        compactionRetries,
        maxOverflowRetries,
      }
    }

    /** 合并单模型草稿与有效全局参数；空字段先继承全局显式值，否则用该模型自己的默认值。 */
    function effectivePolicyFromDraft(row, global, policyDefaults, globalDraft) {
      if (!isPlainObject(row) || !isPlainObject(global)) return null
      const defaults = isPlainObject(policyDefaults) ? policyDefaults : null
      if (defaults === null) return null
      const globalDraftObj = isPlainObject(globalDraft) ? globalDraft : {}
      const globalThresholdExplicit = loosePercent(globalDraftObj.thresholdRatio)
      const globalHeadroomExplicit = looseInt(globalDraftObj.headroomTokens)
      const globalMaxExplicit = looseInt(globalDraftObj.maxTokens, true)
      const globalRetainTokensExplicit = trim(globalDraftObj.retainTokens) !== ''
      const globalRetainRatioExplicit = trim(globalDraftObj.retainRatio) !== ''
      const globalPlanRetriesExplicit = looseInt(globalDraftObj.planRetries)
      const globalRetriesExplicit = looseInt(globalDraftObj.compactionRetries)
      const globalOverflowExplicit = looseInt(globalDraftObj.maxOverflowRetries)
      const pThreshold = loosePercent(row.thresholdRatio)
      const pHeadroom = looseInt(row.headroomTokens)
      const pMaxRaw = looseInt(row.maxTokens, true)
      const thresholdRatio = pThreshold ?? globalThresholdExplicit ?? defaults.thresholdRatio
      const headroomTokens = pHeadroom ?? globalHeadroomExplicit ?? defaults.headroomTokens
      const ratioRaw = trim(row.retainRatio)
      const tokensRaw = trim(row.retainTokens)
      let retention
      if (tokensRaw !== '') {
        const parsed = looseInt(tokensRaw)
        retention = parsed === undefined ? retentionFromDefaults(defaults) : { mode: 'tokens', tokens: parsed }
      } else if (ratioRaw !== '') {
        const parsed = loosePercent(ratioRaw)
        retention = parsed === undefined ? retentionFromDefaults(defaults) : { mode: 'ratio', ratio: parsed }
      } else if (globalRetainTokensExplicit || globalRetainRatioExplicit) {
        retention = global.retention
      } else {
        retention = retentionFromDefaults(defaults)
      }
      if (retention === null
        || (retention.mode === 'ratio' && typeof retention.ratio !== 'number')
        || (retention.mode === 'tokens' && typeof retention.tokens !== 'number')) return null
      let maxTokens
      if (pMaxRaw !== undefined) maxTokens = pMaxRaw
      else if (globalMaxExplicit !== undefined) maxTokens = globalMaxExplicit
      else if (pHeadroom !== undefined) maxTokens = pHeadroom
      else if (globalHeadroomExplicit !== undefined) maxTokens = globalHeadroomExplicit
      else maxTokens = defaults.maxTokens
      // 单模型方案卡：摘要模型留空时默认就是本卡片选择的模型，不继承全局摘要模型。
      const summaryProvider = trim(row.summarizationProvider) || trim(row.provider)
      const summaryModel = trim(row.summarizationModel) || trim(row.model)
      const planRetries = looseInt(row.planRetries) ?? globalPlanRetriesExplicit ?? defaults.planRetries
      const compactionRetries = looseInt(row.compactionRetries) ?? globalRetriesExplicit ?? defaults.compactionRetries
      const maxOverflowRetries = looseInt(row.maxOverflowRetries) ?? globalOverflowExplicit ?? defaults.maxOverflowRetries
      return {
        thresholdRatio,
        headroomTokens,
        retention,
        maxTokens,
        summaryProvider,
        summaryModel,
        planRetries,
        compactionRetries,
        maxOverflowRetries,
      }
    }

    /**
     * 根据模型窗口信息计算上下文预算：
     * 消息预算 = 窗口 - 最大输出；压力预算 = 消息预算 - 安全余量；
     * 实际触发点取比例线与压力预算的较小值。
     */
    function computeBudget(effective, info) {
      if (info === undefined) return { status: 'loading' }
      if (info === null || typeof info !== 'object') return { status: 'unavailable' }
      if (info.loading === true) return { status: 'loading' }
      if (info.found !== true || typeof info.contextWindow !== 'number'
        || !Number.isFinite(info.contextWindow) || info.contextWindow <= 0) {
        return { status: 'unavailable' }
      }
      const contextWindow = info.contextWindow
      const rawMaxOutput = typeof info.defaultMaxTokens === 'number'
        && Number.isFinite(info.defaultMaxTokens) ? info.defaultMaxTokens : 0
      const maxOutput = Math.max(0, rawMaxOutput)
      // 最大输出会占掉窗口空间，剩余部分才可供消息与摘要使用。
      const messageBudget = contextWindow - maxOutput
      const ratioLine = Math.floor(contextWindow * effective.thresholdRatio)
      const pressureBudget = messageBudget - effective.headroomTokens
      if (messageBudget <= 0 || pressureBudget <= 0) {
        return {
          status: 'error',
          contextWindow,
          maxOutput,
          messageBudget: Math.max(0, messageBudget),
          pressureBudget: Math.max(0, pressureBudget),
          ratioLine,
          headroomTokens: effective.headroomTokens,
          actualTrigger: 0,
          retainTokens: 0,
          summaryCap: effective.maxTokens,
          retainWarning: false,
        }
      }
      // 比例线与压力预算谁先到，谁就是实际压缩触发点。
      const actualTrigger = Math.floor(Math.min(ratioLine, pressureBudget))
      const retainTokens = effective.retention.mode === 'tokens'
        ? effective.retention.tokens
        : Math.floor(actualTrigger * effective.retention.ratio)
      return {
        status: 'ready',
        contextWindow,
        maxOutput,
        messageBudget,
        pressureBudget,
        ratioLine,
        headroomTokens: effective.headroomTokens,
        actualTrigger,
        retainTokens,
        summaryCap: effective.maxTokens,
        retainWarning: retainTokens >= actualTrigger,
      }
    }

    /** 构造“压缩阈值”两组进度条，并标出实际生效的那一条。 */
    function buildThresholdRows(tx, budget) {
      const rows = [
        { key: 'ratio', label: tx('barRatioLine'), value: budget.ratioLine, color: 'var(--fh-ratio)' },
        { key: 'threshold', label: tx('barThreshold'), value: budget.pressureBudget, color: 'var(--fh-threshold)' },
      ]
      if (budget.pressureBudget === budget.ratioLine) return rows
      const actualKey = budget.pressureBudget < budget.ratioLine ? 'threshold' : 'ratio'
      return rows.map(row => row.key === actualKey
        ? { ...row, label: `${row.label}${tx('barActualSuffix')}` }
        : row)
    }

    /** 构造压缩行为分段条（保留、摘要上限、最大输出、安全余量）。 */
    function buildBehaviorSegments(tx, budget) {
      const entries = [
        { key: 'retain', label: tx('barRetain'), value: budget.retainTokens, color: 'var(--fh-retain)', anchor: 'left' },
        { key: 'summary', label: tx('barSummaryLimit'), value: budget.summaryCap, color: 'var(--fh-summary)', anchor: 'left' },
        { key: 'maxOutput', label: tx('barMaxOutput'), value: budget.maxOutput, color: 'var(--fh-max-output)', anchor: 'right' },
        { key: 'headroom', label: tx('barHeadroom'), value: budget.headroomTokens, color: 'var(--fh-headroom)', anchor: 'right' },
      ]
      const pcts = entries.map(entry => {
        const pct = percentNumber(entry.value, budget.contextWindow)
        return pct === null ? 0 : pct
      })
      // 各段百分比之和可能超过 100%，超出的部分整体等比缩小。
      const total = pcts.reduce((sum, pct) => sum + pct, 0)
      const scale = total > 100 ? 100 / total : 1
      return entries.map((entry, index) => {
        const pct = Math.min(100, Math.max(0, pcts[index] * scale))
        return {
          ...entry,
          pct,
          width: `${Math.round(pct * 10000) / 10000}%`,
        }
      })
    }

    /** 判断自定义模型覆盖是否与目标模型完全相同（provider + model）。 */
    function policyMatchesTarget(row, target) {
      return isPlainObject(row) && target !== null && typeof target === 'object'
        && typeof row.provider === 'string' && typeof row.model === 'string'
        && typeof target.provider === 'string' && typeof target.model === 'string'
        && row.provider === target.provider && row.model === target.model
    }

    /** 在模型目录中按 provider + model 精确查找。 */
    function findModelEntry(models, target) {
      if (!target || typeof target.provider !== 'string' || typeof target.model !== 'string') return undefined
      return models.find(item => item.provider === target.provider && item.model === target.model)
    }

    /** 返回模型显示名，找不到时退回模型 ID。 */
    function modelDisplayName(models, target) {
      if (!target) return ''
      const found = findModelEntry(models, target)
      return found !== undefined && typeof found.name === 'string' && found.name !== ''
        ? found.name : (typeof target.model === 'string' ? target.model : '')
    }

    /** 返回服务商显示名，找不到时退回 provider ID。 */
    function providerDisplayName(models, provider) {
      if (typeof provider !== 'string' || provider === '') return ''
      const found = models.find(item => item.provider === provider)
      return found !== undefined && typeof found.providerName === 'string' && found.providerName !== ''
        ? found.providerName : provider
    }

    /**
     * 从宿主会话状态中找出当前主会话、其 preset 和当前模型，
     * 用于让设置页预览正在使用的模型预算。
     */
    function deriveMainSession(sessionState) {
      if (!isPlainObject(sessionState)) return { sessionId: '', preset: '', model: null }
      const byId = isPlainObject(sessionState.byId) ? sessionState.byId : {}
      let sessionId = typeof sessionState.current === 'string' && sessionState.current !== '' ? sessionState.current : ''
      if (sessionId === '') {
        for (const row of Object.values(byId)) {
          if (!isPlainObject(row)) continue
          const retained = row.retainedBy !== null && typeof row.retainedBy === 'object' ? row.retainedBy.mainView : 0
          if (typeof retained !== 'number' || retained <= 0) continue
          if (typeof row.id === 'string' && row.id !== '') { sessionId = row.id; break }
          if (typeof row.sessionId === 'string' && row.sessionId !== '') { sessionId = row.sessionId; break }
        }
      }
      if (sessionId === '') return { sessionId: '', preset: '', model: null }
      const row = isPlainObject(byId[sessionId]) ? byId[sessionId] : undefined
      const projectionValues = row !== undefined && isPlainObject(row.projectionValues) ? row.projectionValues : undefined
      const preset = projectionValues !== undefined && typeof projectionValues.agentPreset === 'string'
        ? projectionValues.agentPreset : ''
      const sessionProjections = isPlainObject(sessionState.projectionsBySession)
        ? sessionState.projectionsBySession[sessionId] : undefined
      const projection = projectionValues !== undefined && isPlainObject(projectionValues.modelSelection)
        ? projectionValues.modelSelection
        : (isPlainObject(sessionProjections) && isPlainObject(sessionProjections.values)
            && isPlainObject(sessionProjections.values.modelSelection)
            ? sessionProjections.values.modelSelection : undefined)
      const selection = projection !== undefined
        ? (isPlainObject(projection.next) ? projection.next : (isPlainObject(projection.lastUsed) ? projection.lastUsed : null))
        : null
      const model = selection !== null && typeof selection.provider === 'string' && selection.provider !== ''
        && typeof selection.model === 'string' && selection.model !== ''
        ? { provider: selection.provider, model: selection.model } : null
      return { sessionId, preset, model }
    }

    /**
     * 校验表单草稿并生成配置变更 ops。
     * 只把用户显式填写的字段写成 set，其余写成 unset 以继承默认值。
     */
    function prepareSave(draft, defaults) {
      const errors = []
      if (!isPlainObject(draft)) return { ok: false, errors: ['没有可保存的设置'] }
      if (!isPlainObject(defaults)) return { ok: false, errors: ['官方压缩默认值尚未加载，暂时无法保存'] }

      const threshold = parseOptionalPercent(draft.thresholdRatio)
      if (!threshold.ok) errors.push(`触发比例：${threshold.message}`)
      const headroom = parseOptionalInt(draft.headroomTokens)
      if (!headroom.ok) errors.push(`安全余量：${headroom.message}`)
      const globalFixedRetain = trim(draft.retainTokens) !== ''
      const retainTokens = parseOptionalInt(draft.retainTokens)
      if (!retainTokens.ok) errors.push(`固定保留：${retainTokens.message}`)
      // 固定保留一旦有实际输入，就优先使用并忽略原文保留比例输入框。
      const retainRatio = globalFixedRetain ? { ok: true, present: false } : parseOptionalPercent(draft.retainRatio)
      if (!retainRatio.ok) errors.push(`原文保留比例：${retainRatio.message}`)
      const maxTokens = parseOptionalInt(draft.maxTokens, { positive: true })
      if (!maxTokens.ok) errors.push(`摘要输出上限：${maxTokens.message}`)

      // 原文保留比例是触发点的比例：100% 会等于触发点，必须小于 1。
      if (!globalFixedRetain && retainRatio.ok && retainRatio.present && retainRatio.value >= 1) {
        errors.push('原文保留比例必须小于 100%')
      }
      if (!globalFixedRetain && !(retainRatio.ok && retainRatio.present)
        && defaults.retainTokens === undefined && typeof defaults.retainRatio === 'number'
        && defaults.retainRatio >= 1) {
        errors.push('原文保留比例必须小于 100%')
      }

      const summaryProvider = typeof draft.summarizationProvider === 'string' ? draft.summarizationProvider : ''
      const summaryModel = typeof draft.summarizationModel === 'string' ? draft.summarizationModel : ''
      if ((summaryProvider.length === 0) !== (summaryModel.length === 0)) {
        errors.push('摘要服务商和摘要模型必须成对填写')
      }
      const planRetries = parseOptionalInt(draft.planRetries)
      if (!planRetries.ok) errors.push(`压缩计划重试次数：${planRetries.message}`)
      const compactionRetries = parseOptionalInt(draft.compactionRetries)
      if (!compactionRetries.ok) errors.push(`压缩结果过大重试：${compactionRetries.message}`)
      const maxOverflowRetries = parseOptionalInt(draft.maxOverflowRetries)
      if (!maxOverflowRetries.ok) errors.push(`压缩请求超限重试：${maxOverflowRetries.message}`)

      const globalRawMaxTokens = maxTokens.ok && maxTokens.present ? maxTokens.value : undefined
      const globalRetainTokens = retainTokens.ok && retainTokens.present ? retainTokens.value : undefined
      const globalRetainRatio = globalFixedRetain || globalRetainTokens !== undefined
        ? undefined
        : (retainRatio.ok && retainRatio.present
            ? retainRatio.value
            : (defaults.retainTokens === undefined ? defaults.retainRatio : undefined))

      const policies = []
      const seen = new Set()
      const rows = Array.isArray(draft.modelPolicies) ? draft.modelPolicies : []
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index]
        const label = `第 ${index + 1} 个模型覆盖`
        const provider = typeof row.provider === 'string' ? row.provider : ''
        const model = typeof row.model === 'string' ? row.model : ''
        if (provider.length === 0 || model.length === 0) {
          errors.push(`${label}：请选择或填写模型`)
        } else {
          const key = routeKey(provider, model)
          if (seen.has(key)) errors.push(`${label}：模型 ${provider}/${model} 重复`)
          seen.add(key)
        }
        const pThreshold = parseOptionalPercent(row.thresholdRatio)
        if (!pThreshold.ok) errors.push(`${label}·触发比例：${pThreshold.message}`)
        const pHeadroom = parseOptionalInt(row.headroomTokens)
        if (!pHeadroom.ok) errors.push(`${label}·安全余量：${pHeadroom.message}`)
        const rowFixedRetain = trim(row.retainTokens) !== ''
        const pRetainTokens = parseOptionalInt(row.retainTokens)
        if (!pRetainTokens.ok) errors.push(`${label}·固定保留：${pRetainTokens.message}`)
        // 该模型方案填了固定保留时，忽略它自己的原文保留比例输入框。
        const pRetainRatio = rowFixedRetain ? { ok: true, present: false } : parseOptionalPercent(row.retainRatio)
        if (!pRetainRatio.ok) errors.push(`${label}·原文保留比例：${pRetainRatio.message}`)
        const pMaxTokens = parseOptionalInt(row.maxTokens, { positive: true })
        if (!pMaxTokens.ok) errors.push(`${label}·摘要输出上限：${pMaxTokens.message}`)
        const pSummaryProvider = typeof row.summarizationProvider === 'string' ? row.summarizationProvider : ''
        const pSummaryModel = typeof row.summarizationModel === 'string' ? row.summarizationModel : ''
        if ((pSummaryProvider.length === 0) !== (pSummaryModel.length === 0)) {
          errors.push(`${label}：摘要服务商和摘要模型必须成对填写`)
        }
        const pPlan = parseOptionalInt(row.planRetries)
        if (!pPlan.ok) errors.push(`${label}·压缩计划重试次数：${pPlan.message}`)
        const pRetries = parseOptionalInt(row.compactionRetries)
        if (!pRetries.ok) errors.push(`${label}·压缩结果过大重试：${pRetries.message}`)
        const pOverflow = parseOptionalInt(row.maxOverflowRetries)
        if (!pOverflow.ok) errors.push(`${label}·压缩请求超限重试：${pOverflow.message}`)

        let inheritedConfigRatio
        if (rowFixedRetain || (pRetainTokens.ok && pRetainTokens.present)) inheritedConfigRatio = undefined
        else if (pRetainRatio.ok && pRetainRatio.present) inheritedConfigRatio = pRetainRatio.value
        else inheritedConfigRatio = globalFixedRetain || globalRetainTokens !== undefined ? undefined : globalRetainRatio
        if (inheritedConfigRatio !== undefined && inheritedConfigRatio >= 1) {
          errors.push(`${label}：原文保留比例必须小于 100%`)
        }

        const clean = { provider, model }
        if (pThreshold.ok && pThreshold.present) clean.thresholdRatio = pThreshold.value
        if (pHeadroom.ok && pHeadroom.present) clean.headroomTokens = pHeadroom.value
        if (!rowFixedRetain && pRetainRatio.ok && pRetainRatio.present) clean.retainRatio = pRetainRatio.value
        if (pRetainTokens.ok && pRetainTokens.present) clean.retainTokens = pRetainTokens.value
        if (pMaxTokens.ok && pMaxTokens.present) clean.maxTokens = pMaxTokens.value
        if (pPlan.ok && pPlan.present) clean.planRetries = pPlan.value
        if (pRetries.ok && pRetries.present) clean.compactionRetries = pRetries.value
        if (pOverflow.ok && pOverflow.present) clean.maxOverflowRetries = pOverflow.value
        if (pSummaryProvider.length > 0 && pSummaryModel.length > 0) {
          clean.summarizationProvider = pSummaryProvider
          clean.summarizationModel = pSummaryModel
        }
        policies.push(clean)
      }

      if (errors.length > 0) return { ok: false, errors }

      // 生成配置层 op 列表；保存时由 configForms.mutate 原子应用。
      const ops = []
      const setOrUnset = (key, parsed) => {
        if (parsed.ok && parsed.present) ops.push({ op: 'set', path: [key], value: parsed.value })
        else ops.push({ op: 'unset', path: [key] })
      }
      setOrUnset('thresholdRatio', threshold)
      setOrUnset('headroomTokens', headroom)
      setOrUnset('retainRatio', retainRatio)
      setOrUnset('retainTokens', retainTokens)
      setOrUnset('maxTokens', maxTokens)
      if (summaryProvider.length > 0 && summaryModel.length > 0) {
        ops.push({ op: 'set', path: ['summarizationProvider'], value: summaryProvider })
        ops.push({ op: 'set', path: ['summarizationModel'], value: summaryModel })
      } else {
        ops.push({ op: 'unset', path: ['summarizationProvider'] })
        ops.push({ op: 'unset', path: ['summarizationModel'] })
      }
      setOrUnset('planRetries', planRetries)
      setOrUnset('compactionRetries', compactionRetries)
      setOrUnset('maxOverflowRetries', maxOverflowRetries)
      ops.push(policies.length > 0
        ? { op: 'set', path: ['modelPolicies'], value: policies }
        : { op: 'unset', path: ['modelPolicies'] })
      return { ok: true, ops }
    }

    /** 比较两次保存产生的 ops 是否等价（用于脏检查）。 */
    function sameSaveOps(left, right) {
      return JSON.stringify(left) === JSON.stringify(right)
    }

    /**
     * 判断表单是否有未保存修改。
     * 两边都能通过校验时比较 ops，否则退回整份草稿的 JSON 比较。
     */
    function draftHasChanges(draft, baseline, defaults) {
      if (draft === null || baseline === null) return false
      const current = prepareSave(draft, defaults)
      const saved = prepareSave(baseline, defaults)
      if (current.ok && saved.ok) return !sameSaveOps(current.ops, saved.ops)

      return JSON.stringify(draft) !== JSON.stringify(baseline)
    }

    /** 请求设置页 API；非 2xx 或非 JSON 响应抛出可读错误。 */
    async function requestJson(path, init) {
      const options = init === undefined ? {} : init
      const response = await fetch(ROUTE + path, {
        credentials: 'same-origin',
        ...options,
        headers: {
          accept: 'application/json',
          ...(options.headers === undefined ? {} : options.headers),
        },
      })
      const text = await response.text()
      let payload = null
      try {
        payload = text === '' ? null : JSON.parse(text)
      } catch {
        payload = null
      }
      if (!response.ok) {
        throw new Error(payload !== null && typeof payload.message === 'string' ? payload.message : `HTTP ${response.status}`)
      }
      if (payload === null || typeof payload !== 'object') throw new Error('响应不是合法 JSON')
      return payload
    }

    /** 开关控件：优先使用 DSH 原生 Switch，否则渲染带 ARIA 的按钮。 */
    function ToggleSwitch(props) {
      if (DshSwitch !== null) return h(DshSwitch, props)
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': props.checked,
        'aria-label': props.label,
        disabled: props.disabled,
        className: `fh-switch-fallback${props.checked ? ' is-on' : ''}`,
        onClick: () => { if (!props.disabled) props.onChange(!props.checked) },
      }, h('span', { className: 'fh-switch-thumb' }))
    }

    /** 按钮控件：优先使用 DSH 原生 Button，支持 danger 样式与尺寸。 */
    function AppButton(props) {
      const { variant = 'ghost', size = 'sm', danger = false, children, style, ...rest } = props
      if (DshButton !== null) {
        let mergedStyle = style
        if (danger) {
          mergedStyle = variant === 'primary'
            ? { background: 'var(--dsw-alias-state-error-primary, #b42318)', color: '#ffffff', ...(style || {}) }
            : { color: DANGER, ...(style || {}) }
        }
        return h(DshButton, { variant, size, style: mergedStyle, ...rest }, children)
      }
      const className = [
        'fh-btn',
        variant === 'primary' ? 'fh-btn-primary' : '',
        danger ? 'fh-btn-danger' : '',
      ].filter(Boolean).join(' ')
      return h('button', { type: 'button', className, style: danger && variant === 'primary'
        ? { background: '#b42318', color: '#ffffff', ...(style || {}) } : style, ...rest }, children)
    }

    /** 模态框：优先使用 DSH 原生 Modal，否则渲染带 Esc 关闭的轻量实现。 */
    function AppModal(props) {
      if (DshModal !== null) return h(DshModal, props)
      const open = props.open === true
      const onClose = props.onClose
      useEffect(() => {
        if (!open || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
        const handleKey = (event) => {
          if (event.key === 'Escape') onClose()
        }
        document.addEventListener('keydown', handleKey)
        return () => document.removeEventListener('keydown', handleKey)
      }, [open, onClose])
      if (!open) return null
      return h('div', { className: 'fh-modal-root', role: 'presentation' },
        h('div', { className: 'fh-modal-mask', 'aria-hidden': 'true', onClick: onClose }),
        h('div', { className: 'fh-modal-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': props.title },
          h('div', { className: 'fh-modal-head' },
            h('h2', { className: 'fh-modal-title' }, props.title),
            h('button', {
              type: 'button',
              className: 'fh-modal-close',
              'aria-label': props.closeLabel || 'Close',
              onClick: onClose,
            }, '×'),
          ),
          props.description !== undefined && props.description !== ''
            ? h('p', { className: 'fh-modal-desc' }, props.description)
            : null,
          props.children !== undefined ? h('div', { className: 'fh-modal-body' }, props.children) : null,
          props.footer !== undefined ? h('div', { className: 'fh-modal-footer' }, props.footer) : null,
        ),
      )
    }

    /**
     * 模型选择器：按服务商分组显示 <select>。
     * 当前模型不在目录中时仍保留一个可见 option，避免值丢失。
     */
    function ModelPicker(props) {
      const tx = props.tx
      const models = Array.isArray(props.models) ? props.models : []
      const value = props.value !== null && typeof props.value === 'object' ? props.value : null
      const provider = value !== null && typeof value.provider === 'string' ? value.provider : ''
      const model = value !== null && typeof value.model === 'string' ? value.model : ''
      const disabled = props.disabled === true

      const groups = new Map()
      for (const item of models) {
        if (!isPlainObject(item) || typeof item.provider !== 'string' || typeof item.model !== 'string') continue
        if (!groups.has(item.provider)) {
          groups.set(item.provider, {
            provider: item.provider,
            name: typeof item.providerName === 'string' && item.providerName !== '' ? item.providerName : item.provider,
            models: [],
          })
        }
        groups.get(item.provider).models.push(item)
      }
      const grouped = [...groups.values()]
      const hasCurrent = provider !== '' && model !== '' && models.some(item => item.provider === provider && item.model === model)
      const selectedValue = provider !== '' && model !== '' ? encodeRoute(provider, model) : ''
      const emptyLabel = props.emptyLabel !== undefined && props.emptyLabel !== ''
        ? props.emptyLabel
        : tx('chooseModel')

      return h('select', {
        className: `fh-select${selectedValue === '' || props.muted === true ? ' is-default' : ''}`,
        value: selectedValue,
        disabled,
        'aria-label': props.label,
        onChange: (event) => {
          const next = event.target.value
          if (next === '') {
            props.onChange(null)
            return
          }
          const parsed = decodeRoute(next)
          if (parsed !== null) props.onChange(parsed)
        },
      },
        h('option', { value: '' }, emptyLabel),
        grouped.map(group => h('optgroup', { key: group.provider, label: group.name },
          group.models.map(item => h('option', {
            key: routeKey(item.provider, item.model),
            value: encodeRoute(item.provider, item.model),
          }, `${item.name || item.model}`)),
        )),
        hasCurrent ? null : (provider !== '' && model !== ''
          ? h('option', { value: encodeRoute(provider, model) }, `${model} (${provider})`)
          : null),
      )
    }
    /** 标题旁的 ? 帮助按钮：点击展开说明气泡，支持点外部和 Esc 关闭。 */
    function HelpTip(props) {
      const tx = props.tx
      const [open, setOpen] = useState(false)
      const rootRef = useRef(null)
      useEffect(() => {
        if (!open || typeof document === 'undefined') return undefined
        const onPointerDown = (event) => {
          if (rootRef.current !== null && !rootRef.current.contains(event.target)) setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])
      return h('span', { className: 'fh-help', ref: rootRef },
        h('button', {
          type: 'button',
          className: 'fh-help-btn',
          'aria-label': tx('helpLabel'),
          'aria-expanded': open,
          onClick: () => setOpen(value => !value),
        }, '?'),
        open
          ? h('span', { className: 'fh-help-bubble', role: 'tooltip' }, props.text)
          : null,
      )
    }

    /** 上下文预算可视化：阈值条 + 行为分段条 + 图例。 */
    function BudgetBars(props) {
      const tx = props.tx
      const budget = props.budget
      const thresholdRows = buildThresholdRows(tx, budget)
      const segments = buildBehaviorSegments(tx, budget)
      const leftSegments = segments.filter(item => item.anchor === 'left')
      const rightSegments = segments.filter(item => item.anchor === 'right')
      const segmentNode = item => h('span', {
        key: item.key,
        className: 'fh-bar-seg',
        'data-segment': item.key,
        'data-anchor': item.anchor,
        title: `${item.label} ${formatNumber(item.value)} tokens`,
        style: { width: item.width, background: item.color },
      })
      return h('div', { className: 'fh-budget', 'data-budget-bars': '1' },
        h('div', { className: 'fh-budget-head' },
          h('span', { className: 'fh-budget-title' }, tx('budgetTitle')),
          h('span', { className: 'fh-budget-scale' }, tx('budgetLimit', { tokens: formatNumber(budget.contextWindow) })),
        ),
        h('div', { className: 'fh-budget-rows' },
          h('div', { className: 'fh-budget-group', 'data-budget-group': 'threshold' },
            h('span', { className: 'fh-budget-group-title' }, tx('budgetGroupThreshold')),
            thresholdRows.map(row => h('div', { className: 'fh-bar-row', 'data-bar-row': 'threshold', key: row.key },
              h('div', { className: 'fh-bar-meta' },
                h('span', { className: 'fh-bar-label' },
                  h('span', { className: 'fh-bar-dot', style: { background: row.color } }),
                  h('span', null, row.label),
                ),
                h('span', { className: 'fh-bar-value' }, `${formatNumber(row.value)} tokens · ${percentOf(row.value, budget.contextWindow)}`),
              ),
              h('div', { className: 'fh-bar-track' },
                h('span', {
                  className: 'fh-bar-fill',
                  style: { width: widthPercent(row.value, budget.contextWindow), background: row.color },
                }),
              ),
            )),
          ),
          h('div', { className: 'fh-budget-group', 'data-budget-group': 'behavior' },
            h('span', { className: 'fh-budget-group-title' }, tx('budgetGroupBehavior')),
            h('div', { className: 'fh-bar-track is-behavior', 'data-budget-behavior': '1' },
              leftSegments.map(segmentNode),
              h('span', { className: 'fh-bar-spacer', 'data-budget-spacer': '1', key: 'spacer' }),
              rightSegments.map(segmentNode),
            ),
          ),
        ),
        h('div', { className: 'fh-legend' },
          h('span', { className: 'fh-legend-title' }, tx('budgetLegend')),
          segments.map(item => h('span', { key: item.key, className: 'fh-legend-item', 'data-legend-segment': item.key },
            h('span', { className: 'fh-bar-dot', style: { background: item.color } }),
            h('span', null, item.label),
            h('span', { className: 'fh-legend-val' }, formatNumber(item.value)),
          )),
        ),
      )
    }

    /** 优先使用宿主翻译函数，缺失或返回 key 时回退到内置中文文案。 */
    function useTranslate(props) {
      return useCallback((key, vars) => {
        let text
        try {
          text = typeof props.t === 'function' ? props.t(key) : undefined
        } catch {
          text = undefined
        }
        if (typeof text !== 'string' || text === '' || text === key) {
          text = Object.prototype.hasOwnProperty.call(zh, key) ? zh[key] : key
        }
        return interpolate(text, vars)
      }, [props.t])
    }

    /** 从宿主注入的 useSessions 读取会话状态；没有时返回 undefined。 */
    function useSessionState(props) {
      const hook = props !== null && props !== undefined ? props.useSessions : undefined
      if (typeof hook === 'function') return hook(state => state)
      return undefined
    }

    /**
     * 插件入口：注册 locale，读取配置表单，向 settings.section 槽位注册设置页。
     */
    function apply(ctx) {
      const locale = ctx.locale
      if (typeof locale?.register === 'function') {
        ctx.effect(() => locale.register(NS, { zh, en, ja, de, fr, es, pt, ru }), 'freehand-like-settings: locale')
      }
      const boundTranslate = typeof locale?.bind === 'function'
        ? locale.bind(NS)
        : (key) => (Object.prototype.hasOwnProperty.call(zh, key) ? zh[key] : key)
      const form = ctx.configForms.get(ROW_ID)

      /** 设置页主组件：管理草稿、模型目录、预算预览和日志清理状态。 */
      function SettingsPage(props) {
        const tx = useTranslate(props)
        const sessionsState = useSessionState(props)
        // 表单快照与草稿状态；draft 为 null 表示尚未初始化。
        const [snapshot, setSnapshot] = useState(() => form.getSnapshot())
        const [draft, setDraft] = useState(null)
        const [baseline, setBaseline] = useState(null)
        const [saving, setSaving] = useState(false)
        const [errors, setErrors] = useState([])
        const [notice, setNotice] = useState('')
        // 模型目录、官方默认值、日志统计等远端状态。
        const [modelState, setModelState] = useState({
          loading: true,
          stateError: '',
          catalogError: '',
          models: [],
          defaultModel: null,
          defaults: null,
          defaultsError: '',
          logs: { dirs: [], files: 0, bytes: 0, activeFiles: 0 },
        })
        // 模型窗口信息缓存（以 routeKey 为键）以及界面临时状态。
        const [modelInfo, setModelInfo] = useState({})
        const [editingIndex, setEditingIndex] = useState(null)
        const [confirmClear, setConfirmClear] = useState(false)
        const [clearing, setClearing] = useState(false)
        const [cleanupNotice, setCleanupNotice] = useState('')
        const [cleanupError, setCleanupError] = useState('')
        // 已请求过的模型信息 key，避免重复请求；seededRevision 记录草稿对应的配置版本。
        const infoCache = useRef(new Map())
        const seededRevision = useRef(undefined)
        const sessionInfo = deriveMainSession(sessionsState)
        // 当前会话（包括新会话）实际选择的模型优先；会话状态暂未提供模型时才用目录默认值兜底。
        const previewTarget = sessionInfo.model !== null ? sessionInfo.model : modelState.defaultModel
        const previewProvider = previewTarget !== null ? previewTarget.provider : ''
        const previewModel = previewTarget !== null ? previewTarget.model : ''
        // 脏检查：把当前草稿与已保存基线分别转成 ops 再比较。
        const dirty = draft !== null && baseline !== null
          && draftHasChanges(draft, baseline, modelState.defaults)

        // 订阅配置表单变化；外部保存或热更新后同步快照。
        useEffect(() => form.subscribe(() => setSnapshot(form.getSnapshot())), [form])

        useEffect(() => {
          // 快照就绪且当前没有未保存修改时，用最新快照重新填充草稿。
          if (snapshot.status !== 'ready' || snapshot.value === undefined) return
          if (draft === null || (!dirty && seededRevision.current !== snapshot.revision)) {
            const next = draftFromSnapshot(snapshot, modelState.defaults)
            setDraft(next)
            setBaseline(next)
            seededRevision.current = snapshot.revision
          }
        }, [snapshot, draft, dirty, modelState.defaults])

        // 按需拉取模型窗口信息；结果写入缓存和 state，失败也缓存为 found:false。
        const ensureModelInfo = useCallback((provider, model) => {
          if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') return
          const key = routeKey(provider, model)
          if (infoCache.current.has(key)) return
          infoCache.current.set(key, 'loading')
          setModelInfo(prev => ({ ...prev, [key]: { loading: true } }))
          requestJson(`/model-info?provider=${encodeURIComponent(provider)}&model=${encodeURIComponent(model)}`)
            .then((data) => {
              infoCache.current.set(key, data)
              setModelInfo(prev => ({ ...prev, [key]: data }))
            })
            .catch((error) => {
              const data = {
                found: false,
                provider,
                model,
                reason: error instanceof Error ? error.message : String(error),
              }
              infoCache.current.set(key, data)
              setModelInfo(prev => ({ ...prev, [key]: data }))
            })
        }, [])

        // 读取 /state：模型目录、默认模型、官方默认值和日志统计。
        const loadModelState = useCallback(async () => {
          try {
            const data = await requestJson('/state')
            const nextLogs = isPlainObject(data.logs)
              ? {
                  dirs: Array.isArray(data.logs.dirs) ? data.logs.dirs : [],
                  files: typeof data.logs.files === 'number' ? data.logs.files : 0,
                  bytes: typeof data.logs.bytes === 'number' ? data.logs.bytes : 0,
                  activeFiles: typeof data.logs.activeFiles === 'number' ? data.logs.activeFiles : 0,
                }
              : { dirs: [], files: 0, bytes: 0, activeFiles: 0 }
            setModelState({
              loading: false,
              stateError: '',
              catalogError: typeof data.modelCatalogError === 'string' ? data.modelCatalogError : '',
              models: Array.isArray(data.models) ? data.models : [],
              defaultModel: isPlainObject(data.defaultModel)
                && typeof data.defaultModel.provider === 'string'
                && typeof data.defaultModel.model === 'string'
                ? { provider: data.defaultModel.provider, model: data.defaultModel.model }
                : null,
              defaults: isPlainObject(data.defaults) ? data.defaults : null,
              defaultsError: typeof data.defaultsError === 'string' ? data.defaultsError : '',
              logs: nextLogs,
            })
          } catch (error) {
            setModelState(prev => ({
              ...prev,
              loading: false,
              stateError: error instanceof Error ? error.message : String(error),
            }))
          }
        }, [])

        // 首次挂载时加载远端状态。
        useEffect(() => { void loadModelState() }, [loadModelState])

        useEffect(() => {
          // 当前预览模型和所有模型覆盖项都按需补拉窗口信息。
          if (previewProvider !== '' && previewModel !== '') ensureModelInfo(previewProvider, previewModel)
        }, [previewProvider, previewModel, ensureModelInfo])

        useEffect(() => {
          if (draft === null) return
          for (const row of draft.modelPolicies) {
            const provider = trim(row.provider)
            const model = trim(row.model)
            if (provider !== '' && model !== '') ensureModelInfo(provider, model)
          }
        }, [draft, ensureModelInfo])

        // 草稿更新辅助：清空旧的提示和错误。
        const updateField = useCallback((key, value) => {
          setDraft(prev => prev === null ? prev : { ...prev, [key]: value })
          setNotice('')
          setErrors([])
        }, [])

        // 自动压缩总开关：切换即写入配置生效，不跟「保存设置」走，也不动其他字段。
        const toggleAuto = useCallback(async (next) => {
          if (saving || snapshot.status !== 'ready' || snapshot.writable === false) return
          setErrors([])
          setNotice('')
          try {
            const accepted = next ? await form.unset('auto') : await form.set('auto', false)
            if (!accepted) setErrors([tx('conflict')])
          } catch (error) {
            setErrors([tx('saveFailed', { message: error instanceof Error ? error.message : String(error) })])
          }
        }, [saving, snapshot, form, tx])

        // MCP 放行开关：同样切换即写入配置生效。
        const toggleMcp = useCallback(async (field, next) => {
          if (saving || snapshot.status !== 'ready' || snapshot.writable === false) return
          setErrors([])
          setNotice('')
          try {
            const accepted = await form.set(field, next)
            if (!accepted) setErrors([tx('conflict')])
          } catch (error) {
            setErrors([tx('saveFailed', { message: error instanceof Error ? error.message : String(error) })])
          }
        }, [saving, snapshot, form, tx])

        // 摘要模型是 provider/model 成对字段，这里统一更新。
        const updateSummaryModel = useCallback((next) => {
          setDraft(prev => prev === null ? prev : {
            ...prev,
            summarizationProvider: next === null ? '' : next.provider,
            summarizationModel: next === null ? '' : next.model,
          })
          setNotice('')
          setErrors([])
        }, [])

        // 更新某条模型覆盖的局部字段。
        const updatePolicy = useCallback((index, patch) => {
          setDraft(prev => {
            if (prev === null) return prev
            const modelPolicies = prev.modelPolicies.map((row, rowIndex) =>
              rowIndex === index ? { ...row, ...patch } : row)
            return { ...prev, modelPolicies }
          })
          setNotice('')
          setErrors([])
        }, [])

        // 新增模型覆盖并立即展开编辑。
        const addPolicy = useCallback(() => {
          if (draft === null) return
          const nextIndex = draft.modelPolicies.length
          setDraft(prev => prev === null ? prev : {
            ...prev,
            modelPolicies: [...prev.modelPolicies, emptyPolicyDraft()],
          })
          setEditingIndex(nextIndex)
          setNotice('')
          setErrors([])
        }, [draft])

        // 删除模型覆盖，并修正正在编辑的索引。
        const removePolicy = useCallback((index) => {
          setDraft(prev => prev === null ? prev : {
            ...prev,
            modelPolicies: prev.modelPolicies.filter((_, rowIndex) => rowIndex !== index),
          })
          setEditingIndex(prev => {
            if (prev === null) return null
            if (prev === index) return null
            return prev > index ? prev - 1 : prev
          })
          setNotice('')
          setErrors([])
        }, [])

        // 恢复默认：清空所有覆盖，让占位符显示官方默认值。
        const resetDraft = useCallback(() => {
          setDraft(defaultsDraft())
          setEditingIndex(null)
          setNotice('')
          setErrors([])
        }, [])

        // 放弃修改：回到最近一次已保存快照。
        const discardChanges = useCallback(() => {
          let next
          if (snapshot.status === 'ready' && snapshot.value !== undefined) {
            next = draftFromSnapshot(snapshot, modelState.defaults)
            seededRevision.current = snapshot.revision
          } else {
            next = defaultsDraft()
          }
          setDraft(next)
          setBaseline(next)
          setEditingIndex(null)
          setNotice('')
          setErrors([])
        }, [snapshot, modelState.defaults])

        // 校验并提交修改；成功则更新基线，冲突时提示用户重试。
        const save = useCallback(async () => {
          if (draft === null || saving || !snapshot.writable || snapshot.status !== 'ready') return
          const prepared = prepareSave(draft, modelState.defaults)
          if (!prepared.ok) {
            setErrors(prepared.errors)
            setNotice('')
            return
          }
          setSaving(true)
          setErrors([])
          setNotice('')
          try {
            const accepted = await form.mutate(prepared.ops, snapshot.revision)
            if (accepted) {
              setBaseline(draft)
              setEditingIndex(null)
              setNotice(tx('saved'))
            } else {
              setErrors([tx('conflict')])
            }
          } catch (error) {
            setErrors([tx('saveFailed', { message: error instanceof Error ? error.message : String(error) })])
          } finally {
            setSaving(false)
          }
        }, [draft, saving, snapshot, form, tx, modelState.defaults])

        // 打开清理确认框前先清空上一次结果。
        const openCleanup = useCallback(() => {
          setCleanupNotice('')
          setCleanupError('')
          setConfirmClear(true)
        }, [])

        // 清理进行中禁止关闭确认框。
        const closeCleanup = useCallback(() => {
          if (clearing) return
          setConfirmClear(false)
          setCleanupError('')
        }, [clearing])

        // 调用 /clear-logs，并根据返回统计刷新界面。
        const confirmCleanup = useCallback(async () => {
          if (clearing) return
          setClearing(true)
          setCleanupError('')
          setCleanupNotice('')
          try {
            const data = await requestJson('/clear-logs', { method: 'POST' })
            const result = isPlainObject(data.result) ? data.result : {}
            const files = typeof result.clearedFiles === 'number' ? result.clearedFiles : 0
            const freed = typeof result.freedBytes === 'number' ? result.freedBytes : 0
            const skipped = typeof result.skippedActive === 'number' ? result.skippedActive : 0
            const failed = Array.isArray(result.failed) ? result.failed.length : 0
            let message = tx('cleanupDone', { files, bytes: formatBytes(freed) })
            if (skipped > 0) message += tx('cleanupSkipped', { count: skipped })
            if (failed > 0) message += tx('cleanupPartial', { count: failed })
            setCleanupNotice(message)
            if (isPlainObject(data.logs)) {
              setModelState(prev => ({
                ...prev,
                logs: {
                  dirs: Array.isArray(data.logs.dirs) ? data.logs.dirs : prev.logs.dirs,
                  files: typeof data.logs.files === 'number' ? data.logs.files : prev.logs.files,
                  bytes: typeof data.logs.bytes === 'number' ? data.logs.bytes : prev.logs.bytes,
                  activeFiles: typeof data.logs.activeFiles === 'number' ? data.logs.activeFiles : prev.logs.activeFiles,
                },
              }))
            } else {
              await loadModelState()
            }
            setConfirmClear(false)
          } catch (error) {
            setCleanupError(tx('cleanupError', { message: error instanceof Error ? error.message : String(error) }))
          } finally {
            setClearing(false)
          }
        }, [clearing, loadModelState, tx])

        // 加载/不可用/未初始化时只渲染最小占位，避免访问空草稿。
        if (snapshot.status === 'loading') {
          return h('div', { className: 'fh-settings' },
            h('style', null, CSS),
            h('p', { className: 'fh-muted fh-empty-pad' }, tx('loading')),
          )
        }
        if (snapshot.status === 'unavailable') {
          return h('div', { className: 'fh-settings' },
            h('style', null, CSS),
            h('h2', { className: 'fh-title' }, tx('title')),
            h('p', { className: 'fh-banner fh-banner-warn' }, tx('unavailable')),
          )
        }
        if (draft === null) {
          return h('div', { className: 'fh-settings' },
            h('style', null, CSS),
            h('p', { className: 'fh-muted fh-empty-pad' }, tx('loading')),
          )
        }
        if (modelState.loading) {
          return h('div', { className: 'fh-settings' },
            h('style', null, CSS),
            h('p', { className: 'fh-muted fh-empty-pad' }, tx('loading')),
          )
        }

        // 合并默认值，计算全局预览、摘要模型显示名和可写状态。
        const defaults = isPlainObject(modelState.defaults) ? modelState.defaults : null
        const defaultsReady = defaults !== null
        const writable = snapshot.writable !== false && defaultsReady
        // 开关类设置不依赖压缩默认值加载，可写性只看配置行本身。
        const canToggle = snapshot.writable !== false && snapshot.status === 'ready'
        const userLayer = readUserLayer(snapshot)
        const autoEnabled = !hasOwnValue(userLayer, 'auto') || userLayer.auto !== false
        const eagerAllowed = !hasOwnValue(userLayer, 'mcpAllowEager') || userLayer.mcpAllowEager !== false
        const onDemandAllowed = !hasOwnValue(userLayer, 'mcpAllowOnDemand') || userLayer.mcpAllowOnDemand !== false
        const models = modelState.models
        const previewKey = previewTarget !== null ? routeKey(previewTarget.provider, previewTarget.model) : ''
        const previewInfo = previewKey === '' ? undefined : modelInfo[previewKey]
        // 默认值随模型窗口与最大输出变化：预览优先使用当前模型返回的默认值。
        const previewDefaults = isPlainObject(previewInfo?.defaults) ? previewInfo.defaults : defaults
        const globalEff = defaultsReady ? effectiveGlobalsFromDraft(draft, previewDefaults) : null
        // 自定义方案必须与当前会话模型完全同 provider + model，才视为命中。
        const previewPolicy = previewTarget !== null
          ? draft.modelPolicies.find(row => policyMatchesTarget(row, previewTarget))
          : undefined
        const hasPreviewPolicy = previewPolicy !== undefined
        const previewPolicyEff = hasPreviewPolicy && globalEff !== null
          ? effectivePolicyFromDraft(previewPolicy, globalEff, previewDefaults, draft)
          : null
        const previewEffective = hasPreviewPolicy ? previewPolicyEff : globalEff
        const previewBudget = previewEffective === null
          ? { status: 'unavailable' }
          : computeBudget(previewEffective, previewInfo)
        const previewName = previewTarget !== null
          ? (modelDisplayName(models, previewTarget) || previewTarget.model || tx('modelUnavailable'))
          : tx('modelUnavailable')
        const fallbackSummaryName = previewTarget !== null
          ? previewName
          : (modelState.loading ? tx('loading') : tx('modelUnavailable'))
        const globalSummaryTarget = globalEff !== null
          && globalEff.summaryProvider !== '' && globalEff.summaryModel !== ''
          ? { provider: globalEff.summaryProvider, model: globalEff.summaryModel } : null
        const previewSummaryTarget = hasPreviewPolicy && previewPolicyEff !== null
          && previewPolicyEff.summaryProvider !== '' && previewPolicyEff.summaryModel !== ''
          ? { provider: previewPolicyEff.summaryProvider, model: previewPolicyEff.summaryModel } : null
        const summaryControlTarget = hasPreviewPolicy ? previewSummaryTarget : globalSummaryTarget
        const summaryControlName = summaryControlTarget !== null
          ? (modelDisplayName(models, summaryControlTarget) || summaryControlTarget.model)
          : fallbackSummaryName
        const followCustomPlaceholder = hasPreviewPolicy ? tx('followCustom') : null
        const followCustomInputOptions = { disabled: hasPreviewPolicy, muted: hasPreviewPolicy }
        const globalFixedRetainEntered = trim(draft.retainTokens) !== ''

        let previewText = ''
        if (!defaultsReady) {
          previewText = tx('defaultsUnavailableShort')
        } else if (previewTarget !== null) {
          if (previewBudget.status === 'loading') previewText = tx('previewLoading')
          else if (previewBudget.status === 'unavailable') previewText = tx('previewUnavailable')
          else if (previewBudget.status === 'error') previewText = tx('previewNoRoom')
          else previewText = tx('previewTokens', { tokens: formatNumber(previewBudget.actualTrigger) })
        }

        const logs = isPlainObject(modelState.logs)
          ? modelState.logs
          : { dirs: [], files: 0, bytes: 0, activeFiles: 0 }

        // 生成统一风格的受控文本输入框。
        const textInput = (value, onChange, options) => {
          const opts = options === undefined ? {} : options
          return h('input', {
            className: `fh-input${opts.muted === true ? ' is-default' : ''}`,
            type: 'text',
            inputMode: opts.inputMode,
            value,
            placeholder: opts.placeholder,
            spellCheck: false,
            autoComplete: 'off',
            disabled: !writable || opts.disabled === true,
            'aria-label': opts.label,
            onChange: event => onChange(event.target.value),
          })
        }

        // 覆盖项未单独设置保留策略时，固定保留占位符只继承全局的固定 token 值；
        // 全局按比例保留时这里保持“—”，不再把比例换算成 token 冒充固定保留。
        const policyRetainTokensPlaceholder = (row, policyEff) => {
          if (policyEff === null) return tx('defaultsUnavailableShort')
          if (trim(row.retainRatio) !== '') return '—'
          return policyEff.retention.mode === 'tokens' ? String(policyEff.retention.tokens) : '—'
        }

        // 渲染单张模型覆盖卡：标题、预算条、指标 chips 与可折叠编辑器。
        const renderPolicyCard = (row, index) => {
          const target = trim(row.provider) !== '' && trim(row.model) !== ''
            ? { provider: trim(row.provider), model: trim(row.model) } : null
          const rowFixedRetainEntered = trim(row.retainTokens) !== ''
          const entry = findModelEntry(models, target)
          const title = target !== null
            ? ((entry !== undefined && typeof entry.name === 'string' && entry.name !== '') ? entry.name : target.model)
            : tx('chooseModel')
          const meta = target !== null
            ? [entry !== undefined ? (entry.providerName || target.provider) : target.provider, target.model].filter(Boolean).join(' · ')
            : ''
          const policyKey = target !== null ? routeKey(target.provider, target.model) : ''
          const info = policyKey === '' ? undefined : modelInfo[policyKey]
          const policyDefaults = isPlainObject(info?.defaults) ? info.defaults : previewDefaults
          const policyEff = globalEff === null ? null : effectivePolicyFromDraft(row, globalEff, policyDefaults, draft)
          // 摘要模型留空时的默认值：本卡片选择的模型（未选择模型时退回预览模型）。
          const policySummaryDefaultProvider = trim(row.provider)
          const policySummaryDefaultModel = trim(row.model)
          const policySummaryDefaultTarget = policySummaryDefaultProvider !== '' && policySummaryDefaultModel !== ''
            ? { provider: policySummaryDefaultProvider, model: policySummaryDefaultModel }
            : null
          const policySummaryDefaultName = policySummaryDefaultTarget !== null
            ? (modelDisplayName(models, policySummaryDefaultTarget) || policySummaryDefaultTarget.model)
            : fallbackSummaryName
          const budget = policyEff === null ? { status: 'unavailable' } : computeBudget(policyEff, info)
          const summaryTarget = policyEff !== null
            && policyEff.summaryProvider !== '' && policyEff.summaryModel !== ''
            ? { provider: policyEff.summaryProvider, model: policyEff.summaryModel } : null
          const summaryDisplay = summaryTarget !== null
            ? (modelDisplayName(models, summaryTarget) || summaryTarget.model)
            : fallbackSummaryName
          const editing = editingIndex === index
          const policySummaryValue = trim(row.summarizationProvider) !== '' && trim(row.summarizationModel) !== ''
            ? { provider: trim(row.summarizationProvider), model: trim(row.summarizationModel) } : null
          let budgetNode
          if (policyEff === null) {
            budgetNode = h('p', { className: 'fh-hint' }, tx('defaultsUnavailableShort'))
          } else if (target === null) {
            budgetNode = h('p', { className: 'fh-hint' }, tx('budgetNoInfo'))
          } else if (budget.status === 'loading') {
            budgetNode = h('p', { className: 'fh-hint' }, tx('budgetLoading'))
          } else if (budget.status === 'unavailable') {
            budgetNode = h('p', { className: 'fh-hint' }, tx('budgetNoWindow'))
          } else if (budget.status === 'error') {
            budgetNode = h('p', { className: 'fh-hint' }, tx('budgetNoRoom'))
          } else {
            budgetNode = h(BudgetBars, { tx, effective: policyEff, budget })
          }
          const ph = value => policyEff === null ? tx('defaultsUnavailableShort') : value
          const chips = policyEff === null ? [] : [
            [tx('chipTrigger'), ratioText(policyEff.thresholdRatio)],
            [tx('chipRetain'), policyEff.retention.mode === 'tokens'
              ? `${formatNumber(policyEff.retention.tokens)} tokens` : ratioText(policyEff.retention.ratio)],
            [tx('chipSummaryLimit'), `${formatNumber(policyEff.maxTokens)} tokens`],
            [tx('chipSummaryModel'), summaryDisplay],
            [tx('chipRetries'), `${policyEff.compactionRetries} / ${policyEff.maxOverflowRetries}`],
          ]
          if (budget.status === 'ready') {
            chips.push([tx('chipWindow'), `${formatNumber(budget.contextWindow)} tokens`])
            chips.push([tx('chipMaxOutput'), `${formatNumber(budget.maxOutput)} tokens`])
          }
          const editor = editing ? h('div', { className: 'fh-policy-editor' },
            h('div', { className: 'fh-field fh-field-wide' },
              h('span', { className: 'fh-label' }, tx('policyModel')),
              h(ModelPicker, {
                tx,
                models,
                value: target,
                disabled: !writable,
                emptyLabel: tx('chooseModel'),
                label: tx('policyModel'),
                onChange: next => updatePolicy(index, {
                  provider: next === null ? '' : next.provider,
                  model: next === null ? '' : next.model,
                }),
              }),
            ),
            h('div', { className: 'fh-field fh-field-wide' },
              h('span', { className: 'fh-label' }, tx('summaryModel')),
              h(ModelPicker, {
                tx,
                models,
                value: policySummaryValue,
                disabled: !writable,
                emptyLabel: policySummaryDefaultName,
                label: tx('summaryModel'),
                onChange: next => updatePolicy(index, {
                  summarizationProvider: next === null ? '' : next.provider,
                  summarizationModel: next === null ? '' : next.model,
                }),
              }),
            ),
            h('div', { className: 'fh-grid' },
              h('label', { className: 'fh-field' },
                h('span', { className: 'fh-label' }, tx('thresholdRatio')),
                textInput(row.thresholdRatio, value => updatePolicy(index, { thresholdRatio: value }), {
                  inputMode: 'decimal',
                  placeholder: ph(policyEff === null ? '' : ratioInputText(policyEff.thresholdRatio)),
                  label: tx('thresholdRatio'),
                }),
              ),
              h('label', { className: 'fh-field' },
                h('span', { className: 'fh-label' }, tx('headroomTokens')),
                textInput(row.headroomTokens, value => updatePolicy(index, { headroomTokens: value }), {
                  inputMode: 'numeric',
                  placeholder: ph(policyEff === null ? '' : String(policyEff.headroomTokens)),
                  label: tx('headroomTokens'),
                }),
              ),
              h('label', { className: 'fh-field' },
                h('span', { className: 'fh-label' }, tx('retainRatio')),
                textInput(row.retainRatio, value => updatePolicy(index, { retainRatio: value }), {
                  inputMode: 'decimal',
                  placeholder: ph(rowFixedRetainEntered
                    ? '—'
                    : (policyEff !== null && policyEff.retention.mode === 'ratio'
                        ? ratioInputText(policyEff.retention.ratio) : '—')),
                  disabled: rowFixedRetainEntered,
                  muted: rowFixedRetainEntered,
                  label: tx('retainRatio'),
                }),
              ),
              h('label', { className: 'fh-field' },
                h('span', { className: 'fh-label' }, tx('retainTokens')),
                textInput(row.retainTokens, value => updatePolicy(index, { retainTokens: value }), {
                  inputMode: 'numeric',
                  placeholder: policyRetainTokensPlaceholder(row, policyEff),
                  label: tx('retainTokens'),
                }),
              ),
              h('label', { className: 'fh-field' },
                h('span', { className: 'fh-label' }, tx('maxTokens')),
                textInput(row.maxTokens, value => updatePolicy(index, { maxTokens: value }), {
                  inputMode: 'numeric',
                  placeholder: ph(policyEff === null ? '' : String(policyEff.maxTokens)),
                  label: tx('maxTokens'),
                }),
              ),
              h('label', { className: 'fh-field' },
                h('span', { className: 'fh-label' }, tx('planRetries')),
                textInput(row.planRetries, value => updatePolicy(index, { planRetries: value }), {
                  inputMode: 'numeric',
                  placeholder: ph(policyEff === null ? '' : String(policyEff.planRetries)),
                  label: tx('planRetries'),
                }),
              ),
              h('label', { className: 'fh-field' },
                h('span', { className: 'fh-label' }, tx('compactionRetries')),
                textInput(row.compactionRetries, value => updatePolicy(index, { compactionRetries: value }), {
                  inputMode: 'numeric',
                  placeholder: ph(policyEff === null ? '' : String(policyEff.compactionRetries)),
                  label: tx('compactionRetries'),
                }),
              ),
              h('label', { className: 'fh-field' },
                h('span', { className: 'fh-label' }, tx('maxOverflowRetries')),
                textInput(row.maxOverflowRetries, value => updatePolicy(index, { maxOverflowRetries: value }), {
                  inputMode: 'numeric',
                  placeholder: ph(policyEff === null ? '' : String(policyEff.maxOverflowRetries)),
                  label: tx('maxOverflowRetries'),
                }),
              ),
            ),
          ) : null

          return h('div', { className: 'fh-policy', key: `${index}-${target !== null ? `${target.provider}/${target.model}` : 'empty'}`, 'data-model-policy': String(index) },
            h('div', { className: 'fh-policy-summary' },
              h('div', { className: 'fh-policy-head' },
                h('div', { className: 'fh-policy-heading' },
                  h('div', { className: 'fh-policy-name-row' },
                    h('span', { className: 'fh-policy-name' }, title),
                    h('span', { className: 'fh-pill' }, tx('policyScheme')),
                  ),
                ),
                h('div', { className: 'fh-policy-actions' },
                  h(AppButton, {
                    variant: 'ghost',
                    size: 'sm',
                    disabled: !writable,
                    onClick: () => setEditingIndex(editing ? null : index),
                  }, editing ? tx('collapse') : tx('edit')),
                  h(AppButton, {
                    variant: 'ghost',
                    size: 'sm',
                    danger: true,
                    disabled: !writable,
                    onClick: () => removePolicy(index),
                  }, tx('remove')),
                ),
              ),
              meta !== '' ? h('span', { className: 'fh-policy-meta' }, meta) : null,
            ),
            budgetNode,
            budget.status === 'ready' && budget.retainWarning
              ? h('p', { className: 'fh-warn' }, tx('retainWarning', {
                  tokens: formatNumber(budget.retainTokens),
                  threshold: formatNumber(budget.actualTrigger),
                }))
              : null,
            h('div', { className: 'fh-chips' },
              chips.map(([label, value], chipIndex) => h('span', { className: 'fh-chip', key: chipIndex },
                h('span', { className: 'fh-chip-label' }, label),
                h('span', { className: 'fh-chip-value' }, value),
              )),
            ),
            editor,
          )
        }

        return h('div', { className: 'fh-settings', 'data-freehand-settings': '1' },
          h('style', null, CSS),
          h('div', { className: 'fh-header' },
            h('h2', { className: 'fh-title' }, tx('title')),
          ),
          !defaultsReady
            ? h('p', { className: 'fh-banner fh-banner-warn' },
                modelState.defaultsError !== ''
                  ? tx('defaultsUnavailable', { message: modelState.defaultsError })
                  : tx('defaultsUnavailableShort'))
            : (!writable ? h('p', { className: 'fh-banner fh-banner-warn' }, tx('readonly')) : null),

          h('section', { className: 'fh-card', 'data-settings-section': 'main' },
            h('section', { className: 'fh-section', 'data-settings-section': 'auto' },
              h('div', { className: 'fh-switch-row' },
                h('div', { className: 'fh-switch-copy' },
                  h('div', { className: 'fh-title-row' },
                    h('h3', { className: 'fh-section-title' }, tx('sectionAuto')),
                    h(HelpTip, { tx, text: tx('autoHint') }),
                  ),
                ),
                h(ToggleSwitch, {
                  checked: autoEnabled,
                  onChange: next => { void toggleAuto(next) },
                  label: tx('autoLabel'),
                  disabled: !canToggle || saving,
                }),
              ),
            ),

            h('section', { className: 'fh-section', 'data-settings-section': 'trigger' },
              h('div', { className: 'fh-section-head' },
                h('h3', { className: 'fh-section-title' }, tx('sectionTrigger')),
              ),
              h('p', { className: 'fh-preview', 'data-freehand-preview': '1' },
                previewTarget !== null
                  ? h('span', { className: 'fh-model-badge', 'data-preview-model': previewTarget.model }, previewName)
                  : h('span', { className: 'fh-muted' }, modelState.loading ? tx('loading') : tx('previewModelUnavailable')),
                previewText !== '' ? h('span', null, previewText) : null,
              ),
              h('div', { className: 'fh-grid' },
                h('label', { className: 'fh-field' },
                  h('span', { className: 'fh-label' }, tx('thresholdRatio')),
                  textInput(draft.thresholdRatio, value => updateField('thresholdRatio', value), {
                    inputMode: 'decimal',
                    placeholder: followCustomPlaceholder ?? (defaultsReady ? ratioInputText(previewDefaults.thresholdRatio) : tx('defaultsUnavailableShort')),
                    ...followCustomInputOptions,
                    label: tx('thresholdRatio'),
                  }),
                ),
                h('label', { className: 'fh-field' },
                  h('span', { className: 'fh-label' }, tx('headroomTokens')),
                  textInput(draft.headroomTokens, value => updateField('headroomTokens', value), {
                    inputMode: 'numeric',
                    placeholder: followCustomPlaceholder ?? (defaultsReady ? String(previewDefaults.headroomTokens) : tx('defaultsUnavailableShort')),
                    ...followCustomInputOptions,
                    label: tx('headroomTokens'),
                  }),
                ),
                h('label', { className: 'fh-field' },
                  h('span', { className: 'fh-label' }, tx('retainRatio')),
                  textInput(draft.retainRatio, value => updateField('retainRatio', value), {
                    inputMode: 'decimal',
                    placeholder: followCustomPlaceholder ?? (globalFixedRetainEntered
                      ? '—'
                      : (defaultsReady
                          ? (typeof previewDefaults.retainTokens === 'number' ? '—' : ratioInputText(previewDefaults.retainRatio))
                          : tx('defaultsUnavailableShort'))),
                    ...followCustomInputOptions,
                    disabled: hasPreviewPolicy || globalFixedRetainEntered,
                    muted: hasPreviewPolicy || globalFixedRetainEntered,
                    label: tx('retainRatio'),
                  }),
                ),
                h('label', { className: 'fh-field' },
                  h('span', { className: 'fh-label' }, tx('retainTokens')),
                  textInput(draft.retainTokens, value => updateField('retainTokens', value), {
                    inputMode: 'numeric',
                    placeholder: followCustomPlaceholder ?? (defaultsReady
                      ? (typeof previewDefaults.retainTokens === 'number' ? String(previewDefaults.retainTokens) : '—')
                      : tx('defaultsUnavailableShort')),
                    ...followCustomInputOptions,
                    label: tx('retainTokens'),
                  }),
                ),
                h('label', { className: 'fh-field' },
                  h('span', { className: 'fh-label' }, tx('maxTokens')),
                  textInput(draft.maxTokens, value => updateField('maxTokens', value), {
                    inputMode: 'numeric',
                    placeholder: followCustomPlaceholder ?? (defaultsReady ? String(previewDefaults.maxTokens) : tx('defaultsUnavailableShort')),
                    ...followCustomInputOptions,
                    label: tx('maxTokens'),
                  }),
                ),
              ),
            ),

            h('section', { className: 'fh-section', 'data-settings-section': 'summary' },
              h('div', { className: 'fh-section-head' },
                h('h3', { className: 'fh-section-title' }, tx('sectionSummary')),
              ),
              h('div', { className: 'fh-grid' },
                h('div', { className: 'fh-field fh-field-wide' },
                  h('span', { className: 'fh-label' }, tx('summaryModel')),
                  h(ModelPicker, {
                    tx,
                    models,
                    value: summaryControlTarget,
                    muted: hasPreviewPolicy,
                    disabled: !writable || hasPreviewPolicy,
                    emptyLabel: hasPreviewPolicy ? summaryControlName : fallbackSummaryName,
                    label: tx('summaryModel'),
                    onChange: updateSummaryModel,
                  }),
                ),
                h('label', { className: 'fh-field' },
                  h('span', { className: 'fh-label' }, tx('planRetries')),
                  textInput(draft.planRetries, value => updateField('planRetries', value), {
                    inputMode: 'numeric',
                    placeholder: followCustomPlaceholder ?? (defaultsReady ? String(previewDefaults.planRetries) : tx('defaultsUnavailableShort')),
                    ...followCustomInputOptions,
                    label: tx('planRetries'),
                  }),
                ),
                h('label', { className: 'fh-field' },
                  h('span', { className: 'fh-label' }, tx('compactionRetries')),
                  textInput(draft.compactionRetries, value => updateField('compactionRetries', value), {
                    inputMode: 'numeric',
                    placeholder: followCustomPlaceholder ?? (defaultsReady ? String(previewDefaults.compactionRetries) : tx('defaultsUnavailableShort')),
                    ...followCustomInputOptions,
                    label: tx('compactionRetries'),
                  }),
                ),
                h('label', { className: 'fh-field' },
                  h('span', { className: 'fh-label' }, tx('maxOverflowRetries')),
                  textInput(draft.maxOverflowRetries, value => updateField('maxOverflowRetries', value), {
                    inputMode: 'numeric',
                    placeholder: followCustomPlaceholder ?? (defaultsReady ? String(previewDefaults.maxOverflowRetries) : tx('defaultsUnavailableShort')),
                    ...followCustomInputOptions,
                    label: tx('maxOverflowRetries'),
                  }),
                ),
              ),
            ),

            h('section', { className: 'fh-section', 'data-settings-section': 'custom' },
              h('div', { className: 'fh-section-head' },
                h('h3', { className: 'fh-section-title' }, tx('sectionCustom')),
                h(HelpTip, { tx, text: tx('customHint') }),
              ),
              modelState.catalogError !== ''
                ? h('p', { className: 'fh-hint' }, tx('modelCatalogError', { message: modelState.catalogError }))
                : null,
              draft.modelPolicies.length === 0
                ? h('p', { className: 'fh-muted' }, tx('noPolicies'))
                : h('div', { className: 'fh-policy-list' },
                    draft.modelPolicies.map((row, index) => renderPolicyCard(row, index))),
              h('div', null,
                h(AppButton, {
                  variant: 'outline',
                  size: 'sm',
                  disabled: !writable,
                  onClick: addPolicy,
                }, tx('addPolicy')),
              ),
            ),

            errors.length > 0
              ? h('div', { className: 'fh-banner fh-banner-error', role: 'alert' },
                  h('div', null, tx('validationTitle')),
                  h('ul', null, errors.map((message, index) => h('li', { key: index }, message))),
                )
              : null,
            notice !== ''
              ? h('p', { className: 'fh-banner fh-banner-success', role: 'status' }, notice)
              : null,

            h('div', { className: 'fh-footer' },
              h('div', { className: 'fh-footer-status', 'data-unsaved-hint': dirty ? '1' : '0' },
                dirty ? h('span', { className: 'fh-hint' }, tx('unsaved')) : null),
              h('div', { className: 'fh-actions' },
                h(AppButton, {
                  variant: 'ghost',
                  size: 'sm',
                  disabled: !writable,
                  onClick: resetDraft,
                }, tx('reset')),
                h(AppButton, {
                  variant: 'outline',
                  size: 'sm',
                  disabled: !writable || !dirty || saving,
                  onClick: discardChanges,
                }, tx('discard')),
                h(AppButton, {
                  variant: 'primary',
                  size: 'md',
                  disabled: !writable || !dirty || saving,
                  onClick: () => { void save() },
                  'data-save-settings': '1',
                }, saving ? tx('saving') : tx('save')),
              ),
            ),
          ),

          h('section', { className: 'fh-card', 'data-settings-section': 'mcp' },
            h('div', { className: 'fh-section-head' },
              h('h3', { className: 'fh-section-title' }, tx('sectionMcp')),
            ),
            h('section', { className: 'fh-section', 'data-settings-section': 'mcp-eager' },
              h('div', { className: 'fh-switch-row' },
                h('div', { className: 'fh-switch-copy' },
                  h('div', { className: 'fh-title-row' },
                    h('span', { className: 'fh-switch-label' }, tx('allowEagerLabel')),
                    h(HelpTip, { tx, text: tx('allowEagerHint') }),
                  ),
                ),
                h(ToggleSwitch, {
                  checked: eagerAllowed,
                  onChange: next => { void toggleMcp('mcpAllowEager', next) },
                  label: tx('allowEagerLabel'),
                  disabled: !canToggle || saving,
                }),
              ),
            ),
            h('section', { className: 'fh-section', 'data-settings-section': 'mcp-on-demand' },
              h('div', { className: 'fh-switch-row' },
                h('div', { className: 'fh-switch-copy' },
                  h('div', { className: 'fh-title-row' },
                    h('span', { className: 'fh-switch-label' }, tx('allowOnDemandLabel')),
                    h(HelpTip, { tx, text: tx('allowOnDemandHint') }),
                  ),
                ),
                h(ToggleSwitch, {
                  checked: onDemandAllowed,
                  onChange: next => { void toggleMcp('mcpAllowOnDemand', next) },
                  label: tx('allowOnDemandLabel'),
                  disabled: !canToggle || saving,
                }),
              ),
            ),
          ),

          h('section', { className: 'fh-card', 'data-settings-section': 'cleanup' },
            h('div', { className: 'fh-cleanup-head' },
              h('div', { className: 'fh-cleanup-copy' },
                h('div', { className: 'fh-title-row' },
                  h('h3', { className: 'fh-section-title' }, tx('cleanupTitle')),
                  h(HelpTip, { tx, text: tx('cleanupDesc') }),
                ),
              ),
              h(AppButton, {
                variant: 'ghost',
                size: 'sm',
                disabled: clearing,
                onClick: () => { void loadModelState() },
              }, tx('cleanupRefresh')),
            ),
            modelState.loading
              ? h('p', { className: 'fh-muted' }, tx('loading'))
              : h(React.Fragment, null,
                  h('div', { className: 'fh-cleanup-stats' },
                    h('strong', { 'data-log-files': String(logs.files) }, tx('cleanupStats', {
                      files: logs.files,
                      bytes: formatBytes(logs.bytes),
                    })),
                    logs.activeFiles > 0
                      ? h('span', null, tx('cleanupActive', { count: logs.activeFiles }))
                      : null,
                  ),
                  Array.isArray(logs.dirs) && logs.dirs.length > 0
                    ? h('p', { className: 'fh-path', title: logs.dirs.join('\n') }, tx('cleanupDirs', { dirs: logs.dirs.join(' · ') }))
                    : null,
                  modelState.stateError !== ''
                    ? h('p', { className: 'fh-banner fh-banner-warn' }, tx('stateError', { message: modelState.stateError }))
                    : null,
                  cleanupNotice !== ''
                    ? h('p', { className: 'fh-banner fh-banner-success', role: 'status' }, cleanupNotice)
                    : null,
                  h('div', { className: 'fh-actions' },
                    h(AppButton, {
                      variant: 'outline',
                      size: 'sm',
                      danger: true,
                      disabled: clearing || logs.files <= 0,
                      onClick: openCleanup,
                    }, tx('cleanupButton')),
                    logs.files === 0 ? h('span', { className: 'fh-hint' }, tx('cleanupNoLogs')) : null,
                  ),
                ),
          ),

          h(AppModal, {
            open: confirmClear,
            onClose: closeCleanup,
            title: tx('cleanupConfirmTitle'),
            closeLabel: tx('close'),
            description: logs.activeFiles > 0
              ? tx('cleanupConfirmBodyActive', { files: logs.files, bytes: formatBytes(logs.bytes), count: logs.activeFiles })
              : tx('cleanupConfirmBody', { files: logs.files, bytes: formatBytes(logs.bytes) }),
            footer: h(React.Fragment, null,
              h(AppButton, {
                variant: 'outline',
                size: 'md',
                disabled: clearing,
                onClick: closeCleanup,
              }, tx('cleanupCancel')),
              h(AppButton, {
                variant: 'ghost',
                size: 'md',
                danger: true,
                disabled: clearing || logs.files <= 0,
                onClick: () => { void confirmCleanup() },
              }, clearing ? tx('cleanupWorking') : tx('cleanupConfirm')),
            ),
          }, h(React.Fragment, null,
            cleanupError !== '' ? h('p', { className: 'fh-modal-error', role: 'alert' }, cleanupError) : null,
            h('p', { className: 'fh-hint' }, tx('cleanupModalScope')),
          )),
        )
      }

      // 仅在 freehand-like-settings 设置行由 Host 提供时注册设置页；
      // 关闭该组件后设置页随之消失，preset 本体不受影响。
      ctx.effect(() => ctx.configForms.whileServed([ROW_ID], () =>
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: ROW_ID,
          order: 60,
          label: () => boundTranslate('title'),
          locale: NS,
          inject: () => ({}),
        }, SettingsPage))), 'freehand-like-settings: page')
    }

    // 声明客户端依赖并导出插件入口。
    return {
      inject: ['slots', 'locale', 'configForms'],
      apply,
    }
  },
})
