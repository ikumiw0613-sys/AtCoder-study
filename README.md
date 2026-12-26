# AlgoNote — AtCoder 学習ノート

[公開アプリを開く](https://atcoder-study.vercel.app/) · [第1週の検証記録](docs/week1.md) · [開発規約](AGENTS.md)

AlgoNote は、AtCoder の提出履歴と自分で記録した演習結果から、次に解く1問を選ぶための Web アプリです。緑から水色を目指す学習者を最初の対象とし、レートに表れにくい成長も追えることを目指します。

**AtCoder ID なしで始められます。** 提出履歴の同期は任意です。現在の分野別分析・能力評価は問題タグと提出・学習記録に基づきます。演習の記録には、本人が貼り付けた Python コードから解法を確認して残せます。提出コードの自動取得と、解析結果の分析・評価への反映は未実装です。

## 使い方

1. **ホーム**で「今日の1問」を選びます。過去の公開提出を反映する場合は、先に設定から AtCoder ID を指定して同期します。
2. **演習**で公式問題を開き、必要に応じてタイマーを使います。途中で離れても、ホームの「解きかけの演習」から再開できます。AIへの質問文作成は折りたたんであります。通常と復習では解法タグを伏せます。分野を指定する場合だけ、苦手分析から「苦手克服」を明示的に選びます。
3. **結果を記録**します。解説AC・未解決は翌日、ヒントACは3日後に復習候補となり、自力ACで復習待ちを解除します。
4. **苦手分析・学習履歴**で5軸ステータス、挑戦数、解決状況、初回の自力ACを確認します。データ不足の分野・能力は苦手や低評価と断定しません。

## 実装の基準

この README を仕様・技術選定・検証方針の基準とします。仕様を変更するときは同じ変更内で該当箇所と検証状況を更新してください。過去の検証記録にあるブランチ名・公開状況は当時のものです。

| 区分 | 対象 |
| --- | --- |
| 実装済み | React 版の演習・復習・履歴同期・10分野50項目の分類・貼り付けた Python コードの端末内解析と解法の記録・目標非依存の5軸能力評価エンジン（v2）とステータス画面（詳細／検証モーダル含む） |
| 設計決定・未実装 | 解析した解法の分析・評価への反映、C++ の解析、IndexedDB への移行、バックアップ、工場による成長表示 |
| 検証中・未確定 | 弱点の判定閾値、目標レート帯との実測比較、5軸内部レートの暫定パラメータおよびUIランク基準のキャリブレーション、工場の進化条件、解析精度 |
| 保留 | 提出詳細の自動巡回、拡張機能、クラウド同期 |

## 現在の機能

- **問題カタログ管理**：ABC001〜ABC489（全 3,061 問）を事前変換した軽量 JSON で読み込み（主解法・補助技法・別解・暫定タグの役割を保持、第三者除外 875 問はタグ非公開）
- **提出履歴の差分取得・キャッシュ**：AtCoder Problems API から 500 件単位・1.2 秒間隔で取得し、LocalStorage に最小フィールドでキャッシュ
- **現在地・次の色表示**：AtCoder 公式プロフィール（`?contestType=algo`）から Algorithm の最新 Rated レートを Vercel Functions（`/api/rating`）経由で自動取得し、AtCoder レーティングカラーと進捗プログレスバーで次の色までの距離を可視化（Heuristic と厳密に区別。取得失敗時に推定値を公式レートとして扱わない）
- **画面**：ホーム、苦手分析、問題一覧、復習、学習履歴、コード解析（一時的な検証用）、設定、演習。モバイルではメニューを折りたたみます。
- **一時的なコード解析（動作確認用）**：サイドバーの「コード解析」から、問題ID・AtCoder ID・演習記録なしで貼り付けた Python コードを既存の Web Worker で解析し、検出されたアルゴリズム・確信度・検出根拠の行番号を表示。コードと結果は一切保存・外部送信せず、学習履歴やステータスに影響させない独立コンポーネント（後から簡単に削除可能）
- **ステータス画面（5軸能力評価エンジン v2）**：提出コード解析なしで、5軸（知識力・発想力・応用力・実装精度・再現性）の目標非依存な暫定内部レートと UI 暫定ランク（S〜E、未計測はランクなし）、比率対応レーダーチャート（目標変更時アニメーション・`prefers-reduced-motion` 対応）、強化ポイント最大1件を表示。各能力の詳細モーダル（計算式・制約は折りたたみ）および開発者向けの検証情報モーダル（v1 比較・タグ分類切替・カタログ内訳）を分離
- **コードから解法を記録**：学習履歴の演習記録ごとに Python コードを貼り付け、端末内の Web Worker で解析。候補（BFS・DFS・二分探索・累積和・Union-Find・ダイクストラ法）から本人が選んだものだけを保存。コード本文は保存・送信しない。記録した解法は折りたたみ、復習前に目に入らないようにする
- **本人の成績分析**：問題単位の提出集約、5 状態分類（本番AC / 本番未AC→後日AC / 練習AC / 未AC / 未提出）、難易度帯別・分野別の解決実績、JST 学習履歴（日別・問題別）
- **目標レート帯との比較分析（既存の検証用エンジン）**：比較用ロジックは保持。第1週の画面では未合意の優先順位を表示せず、確認済みタグの挑戦数・解決率・未計測を表示
- **今日の1問と復習**：終了確認済み・未AC・直近未提示・復習対象外から難易度に合う1問を選定。結果を記録していない演習は、ホームの一番上に「解きかけの演習」として最新の1問を表示。固有タグを通常画面や質問文に入れず、苦手克服の明示選択だけ分野を表示
- **本人演習記録**：タイマー、推定時間（任意取得）、自力AC／ヒントAC／解説AC／未解決、復習期限、ブックマーク、ローカルカタログ取込。結果と公開ACを別管理

## 分析と推薦の読み方

| 指標 | 分母 | 分子 |
| --- | --- | --- |
| 消化率 | 登録問題 | ACまたは手動で解決済みの問題 |
| 挑戦済みAC率 | 挑戦を確認できた問題 | そのうちACした問題 |
| 初回自力AC率 | 本人が初回結果を記録した問題 | 初回に自力ACした問題 |

未提出を失敗に含めません。公開ACだけでは自力で解いたかは分かりません。例えば、BFSとDFSの両方で解ける問題をACしても、どちらを使ったかは問題タグからは確定しません。カタログの元タグと学習用の50項目は別の分類です。対応が曖昧なタグは細分類に割り当てません。

- 難易度は AtCoder Problems 準拠の 400 未満指数補正 `round(400 / exp((400 - raw) / 400))` で正規化し、難易度未設定は `null` として分離します。
- 提出履歴は `submissionId` で重複排除したうえで**問題単位**に集約し、本番時間 `[start, start + duration)` に基づき「本番AC」「本番未AC→後日AC」「練習AC」「未AC」「未提出（参加・不参加・参加不明を区別）」の 5 状態に分類します。

### 5軸能力評価エンジン v2（`src/domain/abilities/v2/` / `2.0.0-mvp`）

提出コードの静的解析を行わずに、問題カタログと提出履歴・本人演習記録から、**能力そのものの測定（内部レート）と目標比較を 3 段階に分離**して算出します。

1. **Stage 1（根拠抽出 `v2/extract.ts`）**：提出 ID 重複排除・問題単位集約・独立複数技法判定（別解 `altTagIds`・基礎タグ・単一技法の標準構成ペアを除外し、カタログ内の独立複数技法問題を 653 問 → 230 問に厳格化）。
2. **Stage 2（目標非依存の内部レート算出 `v2/evaluate.ts`）**：`targetRating` も `currentRating` も受け取らず、AtCoder Difficulty との対応を意識した AlgoNote 独自の暫定内部レート 5 種を算出。固定 150 点上限と不連続な難易度閾値を廃止し、連続指数時間減衰（軸別半減期＋長期下限）、Kish 有効サンプル数、外挿上限付き重み付きロジスティック最尤推定を採用。
3. **Stage 3（目標比較 `v2/compare.ts`）**：独立関数 `compareAbilitiesToTarget` で目標比較値を算出（目標変更時に内部レート・サンプル数・信頼度・未評価状態は再計算されず一切変化しない）。各能力値は AtCoder 公式レートと同等の統計的意味を持つものではなく、比較値・UI ランクも実力の割合や昇格確率を示すものではありません。
- **v1 比較検証**：旧方式（`src/domain/abilities/evaluate.ts`）は比較用に保持し、ステータス画面フッターの「検証情報」モーダル内から v2 と並べて確認できます。

**今日の1問**は [chooseProblem](src/domain/study.ts) が選びます。終了確認済みの大会から、解決済み・復習待ち・24時間以内に提示した問題を除き、目標難易度に近い順で選びます。苦手克服では確認済みの対象タグで絞ります。分野の開示は別の演習や再読み込みに引き継ぎません。問題名そのものがヒントになる場合は番号表示を使えます。

[比較分析](src/domain/compare.ts) と [3枠の推薦](src/domain/recommend.ts) は従来の検証用ロジックです。目標群の実測データは未収集で、現在の画面には弱点順位を表示しません。設計の詳細は [分析](docs/analysis.md)・[検証](docs/validation.md)・[推薦](docs/recommendation.md)・[構成](docs/architecture.md) を参照してください。

## 現在の技術スタック

| 技術 | 用途 |
| --- | --- |
| TypeScript (`strict: true`) | 型安全なドメインロジック・UI 実装 |
| React 19 + Vite 6 | フロントエンド SPA 構築・高速ビルド |
| CSS Modules | 最小限のスコープ付きスタイリング |
| Fetch API | AtCoder Problems API・静的 JSON の取得 |
| LocalStorage | 直近の公開提出履歴キャッシュと利用者別の演習記録・設定、旧記録の安全移行 |
| Python 3 | CSV 問題カタログの検証・JSON 変換、統計集計 |
| Vitest | `domain/`・`services/`・UI 設定の単体テスト |
| Prettier | コード整形（Markdown・生成データ・ロックファイルは対象外） |
| algorithm-detector + web-tree-sitter（WASM） | 貼り付けた Python コードの端末内構文解析。使うときだけ読み込む |
| pnpm | 依存関係管理 |
| Vercel（静的ホスティング + 最小限の Vercel Functions） | フロントエンド配信および CORS 制約回避用の `/api/rating`・`/api/contests` |

## 技術選定の理由

- **原則フロントエンド完結＋最小限の Vercel Functions**：提出履歴（`v3/user/submissions`）はブラウザから直接取得しつつ、CORS 未許可の AtCoder 公式 Algorithm レート取得（`/api/rating`）と CloudFront CORS キャッシュ不整合のあったコンテスト開催日時取得（`/api/contests`）の 2 エンドポイントのみを、追加フレームワーク不要な Web 標準 `GET(request)` の Vercel Functions として配置しました。ローカル開発（`pnpm dev` / `pnpm preview`）でも Vite ミドルウェアで同じハンドラを共有しています。
- **最小限の依存関係**：状態管理ライブラリ・ルーティング・UI ライブラリ・バックエンドフレームワークを導入せず、React 標準フックと Fetch API のみで保守性とビルド速度を優先しています。
- **事前変換 JSON**：3,061 問の CSV パースやタグ正規化を Python スクリプトで事前に行い、ブラウザ上の処理を減らしています。

## システム構成図

```mermaid
flowchart LR
  CSV["ABC_problem_catalog.csv"] --> Py["scripts/convert_catalog.py"]
  Py --> JSON["public/data/problems.json\npublic/data/tags.json"]
  BenchPy["scripts/generate_benchmarks.py"] --> BJSON["public/data/benchmarks.json"]
  SyncPy["scripts/sync_contests.py"] --> CJSON["public/data/contests.json\n(フォールバック)"]
  AtCoderWeb["AtCoder 公式\n/users/{id}?contestType=algo"] --> ApiRating["Vercel Function / Vite MW\nGET /api/rating"]
  ContestsAPI["AtCoder Problems\ncontests.json"] --> ApiContests["Vercel Function / Vite MW\nGET /api/contests"]
  ApiRating --> App["React SPA + Domain\n(difficulty / analyze / abilities v2 / compare / recommend)"]
  ApiContests --> App
  CJSON -. "フォールバック" .-> App
  JSON --> App
  BJSON --> App
  SubAPI["AtCoder Problems API\nv3/user/submissions"] --> Svc["services/atcoder.ts\n(500件ページング・1.2s間隔)"]
  Svc --> Store["LocalStorage\n(最小提出履歴キャッシュ)"]
  Store --> App
```

## 提出コードの取得方針

2026年12月25日の調査に基づく採用方針です。対象はコンテスト終了後、利用者が自身の提出を振り返る場面です。

| 経路 | 扱い |
| --- | --- |
| 公開提出履歴 | 現行の同期対象。提出ID、問題、日時、言語、判定などのメタデータを使います。本文は含みません。ID入力は本人認証にはなりません。 |
| 手動貼り付け | 実装済み（演習記録に対して）。提出履歴の各提出への紐付けは未実装です。 |
| ローカルファイル | 補助経路。本人が選んだファイルだけを読み、対応する問題が不明なら確認を求めます。 |
| ブラウザ拡張 | 保留。本人が開いたページで明示操作したときだけ、追加リクエストなしに読み取る方式を運営に確認します。 |
| 過去提出の一括巡回 | 許容条件が確認できるまで実装・公開しません。Vercel 経由の本文取得も採用しません。 |

[利用規約](https://atcoder.jp/tos?lang=ja) では提出プログラムの権利は作成者に帰属します。調査時の [robots.txt](https://atcoder.jp/robots.txt) には `/contests/*/submissions/` と `/submissions/` の除外指定がありました。[RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) が定めるクローラー向けの指示だけで、手動閲覧の可否や法的判断は決まりません。本人の同意だけで自動巡回の許可を推定しません。

本人向け一括エクスポートやコード取得APIは今回の調査では確認できませんでした。自動取得の検討時は [AtCoderへの問い合わせ](https://atcoder.jp/contact?lang=ja) で対象ページ、アクセス頻度、件数、公開条件を確認します。調査では大量取得や制限回避を行っていません。

## 端末内解析（Python の貼り付けのみ実装済み）

[algorithm-detector](https://github.com/ikumiw0613-sys/algorithm-detector) を独立した TypeScript ライブラリとして開発し、コミットを固定して依存関係に追加しています。アプリ側に検出ロジックは持ちません。[Worker](src/workers/analyzeCode.worker.ts) で検出器を動かし、[変換処理](src/domain/codeMethods.ts) で ID と根拠を [受け取り契約](src/domain/analyzerContract.ts) に合わせます。更新するときは `package.json` のコミットと `DETECTOR_VERSION` を一緒に変えます（テストで一致を確認）。既存の Python スクリプトはカタログ変換・集計用です。

- 保存する内容：候補の解法 ID、判定の段階、根拠の種類、検出器の版、本人が選んだ解法、確認日時。行番号・変数名・コードは保存しません。
- Worker は解析ごとに作り、終了・失敗・画面を閉じたとき・15秒の時間切れで破棄します。
- 制約：使っていないテンプレートも候補に出ることがあります。「累積和」は二次元、「二分探索」は答えの二分探索も含み、細かい区別はしません。候補なしは「使っていない」を意味しません。
- 検出器は、訪問済みの記録がない BFS などの未完成なコードに診断（`diagnostics`）を返しますが、画面への表示は未実装です。保存する結果にも含めません。
- 既知の検出漏れ：ダイクストラ法で隣接マスを `((r,c+1), ...)` のように直接並べる書き方は検出しません。BFS でリストを使った隣接マスの列挙を見逃す問題は、検出器 `1981025` で修正済みです（[調査記録](docs/detector-list-tuple.md)）。

以下は当初の設計です。C++、IndexedDB、検出精度の測定は未実装です。

| 処理 | 設計 |
| --- | --- |
| 入力 | 本人の明示操作で開始。言語・サイズ・対象提出を確認。コードは実行しない |
| 構文解析 | Dedicated Web Worker 内で web-tree-sitter を使用。固定したランタイムと文法の WASM を自前配信し、必要時だけ読み込む |
| 特徴抽出 | Python と C++ の構文木を言語ごとに走査し、同じ変数への操作、ループ、呼び出しなどを共通形式 `CodeFacts` に変換 |
| 判定 | 自作ルールで複数の解法候補を返す。未使用のテンプレートやキュー操作だけでBFSと判定しない。曖昧な場合は保留 |
| 保存 | 提出ID、解析器の版、手法ID、固定の根拠ID、任意の信頼度を検証。本人の訂正は別に保持。未解析・未対応・失敗・検出なしを区別 |

まず Python の BFS で全経路を検証し、DFS・二分探索へ広げます。C++ は文法の読み込みと基本例を先に検証し、マクロや ACL を含む本格対応は段階的に進めます。50項目すべてが自動検出対象になるとは限りません。

### データの扱いと公開条件

- **現行版**は学習記録をブラウザの localStorage に保存します。履歴・レートの取得時には入力したIDを外部に送ります。端末間の同期はありません。質問文には入力した考察が含まれるため、外部AIに貼り付ける前に内容を確認してください。
- **解析機能**では本文をサーバー、外部AI、ログ、例外報告、質問文、永続ストレージに渡しません。解析結果にコード断片や識別子の原文を含めません。再解析には本人による再入力が必要です。
- **保存の移行先**は IndexedDB + Dexie.js。再取得できるキャッシュと本人の記録を分け、Zod で外部入力・解析結果・バックアップを検証します。JSON 書き出し・復元・全削除を用意し、移行失敗時も旧記録を保持します。
- **公開前の検証**では、Vercel Preview で WASM の互換性と読み込み、Worker 自身の CSP、時間超過時の終了、構文木の解放を確認します。初期化後に通信を止めても解析できることを確かめます。
- Playwright で識別用の疑似コードを入力し、成功・失敗・中断時に通信、保存領域、ログ、コピー文への混入を検査します。検出ルールごとに正例と紛らわしい負例を用意し、適合率・再現率と件数を記録します。これらは今後の受け入れ条件です。

## 主なディレクトリとファイル

```text
.
├── api/
│   ├── rating.ts              # Vercel Function: AtCoder 公式 Algorithm レート取得
│   └── contests.ts            # Vercel Function: コンテスト開催日時プロキシ
├── public/data/
│   ├── problems.json          # 正規化済み問題カタログ（3,061問・タグ役割保持）
│   ├── tags.json              # タグID・日本語表示名・大分類定義（108タグ / 9大分類）
│   ├── contests.json          # コンテスト開催日時ベースライン（ABC/ARC/AGC 801大会）
│   └── benchmarks.json        # 比較ベンチマーク統計（現在 robots.txt 制約により unavailable）
├── scripts/
│   ├── convert_catalog.py     # CSV→JSON 事前変換・検証スクリプト
│   ├── sync_contests.py       # コンテスト開催日時ベースライン生成スクリプト
│   └── generate_benchmarks.py # 目標レート帯統計集計・LOO/時系列交差検証スクリプト
├── src/
│   ├── components/
│   │   ├── Icons.tsx
│   │   ├── Sidebar.tsx
│   │   ├── RatingSummary.tsx
│   │   ├── AbilityEvaluationPanel.tsx
│   │   ├── AbilityRadarChart.tsx
│   │   ├── abilityUiConfig.ts
│   │   ├── LearningHistory.tsx
│   │   ├── StudyWorkspace.tsx  # 学習画面の親（ページ切替・演習の開始と終了）
│   │   ├── study/              # ホーム・苦手分析・問題一覧・復習・演習・演習記録の各ページと useStudyData
│   │   ├── TemporaryCodeAnalysis.tsx  # 一時的なコード解析（静的解析器の動作確認用・独立コンポーネント）
│   │   └── Settings.tsx
│   ├── domain/
│   │   ├── abilities/         # 5軸能力評価エンジン（v2 目標非依存内部レート + v1 比較用）
│   │   ├── difficulty.ts
│   │   ├── analyze.ts
│   │   ├── compare.ts
│   │   ├── study.ts
│   │   ├── taxonomy.ts
│   │   ├── analyzerContract.ts
│   │   ├── codeMethods.ts
│   │   └── recommend.ts
│   ├── services/
│   │   ├── atcoder.ts
│   │   ├── catalog.ts
│   │   ├── codeAnalyzer.ts
│   │   ├── ratingParser.ts
│   │   ├── storage.ts
│   │   └── studyStorage.ts
│   ├── workers/
│   │   └── analyzeCode.worker.ts  # 貼り付けたコードの端末内解析
│   ├── types.ts
│   ├── App.tsx
│   ├── App.module.css
│   └── main.tsx
├── tests/
│   ├── step1.test.ts
│   ├── step2.test.ts
│   ├── step3.test.ts
│   ├── step4.test.ts
│   ├── rating_and_contests.test.ts
│   ├── week1.test.ts
│   ├── code_methods.test.ts
│   ├── temporary_code_analysis.test.ts
│   ├── abilities.test.ts
│   ├── abilities_v2.test.ts
│   └── ability_ui_config.test.ts
├── docs/
│   ├── architecture.md
│   ├── data-sources.md
│   ├── analysis.md
│   ├── recommendation.md
│   └── validation.md
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## 環境構築

- Node.js 24.x
- pnpm 12.15.0
- Python 3.11+（確認環境：3.13）

```bash
pnpm install
```

## 起動方法

```bash
pnpm dev
```

本番ビルドおよびプレビュー：

```bash
pnpm build
pnpm preview
```

## データ取得元

- **AtCoder Problems API**（[提供元の仕様](https://github.com/kenkoooo/AtCoderProblems/blob/main/doc/api.md)）
  - 提出履歴：`https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions`
  - コンテスト情報：`https://kenkoooo.com/atcoder/resources/contests.json`
- **問題カタログ**：`ABC_problem_catalog.csv`（ABC001〜ABC489、3,061 問）
- 利用条件・ライセンス・`robots.txt` の調査詳細は [docs/data-sources.md](docs/data-sources.md) を参照してください。

## データ変換方法

```bash
python scripts/convert_catalog.py --input <path-to-ABC_problem_catalog.csv> --output-dir public/data
```

- 問題 ID の重複・必須列を検証します。
- `Fenwick Tree / BIT` など区切り文字 `/` を含むラベルを破壊せずに正規化します。
- 主解法・補助技法・別解・暫定タグの役割を保持し、再配布ライセンスが未明示の第三者由来分類（875 問）は公開用 JSON からタグを除外（`third_party_excluded`）して問題メタデータのみ保持します。

## 検証記録と再現方法

| 対象 | 確認したこと | 範囲 |
| --- | --- | --- |
| [第1週の記録](docs/week1.md) | Vitest 40件、型検査、Lint、本番ビルド成功 | 変更前24件に16件追加 |
| 第1週のブラウザ検証 | Chromium 1280px / 375px で演習、保存・再読込、復習、ID切替、失敗時の表示を確認。仮入力は localStorage に残らなかった | 外部APIは固定応答。同梱3,061問で一覧・分析・演習を確認。実機スマホや学習効果は未検証 |
| [レートAPI修正 #2](https://github.com/ikumiw0613-sys/AtCoder-study/pull/2) | Node ESM のモジュール解決エラーを修正。HTTP回帰テスト3件を加え計43件、Lint、公開用ビルド成功 | コンパイル後の Node で HTTP 400 / 200 を確認。公開先の実応答は別途確認が必要 |
| 5軸能力評価エンジン v2・ステータス画面リデザイン（2026-12-25） | Vitest 9ファイル計65件（目標変更不変性・合成ユーザー12パターン・UIランク選定含む）、型検査（App/API）、Lint、本番ビルド、`verify-public`（3,061問・第三者除外875問）、隔離 Chromium ブラウザ確認（1440 / 1280 / 768 / 375px・全計測／一部未計測／全未計測／目標超過／目標変更／詳細＆検証モーダル開閉・既存 `browser_week1` および `--real-catalog`）すべて成功 | 外部APIは固定応答。内部レートの暫定パラメータとUIランク閾値は実ユーザー集団データでの較正および実機スマホ確認が未実施 |
| リファクタリング：Prettier導入・`StudyWorkspace` 分割・未使用3部品の削除（2026-12-25） | Vitest 65件、型検査（App/API）、Lint、整形検査、公開用ビルド、`browser_week1`（通常・`--real-catalog`）成功。分割前後で24場面×2状態（ID未連携・連携済み）の HTML と localStorage が一致 | 挙動の変更なし。隔離 Chromium・固定応答での確認。実機スマホと公開先は未確認 |
| 解きかけの演習の再開・演習画面の整理（2026-12-25） | ホームからの再開、結果ボタンをタイマー直下へ移動、質問文の折りたたみ、予想時間の取得を廃止（過去の記録にある予想時間は学習履歴に表示）。Vitest 65件、型検査（App/API）、Lint、整形検査、公開用ビルド、`browser_week1`（通常・`--real-catalog`）成功 | 隔離 Chromium・固定応答での確認。タイマーの自動開始、離席中の計測時間の補正、記録の取り消しは未実装。実機スマホと公開先は未確認 |
| コードから解法を記録（2026-12-25） | algorithm-detector `79262e7` を接続し、貼り付け→端末内解析→本人確認→保存を追加。固定した検出器を実際に動かすテストを含む Vitest 72件、型検査（App/API）、Lint、整形検査、公開用ビルド、`browser_week1`（通常・`--real-catalog`）成功。貼り付けたコードが localStorage / sessionStorage と、アプリのサーバーへのリクエスト（メソッドと URL）に現れないことを確認 | 隔離 Chromium での確認。Vercel 上の WASM 読み込み、実機スマホ、実際の提出での検出精度は未検証 |
| 一時的なコード解析の追加（2026-12-25） | サイドバー「コード解析」に既存の Web Worker を再利用する独立コンポーネントを追加（問題ID・AtCoder ID・演習記録不要、確信度と根拠行番号を表示）。Vitest 11ファイル計75件、型検査（App/API）、Lint、Prettier 確認（`src/tests/api/scripts`）、公開用ビルド、`browser_week1`（通常・`--real-catalog`）、および隔離 Chromium での実 Web Worker + WASM 解析・クリア・`localStorage`/`sessionStorage` 無変更・HTTP 非送信・1280px / 375px 横はみ出しなしを確認 | 隔離 Chromium での確認。Vercel 上の WASM 読み込み、実機スマホ、検出器自体の精度検証は未実施（検出条件は未変更） |
| 検出器を `1981025` に更新（2026-12-25） | リストで並べた隣接マスを使う BFS の見逃しを修正した版に固定を変更し、接続テストを1件追加。Vitest 76件、型検査（App/API）、Lint、整形検査、公開用ビルド、`browser_week1`（通常・`--real-catalog`）成功。見逃しが起きた提出1件を画面で解析し、「コードから解法を記録」で「BFS（可能性あり）」、「コード解析」で確信度「中」と表示されることを確認 | 隔離 Chromium での確認。Vercel 上の WASM 読み込み、実機スマホ、実際の提出全体での検出精度は未検証 |
| 検出器を `d841d9b` に更新（2026-12-26） | DFS・累積和・BFS の検出を改善した版に固定を変更し、接続テストを3件追加。Vitest 79件、型検査（App/API）、Lint、整形検査、公開用ビルド、`browser_week1`（通常・`--real-catalog`）成功。前の版で見逃した練習コード5本（DFS 4本・累積和1本）と、検出済みだった2本を「コードから解法を記録」「コード解析」の両画面で解析し、使った解法が表示されること、訪問済みの記録がない BFS 1本は候補なしになること、コードが保存・送信されないことを確認 | 隔離 Chromium での確認。検出器単体では練習コード95本を解析し、以前の検出結果が失われないことを確認。使っていないテンプレートと一部のメモ化再帰は候補に出る。Vercel 上の WASM 読み込み、実機スマホ、Union-Find・ダイクストラ法の実際の提出での精度は未検証 |

上記は各変更時点の記録です。実際の提出に対する検出精度はまだ検証していません。

```bash
pnpm typecheck
pnpm typecheck:api
pnpm lint
pnpm format:check
pnpm test
pnpm build:vercel
node scripts/browser_week1.mjs
node scripts/browser_week1.mjs --real-catalog
```

整形は `pnpm format` で適用します。ブラウザ検証には Chrome を使います。必要なら環境変数 `CHROME_PATH` に実行ファイルのパスを指定してください。

## 制約・既知の課題

- **AtCoder 公式 Algorithm レート取得**：`https://atcoder.jp/users/{userId}?contestType=algo&lang=en` を `/api/rating`（Vercel Functions / Vite ミドルウェア）経由で取得し、最新の Rated Algorithm 結果を使用します（`atcoder.jp/robots.txt` で `Disallow` されている `/users/*/history/` にはアクセスしません）。取得失敗時は「取得失敗」と明示し、推定値を公式レートとして扱いません。
- **コンテスト開催日時の安定化**：`/api/contests` → 直接 `kenkoooo.com/atcoder/resources/contests.json` → 静的 `public/data/contests.json` の 3 段フォールバックにより、CloudFront CORS キャッシュ不整合による取得失敗を解消しています。
- **第三者由来タグの除外**：利用・再配布ライセンスが明示されていない 875 問の分類タグは公開成果物から除外しています（詳細は [docs/data-sources.md](docs/data-sources.md)）。
- **初回取得時間**：提出件数が多いユーザーは 500 件ごとに 1.2 秒のウェイトが入るため、初回取得に数秒〜数十秒かかる場合があります（2 回目以降は差分取得）。

## 今後の開発ロードマップ

1. Vercel Preview で端末内解析（WASM の読み込みと Worker）を確認し、本人の過去の提出20〜30件で判定の正しさを測る。
2. 候補にない解法の追加、バックアップと復元を実装する。解析済みの問題数を全AC問題数と併記し、未解析を失敗に数えない。
3. My Factory で10分野を10工場として表示する。各工場は共通の外観と Lv.0〜5 の段階を持ち、選択すると5項目の内訳を表示する。習熟度の計算方法は検証後に決める。
4. C++ の検出範囲、振り返り、質問支援を拡充する。目標群比較には利用条件を確認した統計のみを使い、除外タグは出典と利用条件を確認して再分類する。

## Vercel 公開

React 版は `main` に統合済みです。[配備設定](docs/deploy-vercel.md) のビルド手順を参照してください。公開用ビルドではデータ検査と API の型検査を行います。ローカル、プレビュー、本番ではブラウザの保存領域が異なります。
