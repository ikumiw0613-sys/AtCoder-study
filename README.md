# AlgoNote — AtCoder 色変支援・学習分析サービス

「次の色に行くために、今の自分に何が足りないのかを明らかにする」ための競技プログラミング学習支援 Web アプリです。

> **2026-12-24 第1週** — 既存React版に「今日の1問 → 演習 → 本人結果保存 → 復習／再読込」を追加しました。解析器は独立リポジトリのまま未接続です。弱点順位の試案は合意まで非表示とし、観測可能な実績と根拠のみ表示します。詳細は [第1週の実装・検証](docs/week1.md) を参照してください。

> Note: 従来の単一 `index.html` プロトタイプは `main` ブランチに保持されています。本ブランチでは TypeScript + React + Vite による Step 1〜4 検証用アプリを段階的に構築しています。

## プロダクト概要

AtCoder の提出履歴と問題カタログを組み合わせ、難易度別・分野別の成績分析、目標レート帯とのギャップ比較、根拠のある練習問題推薦を行う Web サービスです。AtCoder ID は任意で、ローカル記録と公開履歴を分離し、、ブラウザ完結型（Vercel で静的公開可能）として設計しています。

## 開発背景

競技プログラミングでは、単に問題数をこなすだけでは「いつ・どのアルゴリズムを学んだか」「次の色に向けてどの分野・難易度帯を優先すべきか」を客観的に判断しづらい課題があります。AlgoNote は、提出履歴と整理された問題カタログから、今日取り組むべき練習問題を迷わず判断できる体験を目指しています。

## 解決したい課題

- 過去にいつ、どのアルゴリズムを学習したか分かりづらい
- 自分の弱点を客観的に把握できない
- 次の色に到達するために何が必要か分からない
- 次に解く問題を選ぶ明確な根拠がない

## ターゲットユーザー

- AtCoder で次の色を目指している人（初期検証では緑 → 水色の色変を目指す層を主対象）
- レートが伸び悩んでいる人
- 自分の弱点を把握できていない人
- 練習問題の選定に悩んでいる人

## 主な機能

- **問題カタログ管理**：ABC001〜ABC489（全 3,061 問）を事前変換した軽量 JSON で読み込み
- **提出履歴の差分取得・キャッシュ**：AtCoder Problems API から 500 件単位・1.2 秒間隔で安全に取得し、LocalStorage に最小フィールドでキャッシュ
- **現在地・次の色表示**：AtCoder 公式プロフィール（`?contestType=algo`）から Algorithm の最新 Rated レートを Vercel Functions（`/api/rating`）経由で自動取得し、AtCoder レーティングカラーと進捗プログレスバーで次の色までの距離を可視化（Heuristic と厳密に区別。取得失敗時に推定値を公式レートとして扱わない）
- **SaaS ダッシュボード UI**：初期版 `main` の濃紺サイドバー（`#18192d`）・紫アクセント（`#5637cf`）・白パネル基調を継承し、ホーム・苦手分析・問題一覧・復習・学習履歴・設定と演習画面（モバイルは折りたたみドロワー対応）へ整理
- **本人の成績分析**：問題単位の提出集約、5 状態分類（本番AC / 本番未AC→後日AC / 練習AC / 未AC / 未提出）、難易度帯別・分野別の解決実績、JST 学習履歴（日別・問題別）
- **目標レート帯との比較分析（既存の検証用エンジン）**：比較用ロジックは保持。第1週の画面では未合意の優先順位を表示せず、確認済みタグの挑戦数・解決率・未計測を表示
- **ステータス画面（能力評価 UI）**：初期表示を「現在のレート・目標レート・5軸レーダーチャート・コンパクトな5能力一覧（能力値・暫定ランク S〜E・短いバー）・強化ポイント最大1件」に厳選し、詳細モーダル（計算式・技術制約は折りたたみ）および開発用検証モーダル（v1 比較・タグ分類設定・カタログ内訳）へ分離
- **今日の1問と復習**：終了確認済み・未AC・直近未提示・復習対象外から難易度に合う1問を選定。固有タグを通常画面や質問文に入れず、苦手克服の明示選択だけ分野を表示
- **本人演習記録**：タイマー、推定時間（任意取得）、自力AC／ヒントAC／解説AC／未解決、復習期限、ブックマーク、ローカルカタログ取込。結果と公開ACを別管理

## 実装状況

| Step | 内容 | 状態 |
| --- | --- | --- |
| Step 1 | 基盤構築（Vite/React/TS/Vitest、カタログ変換、API 取得、キャッシュ、レート表示基盤） | 実装済み |
| Step 2 | 本人の成績分析（問題単位集約、本番/練習分類、分野別・難易度別分析、学習履歴） | 実装済み |
| Step 3 | 目標レート帯との比較分析（統計生成スクリプト、比較エンジン、フォールバック、LOO/時系列検証） | 実装済み（実ベンチマーク収集は `robots.txt` 制約により未実施・フォールバック稼働） |
| Step 4 | 問題推薦エンジン（3枠、段階的条件緩和） | 既存ロジック保持。第1週UIは今日の1問に変更 |
| 第1週 | 学習記録・分析の根拠・演習・復習・移行 | 実装済み、固定データによるテストとブラウザ検証 |
| 初期能力評価 MVP (v1) | 5軸能力評価エンジン旧方式（目標基準・信頼度管理・主解法/補助技法/別解の保持） | 検証比較用として保持（診断ドロワー内で比較可能） |
| 能力評価エンジン v2 | 3段階分離（根拠抽出・目標非依存の5軸内部レート・目標比較）、指数時間減衰、有効サンプル数、独立複数技法判定、12合成ユーザー比較検証 | 実装済み（暫定パラメータによる検証フェーズ） |

## 技術スタック

| 技術 | 用途 |
| --- | --- |
| TypeScript (`strict: true`) | 型安全なドメインロジック・UI 実装 |
| React 19 + Vite 6 | フロントエンド SPA 構築・高速ビルド |
| CSS Modules | 最小限のスコープ付きスタイリング |
| Fetch API | AtCoder Problems API・静的 JSON の取得 |
| LocalStorage | 直近の公開提出履歴キャッシュと利用者別の演習記録・設定、旧記録の安全移行 |
| Python 3 | CSV 問題カタログの検証・JSON 変換、統計集計 |
| Vitest | `domain/`・`services/` の単体テスト |
| pnpm | 依存関係管理 |
| Vercel（静的ホスティング + 最小限の Vercel Functions） | フロントエンド配信および CORS 制約回避用の `/api/rating`・`/api/contests` |

## 技術選定の理由

- **原則フロントエンド完結＋最小限の Vercel Functions**：提出履歴（`v3/user/submissions`）はブラウザから直接取得しつつ、CORS 未許可の AtCoder 公式 Algorithm レート取得（`/api/rating`）と CloudFront CORS キャッシュ不整合のあったコンテスト開催日時取得（`/api/contests`）の 2 エンドポイントのみを、追加フレームワーク不要な Web 標準 `GET(request)` の Vercel Functions として配置しました。ローカル開発（`pnpm dev` / `pnpm preview`）でも Vite ミドルウェアで同じハンドラを共有しています。
- **最小限の依存関係**：状態管理ライブラリ・ルーティング・UI ライブラリ・バックエンドフレームワークを導入せず、React 標準フックと Fetch API のみで保守性とビルド速度を優先しています。
- **事前変換 JSON**：3,061 問の CSV パースやタグ正規化を Python スクリプトで事前に完了させることで、ブラウザ負荷とパースバグを排除しています。

## システム構成図

```mermaid
flowchart LR
  CSV["ABC_problem_catalog.csv"] --> Py["scripts/convert_catalog.py"]
  Py --> JSON["public/data/problems.json\npublic/data/tags.json"]
  BenchPy["scripts/generate_benchmarks.py"] --> BJSON["public/data/benchmarks.json"]
  SyncPy["scripts/sync_contests.py"] --> CJSON["public/data/contests.json\n(フォールバック)"]
  AtCoderWeb["AtCoder 公式\n/users/{id}?contestType=algo"] --> ApiRating["Vercel Function / Vite MW\nGET /api/rating"]
  ContestsAPI["AtCoder Problems\ncontests.json"] --> ApiContests["Vercel Function / Vite MW\nGET /api/contests"]
  ApiRating --> App["React SPA + Domain\n(difficulty / analyze / compare / recommend)"]
  ApiContests --> App
  CJSON -. "フォールバック" .-> App
  JSON --> App
  BJSON --> App
  SubAPI["AtCoder Problems API\nv3/user/submissions"] --> Svc["services/atcoder.ts\n(500件ページング・1.2s間隔)"]
  Svc --> Store["LocalStorage\n(最小提出履歴キャッシュ)"]
  Store --> App
```

## ディレクトリ構成

```text
.
├── api/
│   ├── rating.ts              # Vercel Function: AtCoder 公式 Algorithm レート取得
│   └── contests.ts            # Vercel Function: コンテスト開催日時プロキシ
├── public/data/
│   ├── problems.json          # 正規化済み問題カタログ（3,061問）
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
│   │   ├── UserInput.tsx
│   │   ├── RatingSummary.tsx
│   │   ├── Recommendations.tsx
│   │   ├── Analysis.tsx
│   │   ├── AbilityEvaluationPanel.tsx
│   │   ├── AbilityRadarChart.tsx
│   │   ├── abilityUiConfig.ts
│   │   ├── StudyWorkspace.tsx
│   │   ├── LearningHistory.tsx
│   │   └── Settings.tsx
│   ├── domain/
│   │   ├── abilities/
│   │   │   ├── v2/
│   │   │   │   ├── types.ts
│   │   │   │   ├── config.ts
│   │   │   │   ├── stats.ts
│   │   │   │   ├── extract.ts
│   │   │   │   ├── knowledge.ts
│   │   │   │   ├── insight.ts
│   │   │   │   ├── application.ts
│   │   │   │   ├── implementation.ts
│   │   │   │   ├── reproducibility.ts
│   │   │   │   ├── evaluate.ts
│   │   │   │   └── compare.ts
│   │   │   ├── types.ts       # v1（比較検証用に保持）
│   │   │   └── evaluate.ts    # v1（比較検証用に保持）
│   │   ├── difficulty.ts
│   │   ├── analyze.ts
│   │   ├── compare.ts
│   │   ├── recommend.ts
│   │   ├── study.ts
│   │   ├── taxonomy.ts
│   │   └── analyzerContract.ts
│   ├── services/
│   │   ├── atcoder.ts
│   │   ├── catalog.ts
│   │   └── storage.ts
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
│   ├── abilities.test.ts
│   └── abilities_v2.test.ts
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

- Node.js 22+（確認環境：v24.11.1）
- pnpm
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

- **AtCoder Problems API**（[公式ドキュメント](https://github.com/kenkoooo/AtCoderProblems/blob/master/doc/api.md)）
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
- 再配布ライセンスが未明示の第三者由来分類（875 問）は、公開用 JSON では既定でタグを除外（`third_party_excluded`）し、問題メタデータのみ保持します。

## 分析アルゴリズム

- 難易度は AtCoder Problems 準拠の 400 未満指数補正 `round(400 / exp((400 - raw) / 400))` で正規化し、難易度未設定は `null` として分離します。
- 提出履歴は `submissionId` で重複排除したうえで**問題単位**に集約し、本番時間 `[start, start + duration)` に基づき「本番AC」「本番未AC→後日AC」「練習AC」「未AC」「未提出（参加・不参加・参加不明を区別）」の 5 状態に分類します。
- 分野別実績は難易度交絡を避けるため既定で現在地周辺（`±300`）に難易度を揃えて集計し、挑戦数 5 問未満は「サンプル不足」として苦手と断定しません。
- 比較分析（`src/domain/compare.ts`）は、目標群ベンチマークがある場合は「目標群解決率との差 × 出題頻度重み」で優先分野を算出し、比較統計がない場合は「本人の同一難易度帯平均との差・未AC率・非AC摩擦・出題比率」によるフォールバック分析へ自動切替します。
- 詳細は [docs/analysis.md](docs/analysis.md) および [docs/validation.md](docs/validation.md) を参照してください。

### 初期能力評価エンジン v2（`src/domain/abilities/v2/` / `2.0.0-mvp`）

提出コードの静的解析を行わずに、問題カタログ（`mainTagIds` / `auxTagIds` / `altTagIds` / `provisionalTagIds` を含む）と提出履歴・本人演習記録から、**能力そのものの測定（内部レート）と目標比較（達成度）を 3 段階に分離**して算出します。

1. **Stage 1（根拠抽出 `v2/extract.ts`）**：提出 ID 重複排除・問題単位集約・主解法/補助技法の独立複数技法判定（別解 `altTagIds`・基礎タグ・単一技法の標準構成ペアを除外）。
2. **Stage 2（目標非依存の内部レート算出 `v2/evaluate.ts`）**：`targetRating` も `currentRating` も受け取らず、AtCoder Difficulty との対応を意識した AlgoNote 独自の暫定内部レート 5 種（`knowledgeRating` / `insightRating` / `applicationRating` / `implementationRating` / `reproducibilityRating`）を算出。固定 150 点上限と不連続な難易度閾値を廃止し、指数時間減衰（軸別半減期＋長期下限）と Kish 有効サンプル数（`effectiveSampleSize`）を導入。
   - **知識力**：長期半減期（240 日・下限 0.45）＋分野別上位サポート分位点＋滑らかな分野広がり係数。低難度大量 AC や単一分野偏重による水増しを防止。
   - **発想力**：コンテスト中 AC と本人初回自力 AC に対する 1 次元重み付きロジスティック最尤推定（参加済み大会の直上未提出 1 問のみ弱重み 0.35 で選択バイアスを緩和）。練習 AC は解説参照有無不明のため除外。
   - **応用力**：同分野内の上位難度到達＋標準構成ペア・別解を除外した独立複数技法 AC ボーナス（666 問中 230 問に厳格化）。
   - **実装精度**：未 AC を含む全挑戦問題に対する実装品質（初回 AC=1.0、WA/RE 減衰 0.55、TLE/MLE 減衰 0.18、未 AC=0.0）のロジスティック推定（半減期 60 日・観測 p90 外挿上限付き）。
   - **再現性**：復習モードの本人自力 AC と、7 日以上の間隔を空けた「具体的な非基礎アルゴリズムタグ」一致の別問題 AC 難易度から推定（同一問題再 AC のみでは未評価）。
3. **Stage 3（目標比較 `v2/compare.ts`）**：独立関数 `compareAbilitiesToTarget` で `achievement = round(internalRating / targetRating * 100)` を算出（目標変更時に内部レート・サンプル数・信頼度・未評価状態は再計算されず一切変化しない。レートは比例尺度でないため昇格確率としては扱わない）。
- **ステータス画面 UI（`AbilityEvaluationPanel.tsx` / `AbilityRadarChart.tsx` / `abilityUiConfig.ts`）**：初期表示からバージョン表記・内部名・英語ステータス・有効サンプル数・v1 比較などの開発者向け情報を除外し、ゲーム／スポーツ分析風の「ステータス」画面として整理。UI 専用の暫定ランク（S/A/B/C/D/E、未計測はランクなし）は `abilityUiConfig.ts` に分離し、目標変更時はレーダーチャートを滑らかにアニメーション（`prefers-reduced-motion` 対応）。各能力のクリックで詳細モーダル、フッターの「検証情報」から v1 比較やタグ分類切替を含む検証モーダルを開けます。
- **検証結果（2026-12-25）**：`tsc --noEmit` / `typecheck:api` / `eslint` / `vitest`（9 ファイル・65 テスト全合格、12 パターン合成ユーザー検証および UI ランク・強化ポイント選定テスト含む）/ `vite build` / `verify-public`（3,061 問・第三者除外 875 問検証パス）/ 隔離 Chromium ブラウザテスト（`browser_week1.mjs`・`--real-catalog`・ステータス画面の全計測／一部未計測／全未計測／目標超過／目標変更不変性／詳細＆検証モーダル開閉・1440px / 1280px / 768px / 375px 全幅検証）すべて成功。

## 推薦アルゴリズム

- 現在地（手動レート → 提出履歴推定 → 入門基準 400）を起点に、**「1. 弱点克服」「2. 得点安定化」「3. ステップアップ」**の 3 枠で未AC・難易度設定ありの問題を重複なし・決定論的に選定します。
- 候補不足時は難易度幅・分類条件を段階的に緩和し、それでも 3 問未満の場合は水増しせず件数を正直に表示します。
- ネタバレ防止のため、初期画面では問題名・Difficulty・目的要約・AtCoder 公式リンクのみを表示し、推薦理由およびアルゴリズムタグは段階的に開閉できます。
- 詳細は [docs/recommendation.md](docs/recommendation.md) および [docs/architecture.md](docs/architecture.md) を参照してください。

## テスト方法

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## 制約・既知の課題

- **AtCoder 公式 Algorithm レート取得**：`https://atcoder.jp/users/{userId}?contestType=algo&lang=en` を `/api/rating`（Vercel Functions / Vite ミドルウェア）経由で取得し、最新の Rated Algorithm 結果を使用します（`atcoder.jp/robots.txt` で `Disallow` されている `/users/*/history/` にはアクセスしません）。取得失敗時は「取得失敗」と明示し、推定値を公式レートとして扱いません。
- **コンテスト開催日時の安定化**：`/api/contests` → 直接 `kenkoooo.com/atcoder/resources/contests.json` → 静的 `public/data/contests.json` の 3 段フォールバックにより、CloudFront CORS キャッシュ不整合による取得失敗を解消しています。
- **第三者由来タグの除外**：利用・再配布ライセンスが明示されていない 875 問の分類タグは公開成果物から除外しています（詳細は [docs/data-sources.md](docs/data-sources.md)）。
- **初回取得時間**：提出件数が多いユーザーは 500 件ごとに 1.2 秒のウェイトが入るため、初回取得に数秒〜数十秒かかる場合があります（2 回目以降は差分取得）。

## 今後の開発ロードマップ

- 同意済みユーザーデータまたは AtCoder 公式データセットを利用した実測ベンチマーク統計（`benchmarks.json`）の生成と実データ検証
- 第三者由来分類（875 問）の再分類（公式解説ベース）または利用条件の明確化
- 5 能力評価（知識力・発想力・応用力・実装力・再現性）・解答後振り返りメモ
- 別リポジトリで開発中の提出コード解析エンジン（Python）との連携（MVP 後）

## Vercel 公開

現行React版は [Vercel公開手順](docs/deploy-vercel.md) の設定で配備可能。公開ビルドは `pnpm build:vercel` でデータ検査も実施します。ローカルおよび公開URLのブラウザ保存領域は別です。
