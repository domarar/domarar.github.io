"""Import the complete 2022 season into data/archive-2022.json.

KSÍ's match listing (cometMatches, used by update-archive.yml) no longer
returns past seasons, but every 2022 match is still served by id. So:

  1. Match ids: the ksi.is competition pages (as import_ksi_archive*.py).
  2. Match reports: fetch_match_report.py (as backfill_archive_reports.py),
     saved to data/match-reports/{id}.json; existing reports are kept.
  3. Officials: matchesOfficials in chunks of 100 (the archive workflow's
     query) – personId, name, KSÍ's Icelandic role, orderNumber.
  4. data/archive-2022.json in the archive workflow's record format, built
     from the report (date, teams, logos, venue, score) and the officials.
     KSÍ's own competition names are kept unchanged.

Scope (approved): every senior league, the Mjólkurbikar cups, Lengjubikarinn
and Reykjavíkurmót – 1,539 matches. Meistarakeppni and Faxaflóamót are not
followed by Dómarar in any season and are left out.

Usage: python import_ksi_archive_2022.py   (then rebuild_archive.py,
generate_standings.py 2022 and build_referee_stats.py)
"""

import json
import re
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

YEAR = 2022
ENDPOINT = "https://www.abler.io/comet-backend/graphql"
ARCHIVE_FILE = Path(f"data/archive-{YEAR}.json")
REPORTS_DIR = Path("data/match-reports")


def logo_url(picture):
    """A report's team picture id as the archive's logo URL (as in 2023–2026)."""
    return f"https://comet.ksi.is/file?id={picture}" if picture else None
PAGE_DELAY = 1
REPORT_DELAY = 3
ERROR_DELAY = 45

# KSÍ competition id → KSÍ's 2022 name (from ksi.is, season 2022)
COMPETITIONS_2022 = {
    # Men's leagues
    190173: "Besta deild karla 2022",
    190181: "Besta deild karla 2022 - Efri hluti",
    190167: "Besta deild karla 2022 - Neðri hluti",
    190202: "Íslandsmót KSÍ - Lengjudeild karla 2022",
    190199: "2. deild karla",
    190195: "3. deild karla",
    190188: "4. deild karla A riðill",
    190189: "4. deild karla B riðill",
    190183: "4. deild karla C riðill",
    190190: "4. deild karla D riðill",
    190185: "4. deild karla E riðill",
    190184: "4. deild karla Úrslit",
    186493: "4. deild karla umspil um sæti í 5. deild",
    # Women's leagues
    190196: "Besta deild kvenna 2022",
    190197: "Íslandsmót KSÍ - Lengjudeild kvenna 2022",
    190200: "2. deild kvenna",
    190187: "2. deild kvenna - Efri hluti",
    190168: "2. deild kvenna - Neðri hluti",
    # Cups
    190201: "Bikarkeppni KSÍ - Mjólkurbikar karla",
    190198: "Bikarkeppni KSÍ - Mjólkurbikar kvenna",
    # Lengjubikarinn (league cup)
    190270: "Lengjubikarinn - A deild karla riðill 1",
    190308: "Lengjubikarinn - A deild karla riðill 2",
    190292: "Lengjubikarinn - A deild karla riðill 3",
    190288: "Lengjubikarinn - A deild karla riðill 4",
    190287: "Lengjubikarinn - A deild karla Úrslit",
    190289: "Lengjubikarinn - A deild kvenna riðill 1",
    190295: "Lengjubikarinn - A deild kvenna riðill 2",
    190285: "Lengjubikarinn - A deild kvenna Úrslit",
    190293: "Lengjubikarinn - B deild karla riðill 1",
    190291: "Lengjubikarinn - B deild karla riðill 2",
    190297: "Lengjubikarinn - B deild karla riðill 3",
    190286: "Lengjubikarinn - B deild karla riðill 4",
    190307: "Lengjubikarinn - B deild karla Úrslit",
    190303: "Lengjubikarinn - B deild kvenna",
    190290: "Lengjubikarinn - C deild karla riðill 1",
    190306: "Lengjubikarinn - C deild karla riðill 2",
    190305: "Lengjubikarinn - C deild karla riðill 3",
    190302: "Lengjubikarinn - C deild karla riðill 4",
    190301: "Lengjubikarinn - C deild karla riðill 5",
    190296: "Lengjubikarinn - C deild karla riðill 6",
    190300: "Lengjubikarinn - C deild karla Úrslit",
    190299: "Lengjubikarinn - C deild kvenna riðill 1",
    190304: "Lengjubikarinn - C deild kvenna riðill 2",
    190294: "Lengjubikarinn - C deild kvenna Úrslit",
    # Reykjavíkurmót
    186082: "RM m.fl. karla A-riðill",
    190101: "RM m.fl. karla B-riðill",
    190102: "RM m.fl. karla Úrslit",
    186083: "RM m.fl. kvenna",
}

EXPECTED_MATCHES = 1539

MATCH_LINK = re.compile(r"/leikir-og-urslit/felagslid/leikur\?id=(\d+)")

OFFICIALS_QUERY = """
query MatchesOfficials($matchIds: [Int!]!) {
  matchesOfficials(matchIds: $matchIds) {
    matchId
    officials { personId name role orderNumber }
  }
}
"""


def http_get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (domarar-archive)"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read().decode("utf-8")


def graphql(query, variables):
    request = urllib.request.Request(
        ENDPOINT,
        data=json.dumps({"query": query, "variables": variables}).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "domarar-archive"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        result = json.load(response)
    if result.get("errors"):
        raise RuntimeError(json.dumps(result["errors"], ensure_ascii=False))
    return result["data"]


def competition_match_ids(competition_id):
    ids = []
    for page in range(1, 40):
        html = http_get(
            "https://www.ksi.is/oll-mot/mot"
            f"?id={competition_id}&banner-tab=matches-and-results&page={page}&toggle=results"
        )
        new = [i for i in dict.fromkeys(MATCH_LINK.findall(html)) if i not in ids]
        if not new:
            return ids
        ids.extend(new)
        time.sleep(PAGE_DELAY)
    raise RuntimeError(f"Competition {competition_id}: too many pages")


def gender_of(name):
    return "Female" if re.search(r"\bkvenna\b", name) else "Male"


def competition_type(name):
    """KSÍ's competition type, as cometMatches gives it for later seasons."""
    word = "kvenna" if gender_of(name) == "Female" else "karla"
    if name.startswith("Lengjubikarinn"):
        return f"Deildarbikarkeppni {word}"
    if name.startswith("RM "):
        return f"Reykjavíkurmót mfl. {word}"
    if "bikar" in name.lower():
        return f"Bikarkeppni mfl. {word}"
    return f"Meistaraflokkur {word}"


def iso_utc(milliseconds):
    moment = datetime.fromtimestamp(milliseconds / 1000, tz=timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.000Z")


def main():
    print(f"\nDÓMARAR — {YEAR} archive import\n")

    # 1. Match ids per competition
    competition_of = {}
    for competition_id, name in COMPETITIONS_2022.items():
        ids = competition_match_ids(competition_id)
        for match_id in ids:
            if match_id in competition_of:
                raise RuntimeError(f"Match {match_id} listed in two competitions")
            competition_of[match_id] = competition_id
        print(f"{len(ids):4}  {name}")
        time.sleep(PAGE_DELAY)
    print(f"\nMatches found: {len(competition_of)}")
    if len(competition_of) != EXPECTED_MATCHES:
        raise RuntimeError(f"Expected {EXPECTED_MATCHES} matches, found {len(competition_of)}")

    # 2. Match reports (kept when already downloaded)
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    missing = [i for i in competition_of if not (REPORTS_DIR / f"{i}.json").exists()]
    print(f"Reports to download: {len(missing)}")
    failed = []
    for index, match_id in enumerate(missing, start=1):
        print(f"[{index}/{len(missing)}] {match_id}", flush=True)
        try:
            subprocess.run([sys.executable, "fetch_match_report.py", match_id], check=True,
                           stdout=subprocess.DEVNULL)
            time.sleep(REPORT_DELAY)
        except subprocess.CalledProcessError:
            failed.append(match_id)
            time.sleep(ERROR_DELAY)
    for match_id in list(failed):   # one retry
        try:
            subprocess.run([sys.executable, "fetch_match_report.py", match_id], check=True,
                           stdout=subprocess.DEVNULL)
            failed.remove(match_id)
            time.sleep(REPORT_DELAY)
        except subprocess.CalledProcessError:
            time.sleep(ERROR_DELAY)
    if failed:
        raise RuntimeError(f"Reports failed: {failed}")

    # 3. Officials
    officials_by_match = {}
    ids = [int(i) for i in competition_of]
    for start in range(0, len(ids), 100):
        data = graphql(OFFICIALS_QUERY, {"matchIds": ids[start:start + 100]})
        for entry in data.get("matchesOfficials") or []:
            officials = sorted(
                entry.get("officials") or [],
                key=lambda o: o.get("orderNumber") if o.get("orderNumber") is not None else 999,
            )
            officials_by_match[str(entry["matchId"])] = [
                {
                    "personId": o.get("personId"),
                    "name": o.get("name"),
                    "role": o.get("role"),
                    "orderNumber": o.get("orderNumber"),
                }
                for o in officials
            ]
        time.sleep(PAGE_DELAY)

    # 4. Archive records
    games = []
    for match_id, competition_id in competition_of.items():
        with (REPORTS_DIR / f"{match_id}.json").open(encoding="utf-8") as file:
            report = json.load(file)
        if str(report.get("id")) != match_id:
            raise RuntimeError(f"Report {match_id} has id {report.get('id')}")
        competition = report.get("competition") or {}
        if int(competition.get("id") or 0) != competition_id:
            raise RuntimeError(f"Match {match_id}: competition {competition} != {competition_id}")
        name = competition.get("name") or COMPETITIONS_2022[competition_id]
        home, away = report.get("homeTeam") or {}, report.get("awayTeam") or {}
        home_score = (report.get("homeTeamResult") or {}).get("current")
        away_score = (report.get("awayTeamResult") or {}).get("current")
        played = report.get("liveStatus") == "PLAYED" and home_score is not None and away_score is not None
        description = f"{home.get('name')} - {away.get('name')}"
        if played:
            description += f" {home_score}:{away_score}"
        games.append({
            "id": int(match_id),
            "date": iso_utc(report["dateTimeUTC"]),
            "season": str(YEAR),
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
            "officials": officials_by_match.get(match_id, []),
        })

    games.sort(key=lambda game: (game["date"], game["id"]))
    outside = [g["id"] for g in games if not g["date"].startswith(str(YEAR))]
    if outside:
        raise RuntimeError(f"Matches dated outside {YEAR}: {outside}")

    output = {
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "year": YEAR,
        "dateFrom": f"{YEAR}-01-01",
        "dateTo": f"{YEAR}-12-31",
        "gameCount": len(games),
        "games": games,
    }
    with ARCHIVE_FILE.open("w", encoding="utf-8") as file:
        json.dump(output, file, ensure_ascii=False, indent=2)

    print(f"\nSaved {len(games)} matches to {ARCHIVE_FILE}")
    print(f"Played: {sum(g['status'] == 'PLAYED' for g in games)}")
    print(f"With officials: {sum(bool(g['officials']) for g in games)}")


if __name__ == "__main__":
    main()
