import sys
import json
import re
from pathlib import Path
from collections import defaultdict
from datetime import datetime, timezone, timedelta


# Season to generate. Defaults to the current year (Iceland uses UTC), so a
# new season needs no code change: `python generate_standings.py 2024`
# regenerates an old one.
YEAR = (
    sys.argv[1]
    if len(sys.argv) > 1
    else str(datetime.now(timezone.utc).year)
)

if not re.fullmatch(r"20\d{2}", YEAR):
    raise SystemExit(f"Invalid season: {YEAR}")

DATA_DIR = Path("data")

ARCHIVE_FILE = DATA_DIR / f"archive-{YEAR}.json"

# Fresh KSÍ data (a few days around today). Only its games from YEAR are
# used, so it never leaks into another season.
CURRENT_GAMES_FILE = DATA_DIR / "games.json"

# All seasons' fixtures; filtered to YEAR for split-league membership.
SPLIT_FIXTURES_FILE = DATA_DIR / "archive.json"

MATCH_REPORTS_DIR = DATA_DIR / "match-reports"

# One file per season. standings.json is a copy of the newest season with
# a table (kept for pages that read it directly), and standings-index.json
# lists every season with a table for the season selector.
OUTPUT_FILE = DATA_DIR / f"standings-{YEAR}.json"
LATEST_FILE = DATA_DIR / "standings.json"
INDEX_FILE = DATA_DIR / "standings-index.json"


def is_season_game(game):
    return str(game.get("date") or "").startswith(f"{YEAR}-")


# ============================================================
# COMPETITION NAME
# ============================================================

def clean_competition_name(name):
    if not name:
        return "Unknown"

    name = name.replace("Íslandsmót KSÍ - ", "")

    # Remove season year:
    # 2026, 2027, 2028 etc.
    name = re.sub(r"\s20\d{2}", "", name)

    return name.strip()


# Second phases that continue the regular-season table (KSÍ carries the
# points over): the Besta deild split and the 2. deild kvenna final groups.
SPLIT_SUFFIX = re.compile(
    r" - (Efri hluti|Neðri hluti|[A-Z] úrslit)$"
)


def get_split_base_competition(competition):
    """
    Examples:

    Besta deild karla - Efri hluti
        -> Besta deild karla

    Besta deild kvenna - Neðri hluti
        -> Besta deild kvenna

    2. deild kvenna - A úrslit
        -> 2. deild kvenna
    """

    match = SPLIT_SUFFIX.search(competition)

    if match:
        return competition[:match.start()].strip()

    return None


# ============================================================
# MATCH STATE
# ============================================================

def game_should_count(game):
    home_score = game.get("homeScore")
    away_score = game.get("awayScore")
    match_date = game.get("date")

    if home_score is None or away_score is None:
        return False

    if not match_date:
        return False

    try:
        kickoff = datetime.fromisoformat(
            match_date.replace("Z", "+00:00")
        )

        if kickoff.tzinfo is None:
            kickoff = kickoff.replace(
                tzinfo=timezone.utc
            )

    except ValueError:
        return False

    now = datetime.now(timezone.utc)

    # Never count a future match just because
    # a placeholder score exists.
    if now < kickoff:
        return False

    return True


def game_is_live(game):
    status = game.get("status")
    home_score = game.get("homeScore")
    away_score = game.get("awayScore")
    match_date = game.get("date")

    if home_score is None or away_score is None:
        return False

    if not match_date:
        return False

    if status == "PLAYED":
        return False

    try:
        kickoff = datetime.fromisoformat(
            match_date.replace("Z", "+00:00")
        )

        if kickoff.tzinfo is None:
            kickoff = kickoff.replace(
                tzinfo=timezone.utc
            )

    except ValueError:
        return False

    now = datetime.now(timezone.utc)

    return (
        now >= kickoff
        and now <= kickoff + timedelta(
            hours=2,
            minutes=15,
        )
    )


# ============================================================
# AWARDED RESULTS
# ============================================================

def result_from_match_report(game):
    """
    KSÍ's fixture feed leaves the score empty for an awarded result
    (e.g. a 3–0 forfeit), while the match report carries the official
    result. KSÍ's own standings count these matches.
    """

    if game.get("status") != "PLAYED":
        return None

    report_file = MATCH_REPORTS_DIR / f"{game.get('id')}.json"

    if not report_file.exists():
        return None

    try:
        with open(report_file, "r", encoding="utf-8") as f:
            report = json.load(f)
    except (OSError, ValueError):
        return None

    if report.get("liveStatus") != "PLAYED":
        return None

    home = (report.get("homeTeamResult") or {}).get("current")
    away = (report.get("awayTeamResult") or {}).get("current")

    if isinstance(home, int) and isinstance(away, int):
        return home, away

    return None


def with_official_result(game):
    if (
        game.get("homeScore") is not None
        and game.get("awayScore") is not None
    ):
        return game

    result = result_from_match_report(game)

    if not result:
        return game

    return {
        **game,
        "homeScore": result[0],
        "awayScore": result[1],
    }


# ============================================================
# DATA LOADING
# ============================================================

def load_all_games():
    games_by_id = {}

    # Full-season archive
    if ARCHIVE_FILE.exists():
        with open(
            ARCHIVE_FILE,
            "r",
            encoding="utf-8",
        ) as f:
            archive_data = json.load(f)

        for game in archive_data.get("games", []):
            game_id = game.get("id")

            if game_id is not None and is_season_game(game):
                games_by_id[game_id] = game

    # Fresh/current KSÍ data overwrites old versions
    # of the same match.
    if CURRENT_GAMES_FILE.exists():
        with open(
            CURRENT_GAMES_FILE,
            "r",
            encoding="utf-8",
        ) as f:
            current_data = json.load(f)

        for game in current_data.get("games", []):
            game_id = game.get("id")

            if game_id is not None and is_season_game(game):
                games_by_id[game_id] = game

    return [
        with_official_result(game)
        for game in games_by_id.values()
    ]


def load_split_fixture_games():
    if not SPLIT_FIXTURES_FILE.exists():
        return []

    with open(
        SPLIT_FIXTURES_FILE,
        "r",
        encoding="utf-8",
    ) as f:
        data = json.load(f)

    # archive.json can contain fixtures from more than one season.
    # Only use fixtures from the standings year when determining
    # split-league membership. Otherwise teams from older split
    # groups can leak into the current Efri/Neðri hluti tables.
    year_prefix = f"{YEAR}-"

    return [
        game
        for game in data.get("games", [])
        if str(game.get("date") or "").startswith(year_prefix)
    ]


# ============================================================
# TABLE HELPERS
# ============================================================

def empty_team_stats():
    return {
        "played": 0,
        "won": 0,
        "drawn": 0,
        "lost": 0,
        "goalsFor": 0,
        "goalsAgainst": 0,
        "points": 0,
    }


def add_stats(target, source):
    for key in (
        "played",
        "won",
        "drawn",
        "lost",
        "goalsFor",
        "goalsAgainst",
        "points",
    ):
        target[key] += source.get(key, 0)


# ============================================================
# SPLIT LEAGUE MERGE
# ============================================================

def apply_split_league_carry_over(
    competitions,
    split_members,
):
    """
    A split competition keeps the regular-season totals.

    Example:

    Besta deild kvenna
        18 games / 35 points

    Besta deild kvenna - Efri hluti
        2 games / 4 points

    Final split table:
        20 games / 39 points
    """

    split_competitions = list(
        split_members.keys()
    )

    for split_competition in split_competitions:

        base_competition = (
            get_split_base_competition(
                split_competition
            )
        )

        if not base_competition:
            continue

        regular_table = competitions.get(
            base_competition
        )

        if not regular_table:
            print(
                "Warning: no regular-season table for "
                f"{split_competition}"
            )
            continue

        split_table = competitions.get(
            split_competition,
            {},
        )

        team_names = split_members.get(
            split_competition,
            set(),
        )

        if not team_names:
            continue

        combined_table = defaultdict(
            empty_team_stats
        )

        for team_name in team_names:

            # Carry over everything earned
            # before the league split.
            if team_name in regular_table:
                add_stats(
                    combined_table[team_name],
                    regular_table[team_name],
                )

            # Add split-phase matches played so far.
            if team_name in split_table:
                add_stats(
                    combined_table[team_name],
                    split_table[team_name],
                )

        competitions[
            split_competition
        ] = combined_table


# ============================================================
# GENERATE
# ============================================================

def generate_standings():
    games = load_all_games()

    split_fixture_games = (
        load_split_fixture_games()
    )

    competitions = defaultdict(
        lambda: defaultdict(
            empty_team_stats
        )
    )

    live_teams = defaultdict(set)

    split_members = defaultdict(set)

    # --------------------------------------------------------
    # First determine membership of every split league.
    #
    # Use BOTH normal game data and the larger fixture source,
    # because a team belongs to a split group even before all
    # split matches have been played.
    # --------------------------------------------------------

    membership_games = [
        *games,
        *split_fixture_games,
    ]

    for game in membership_games:

        competition = clean_competition_name(
            game.get("competition")
        )

        if not get_split_base_competition(
            competition
        ):
            continue

        home = game.get("home")
        away = game.get("away")

        if home:
            split_members[
                competition
            ].add(home)

        if away:
            split_members[
                competition
            ].add(away)

    # --------------------------------------------------------
    # Calculate each competition on its own first.
    # --------------------------------------------------------

    for game in games:

        competition = clean_competition_name(
            game.get("competition")
        )

        home = game.get("home")
        away = game.get("away")

        if not home or not away:
            continue

        if not game_should_count(game):
            continue

        home_score = game.get(
            "homeScore"
        )

        away_score = game.get(
            "awayScore"
        )

        if game_is_live(game):
            live_teams[
                competition
            ].add(home)

            live_teams[
                competition
            ].add(away)

        home_team = competitions[
            competition
        ][home]

        away_team = competitions[
            competition
        ][away]

        # Games played
        home_team["played"] += 1
        away_team["played"] += 1

        # Goals
        home_team["goalsFor"] += (
            home_score
        )

        home_team["goalsAgainst"] += (
            away_score
        )

        away_team["goalsFor"] += (
            away_score
        )

        away_team["goalsAgainst"] += (
            home_score
        )

        # Result / points
        if home_score > away_score:

            home_team["won"] += 1
            away_team["lost"] += 1

            home_team["points"] += 3

        elif away_score > home_score:

            away_team["won"] += 1
            home_team["lost"] += 1

            away_team["points"] += 3

        else:

            home_team["drawn"] += 1
            away_team["drawn"] += 1

            home_team["points"] += 1
            away_team["points"] += 1

    # --------------------------------------------------------
    # Now turn each split table into:
    #
    # regular season + split phase
    #
    # Works automatically for both:
    # Besta deild karla
    # Besta deild kvenna
    # --------------------------------------------------------

    apply_split_league_carry_over(
        competitions,
        split_members,
    )

    # --------------------------------------------------------
    # Output
    # --------------------------------------------------------

    output = {}

    for competition, teams in (
        competitions.items()
    ):

        table = []

        for team_name, stats in (
            teams.items()
        ):

            goal_difference = (
                stats["goalsFor"]
                - stats["goalsAgainst"]
            )

            table.append(
                {
                    "team": team_name,
                    "played": stats[
                        "played"
                    ],
                    "won": stats[
                        "won"
                    ],
                    "drawn": stats[
                        "drawn"
                    ],
                    "lost": stats[
                        "lost"
                    ],
                    "goalsFor": stats[
                        "goalsFor"
                    ],
                    "goalsAgainst": stats[
                        "goalsAgainst"
                    ],
                    "goalDifference":
                        goal_difference,
                    "points": stats[
                        "points"
                    ],
                    "isLive":
                        team_name
                        in live_teams[
                            competition
                        ],
                }
            )

        # Points first,
        # then goal difference,
        # then goals scored.
        table.sort(
            key=lambda team: (
                team["points"],
                team[
                    "goalDifference"
                ],
                team["goalsFor"],
            ),
            reverse=True,
        )

        for index, team in enumerate(
            table,
            start=1,
        ):
            team["position"] = index

        output[
            competition
        ] = table

    if not output and not OUTPUT_FILE.exists():
        # A season without results yet (e.g. in January): no empty file.
        print(f"No results for {YEAR} yet; no standings file written")
    else:
        write_json(OUTPUT_FILE, output)

        print(
            "Standings generated successfully: "
            f"{OUTPUT_FILE}"
        )

    update_season_index()


# ============================================================
# SEASON INDEX
# ============================================================

def write_json(path, data):
    # LF line endings on every platform, so a local run matches CI.
    with open(
        path,
        "w",
        encoding="utf-8",
        newline="\n",
    ) as f:
        json.dump(
            data,
            f,
            ensure_ascii=False,
            indent=2,
        )


def update_season_index():
    """
    List every season that has at least one table, newest first, and keep
    standings.json as a copy of the newest one. A new season without
    matches yet (e.g. in January) does not replace the previous season.
    """

    seasons = {}

    for path in DATA_DIR.glob("standings-*.json"):
        match = re.fullmatch(r"standings-(\d{4})\.json", path.name)

        if not match:
            continue

        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)

        if any(isinstance(table, list) and table for table in data.values()):
            seasons[match.group(1)] = data

    ordered = sorted(seasons, reverse=True)

    write_json(
        INDEX_FILE,
        {
            "current": ordered[0] if ordered else None,
            "seasons": ordered,
        },
    )

    if ordered:
        write_json(LATEST_FILE, seasons[ordered[0]])

    print(f"Standings seasons: {', '.join(ordered) or 'none'}")


if __name__ == "__main__":
    generate_standings()