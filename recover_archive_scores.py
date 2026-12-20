#!/usr/bin/env python3
"""Fill missing scores in data/archive-YYYY.json from the stored KSÍ reports.

KSÍ's match list (cometMatches) gives no score for some finished matches –
mostly cup and play-off matches decided in extra time, and awarded results –
although KSÍ's report has it. A score is filled only when all of these hold:

  * the record is PLAYED and has no score at all,
  * the stored report (data/match-reports/ID.json) is final (liveStatus PLAYED)
    and has both results,
  * the score in KSÍ's own match description ("Úlfarnir - Hamar 4:2 AET",
    "Keflavík - Tindastóll 3:0*") is the same.

Anything else is listed as unresolved and left unchanged. Nothing is
downloaded; only the two score fields of the matched records change, the
order of the records is kept.

usage: python recover_archive_scores.py YEAR [--dry-run] --work DIR
Writes DIR/YEAR-scores.json (every change with its evidence).
"""

import argparse
import json
import re
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data"
DESCRIPTION_SCORE = re.compile(r"\s(\d+):(\d+)(?=\*|\s|$)")


def result(report, side):
    value = (report.get(f"{side}TeamResult") or {}).get("current")
    return value if isinstance(value, int) else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("year", type=int)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--work", required=True)
    args = parser.parse_args()

    path = DATA / f"archive-{args.year}.json"
    raw = path.read_text(encoding="utf-8")
    archive = json.loads(raw)
    changes, unresolved = [], []
    for game in archive["games"]:
        if game.get("status") != "PLAYED" or game.get("homeScore") is not None or game.get("awayScore") is not None:
            continue
        report_path = DATA / "match-reports" / f"{game['id']}.json"
        report = json.loads(report_path.read_text(encoding="utf-8")) if report_path.exists() else {}
        home, away = result(report, "home"), result(report, "away")
        described = DESCRIPTION_SCORE.search(game.get("description") or "")
        reason = None
        if not report:
            reason = "no stored report"
        elif report.get("liveStatus") != "PLAYED":
            reason = f"report liveStatus {report.get('liveStatus')}"
        elif home is None or away is None:
            reason = "report has no result"
        elif not described or (int(described.group(1)), int(described.group(2))) != (home, away):
            reason = f"description {game.get('description')!r} does not show {home}:{away}"
        if reason:
            unresolved.append({"id": game["id"], "reason": reason})
            continue
        game["homeScore"], game["awayScore"] = home, away
        changes.append({
            "id": game["id"], "competition": game.get("competition"), "description": game.get("description"),
            "before": [None, None], "after": [home, away],
            "evidence": f"report {game['id']}.json liveStatus PLAYED, homeTeamResult {home}, awayTeamResult {away}; KSÍ description {described.group(0).strip()}",
        })

    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    (work / f"{args.year}-scores.json").write_text(
        json.dumps({"year": args.year, "dryRun": args.dry_run, "changes": changes, "unresolved": unresolved},
                   ensure_ascii=False, indent=2), encoding="utf-8")
    if not args.dry_run and changes:
        text = json.dumps(archive, ensure_ascii=False, indent=2) + ("\n" if raw.endswith("\n") else "")
        path.write_text(text, encoding="utf-8", newline="\n")
    print(f"{args.year}: {len(changes)} scores {'to fill' if args.dry_run else 'filled'}, {len(unresolved)} unresolved")
    for item in unresolved:
        print(f"  unresolved {item['id']}: {item['reason']}")


if __name__ == "__main__":
    main()
