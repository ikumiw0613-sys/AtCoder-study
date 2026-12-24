# AlgoNote — AtCoder 色変支援・学習分析サービス

「次の色に行くために、今の自分に何が足りないのかを明らかにする」ための競技プログラミング学習支援 Web アプリです。

> Note: 従来の単一 `index.html` プロトタイプは `main` ブランチに保持されています。本ブランチでは TypeScript + React + Vite による Step 1〜4 検証用アプリを段階的に構築しています。

## プロダクト概要

AtCoder の提出履歴と問題カタログを組み合わせ、難易度別・分野別の成績分析、目標レート帯とのギャップ比較、根拠のある練習問題推薦を行う Web サービスです。初回利用時の必須入力は AtCoder ID のみで、ブラウザ完結型（Vercel で静的公開可能）として設計しています。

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
- **現在地・次の色表示**：任意入力の公式レート（および Step 2 以降の推定値）から次の色までの差分を表示
- **本人の成績分析**：問題単位の提出集約、5 状態分類（本番AC / 本番未AC→後日AC / 練習AC / 未AC / 未提出）、難易度帯別・分野別の解決実績、JST 学習履歴（日別・問題別）
- **目標レート帯との比較分析**：目標群との解決率差・出題頻度・サンプル数・信頼性を踏まえた優先強化分野の算出、および比較統計未提供時の本人成績フォールバック
- **根拠のある問題推薦**（Step 4 で実装予定）

## 実装状況

| Step | 内容 | 状態 |
| --- | --- | --- |
| Step 1 | 基盤構築（Vite/React/TS/Vitest、カタログ変換、API 取得、キャッシュ、レート表示基盤） | 実装済み |
| Step 2 | 本人の成績分析（問題単位集約、本番/練習分類、分野別・難易度別分析、学習履歴） | 実装済み |
| Step 3 | 目標レート帯との比較分析（統計生成スクリプト、比較エンジン、フォールバック、LOO/時系列検証） | 実装済み（実ベンチマーク収集は `robots.txt` 制約により未実施・フォールバック稼働） |
| Step 4 | 問題推薦（3 枠推薦、ネタバレ防止 UI、推薦理由） | 未実装 |

## 技術スタック

| 技術 | 用途 |
| --- | --- |
| TypeScript (`strict: true`) | 型安全なドメインロジック・UI 実装 |
| React 19 + Vite 6 | フロントエンド SPA 構築・高速ビルド |
| CSS Modules | 最小限のスコープ付きスタイリング |
| Fetch API | AtCoder Problems API・静的 JSON の取得 |
| LocalStorage | 直近 1 ユーザー分の最小提出履歴・設定のブラウザ内保存 |
| Python 3 | CSV 問題カタログの検証・JSON 変換、統計集計 |
| Vitest | `domain/`・`services/` の単体テスト |
| pnpm | 依存関係管理 |
| Vercel（静的ホスティング想定） | フロントエンド完結型の公開環境 |

## 技術選定の理由

- **フロントエンド完結型**：AtCoder Problems API（`v3/user/submissions`, `resources/contests.json`）はいずれも `Access-Control-Allow-Origin: *` を返すことを実測確認済みのため、バックエンドなしで安全に動作します。
- **最小限の依存関係**：状態管理ライブラリ・ルーティング・UI ライブラリを導入せず、React 標準フックと Fetch API のみで保守性とビルド速度を優先しています。
- **事前変換 JSON**：3,061 問の CSV パースやタグ正規化を Python スクリプトで事前に完了させることで、ブラウザ負荷とパースバグを排除しています。

## システム構成図

```mermaid
flowchart LR
  CSV["ABC_problem_catalog.csv"] --> Py["scripts/convert_catalog.py"]
  Py --> JSON["public/data/problems.json\npublic/data/tags.json"]
  JSON --> App["React + TypeScript SPA"]
  API["AtCoder Problems API\n(v3/user/submissions, contests.json)"] --> Svc["services/atcoder.ts\n(500件ページング・1.2s間隔)"]
  Svc --> Store["LocalStorage\n(最小提出履歴キャッシュ)"]
  Store --> App
```

## ディレクトリ構成

```text
.
├── public/data/
│   ├── problems.json          # 正規化済み問題カタログ
│   └── tags.json              # タグID・日本語表示名・大分類定義
├── scripts/
│   └── convert_catalog.py     # CSV→JSON 事前変換・検証スクリプト
├── src/
│   ├── components/            # 画面表示・ユーザー操作
│   ├── domain/                # 純粋なビジネスロジック（React/DOM/API非依存）
│   ├── services/              # 外部通信・カタログ読込・LocalStorageキャッシュ
│   ├── types.ts
│   ├── App.tsx
│   ├── App.module.css
│   └── main.tsx
├── tests/                     # Vitest 単体テスト
├── docs/                      # 設計・データソース・検証ドキュメント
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

## 推薦アルゴリズム

Step 4 で実装後に詳細を記載します。

## テスト方法

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## 制約・既知の課題

- **AtCoder 公式レート履歴（`atcoder.jp/users/*/history/json`）**：CORS ヘッダーがなく、かつ `atcoder.jp/robots.txt` で `Disallow: /users/*/history/` が指定されているため、自動取得は行っていません。公式レートは任意の数値入力で設定できる設計としています。
- **第三者由来タグの除外**：利用・再配布ライセンスが明示されていない 875 問の分類タグは公開成果物から除外しています（詳細は [docs/data-sources.md](docs/data-sources.md)）。
- **初回取得時間**：提出件数が多いユーザーは 500 件ごとに 1.2 秒のウェイトが入るため、初回取得に数秒〜数十秒かかる場合があります（2 回目以降は差分取得）。

## 今後の開発ロードマップ

- Step 2：本人の成績分析（本番/練習分類、分野別・難易度別分析、学習履歴）
- Step 3：目標レート帯との比較分析（統計集計パイプライン・ギャップ比較・フォールバック）
- Step 4：根拠のある 3 枠問題推薦・ネタバレ防止 UI
- 将来構想：5 能力評価、振り返りメモ、別リポジトリの提出コード解析エンジン連携（MVP 対象外）
