#!/usr/bin/env python3
"""
Generate anonymized target-rating benchmark statistics (`public/data/benchmarks.json`)
and run Leave-One-Out (1 vs 9) + temporal split (15 vs 5) validation.

Compliance & Privacy Guarantees:
- Never scrapes atcoder.jp/users/*/history/ or atcoder.jp/contests/*/standings/
  (both are Disallow'ed in https://atcoder.jp/robots.txt).
- Operates ONLY on locally provided, authorized input JSON files (never committed).
- Outputs strictly aggregated, anonymized cohort statistics (zero user IDs or raw records).
- If no authorized cohort data is provided, outputs an explicit `status: "unavailable"`
  metadata payload so the web app cleanly falls back to personal analysis without
  ever displaying fabricated statistics as measured values.
"""

from __future__ import annotations

import argparse
import collections
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCHEMA_VERSION = 1
TARGET_PROBLEM_INDICES = ("C", "D", "E")
PRIOR_CONTESTS_LIMIT = 20
TARGET_RATING_THRESHOLD = 1200
DIFFICULTY_BANDS = [
    ("0-399", 0, 400),
    ("400-799", 400, 800),
    ("800-1199", 800, 1200),
    ("1200-1599", 1200, 1600),
    ("1600-1999", 1600, 2000),
    ("2000+", 2000, None),
]


def get_band_id(display_difficulty: int | None) -> str | None:
    if display_difficulty is None:
        return None
    norm = max(0, display_difficulty)
    for band_id, _, upper in DIFFICULTY_BANDS:
        if upper is None or norm < upper:
            return band_id
    return "2000+"


def extract_prior_abc_contests(
    rating_history: list[dict[str, Any]],
    threshold_rating: int = TARGET_RATING_THRESHOLD,
    limit: int = PRIOR_CONTESTS_LIMIT,
) -> list[str] | None:
    """
    Find the first rated contest where NewRating >= threshold_rating (after previously < threshold_rating),
    then return the up to `limit` participated ABC contest IDs strictly prior to that breakthrough contest.
    Returns None if the user never crossed from < threshold to >= threshold.
    """
    breakthrough_idx: int | None = None
    had_below_threshold = False
    for idx, entry in enumerate(rating_history):
        if not entry.get("IsRated", True):
            continue
        new_rating = int(entry.get("NewRating", 0))
        if new_rating < threshold_rating:
            had_below_threshold = True
        elif had_below_threshold and new_rating >= threshold_rating:
            breakthrough_idx = idx
            break

    if breakthrough_idx is None:
        return None

    prior_abcs: list[str] = []
    for entry in rating_history[:breakthrough_idx]:
        screen_name = str(entry.get("ContestScreenName", "")).split(".")[0].lower()
        if screen_name.startswith("abc"):
            prior_abcs.append(screen_name)

    return prior_abcs[-limit:]


def build_user_problem_records(
    user_records: list[dict[str, Any]],
    problems_by_id: dict[str, dict[str, Any]],
    problems_by_contest: dict[str, list[dict[str, Any]]],
    contests_by_id: dict[str, dict[str, Any]],
    contest_slice: tuple[int | None, int | None] = (None, None),
) -> list[dict[str, Any]]:
    """
    Convert raw authorized user histories into normalized (user_idx, contest, problem) evaluation records
    for ABC C/D/E problems across the user's prior 20 participated ABC contests.
    `contest_slice` allows strict temporal splitting (e.g., (0, 15) vs (15, 20)) with zero future leakage.
    """
    pairs: list[dict[str, Any]] = []
    start_idx, end_idx = contest_slice

    for user_idx, user in enumerate(user_records):
        prior_abcs = extract_prior_abc_contests(user.get("ratingHistory", []))
        if not prior_abcs:
            continue
        selected_abcs = prior_abcs[start_idx:end_idx]

        # Index user's submissions by problemId
        subs_by_problem: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
        for sub in user.get("submissions", []):
            pid = sub.get("problemId") or sub.get("problem_id")
            if pid in problems_by_id:
                subs_by_problem[pid].append(
                    {
                        "epochSecond": int(sub.get("epochSecond", sub.get("epoch_second", 0))),
                        "result": str(sub.get("result", "")),
                    }
                )

        # Determine cutoff timestamp when evaluating an earlier temporal window to prevent leakage
        window_cutoff_epoch: int | None = None
        if end_idx is not None and end_idx < len(prior_abcs):
            next_contest_id = prior_abcs[end_idx]
            next_contest = contests_by_id.get(next_contest_id)
            if next_contest:
                window_cutoff_epoch = int(next_contest["startEpochSecond"])

        for contest_id in selected_abcs:
            contest = contests_by_id.get(contest_id)
            if not contest:
                continue
            c_start = int(contest["startEpochSecond"])
            c_end = c_start + int(contest["durationSecond"])

            for prob in problems_by_contest.get(contest_id, []):
                if prob["problemIndex"] not in TARGET_PROBLEM_INDICES:
                    continue
                pid = prob["problemId"]
                psubs = sorted(subs_by_problem.get(pid, []), key=lambda s: s["epochSecond"])
                if window_cutoff_epoch is not None:
                    psubs = [s for s in psubs if s["epochSecond"] < window_cutoff_epoch]

                contest_ac = any(
                    c_start <= s["epochSecond"] < c_end and s["result"] == "AC" for s in psubs
                )
                post_contest_ac = (not contest_ac) and any(
                    s["epochSecond"] >= c_end and s["result"] == "AC" for s in psubs
                )
                pairs.append(
                    {
                        "userIdx": user_idx,
                        "contestId": contest_id,
                        "problemId": pid,
                        "displayDifficulty": prob["displayDifficulty"],
                        "categories": prob["categories"],
                        "tagIds": prob["tagIds"],
                        "contestAc": contest_ac,
                        "upsolveAc": post_contest_ac,
                    }
                )

    return pairs


def aggregate_pairs(
    pairs: list[dict[str, Any]],
    key_extractor,
    total_pair_count: int,
) -> list[dict[str, Any]]:
    """
    Aggregate pairs by a grouping key (difficulty band, category, or tag).
    Computes BOTH pair-level rate and problem-level macro-average rate to mitigate
    bias when multiple users attempted the exact same problem.
    """
    grouped: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for row in pairs:
        for key in key_extractor(row):
            grouped[key].append(row)

    results: list[dict[str, Any]] = []
    for key, rows in sorted(grouped.items()):
        users = {r["userIdx"] for r in rows}
        problems = {r["problemId"] for r in rows}
        pair_count = len(rows)
        contest_ac_pairs = sum(1 for r in rows if r["contestAc"])
        not_contest_ac_pairs = pair_count - contest_ac_pairs
        upsolve_pairs = sum(1 for r in rows if r["upsolveAc"])

        # Problem-level macro average (each distinct problem weighted equally regardless of how many users saw it)
        by_prob: dict[str, list[bool]] = collections.defaultdict(list)
        for r in rows:
            by_prob[r["problemId"]].append(bool(r["contestAc"]))
        macro_contest_ac_rate = (
            sum(sum(1 for x in flags if x) / len(flags) for flags in by_prob.values()) / len(by_prob)
            if by_prob
            else 0.0
        )

        results.append(
            {
                "id": key,
                "userCount": len(users),
                "uniqueProblemCount": len(problems),
                "pairCount": pair_count,
                "contestAcRate": round(contest_ac_pairs / pair_count, 4) if pair_count else 0.0,
                "macroContestAcRate": round(macro_contest_ac_rate, 4),
                "appearanceRate": round(pair_count / total_pair_count, 4) if total_pair_count else 0.0,
                "upsolveRateAfterMiss": (
                    round(upsolve_pairs / not_contest_ac_pairs, 4) if not_contest_ac_pairs > 0 else None
                ),
            }
        )

    results.sort(key=lambda r: (-r["pairCount"], r["id"]))
    return results


def build_cohort_stats(
    pairs: list[dict[str, Any]],
    from_tier: str = "green",
    to_tier: str = "cyan",
    target_rating: int = TARGET_RATING_THRESHOLD,
) -> dict[str, Any]:
    users = {r["userIdx"] for r in pairs}
    problems = {r["problemId"] for r in pairs}
    contests = {r["contestId"] for r in pairs}
    total_pairs = len(pairs)

    return {
        "id": f"{from_tier}_to_{to_tier}",
        "labelJa": "緑 → 水色（初到達 1200+ 直前20回ABC・C〜E）",
        "fromTier": from_tier,
        "toTier": to_tier,
        "targetRating": target_rating,
        "problemIndices": list(TARGET_PROBLEM_INDICES),
        "priorContestsPerUser": PRIOR_CONTESTS_LIMIT,
        "sampleUsers": len(users),
        "uniqueContests": len(contests),
        "uniqueProblems": len(problems),
        "totalUserProblemPairs": total_pairs,
        "byDifficultyBand": aggregate_pairs(
            pairs,
            lambda r: [b] if (b := get_band_id(r["displayDifficulty"])) is not None else [],
            total_pairs,
        ),
        "byCategory": aggregate_pairs(pairs, lambda r: r["categories"], total_pairs),
        "byTag": aggregate_pairs(pairs, lambda r: r["tagIds"], total_pairs),
    }


def run_validation(
    user_records: list[dict[str, Any]],
    problems_by_id: dict[str, dict[str, Any]],
    problems_by_contest: dict[str, list[dict[str, Any]]],
    contests_by_id: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """
    Validate gap-based weakness ranking using:
      1. Leave-One-Out (1 user vs remaining N-1 users)
      2. Strict temporal split: first 15 contests (train) vs last 5 contests (future holdout, no leakage)
      3. Comparison between gap-based priority and naive lowest-AC-rate priority
    """
    n_users = len(user_records)
    if n_users < 2:
        return {"status": "skipped", "reason": "Validation requires at least 2 users."}

    loo_results: list[dict[str, Any]] = []
    gap_matches_future_low = 0
    naive_matches_future_low = 0
    differing_top1_count = 0

    for holdout_idx in range(n_users):
        train_users = [u for i, u in enumerate(user_records) if i != holdout_idx]
        holdout_user = [user_records[holdout_idx]]

        # Benchmark from remaining N-1 users on their first 15 contests (strictly prior)
        bench_pairs = build_user_problem_records(
            train_users, problems_by_id, problems_by_contest, contests_by_id, contest_slice=(0, 15)
        )
        bench_stats = build_cohort_stats(bench_pairs)
        bench_by_cat = {c["id"]: c for c in bench_stats["byCategory"]}

        # Holdout user's first 15 contests (past) vs last 5 contests (future)
        past_pairs = build_user_problem_records(
            holdout_user, problems_by_id, problems_by_contest, contests_by_id, contest_slice=(0, 15)
        )
        future_pairs = build_user_problem_records(
            holdout_user, problems_by_id, problems_by_contest, contests_by_id, contest_slice=(15, 20)
        )

        past_by_cat = {
            c["id"]: c
            for c in aggregate_pairs(past_pairs, lambda r: r["categories"], len(past_pairs))
            if c["pairCount"] >= 3
        }
        future_by_cat = {
            c["id"]: c
            for c in aggregate_pairs(future_pairs, lambda r: r["categories"], len(future_pairs))
            if c["pairCount"] >= 1
        }

        comparable_cats = [cid for cid in past_by_cat if cid in bench_by_cat and cid in future_by_cat]
        if not comparable_cats:
            continue

        # Gap-based top weakness: largest (target_rate - user_rate) * appearance_weight
        gap_ranked = sorted(
            comparable_cats,
            key=lambda cid: (
                -(bench_by_cat[cid]["macroContestAcRate"] - past_by_cat[cid]["contestAcRate"])
                * (0.5 + bench_by_cat[cid]["appearanceRate"]),
                cid,
            ),
        )
        # Naive top weakness: lowest raw user AC rate
        naive_ranked = sorted(
            comparable_cats,
            key=lambda cid: (past_by_cat[cid]["contestAcRate"], cid),
        )

        gap_top = gap_ranked[0]
        naive_top = naive_ranked[0]
        if gap_top != naive_top:
            differing_top1_count += 1

        future_avg = sum(future_by_cat[c]["contestAcRate"] for c in comparable_cats) / len(comparable_cats)
        gap_future_rate = future_by_cat[gap_top]["contestAcRate"]
        naive_future_rate = future_by_cat[naive_top]["contestAcRate"]
        if gap_future_rate <= future_avg:
            gap_matches_future_low += 1
        if naive_future_rate <= future_avg:
            naive_matches_future_low += 1

        loo_results.append(
            {
                "fold": holdout_idx + 1,
                "gapTopCategory": gap_top,
                "naiveTopCategory": naive_top,
                "gapFutureAcRate": round(gap_future_rate, 3),
                "naiveFutureAcRate": round(naive_future_rate, 3),
                "futureMeanAcRate": round(future_avg, 3),
            }
        )

    evaluated = len(loo_results)
    return {
        "status": "completed",
        "foldsEvaluated": evaluated,
        "gapDifferedFromNaiveCount": differing_top1_count,
        "gapPredictedBelowFutureMeanCount": gap_matches_future_low,
        "naivePredictedBelowFutureMeanCount": naive_matches_future_low,
        "folds": loo_results,
    }


def make_unavailable_payload(reason: str) -> dict[str, Any]:
    return {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "status": "unavailable",
            "reason": reason,
            "isSynthetic": False,
        },
        "cohorts": [],
    }


def run_self_test(catalog_path: Path) -> dict[str, Any]:
    """
    Deterministic in-memory synthetic verification of the aggregation & LOO/temporal validation pipeline.
    NEVER writes synthetic data to public/data/benchmarks.json.
    """
    with catalog_path.open("r", encoding="utf-8") as f:
        catalog = json.load(f)

    problems = [p for p in catalog["problems"] if p["problemIndex"] in TARGET_PROBLEM_INDICES and p["categories"]]
    by_contest: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for p in problems:
        by_contest[p["contestId"]].append(p)

    # Pick 21 real contests from catalog that have C/D/E tagged problems
    valid_contests = [cid for cid, plist in sorted(by_contest.items()) if len(plist) >= 2][-21:]
    contests_by_id = {
        cid: {"id": cid, "startEpochSecond": 1700000000 + i * 604800, "durationSecond": 6000}
        for i, cid in enumerate(valid_contests)
    }
    problems_by_id = {p["problemId"]: p for p in problems}

    # Build 10 synthetic users crossing 1200 on contest #21
    synthetic_users: list[dict[str, Any]] = []
    for u in range(10):
        history = []
        subs = []
        weak_cat = "DP" if u % 2 == 0 else "探索"
        for i, cid in enumerate(valid_contests):
            is_breakthrough = i == len(valid_contests) - 1
            history.append(
                {
                    "IsRated": True,
                    "ContestScreenName": f"{cid}.contest.atcoder.jp",
                    "NewRating": 1220 if is_breakthrough else 950 + i * 12,
                }
            )
            c_start = contests_by_id[cid]["startEpochSecond"]
            for p in by_contest[cid]:
                # Higher AC probability for C, lower for E; user-specific weakness in `weak_cat`
                base_prob = 0.85 if p["problemIndex"] == "C" else 0.65 if p["problemIndex"] == "D" else 0.35
                if weak_cat in p["categories"]:
                    base_prob -= 0.35
                # Deterministic pseudo-outcome
                h = ((u + 1) * 31 + i * 17 + sum(ord(ch) for ch in p["problemId"])) % 100
                if h < int(base_prob * 100):
                    subs.append({"problemId": p["problemId"], "epochSecond": c_start + 1200, "result": "AC"})
                else:
                    subs.append({"problemId": p["problemId"], "epochSecond": c_start + 3000, "result": "WA"})
                    if h % 3 == 0:
                        subs.append({"problemId": p["problemId"], "epochSecond": c_start + 9000, "result": "AC"})
        synthetic_users.append({"ratingHistory": history, "submissions": subs})

    pairs = build_user_problem_records(synthetic_users, problems_by_id, by_contest, contests_by_id)
    cohort = build_cohort_stats(pairs)
    validation = run_validation(synthetic_users, problems_by_id, by_contest, contests_by_id)
    return {
        "syntheticCohortSummary": {
            "sampleUsers": cohort["sampleUsers"],
            "uniqueContests": cohort["uniqueContests"],
            "uniqueProblems": cohort["uniqueProblems"],
            "totalUserProblemPairs": cohort["totalUserProblemPairs"],
            "categoriesComputed": len(cohort["byCategory"]),
            "tagsComputed": len(cohort["byTag"]),
        },
        "validation": validation,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate anonymized benchmark stats or run self-test.")
    parser.add_argument(
        "--catalog",
        type=Path,
        default=Path("public/data/problems.json"),
        help="Path to normalized problems.json",
    )
    parser.add_argument(
        "--input-users",
        type=Path,
        default=None,
        help="Path to locally obtained authorized user cohort JSON (never commit)",
    )
    parser.add_argument(
        "--contests",
        type=Path,
        default=None,
        help="Path to contests.json (required when --input-users is given)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("public/data/benchmarks.json"),
        help="Output path for benchmarks.json",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run deterministic in-memory self-test of aggregation & LOO/temporal validation (does not write benchmarks.json)",
    )
    args = parser.parse_args()

    if args.self_test:
        report = run_self_test(args.catalog)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return

    if args.input_users is None:
        reason = (
            "AtCoder 公式のレート履歴 (/users/*/history/) および順位表 (/contests/*/standings/) は "
            "atcoder.jp/robots.txt により自動収集が禁止されており、CORS も未許可であるため、"
            "公開用の比較ベンチマーク統計は未生成です。本人の成績に基づくフォールバック分析を使用します。"
        )
        payload = make_unavailable_payload(reason)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open("w", encoding="utf-8", newline="\n") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        print(f"Wrote unavailable benchmark metadata to {args.output}")
        return

    if args.contests is None:
        raise ValueError("--contests is required when --input-users is provided.")

    with args.catalog.open("r", encoding="utf-8") as f:
        catalog = json.load(f)
    with args.contests.open("r", encoding="utf-8") as f:
        contests_raw = json.load(f)
    with args.input_users.open("r", encoding="utf-8") as f:
        users_raw = json.load(f)

    problems_by_id = {p["problemId"]: p for p in catalog["problems"]}
    problems_by_contest: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for p in catalog["problems"]:
        problems_by_contest[p["contestId"]].append(p)
    contests_by_id = {
        c["id"].lower(): {
            "id": c["id"].lower(),
            "startEpochSecond": int(c.get("startEpochSecond", c.get("start_epoch_second", 0))),
            "durationSecond": int(c.get("durationSecond", c.get("duration_second", 0))),
        }
        for c in contests_raw
    }

    pairs = build_user_problem_records(users_raw, problems_by_id, problems_by_contest, contests_by_id)
    cohort = build_cohort_stats(pairs)
    validation = run_validation(users_raw, problems_by_id, problems_by_contest, contests_by_id)

    payload = {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "status": "available" if cohort["sampleUsers"] > 0 else "unavailable",
            "reason": None if cohort["sampleUsers"] > 0 else "条件を満たすユーザーデータがありませんでした。",
            "isSynthetic": False,
        },
        "cohorts": [cohort] if cohort["sampleUsers"] > 0 else [],
        "validationSummary": {
            "foldsEvaluated": validation.get("foldsEvaluated", 0),
            "gapDifferedFromNaiveCount": validation.get("gapDifferedFromNaiveCount", 0),
            "gapPredictedBelowFutureMeanCount": validation.get("gapPredictedBelowFutureMeanCount", 0),
            "naivePredictedBelowFutureMeanCount": validation.get("naivePredictedBelowFutureMeanCount", 0),
        },
    }

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print(json.dumps(payload["meta"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
