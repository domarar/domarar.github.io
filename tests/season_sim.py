"""Season simulation for tests/season.test.js (not part of the site).

Runs the real pipeline scripts (build_referee_stats.py, generate_standings.py,
ksi_competitions.py) on copies of this tree's data/ plus synthetic
Reykjavíkurmót matches, and checks that

  * production statistics and standings are unchanged by the new code,
  * a December 2026 match of KSÍ season 2027 counts once, in 2027 only,
  * newly completed matches and corrections to existing records flow
    through to the statistics on the next rebuild,
  * 2026 stays the default season until a 2027 Íslandsmót league exists.

usage: python season_sim.py REPO_ROOT WORK_DIR
Prints one JSON object: {"checks": [...], "parity": {...}, "simData": DIR}.
WORK_DIR/sim-data afterwards holds the data files of scenario B (for the
browser checks). Nothing in REPO_ROOT is written.
"""

import copy
import json
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(sys.argv[1]).resolve()
WORK = Path(sys.argv[2]).resolve()
DATA = REPO / "data"
SCRIPTS = ("ksi_competitions.py", "build_referee_stats.py", "generate_standings.py")

sys.path.insert(0, str(REPO))
import ksi_competitions as kc  # noqa: E402

checks = []


def check(name, ok, detail=""):
    checks.append({"name": name, "ok": bool(ok), "detail": "" if ok else str(detail)[:400]})


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def dump(path, value):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def run(args, cwd):
    result = subprocess.run([sys.executable, *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8")
    if result.returncode != 0:
        raise RuntimeError(f"{args}: {result.stderr[-800:]}")
    return result.stdout


# ---------------------------------------------------------------------------
# Synthetic matches (ids far outside KSÍ's range)
# ---------------------------------------------------------------------------
HREINN = {"personId": 67442, "name": "Hreinn Magnússon", "role": "Dómari", "orderNumber": 1}
AD1 = {"personId": 2446, "name": "Antoníus Bjarki Halldórsson", "role": "Aðstoðardómari 1", "orderNumber": 2}
AD2 = {"personId": 54306, "name": "Þráinn Jón Elmarsson", "role": "Aðstoðardómari 2", "orderNumber": 3}
OTHER_REF = {"personId": 999001, "name": "Prófun Dómarason", "role": "Dómari", "orderNumber": 1}


def game(id_, date, season, competition, ctype, gender, home, away, status, score, officials):
    record = {
        "id": id_, "date": date, "description": f"{home} - {away}",
        "competition": competition, "gender": gender, "competitionType": ctype,
        "home": home, "away": away, "homeLogo": "", "awayLogo": "", "facility": "Prófunarvöllur",
        "status": status, "liveStatus": None,
        "homeScore": score[0] if score else None, "awayScore": score[1] if score else None,
        "officials": copy.deepcopy(officials),
    }
    if season is not None:
        record["season"] = season
    return record


G1 = game(990001, "2026-12-15T18:30:00.000Z", "2027",
          "Reykjavíkurmót 2027 - Meistaraflokkur karla A riðill", "Reykjavíkurmót mfl. karla", "Male",
          "Fram", "Fjölnir", "PLAYED", (2, 1), [HREINN, AD1, AD2])
# KSÍ's misnamed 2027 B group, played in January 2027
G2 = game(990002, "2027-01-10T19:00:00.000Z", "2027",
          "Reykjavíkurmót 2026 - Meistaraflokkur karla B riðill", "Reykjavíkurmót mfl. karla", "Male",
          "Víkingur R.", "Valur", "SCHEDULED", None, [HREINN, AD1, AD2])
# Women's group (KSÍ's double space); Hreinn as an assistant
G3 = game(990003, "2026-12-17T19:00:00.000Z", "2027",
          "Reykjavíkurmót 2027 -  Mfl. kvenna A-riðill", "Reykjavíkurmót mfl. kvenna", "Female",
          "Fram", "KR", "PLAYED", (0, 3), [OTHER_REF, {**HREINN, "role": "Aðstoðardómari 1", "orderNumber": 2}])


def event(kind, phase="SECOND_HALF"):
    return {"eventType": {"fcdName": kind}, "matchPhase": {"fcdName": phase}}


REPORT_G1 = {"id": 990001, "events": [
    event("YELLOW", "FIRST_HALF"), event("YELLOW"), event("SECOND_YELLOW"), event("RED"),
    event("PENALTY"), event("PENALTY_FAILED", "FIRST_HALF"),
    event("PENALTY", "PEN"),           # shoot-out: not a penalty awarded
]}


# ---------------------------------------------------------------------------
# Statistics
# ---------------------------------------------------------------------------
class Reports:
    """Real data/match-reports plus synthetic reports, without copying 3,600 files."""

    def __init__(self, extra_dir):
        self.extra = Path(extra_dir)

    def __truediv__(self, name):
        extra = self.extra / name
        return extra if extra.exists() else DATA / "match-reports" / name


def build_stats(games, extra_reports):
    import build_referee_stats as brs
    archive = WORK / "stats-archive.json"
    dump(archive, {"games": games})
    real_path = brs.Path
    brs.Path = lambda value: value if isinstance(value, Reports) else real_path(value)
    try:
        return brs.build_statistics(archive, Reports(extra_reports))
    finally:
        brs.Path = real_path


def league(stats, season, name):
    return next((item for item in stats["seasons"].get(season, []) if item["name"] == name), None)


def person(entries, name):
    return next((item for item in entries or [] if item["name"] == name), None)


def career(stats, name, bucket="referees"):
    return sum(
        (person(item[bucket], name) or {}).get("appearances", 0)
        for leagues in stats["seasons"].values() for item in leagues
    )


def without(stats, *seasons):
    return {key: value for key, value in stats["seasons"].items() if key not in seasons}


production_archive = load(DATA / "archive.json")
production_games = production_archive["games"]
committed_stats = load(DATA / "referee-stats.json")

reports_dir = WORK / "extra-reports"
reports_dir.mkdir(parents=True, exist_ok=True)

base = build_stats(production_games, reports_dir)
check("stats: production data rebuilt with the new code = committed referee-stats.json",
      {k: v for k, v in base.items() if k != "defaultSeason"} == {k: v for k, v in committed_stats.items() if k != "defaultSeason"})
check("stats: default season on production data is 2026", base["defaultSeason"] == "2026", base["defaultSeason"])
check("stats: production data has no 2027 season yet", "2027" not in base["seasons"], list(base["seasons"]))

# Scenario A: tonight's match played (with report), B group not yet played, women's match played
dump(reports_dir / "990001.json", REPORT_G1)
scenario_a = production_games + [G1, G2, G3]
stats_a = build_stats(scenario_a, reports_dir)
karla = league(stats_a, "2027", "Reykjavíkurmót karla")
kvenna = league(stats_a, "2027", "Reykjavíkurmót kvenna")
check("A: 2027 holds exactly Reykjavíkurmót karla + kvenna, in that order",
      [item["name"] for item in stats_a["seasons"].get("2027", [])] == ["Reykjavíkurmót karla", "Reykjavíkurmót kvenna"],
      [item["name"] for item in stats_a["seasons"].get("2027", [])])
check("A: every season before 2027 is unchanged", without(stats_a, "2027") == base["seasons"])
check("A: the December match counts in 2027 only (not 2026)",
      not any(league(stats_a, "2026", n) for n in ("Reykjavíkurmót karla", "Reykjavíkurmót kvenna")))
check("A: unplayed B-group match is not counted (playedGames 1)", karla and karla["playedGames"] == 1, karla and karla["playedGames"])
hreinn = person(karla and karla["referees"], "Hreinn Magnússon") or {}
check("A: Hreinn – 1 appearance, 1 reported game",
      hreinn.get("appearances") == 1 and hreinn.get("reportedGames") == 1, hreinn)
check("A: cards and penalties – 2 yellow, 2 red (SECOND_YELLOW + RED), 2 penalties (shoot-out excluded)",
      (hreinn.get("yellow"), hreinn.get("red"), hreinn.get("penalty")) == (2, 2, 2), hreinn)
check("A: averages per reported game",
      hreinn.get("averages") == {"yellow": 2.0, "red": 2.0, "penalty": 2.0}, hreinn.get("averages"))
check("A: competition averages and report coverage",
      karla["leagueAverages"] == {"yellow": 2.0, "red": 2.0, "penalty": 2.0}
      and karla["reportCoverage"] == {"available": 1, "total": 1, "complete": True}, karla)
check("A: assistants counted in their role",
      [(a["name"], a["appearances"]) for a in karla["assistants"]]
      == [("Antoníus Bjarki Halldórsson", 1), ("Þráinn Jón Elmarsson", 1)], karla["assistants"])
check("A: women's competition – Hreinn as assistant, not as referee",
      kvenna and person(kvenna["assistants"], "Hreinn Magnússon") and not person(kvenna["referees"], "Hreinn Magnússon"), kvenna)
check("A: Hreinn's career referee total = production + 1 (counted once)",
      career(stats_a, "Hreinn Magnússon") == career(base, "Hreinn Magnússon") + 1,
      (career(stats_a, "Hreinn Magnússon"), career(base, "Hreinn Magnússon")))
check("A: default season stays 2026", stats_a["defaultSeason"] == "2026", stats_a["defaultSeason"])

# The same match listed twice (games.json window + archive) must not double count
stats_dup = build_stats(production_games + [G1, G2, G3], reports_dir)
check("A: rebuilding is deterministic", stats_dup == stats_a)

# Scenario B: the B-group match is completed
G2_played = {**G2, "status": "PLAYED", "homeScore": 1, "awayScore": 1}
scenario_b = production_games + [G1, G2_played, G3]
stats_b = build_stats(scenario_b, reports_dir)
karla_b = league(stats_b, "2027", "Reykjavíkurmót karla")
hreinn_b = person(karla_b["referees"], "Hreinn Magnússon")
check("B: newly completed match joins the same combined competition (A + B groups)",
      karla_b["playedGames"] == 2 and hreinn_b["appearances"] == 2, karla_b["playedGames"])
check("B: match without a report – coverage 1/2, averages still per reported game",
      karla_b["reportCoverage"] == {"available": 1, "total": 2, "complete": False}
      and hreinn_b["reportedGames"] == 1 and hreinn_b["averages"]["yellow"] == 2.0, karla_b["reportCoverage"])

# Scenario C: corrections to an existing record (referee, score) and its report
G1_fixed = {**G1, "homeScore": 3, "awayScore": 1, "officials": [OTHER_REF, AD1, AD2]}
dump(reports_dir / "990001.json", {**REPORT_G1, "events": REPORT_G1["events"][1:]})   # one yellow fewer
stats_c = build_stats(production_games + [G1_fixed, G2_played, G3], reports_dir)
karla_c = league(stats_c, "2027", "Reykjavíkurmót karla")
hreinn_c = person(karla_c["referees"], "Hreinn Magnússon")
other_c = person(karla_c["referees"], "Prófun Dómarason")
check("C: corrected referee – the match moves from Hreinn to the new referee",
      hreinn_c["appearances"] == 1 and hreinn_c["reportedGames"] == 0 and hreinn_c["yellow"] == 0
      and other_c and other_c["appearances"] == 1, (hreinn_c, other_c))
check("C: corrected report – 1 yellow, 2 red, 2 penalties on the new referee",
      (other_c["yellow"], other_c["red"], other_c["penalty"]) == (1, 2, 2), other_c)
check("C: earlier seasons still unchanged", without(stats_c, "2027") == base["seasons"])
dump(reports_dir / "990001.json", REPORT_G1)

# Scenario D: a 2027 Íslandsmót league starts → 2027 becomes the default, Reykjavíkurmót after the leagues
G4 = game(990004, "2027-04-10T14:00:00.000Z", "2027", "Besta deild karla", "Besta deild karla", "Male",
          "Fram", "Valur", "PLAYED", (1, 0), [HREINN, AD1, AD2])
stats_d = build_stats(scenario_b + [G4], reports_dir)
check("D: default season becomes 2027 once a 2027 league exists", stats_d["defaultSeason"] == "2027", stats_d["defaultSeason"])
check("D: order – Besta deild karla before Reykjavíkurmót karla / kvenna",
      [item["name"] for item in stats_d["seasons"]["2027"]] == ["Besta deild karla", "Reykjavíkurmót karla", "Reykjavíkurmót kvenna"],
      [item["name"] for item in stats_d["seasons"]["2027"]])

# Records without a season field keep meaning "the year of the date"
legacy = [{k: v for k, v in g.items() if k != "season"} for g in production_games]
with_season = [{**g, "season": g["date"][:4]} for g in production_games]
check("legacy: records with and without a season field give identical statistics",
      build_stats(legacy, reports_dir) == build_stats(with_season, reports_dir) == base)

# ---------------------------------------------------------------------------
# Standings (generate_standings.py run as the workflows run it)
# ---------------------------------------------------------------------------
std = WORK / "standings"
shutil.rmtree(std, ignore_errors=True)
(std / "data" / "match-reports").mkdir(parents=True)
for script in SCRIPTS:
    shutil.copy(REPO / script, std / script)
for path in DATA.glob("*.json"):
    shutil.copy(path, std / "data" / path.name)
shutil.copy(reports_dir / "990001.json", std / "data" / "match-reports" / "990001.json")
# Awarded results (no score in the fixture feed) come from their match reports
for record in production_games:
    report = DATA / "match-reports" / f"{record.get('id')}.json"
    if record.get("status") == "PLAYED" and record.get("homeScore") is None and report.exists():
        shutil.copy(report, std / "data" / "match-reports" / report.name)

archive_2026 = load(DATA / "archive-2026.json")
archive_2026["games"] += [G1, G3]                       # split by date, as the archive workflow does
dump(std / "data" / "archive-2026.json", archive_2026)
dump(std / "data" / "archive-2027.json", {"year": 2027, "games": [G2_played]})
combined = {**production_archive, "games": scenario_b}
dump(std / "data" / "archive.json", combined)

seasons_out = run(["ksi_competitions.py", "seasons", "data/archive-2026.json", "data/archive-2027.json"], std).split()
check("standings: seasons found in the split archive files = 2026 2027", seasons_out == ["2026", "2027"], seasons_out)
# generate_standings.py only counts matches whose kickoff has passed: run it
# with the clock at 1 February 2027, after every synthetic match.
(std / "run_at.py").write_text(
    "import datetime as real, runpy, sys, types\n"
    "class Clock(real.datetime):\n"
    "    @classmethod\n"
    "    def now(cls, tz=None):\n"
    "        return cls(2027, 2, 1, 12, 0, tzinfo=real.timezone.utc).astimezone(tz) if tz else cls(2027, 2, 1, 12, 0)\n"
    "fake = types.ModuleType('datetime'); fake.__dict__.update(real.__dict__); fake.datetime = Clock\n"
    "sys.modules['datetime'] = fake\n"
    "sys.argv = sys.argv[1:]\n"
    "runpy.run_path(sys.argv[0], run_name='__main__')\n",
    encoding="utf-8")
for season in seasons_out:
    run(["run_at.py", "generate_standings.py", season], std)

standings_2027 = load(std / "data" / "standings-2027.json")
standings_2026 = load(std / "data" / "standings-2026.json")
committed_2026 = load(DATA / "standings-2026.json")
check("standings 2027: clean group names, no year",
      sorted(standings_2027) == ["Reykjavíkurmót karla – A riðill", "Reykjavíkurmót karla – B riðill", "Reykjavíkurmót kvenna – A riðill"],
      sorted(standings_2027))
group_a = {row["team"]: row for row in standings_2027.get("Reykjavíkurmót karla – A riðill", [])}
check("standings 2027: the December match is in the A group table (Fram 2–1 Fjölnir)",
      group_a.get("Fram", {}).get("points") == 3 and group_a.get("Fjölnir", {}).get("played") == 1, group_a)
group_b = {row["team"]: row for row in standings_2027.get("Reykjavíkurmót karla – B riðill", [])}
check("standings 2027: the misnamed January B group is in 2027",
      group_b.get("Valur", {}).get("points") == 1, group_b)
check("standings 2026: unchanged (no 2027-season match leaks into 2026)", standings_2026 == committed_2026)
index = load(std / "data" / "standings-index.json")
check("standings index: current stays 2026, 2027 selectable",
      index.get("current") == "2026" and index.get("seasons", [])[:2] == ["2027", "2026"], index)
check("standings.json is the current (2026) season", load(std / "data" / "standings.json") == committed_2026)

# ---------------------------------------------------------------------------
# Which competitions are followed
# ---------------------------------------------------------------------------
def api_match(name, ctype, season, category="Adults"):
    return {"season": season, "competition": {"name": name, "competitionType": ctype, "category": category, "season": season}}


follow_cases = [
    ("Reykjavíkurmót 2027 men A", api_match("Reykjavíkurmót 2027 - Meistaraflokkur karla A riðill", "Reykjavíkurmót mfl. karla", "2027"), True),
    ("misnamed B group (season 2027)", api_match("Reykjavíkurmót 2026 - Meistaraflokkur karla B riðill", "Reykjavíkurmót mfl. karla", "2027"), True),
    ("women's group, double space", api_match("Reykjavíkurmót 2027 -  Mfl. kvenna A-riðill", "Reykjavíkurmót mfl. kvenna", "2027"), True),
    ("future knockout stage", api_match("Reykjavíkurmót 2027 - Mfl. karla Úrslit", "Reykjavíkurmót mfl. karla", "2027"), True),
    ("Lengjubikar karla 2027", api_match("Lengjubikar karla 2027 - A deild Riðill 1", "Deildarbikarkeppni karla", "2027"), True),
    ("Lengjubikar kvenna 2027", api_match("Lengjubikar kvenna 2027 - B deild", "Deildarbikarkeppni kvenna", "2027"), True),
    ("Reykjavíkurmót 2026 season (backfill gate)", api_match("Reykjavíkurmót 2026 - Mfl. karla A riðill", "Reykjavíkurmót mfl. karla", "2026"), False),
    ("youth Reykjavíkurmót", api_match("Reykjavíkurmót 2027 - 2. flokkur karla", "Reykjavíkurmót 2. fl. karla", "2027", "Youth"), False),
    ("futsal", api_match("Íslandsmót innanhúss 2027 - Mfl. karla", "Íslandsmót innanhúss mfl. karla", "2027"), False),
    ("Besta deild karla", api_match("Besta deild karla", "Besta deild karla", "2026"), True),
    ("Mjólkurbikar", api_match("Bikarkeppni KSÍ - Mjólkurbikar karla", "Bikarkeppni", "2026"), True),
]
for label, match, expected in follow_cases:
    check(f"followed: {label} → {expected}", kc.is_followed_match(match) is expected)

season_cases = [
    ({"date": "2026-12-15T18:30:00.000Z", "season": "2027"}, "2027"),
    ({"date": "2026-12-15T18:30:00.000Z"}, "2026"),
    ({"date": "2026-07-01T18:00:00.000Z", "season": ""}, "2026"),
    ({"date": "2026-07-01T18:00:00.000Z", "season": "abc"}, "2026"),
    ({"date": "2027-01-10T19:00:00.000Z", "season": 2027}, "2027"),
]
for record, expected in season_cases:
    check(f"game_season {json.dumps(record, ensure_ascii=False)} → {expected}", kc.game_season(record) == expected, kc.game_season(record))

# Python results the browser test compares with js/competitions.js
names = [
    ("Reykjavíkurmót 2027 - Meistaraflokkur karla A riðill", "Male"),
    ("Reykjavíkurmót 2026 - Meistaraflokkur karla B riðill", "Male"),
    ("Reykjavíkurmót 2027 -  Mfl. kvenna A-riðill", "Female"),
    ("Reykjavíkurmót 2027 - Mfl. kvenna B-riðill", "Female"),
    ("Reykjavíkurmót 2026 - Mfl. karla Úrslit", "Male"),
    ("Lengjubikar karla 2027 - A deild Riðill 1", "Male"),
    ("Lengjubikar kvenna 2027 - B deild", "Female"),
    ("Besta deild karla", "Male"),
    ("Bikarkeppni KSÍ - Mjólkurbikar kvenna", "Female"),
]
parity = {
    "names": [{"name": n, "gender": g, "display": kc.display_competition_name(n), "family": kc.competition_family(n, g)} for n, g in names],
    "seasons": [{"game": record, "season": kc.game_season(record)} for record, _ in season_cases],
}
check("display: tonight's group → 'Reykjavíkurmót karla – A riðill'",
      parity["names"][0]["display"] == "Reykjavíkurmót karla – A riðill", parity["names"][0])
check("display: misnamed B group → 'Reykjavíkurmót karla – B riðill'",
      parity["names"][1]["display"] == "Reykjavíkurmót karla – B riðill", parity["names"][1])
check("display: women's double-space name → 'Reykjavíkurmót kvenna – A riðill'",
      parity["names"][2]["display"] == "Reykjavíkurmót kvenna – A riðill", parity["names"][2])

# ---------------------------------------------------------------------------
# Data for the browser checks (scenario B)
# ---------------------------------------------------------------------------
sim = WORK / "sim-data"
shutil.rmtree(sim, ignore_errors=True)
(sim / "match-reports").mkdir(parents=True)
dump(sim / "archive.json", combined)
dump(sim / "referee-stats.json", stats_b)
for name in ("standings-2027.json", "standings-2026.json", "standings-index.json", "standings.json"):
    shutil.copy(std / "data" / name, sim / name)
shutil.copy(reports_dir / "990001.json", sim / "match-reports" / "990001.json")

sys.stdout.buffer.write(json.dumps({"checks": checks, "parity": parity, "simData": str(sim),
                  "career": {"base": career(base, "Hreinn Magnússon"), "b": career(stats_b, "Hreinn Magnússon")}},
                 ensure_ascii=False).encode("utf-8"))
