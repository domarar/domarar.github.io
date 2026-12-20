"""Add a past season's missing competitions to data/archive-YYYY.json.

The 2022 import (import_ksi_archive_2022.py) made a whole season from KSÍ's
competition pages. Later seasons already hold their Íslandsmót leagues, so
this importer only *adds* matches, using the same sources and helpers:

  1. Match ids: the ksi.is pages of each competition listed for the season in
     ksi_import_seasons.json (approved scope; leaf competitions only).
  2. Every id already in any data/archive-YYYY.json or data/games.json is
     skipped – an id is never imported twice, however often this runs.
  3. Match reports: fetch_match_report.py for ids without a report file;
     existing reports are never downloaded again.
  4. Officials: matchesOfficials (chunks of 100) – personId, name, KSÍ's
     Icelandic role, orderNumber.
  5. Records in the 2022/2026 format (season, competitionId, full logo URLs),
     appended to the archive file of the match date's year. Existing records
     are left byte-for-byte unchanged (same order, same serialisation).

Resumable: the match ids found are cached in the work folder, and reports
already on disk are kept, so an interrupted run continues where it stopped.

Usage:
  python import_ksi_season.py 2023 --dry-run   # discovery and checks only
  python import_ksi_season.py 2023             # import
Then: rebuild_archive.py, generate_standings.py YYYY, build_referee_stats.py.
"""

import argparse
import json
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

from ksi_competitions import is_excluded_competition
from import_ksi_archive_2022 import (
    ERROR_DELAY, OFFICIALS_QUERY, PAGE_DELAY, REPORT_DELAY,
    competition_match_ids, gender_of, graphql, iso_utc, logo_url,
)

SCOPE_FILE = Path(__file__).resolve().parent / "ksi_import_seasons.json"
DATA = Path("data")
REPORTS_DIR = DATA / "match-reports"
ARCHIVE_FILE = re.compile(r"^archive-(\d{4})\.json$")
# Seasons this importer may write to (2022 and 2027 are complete and protected)
WRITABLE_FILES = {2023, 2024, 2025, 2026}


def competition_type(name):
    """KSÍ's competition type, as cometMatches gives it (see archive-2026.json)."""
    word = "kvenna" if gender_of(name) == "Female" else "karla"
    if re.match(r"^Lengjubikar", name, re.IGNORECASE):
        return f"Deildarbikarkeppni {word}"
    if re.match(r"^(RM\b|Reykjavíkurmót\b)", name, re.IGNORECASE):
        return f"Reykjavíkurmót mfl. {word}"
    if "bikar" in name.lower():
        return f"Bikarkeppni mfl. {word}"
    return f"Meistaraflokkur {word}"


def read_json(path):
    with Path(path).open(encoding="utf-8") as file:
        return json.load(file)


def write_archive(path, archive):
    # The archive files' own serialisation (indent 2, UTF-8, no final newline)
    Path(path).write_text(json.dumps(archive, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")


def existing_ids():
    """Every match id Dómarar already holds, with the file it is in."""
    found = {}
    for path in sorted(DATA.glob("archive-*.json")):
        if ARCHIVE_FILE.match(path.name):
            for game in read_json(path).get("games") or []:
                found[str(game["id"])] = path.name
    for game in read_json(DATA / "games.json").get("games") or []:
        found.setdefault(str(game["id"]), "games.json")
    return found


def download_reports(ids):
    missing = [i for i in ids if not (REPORTS_DIR / f"{i}.json").exists()]
    print(f"Reports to download: {len(missing)} (already on disk: {len(ids) - len(missing)})")
    failed = []
    for index, match_id in enumerate(missing, start=1):
        print(f"[{index}/{len(missing)}] {match_id}", flush=True)
        try:
            subprocess.run([sys.executable, "fetch_match_report.py", match_id], check=True, stdout=subprocess.DEVNULL)
            time.sleep(REPORT_DELAY)
        except subprocess.CalledProcessError:
            failed.append(match_id)
            time.sleep(ERROR_DELAY)
    for match_id in list(failed):   # one retry
        try:
            subprocess.run([sys.executable, "fetch_match_report.py", match_id], check=True, stdout=subprocess.DEVNULL)
            failed.remove(match_id)
            time.sleep(REPORT_DELAY)
        except subprocess.CalledProcessError:
            time.sleep(ERROR_DELAY)
    if failed:
        raise RuntimeError(f"Reports failed (run again to retry): {failed}")


def fetch_officials(ids):
    by_match = {}
    numbers = [int(i) for i in ids]
    for start in range(0, len(numbers), 100):
        data = graphql(OFFICIALS_QUERY, {"matchIds": numbers[start:start + 100]})
        for entry in data.get("matchesOfficials") or []:
            officials = sorted(entry.get("officials") or [],
                               key=lambda o: o.get("orderNumber") if o.get("orderNumber") is not None else 999)
            by_match[str(entry["matchId"])] = [
                {"personId": o.get("personId"), "name": o.get("name"), "role": o.get("role"), "orderNumber": o.get("orderNumber")}
                for o in officials
            ]
        time.sleep(PAGE_DELAY)
    return by_match


def record(match_id, listed_competition, season, officials, notes):
    report = read_json(REPORTS_DIR / f"{match_id}.json")
    if str(report.get("id")) != match_id:
        raise RuntimeError(f"Report {match_id} has id {report.get('id')}")
    competition = report.get("competition") or {}
    competition_id = int(competition.get("id") or listed_competition)
    if competition_id != listed_competition:
        notes.append(f"{match_id}: listed under {listed_competition}, report says {competition_id}")
    name = competition.get("name") or ""
    if is_excluded_competition(name):
        raise RuntimeError(f"Match {match_id}: {name} is excluded by policy (ksi_competitions.EXCLUDED_COMPETITIONS)")
    home, away = report.get("homeTeam") or {}, report.get("awayTeam") or {}
    home_score = (report.get("homeTeamResult") or {}).get("current")
    away_score = (report.get("awayTeamResult") or {}).get("current")
    played = report.get("liveStatus") == "PLAYED" and home_score is not None and away_score is not None
    description = f"{home.get('name')} - {away.get('name')}"
    if played:
        description += f" {home_score}:{away_score}"
    return {
        "id": int(match_id),
        "date": iso_utc(report["dateTimeUTC"]),
        "season": str(season),
        "description": description,
        "competition": name,
        "competitionId": competition_id,
        "gender": gender_of(name),
        "competitionType": competition_type(name),
        "home": home.get("name"),
        "away": away.get("name"),
        "homeLogo": logo_url(home.get("picture")),
        "awayLogo": logo_url(away.get("picture")),
        "facility": (report.get("facility") or {}).get("name"),
        "status": "PLAYED" if played else report.get("liveStatus"),
        "liveStatus": None,
        "homeScore": home_score,
        "awayScore": away_score,
        "officials": officials,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("season", type=int)
    parser.add_argument("--dry-run", action="store_true", help="discovery and checks only; nothing is written to data/")
    parser.add_argument("--rediscover", action="store_true", help="ignore the cached match ids")
    parser.add_argument("--work", default=str(Path(tempfile.gettempdir()) / "domarar-import"))
    args = parser.parse_args()
    season = args.season
    scope = read_json(SCOPE_FILE)[str(season)]
    competitions = {int(k): v for k, v in scope["competitions"].items()}
    excluded = [name for name in competitions.values() if is_excluded_competition(name)]
    if excluded:
        raise SystemExit(f"Scope lists competitions excluded by policy: {excluded}")
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    print(f"\nDÓMARAR — {season}: adding {len(competitions)} competitions\n")

    # 1. Match ids (cached, so a resumed run does not crawl again)
    cache = work / f"{season}-ids.json"
    listed = read_json(cache) if cache.exists() and not args.rediscover else {}
    for competition_id, name in competitions.items():
        if str(competition_id) not in listed:
            listed[str(competition_id)] = competition_match_ids(competition_id)
            cache.write_text(json.dumps(listed, ensure_ascii=False), encoding="utf-8")
            time.sleep(PAGE_DELAY)
        print(f"{len(listed[str(competition_id)]):4}  {competition_id}  {name}")

    # 2. New ids only; an id in two competitions is an error
    held = existing_ids()
    competition_of, already = {}, 0
    # Only the competitions in the current scope (the cache may hold others)
    listed = {key: ids for key, ids in listed.items() if int(key) in competitions}
    for competition_id, ids in listed.items():
        for match_id in ids:
            if match_id in competition_of:
                raise RuntimeError(f"Match {match_id} listed in two competitions")
            if match_id in held:
                already += 1
                continue
            competition_of[match_id] = int(competition_id)
    print(f"\nListed: {sum(map(len, listed.values()))}  already in Dómarar: {already}  new: {len(competition_of)}"
          f"  (approved scope: {scope['expectedNew']})")
    # A first run must find exactly the approved number; a resumed or repeated
    # run finds the rest of it (or nothing)
    if (already == 0 and len(competition_of) != scope["expectedNew"]) or len(competition_of) > scope["expectedNew"]:
        raise RuntimeError(f"Expected {scope['expectedNew']} new matches, found {len(competition_of)}")
    if args.dry_run:
        print("Dry run: nothing written.")
        return

    # 3. Reports, 4. officials
    download_reports(list(competition_of))
    officials = fetch_officials(list(competition_of))

    # 5. Records, grouped by the archive file of their date's year
    notes, by_file = [], {}
    for match_id, competition_id in competition_of.items():
        game = record(match_id, competition_id, season, officials.get(match_id, []), notes)
        year = int(game["date"][:4])
        if year not in WRITABLE_FILES or year not in (season - 1, season):
            raise RuntimeError(f"Match {match_id} ({game['date']}) would go to archive-{year}.json – not allowed")
        by_file.setdefault(year, []).append(game)
    for year, games in sorted(by_file.items()):
        path = DATA / f"archive-{year}.json"
        archive = read_json(path)
        ids = {str(g["id"]) for g in archive["games"]}
        if ids & {str(g["id"]) for g in games}:
            raise RuntimeError(f"{path}: id already present")
        games.sort(key=lambda g: (g["date"], g["id"]))
        archive["games"].extend(games)
        if "gameCount" in archive:
            archive["gameCount"] = len(archive["games"])
        if "updatedAt" in archive:
            archive["updatedAt"] = datetime.now(timezone.utc).isoformat()
        write_archive(path, archive)
        print(f"Added {len(games)} matches to {path} (now {len(archive['games'])})")
    summary = {"season": season, "added": {str(y): [g["id"] for g in v] for y, v in by_file.items()}, "notes": notes}
    (work / f"{season}-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Notes: {len(notes)}" + "".join(f"\n  {n}" for n in notes[:20]))


if __name__ == "__main__":
    main()
