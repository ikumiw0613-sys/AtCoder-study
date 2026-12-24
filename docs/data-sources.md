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

## 3. AtCoder 公式 Algorithm レート取得と利用条件

### 調査した候補エンドポイントの比較
| 候補 URL | `atcoder.jp/robots.txt` | CORS | Algorithm / Heuristic 区別 | 採否 |
| --- | --- | --- | --- | --- |
| `https://atcoder.jp/users/{userId}/history/json?contestType=algo` | **`Disallow: /users/*/history/`** | 未許可 | `?contestType=algo` で区別可 | **不採用**（`robots.txt` 制限を尊重） |
| `https://atcoder.jp/users/{userId}?contestType=algo&lang=en` | **許可**（Disallow 対象外） | 未許可 | `?contestType=algo` で厳密に区別可（`chokudai` で algo `2958` / heuristic `3046` を実測確認） | **採用**（Vercel Functions 経由） |

### 実装方針
- ブラウザから直接 `fetch` すると CORS エラーになるため、最小限のサーバーレス関数 [api/rating.ts](file:///c:/Users/ikumi/dev/AtCoder-study/api/rating.ts)（Vercel Functions、追加フレームワーク不要）および同ハンドラを共有する Vite dev/preview ミドルウェア（[vite.config.ts](file:///c:/Users/ikumi/dev/AtCoder-study/vite.config.ts)）を導入した。
- `?contestType=algo&lang=en` ページ内に埋め込まれる Rated Algorithm 履歴（`var rating_history=[...]`）の最新エントリーから公式 Algorithm レート（`NewRating`）・最高レート・Rated 回数・参加済み Rated 大会 ID を抽出し、万一 HTML 構造が変わった場合に備え `dl-table` フォールバックパーサーも備える。
- CDN キャッシュ（`Cache-Control: public, s-maxage=900`）と厳格なユーザー ID バリデーション（`^[A-Za-z0-9_]{1,32}$`）を適用。
- **取得失敗時の扱い**：取得失敗（通信エラー・タイムアウト等）時は公式レート欄に「取得失敗」と表示し、提出履歴からの推定値を公式レートとして表示しない。

## 4. コンテスト開催日時（`contests.json`）取得失敗の原因と対策

### 実測確認した原因
- `https://kenkoooo.com/atcoder/resources/contests.json` は CloudFront 経由で配信されており、`OPTIONS` リクエストが `403 Error from cloudfront`、また `Origin` なしリクエストに対するキャッシュ応答で `Access-Control-Allow-Origin` が欠落し `Vary` ヘッダーも揺れるため、ブラウザからの直接 `fetch` が CORS で失敗するケースがあった。
- さらに全 6,844 大会（約 1.07 MB）をそのまま LocalStorage へ保存しようとしてキャッシュ保存が失敗しやすかった。

### 採用した 3 段フォールバック対策
1. 同一オリジンのサーバーレスプロキシ [api/contests.ts](file:///c:/Users/ikumi/dev/AtCoder-study/api/contests.ts)（`/api/contests`、1 時間 CDN キャッシュ）でサーバー側から取得し CORS を完全に回避。
2. 失敗時は `https://kenkoooo.com/atcoder/resources/contests.json` へ直接フォールバック。
3. さらに失敗時は事前生成した軽量ベースライン [public/data/contests.json](file:///c:/Users/ikumi/dev/AtCoder-study/public/data/contests.json)（ABC/ARC/AGC 801 大会・約 96 KB）へフォールバック。
4. LocalStorage キャッシュは主要大会の最小フィールドのみ保存して容量圧迫を防止。

## 5. Step 3 ベンチマーク統計収集に関する制約

- 複数ユーザーのレート履歴一括収集は `atcoder.jp/robots.txt` の `Disallow: /users/*/history/` および `/contests/*/standings/` に抵触するため自動クロールは行わない。
- 公開用 `public/data/benchmarks.json` には架空の実測値を入れず `status: "unavailable"` とし、本人成績フォールバック分析で動作する。
