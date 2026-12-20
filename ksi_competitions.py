"""Which KSÍ competitions Dómarar follows, and which season a match belongs to.

Shared by the data workflows (.github/workflows/update-games.yml and
update-archive.yml), generate_standings.py and build_referee_stats.py, so
every part of the pipeline makes the same decision. The frontend mirrors
the season rule in js/app.js (gameSeason).

Competitions
  * Adult competitions only (category "Adults").
  * By name: the Íslandsmót leagues and the cups listed in COMPETITION_NAMES
    (unchanged from before).
  * By KSÍ competition type: every stage of Reykjavíkurmót (mfl. karla and
    mfl. kvenna) and of the league cup (Lengjubikar: "Deildarbikarkeppni
    karla" / "kvenna") – groups, divisions and knockout stages, including
    stages KSÍ has not created yet. The type is used because KSÍ's names
    vary ("Reykjavíkurmót 2026 - … B riðill" for a 2027 group, double
    spaces, "Mfl." / "Meistaraflokkur").
  * Never: the competitions in EXCLUDED_COMPETITIONS (policy below), in any
    season, whatever their name or type says.

Season
  KSÍ's own season ("season" on each match, e.g. "2027" for the
  Reykjavíkurmót 2027 matches played in December 2026). Records without it
  – every match archived before this field was stored – belong to the
  year of their date, which is what they have always meant.
"""

import json
import re
import sys

COMPETITION_NAMES = (
    "Besta deild karla",
    "Besta deild kvenna",
    "Lengjudeild karla",
    "Lengjudeild kvenna",
    "2. deild karla",
    "3. deild karla",
    "4. deild karla",
    "Mjólkurbikar karla",
    "Mjólkurbikar kvenna",
    "Deildabikar karla",
    "Deildabikar kvenna",
    # Any season: the name carries the year ("Gatorade bikarinn 2026 - …")
    "Gatorade bikarinn",
)

COMPETITION_TYPE_PREFIXES = (
    "Reykjavíkurmót mfl.",       # Reykjavíkurmót mfl. karla / mfl. kvenna
    "Deildarbikarkeppni",        # Lengjubikar karla / kvenna, every division
)

# Competitions followed by type are followed from this season on. Earlier
# seasons (Reykjavíkurmót 2026 and older, Lengjubikar 2026 and older) are a
# separate, deliberate backfill: lowering this number adds them to the
# archive on the next archive run (additive only).
TYPE_FOLLOWED_FROM_SEASON = 2027

# Policy (decided 2026-12-19): Dómarar follows competitions that normally
# appoint at least three match officials (a referee and two assistants).
# These do not, in KSÍ's own appointments 2022–2026, and are left out of
# every season – archives, statistics, rankings, profiles, standings and
# the daily match list – until the policy changes. Their downloaded match
# reports are kept (data/match-reports) and their removed archive records in
# data/excluded/, so they can be restored. Mirrored by the importers
# (import_ksi_season.py) and by apply_competition_policy.py.
EXCLUDED_COMPETITIONS = (
    re.compile(r"\b2\. deild kvenna\b", re.IGNORECASE),
    re.compile(r"\b5\. deild karla\b", re.IGNORECASE),
    # Lengjubikar C deild, karla and kvenna, every stage and spelling:
    # "Lengjubikarinn - C deild karla riðill 1", "Lengjubikar kvenna 2026 - C deild Úrslit"
    re.compile(r"^Lengjubikar\w*\b.*\bC deild\b", re.IGNORECASE),
)

# Statistics policy (decided 2026-12-19): Reykjavíkurmót matches stay in
# the archive, the match lists, search and Stöðutöflur, but are not counted
# in referee statistics – the Hverjir dæma hvar? rankings (every
# competition and Allar keppnir) and the career statistics on Dómaraprófíll.
# Lengjubikar is counted. Mirrored in js/competitions.js (countsInStatistics).
STATISTICS_EXCLUDED_TYPE_PREFIXES = ("Reykjavíkurmót",)
STATISTICS_EXCLUDED_NAMES = re.compile(r"^(?:Reykjavíkurmót|RM)\b", re.IGNORECASE)

SEASON_PATTERN = re.compile(r"20\d{2}")


def normalize(value):
    return " ".join(str(value or "").split())


def is_excluded_competition(name):
    """True for a competition name the policy leaves out (EXCLUDED_COMPETITIONS)."""
    name = normalize(name)
    return any(pattern.search(name) for pattern in EXCLUDED_COMPETITIONS)


def counts_in_statistics(game):
    """False for a match the statistics policy leaves out (Reykjavíkurmót, every
    season and spelling: "RM m.fl. karla A-riðill", "Reykjavíkurmót 2027 - …")."""
    game = game or {}
    if any(normalize(game.get("competitionType")).startswith(prefix) for prefix in STATISTICS_EXCLUDED_TYPE_PREFIXES):
        return False
    return not STATISTICS_EXCLUDED_NAMES.match(normalize(game.get("competition")))


def is_followed_competition(competition, season=None):
    """True for the adult competitions Dómarar shows (see module docstring).
    season: KSÍ's season of the match ("2027"), for TYPE_FOLLOWED_FROM_SEASON."""
    competition = competition or {}
    if competition.get("category") != "Adults":
        return False
    name = normalize(competition.get("name"))
    if is_excluded_competition(name):
        return False
    if any(allowed in name for allowed in COMPETITION_NAMES):
        return True
    competition_type = normalize(competition.get("competitionType"))
    if not any(competition_type.startswith(prefix) for prefix in COMPETITION_TYPE_PREFIXES):
        return False
    season = normalize(season or competition.get("season"))
    return bool(SEASON_PATTERN.fullmatch(season)) and int(season) >= TYPE_FOLLOWED_FROM_SEASON


def is_followed_match(match):
    """is_followed_competition for an API match node (uses its season)."""
    match = match or {}
    return is_followed_competition(match.get("competition"), api_season(match))


def api_season(match):
    """KSÍ's season for an API match node ("2027"), or None."""
    for value in (match.get("season"), (match.get("competition") or {}).get("season")):
        value = normalize(value)
        if SEASON_PATTERN.fullmatch(value):
            return value
    return None


def game_season(game):
    """The season of a stored game: its "season" field, else its date's year."""
    season = normalize(game.get("season"))
    if SEASON_PATTERN.fullmatch(season):
        return season
    date = normalize(game.get("date"))
    return date[:4] if SEASON_PATTERN.fullmatch(date[:4]) else None


# ------------------------------------------------------------------
# Display names (mirrored in js/app.js: cleanCompetitionName and
# competitionFamilyName). No year: the season selector shows that.
#   "Reykjavíkurmót 2027 - Meistaraflokkur karla A riðill"
#   "Reykjavíkurmót 2026 - Meistaraflokkur karla B riðill" (2027 group)
#   "Reykjavíkurmót 2027 -  Mfl. kvenna A-riðill"
#       → "Reykjavíkurmót karla – A riðill" / "Reykjavíkurmót kvenna – A riðill"
#   "Reykjavíkurmót 2026 - Mfl. karla Úrslit" → "Reykjavíkurmót karla – Úrslit"
# Every stage counts as one competition in statistics and profiles:
#   → "Reykjavíkurmót karla" / "Reykjavíkurmót kvenna"
#   "Lengjubikar karla 2027 - A deild Riðill 1" → "Lengjubikar karla"
# ------------------------------------------------------------------
# Historical KSÍ spellings (2022) of these competitions, read as today's
# form before any name rule. The data keeps KSÍ's own name.
#   "Lengjubikarinn - A deild karla riðill 1" → "Lengjubikar karla - A deild riðill 1"
#   "Lengjubikarinn - B deild kvenna"         → "Lengjubikar kvenna - B deild"
#   "RM m.fl. karla A-riðill"                 → "Reykjavíkurmót - Mfl. karla A-riðill"
#   "RM m.fl. kvenna"                         → "Reykjavíkurmót - Mfl. kvenna"
#   "RM 2025 m.fl. karla A-riðill"            → "Reykjavíkurmót - Mfl. karla A-riðill"
#   "4. deild karla A riðill"                 → "4. deild karla - A riðill"
#   "4. deild karla Úrslit"                   → "4. deild karla - Úrslit"
# Mirrored in js/competitions.js (canonicalCompetitionName).
HISTORICAL_LENGJUBIKAR = re.compile(r"^Lengjubikarinn\s*-\s*(.*?)\b(karla|kvenna)\b\s*(.*)$", re.IGNORECASE)
HISTORICAL_REYKJAVIKURMOT = re.compile(r"^RM\s+(?:20\d{2}\s+)?m\.\s?fl\.\s*", re.IGNORECASE)
HISTORICAL_LEAGUE_STAGE = re.compile(
    r"^(\d\. deild (?:karla|kvenna)) ([A-ZÁÐÉÍÓÚÝÞÆÖ] riðill|Úrslit|umspil\b.*)$", re.IGNORECASE)


def canonical_competition_name(name):
    """Today's form of a historical KSÍ name (see above); any other name is
    returned unchanged."""
    text = normalize(name)
    match = HISTORICAL_LENGJUBIKAR.match(text)
    if match:
        stage = " ".join(f"{match.group(1)} {match.group(3)}".split())
        family = f"Lengjubikar {match.group(2).lower()}"
        return f"{family} - {stage}" if stage else family
    if HISTORICAL_REYKJAVIKURMOT.match(text):
        return HISTORICAL_REYKJAVIKURMOT.sub("Reykjavíkurmót - Mfl. ", text)
    match = HISTORICAL_LEAGUE_STAGE.match(text)
    if match:
        return f"{match.group(1)} - {match.group(2)}"
    return name


REYKJAVIKURMOT = re.compile(r"^Reykjavíkurmót\b", re.IGNORECASE)
LENGJUBIKAR = re.compile(r"^(?:Lengjubikar|Deildabikar(?:keppni)?)\b", re.IGNORECASE)
GENDER_WORD = re.compile(r"\b(karla|kvenna)\b", re.IGNORECASE)


def _gender_word(name, gender=None):
    match = GENDER_WORD.search(name)
    if match:
        return match.group(1).lower()
    return {"Male": "karla", "Female": "kvenna"}.get(gender)


def reykjavikurmot_stage(name):
    """ "A riðill", "B riðill", "Úrslit", … or "" (the part after the gender)."""
    rest = normalize(name)
    rest = re.sub(r"^Reykjavíkurmót(?:\s+20\d{2})?\s*-?\s*", "", rest, flags=re.IGNORECASE)
    rest = re.sub(r"^(?:Meistaraflokkur|Mfl\.?)\s+(?:karla|kvenna)\s*", "", rest, flags=re.IGNORECASE)
    rest = re.sub(r"\s+20\d{2}$", "", rest).strip(" -–")
    rest = re.sub(r"^([A-ZÁÐÉÍÓÚÝÞÆÖ])-riðill$", r"\1 riðill", rest)
    return rest


def competition_family(name, gender=None):
    """One name for every stage: "Reykjavíkurmót karla", "Lengjubikar kvenna";
    None for other competitions."""
    name = normalize(canonical_competition_name(name))
    word = _gender_word(name, gender)
    if not word:
        return None
    if REYKJAVIKURMOT.search(name):
        return f"Reykjavíkurmót {word}"
    if LENGJUBIKAR.search(name):
        return f"Lengjubikar {word}"
    return None


def display_competition_name(name, gender=None):
    """Reykjavíkurmót: "Reykjavíkurmót karla – A riðill"; others unchanged
    (a historical name in today's form: canonical_competition_name)."""
    name = canonical_competition_name(name)
    normalized = normalize(name)
    if REYKJAVIKURMOT.search(normalized):
        family = competition_family(normalized, gender)
        stage = reykjavikurmot_stage(normalized)
        if family:
            return f"{family} – {stage}" if stage else family
    return name


def seasons_in(paths):
    """Every season present in the given games / archive files."""
    seasons = set()
    for path in paths:
        try:
            with open(path, encoding="utf-8") as file:
                data = json.load(file)
        except FileNotFoundError:
            continue
        for game in data.get("games") or []:
            season = game_season(game)
            if season:
                seasons.add(season)
    return sorted(seasons)


if __name__ == "__main__":
    # `python ksi_competitions.py seasons data/games.json …` prints the
    # seasons in those files, one per line (used by the workflows).
    if len(sys.argv) >= 2 and sys.argv[1] == "seasons":
        print("\n".join(seasons_in(sys.argv[2:])))
    else:
        raise SystemExit("usage: python ksi_competitions.py seasons FILE …")
