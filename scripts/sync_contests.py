#!/usr/bin/env python3
"""
Fetch AtCoder Problems contests.json and write a compact static baseline
(`public/data/contests.json`) covering all contests referenced by `public/data/problems.json`
plus ABC/ARC/AGC contests.

Used as a guaranteed fallback when live contest metadata cannot be fetched from the browser.
"""

from __future__ import annotations

import argparse
import gzip
import json
import urllib.request
from pathlib import Path

CONTESTS_URL = "https://kenkoooo.com/atcoder/resources/contests.json"


def sync_contests(catalog_path: Path, output_path: Path) -> dict[str, int]:
    catalog_contest_ids: set[str] = set()
    if catalog_path.exists():
        with catalog_path.open("r", encoding="utf-8") as f:
            catalog = json.load(f)
        for p in catalog.get("problems", []):
            cid = str(p.get("contestId", "")).lower()
            if cid:
                catalog_contest_ids.add(cid)

    req = urllib.request.Request(
        CONTESTS_URL,
        headers={
            "Accept-Encoding": "gzip",
            "User-Agent": "AlgoNote-ContestSync/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read()
        if resp.info().get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
        all_contests = json.loads(raw.decode("utf-8"))

    trimmed: list[dict[str, object]] = []
    for c in all_contests:
        cid = str(c.get("id", "")).lower()
        if not cid:
            continue
        if (
            cid in catalog_contest_ids
            or cid.startswith("abc")
            or cid.startswith("arc")
            or cid.startswith("agc")
        ):
            trimmed.append(
                {
                    "id": cid,
                    "startEpochSecond": int(c.get("start_epoch_second", 0)),
                    "durationSecond": int(c.get("duration_second", 0)),
                    "title": str(c.get("title", cid)),
                }
            )

    trimmed.sort(key=lambda x: (int(x["startEpochSecond"]), str(x["id"])))
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(trimmed, f, ensure_ascii=False, separators=(",", ":"))

    return {
        "totalUpstream": len(all_contests),
        "written": len(trimmed),
        "bytes": output_path.stat().st_size,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync compact static contests.json baseline.")
    parser.add_argument("--catalog", type=Path, default=Path("public/data/problems.json"))
    parser.add_argument("--output", type=Path, default=Path("public/data/contests.json"))
    args = parser.parse_args()
    summary = sync_contests(args.catalog, args.output)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
