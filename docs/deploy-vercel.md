# Vercel 公開手順

対象: 現行 React/Vite 版（`feat/algonote-step1-4`）。旧 `main` は単一HTML版なので、このブランチのプレビューを先に検証してから本番ブランチを選ぶ。別の既存プロジェクト・Brain Forge・LoGeek・解析器は対象外。

## Vercel 設定

- GitHub repository: `ikumiw0613-sys/AtCoder-study`
- Framework Preset: **Vite**
- Root Directory: リポジトリルート（`.`）
- Node.js: **24.x**（`package.json` の engines で固定）
- Install Command: `npx --yes pnpm@12.15.0 install --frozen-lockfile`
- Build Command: `npx --yes pnpm@12.15.0 run build:vercel`
- Output Directory: `dist`
- Environment Variables: なし（この版の公開に API キー、DB、認証情報は不要）

`vercel.json` で自動設定。既定の lockfile 検出では異なる pnpm が選択され得るため、ローカルで検証した pnpm 12.15.0 を明示使用する。Vite の静的成果物と `api/rating.ts`・`api/contests.ts` は同一オリジンに分離。全URLを index.html に書き換える設定は不要（APIとデータファイルを隠さない）。

## 公開の流れ

1. GitHubの現行作業ブランチを選ぶ。Vercel の [New Project](https://vercel.com/new) から対象リポジトリを import。既存プロジェクトがある場合は重複作成せず Settings → Environments の Production branch / Git 設定を確認。
2. 旧 main で本番が先に配備される場合、現行ブランチから Preview Deployment を作って確認し、意図的に Production に昇格するか、Production branch を設定して現行ブランチを再配備する。勝手に main をマージしない。
3. Hobby（個人・非商用）で運用し、公開URL、`/data/problems.json`（3,061問）、`/api/rating?user=!`（400 JSON）、`/api/contests`（200 JSONまたは失敗時の静的フォールバック）を確認する。
4. 実際に通常演習・保存・再読込を一度行う。利用者の localStorage はオリジン別なので localhost の記録は自動で Vercel に移らない。同期・認証・DBは追加していない。

## 公開用データの制約

ビルド前後の `scripts/verify-public.mjs` で公開データの許可ファイル・問題メタデータ・第三者由来分類除外・架空比較統計なしを検査する。旧データ、提出ソース、ユーザー記録、秘密はアップロードしない。問題タグは確認済み189問と暫定分類を区別する。上位レート比較の母集団統計は未提供。API利用制約は [データソース](data-sources.md) 参照。

## 参考

- [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel Functions Node.js Runtime](https://vercel.com/docs/functions/runtimes/node-js)
- [Package managers](https://vercel.com/docs/package-managers)
- [Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

## 公開準備の結果 (2026-12-24 23:38 JST)

- Node 24.22.1 / pnpm 12.15.0 を使用。別の一時ディレクトリで固定pnpmと凍結ロックファイルからインストール・公開ビルドに成功。元と検証用のロックファイルハッシュは一致した。pnpm 12 は packageManager の整合性情報もロックに記録するが、アプリ依存バージョンは変更なし。
- 本体40テスト、Lint、同梱3,061問の隔離Chromium（1280px/375px）も合格。公開データ検査はビルド前後で成功（第三者分類875問除外、合成統計なし）。実際のAtCoder APIへの再アクセスなし。
- Vercel上の実デプロイ・公開URLでのAPI応答は別途確認する。公開時は旧mainを上書きせず、現行React版のブランチを選ぶ。
