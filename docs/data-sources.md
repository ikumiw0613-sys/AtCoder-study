# データソース・外部API・ライセンス調査記録

本ドキュメントは、AlgoNote が使用する問題カタログおよび外部 API の一次調査結果・利用条件・技術的制約を記録したものです。

## 1. 問題カタログ（`ABC_problem_catalog.csv`）

### 確認した実データ概要
- 収録問題数：3,061 問（重複 ID 0 件）
- 収録大会数：488 大会（`ABC001`〜`ABC489`）
- 難易度未設定：23 問（JSON 上は `rawDifficulty: null`, `displayDifficulty: null`）
- 負の raw 難易度：865 問（AtCoder Problems 準拠の指数補正式により表示用 Difficulty を算出）
- 複数の大分類を持つ問題：1,019 問（全 9 大分類）
- ユニークタグ ID 数：108 個

### パース上の注意点と対策
- 日本語タグ名に区切り文字 ` / ` を含むラベル（`Fenwick Tree / BIT`）が 33 件存在する。
- 変換スクリプト `scripts/convert_catalog.py` では、保護対象ラベルを事前退避したうえで分割し、内部キーは正規化された `全タグID`（snake_case）、表示名は `public/data/tags.json` として分離保持する。
- 問題 ID は大会名や問題番号から推測せず、`問題ID` カラムの値をそのまま使用する（`abc001_1`, `arc081_a`, `abc275_h` 等に正確に対応）。

### 第三者データ（`第三者データ・暫定`：875 問）の取り扱い
- **確認できた事実**：
  - CSV 内の `分類状態 = 第三者データ・暫定` の 875 問は、いずれも `https://github.com/kikutak1182/problem_recommend/blob/master/app/data/problems_data.json` を出典としている。
  - GitHub API (`https://api.github.com/repos/kikutak1182/problem_recommend`) で確認したところ、`license` は `None`（`LICENSE` ファイル未設定）であった。
  - 同リポジトリの `README.md` には「個人開発などご自由にお使いください」との記載がある一方、公開リポジトリや静的サイトでの再配布条件・改変条件・著作権表示要件が明示的なライセンスとして定義されていない。
- **採用した方針**：
  - 公開用成果物（`public/data/problems.json`）では、これら 875 問について**客観的な問題メタデータ（問題ID・大会・題名・難易度・公式URL）は保持しつつ、第三者由来の分類タグ（`categories`, `tagIds`）は既定で除外**（`classificationStatus: "third_party_excluded"`）する。
  - これにより、公開用成果物には利用条件が不明確な第三者分類データを一切含めない状態を保つ（タグ付き問題は 2,186 問、108 タグ全種をカバー）。

## 2. AtCoder Problems API（`kenkoooo.com`）

一次ドキュメント：`https://github.com/kenkoooo/AtCoderProblems/blob/master/doc/api.md`

### 確認した仕様・実測結果
| エンドポイント | CORS (`Access-Control-Allow-Origin`) | 備考 |
| --- | --- | --- |
| `GET https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user={id}&from_second={sec}` | `*`（実測確認済み） | 1 リクエスト最大 500 件。連続アクセスは 1 秒超のスリープが必要。存在しない ID は `200 OK` で `[]` を返却。 |
| `GET https://kenkoooo.com/atcoder/resources/contests.json` | `*`（実測確認済み） | 全コンテストの `id`, `start_epoch_second`, `duration_second`, `title` を取得可能。 |
| `GET https://kenkoooo.com/atcoder/resources/problem-models.json` | `*`（実測確認済み） | 問題 Difficulty モデル。表示用 Difficulty は 400 未満を `round(400 / exp((400 - raw) / 400))` で補正。 |

### API アクセス設計
- ページネーションは 500 件単位、連続リクエスト間隔は `1200ms`（1 秒超）を強制し、不要な並列リクエストを行わない。
- 同一秒の複数提出を取りこぼさないよう、`last.epoch_second` を次ページ起点とし `submissionId` で重複排除する（全 500 件が同一秒の場合のみ `+1` 秒して無限ループを防止）。
- 2 回目以降は `lastFetchedEpochSecond` からの差分取得を行う。

## 3. AtCoder 公式レート履歴・順位表に関する制約（重要）

### 実測確認した事実
1. `GET https://atcoder.jp/users/{user}/history/json` は `Access-Control-Allow-Origin` ヘッダーを返さないため、ブラウザからの直接 `fetch` は CORS により不可。
2. `https://atcoder.jp/robots.txt` には以下が明記されている：
   ```text
   User-agent: *
   Disallow: /contests/*/standings/
   Disallow: /contests/*/submissions/
   Disallow: /users/*/history/
   ```
3. `https://kenkoooo.com/atcoder/resources/users.json` は `404 Not Found`（存在しない）。

### 採用した方針
- `robots.txt` の制限や CORS 制限を回避する自動スクレイピング・無断プロキシ収集は行わない。
- **Web アプリでのレート表示**：初回必須入力は AtCoder ID のみのままとし、提出履歴からの実力推定（参考値）に加え、必要に応じてユーザーが自身の公式レートを任意入力できる UI とする。
- **Step 3（目標レート帯ベンチマーク）**：自動クロールによる 10 名のレート履歴収集は利用条件を満たせないため実施しない。代わりに、正当に入手したローカルデータから集計・検証できる `scripts/generate_benchmarks.py` と比較分析エンジンを完全に実装し、公開用 `public/data/benchmarks.json` には架空の実測値を入れず `status: "unavailable"` としてフォールバック動作を明示する。
