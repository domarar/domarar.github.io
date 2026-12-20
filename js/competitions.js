// =====================================================
// Competitions and seasons – shared by every page.
// Mirrors ksi_competitions.py (the data pipeline), so the site and the
// generated statistics / standings make the same decisions.
//
// Season: KSÍ's own season ("season" on a match, e.g. "2027" for the
// Reykjavíkurmót 2027 matches played in December 2026). Records without
// it – everything archived before the field was stored – belong to the
// year of their date (Iceland uses UTC), as they always have.
//
// Names (no year – the season selector shows it):
//   "Reykjavíkurmót 2027 - Meistaraflokkur karla A riðill"
//   "Reykjavíkurmót 2026 - Meistaraflokkur karla B riðill" (a 2027 group)
//   "Reykjavíkurmót 2027 -  Mfl. kvenna A-riðill"
//       → "Reykjavíkurmót karla – A riðill", "Reykjavíkurmót kvenna – A riðill"
//   Every stage as one competition (statistics, profiles):
//       → "Reykjavíkurmót karla" / "Reykjavíkurmót kvenna"
//   "Lengjubikar karla 2027 - A deild Riðill 1" → "Lengjubikar karla"
// =====================================================

const KSI_SEASON_PATTERN = /^20\d{2}$/;

// The Íslandsmót leagues (as in build_referee_stats.py). The default
// season is the newest one with a league match: Reykjavíkurmót 2027 makes
// 2027 selectable from December, 2026 stays the default until the 2027
// leagues start.
const ISLANDSMOT_LEAGUE_PATTERN =
    /(Besta deild (?:karla|kvenna)|Lengjudeild (?:karla|kvenna)|[234]\. deild karla)/i;

// Historical KSÍ spellings (2022), read as today's form before any name
// rule; the data keeps KSÍ's own name (ksi_competitions.py, same rule):
//   "Lengjubikarinn - A deild karla riðill 1" → "Lengjubikar karla - A deild riðill 1"
//   "Lengjubikarinn - B deild kvenna"         → "Lengjubikar kvenna - B deild"
//   "RM m.fl. karla A-riðill"                 → "Reykjavíkurmót - Mfl. karla A-riðill"
//   "RM m.fl. kvenna"                         → "Reykjavíkurmót - Mfl. kvenna"
//   "RM 2025 m.fl. karla A-riðill"            → "Reykjavíkurmót - Mfl. karla A-riðill"
//   "4. deild karla A riðill"                 → "4. deild karla - A riðill"
//   "4. deild karla Úrslit"                   → "4. deild karla - Úrslit"
// Any other name is returned unchanged.
function canonicalCompetitionName(name) {
    const text = String(name ?? "").trim().split(/\s+/).join(" ");
    const lengjubikar = text.match(/^Lengjubikarinn\s*-\s*(.*?)\b(karla|kvenna)\b\s*(.*)$/i);
    if (lengjubikar) {
        const stage = `${lengjubikar[1]} ${lengjubikar[3]}`.trim().split(/\s+/).join(" ");
        const family = `Lengjubikar ${lengjubikar[2].toLowerCase()}`;
        return stage ? `${family} - ${stage}` : family;
    }
    if (/^RM\s+(?:20\d{2}\s+)?m\.\s?fl\.\s*/i.test(text)) {
        return text.replace(/^RM\s+(?:20\d{2}\s+)?m\.\s?fl\.\s*/i, "Reykjavíkurmót - Mfl. ");
    }
    const stage = text.match(/^(\d\. deild (?:karla|kvenna)) ([A-ZÁÐÉÍÓÚÝÞÆÖ] riðill|Úrslit|umspil\b.*)$/i);
    if (stage) return `${stage[1]} - ${stage[2]}`;
    return name;
}

function normaliseCompetitionText(value) {
    return String(canonicalCompetitionName(value) ?? "").trim().split(/\s+/).join(" ");
}

function gameSeason(game) {
    const season = String(game?.season ?? "").trim();
    if (KSI_SEASON_PATTERN.test(season)) return season;

    const year = String(game?.date ?? "").slice(0, 4);
    return KSI_SEASON_PATTERN.test(year) ? year : null;
}

// seasons: the selectable seasons (any order); games: the loaded matches
function defaultSeason(seasons, games) {
    const ordered = [...new Set((seasons || []).map(String))]
        .filter(season => KSI_SEASON_PATTERN.test(season))
        .sort((a, b) => b.localeCompare(a));

    const withLeague = new Set();
    (games || []).forEach(game => {
        if (ISLANDSMOT_LEAGUE_PATTERN.test(normaliseCompetitionText(game?.competition))) {
            withLeague.add(gameSeason(game));
        }
    });

    return ordered.find(season => withLeague.has(season)) || ordered[0] || null;
}

function competitionGenderWord(name, gender) {
    const match = name.match(/\b(karla|kvenna)\b/i);
    if (match) return match[1].toLowerCase();
    return { Male: "karla", Female: "kvenna" }[gender] || null;
}

// "Reykjavíkurmót karla" / "Lengjubikar kvenna" for every stage; null otherwise
function competitionFamilyName(name, gender) {
    const text = normaliseCompetitionText(name);
    const word = competitionGenderWord(text, gender);
    if (!word) return null;
    if (/^Reykjavíkurmót\b/i.test(text)) return `Reykjavíkurmót ${word}`;
    if (/^(?:Lengjubikar|Deildabikar(?:keppni)?)\b/i.test(text)) return `Lengjubikar ${word}`;
    return null;
}

function reykjavikurmotStage(name) {
    return normaliseCompetitionText(name)
        .replace(/^Reykjavíkurmót(?:\s+20\d{2})?\s*-?\s*/i, "")
        .replace(/^(?:Meistaraflokkur|Mfl\.?)\s+(?:karla|kvenna)\s*/i, "")
        .replace(/\s+20\d{2}$/, "")
        .replace(/^[\s\-–]+|[\s\-–]+$/g, "")
        .replace(/^([A-ZÁÐÉÍÓÚÝÞÆÖ])-riðill$/, "$1 riðill");
}

// Reykjavíkurmót: "Reykjavíkurmót karla – A riðill"; null for others
function reykjavikurmotDisplayName(name, gender) {
    const text = normaliseCompetitionText(name);
    if (!/^Reykjavíkurmót\b/i.test(text)) return null;

    const family = competitionFamilyName(text, gender);
    if (!family) return null;

    const stage = reykjavikurmotStage(text);
    return stage ? `${family} – ${stage}` : family;
}

// Statistics policy (2026-12-19; ksi_competitions.counts_in_statistics):
// Reykjavíkurmót matches stay in the match lists, search and Stöðutöflur but
// are not counted in referee statistics – the Hverjir dæma hvar? rankings
// (Allar keppnir included) and Dómaraprófíll's career statistics.
// Lengjubikar is counted. Every season and spelling ("RM m.fl. karla …",
// "Reykjavíkurmót 2027 - …").
function countsInStatistics(game) {
    const type = String(game?.competitionType || "").trim();
    if (/^Reykjavíkurmót\b/i.test(type)) return false;
    return !/^(?:Reykjavíkurmót|RM)\b/i.test(String(game?.competition || "").trim());
}
