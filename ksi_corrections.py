#!/usr/bin/env python3
"""Documented statistical corrections to KSÍ match reports (data/ksi-corrections.json).

KSÍ's report files are never changed. The statistics build applies the
corrections to a copy of each report:
  shootout               – the events become shoot-out events (phase PEN):
                           not penalties awarded, not goals
  excludeFromStatistics  – the events are left out of every count
Mirrored for the website by js/ksi-corrections.js.

  python ksi_corrections.py check   – verify every correction against the reports
"""

import copy
import json
import sys
from pathlib import Path

CORRECTIONS_FILE = Path(__file__).resolve().parent / "data" / "ksi-corrections.json"
ACTIONS = {"shootout", "excludeFromStatistics"}


class CorrectionError(RuntimeError):
    pass


def load_corrections(path=CORRECTIONS_FILE):
    """{match id (str): [correction, ...]}; an absent file means no corrections."""
    path = Path(path)
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    by_match = {}
    for correction in data.get("corrections") or []:
        if correction.get("action") not in ACTIONS:
            raise CorrectionError(f"{correction.get('id')}: unknown action {correction.get('action')!r}")
        if not correction.get("events"):
            raise CorrectionError(f"{correction.get('id')}: no events")
        by_match.setdefault(str(correction["matchId"]), []).append(correction)
    return by_match


def _event_type(event):
    return str((event.get("eventType") or {}).get("fcdName") or "").upper()


def verify(report, corrections):
    """Every listed event must still be in the report with its recorded type."""
    events = {event.get("eventId"): event for event in report.get("events") or []}
    for correction in corrections:
        for listed in correction["events"]:
            event = events.get(listed["eventId"])
            if event is None:
                raise CorrectionError(f"{correction['id']}: event {listed['eventId']} not in report {report.get('id')}")
            if _event_type(event) != listed["type"].upper():
                raise CorrectionError(
                    f"{correction['id']}: event {listed['eventId']} is {_event_type(event)}, expected {listed['type']}")


def for_statistics(report, by_match):
    """A corrected copy of the report for counting; the report itself is unchanged."""
    corrections = by_match.get(str(report.get("id")))
    if not corrections:
        return report
    verify(report, corrections)
    shootout, excluded = set(), set()
    for correction in corrections:
        ids = {listed["eventId"] for listed in correction["events"]}
        (shootout if correction["action"] == "shootout" else excluded).update(ids)
    corrected = copy.deepcopy(report)
    events = []
    for event in corrected.get("events") or []:
        if event.get("eventId") in excluded:
            continue
        if event.get("eventId") in shootout:
            event["matchPhase"] = {"fcdName": "PEN"}
        events.append(event)
    corrected["events"] = events
    return corrected


def check(reports_dir=CORRECTIONS_FILE.parent / "match-reports", path=CORRECTIONS_FILE):
    by_match = load_corrections(path)
    for match_id, corrections in by_match.items():
        report_path = Path(reports_dir) / f"{match_id}.json"
        if not report_path.exists():
            raise CorrectionError(f"{corrections[0]['id']}: no report {report_path}")
        verify(json.loads(report_path.read_text(encoding="utf-8")), corrections)
    return sum(len(c) for c in by_match.values())


if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        print(f"{check()} corrections verified against the KSÍ reports")
    else:
        print(__doc__)
