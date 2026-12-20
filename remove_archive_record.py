#!/usr/bin/env python3
"""Remove a match record from data/archive-YYYY.json by a documented decision.

The record is moved, unchanged, into data/excluded/removed.json together with
its documentation (reason, evidence, effect, date checked, decision). Every
id there is skipped by the nightly archive run (archive_merge.py), so the
record is never added again. Reversible: `restore` puts the record back.

  python remove_archive_record.py remove YEAR ID DOC.json   – DOC: {"reason", "evidence": [...], "effect", "decision", "checked"}
  python remove_archive_record.py restore ID
"""

import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data"
REMOVED = DATA / "excluded" / "removed.json"
DESCRIPTION = (
    "Match records removed from the season archives by a documented decision. Each entry keeps the "
    "original record unchanged and the reasons. The nightly archive run never adds these ids again "
    "(archive_merge.py). Reverse with: python remove_archive_record.py restore ID."
)
REQUIRED = ("reason", "evidence", "effect", "decision", "checked")


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def dump(path, data, final_newline=False):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + ("\n" if final_newline else ""),
                    encoding="utf-8", newline="\n")


def removed():
    return load(REMOVED) if REMOVED.exists() else {"description": DESCRIPTION, "removals": []}


def remove(year, match_id, doc_path):
    doc = load(Path(doc_path))
    missing = [key for key in REQUIRED if not doc.get(key)]
    if missing:
        raise SystemExit(f"documentation incomplete: {missing}")
    path = DATA / f"archive-{year}.json"
    raw = path.read_text(encoding="utf-8")
    archive = json.loads(raw)
    found = [game for game in archive["games"] if game.get("id") == match_id]
    if len(found) != 1:
        raise SystemExit(f"{match_id}: {len(found)} records in {path.name}")
    data = removed()
    if any(entry["id"] == match_id for entry in data["removals"]):
        raise SystemExit(f"{match_id} is already in {REMOVED.name}")
    data["removals"].append({"id": match_id, "file": path.name, **{key: doc[key] for key in REQUIRED}, "record": found[0]})
    archive["games"] = [game for game in archive["games"] if game.get("id") != match_id]
    if "gameCount" in archive:
        archive["gameCount"] = len(archive["games"])
    REMOVED.parent.mkdir(exist_ok=True)
    dump(REMOVED, data)
    dump(path, archive, raw.endswith("\n"))
    print(f"{match_id} moved from {path.name} to excluded/{REMOVED.name}")


def restore(match_id):
    data = removed()
    entry = next((entry for entry in data["removals"] if entry["id"] == match_id), None)
    if not entry:
        raise SystemExit(f"{match_id} is not in {REMOVED.name}")
    path = DATA / entry["file"]
    raw = path.read_text(encoding="utf-8")
    archive = json.loads(raw)
    archive["games"].append(entry["record"])
    archive["games"].sort(key=lambda game: game.get("date") or "")
    if "gameCount" in archive:
        archive["gameCount"] = len(archive["games"])
    data["removals"] = [item for item in data["removals"] if item["id"] != match_id]
    dump(path, archive, raw.endswith("\n"))
    dump(REMOVED, data)
    print(f"{match_id} restored to {path.name}")


if __name__ == "__main__":
    if len(sys.argv) == 5 and sys.argv[1] == "remove":
        remove(int(sys.argv[2]), int(sys.argv[3]), sys.argv[4])
    elif len(sys.argv) == 3 and sys.argv[1] == "restore":
        restore(int(sys.argv[2]))
    else:
        print(__doc__)
