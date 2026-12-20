"""Complete the officials of existing archive records from KSÍ (approved 2026-12-19).

The 2023–2025 league records were archived by name only (personId null,
English role names). KSÍ's matchesOfficials now gives every official with
a person id. This tool, for one season file:

  * adds KSÍ's personId to an official only when KSÍ lists the same role
    and the same name for that match;
  * adds an official KSÍ lists for a role the record does not have (for
    example a referee missing from our record), with KSÍ's personId and
    orderNumber, the role written as the record's other roles are;
  * changes nothing else, and never guesses: a different name for the same
    role, the same name in another role, a personId that differs, or an
    official KSÍ does not list are reported and left as they are.

Re-running finds nothing more to do. Changes are listed in the work folder.

Usage: python refresh_archive_officials.py 2023 [--dry-run]
"""

import argparse
import json
import tempfile
import time
import unicodedata
from pathlib import Path

from import_ksi_archive_2022 import OFFICIALS_QUERY, PAGE_DELAY, graphql
from import_ksi_season import read_json, write_archive

# Seasons whose files are not rebuilt by the archive workflow and still lack
# person ids (2022 was imported with them; 2026 is rewritten from KSÍ daily)
ALLOWED = {2023, 2024, 2025}

ENGLISH = {
    "Dómari": "Referee",
    "Aðstoðardómari 1": "Assistant Referee 1",
    "Aðstoðardómari 2": "Assistant Referee 2",
    "Fjórði dómari": "Fourth Official",
    "Dómaraeftirlitsmaður": "Referee Observer",
}
CANONICAL = {**{v: k for k, v in ENGLISH.items()}, **{k: k for k in ENGLISH}}


def role_key(role):
    role = " ".join(str(role or "").split())
    return CANONICAL.get(role, role)


def name_key(name):
    return unicodedata.normalize("NFC", " ".join(str(name or "").split())).casefold()


def refresh(game, ksi, log):
    ours = game.get("officials") or []
    english = any(o.get("role") in CANONICAL and o.get("role") not in ENGLISH for o in ours) or not ours
    changes = []
    matched = set()
    for k in ksi:
        role, name = role_key(k["role"]), name_key(k["name"])
        same = [o for o in ours if role_key(o.get("role")) == role and name_key(o.get("name")) == name]
        if same:
            official = same[0]
            matched.add(id(official))
            if official.get("personId") is None and k.get("personId") is not None:
                official["personId"] = k["personId"]
                changes.append(("personId", k["name"], role, k["personId"]))
            elif official.get("personId") not in (None, k.get("personId")):
                log["conflicts"].append([game["id"], "personId differs", k["name"], official.get("personId"), k.get("personId")])
            continue
        other_role = [o for o in ours if name_key(o.get("name")) == name]
        same_role = [o for o in ours if role_key(o.get("role")) == role]
        if other_role:
            log["conflicts"].append([game["id"], "same name, other role", k["name"], other_role[0].get("role"), k["role"]])
        elif same_role:
            log["conflicts"].append([game["id"], "other name, same role", k["role"], same_role[0].get("name"), k["name"]])
        else:
            added = {
                "personId": k.get("personId"),
                "name": k["name"],
                "role": ENGLISH.get(k["role"], k["role"]) if english else k["role"],
                "orderNumber": k.get("orderNumber"),
            }
            ours.append(added)
            matched.add(id(added))
            changes.append(("added", k["name"], k["role"], k.get("personId")))
    for o in ours:
        if id(o) not in matched:
            log["notAtKsi"].append([game["id"], o.get("role"), o.get("name")])
    game["officials"] = ours
    return changes


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("year", type=int)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--work", default=str(Path(tempfile.gettempdir()) / "domarar-import"))
    args = parser.parse_args()
    if args.year not in ALLOWED:
        raise SystemExit(f"{args.year}: not allowed (only {sorted(ALLOWED)})")
    path = Path(f"data/archive-{args.year}.json")
    archive = read_json(path)
    ids = [int(g["id"]) for g in archive["games"]]
    ksi = {}
    for start in range(0, len(ids), 100):
        data = graphql(OFFICIALS_QUERY, {"matchIds": ids[start:start + 100]})
        for entry in data.get("matchesOfficials") or []:
            ksi[int(entry["matchId"])] = sorted(entry.get("officials") or [],
                                                key=lambda o: o.get("orderNumber") if o.get("orderNumber") is not None else 999)
        time.sleep(PAGE_DELAY)
    if set(ids) - set(ksi):
        raise RuntimeError(f"KSÍ returned no officials entry for {len(set(ids) - set(ksi))} matches")
    log = {"year": args.year, "changes": {}, "conflicts": [], "notAtKsi": []}
    for game in archive["games"]:
        changes = refresh(game, ksi[int(game["id"])], log)
        if changes:
            log["changes"][str(game["id"])] = changes
    counts = {"personIdsAdded": 0, "officialsAdded": 0}
    for changes in log["changes"].values():
        for change in changes:
            counts["personIdsAdded" if change[0] == "personId" else "officialsAdded"] += 1
    log["counts"] = counts
    print(f"{path}: {len(log['changes'])} matches changed – {counts}; conflicts {len(log['conflicts'])}; "
          f"officials KSÍ does not list {len(log['notAtKsi'])}")
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    (work / f"{args.year}-officials-refresh.json").write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding="utf-8")
    if not args.dry_run:
        write_archive(path, archive)
        print("Written.")


if __name__ == "__main__":
    main()
