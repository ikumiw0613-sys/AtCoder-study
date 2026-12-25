#!/usr/bin/env python3
"""
Convert ABC_problem_catalog.csv into normalized public JSON files:
  - public/data/problems.json
  - public/data/tags.json

Design guarantees:
- Uses `問題ID` as the canonical unique identifier (never inferred from contest/index).
- Distinguishes rawDifficulty and AtCoder Problems clipped displayDifficulty.
- Normalizes `全タグID` into canonical snake_case arrays and separates Japanese display labels.
- Protects labels containing `/` (such as `Fenwick Tree / BIT`) from split corruption.
- Excludes third-party-derived classifications (`第三者データ・暫定`) by default because
  the upstream repository lacks an explicit redistribution license.
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCHEMA_VERSION = 1

STATUS_MAP = {
    "公式解説・内容確認済み": "editorial_verified",
    "公式解説・自動推定": "editorial_auto",
    "問題文・独立解法推定": "statement_inferred",
    "問題文・暫定": "statement_provisional",
    "第三者データ・暫定": "third_party_provisional",
}

# Known Japanese labels that legitimately contain " / "
PROTECTED_LABELS = [
    "Fenwick Tree / BIT",
]


def clip_difficulty(raw_difficulty: int) -> int:
    """AtCoder Problems difficulty clipping formula for values below 400."""
    if raw_difficulty >= 400:
        return raw_difficulty
    return round(400.0 / math.exp((400.0 - raw_difficulty) / 400.0))


def split_delimited(value: str) -> list[str]:
    text = value.strip()
    if not text:
        return []
    placeholders: dict[str, str] = {}
    safe = text
    for idx, label in enumerate(PROTECTED_LABELS):
        token = f"__PROTECTED_LABEL_{idx}__"
        if label in safe:
            safe = safe.replace(label, token)
            placeholders[token] = label
    result: list[str] = []
    for part in safe.split(" / "):
        cleaned = part.strip()
        for token, original in placeholders.items():
            cleaned = cleaned.replace(token, original)
        if cleaned:
            result.append(cleaned)
    return result


def dedupe_preserve_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out


def convert_catalog(
    input_csv: Path,
    output_dir: Path,
    include_third_party: bool = False,
) -> dict[str, Any]:
    with input_csv.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        required_cols = {
            "大会",
            "問題",
            "問題ID",
            "題名",
            "難易度（raw）",
            "分類状態",
            "大分類",
            "主解法",
            "補助技法",
            "別解",
            "暫定タグ",
            "全タグID",
            "公式問題URL",
        }
        fieldnames = set(reader.fieldnames or [])
        missing_cols = required_cols - fieldnames
        if missing_cols:
            raise ValueError(f"Missing required CSV columns: {sorted(missing_cols)}")
        rows = list(reader)

    # Pass 1: Build canonical label <-> tagId mapping from non-third-party rows
    tag_label_votes: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    label_to_tag_votes: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    tag_category_votes: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    tag_problem_counts: collections.Counter[str] = collections.Counter()
    category_counts: collections.Counter[str] = collections.Counter()

    for row in rows:
        raw_status = row["分類状態"].strip()
        if raw_status == "第三者データ・暫定" and not include_third_party:
            continue
        tids = dedupe_preserve_order(split_delimited(row["全タグID"]))
        jps: list[str] = []
        for col in ("主解法", "補助技法", "別解", "暫定タグ"):
            jps.extend(split_delimited(row[col]))
        jps = dedupe_preserve_order(jps)
        if len(tids) == len(jps):
            for tid, lbl in zip(tids, jps):
                tag_label_votes[tid][lbl] += 1
                label_to_tag_votes[lbl][tid] += 1

    canonical_label_to_tid = {
        lbl: votes.most_common(1)[0][0] for lbl, votes in label_to_tag_votes.items()
    }

    def map_role_tags(raw_val: str, allowed_tids: set[str]) -> list[str]:
        mapped: list[str] = []
        for lbl in split_delimited(raw_val):
            tid = canonical_label_to_tid.get(lbl)
            if tid and tid in allowed_tids:
                mapped.append(tid)
        return dedupe_preserve_order(mapped)

    seen_ids: set[str] = set()
    problems: list[dict[str, Any]] = []
    contests: list[str] = []
    excluded_third_party_count = 0
    missing_difficulty_count = 0
    tagged_problem_count = 0

    for line_no, row in enumerate(rows, start=2):
        problem_id = row["問題ID"].strip()
        contest_name = row["大会"].strip()
        problem_index = row["問題"].strip()
        title = row["題名"].strip()
        official_url = row["公式問題URL"].strip()
        raw_status = row["分類状態"].strip()

        if not problem_id or not contest_name or not problem_index or not title or not official_url:
            raise ValueError(f"Missing required field on CSV line {line_no}: {row}")
        if problem_id in seen_ids:
            raise ValueError(f"Duplicate problem ID '{problem_id}' on CSV line {line_no}")
        seen_ids.add(problem_id)

        if raw_status not in STATUS_MAP:
            raise ValueError(f"Unknown 分類状態 '{raw_status}' on CSV line {line_no}")
        mapped_status = STATUS_MAP[raw_status]

        diff_str = row["難易度（raw）"].strip()
        if diff_str == "":
            raw_diff: int | None = None
            display_diff: int | None = None
            missing_difficulty_count += 1
        else:
            raw_diff = round(float(diff_str))
            display_diff = clip_difficulty(raw_diff)

        is_third_party = mapped_status == "third_party_provisional"
        if is_third_party and not include_third_party:
            excluded_third_party_count += 1
            classification_status = "third_party_excluded"
            categories: list[str] = []
            tag_ids: list[str] = []
            main_tag_ids: list[str] = []
            aux_tag_ids: list[str] = []
            alt_tag_ids: list[str] = []
            provisional_tag_ids: list[str] = []
        else:
            classification_status = mapped_status
            categories = dedupe_preserve_order(split_delimited(row["大分類"]))
            tag_ids = dedupe_preserve_order(split_delimited(row["全タグID"]))
            allowed_tid_set = set(tag_ids)
            main_tag_ids = map_role_tags(row["主解法"], allowed_tid_set)
            aux_tag_ids = map_role_tags(row["補助技法"], allowed_tid_set)
            alt_tag_ids = map_role_tags(row["別解"], allowed_tid_set)
            provisional_tag_ids = map_role_tags(row["暫定タグ"], allowed_tid_set)
            if tag_ids:
                tagged_problem_count += 1

            for cat in categories:
                category_counts[cat] += 1
            for tid in tag_ids:
                tag_problem_counts[tid] += 1
                for cat in categories:
                    tag_category_votes[tid][cat] += 1

        contest_id = contest_name.lower()
        contests.append(contest_name)

        problems.append(
            {
                "problemId": problem_id,
                "contestId": contest_id,
                "contestName": contest_name,
                "problemIndex": problem_index,
                "title": title,
                "rawDifficulty": raw_diff,
                "displayDifficulty": display_diff,
                "classificationStatus": classification_status,
                "categories": categories,
                "tagIds": tag_ids,
                "mainTagIds": main_tag_ids,
                "auxTagIds": aux_tag_ids,
                "altTagIds": alt_tag_ids,
                "provisionalTagIds": provisional_tag_ids,
                "officialUrl": official_url,
            }
        )

    # Build tags dictionary (fallback to tagId if any tag had no matched label)
    tags_map: dict[str, dict[str, Any]] = {}
    for tid, count in sorted(tag_problem_counts.items()):
        votes = tag_label_votes.get(tid)
        label_ja = votes.most_common(1)[0][0] if votes else tid
        top_categories = [c for c, _ in tag_category_votes[tid].most_common(3)]
        tags_map[tid] = {
            "id": tid,
            "labelJa": label_ja,
            "categories": top_categories,
            "problemCount": count,
        }

    generated_at = datetime.now(timezone.utc).isoformat()
    unique_contests = sorted(set(contests))

    problems_payload = {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "generatedAt": generated_at,
            "contestCount": len(unique_contests),
            "contestRange": f"{unique_contests[0]}..{unique_contests[-1]}" if unique_contests else "",
            "totalProblems": len(problems),
            "taggedProblems": tagged_problem_count,
            "excludedThirdPartyCount": excluded_third_party_count,
            "missingDifficultyCount": missing_difficulty_count,
            "includesThirdPartyTags": include_third_party,
        },
        "problems": problems,
    }

    tags_payload = {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "generatedAt": generated_at,
            "totalTags": len(tags_map),
            "totalCategories": len(category_counts),
        },
        "categories": [
            {"id": cat, "labelJa": cat, "problemCount": cnt}
            for cat, cnt in category_counts.most_common()
        ],
        "tags": tags_map,
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    problems_path = output_dir / "problems.json"
    tags_path = output_dir / "tags.json"

    with problems_path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(problems_payload, f, ensure_ascii=False, separators=(",", ":"))
    with tags_path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(tags_payload, f, ensure_ascii=False, indent=2)

    return {
        "problems_path": str(problems_path),
        "tags_path": str(tags_path),
        "meta": problems_payload["meta"],
        "tag_count": len(tags_map),
        "category_count": len(category_counts),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert ABC_problem_catalog.csv to public JSON.")
    parser.add_argument(
        "--input",
        type=Path,
        required=True,
        help="Path to ABC_problem_catalog.csv",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("public/data"),
        help="Output directory for problems.json and tags.json (default: public/data)",
    )
    parser.add_argument(
        "--include-third-party",
        action="store_true",
        help="Include third-party provisional tags (NOT recommended for public distribution without license confirmation)",
    )
    args = parser.parse_args()

    result = convert_catalog(
        input_csv=args.input,
        output_dir=args.output_dir,
        include_third_party=args.include_third_party,
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
