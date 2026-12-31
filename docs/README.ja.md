# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | **日本語** | [Deutsch](README.de.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

DeepSeek Harness（DSH）向けの最小構成 Agent プリセットプラグインです。有効にすると、新規セッションのプリセット一覧に次の 2 つが追加されます：

- **Freehand 風モード**（`freehand-like`）：プラットフォームの shell、バックグラウンドジョブ、`read_image` を直接利用します。
- **Freehand 風 PTC モード**（`freehand-like-ptc`）：`run_code` だけを公開し、プログラム内で同じ機能を呼び出します。

両プリセットには、制御されたシステムプロンプト、スキルカタログ、トークン水位、完全なツール出力ログ、コンテキスト剪定圧縮（CONTEXT PRUNING）、圧縮設定ページ、ログのクリーンアップが含まれます。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

> 着想元：<https://github.com/microsoft/FreeHand>

対応 DSH：`>=0.3.0-rc.2 <1.0.0-0`。

## インストールと有効化

DSH のプラグインページからこのディレクトリ/リポジトリをインストールするか、CLI でプロファイルに追加します：

```bash
dsh plugin --profile <profile> add <プラグインディレクトリまたはリポジトリ>
```

npm からパッケージ名で直接インストールすることもできます（バージョンを指定しない場合は最新版がインストールされます）：

```bash
dsh plugin --profile <profile> add dsh-preset-freehand-like
```

`<profile>` は `desktop` や `web` などです。インストールして有効化した後、DSH を再起動または更新し、新規セッションの Agent プリセットで **Freehand 風モード** または **Freehand 風 PTC モード** を選択します。他のプリセットは変更されません。

## 実際の動作

### プリセットと利用可能なツール

| 機能 | Freehand 風モード | Freehand 風 PTC モード |
| --- | --- | --- |
| 直接ツール | プラットフォーム shell（Windows は `pwsh`、それ以外は `bash`）、`read_image`、`job_output`、`job_list`、`job_kill`、パターンに一致する MCP ローダー | `run_code` のみ |
| Shell | 直接呼び出し | プログラム内で `tools.pwsh` または `tools.bash` を呼び出し |
| 画像読み取り | `read_image` | `tools.read_image` |
| バックグラウンドジョブ | `job_output` / `job_list` / `job_kill` | `tools.job_output` / `tools.job_list` / `tools.job_kill` |
| スキル読み込み | `skill` ツールなし。カタログがスキルの場所を示し、テキストファイルは shell で読む | `tools.skill({ name })` |
| ランタイム依存関係 | 提供なし | `tools.load_workspace_dependencies`（デスクトッププロファイルかつ `DSH_PRIMARY_RUNTIME` が存在する場合のみマウント） |
| ランタイム API 検査 | 提供なし | `tools.cordis_inspect`（読み取り専用） |
| MCP | 設定ページの 2 つのスイッチで判定：eager サーバーとオンデマンドサーバーを個別にオン／オフでき、既定ではどちらも許可。オンデマンドをオフにすると読み込まれたツールも撤回 | 同じローダーと読み込まれたツールをプログラム内で呼び出し可能 |
| ファイル読み書き/編集 | `read` / `write` / `edit` / `apply_patch` なし。テキストファイル操作は shell 経由 | 同上 |

補足：

- 両モードとも `tool-fs` では `readImage` のみ有効なので、画像は読めますが、テキストファイルの読み書きは shell 経由で行います。
- トップレベルプロファイルおよび現在のプリセットスコープで登録されている shell ツールは、実際の登録名で認識され、ホワイトリストに統合されます。
- PTC モードでは、モデルから見えるのは `run_code` のみです。その他の機能はプログラム内の `tools.*` バインディングとしてのみ現れます。

### システムプロンプト

- 既定では、DSH 公式 minimal プリセットのペルソナプレフィックスを読み込みます（`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` または `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`）。
- プラグイン設定 `prompt.basePrompt` で固定テキストに上書きできます。
- ホスト既定の runtime-context システムセクション注入を無効にします。
- システムプロンプト組み立て時には、ペルソナプレフィックス（1 回のみ）、`behavior:progress-updates`（ホストが当該プラグインを提供する場合）、`tools:sdk`（PTC のツール署名）、`ui:deliverable-file-references`（PTC のみ、present を含む文は除去）だけを残します。その他の追加システムプロンプトセクションは `<tool-contract>` に入ります。

### ツール契約 `<tool-contract>`

- ネイティブモード：モデルに見えるツール定義から `description` を外し、その他の schema は保持します。ツールとパラメータの説明および動作指針は `<tool-contract>` で提供します。
- PTC モード：`tools:sdk` には公式の固定説明とコンパクトな `declare const tools` 型署名だけを残します。`run_code` の `description` とパラメータ説明は空にし、ツール説明・パラメータ説明・既定値・例・動作指針は `<tool-contract>` に置きます。
- PTC 制限モード（`confine`）では、内側の `tools.*` バインディングに呼び出しごとのサンドボックス昇格パラメータ（`sandbox_permissions`、`justification` など）を公開しません。昇格フィールドと同名の `required` 項目はバインディング schema から除去されます。
- ツール集合が変わると、契約メッセージは置換通知付きで再発行されます。ツールが削除されると失効通知を発行します。圧縮で古い契約メッセージが隠された場合、次のステップで現在のツールスナップショットから再構築されます。
- 契約内容は SHA-256 ダイジェストで重複排除され、内容が変わらなければ再注入されません。

### トークン水位

ユーザーメッセージ、時間コンテキスト、またはランタイムコンテキストをきっかけに、各ターンで `<system-reminder>` を 1 回注入します。例：

```text
<system-reminder>
[dsh-meter] turn 1 step 1 | context ~12,345 / 128,000 tokens | in 900 (cached 500) out 120
</system-reminder>
```

- turn/step、推定コンテキストトークン、コンテキストウィンドウ（無効化可能）、入力トークン（キャッシュ読み取りを含む。キャッシュ書き込みは任意で有効化）、出力トークンを表示します。
- 同一バッチでは水位を 1 件だけ注入します。重複するスキル呼び出しと同一の `AGENTS.md` 指示は除去されます。
- スキル呼び出し展開メッセージは水位の後ろへ移動します。
- コストと経過時間のフィールドは含みません。
- コンテキスト圧力は `sessionProjections` から取得し、取得できない場合は `tokenMeter.measure()` にフォールバックします。

### スキルカタログと `/skill-name`

- 管理対象の各 agent は pre-step で利用可能なスキルを取得します。スキル一覧が変わったときだけ `<system-reminder>` カタログを注入または更新し、エントリは `- 名前: 説明 (場所)` 形式で、説明は既定で 500 文字に切り詰めます。
- ネイティブモードではファイルシステムディレクトリ内のスキルのみを残します（`.asar` アーカイブ内のスキルは除外）。PTC モードではモデル呼び出し可能なすべてのスキルを残します。
- ユーザーメッセージ内の `/skill-name`（小文字英字、数字、ハイフン）は、対応するスキルの完全な説明に展開されます。ユーザー呼び出し可能なスキルである必要があり、同じ名前・同じ形式は 1 回だけ展開されます。
- PTC モードでは `tools.skill({ name })` でスキル全文をオンデマンド読み込みできます。ネイティブモードでは `skill` ツールを公開せず、カタログに `SKILL.md` のパスを表示し、モデルは shell で読み取ります。
- ホストが実行ホストの切り替えを禁止し、現在のホスト情報がある場合、スキルカタログは場所なし・URL・現在のホスト上のスキルだけを残し、スキル位置にクロスホストの `host` を含めません。切り替えが許可されている場合、欠落した `host` はローカル別名で補完されます。

### 完全な出力ログ

既定ディレクトリ：`$DSH_HOME/freehand-like/logs`（`DSH_HOME` 未設定時は `~/.dsh/freehand-like/logs`）。

- バックグラウンドジョブのログ：`<出力ディレクトリ>/<sessionId>/jobs/<jobId>.log`
  - ヘッダーに `job_id`、`session_id`、`kind`、`started_at`、`tool_call_id`、コマンドを記録。
  - 本文はカーソルに従って完全な出力を継続的に書き込み。
  - フッターに `status`、`finished_at`、`exit_code`、`detail`、`cause`、spill サイドカーファイルのパスを記録。
- インメモリリングバッファがデータを失った場合、ホストの spill ファイルを同ディレクトリのサイドカーへ自動コピー：
  - `<jobId>.stdout.log`
  - `<jobId>.stderr.log`
  - 複数ストリームの場合は `<jobId>.stream-N.log`
- サブツール呼び出しがなく実際の出力がある純粋な `run_code` 出力は、`<出力ディレクトリ>/<sessionId>/jobs/run_code-<callId>.log` に書き込みます。description、コード、出力を含みます。
- ツール結果の最初のテキストブロック前にログ通知を挿入します：
  - 実行中：`[freehand-like live output: <path>]`
  - 完全：`[freehand-like full output: <path>]`
  - メインログが一部欠落しているがサイドカーあり：`[freehand-like full output: <sidecar>]` と `[freehand-like main log (partial): <main>]`
  - 欠落かつ spill ファイルなし：`[freehand-like output log (incomplete; no spill file): <path>]`
- ログファイルは `0600` 権限で作成します。書き込み中のアクティブファイルはクリーンアップ時にスキップします。

### コンテキスト剪定圧縮（CONTEXT PRUNING）

- **範囲と入力**：最初のシステム以外のメッセージから、保持する直近テールの手前まで。先頭のシステムメッセージは含まれず、ツール呼び出しと結果の組は分割せず、少なくとも最新のメッセージを 1 件残します。入力はシステムメッセージ、リクエストのツール定義、範囲内の元のメッセージに、末尾の剪定指示を加えたものです。
- **リスト形式**：`#0` は `Session start [system]`（本文があれば `<text>` 付き、選択可能だが保持履歴には書き込まれません）。残りは内容順に `#1` から連番で、`Turn x Step y` を付けて本文は表示しません。役割は `[system]`、`[user]`、`[assistant]`、`[tool]`、その他の system メッセージも番号を継続して `[system]` と付け、ターン/ステップは `Turn ? Step ?`、保持される場合は `<session-history>` 内に `<|System|>` セグメントとして書き込まれます。型は `<text>`、`<image>`、`<file>`、`<unknown>`、その他の型名。空の text は `<text>` を出さず、本文のないアシスタントは `<assistant>` を使います。User 項目で `source.kind` が `user` でない場合は末尾に `<kind:<source.kind>>` を付けます（例：`<kind:agent-instructions>`、`<kind:freehand-like-meter>`）。
- **項目の分割**：本文のあるアシスタントは単独の `[assistant] <text>` 項目、ツール呼び出しと結果は単独の `[tool]` 項目にします。本文のないアシスタントではツール項目を `<assistant> [tool]` にします。アシスタント本文とツール項目は別々に選択し、別々に保持または削除します。
- **プロンプトの指針**：番号は選択可能項目の番号にすぎず、Turn/Step がメッセージのステップに対応します。削除は古くなった・重複した・置き換えられた内容に限ります。まだ関連するツール結果は保持し、長いものは `summary` で圧縮できます。
- **プランと置換**：モデルは JSON の保持プランのみを返し、`summary` は Tool 項目と `<kind:compact-checkpoint>` が付いた User 項目に許可します。プランと再試行のルールは変わりません。保持する履歴を元の順に組み立て、`<session-history>` で包んだ 1 本のユーザーメッセージとして元の区間を置き換えます。例：
  ```text
  Session start #0 [system] <text>
  Turn 1 Step 1 #1 [user] <image> <text>
  Turn 1 Step 1 #2 [user] <text> <kind:agent-instructions>
  Turn 1 Step 1 #3 [user] <text> <kind:freehand-like-meter>
  Turn 1 Step 1 #4 [assistant] <text>
  Turn 1 Step 1 #5 [tool]
  Turn 1 Step 2 #6 <assistant> [tool]
  ```

### 圧縮と設定ページ

設定ページは設定エリアに **Freehand 風モード** として登録され、順序は 60 です。設定ページ UI 行を無効にしてもページが隠れるだけで、保存済み設定とプリセット本体には影響しません。

- **自動圧縮**：既定ではオン。オフ時は自動圧力圧縮とオーバーフロー復旧を行いません。手動 `/compact` は常に利用可能です。リクエストが `max-tokens` 切り詰めで終了し、圧縮可能な履歴がある場合は再送されます（回数は `maxOverflowRetries` に制限）。再送前の圧縮は行いません。マスタースイッチは切り替えると即時反映され、「設定を保存」では送信されず、他の圧縮設定にも影響しません。
- **MCP ツールの許可**：2 つのスイッチは切り替えると即時反映されます（既定は両方オン、「設定を保存」では送信されません）。一括型（eager）を許可は eager サーバーの全ツールを直接ツール一覧に入れるかを制御し、オンデマンド型（on-demand）を許可は on-demand サーバーのローダーを使えるかを制御します。オフにするとローダーとすでに読み込まれたツールも取り戻されます。
- **既定パラメータ**：トリガー比率 100%、安全余量 `max(0, ウィンドウ − 2×出力予約)`、保持 0、圧縮結果過大の再試行、圧縮リクエスト上限超過の再試行、圧縮計画の再試行は各 1 回。要約出力上限を明示しない場合は、まず同じ階層またはグローバルで明示された安全余量を使い、それもなければ現在のセッションモデルの出力予約を使います（別の要約モデルを設定した場合はそのモデルの既定最大出力）。
- **出力予約 O**：リクエストヘッダーの `maxTokens` を優先し、なければモデルの `defaultMaxTokens`。O が欠落または 0 のときエンジンは `floor(ウィンドウ / 3)` にフォールバックし、`0 < O < ウィンドウ` を要求します。
- **トリガーと保持**：トリガー比率（%）、安全余量（トークン）、原文保持比率（%）または固定保持（トークン）、要約出力上限（トークン）。
- **要約と再試行**：要約モデル（provider/model をペアで選択。モデル別カードで未入力の場合はそのカードで選択したモデルを使用し、対応するカードがない場合はグローバルの明示設定を使用し、それも未入力なら現在のセッションモデルを使用）、圧縮結果過大の再試行回数、圧縮リクエスト上限超過の再試行回数、圧縮計画の再試行回数。
- **モデル別カスタム**：モデルごとに圧縮スキームカードを 1 枚。追加・編集・削除可能。要約モデルが未入力の場合はそのカードで選択したモデルをそのまま使用し、その他の未入力フィールドはまずグローバルの明示値を継承し、なければそのモデル自身の既定値を使います。要約出力上限が未入力の場合は、まず同じモデルカードまたはグローバルで明示された安全余量を使い、それでもなければモデルの出力予約にフォールバックします。
- **コンテキスト予算プレビュー**：現在のセッションモデル（取得できない場合はカタログの既定モデル）に基づき、ウィンドウ上限、モデル最大出力、安全余量、トリガー比率ライン、実際のトリガーポイント、原文保持、要約上限を描画します。
  - メッセージ予算 = コンテキストウィンドウ − モデル最大出力
  - 圧力予算 = メッセージ予算 − 安全余量
  - 実際のトリガーポイント = `min(floor(ウィンドウ × トリガー比率), 圧力予算)`
  - 原文保持は固定トークン、または `floor(実際のトリガーポイント × 保持比率)`
  - 原文保持が実際のトリガーポイント未満でない場合に警告を表示。
- **保存動作**：明示的に入力したフィールドだけを設定に書き込み、空フィールドは `unset` で上書きを解除し既定値を継承します。保存前に入力とモデル上書きの一意性を検証します。設定リビジョンが競合すると保存を拒否し、再試行を促します。
- **デフォルトに戻す / 変更を破棄 / 設定を保存**：それぞれ全上書きのクリア、最後に保存したスナップショットへ戻す、フォーム変更の送信を行います。
- **キャッシュをクリア**：このプラグインのログファイル数、合計サイズ、アクティブファイル数、ログディレクトリを表示します。統計を更新し、確認後、このプラグインが生成したログファイルだけを削除します。アクティブログをスキップし、空の `jobs/` とセッションディレクトリの削除を試みます。セッション、設定、skills、他プラグインのキャッシュには触れません。

設定ページのバックエンド API：

| メソッド | パス | 用途 |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | モデルカタログ、既定モデル、ログ統計、既定モデルから計算した圧縮既定値、エラー情報を返す |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | モデルのコンテキストウィンドウと既定最大出力を照会 |
| `POST` | `/freehand-like-settings/clear-logs` | 同一オリジンでログをクリアし、最新統計を返す |

## 設定項目

以下の設定は `cordis.patch.yml` の該当プラグイン行にあります。圧縮パラメータは設定ページで管理します。

| 設定パス | 既定値 | 効果 |
| --- | --- | --- |
| `prompt.basePrompt` | `null` | `null` のとき公式 minimal ペルソナプレフィックスを読む。空でない文字列のときそのテキストを使用 |
| `gate.allowLoadTools` | `true` | MCP 許可のマスタースイッチ：オフにすると 2 種類とも許可されず、設定ページの 2 つのスイッチはこれがオンのときだけ効きます |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | MCP ローダーツール名に一致する正規表現（設定が読めないときオンデマンドサーバー判定のフォールバック） |
| `skills.enabled` | `true` | スキルツールの登録、カタログ注入、スラッシュ展開を有効化 |
| `skills.slashInvocation` | `true` | `/skill-name` を展開するか |
| `skills.maxDescriptionChars` | `500` | スキルカタログ内の説明の最大文字数（最小 3） |
| `meter.enabled` | `true` | トークン水位を注入するか |
| `meter.includeContextWindow` | `true` | 水位に `/ コンテキストウィンドウ` を表示するか |
| `meter.includeCacheWrite` | `false` | 水位に `cache write` を表示するか |
| `output-log.enabled` | `true` | 完全な出力ログを書き込むか |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | ログルート。相対パスはパッケージルート基準で解決 |

`freehand-like-settings` 行の圧縮フィールド（`auto`、`thresholdRatio`、`headroomTokens`、`retainRatio`、`retainTokens`、`maxTokens`、`planRetries`、`summarizationProvider`、`summarizationModel`、`compactionRetries`、`maxOverflowRetries`、`modelPolicies`）は設定ページから書き込まれ、上記の固定既定値表には含まれません。`auto` の既定値は `true` です。行には MCP 許可フィールド（`mcpAllowEager`、`mcpAllowOnDemand`）もあり、設定ページの 2 つのスイッチが即時書き込み、既定値はどちらも `true` です。

## 互換性と制限

- 対応 DSH `>=0.3.0-rc.2 <1.0.0-0`。
- 追加の npm `dependencies` はありません。ホストパッケージは optional な `peerDependencies` として宣言され、DSH ホストから提供されます。
- 両モードともテキストファイルの読み書き/編集ツールを提供しません。ファイルの読み書きは shell 経由で行う必要があります。
- ネイティブモードは `skill`、`load_workspace_dependencies`、`cordis_inspect` を公開しません。後者 2 つは PTC モードでのみマウントされます。
- `load_workspace_dependencies` はデスクトッププロファイルかつ DSH 主ランタイム環境変数 `DSH_PRIMARY_RUNTIME` が存在する場合のみマウントされます。
- MCP ツールは設定ページの 2 つのスイッチで許可します：eager サーバー（一括型）と on-demand サーバー（オンデマンド型）を別々に切り替えられ、既定はどちらも許可；オンデマンドをオフにするとローダーとすでに読み込まれたツールも取り戻されます；設定が読めないときはローダーツールの有無でオンデマンドを判定します。
- 自動圧縮は既定でオンです。不要な場合は設定ページでオフにしてください。
- コンテキスト剪定圧縮は履歴を書き換えます。モデルが削除した事実、制約、ツール結果、思考過程は見えなくなり、ツール結果も短縮・要約・書き換えされることがあるため、重要な詳細が漏れることもあります。長期的に残したい制約は `AGENTS.md` などのワークスペースファイルに書いてください。
- 剪定後のメッセージは置換前の内容より厳密に小さくなければならず、そうでない場合は圧縮が失敗し置換は書き込まれません。再試行を使い切ってもトリガー点を上回る場合もエラーになります。
- 剪定出力が `maxTokens` で切り詰められた（`MAX_TOKENS`）場合や画像を出力した場合は、圧縮は失敗し、途中までの履歴は書き込まれません。
- 剪定プランが `planRetries` 回の再試行後も不正な場合、圧縮は失敗し、置換は書き込まれず元の履歴が保持されます。 失敗した各試行の使用量（入力/出力/キャッシュ読み書きトークン）をログに記録し、最終エラーに使用量の要約を含めます。
- 原文保持比率 `retainRatio` は 1 未満である必要があり、固定保持量はトリガー点に達してはいけません。安全余量と出力予約がウィンドウを埋め尽くす（圧力予算がない）場合、そのモデルの圧縮設定は拒否されます。
- 手動 `/compact` にはアイドル状態の agent が必要です。開いているターンや待機中の作業がある場合は拒否されます。
- 出力ログはディスクを消費し続けます。設定ページで手動クリーンアップしてください。アクティブログは削除できません。
- `prompt.basePrompt` が `null` の場合、公式 minimal プリセットに依存します。ホストに `@deepseek-ai/dsh-web-app` または `@deepseek-ai/dsh-sdk-preset` がなく、`basePrompt` も明示設定されていない場合、プラグインの読み込みは失敗します。
- PTC モードは公式 `PtcToolRegistry` のエントリ構造に依存します。上流の構造が変わった場合、プラグインは黙って縮退せず、有効化段階でエラーを出します。
- ホストツールの独立した動作指針は `<tool-contract>` に入ります。
- 予算プレビューはモデルの `defaultMaxTokens` を使用します。エンジンの出力予約はリクエストヘッダーの `maxTokens` を優先するため、両者が異なるとトリガーポイントが変わります。
- 設定ページは Schemastery schema で送信し、プラグイン実行時にさらに厳格な規則で再検証します。手動パッチで不正な組み合わせを書いた場合、`/state` は実行時の `validationError` を返さないため、ページ上では保存済みでもエンジンは旧設定を維持することがあります。
- `tools/change` 時のゲート更新に失敗すると、先に旧制限を解放して警告ログだけを記録します。ホストやカスタムプラグインが更新失敗を引き起こした場合、その agent は一時的にホワイトリスト制約を受けない可能性があります。
- `jobs` サービスを再読み込みすると、出力ログのクロージャ内の `disposed` がリセットされず、以降のログ出力が停止することがあります。プラグイン再読み込みまたはホスト再起動で復旧します。
- 完全な出力ログはコマンドと生の出力を記録し、機密情報を含む可能性があります。ファイル権限 `0600` だけで保護されるため、設定ページから手動で削除してください。

## 技術実装

### プラグイン行とプリセット登録

- `cordis.patch.yml` は `preset-freehand-like`（設定サービス、HTTP ルート、ネイティブ/PTC プリセット登録）と `freehand-like-settings`（Web 設定ページ UI 行ポリシーのみ）の 2 行を挿入します。
- `lib/preset.js` の `FreehandLikePreset` は初期化時に：
  1. shell 登録オブザーバーとシステムプロンプトセクションのオブザーバーをインストール；
  2. 設定サービスをマウント；
  3. ネイティブプリセットを登録；
  4. `derivePtcPlugins` でベースプラグインテーブルのネイティブルートレジストリを `ptc-registry` に置換し、PTC 専用プラグイン（`workspace-dependencies`、`tool-cordis`）を追加；
  5. PTC プリセットを登録；
  6. アンロード時に両プリセットを解放。
- 設定行が無効でも、プリセット行は Loader entry の設定から設定を読み続けるため、設定は有効のままです。

### プロンプト制御

- `lib/prompt.js` は `createRequire` / `import.meta.resolve` で公式 minimal プリセット YAML を特定・解析し、`persona.config.prefix` を抽出します。
- `systemPrompt.suppressRuntimeContext()` を呼び出し、ホストの runtime-context システムセクションを無効にします。
- `system-prompt/assemble` に prepend 優先度でフックし、`deployment:persona-prefix`、`behavior:progress-updates`、`tools:sdk`、`ui:deliverable-file-references`（PTC のみ、present を含む文は除去）だけを残します。ペルソナプレフィックスは 1 つに保ち、解析したテキストへ強制置換します。

### ツールゲート

- `lib/shell-registry.js` は `tools.register` と `systemPrompt.section` をラップします：実際に登録された shell ツール名（Cordis scope ごとにグループ化し、トップレベル名と scope チェーンを統合）と、`tool:*` / `mcp:<server>:tools` 動作指針セクションの帰属・テキストを記録します。
- `lib/mcp-modes.js` は MCP サーバーの eager/on-demand モード（設定行の `toolLoading`、次に `mcpManager`）と設定ページの 2 つのスイッチを読み取ります。ゲートとネイティブ/PTC ルートレジストリはこの判定を共有します。
- `lib/gate.js` はプリセット Loader ツリーから基本ツールを導出します：`tool-fs` 設定に対応するツール、jobs の 3 ツール、skills の `skill`、`workspace-dependencies` の `load_workspace_dependencies`、`tool-cordis` の `cordis_inspect`。
- `agent/created` と `tools/change` のたびに、現在のプリセット scope の agent に対してホワイトリストを計算し、`agent.ctx.tools.restrict({ allow })` を呼び出します。作成時は厳格に失敗ロールバック、ツール変更時は非厳格で 3 回再試行します。また `freehandLikeSettings` を購読し、設定変更時には再計算します。
- ネイティブモードは `NATIVE_BLOCKED_TOOLS` で `skill`、`load_workspace_dependencies`、`cordis_inspect` を除外します。

### コンパクトなツール定義とツール契約

- `lib/ptc-sdk.js`：公式 `renderToolsSdk` の固定冒頭を取得し、TypeScript 宣言フェンスで切り取ります。コンパクトな JSON Schema → TypeScript 型署名を自前で描画し、ツール/パラメータ注釈と動作指針（`- guidance:` 項目）も生成します。ホストが `projectBindingSchema` を提供する場合はこのエクスポートを `confine` 付きで使用し、そうでない場合は `projectToolSchema` を使用したうえで、`confine` 下ではホストの `ESCALATION_SCHEMA_FIELDS` に従って昇格フィールドと同名の `required` 項目を再帰的に除去します（読み取れない場合は `sandbox_permissions`、`justification` を使用）。
- `lib/ptc-registry.js`：公式 `PtcToolRegistry` を継承し、モデルに見える `run_code` エントリを空の説明・パラメータ説明なしに置換します。`renderSdk` はコンパクト署名を返し、同じ bindings スナップショットの注釈をエージェントごとのスナップショットに保存します。`bindings` / `declaredBindings` は MCP スイッチでフィルタし、`system-prompt/assemble` 後に今回の実際の sections で契約スナップショットを再構築します。
- `lib/native-registry.js`：公式 `NativeToolRegistry` を継承し、モデルに見える定義の `description: ''` と schema `description` の再帰的剥離を行い、MCP スイッチで `get` / `getAll` をフィルタします。実行コールバックは元の定義のまま保持し、`system-prompt/assemble` 時に `origin` チェーンまたは同名＋パラメータ構造検証で元定義を解決し、契約スナップショット（動作指針を含む、section 名 `tools:native`）を生成します。
- `lib/tool-contract.js`：`agent/pre-step` で同じステップのスナップショットを読み、ダイジェストが現在表示中の契約と異なる場合、`<tool-contract>` ユーザーメッセージを追加します。置換通知・失効通知をサポートし、`session.surface.replaceGeneration` と組み合わせて圧縮/置換後に再発行します（PTC の section 名は `tools:sdk`、ネイティブは `tools:native`）。

### スキル

- `lib/skills.js` はホストの `skills` サービスを再利用し、公式 `dsh-tool-skill` を読み込みません。これによりスキルカタログと `/name` ロジックの重複を避けます。
- `lib/skill-tool.js` は `skill` ツールを登録します：スキル名の検証、モデル呼び出し可能・利用可能の確認、`name`、`provider`、`resourceBase`、`content` の返却を行います。
- `lib/host-policy.js`：`canSwitchHosts` は `execHostPolicy.canSwitchHosts(session)` があればそれを優先し、なければ `toolExecHosts.allowHostSwitch` を読み、どちらもなければ `true` を返します。呼び出しが例外を投げた場合は警告を記録して `false` を返します。`localHostAlias` は `toolExecHosts.localAlias`、`execHostPolicy.localAlias`、`execHosts.localAlias` の順に取得します。`skills.js` / `skill-tool.js` は `usableSkill` と `locatedResourceBase` を共有します。現在のホストがあり切り替えが禁止されている場合、照会に `hostIsOnlyMachine: true` を付け、`resourceBase` なし、`kind: 'url'`、またはディレクトリ host が現在のホストと等しいスキルだけを許可します。ディレクトリ位置は禁止時には `host` を書かず、許可時には元の host を保持し、欠けていればローカル別名で補完します。
- カタログ注入とスラッシュ展開は `agent/pre-step` で行われます。カタログのダイジェストは SHA-256 ベースで、変化がなければ再注入しません。スキル呼び出しメッセージは水位プラグインが重複排除し末尾へ移動します。

### トークン水位

- `lib/meter.js` は preset scope を通じて、このプリセットの agent にだけリスナーを付けます。
- 指標は `sessionProjections` の `contextPressure` / `tokenUsage` を優先し、失敗時は `tokenMeter.measure()` にフォールバックします。
- 水位メッセージは `source.kind = 'freehand-like-meter'` を持ちます。ホストがステップ後に runtime-context を追記した場合、microtask で遅延水位を追加し、次のリクエストに入れます。
- 同一バッチ内でホスト公式のスキルカタログ（`skill-catalog`）、重複するスキル呼び出し、同一テキストの `agent-instructions` を削除します。このプラグイン自身のスキルカタログ（`freehand-like-skill-catalog`）はここでは整理されず、skills プラグインがダイジェストで維持します。

### 出力ログ

- `lib/output-log.js` は現在の preset scope の jobs イベントストリームを購読します。
- `session/event` の `tool/call`、`tool/ptc-dispatch-start`、`job/registered` を通じて toolCallId と jobId を関連付けます。
- `jobs.readAt(jobId, cursor, owner)` で出力を差分読み取りしてログに書き込みます。`lossy` 時はマーカーを書き、spill サイドカーファイルをコピーします。
- `tools/post-execute` 段階で、job の状態、サイドカー、純粋な `run_code` の有無に応じて、ログ通知をツール結果の最初のテキストブロック前に挿入します。
- メモリ内の関連表 `logRecords`、`jobPaths`、`pendingCallIds` はそれぞれ最新 4096 件まで保持します。
- `lib/log-cleanup.js` はホワイトリストのファイル名 `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$` のみを認識し、`<root>/<session>/jobs` だけを走査します。アクティブファイルをスキップしてから削除し、空ディレクトリを回収します。設定サービスは `scanOwnedLogsAsync` / `clearOwnedLogsAsync` で非同期にスキャンとクリーンアップを行います。

### 圧縮・設定・国際化

- lib/compaction.js は FreehandLikeCompactionEngine を定義し、公式公開の CompactionEngine サービスクラスを継承します。自動リスナー（agent/pre-step、agent/status、session/event、agent/request-error、agent/request-finish）は lib/compaction-runtime.js が登録し、ホストの私有 this.config を読み書きしません。圧力ポリシー、剪定入力、剪定指示、置換フレーミング、手動トランザクションはすべてプラグインが引き受けます。自動圧縮スイッチは `freehandLikeSettings.getEngineConfig().auto` で制御され、`compactNow` は自動スイッチの制限を受けません。
- 自動経路は 5 つのリスナー入口で構成されます。`agent/pre-step` は auto がオンのときモデル切り替えと通常の `pressure` 圧縮を扱います——切り替え時は対象リクエストヘッダーで圧力圧縮を行い、失敗時は元のモデルを保持したまま `MODEL_SWITCH_COMPACTION_FAILED` を投げます。切り替えがない場合は通常の圧力で圧縮をトリガーします。`agent/status`（idle）と `session/event`（`assistant/message`）は `overflowRetries` をクリアします。`agent/request-error` は auto がオンのとき `CONTEXT_WINDOW_EXCEEDED` 復旧を扱います。`agent/request-finish` は `CONTEXT_WINDOW_EXCEEDED` 復旧と `max-tokens` 切り詰め再送の両方を扱い、切り詰め分岐は auto スイッチを確認せず、再送前に `compactIfNeeded` を呼びます（auto オフ時は直接 `null` を返します）。トリガー前にホストが `toolResultPruner` を提供する場合、古いツール結果を剪定して再測定します。圧力経路はトリガー点に達したときだけ区間を選び、コンテキストオーバーフロー復旧は圧縮可能な区間を直接選びます。手動 `/compact` は圧縮可能な区間全体（保持 0）を選び、メンテナンストランザクションで実行します。
- `lib/compaction-config.js` は対象モデルのウィンドウと出力予約から既定のトリガー、安全余量、要約上限、保持量を計算し、グローバル/モデル別上書きを統合します。保持量はトリガー点から換算され（`floor(トリガー点 × retainRatio)`）、トリガー点未満でなければなりません。モデル別カードが一致する場合、要約モデルが未入力ならそのカードのモデルを使用し、一致するカードがない場合だけグローバルの明示的な要約モデルにフォールバックします。
- `lib/compaction.js` は `summarize()` 内で選択可能項目の索引を作り、同じ圧縮内で最大 `planRetries` 回の再試行付きでプランを検証し、プラグインが元のメッセージから履歴を組み立てます。`lib/compaction-plan.js` は項目索引、プランの解析/検証、履歴の組み立てを担当します。`lib/compaction-prompt.js` はプラン剪定指示（項目番号/Turn-Step、ツール結果の保持、`summary` 圧縮の指針を含む）と `<session-history>` ラッピングを提供します。`lib/compaction-messages.js` は剪定入力を再構築し要約先を解決します。`lib/compaction-transaction.js` は選択、ロック、トランザクションのコミット/ロールバック、flush を担当し、置換メッセージは `compactCheckpointSource` を持つユーザーメッセージで、剪定後に厳密に小さくなることを検証します。 圧縮リクエストは最新のリクエストヘッダーの `reasoningEffort` があれば引き継ぎ、通常リクエストとキャッシュプレフィックスを揃えます。
- `lib/settings.js` は厳格なフィールド検証、要約モデルのペア検証、モデル上書きの一意性検証を行い、`overrides` と `engineConfig` を返します。`auto` が未入力の場合は `true` になります。圧縮パラメータはプラグインがモデル容量と明示された設定から解決します。
- `lib/settings-service.js` は `freehandLikeSettings` サービス、検証エラーの保持、モデルカタログ/ウィンドウ照会キャッシュ（成功 5 分、失敗 15 秒）、MCP スイッチ照会（`getMcpPolicy`）、ログディレクトリとアクティブログの登録、`loader/volatile-update` によるホットリロードを提供します。
- `lib/settings-route.js` は `/freehand-like-settings` プレフィックス配下にルートをマウントします。POST のログクリアは `Sec-Fetch-Site` と `Origin`/`Host` の同一オリジンを検査します。
- `client.js` は `window.__ModuleLoader__` モジュールとして読み込まれ、`settings.section` を登録します。`ctx.configForms` で設定を読み書きし、React で予算バー、モデル上書きカード、検証ヒント、クリーンアップ確認ダイアログを描画します（React がない場合、設定ページは登録されません）。
- `locale/*.json`、`locale/preset/*.json`、`locale/settings/*.json`、および `client.js` 内蔵文言は 8 言語をカバーします：`zh`、`en`、`ja`、`de`、`fr`、`es`、`pt`、`ru`。

### ファイル構成

| パス | 役割 |
| --- | --- |
| `cordis.patch.yml` | プラグイン行、プリセットプラグインテーブル、PTC 専用プラグイン、基本設定 |
| `lib/index.js` | `freehand-like-settings` UI 行エントリと自動フォーム無効化 |
| `lib/preset.js` | ネイティブ/PTC プリセット登録と設定読み込み |
| `lib/preset-agents.js` | preset scope の帰属と存続 agent の補助 |
| `lib/prompt.js` | 公式 minimal ペルソナ解決とシステムプロンプトフィルタ |
| `lib/gate.js` | ツールホワイトリストと `tools.restrict` の更新 |
| `lib/mcp-modes.js` | MCP 読み込みモードと許可スイッチ判定 |
| `lib/shell-registry.js` | shell ツール登録名と動作指針セクションの帰属を観測 |
| `lib/native-registry.js` | ネイティブコンパクトツールレジストリと契約スナップショット |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | PTC コンパクトレジストリ、SDK 署名、契約（動作指針を含む）描画 |
| `lib/tool-contract.js` | `<tool-contract>` コンテキスト注入と置換通知（PTC `tools:sdk` / ネイティブ `tools:native`） |
| `lib/skills.js` / `lib/skill-tool.js` | スキルカタログ、スラッシュ呼び出し、`skill` ツール |
| `lib/host-policy.js` | 実行ホストポリシーとスキル位置の適合 |
| `lib/meter.js` | トークン水位注入と遅延 runtime-context 処理 |
| `lib/output-log.js` | 完全なツール出力ログと結果通知 |
| `lib/log-cleanup.js` | ログ走査、アクティブファイルのスキップ、クリーンアップ |
| `lib/compaction.js` | コンテキスト剪定圧縮エンジン、自動スイッチ、剪定呼び出し |
| `lib/compaction-runtime.js` | 自動圧縮リスナーと再試行予算 |
| `lib/compaction-config.js` | モデルウィンドウ/出力予約から圧縮パラメータを解決 |
| `lib/compaction-messages.js` | 剪定入力の再構築と要約先の解決 |
| `lib/compaction-prompt.js` | プラン剪定指示と `<session-history>` ラッピング |
| `lib/compaction-plan.js` | 選択可能項目の索引、プラン検証、履歴の組み立て |
| `lib/compaction-transaction.js` | 選択、ロック、トランザクションのコミット/ロールバック、flush |
| `lib/settings-schema.js` | 設定フォームの Schemastery schema |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | 設定検証、サービス、HTTP ルート |
| `client.js` | Web 設定ページ |
| `locale/` | 8 言語のメタデータと設定ページ文言 |

ソースツリーには `client-src/01-runtime.js` から `07-app.js` と `scripts/build-client.mjs` が含まれ、`client.js` を生成します。公開パッケージには `client.js` のみが含まれます。

## License

MIT
