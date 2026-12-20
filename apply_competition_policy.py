"""Apply the competition policy (ksi_competitions.EXCLUDED_COMPETITIONS) to the
stored data: matches of excluded competitions leave the season archives and
data/games.json, and are kept, unchanged, in data/excluded/.

  data/archive-YYYY.json  → data/excluded/archive-YYYY.json   (same record format)
  data/games.json         → data/excluded/games.json

Nothing is deleted: the match reports stay in data/match-reports, and a
record moved to data/excluded/ can be put back if the policy changes. The
other records keep their order and serialisation, byte for byte. Running it
again moves nothing.

Afterwards: rebuild_archive.py, generate_standings.py for each changed
season, build_referee_stats.py.

Usage: python apply_competition_policy.py [--dry-run]
"""

import argparse
import json
import re
from collections import Counter
from pathlib import Path

from ksi_competitions import is_excluded_competition

DATA = Path("data")
EXCLUDED_DIR = DATA / "excluded"


def read(path):
    with Path(path).open(encoding="utf-8") as file:
        return json.load(file)


def write(path, data):
    # The data files' own serialisation (indent 2, UTF-8, no final newline)
    Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    files = sorted(p for p in DATA.glob("archive-*.json") if re.fullmatch(r"archive-20\d{2}\.json", p.name))
    files.append(DATA / "games.json")
    total = 0
    for path in files:
        data = read(path)
        games = data.get("games") or []
        moved = [g for g in games if is_excluded_competition(g.get("competition"))]
        if not moved:
            print(f"{path}: nothing to move")
            continue
        total += len(moved)
        by_competition = Counter(g.get("competition") for g in moved)
        print(f"{path}: {len(moved)} matches → {EXCLUDED_DIR / path.name}")
        for name, count in sorted(by_competition.items()):
            print(f"    {count:4}  {name}")
        if args.dry_run:
            continue
        target = EXCLUDED_DIR / path.name
        kept = read(target) if target.exists() else {
            "description": "Matches of competitions excluded by ksi_competitions.EXCLUDED_COMPETITIONS "
                           f"(moved from data/{path.name} by apply_competition_policy.py). Not shown or counted "
                           "by Dómarar; kept unchanged so they can be restored. Reports: data/match-reports.",
            "games": [],
        }
        held = {g["id"] for g in kept["games"]}
        kept["games"].extend(g for g in moved if g["id"] not in held)
        EXCLUDED_DIR.mkdir(parents=True, exist_ok=True)
        write(target, kept)
        data["games"] = [g for g in games if not is_excluded_competition(g.get("competition"))]
        if "gameCount" in data:
            data["gameCount"] = len(data["games"])
        write(path, data)
    print(f"\n{'Would move' if args.dry_run else 'Moved'} {total} matches.")


if __name__ == "__main__":
    main()
