# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | **日本語** | [Deutsch](README.de.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

DSH 向けの「Freehand 風」Agent preset スイートで、2 つのモードを提供します：

| モード | id | 呼び出し方式 |
| --- | --- | --- |
| Freehand 風モード | `freehand-like` | ネイティブな直接ツール呼び出し |
| Freehand 風 PTC モード | `freehand-like-ptc` | モデルは `run_code` だけを直接呼び、プログラム内で `tools.*` を通じてツールを呼び出す |

2 つのモードは、同じ Shell、バックグラウンド jobs、`read_image`、オンデマンド MCP ローダー、skills、プロンプト、token 水位、完全な出力ログ、圧縮設定を共有します。

## 機能

- **ネイティブモード `freehand-like`**：ネイティブ shell ツール（`bash` / `pwsh` など、実際に登録された名前で識別）、バックグラウンドジョブ、`job_output` / `job_list` / `job_kill`、`read_image`、ファイルシステム skills、agent instructions、時間コンテキスト。ツール定義の description は `<tool-contract>` に剥がされ（ホストに包まれた宣言は `origin` チェーンまたは同名+パラメータ構造の照合で元の定義を找回して description を補完、見つからない場合は一度だけ warn）、`default` / `examples` はネイティブのパラメータ schema に残り、contract では重複して注入されません。
- **PTC モード `freehand-like-ptc`**：ルートレジストリをプラグイン内蔵のコンパクト PTC registry に置き換え、モデルが直接見る入口は `run_code` だけになります。プログラム内では生成された `tools.*` 宣言を通じて同じツール群を呼び出します。`tools:sdk` システムプロンプトには呼び出しフレーム（シグネチャ/型）だけを残し、ツールとパラメータの注釈は `<tool-contract>` コンテキストメッセージに移します。
- **制御されたプロンプト**：既定では公式 minimal preset の persona prefix を読み込み、`prompt.basePrompt` で上書きできます。ホストのランタイムコンテキストを無効にし、ペルソナ節、MCP ツール説明節、および本プラグインが生成するコンパクトな `tools:sdk` 呼び出しフレームだけを残します。ツール/パラメータの注釈は同じ bindings スナップショットから `<tool-contract>` の永続コンテキストメッセージとして描画されます。変化時はシステムプロンプトの置換通知の言い回しに従い、圧縮で隠された後は現在のスナップショットから再構築されます。
- **ツールゲート**：ネイティブと PTC の両ルートで同じ許可リスト（基本ツール、現在の preset スコープで実際に登録された shell ツール、オンデマンド MCP ローダー）を使用します。PTC ではプログラム内の `tools.*` バインディングを制限します。
- **Skills**：利用可能なスキルカタログを自動注入し、変化したときだけ更新します。カタログのヒントはモードごとの実際の呼び出し方を示します（ネイティブは `skill({ name: "<name>" })`、PTC は `run_code` 内で `await tools.skill({ name: "<name>" })`）。`/skill-name` のスラッシュ展開をサポートし、`skill({ name })` ロードツールも提供します（公式 `dsh-tool-skill` のツール定義と呼び出しセマンティクスに従います。そのスキルカタログと `/name` 処理は読み込まず、カタログは本プラグインが管理します）。
- **Token 水位**：ユーザーメッセージ、時間コンテキスト、またはランタイムコンテキストの注入後に `[dsh-meter]` 行を追加します。同じバッチには 1 行だけ注入し、スキルカタログ、スキル呼び出し、agent instructions の重複を除去します。
- **完全な出力ログ**：shell ジョブは `$DSH_HOME/freehand-like/logs/<session>/jobs/<job>.log` に書き込まれ、spill ファイルをコピーし、結果にパスを含めます。PTC 子呼び出しは `subCallId` で関連付けられます。出力のある独立した `run_code` だけが `run_code-*.log` を追加で書き込みます。
- **圧縮設定**：設定ページで自動圧縮の有効化、トリガー比率、安全余量、保持方針、要約モデル、モデルごとの上書きを設定できます。両モードで同じ設定を共有します。
- **設定ページとクリーンアップ**：Web 設定ページでコンテキスト予算を可視化します。クリーンアップ API はプラグインが登録した出力ディレクトリの `<session>/jobs/*.log` だけを対象にし、まだ書き込み中のアクティブファイルはスキップします。

## 環境要件

- DSH `>=0.3.0-rc.2 <1.0.0-0`
- Node 22（開発/パッケージング）
- プラグインはホストパッケージをインストールしません。`@deepseek-ai/*` は DSH が提供し、オプション peer `@deepseek-ai/dsh` のみ宣言します。

## インストール

npm またはプライベート registry に公開した後：

```bash
dsh plugin --profile web add dsh-preset-freehand-like
```

ソースからローカルでパッケージング：

```bash
pnpm pack
# 生成された tgz を dsh plugin --profile web add <file> でインストール
```

## 設定

`cordis.patch.yml` は 2 つのコンポーネント行を挿入します：

- `freehand-like-settings`：Web 設定ページ UI のみを提供
- `preset-freehand-like`：設定サービスと HTTP API を提供し、2 つの Agent preset を登録

`preset-freehand-like` の `config.plugins` はネイティブモードのプラグイン一覧です。`lib/preset.js` は `freehand-like` を登録し、続けて同じ一覧を再利用して `tool-registry-native` だけをプラグイン内蔵の PTC registry（`lib/ptc-registry.js`）に置き換え、`freehand-like-ptc` を登録します。`freehand-like-settings` を無効にしても設定ページが隠れるだけで、両モードの設定読み込みには影響しません。

`freehand-like` プリセットはプラットフォームに応じて `tool-bash` / `tool-pwsh` を宣言します。Windows では `tool-pwsh` が既定で有効になり、その他のプラットフォームでは `tool-bash` が既定で有効になります。DSH はこれをトップレベルで有効な shell ツールと統合します。`shell-registry` は実際に登録されたツール名を記録し、gate と output-log はその実際の名前を使います。

```yaml
# プロンプト
freehand-like-prompt:
  basePrompt: null          # null は公式 minimal preset の persona prefix を読むことを意味する

# ツールゲート
freehand-like-gate:
  allowLoadTools: true
  loaderPattern: '^mcp__[A-Za-z0-9_-]+__load_tools$'

# 水位
freehand-like-meter:
  enabled: true
  includeContextWindow: true
  includeCacheWrite: false

# スキルカタログとスラッシュ呼び出し
freehand-like-skills:
  enabled: true
  maxDescriptionChars: 500
  slashInvocation: true

# 完全な出力ログ
freehand-like-output-log:
  enabled: true
  # outputDir を省略すると $DSH_HOME/freehand-like/logs を使用
  # 相対パスはパッケージルートを基準に解決
```

圧縮パラメータは設定ページで構成され、最終的には公式 `BasicCompactionEngine` によって検証され、既定値が補完されます：

| フィールド | 説明 |
| --- | --- |
| `auto` | 自動圧縮を有効にするか。手動 `/compact` には影響しない |
| `thresholdRatio` | コンテキストウィンドウのトリガー比率、`(0, 1]` |
| `headroomTokens` | 安全余量、非負整数 |
| `retainRatio` / `retainTokens` | 原文保持方針、どちらか一方を選択 |
| `maxTokens` | 要約出力の上限、正の整数 |
| `summarizationProvider` / `summarizationModel` | 要約モデル、ペアで指定 |
| `compactionRetries` | 目標に届かなかった後の再試行回数 |
| `maxOverflowRetries` | 実際に上限を超えた後の回復回数 |
| `modelPolicies` | `provider + model` ごとに上記フィールドを上書き |

## HTTP API

設定ページは次の同一オリジンエンドポイントを使用します：

| メソッド | パス | 説明 |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | モデルカタログ、既定モデル、ログ統計、公式の既定圧縮値 |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | 単一モデルのコンテキストウィンドウと既定の最大出力 |
| `POST` | `/freehand-like-settings/clear-logs` | 本プラグインが生成したログを削除。クロスサイトリクエストは 403 を返す |

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `cordis.patch.yml` | 設定ページ行、基本 preset 設定、プラグイン順序を注入 |
| `lib/index.js` | 設定ページ UI のホスト行、自動フォームポリシー |
| `lib/preset.js` | `freehand-like` / `freehand-like-ptc` を登録し、設定サービスと HTTP API を提供 |
| `lib/settings-service.js` | 設定の読み込み/検証、ホット更新、モデル照会、ルート登録 |
| `lib/prompt.js` | ペルソナ prefix、システムプロンプトのフィルタ、PTC プロンプト節の保持 |
| `lib/ptc-sdk.js` | 実際の bindings から `tools:sdk` 呼び出しフレームと `<tool-contract>` 注釈テキストを分離 |
| `lib/ptc-registry.js` | コンパクト PTC root registry。同じステップの bindings スナップショットをキャッシュし、ツール契約注入を登録 |
| `lib/native-registry.js` | ネイティブ compact root registry。description を剥がし、`default` / `examples` を保持。スナップショット取得時は `origin` チェーンまたは同名+構造照合で元の定義を找回して description を補完し、見つからない場合は一度だけ warn、`<tool-contract>` 用 |
| `lib/tool-contract.js` | `<tool-contract>` コンテキスト注入、セクションごとの置換通知（`tools:sdk` / `tools:native`）、圧縮後の再構築 |
| `lib/gate.js` | ネイティブ/PTC のツール許可リストと `tools.restrict` ゲート |
| `lib/shell-registry.js` | 各 scope で実際に登録された shell ツール名を記録。gate / output-log で共有 |
| `lib/compaction.js` | 公式圧縮エンジンを継承し、リアルタイム設定を接続 |
| `lib/official-compaction.js` | 公式エンジンを使って既定の圧縮設定を解決 |
| `lib/preset-agents.js` | agent が現在の preset scope に属するかを判定 |
| `lib/meter.js` | token 水位の注入と重複コンテキストの整理 |
| `lib/skills.js` | スキルカタログ注入（ヒントはモードごとの呼び出し方を示す）、`/skill-name` 展開、`skill` ツールの接続 |
| `lib/skill-tool.js` | 公式 `dsh-tool-skill` の定義とセマンティクスに従うプラグイン内の `skill({ name })` ツール。本プラグインのスキルカタログと `ctx.skills` を再利用 |
| `lib/output-log.js` | shell と PTC 子呼び出しの完全な出力ログ |
| `lib/log-cleanup.js` | ログのスキャン、クリーンアップ、アクティブファイルの保護 |
| `lib/settings-schema.js` | 設定フォームの Schemastery schema |
| `lib/settings.js` | 設定の読み込み、検証、解決 |
| `lib/settings-route.js` | 設定ページの HTTP ルート |
| `locale/`、`locale/preset/` | ルート行と preset 行の多言語コンポーネント紹介 |
| `client.js` | Web 設定ページ UI、予算の可視化、クリーンアップ確認ダイアログ |

## セキュリティ境界

- ツールゲートは、preset ツリーの基本ツール（本プラグインの skills コンポーネントが有効な場合は `skill` を含む）、現在の preset スコープで実際に登録された shell ツール、および `loaderPattern` に一致する MCP ローダーだけを許可します。パッケージ名からのツール名マッピングは行いません。PTC では `tools.*` バインディングを制限し、`run_code` は入口そのものです。
- ホストプラグインが agent 自身のスコープに直接追加した他のツール（例：`dsh-cua` 有効時の `cua_run_code`）は本プラグインのゲート対象外です。
- ログクリーンアップは本プラグインが登録した出力ディレクトリ配下の `<session>/jobs/*.log` という名前のファイルだけを処理し、セッション、設定、skills、その他のディレクトリを削除しません。
- アクティブなログは `registerActiveLog` で登録され、クリーンアップ時にスキップされます。
- `/freehand-like-settings/clear-logs` はクロスサイトリクエストを拒否します。

## 開発チェック

```bash
find . -path ./node_modules -prune -o -path ./logs -prune -o \
  \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 -n1 node --check
```

## License

MIT

