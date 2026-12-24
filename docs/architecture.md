# アーキテクチャ設計（AlgoNote）

## 1. 設計方針

- **フロントエンド完結型（静的配信）**：AtCoder Problems API（`v3/user/submissions`, `resources/contests.json`）が `Access-Control-Allow-Origin: *` を返すことを実測確認したため、バックエンドサーバー・DB・認証を持たない最小構成を採用。
- **責務分離**：
  - `scripts/`：Python によるオフライン前処理（CSV→JSON 変換・検証、ベンチマーク集計・交差検証）。
  - `src/domain/`：React・DOM・LocalStorage・外部 API に一切依存しない純粋 TypeScript 関数群（難易度補正・成績分析・比較・問題推薦）。
  - `src/services/`：外部通信（レート制御付きページング取得）、静的 JSON 読込、LocalStorage キャッシュ管理。
  - `src/components/`：Progressive Disclosure に基づく画面表示とユーザー操作。

## 2. 代替案の検討と却下理由

| 検討した代替案 | 却下理由 |
| --- | --- |
| Next.js + Vercel Functions で `atcoder.jp/users/*/history/json` をプロキシ取得 | `atcoder.jp/robots.txt` で `/users/*/history/` が明示的に `Disallow` されているため、規約尊重の観点から自動取得を回避。 |
| ブラウザ上で CSV を毎回パース | 3,061 問の文字列処理や `/` を含む日本語ラベル分割のバグ温床になるため、Python 事前変換＋検証を採用。 |
| LocalStorage へ問題単位サマリのみ保存 | 日付別学習履歴や再分析に必要な提出タイムスタンプが失われるため、最小 5 フィールド配列のキャッシュを採用。 |
| Redux / Zustand / TanStack Query / React Router 導入 | 単一ページ・3 タブ構成の MVP に対して過剰であり、React 標準フックのみで十分に明快な状態管理が可能。 |

## 3. データフロー

```mermaid
flowchart TB
  subgraph Offline["オフライン前処理 (Python)"]
    CSV["ABC_problem_catalog.csv"] --> Conv["scripts/convert_catalog.py"]
    Conv --> PJSON["public/data/problems.json\npublic/data/tags.json"]
    BenchPy["scripts/generate_benchmarks.py"] --> BJSON["public/data/benchmarks.json"]
  end

  subgraph Client["ブラウザ SPA (React + TypeScript + Vite)"]
    AtCoderAPI["AtCoder Problems API"] --> Svc["services/atcoder.ts"]
    Svc --> Cache["services/storage.ts\n(LocalStorage)"]
    PJSON --> CatSvc["services/catalog.ts"]
    BJSON --> CatSvc
    Cache --> Analyze["domain/analyze.ts"]
    CatSvc --> Analyze
    Analyze --> Compare["domain/compare.ts"]
    CatSvc --> Compare
    Analyze --> Rec["domain/recommend.ts"]
    Compare --> Rec
    Rec --> UI["components/*\n(ホーム / 分析 / 学習履歴)"]
  end
```
