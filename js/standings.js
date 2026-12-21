const standingsRules = {
    "Besta deild karla": {
    markers: [
        { positions: [1], type: "europe-blue" },
        { positions: [2, 3], type: "europe-green" },
        { positions: [11, 12], type: "relegation" }
    ],
    legend: [
        { type: "europe-blue", label: "Meistaradeild" },
        { type: "europe-green", label: "Sambandsdeild" },
        { type: "relegation", label: "Lengjudeild" }
    ]
},

    "Besta deild kvenna": {
    markers: [
        { positions: [9, 10], type: "relegation" }
    ],
    legend: [
        { type: "relegation", label: "Lengjudeild" }
    ]
},

    "Lengjudeild karla": {
    markers: [
        { positions: [1], type: "promotion" },
        { positions: [2, 3, 4, 5], type: "playoff" },
        { positions: [11, 12], type: "relegation" }
    ],
    legend: [
        { type: "promotion", label: "Besta deild" },
        { type: "playoff", label: "Umspil" },
        { type: "relegation", label: "2. deild" }
    ]
},

    "Lengjudeild kvenna": {
    markers: [
        { positions: [1, 2], type: "promotion" },
        { positions: [9, 10], type: "relegation" }
    ],
    legend: [
        { type: "promotion", label: "Besta deild" },
        { type: "relegation", label: "2. deild" }
    ]
},

    "2. deild karla": {
    markers: [
        { positions: [1, 2], type: "promotion" },
        { positions: [11, 12], type: "relegation" }
    ],
    legend: [
        { type: "promotion", label: "Lengjudeild" },
        { type: "relegation", label: "3. deild" }
    ]
},

    "3. deild karla": {
    markers: [
        { positions: [1, 2], type: "promotion" },
        { positions: [11, 12], type: "relegation" }
    ],
    legend: [
        { type: "promotion", label: "2. deild" },
        { type: "relegation", label: "4. deild" }
    ]
},

    "4. deild karla": {
    markers: [
        { positions: [1, 2], type: "promotion" }
    ],
    legend: [
        { type: "promotion", label: "3. deild" }
    ]
}
};

const standingsDataByYear = {};

// Seasons with a standings table, newest first. They come from
// data/standings-index.json, which generate_standings.py writes next to
// data/standings-YYYY.json – no season is hard-coded here, so a new season
// appears as soon as its first table has been generated.
let STANDINGS_SEASONS = [];
let STANDINGS_CURRENT_SEASON = null;

async function findStandingsSeasonsWithoutIndex() {
    // Fallback only (index missing): look for recent season files – from
    // next year, since a season can start in December (Reykjavíkurmót).
    const thisYear = new Date().getFullYear();
    const found = [];

    for (let year = thisYear + 1; year >= thisYear - 4; year--) {
        try {
            const response = await fetch(`data/standings-${year}.json`, { method: "HEAD" });
            if (response.ok) found.push(String(year));
        } catch (error) {
            // ignore – the season is simply not offered
        }
    }

    return found;
}

// The workflows regenerate the tables as results arrive (and a new
// season's index entry with its first table). A page left open fetches
// them again when the panel is opened after STANDINGS_MAX_AGE, so
// Stöðutöflur never stays on an old table; a failed refresh keeps the
// last good copy.
const STANDINGS_MAX_AGE = 2 * 60 * 1000;
let standingsSeasonsLoadedAt = 0;

async function loadStandingsSeasons() {
    let seasons = [];
    let current = null;

    try {
        const response = await fetch("data/standings-index.json", { cache: "no-cache" });

        if (response.ok) {
            const index = await response.json();
            seasons = (index.seasons || []).map(String).filter(year => /^\d{4}$/.test(year));
            current = seasons.includes(String(index.current)) ? String(index.current) : seasons[0];
        }
    } catch (error) {
        console.warn("Could not load the standings index:", error);
    }

    if (!seasons.length && STANDINGS_SEASONS.length) return; // keep the last good list

    if (!seasons.length) {
        seasons = await findStandingsSeasonsWithoutIndex();
        current = seasons[0] || null;
    }

    STANDINGS_SEASONS = seasons.sort((a, b) => b.localeCompare(a));
    STANDINGS_CURRENT_SEASON = current;
    standingsSeasonsLoadedAt = Date.now();
}

let standingsSeasonsReady = loadStandingsSeasons();

// Before the panel opens: the season list again when it is old.
function refreshStandingsSeasons() {
    if (Date.now() - standingsSeasonsLoadedAt > STANDINGS_MAX_AGE) {
        standingsSeasonsReady = standingsSeasonsReady.then(loadStandingsSeasons);
    }
    return standingsSeasonsReady;
}

async function loadStandingsData(year) {
    await standingsSeasonsReady;

    const season = String(year || STANDINGS_CURRENT_SEASON || "");
    const cached = standingsDataByYear[season];

    if (cached && Date.now() - cached.loadedAt <= STANDINGS_MAX_AGE) {
        return cached.data;
    }

    const options = cached ? { cache: "no-cache" } : undefined;
    let response = null;

    try {
        response = /^\d{4}$/.test(season)
            ? await fetch(`data/standings-${season}.json`, options)
            : null;

        // standings.json is always a copy of the newest season
        if ((!response || !response.ok) && (!season || season === STANDINGS_CURRENT_SEASON)) {
            response = await fetch("data/standings.json", options);
        }
    } catch (error) {
        if (cached) return cached.data;
        throw error;
    }

    if (!response || !response.ok) {
        if (cached) return cached.data;
        throw new Error("Could not load standings data");
    }

    const data = await response.json();
    standingsDataByYear[season] = { data, loadedAt: Date.now() };

    return data;
}

// Load the current season straight away, so the standings panel
// opens instantly. (The sidebar used to start this download; it no
// longer shows a standings table, so standings.js does it itself.)
// A Dómaraprófíll link (index.html) skips it: the profile's data comes
// first, and Stöðutöflur still loads its table when opened.
if (!document.documentElement.classList.contains("profile-boot")) {
    loadStandingsData().catch(() => {});
}


// =====================================================
// STANDINGS PANEL (v3)
//
// One panel: a competition's table (.standings-overlay /
// body.standings-open) with the season pills and the grouped
// competition dropdown in its header. "Stöðutöflur" opens it
// straight on the competition and season last shown during the
// visit (sessionStorage), else Besta deild karla in the current
// season; a match card's competition link opens that competition.
//
// Display only: tables come straight from the existing
// standings files and logos from game data already used
// by the game cards.
// =====================================================


const standingsGroupOrder = [
    {
        id: "men",
        label: "Karlar",
        order: [
            "Besta deild karla",
            "Lengjudeild karla",
            "2. deild karla",
            "3. deild karla",
            "4. deild karla"
        ]
    },
    {
        id: "women",
        label: "Konur",
        order: [
            "Besta deild kvenna",
            "Lengjudeild kvenna",
            "2. deild kvenna"
        ]
    },
    {
        id: "cups",
        label: "Bikarkeppnir",
        order: []
    }
];

const STANDINGS_DEFAULT_COMPETITION = "Besta deild karla";
const STANDINGS_MEMORY_KEY = "domarar:standings";

const standingsState = {
    year: null, // set once the season index has loaded
    competition: null,
    highlight: [],
    returnFocus: null,
    // pick a competition the season has a table for (Stöðutöflur, season change)
    resolveCompetition: false
};

function readStandingsMemory() {
    try {
        return JSON.parse(sessionStorage.getItem(STANDINGS_MEMORY_KEY)) || {};
    } catch (error) {
        return {};
    }
}

function saveStandingsMemory() {
    try {
        sessionStorage.setItem(STANDINGS_MEMORY_KEY, JSON.stringify({
            year: standingsState.year,
            competition: standingsState.competition
        }));
    } catch (error) { /* private mode */ }
}

function hasStandingsTable(data, key) {
    return Boolean(key) && Array.isArray(data?.[key]) && !isKnockoutCupTable(key, data[key]);
}

// The wanted competition if the season has its table, else Besta deild
// karla, else the season's first competition in dropdown order.
function resolveStandingsCompetition(data, wanted) {
    if (hasStandingsTable(data, wanted)) return wanted;
    if (hasStandingsTable(data, STANDINGS_DEFAULT_COMPETITION)) return STANDINGS_DEFAULT_COMPETITION;

    for (const group of buildStandingsGroups(data)) {
        for (const parent of group.parents) {
            const keys = [parent.key, ...parent.children.map(child => child.key)];
            const found = keys.find(key => hasStandingsTable(data, key));
            if (found) return found;
        }
    }
    return wanted || STANDINGS_DEFAULT_COMPETITION;
}

function standingsEscape(value = "") {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// "Íslandsmót KSÍ - Besta deild karla 2026 - Efri hluti" → "Besta deild karla - Efri hluti"
// "Bikarkeppni KSÍ - Mjólkurbikar karla 2026 | Aðalkeppni" → "... karla | Aðalkeppni"
function normaliseStandingsKey(competition = "") {
    return String(canonicalCompetitionName(competition))
        .replace("Íslandsmót KSÍ - ", "")
        .replace(/\s20\d{2}(?=\s[-|]|$)/, "")
        .trim();
}

// Reykjavíkurmót / Lengjubikar (league cup) stages: "Reykjavíkurmót karla
// – A riðill", "Lengjubikar kvenna - A deild" → family + stage
const STANDINGS_FAMILY_KEY = /^((?:Reykjavíkurmót|Lengjubikar) (?:karla|kvenna)) [–-] (.+)$/;

function getStandingsGroupId(key) {
    // The league cup's groups sit with the leagues (Karlar / Konur)
    if (/bikar/i.test(key) && !/^Lengjubikar\b/.test(key)) return "cups";
    if (/kvenna/i.test(key)) return "women";
    return "men";
}

// ---------- League tables vs knockout cups ----------
//
// A knockout cup (bikarkeppni) has no real standings: a table computed from
// its results is misleading, so those tables are left out of the selector
// and a cup link shows a short explanation instead. The data files are not
// changed – cup matches stay everywhere else on the site.
//
// Evidence, strongest first:
//   1. KSÍ's own classification on the games the page already has
//      (competitionType "Bikarkeppni mfl. karla/kvenna"; leagues are
//      "Deild" / "Meistaraflokkur …").
//   2. The table's shape: in a league or group everyone plays (nearly) the
//      same number of games; a spread of more than 3 only happens when
//      teams are knocked out.
//   3. KSÍ's naming ("…bikar…"), only when nothing else is known.
// Promotion/relegation playoffs ("Umspil") are knockout ties too, but KSÍ
// files them under the league's own type, so they are recognised by their
// format name before the type check.
// A genuine group stage is always kept: a "riðill" in the name, or a
// complete round robin (every team has played the same multiple of
// teams − 1 games).

function getKnownCompetitionTypes() {
    const games = [
        ...(typeof allGames !== "undefined" && Array.isArray(allGames) ? allGames : []),
        ...(typeof archiveGames !== "undefined" && Array.isArray(archiveGames) ? archiveGames : [])
    ];

    const types = new Map();

    games.forEach(game => {
        if (!game?.competition || !game.competitionType) return;

        const key = normaliseStandingsKey(game.competition);

        if (!types.has(key)) types.set(key, new Set());
        types.get(key).add(String(game.competitionType));
    });

    return types;
}

function isCompleteRoundRobin(table) {
    const played = table.map(row => Number(row.played) || 0);
    const rounds = table.length - 1;

    return rounds > 0 &&
        played.every(value => value === played[0]) &&
        played[0] > 0 &&
        played[0] % rounds === 0;
}

function isGroupStageTable(key, table) {
    return /riðil|riðl/i.test(key) || isCompleteRoundRobin(table);
}

const KNOCKOUT_PLAYOFF_NAME = /umspil|play-?off|útsláttar/i;

function isKnockoutPlayoffKey(key) {
    return KNOCKOUT_PLAYOFF_NAME.test(key);
}

// Reykjavíkurmót / Lengjubikar: the groups ("A riðill", "A deild Riðill 1",
// a whole division such as "B deild") are round robins with real tables;
// the "Úrslit" stages (semi-finals and final, e.g. "A deild Úrslit") are
// knockout ties. Checked against KSÍ's own standings: KSÍ publishes no
// table, or only a placeholder, for every Úrslit stage. Checked before the
// round-robin test, which a one-match final would otherwise pass.
function isKnockoutStageKey(key) {
    // A league's own "Úrslit" stage (2022: "4. deild karla - Úrslit", two-legged
    // knockout ties) – not a lettered final group such as "2. deild kvenna - A úrslit"
    if (LEAGUE_KNOCKOUT_FINALS.test(String(key || ""))) return true;
    const family = String(key || "").match(STANDINGS_FAMILY_KEY);
    return Boolean(family) && /úrslit/i.test(family[2]) && !/riðil|riðl/i.test(family[2]);
}

// 2022: "4. deild karla - Úrslit" (knockout) and "4. deild karla - umspil um
// sæti í 5. deild" (one two-legged tie, which would otherwise pass the
// round-robin test)
const LEAGUE_KNOCKOUT_FINALS = /^\d\. deild (?:karla|kvenna) [–-] Úrslit$/i;
const LEAGUE_PLAYOFF_STAGE = /^\d\. deild (?:karla|kvenna) [–-] umspil\b/i;

function isKnockoutCupTable(key, table, knownTypes = getKnownCompetitionTypes()) {
    if (!Array.isArray(table) || table.length === 0) return false;
    // Reykjavíkurmót / Lengjubikar: Úrslit is knockout, every other stage
    // (a group, or a whole division such as "B deild") is a real table,
    // also mid-way through – "Lengjubikar" itself must not read as a cup
    if (STANDINGS_FAMILY_KEY.test(String(key || ""))) return isKnockoutStageKey(key);
    if (LEAGUE_KNOCKOUT_FINALS.test(String(key || "")) || LEAGUE_PLAYOFF_STAGE.test(String(key || ""))) return true;
    if (isGroupStageTable(key, table)) return false;
    if (isKnockoutPlayoffKey(key)) return true;

    const pipe = key.lastIndexOf(" | ");
    const types = knownTypes.get(key) || (pipe > 0 ? knownTypes.get(key.slice(0, pipe)) : null);

    if (types && types.size) {
        return [...types].some(type => /^bikarkeppni/i.test(type));
    }

    const played = table.map(row => Number(row.played) || 0);

    if (Math.max(...played) - Math.min(...played) > 3) return true;

    return /bikar/i.test(key);
}

// The standings data without knockout cup tables (the file is untouched)
function getLeagueStandings(data) {
    if (!data) return data;

    const knownTypes = getKnownCompetitionTypes();

    return Object.fromEntries(
        Object.entries(data).filter(([key, table]) =>
            Array.isArray(table) && !isKnockoutCupTable(key, table, knownTypes)
        )
    );
}

// Split a key into its parent competition and sub-table, e.g.
// "Besta deild karla - Efri hluti" → ["Besta deild karla", "Efri hluti"]
function splitStandingsKey(key, keys) {
    const pipe = key.lastIndexOf(" | ");

    if (pipe > 0) {
        return [key.slice(0, pipe), key.slice(pipe + 3)];
    }

    const family = key.match(STANDINGS_FAMILY_KEY);

    if (family) {
        return [family[1], family[2]];
    }

    const dash = key.lastIndexOf(" - ");

    if (dash > 0 && getStandingsGroupId(key) !== "cups") {
        const base = key.slice(0, dash);

        if (keys.includes(base) || /deild/.test(base)) {
            return [base, key.slice(dash + 3)];
        }
    }

    return [key, null];
}

// Groups → parents → sub-tables, built from the keys in the data.
function buildStandingsGroups(data) {
    const leagues = getLeagueStandings(data);
    const keys = Object.keys(leagues || {}).filter(key => Array.isArray(leagues[key]));

    const groups = standingsGroupOrder.map(group => ({
        ...group,
        parents: new Map()
    }));

    keys.forEach(key => {
        const [base, part] = splitStandingsKey(key, keys);
        const group = groups.find(item => item.id === getStandingsGroupId(key));

        if (!group.parents.has(base)) {
            group.parents.set(base, {
                name: base,
                key: keys.includes(base) ? base : null,
                children: []
            });
        }

        if (part) {
            group.parents.get(base).children.push({ key, label: part });
        }
    });

    return groups
        .map(group => {
            const parents = [...group.parents.values()].sort((a, b) => {
                const ia = group.order.indexOf(a.name);
                const ib = group.order.indexOf(b.name);

                if (ia !== -1 || ib !== -1) {
                    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
                }

                return 0;
            });

            parents.forEach(parent =>
                parent.children.sort((a, b) => a.label.localeCompare(b.label, "is"))
            );

            return { ...group, parents };
        })
        .filter(group => group.parents.length > 0);
}

// Team → logo, from the same game data the cards use.
// Prefers the selected season, falls back to any season.
function getStandingsLogoMap(year) {
    const games = typeof allGames !== "undefined" && Array.isArray(allGames)
        ? allGames
        : [];

    const sameYear = new Map();
    const anyYear = new Map();

    games.forEach(game => {
        const inYear = gameSeason(game) === String(year);

        [[game.home, game.homeLogo], [game.away, game.awayLogo]].forEach(([team, logo]) => {
            if (!team || !logo) return;
            if (inYear && !sameYear.has(team)) sameYear.set(team, logo);
            if (!anyYear.has(team)) anyYear.set(team, logo);
        });
    });

    return team => sameYear.get(team) || anyYear.get(team) || null;
}

function standingsInitials(team = "") {
    return team
        .replace(/[^\p{L}\s/]/gu, "")
        .split(/[\s/]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase();
}

function standingsLogoHtml(team, logoFor) {
    const logo = logoFor(team);

    return `
        <span class="st-logo${logo ? "" : " is-initials"}" data-st-team="${standingsEscape(team)}" aria-hidden="true">
            ${logo
                ? `<img src="${standingsEscape(logo)}" alt="" loading="lazy">`
                : standingsInitials(teamDisplayName(team))}
        </span>
    `;
}

// When the full archive arrives, fill in any logos that were missing.
function fillStandingsLogos() {
    if (typeof loadArchives !== "function") return;

    loadArchives()
        .then(() => {
            const logoFor = getStandingsLogoMap(standingsState.year);

            document
                .querySelectorAll(".st-logo.is-initials[data-st-team]")
                .forEach(element => {
                    const logo = logoFor(element.dataset.stTeam);
                    if (!logo) return;

                    element.classList.remove("is-initials");
                    element.innerHTML = `<img src="${standingsEscape(logo)}" alt="" loading="lazy">`;
                });
        })
        .catch(() => {});
}

function formatGoalDifference(value) {
    const number = Number(value) || 0;
    return `${number > 0 ? "+" : ""}${number}`;
}


// ---------- markup ----------

function standingsSeasonPills() {
    return `
        <div class="st-seasons" role="group" aria-label="Tímabil">
            ${STANDINGS_SEASONS.map(year => `
                <button
                    type="button"
                    class="st-season${year === standingsState.year ? " is-active" : ""}"
                    data-st-season="${year}"
                    aria-pressed="${year === standingsState.year}"
                >${year}</button>
            `).join("")}
        </div>
    `;
}

function standingsCompetitionSelect(data) {
    const groups = buildStandingsGroups(data);

    const options = groups.map(group => `
        <optgroup label="${group.label}">
            ${group.parents.map(parent => [
                parent.key
                    ? `<option value="${standingsEscape(parent.key)}"${parent.key === standingsState.competition ? " selected" : ""}>${standingsEscape(parent.name)}</option>`
                    : "",
                ...parent.children.map(child => `
                    <option value="${standingsEscape(child.key)}"${child.key === standingsState.competition ? " selected" : ""}>${standingsEscape(parent.key ? `${parent.name} – ${child.label}` : `${parent.name} – ${child.label}`)}</option>
                `)
            ].join("")).join("")}
        </optgroup>
    `).join("");

    const current = data?.[standingsState.competition];
    const hasCurrent = Array.isArray(current) &&
        !isKnockoutCupTable(standingsState.competition, current);

    return `
        <label class="st-select">
            <span class="st-visually-hidden">Keppni</span>
            <select data-st-competition-select>
                ${hasCurrent ? "" : `<option value="" selected>Veldu keppni</option>`}
                ${options}
            </select>
        </label>
    `;
}

function standingsTableBody(data) {
    const key = standingsState.competition;
    const table = data && Array.isArray(data[key]) ? data[key] : null;

    if (!table) {
        return `
            <div class="st-empty">
                <strong>Engin stöðutafla</strong>
                <span>${standingsEscape(key || "Þessi keppni")} er ekki með stöðutöflu fyrir tímabilið ${standingsState.year}. Veldu aðra keppni hér að ofan.</span>
            </div>
        `;
    }

    // A card's cup link: say why there is no table rather than show one
    if (isKnockoutCupTable(key, table)) {
        return `
            <div class="st-empty">
                <strong>Útsláttarkeppni</strong>
                <span>${standingsEscape(key)} ${isKnockoutStageKey(key) ? "er úrslitakeppni" : isKnockoutPlayoffKey(key) ? "er umspil" : "er bikarkeppni"} með útsláttarfyrirkomulagi og því ekki með stöðutöflu. Veldu aðra keppni hér að ofan.</span>
            </div>
        `;
    }

    const rule = standingsRules[key];
    const logoFor = getStandingsLogoMap(standingsState.year);

    const rows = table.map(team => {
        const isHighlighted = standingsState.highlight.includes(team.team);

        const marker = rule?.markers.find(item =>
            item.positions.includes(team.position)
        );

        const markerClass = marker
            ? ` st-mark st-mark-${marker.type}`
            : "";

        return `
            <tr class="st-row${isHighlighted ? " is-highlight" : ""}${markerClass}">
                <td class="st-col-pos"><span class="st-pos">${team.position}</span></td>
                <td class="st-col-team">
                    <span class="st-team">
                        ${standingsLogoHtml(team.team, logoFor)}
                        <span class="st-team-name">${standingsEscape(teamDisplayName(team.team))}</span>
                        ${team.isLive ? `
                            <span class="st-live">
                                <span class="st-live-dot"></span>
                                Í GANGI
                            </span>
                        ` : ""}
                    </span>
                </td>
                <td class="st-num">${team.played}</td>
                <td class="st-num st-detail">${team.won ?? ""}</td>
                <td class="st-num st-detail">${team.drawn ?? ""}</td>
                <td class="st-num st-detail">${team.lost ?? ""}</td>
                <td class="st-num st-detail st-goals">${team.goalsFor ?? ""}:${team.goalsAgainst ?? ""}</td>
                <td class="st-num st-gd">${formatGoalDifference(team.goalDifference)}</td>
                <td class="st-num st-points">${team.points}</td>
            </tr>
        `;
    }).join("");

    const legend = rule?.legend
        ? `
            <div class="st-legend">
                ${rule.legend.map(item => `
                    <div class="st-legend-item">
                        <span class="st-legend-color st-mark-${item.type}"></span>
                        <span>${item.label}</span>
                    </div>
                `).join("")}
            </div>
        `
        : "";

    return `
        <div class="st-table-wrap">
            <table class="st-table">
                <thead>
                    <tr>
                        <th scope="col" class="st-col-pos"><abbr title="Sæti">#</abbr></th>
                        <th scope="col" class="st-col-team">Lið</th>
                        <th scope="col" class="st-num"><abbr title="Leikir">L</abbr></th>
                        <th scope="col" class="st-num st-detail"><abbr title="Unnir">U</abbr></th>
                        <th scope="col" class="st-num st-detail"><abbr title="Jafntefli">J</abbr></th>
                        <th scope="col" class="st-num st-detail"><abbr title="Töp">T</abbr></th>
                        <th scope="col" class="st-num st-detail st-goals">Mörk</th>
                        <th scope="col" class="st-num st-gd"><abbr title="Markamunur">+/-</abbr></th>
                        <th scope="col" class="st-num st-points">Stig</th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
        </div>
        ${legend}
        <p class="st-footnote">L = leikir · U = unnir · J = jafntefli · T = töp</p>
    `;
}

function standingsPanelHtml(data, error) {
    const title = standingsEscape(standingsState.competition || "Stöðutafla");

    const body = error
        ? `
            <div class="st-empty">
                <strong>Stöðutafla ekki aðgengileg</strong>
                <span>Stöðutöflur fyrir tímabilið ${standingsState.year} eru ekki aðgengilegar á vefnum.</span>
                ${standingsState.year !== STANDINGS_CURRENT_SEASON
                    ? `<button type="button" class="st-link-button" data-st-season="${STANDINGS_CURRENT_SEASON}">Sjá tímabilið ${STANDINGS_CURRENT_SEASON} <span class="v3-chevron is-inline is-right" aria-hidden="true"></span></button>`
                    : ""}
            </div>
        `
        : standingsTableBody(data);

    return `
        <header class="st-head" data-st-drag>
            <div class="st-grabber" aria-hidden="true"></div>

            <div class="st-head-row">
                <div class="st-head-text">
                    <div class="st-label">Staðan · Tímabil ${standingsState.year}</div>
                    <h2 class="st-title" id="st-title">${title}</h2>
                </div>

                <button
                    class="st-close"
                    type="button"
                    aria-label="Loka stöðutöflu"
                >×</button>
            </div>

            <div class="st-controls">
                ${standingsSeasonPills()}
                ${data && !error ? standingsCompetitionSelect(data) : ""}
            </div>
        </header>

        <div class="st-body">
            ${body}
        </div>
    `;
}


// ---------- open / close ----------

function getStandingsOverlay() {
    return document.querySelector(".standings-overlay:not(.is-closing)");
}

function syncStandingsBodyClasses() {
    document.body.classList.toggle("standings-open", Boolean(getStandingsOverlay()));
}

async function renderStandingsPanel() {
    let data = null;
    let error = null;

    try {
        data = await loadStandingsData(standingsState.year);
    } catch (loadError) {
        error = loadError;
    }

    if (standingsState.resolveCompetition && data) {
        standingsState.competition = resolveStandingsCompetition(data, standingsState.competition);
    }
    standingsState.resolveCompetition = false;

    // Remember a table the user can come back to during the visit
    if (!error && hasStandingsTable(data, standingsState.competition)) {
        saveStandingsMemory();
    }

    let overlay = getStandingsOverlay();

    if (!overlay) {
        overlay = document.createElement("div");
        overlay.innerHTML = `<section class="st-panel" role="dialog" aria-modal="true" aria-labelledby="st-title"></section>`;
        document.body.appendChild(overlay);
        standingsState.returnFocus = document.activeElement;
    }

    overlay.className = "standings-overlay st-overlay";

    const card = overlay.querySelector(".st-panel");
    card.className = `st-panel standings-card${!error ? " is-table" : ""}`;
    card.style.transform = "";
    card.innerHTML = standingsPanelHtml(data, error);
    card.querySelector(".st-body").scrollTop = 0;

    syncStandingsBodyClasses();

    if (!overlay.contains(document.activeElement)) {
        card.querySelector(".st-close")?.focus({ preventScroll: true });
    }

    if (!error) {
        fillStandingsLogos();
    }
}

function closeStandingsOverlay(selector) {
    const overlay = document.querySelector(`${selector}:not(.is-closing)`);

    if (!overlay) return;

    overlay.classList.add("is-closing");
    syncStandingsBodyClasses();

    const returnFocus = standingsState.returnFocus;
    standingsState.returnFocus = null;

    setTimeout(() => {
        overlay.remove();
        syncStandingsBodyClasses();
    }, 200);

    if (returnFocus && document.contains(returnFocus)) {
        returnFocus.focus?.({ preventScroll: true });
    }
}

function closeStandings() {
    closeStandingsOverlay(".standings-overlay");
}

// Former name, kept for callers (there is no separate list any more)
const closeStandingsMenu = closeStandings;

async function openStandings(competition, homeTeam, awayTeam, year) {
    await refreshStandingsSeasons();

    standingsState.year = String(year || STANDINGS_CURRENT_SEASON);
    standingsState.competition = normaliseStandingsKey(competition);
    standingsState.highlight = [homeTeam, awayTeam].filter(Boolean);

    await renderStandingsPanel();
}

// "Stöðutöflur" (header, phone icon, #stodutoflur): straight to a table –
// the last one shown during the visit, else Besta deild karla in the
// current season.
async function openStandingsView() {
    await refreshStandingsSeasons();

    const memory = readStandingsMemory();

    standingsState.year = STANDINGS_SEASONS.includes(memory.year)
        ? memory.year
        : STANDINGS_CURRENT_SEASON;
    standingsState.competition = memory.competition || STANDINGS_DEFAULT_COMPETITION;
    standingsState.highlight = [];
    standingsState.resolveCompetition = true;

    return renderStandingsPanel();
}

// Former name, kept for callers (js/app.js #stodutoflur)
const openStandingsMenu = openStandingsView;


// ---------- interaction ----------

document.addEventListener("click", event => {
    // Legacy entry point (top-controls row), the header's
    // "Stöðutöflur" link and the phone's standings icon
    if (event.target.closest("#standings-main-button, [data-open-standings]")) {
        openStandingsView();
        return;
    }

    const overlay = event.target.closest(".st-overlay");
    if (!overlay) return;

    if (event.target === overlay || event.target.closest(".st-close")) {
        closeStandings();
        return;
    }

    // Season: keep the competition when the season has it
    const season = event.target.closest("[data-st-season]");
    if (season) {
        standingsState.year = season.dataset.stSeason;
        standingsState.resolveCompetition = true;
        renderStandingsPanel();
    }
});

document.addEventListener("change", event => {
    const select = event.target.closest("[data-st-competition-select]");
    if (!select || !select.value) return;

    standingsState.competition = select.value;
    standingsState.highlight = [];
    renderStandingsPanel();
});

document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;

    const overlay = getStandingsOverlay();
    if (!overlay) return;

    closeStandings();
});

// Mobile: drag the sheet down by its header to close it.
let standingsDragStartY = null;
let standingsDragDelta = 0;

document.addEventListener("touchstart", event => {
    if (window.innerWidth > 767) return;

    const handle = event.target.closest(".st-overlay [data-st-drag]");
    if (!handle || event.target.closest("button, select")) return;

    standingsDragStartY = event.touches[0].clientY;
    standingsDragDelta = 0;
    handle.closest(".st-panel").style.transition = "none";
}, { passive: true });

document.addEventListener("touchmove", event => {
    if (standingsDragStartY === null) return;

    const panel = document.querySelector(".st-overlay:not(.is-closing) .st-panel");
    if (!panel) return;

    standingsDragDelta = Math.max(0, event.touches[0].clientY - standingsDragStartY);
    panel.style.transform = `translateY(${standingsDragDelta}px)`;
}, { passive: true });

document.addEventListener("touchend", () => {
    if (standingsDragStartY === null) return;

    const overlay = document.querySelector(".st-overlay:not(.is-closing)");
    const panel = overlay?.querySelector(".st-panel");

    standingsDragStartY = null;

    if (!panel) return;

    panel.style.transition = "";

    if (standingsDragDelta > 90) {
        closeStandings();
    } else {
        panel.style.transform = "";
    }
});
