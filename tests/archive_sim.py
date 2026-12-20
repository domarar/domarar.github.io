"""Nightly archive simulation for tests/archive.test.js (not part of the site).

Runs the real "Choose archive years" and "Download KSÍ archive" steps of
.github/workflows/update-archive.yml (taken from the workflow file itself) on
a copy of this tree's data/, with a chosen date, against either a simulated
KSÍ API built from the archived data (default) or KSÍ's live API (--live).

Offline scenarios (default) check that a nightly run
  * keeps every archived match, including backfilled competitions it does not follow,
  * never replaces a recorded score with a missing one, but applies KSÍ's score changes,
  * never adds an excluded match again (data/excluded/),
  * leaves the KSÍ corrections intact,
  * still refuses to write anything on an incomplete or faulty API response,
  * in January updates both the old and the new year.

usage: python archive_sim.py REPO_ROOT WORK_DIR                     – offline scenarios, prints {"checks": [...]}
       python archive_sim.py REPO_ROOT WORK_DIR --live --today YYYY-MM-DD [--fault drop-followed|null-scores|empty]
                                                                    – live run, prints a JSON report
Nothing in REPO_ROOT is written.
"""

import contextlib
import copy
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import textwrap
import urllib.request
from pathlib import Path

REPO = Path(sys.argv[1]).resolve()
WORK = Path(sys.argv[2]).resolve()
ARGS = sys.argv[3:]
DATA = REPO / "data"
# ARCHIVE_SIM_WORKFLOW: another workflow file to simulate (e.g. production's, to show what these checks catch)
WORKFLOW = Path(os.environ.get("ARCHIVE_SIM_WORKFLOW") or REPO / ".github" / "workflows" / "update-archive.yml").read_text(encoding="utf-8")
SEASON_FILE = re.compile(r"archive-20\d{2}\.json")

sys.dont_write_bytecode = True  # no __pycache__ in the repository
sys.path.insert(0, str(REPO))
import archive_merge  # noqa: E402
import ksi_competitions as kc  # noqa: E402
import ksi_corrections  # noqa: E402

REAL_URLOPEN = urllib.request.urlopen
checks = []


def check(name, ok, detail=""):
    checks.append({"name": name, "ok": bool(ok), "detail": "" if ok else str(detail)[:400]})


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


# ------------------------------------------------------------------
# The workflow's own code
# ------------------------------------------------------------------
def step_run(name):
    """The run: block of the workflow step called name."""
    match = re.search(r"- name: " + re.escape(name) + r"\n(.*?)(?=\n      - name: |\Z)", WORKFLOW, re.S)
    block = match.group(1).replace("\r\n", "\n")
    lines = block[block.index("run: |") + len("run: |"):].strip("\n").split("\n")
    indent = len(lines[0]) - len(lines[0].lstrip())
    kept = []
    for line in lines:   # the block ends at the first line indented less (a comment before the next step)
        if line.strip() and len(line) - len(line.lstrip()) < indent:
            break
        kept.append(line)
    return textwrap.dedent("\n".join(kept))


def archive_script():
    run = step_run("Download KSÍ archive")
    return run[run.index("<<'PY'\n") + len("<<'PY'\n"):run.rindex("\nPY")]


def choose_years(today):
    """The workflow's year choice for a run on date today."""
    bin_dir = WORK / "bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    (bin_dir / "date").write_text(
        '#!/bin/sh\ncase "$2" in\n  +%Y) echo "${SIM_TODAY%%-*}" ;;\n  +%m) echo "$SIM_TODAY" | cut -d- -f2 ;;\nesac\n',
        encoding="utf-8", newline="\n")
    env_file = WORK / "github_env"
    env_file.write_text("", encoding="utf-8")
    env = {**os.environ, "SIM_TODAY": today, "GITHUB_ENV": str(env_file), "INPUT_YEAR": ""}
    bin_path = bin_dir.as_posix()
    if re.match(r"^[A-Za-z]:/", bin_path):   # Git Bash on Windows: C:/x → /c/x (a colon would split PATH)
        bin_path = "/" + bin_path[0].lower() + bin_path[2:]
    script = f'export PATH="{bin_path}:$PATH"\n' + step_run("Choose archive years")
    subprocess.run(["bash", "-e", "-c", script], env=env, check=True, capture_output=True)
    line = next(l for l in env_file.read_text(encoding="utf-8").splitlines() if l.startswith("ARCHIVE_YEARS="))
    return line.split("=", 1)[1].split()


class Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def run_archive_step(work_data_root, year, today, urlopen):
    """One "Download KSÍ archive" run for year; returns (ok, output, error)."""
    source = archive_script().replace(
        "from datetime import date, datetime, timedelta, timezone",
        "from datetime import date as _real_date, datetime, timedelta, timezone\n"
        "class date(_real_date):\n"
        "    @classmethod\n"
        f"    def today(cls):\n        return _real_date.fromisoformat({today!r})\n", 1)
    out = io.StringIO()
    cwd = os.getcwd()
    os.environ["ARCHIVE_YEAR"] = str(year)
    urllib.request.urlopen = urlopen
    try:
        os.chdir(work_data_root)
        with contextlib.redirect_stdout(out):
            exec(compile(source, "update-archive.yml", "exec"), {"__name__": "__main__"})
        return True, out.getvalue(), None
    except SystemExit as exit_:
        return exit_.code in (0, None), out.getvalue(), None if exit_.code in (0, None) else f"exit {exit_.code}"
    except Exception as error:  # noqa: BLE001 – a refused run is a result here
        return False, out.getvalue(), f"{type(error).__name__}: {error}"
    finally:
        os.chdir(cwd)
        urllib.request.urlopen = REAL_URLOPEN


# ------------------------------------------------------------------
# Work copies of data/
# ------------------------------------------------------------------
def fresh_copy(name):
    root = WORK / name
    if root.exists():
        shutil.rmtree(root)
    (root / "data").mkdir(parents=True)
    for path in DATA.iterdir():
        if SEASON_FILE.fullmatch(path.name) or path.name == "archive.json":
            shutil.copy2(path, root / "data" / path.name)
    shutil.copytree(DATA / "excluded", root / "data" / "excluded")
    return root


def digest(root):
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((root / "data").glob("archive*.json"))}


def season_games(root, year):
    path = root / "data" / f"archive-{year}.json"
    return {g["id"]: g for g in load(path)["games"]} if path.exists() else {}


def repo_games(year):
    path = DATA / f"archive-{year}.json"
    return {g["id"]: g for g in load(path)["games"]} if path.exists() else {}


# ------------------------------------------------------------------
# Simulated KSÍ API: every archived and excluded record, as KSÍ lists it
# ------------------------------------------------------------------
def node(game):
    return {
        "matchId": game["id"], "matchDescription": game.get("description"), "matchDate": game.get("date"),
        "liveStatus": game.get("liveStatus"), "matchStatus": game.get("status"),
        "homeScore": game.get("homeScore"), "awayScore": game.get("awayScore"),
        "facilityName": game.get("facility"), "season": kc.game_season(game),
        "competition": {"id": game.get("competitionId"), "name": game.get("competition"), "category": "Adults",
                        "gender": game.get("gender"), "competitionType": game.get("competitionType"),
                        "season": kc.game_season(game)},
        "homeTeam": {"name": game.get("home"), "logo": game.get("homeLogo")},
        "awayTeam": {"name": game.get("away"), "logo": game.get("awayLogo")},
    }


def ksi_world():
    """{id: (api node, officials)} for every record KSÍ's list holds today. KSÍ
    gives no score for finished extra-time and awarded matches ("AET", "3:0*")."""
    world = {}
    records = []
    for path in sorted(DATA.iterdir()):
        if SEASON_FILE.fullmatch(path.name):
            records += load(path)["games"]
    for path in sorted((DATA / "excluded").glob("*.json")):
        data = load(path)
        records += data.get("games") or []
        records += [entry["record"] for entry in data.get("removals") or []]
    for game in records:
        item = node(game)
        if game.get("status") == "PLAYED" and re.search(r"\d:\d+(\*| AET)", game.get("description") or ""):
            item["homeScore"] = item["awayScore"] = None
        world[game["id"]] = (item, [dict(o) for o in game.get("officials") or []])
    return world


def fake_api(world, page_total=None, errors=None, no_officials=False):
    def urlopen(request, timeout=None):
        payload = json.loads(request.data.decode("utf-8"))
        if errors:
            return Response(json.dumps({"errors": [{"message": errors}]}).encode())
        variables = payload["variables"]
        if payload["operationName"] == "CometMatches":
            start, end = variables["filter"]["dateFrom"][:10], variables["filter"]["dateTo"][:10]
            edges = [{"node": copy.deepcopy(item)} for item, _ in world.values() if start <= (item["matchDate"] or "")[:10] <= end]
            total = page_total if (page_total and edges) else len(edges)
            return Response(json.dumps({"data": {"cometMatches": {"totalCount": total, "edges": edges}}}).encode())
        if no_officials:
            return Response(json.dumps({"data": {"matchesOfficials": None}}).encode())
        found = [{"matchId": i, "officials": world[i][1]} for i in variables["matchIds"] if i in world]
        return Response(json.dumps({"data": {"matchesOfficials": found}}).encode())
    return urlopen


# ------------------------------------------------------------------
# Expectations shared by the offline and live runs
# ------------------------------------------------------------------
def expectations(label, root, years, today):
    excluded = archive_merge.excluded_ids(root / "data")
    for year in years:
        before, after = repo_games(year), season_games(root, year)
        lost = [i for i in before if i not in after and (before[i].get("date") or "")[:10] < today]
        check(f"{label}: {year} – no archived past match lost", not lost, lost[:10])
        nulled = [i for i in before if i in after and before[i].get("homeScore") is not None and after[i].get("homeScore") is None
                  and after[i].get("status") == "PLAYED"]
        check(f"{label}: {year} – no recorded score replaced by a missing one", not nulled, nulled[:10])
        back = sorted(set(after) & excluded)
        check(f"{label}: {year} – no excluded match added again", not back, back[:10])
        backfill = [i for i, g in before.items() if not archive_merge.is_followed_record(g) and (g.get("date") or "")[:10] < today]
        changed = [i for i in backfill if after.get(i) != before[i]]
        check(f"{label}: {year} – backfilled matches ({len(backfill)}) kept unchanged", not changed, changed[:10])
    combined = {g["id"] for g in load(root / "data" / "archive.json")["games"]}
    seasons = set()
    for path in (root / "data").iterdir():
        if SEASON_FILE.fullmatch(path.name):
            seasons |= {g["id"] for g in load(path)["games"]}
    check(f"{label}: archive.json = the season files", combined == seasons, len(combined ^ seasons))
    try:
        archive_merge.check(root / "data")
        ok, detail = True, ""
    except RuntimeError as error:
        ok, detail = False, error
    check(f"{label}: archive_merge check – no excluded match in any season file", ok, detail)
    corrected = ksi_corrections.load_corrections(DATA / "ksi-corrections.json")
    try:
        ksi_corrections.check(DATA / "match-reports", DATA / "ksi-corrections.json")
        ok, detail = True, ""
    except ksi_corrections.CorrectionError as error:
        ok, detail = False, error
    present = combined | archive_merge.excluded_ids(root / "data")
    gone = [i for i in corrected if int(i) not in present]
    check(f"{label}: KSÍ corrections still verify and every corrected match is still archived", ok and not gone, detail or gone)


def summary_lines(output):
    return [l for l in output.splitlines() if l.startswith(("Kept", "Skipped", "KSÍ changed", "Saved", "Combined", "No eligible"))]


# ------------------------------------------------------------------
# Offline scenarios
# ------------------------------------------------------------------
def offline():
    today = "2026-12-21"
    years = choose_years(today)
    check("December: the workflow archives 2026 only", years == ["2026"], years)

    world = ksi_world()
    null_scored = [i for i, (item, _) in world.items() if item["matchStatus"] == "PLAYED" and item["homeScore"] is None]
    repo2026 = repo_games(2026)

    # A. tonight, KSÍ as it is
    root = fresh_copy("tonight")
    ok, out, error = run_archive_step(root, 2026, today, fake_api(world))
    check("A: the nightly run succeeds", ok, error)
    after = season_games(root, 2026)
    check("A: 2026 after the run = the archived 2026 records exactly", after == repo2026,
          {"added": sorted(set(after) - set(repo2026))[:5], "lost": sorted(set(repo2026) - set(after))[:5],
           "changed": [i for i in repo2026 if i in after and after[i] != repo2026[i]][:5]})
    kept = [i for i in null_scored if i in repo2026]
    check(f"A: the {len(kept)} finished matches KSÍ lists without a score keep their recorded score",
          kept and all(after[i]["homeScore"] is not None for i in kept), kept[:5])
    check("A: summary printed", any(l.startswith("Kept") for l in out.splitlines()), out[-400:])
    expectations("A", root, [2026], today)

    # B. KSÍ corrects scores: a changed score and a match KSÍ now voids are applied
    changed_world = copy.deepcopy(world)
    league = next(i for i, (item, _) in changed_world.items()
                  if i in repo2026 and item["matchStatus"] == "PLAYED" and item["homeScore"] is not None
                  and archive_merge.is_followed_record(repo2026[i]))
    changed_world[league][0]["homeScore"] += 1
    voided = next(i for i, (item, _) in changed_world.items()
                  if i in repo2026 and i != league and item["matchStatus"] == "PLAYED" and item["homeScore"] is not None
                  and archive_merge.is_followed_record(repo2026[i]))
    changed_world[voided][0].update(matchStatus="CANCELLED", homeScore=None, awayScore=None)
    root = fresh_copy("corrected")
    ok, out, error = run_archive_step(root, 2026, today, fake_api(changed_world))
    after = season_games(root, 2026)
    check("B: a score KSÍ changes is applied", ok and after[league]["homeScore"] == repo2026[league]["homeScore"] + 1,
          (error, after.get(league, {}).get("homeScore")))
    check("B: the score change is reported in the run log", f"{league} " in out, out[-300:])
    check("B: a match KSÍ cancels takes KSÍ's status and (missing) score",
          after[voided]["status"] == "CANCELLED" and after[voided]["homeScore"] is None, after.get(voided))

    # C. KSÍ fills in a missing score later: KSÍ's score is used
    filled_world = copy.deepcopy(world)
    target = kept[0]
    filled_world[target][0]["homeScore"], filled_world[target][0]["awayScore"] = 7, 7
    root = fresh_copy("filled")
    ok, out, error = run_archive_step(root, 2026, today, fake_api(filled_world))
    check("C: a score KSÍ supplies later replaces the recovered one", ok and
          (season_games(root, 2026)[target]["homeScore"], season_games(root, 2026)[target]["awayScore"]) == (7, 7), error)

    # D. KSÍ's list includes excluded and removed matches – never added again
    excluded = archive_merge.excluded_ids(DATA)
    listed = [i for i in excluded if i in world and (world[i][0]["matchDate"] or "")[:4] == "2026"]
    root = fresh_copy("excluded")
    ok, out, error = run_archive_step(root, 2026, today, fake_api(world))
    check(f"D: {len(listed)} excluded or removed 2026 matches in KSÍ's list, none archived",
          ok and listed and not (set(season_games(root, 2026)) & excluded), error)

    # E. Faulty API responses: the run stops and no file changes
    def refused(label, api, expect):
        root = fresh_copy("fault")
        before = digest(root)
        ok, out, error = run_archive_step(root, 2026, today, api)
        check(f"E: {label} → run stops, nothing written", not ok and expect in (error or "") and digest(root) == before,
              (ok, error))

    followed_past = next(i for i, (item, _) in world.items()
                         if i in repo2026 and archive_merge.is_followed_record(repo2026[i]) and item["matchDate"][:10] < today)
    dropped = {i: v for i, v in world.items() if i != followed_past}
    refused("an archived match of a followed competition missing", fake_api(dropped), "refusing to overwrite archive")
    refused("an empty match list", fake_api({}), "no eligible matches")
    refused("an incomplete page (more than 100 matches in a week)", fake_api(world, page_total=150), "Incomplete match page")
    refused("a GraphQL error", fake_api(world, errors="boom"), "GraphQL error")
    refused("officials missing", fake_api(world, no_officials=True), "Missing matchesOfficials")

    # F. Every score missing at once: nothing recorded is lost
    blank = copy.deepcopy(world)
    for item, _ in blank.values():
        item["homeScore"] = item["awayScore"] = None
    root = fresh_copy("blank")
    ok, out, error = run_archive_step(root, 2026, today, fake_api(blank))
    check("F: KSÍ lists every match without a score → every recorded score kept", ok and season_games(root, 2026) == repo2026, error)

    # G. January 2027: both years; Reykjavíkurmót 2027 starts
    january = "2027-01-15"
    years = choose_years(january)
    check("G: January – the workflow archives 2026 and 2027", years == ["2026", "2027"], years)
    rm = next(g for g in repo2026.values() if kc.game_season(g) == "2027") if any(kc.game_season(g) == "2027" for g in repo2026.values()) else None
    jan_world = copy.deepcopy(world)
    template = rm or next(iter(repo2026.values()))
    for n, day in enumerate(("2027-01-10", "2027-01-24")):
        game = {**template, "id": 99000001 + n, "date": f"{day}T19:00:00.000Z", "season": "2027",
                "status": "PLAYED" if day < january else "SCHEDULED", "homeScore": 2 if day < january else None,
                "awayScore": 1 if day < january else None, "description": "Sim A - Sim B"}
        jan_world[game["id"]] = (node(game), [dict(o) for o in template.get("officials") or []])
    root = fresh_copy("january")
    results = [run_archive_step(root, int(y), january, fake_api(jan_world)) for y in years]
    check("G: January – both runs succeed", all(r[0] for r in results), [r[2] for r in results])
    check("G: January – 2026 unchanged", season_games(root, 2026) == repo2026)
    check("G: January – 2027 archive holds the new year's matches", set(season_games(root, 2027)) >= {99000001, 99000002},
          sorted(season_games(root, 2027))[:5])
    expectations("G", root, [2026, 2027], january)
    print(json.dumps({"checks": checks}, ensure_ascii=False))


# ------------------------------------------------------------------
# Live runs (manual)
# ------------------------------------------------------------------
def live():
    today = ARGS[ARGS.index("--today") + 1]
    fault = ARGS[ARGS.index("--fault") + 1] if "--fault" in ARGS else None
    years = choose_years(today)
    dropped = []

    def urlopen(request, timeout=None):
        with REAL_URLOPEN(request, timeout=timeout) as response:
            body = json.loads(response.read().decode("utf-8"))
        data = body.get("data") or {}
        if fault and data.get("cometMatches"):
            edges = data["cometMatches"]["edges"]
            if fault == "empty":
                data["cometMatches"].update(edges=[], totalCount=0)
            elif fault == "null-scores":
                for edge in edges:
                    edge["node"]["homeScore"] = edge["node"]["awayScore"] = None
            elif fault == "drop-followed" and not dropped:
                for edge in edges:
                    n = edge["node"]
                    if kc.is_followed_match(n) and (n.get("matchDate") or "")[:10] < today and n.get("matchStatus") == "PLAYED":
                        dropped.append(n["matchId"])
                        edges.remove(edge)
                        data["cometMatches"]["totalCount"] -= 1
                        break
        return Response(json.dumps(body).encode("utf-8"))

    root = fresh_copy(f"live-{today}-{fault or 'none'}")
    before = digest(root)
    runs = []
    for year in years:
        ok, out, error = run_archive_step(root, int(year), today, urlopen)
        runs.append({"year": year, "ok": ok, "error": error, "summary": summary_lines(out)})
        if not ok:
            break  # bash -e: the workflow step stops at the first failure
    report = {"today": today, "years": years, "fault": fault, "dropped": dropped, "runs": runs,
              "unchanged": digest(root) == before}
    differences = {}
    for year in years:
        old, new = repo_games(int(year)), season_games(root, int(year))
        differences[year] = {
            "added": [(i, new[i]["date"][:10], new[i]["competition"], new[i]["description"], new[i]["status"]) for i in sorted(set(new) - set(old))],
            "removed": [(i, old[i]["date"][:10], old[i]["competition"], old[i]["status"]) for i in sorted(set(old) - set(new))],
            "changed": [(i, old[i]["date"][:10], old[i]["description"], {k: [old[i].get(k), new[i].get(k)] for k in set(old[i]) | set(new[i])
                         if old[i].get(k) != new[i].get(k) and k != "officials"} | ({"officials": "changed"} if old[i].get("officials") != new[i].get("officials") else {}))
                        for i in sorted(set(old) & set(new)) if old[i] != new[i]],
        }
    report["differences"] = differences
    if all(r["ok"] for r in runs):
        expectations("live", root, [int(y) for y in years], today)
    report["checks"] = checks
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    live() if "--live" in ARGS else offline()
