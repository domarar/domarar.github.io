"""Official team lists of group competitions, for standings before kick-off.

`python fetch_competition_teams.py 2027` reads the season's matches in
data/games.json and data/archive-{2026,2027}.json, asks KSÍ for the team list
of every competition (by its KSÍ id, stored on each match as competitionId)
that is not in data/standings-teams-2027.json yet, and adds it there.
generate_standings.py then lists those teams with zero matches and zero
points until they play.

Only competitions that KSÍ ranks in a table are kept: knockout stages
(Úrslit, cups, play-offs) and lists that do not agree with the known
fixtures are left out.

Safeguards (the games workflow runs every 15 minutes):
  * a stored list is never fetched again, changed or removed;
  * a list that did not agree with the fixtures is asked again at most
    once a day ("rejected" in the file, with the date);
  * the first network or API error ends the run (no further requests),
    keeping the file as it is;
  * an unreadable file is left untouched and nothing is written;
  * the script always exits 0, so match updates are never interrupted.
"""

import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from ksi_competitions import game_season

ENDPOINT = "https://www.abler.io/comet-backend/graphql"
DATA_DIR = Path("data")
QUERY = """query CompetitionTeams($id: Int!) {
  competition(id: $id) { standings { standings { position team { name } } } }
}"""

# Knockout stages have no table (KSÍ returns placeholders such as "." or
# "Úrslitaleikur"); Lengjubikar is a league cup with group tables.
KNOCKOUT = re.compile(r"úrslit|umspil|undankeppni|forkeppni|bikar", re.IGNORECASE)
LEAGUE_CUP = re.compile(r"^(?:Lengjubikar|Deildabikar)", re.IGNORECASE)


def is_knockout(name):
    name = name or ""
    if re.search(r"úrslit|umspil", name, re.IGNORECASE):
        return True
    return bool(KNOCKOUT.search(name)) and not LEAGUE_CUP.search(name.strip())


def season_competitions(season):
    """{competitionId: {"competition", "gender", "teams" (known fixtures)}}"""
    found = {}
    files = [DATA_DIR / "games.json",
             DATA_DIR / f"archive-{int(season) - 1}.json",
             DATA_DIR / f"archive-{season}.json"]
    for path in files:
        if not path.exists():
            continue
        with open(path, encoding="utf-8") as file:
            games = json.load(file).get("games") or []
        for game in games:
            cid = game.get("competitionId")
            if cid is None or game_season(game) != season:
                continue
            entry = found.setdefault(str(cid), {
                "competition": game.get("competition"),
                "gender": game.get("gender"),
                "teams": set(),
            })
            entry["teams"].update(t for t in (game.get("home"), game.get("away")) if t)
    return found


def fetch_teams(cid):
    payload = {"query": QUERY, "variables": {"id": int(cid)}}
    request = urllib.request.Request(
        ENDPOINT,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "domarar-website"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        result = json.load(response)
    if result.get("errors"):
        raise RuntimeError(json.dumps(result["errors"], ensure_ascii=False))
    standings = ((result.get("data") or {}).get("competition") or {}).get("standings") or {}
    blocks = standings if isinstance(standings, list) else [standings]
    rows = [row for block in blocks for row in (block.get("standings") or [])]
    rows.sort(key=lambda row: row.get("position") or 0)
    return [((row.get("team") or {}).get("name") or "").strip() for row in rows]


def main(season):
    if not re.fullmatch(r"20\d{2}", season):
        raise SystemExit(f"Invalid season: {season}")
    out_file = DATA_DIR / f"standings-teams-{season}.json"
    stored, rejected = {}, {}
    if out_file.exists():
        try:
            with open(out_file, encoding="utf-8") as file:
                data = json.load(file)
            stored = dict(data.get("competitions") or {})
            rejected = dict(data.get("rejected") or {})
        except (OSError, ValueError, AttributeError) as error:
            # Never overwrite a file that could not be read
            print(f"Warning: {out_file} unreadable ({error}); left as it is")
            return

    today = datetime.now(timezone.utc).date().isoformat()
    changed = False
    for cid, entry in sorted(season_competitions(season).items()):
        if cid in stored or is_knockout(entry["competition"]) or rejected.get(cid) == today:
            continue
        try:
            teams = fetch_teams(cid)
        except Exception as error:  # network, API – try again next run
            print(f"Warning: no team list for {entry['competition']} ({cid}): {error}; stopping for this run")
            break
        teams = [t for t in teams if len(t) > 1]
        # The list must contain every team already seen in its fixtures;
        # otherwise it is not this group's participant list.
        if len(teams) < 2 or not entry["teams"] <= set(teams):
            print(f"Skipped {entry['competition']} ({cid}): no usable team list (asked again tomorrow)")
            rejected[cid] = today
            changed = True
            continue
        stored[cid] = {"competition": entry["competition"], "gender": entry["gender"], "teams": teams}
        rejected.pop(cid, None)
        changed = True

    if changed:
        output = {"season": season, "competitions": stored}
        if rejected:
            output["rejected"] = rejected
        tmp = out_file.with_suffix(".json.tmp")
        with open(tmp, "w", encoding="utf-8") as file:
            json.dump(output, file, ensure_ascii=False, indent=2)
            file.write("\n")
        tmp.replace(out_file)   # all or nothing
    print(f"Team lists for {season}: {len(stored)} competitions")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python fetch_competition_teams.py SEASON")
    try:
        main(sys.argv[1])
    except Exception as error:  # never stop the workflow's match updates
        print(f"Warning: team lists not updated: {error}")

