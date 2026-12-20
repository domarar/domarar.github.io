#!/usr/bin/env python3
"""How the nightly archive run (.github/workflows/update-archive.yml) merges
KSÍ's fresh match list into an existing data/archive-YYYY.json.

The nightly run rebuilds a year's archive from KSÍ's cometMatches list. That
list only holds the competitions the nightly run follows
(ksi_competitions.is_followed_match), and for some finished matches it has no
score. Without these rules a nightly run would undo the season backfills
(import_ksi_season.py) and the documented data fixes. The rules:

1. Excluded matches are never added again. Any match id in data/excluded/
   (competitions excluded by policy, and records removed by a documented
   decision in data/excluded/removed.json) is skipped.
2. A recorded score is never replaced by a missing one. For a finished
   (PLAYED) past match that KSÍ lists without a score, the archived score is
   kept. A score KSÍ does give always wins, so KSÍ's own score corrections
   still come through.
3. Archived past matches the nightly run does not follow (a backfill, e.g.
   Lengjubikar and Reykjavíkurmót 2026) are kept unchanged.
4. Safety check, unchanged: if KSÍ's list leaves out an archived past match of
   a competition the nightly run follows, the run stops and writes nothing
   (an incomplete or faulty API response never replaces the archive).
   Future fixtures that disappear are dropped as before (rescheduled matches).

  python archive_merge.py check   – no excluded match is in any data/archive-YYYY.json
"""

import json
import re
import sys
from pathlib import Path

from ksi_competitions import game_season, is_followed_competition

DATA_DIR = Path(__file__).resolve().parent / "data"
SEASON_FILE = re.compile(r"archive-20\d{2}\.json")


def excluded_ids(data_dir=DATA_DIR):
    """Match ids in data/excluded/*.json: the 'games' of the policy files and
    the 'removals' of removed.json."""
    ids = set()
    folder = Path(data_dir) / "excluded"
    if not folder.is_dir():
        return ids
    for path in sorted(folder.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        for game in data.get("games") or []:
            if game.get("id") is not None:
                ids.add(game["id"])
        for removal in data.get("removals") or []:
            if removal.get("id") is not None:
                ids.add(removal["id"])
    return ids


def is_followed_record(game):
    """Would the nightly run list this archived record? (Archived records are
    all adult matches; their category is not stored.)"""
    competition = {
        "category": "Adults",
        "name": game.get("competition"),
        "competitionType": game.get("competitionType"),
    }
    return is_followed_competition(competition, game_season(game))


def _is_past(game, today):
    return (game.get("date") or "")[:10] < today


def _has_score(game):
    return game.get("homeScore") is not None and game.get("awayScore") is not None


def merge_archive(previous_by_id, fetched, excluded, today):
    """previous_by_id: {id: archived record}; fetched: records built from KSÍ's
    list tonight; excluded: ids never to add; today: "YYYY-MM-DD".
    Returns (games sorted by date, summary lines). Raises RuntimeError when an
    archived past match of a followed competition is missing from KSÍ's list."""
    games, kept_scores, score_changes, skipped = [], [], [], []
    for game in fetched:
        match_id = game.get("id")
        if match_id in excluded:
            skipped.append(match_id)
            continue
        previous = previous_by_id.get(match_id)
        if previous and _has_score(previous):
            if (_is_past(game, today) and game.get("status") == "PLAYED"
                    and game.get("homeScore") is None and game.get("awayScore") is None):
                game = {**game, "homeScore": previous["homeScore"], "awayScore": previous["awayScore"]}
                kept_scores.append(match_id)
            elif _has_score(game) and (game["homeScore"], game["awayScore"]) != (previous["homeScore"], previous["awayScore"]):
                score_changes.append(f"{match_id} {previous['homeScore']}:{previous['awayScore']} → {game['homeScore']}:{game['awayScore']}")
        games.append(game)

    fetched_ids = {game.get("id") for game in fetched}
    carried, missing = [], []
    for match_id, previous in previous_by_id.items():
        if match_id in fetched_ids or match_id in excluded or not _is_past(previous, today):
            continue
        if is_followed_record(previous):
            missing.append(match_id)
        else:
            games.append(previous)
            carried.append(match_id)
    if missing:
        raise RuntimeError(
            f"API omitted {len(missing)} previously archived past matches; "
            "refusing to overwrite archive"
        )

    games.sort(key=lambda game: game.get("date") or "")
    summary = [
        f"Kept {len(carried)} archived past matches the nightly run does not follow",
        f"Kept the archived score of {len(kept_scores)} finished matches KSÍ lists without a score",
        f"Skipped {len(skipped)} excluded matches",
        f"KSÍ changed the score of {len(score_changes)} archived matches" + (": " + "; ".join(score_changes) if score_changes else ""),
    ]
    return games, summary


def check(data_dir=DATA_DIR):
    """Every excluded id is absent from the season archives; returns the count."""
    excluded = excluded_ids(data_dir)
    for path in sorted(Path(data_dir).iterdir()):
        if not SEASON_FILE.fullmatch(path.name):
            continue
        games = json.loads(path.read_text(encoding="utf-8")).get("games") or []
        back = sorted(game["id"] for game in games if game.get("id") in excluded)
        if back:
            raise RuntimeError(f"{path.name}: excluded matches present: {back[:10]}")
    return len(excluded)


if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        print(f"{check()} excluded matches, none in the season archives")
    else:
        print(__doc__)
