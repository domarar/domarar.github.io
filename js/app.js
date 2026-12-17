"use strict";

// =====================================
// DOM ELEMENTS
// =====================================

const gamesContainer = document.querySelector("#games-container");
const dateTabs = document.querySelectorAll(".date-tab");
const searchInput = document.querySelector("#search-input");
const searchSuggestions =
    document.getElementById("search-suggestions");
const searchBackdrop =
    document.getElementById("search-backdrop");
const searchClear = document.querySelector("#search-clear");
const genderDropdown = document.getElementById("gender-dropdown");
const genderDropdownButton =
    document.getElementById("gender-dropdown-button");
const genderDropdownMenu =
    document.getElementById("gender-dropdown-menu");
const genderDropdownLabel =
    document.getElementById("gender-dropdown-label");
const genderDropdownOptions =
    document.querySelectorAll(".gender-dropdown-option");

// =====================================
// SEARCH PLACEHOLDER
// The full wording where it fits (desktop, tablet); on phones the
// longest variant that fits the field, so it is never cut off. The
// field's aria-label keeps the full wording. The font stays at 16px
// (iOS zooms into smaller inputs).
// =====================================

const SEARCH_PLACEHOLDERS = [
    "Leita að dómara, liði, keppni eða eftirlitsmanni…",
    "Dómari, lið, keppni eða eftirlitsmaður…",
    "Dómari, lið, keppni, eftirlitsmaður…",
    "Dómari, lið eða eftirlitsmaður…",
    "Dómari, lið, eftirlitsmaður…",
    "Dómari, lið, keppni…",
    "Dómari, lið…",
    "Leita…"
];

function fitSearchPlaceholder() {
    if (!searchInput) return;

    const style = getComputedStyle(searchInput, "::placeholder");
    const field = getComputedStyle(searchInput);
    const room = searchInput.clientWidth -
        parseFloat(field.paddingLeft) - parseFloat(field.paddingRight) - 2;

    if (!(room > 0)) return;

    const context = (fitSearchPlaceholder.canvas ||= document.createElement("canvas")).getContext("2d");
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

    const text = SEARCH_PLACEHOLDERS.find(item => context.measureText(item).width <= room) ||
        SEARCH_PLACEHOLDERS[SEARCH_PLACEHOLDERS.length - 1];

    if (searchInput.placeholder !== text) searchInput.placeholder = text;
}

fitSearchPlaceholder();
window.addEventListener("resize", fitSearchPlaceholder);
document.fonts?.ready.then(fitSearchPlaceholder);

// =====================================
// APP STATE
// =====================================

let upcomingGames = [];
let archiveGames = [];
let allGames = [];
let selectedDayOffset = 0;
let activeDayBeforeSearch = null;
let selectedGender = "all";



function getRefereeSuggestions(value) {
    const searchText = value
        .toLowerCase()
        .trim();

    if (searchText.length < 1) {
        return [];
    }

    const refereeNames = new Set();
    const teams = new Set();
    const competitions = new Set();

    allGames.forEach(game => {

        // REFEREES
        (game.officials || []).forEach(official => {
            const fullName = (official.name || "").trim();

            if (!fullName) {
                return;
            }

            const normalizedFullName = fullName.toLowerCase();

            const firstName = normalizedFullName
                .split(/\s+/)[0];

            const hasMultipleWords =
                searchText.includes(" ");

            const matches = hasMultipleWords
                ? normalizedFullName.startsWith(searchText)
                : firstName.startsWith(searchText);

            if (matches) {
                refereeNames.add(fullName);
            }
        });


        // TEAMS
        const home = (game.home || "").trim();
        const away = (game.away || "").trim();

        [home, away].forEach(team => {
            if (!team) {
                return;
            }

            const normalizedTeam = team.toLowerCase();

            if (normalizedTeam.startsWith(searchText)) {
                teams.add(team);
            }
        });


        // COMPETITIONS
        const competition = (game.competition || "").trim();

        if (competition) {
            const normalizedCompetition =
                competition.toLowerCase();

            if (normalizedCompetition.includes(searchText)) {
    competitions.add(competition);
}
        }
    });


    const refereeResults = Array.from(refereeNames)
        .sort((a, b) => a.localeCompare(b, "is"));

    const teamResults = Array.from(teams)
        .sort((a, b) => a.localeCompare(b, "is"));

    const competitionResults = Array.from(competitions)
    .sort((a, b) => {
        const yearA = a.match(/\b20\d{2}\b/);
        const yearB = b.match(/\b20\d{2}\b/);

        const numericYearA = yearA ? Number(yearA[0]) : 9999;
        const numericYearB = yearB ? Number(yearB[0]) : 9999;

        // Current/no-year competition first,
        // then newest seasons first
        if (numericYearA !== numericYearB) {
            return numericYearB - numericYearA;
        }

        return a.localeCompare(b, "is");
    });


    // Keep very short searches mainly referee-focused
    if (searchText.length === 1) {
        return refereeResults.slice(0, 5);
    }


    const exactTeams = teamResults.filter(
    team => team.toLowerCase() === searchText
);

const exactCompetitions = competitionResults.filter(
    competition => competition.toLowerCase() === searchText
);

const otherTeams = teamResults.filter(
    team => team.toLowerCase() !== searchText
);

const otherCompetitions = competitionResults.filter(
    competition => competition.toLowerCase() !== searchText
);

return [
    ...exactTeams,
    ...exactCompetitions,
    ...refereeResults,
    ...otherTeams,
    ...otherCompetitions
].slice(0, 8);
}

function isSmartSearchQuestion(value) {
    const searchText = (value || "")
        .toLowerCase()
        .trim();

    return (
        searchText.startsWith("hvenær ") ||
        searchText.startsWith("hvenar ")
    );
}

function parseSmartSearchQuestion(value) {
    const text = (value || "").trim();

    const match = text.match(
        /^hven[æa]r\s+dæmdi\s+(.+?)\s+síðast(?:\s+leik)?\s+hjá\s+(.+?)\??$/i
    );

    if (!match) {
        return null;
    }

    return {
        referee: match[1].trim(),
        team: match[2].trim()
    };
}

function findLatestRefereeTeamGame(refereeName, teamName) {
    const refereeSearch = refereeName.toLowerCase().trim();
    const teamSearch = teamName.toLowerCase().trim();
    const now = new Date();

    const matches = allGames
        .map(game => {
            const gameDate = new Date(game.date);

        if (gameDate > now) {
        return null;
        }
            const matchingOfficial = (game.officials || []).find(official => {
                const name = (official.name || "").toLowerCase().trim();
                const firstName = name.split(/\s+/)[0];

                if (refereeSearch.includes(" ")) {
                    return name.startsWith(refereeSearch);
                }

                return firstName === refereeSearch;
            });

            if (!matchingOfficial) {
                return null;
            }

            const home = (game.home || "").toLowerCase();
            const away = (game.away || "").toLowerCase();

            const teamMatches =
                home === teamSearch ||
                away === teamSearch;

            if (!teamMatches) {
                return null;
            }

            return {
                ...game,
                smartSearchOfficial: matchingOfficial
            };
        })
        .filter(Boolean);

    matches.sort((a, b) =>
        new Date(b.date) - new Date(a.date)
    );

    return matches[0] || null;
}
// =====================================
// ICELANDIC DATE NAMES
// =====================================

const icelandicWeekdaysShort = [
  "Sun",
  "Mán",
  "Þri",
  "Mið",
  "Fim",
  "Fös",
  "Lau"
];

const icelandicMonthsShort = [
  "jan",
  "feb",
  "mar",
  "apr",
  "maí",
  "jún",
  "júl",
  "ágú",
  "sep",
  "okt",
  "nóv",
  "des"
];


// =====================================
// DATE HELPERS
// =====================================

function getReykjavikDateParts(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Atlantic/Reykjavik",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);

  return {
    year: Number(
      parts.find(part => part.type === "year").value
    ),

    month: Number(
      parts.find(part => part.type === "month").value
    ),

    day: Number(
      parts.find(part => part.type === "day").value
    )
  };
}

function getDateForOffset(dayOffset) {
  const todayParts = getReykjavikDateParts(new Date());

  return new Date(
    Date.UTC(
      todayParts.year,
      todayParts.month - 1,
      todayParts.day + dayOffset
    )
  );
}

function getDateKey(date) {
  const parts = getReykjavikDateParts(date);

  return [
    parts.year,
    String(parts.month).padStart(2, "0"),
    String(parts.day).padStart(2, "0")
  ].join("-");
}

function getGameDateKey(dateString) {
  return getDateKey(new Date(dateString));
}

function formatTime(dateString) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Atlantic/Reykjavik",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(dateString));
}
function formatIcelandicDate(dateString) {
    const date = new Date(dateString);

    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Atlantic/Reykjavik",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(date);

    const year = Number(
        parts.find(part => part.type === "year").value
    );

    const month = Number(
        parts.find(part => part.type === "month").value
    );

    const day = Number(
        parts.find(part => part.type === "day").value
    );

    const localDate = new Date(
        Date.UTC(year, month - 1, day)
    );

    const weekdays = [
        "sun.",
        "mán.",
        "þri.",
        "mið.",
        "fim.",
        "fös.",
        "lau."
    ];

    const months = [
        "jan.",
        "feb.",
        "mar.",
        "apr.",
        "maí",
        "jún.",
        "júl.",
        "ágú.",
        "sep.",
        "okt.",
        "nóv.",
        "des."
    ];

    return `${weekdays[localDate.getUTCDay()]} ${day}. ${months[month - 1]}`;
}


// =====================================
// GENERAL HELPERS
// =====================================

// Drops KSÍ's "Íslandsmót KSÍ - " prefix and the season year, whichever the
// season: "Íslandsmót KSÍ - Besta deild karla 2027" -> "Besta deild karla",
// "2. deild kvenna 2026 - A úrslit" -> "2. deild kvenna - A úrslit".
// (Same rule as normaliseStandingsKey in standings.js.)
function cleanCompetitionName(name = "") {
  // "Reykjavíkurmót karla – A riðill" (js/competitions.js)
  const reykjavikurmot = reykjavikurmotDisplayName(name);
  if (reykjavikurmot) return reykjavikurmot;

  return String(canonicalCompetitionName(name) || "")
    .replace("Íslandsmót KSÍ - ", "")
    .replace(/\s20\d{2}(?=\s[-|]|\s*$)/, "")
    .trim();
}

// Match reports (Leikskýrsla) are published from this season onwards.
// A historical fact, not a yearly setting.
const FIRST_MATCH_REPORT_SEASON = 2022;

// The current season: the default season of the loaded data (fixtures +
// archive) – the newest with Íslandsmót league matches (js/competitions.js).
// A newer season that has only started (Reykjavíkurmót 2027 in December
// 2026) is selectable but not the default.
function getCurrentSeasonYear() {
  const seasons = allGames.map(gameSeason).filter(Boolean);
  return Number(defaultSeason(seasons, allGames)) || new Date().getFullYear();
}

function createSearchYearSection(year, games, open) {
  return `
        <section class="search-timeline-section${open ? " search-collapsible-section" : ""}">

            <button
                class="search-year-toggle${open ? " is-open" : ""}"
                type="button"
                data-search-year-toggle="${year}"
                aria-expanded="${open}"
            >
                <span class="search-year-label">
                    ${year}
                    <span class="search-year-count">
                        ${games.length}
                    </span>
                </span>

                <span class="search-year-chevron" aria-hidden="true"></span>
            </button>

            <div
                class="search-year-games"
                data-search-year="${year}"${open ? "" : `
                style="display: none;"`}
            >
                ${games
                    .map(createGameCard)
                    .join("")}
            </div>

        </section>
    `;
}

function getTeamInitial(teamName) {
  return teamName?.trim().charAt(0).toUpperCase() || "?";
}

function createTeamLogo(logoUrl, teamName) {
  if (logoUrl) {
    return `
      <img
        src="${logoUrl}"
        alt="${teamName} merki"
        loading="lazy"
      >
    `;
  }

  return getTeamInitial(teamName);
}


// =====================================
// DATE TAB LABELS
// =====================================

function updateDateTabs() {
  dateTabs.forEach((tab, index) => {
    const dayOffset = index - 2;
    const tabDate = getDateForOffset(dayOffset);

    const day = tabDate.getUTCDate();
    const month = tabDate.getUTCMonth();
    const weekday = tabDate.getUTCDay();

    const titleElement = tab.querySelector("strong");
    const dateElement = tab.querySelector("span");

    if (dayOffset === -1) {
    titleElement.textContent = "Í gær";
} else if (dayOffset === 0) {
    titleElement.textContent = "Í dag";
} else if (dayOffset === 1) {
    titleElement.textContent = "Á morgun";
} else {
    titleElement.textContent =
        icelandicWeekdaysShort[weekday];
}

    dateElement.textContent =
      `${day}. ${icelandicMonthsShort[month]}`;
  });
}


// =====================================
// OFFICIAL ROWS
// =====================================

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createOfficialRows(officials = [], game = null) {
  if (officials.length === 0) {
    // Upcoming: KSÍ publishes the team roughly a day ahead.
    // Past: nothing was ever recorded for this match.
    const isPast = game?.date && new Date(game.date) < new Date();

    return `
      <div class="official-row official-row-pending${isPast ? " is-past" : ""}">
        <svg class="official-pending-icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="1.6"/>
          <path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
        <div class="official-pending-text">
          <div class="official-pending-title">
            ${isPast ? "Dómarateymi ekki skráð" : "Dómarateymi ekki birt"}
          </div>
          <div class="official-name">
            ${
              isPast
                ? "Engar upplýsingar um dómara eru skráðar hjá KSÍ fyrir þennan leik."
                : "Nöfn dómara eru birt af KSÍ um 24 klukkustundum fyrir leik."
            }
          </div>
        </div>
      </div>
    `;
  }

  // Every official is always listed with their role.
  // A click on a name opens the official's full match history; hover,
  // keyboard focus or a tap shows the action menu (js/official-menu.js).
  // No title attribute: a browser tooltip would cover the menu.
  return officials
    .map(official => {
      const name = official.name || "";
      const role = official.role || "";
      const roleKey = role.trim().toLowerCase();
      const isReferee = roleKey === "dómari" || roleKey === "referee";

      return `
        <div class="official-row${isReferee ? " is-referee" : ""}${getRoleAbbreviation(role) ? "" : " has-long-role"}">

          <div class="official-role">${formatRoleLabel(role)}</div>

          ${
            name
              ? `<button
                    type="button"
                    class="official-name official-link"
                    data-search-term="${escapeHtml(name)}"
                    data-official-role="${escapeHtml(role)}"
                    aria-haspopup="menu"
                    aria-expanded="false"
                 >${escapeHtml(name)}</button>`
              : `<div class="official-name"></div>`
          }

        </div>
      `;
    })
    .join("");
}



// Short role labels for phones. The full role stays in the markup
// (visually hidden on phones) so screen readers always read it.
const ROLE_ABBREVIATIONS = {
  "dómari": "Dómari",
  "referee": "Dómari",
  "aðstoðardómari 1": "AD1",
  "assistant referee 1": "AD1",
  "aðstoðardómari 2": "AD2",
  "assistant referee 2": "AD2",
  "fjórði dómari": "4D",
  "fourth official": "4D",
  "dómaraeftirlitsmaður": "EM",
  "referee observer": "EM",
};

function getRoleAbbreviation(role = "") {
  return ROLE_ABBREVIATIONS[role.trim().toLowerCase()] || "";
}


// Long compound roles ("Dómaraeftirlitsmaður") may break after "Dómara"
// on narrow cards. <wbr> adds no text, so the role reads the same.
// Phones show the short label; roles without one keep the full text.
function formatRoleLabel(role) {
  const full = escapeHtml(role).replace(/^(Dómara)(?=\S{8,})/, "$1<wbr>");
  const short = getRoleAbbreviation(role);

  if (!short) {
    return `<span class="role-full">${full}</span>`;
  }

  return `<span class="role-full">${full}</span><span class="role-short" aria-hidden="true">${short}</span>`;
}

// Same as production: fill in a missing score (and a penalty shoot-out
// result) from the match report, written into the card's centre column.
async function updateGameCardResultsFromReports() {
    const buttons = document.querySelectorAll(".match-report-button");


    await Promise.all(
        [...buttons].map(async button => {
            const card = button.closest(".fixture-card");
            const versus = card?.querySelector(".versus");
            const resultText = card?.querySelector(".fixture-result-text");


            if (!card || !versus || !resultText) return;

            const currentText = resultText.textContent.trim();

            const scoreMatch = currentText.match(
                /^(\d+)\s*-\s*(\d+)$/
            );

            // No score in the feed: the card shows the comparison button
            // ("VS" in production) until the report's result fills it in.
            const scoreMissing =
                currentText === "VS" ||
                Boolean(resultText.querySelector(".vs-button"));

            const scoreTied =
                scoreMatch &&
                Number(scoreMatch[1]) === Number(scoreMatch[2]);

            // We only need the report if:
            // 1. the normal score is missing
            // 2. OR the game is tied and might have gone to penalties
            if (!scoreMissing && !scoreTied) {
                return;
            }

            const matchId = button.dataset.matchId;


            try {
                const response = await fetch(
                    `data/match-reports/${matchId}.json`
                );

                if (!response.ok) return;

                const report = await response.json();


                const homeScore =
                    report.homeTeamResult?.current;

                const awayScore =
                    report.awayTeamResult?.current;

                if (
                    homeScore === null ||
                    homeScore === undefined ||
                    awayScore === null ||
                    awayScore === undefined
                ) {
                    return;
                }

                const events = report.events || [];

                const penaltyEvents = events.filter(
                    event =>
                        event.matchPhase?.fcdName === "PEN"
                );

                const homePenaltyScore =
                    penaltyEvents.filter(
                        event =>
                            event.homeTeam &&
                            event.eventType?.fcdName ===
                                "PENALTY_GOAL"
                    ).length;

                const awayPenaltyScore =
                    penaltyEvents.filter(
                        event =>
                            !event.homeTeam &&
                            event.eventType?.fcdName ===
                                "PENALTY_GOAL"
                    ).length;

                const hasPenaltyShootout =
                    penaltyEvents.length > 0;

                versus.classList.add("score");
                versus.classList.remove("is-upcoming");

                resultText.innerHTML = `
                    <div>${homeScore} - ${awayScore}</div>

                    ${
                        hasPenaltyShootout
                            ? `
                                <div class="match-card-penalty-score">
                                    ${homePenaltyScore} - ${awayPenaltyScore} í vítum
                                </div>
                            `
                            : ""
                    }
                `;

            } catch (error) {
                console.warn(
                    `Could not update result for ${matchId}`,
                    error
                );
            }
        })
    );
}


// =====================================
// CREATE GAME CARD
//
// Same structure and information as the production card:
//   meta       – time · date · venue
//   competition row (opens standings)
//   teams      – home | score or VS + Leikskýrsla | away
//   officials  – one role–name row per official
// Styling: css/v3.css ("GAME CARD").
// =====================================


// Lets long club names break after "/" (e.g. "Kormákur/Hvöt")
// without changing the text itself.
function formatTeamName(name = "") {
  return escapeHtml(name).replace(/\//g, "/<wbr>");
}

function createGameCard(game) {
const time = formatTime(game.date);
const date = formatIcelandicDate(game.date);
const hasScore =
    game.homeScore !== null &&
    game.homeScore !== undefined &&
    game.awayScore !== null &&
    game.awayScore !== undefined;

// Upcoming matches: "Samanburður →" opens the team comparison. It keeps the
// vs-button class and data attributes, so vs-card.js opens it unchanged.
const centerText = hasScore
    ? `${game.homeScore} - ${game.awayScore}`
    : `
        <button
            class="vs-button vs-compare-button"
            type="button"
            aria-label="Samanburður: ${escapeHtml(game.home)} gegn ${escapeHtml(game.away)}"
            data-home="${game.home}"
            data-away="${game.away}"
            data-home-logo="${game.homeLogo || ""}"
            data-away-logo="${game.awayLogo || ""}"
            data-gender="${game.gender || ""}"
            data-competition="${game.competition || ""}"
        >Samanburður <span class="vs-compare-arrow" aria-hidden="true"></span></button>
      `;

// Same condition as production for when a match report exists.
const hasReport =
  Number(String(game.date || "").slice(0, 4)) >= FIRST_MATCH_REPORT_SEASON &&
  (
    game.status === "PLAYED" ||
    (game.homeScore != null && game.awayScore != null)
  );

const officials = game.officials || [];

  return `
    <article class="fixture-card${hasScore ? " is-played" : ""}${officials.length === 0 ? " has-no-officials" : ""}" data-officials="${officials.length}" data-game-key="${escapeHtml(String(game.id ?? `${game.date}|${game.home}|${game.away}`))}">
      <div class="fixture-inner">

      <div class="fixture-main">

        <div class="fixture-meta">

          <div class="fixture-meta-top">

            <div class="fixture-when">
              <div class="fixture-time">${time}</div>
              <div class="fixture-date">${date}</div>
            </div>

            <div class="fixture-venue">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="10" r="2.3" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>
              <span>${escapeHtml(game.facility || "Völlur óskráður")}</span>
            </div>

          </div>

          <div class="fixture-competition-row">
            <span class="fixture-competition-line"></span>

            <button
              class="fixture-competition standings-trigger"
              type="button"
              title="Opna stöðutöflu"
              onclick="openStandings(
                '${cleanCompetitionName(game.competition).replace(/'/g, "\\'")}',
                '${game.home.replace(/'/g, "\\'")}',
                '${game.away.replace(/'/g, "\\'")}',
                '${gameSeason(game)}'
              )"
            >
              <span class="standings-trigger-dot"></span>
              <span class="standings-trigger-text">${cleanCompetitionName(game.competition)}</span>
              <span class="standings-trigger-chevron" aria-hidden="true"></span>
            </button>

            <span class="fixture-competition-line"></span>
          </div>

        </div>

        <div class="teams">

          <div class="team team-home">
            <div class="team-logo">
              ${createTeamLogo(game.homeLogo, game.home)}
            </div>
            <div class="team-name" title="${escapeHtml(game.home)}">${formatTeamName(game.home)}</div>
          </div>

          <div class="versus ${hasScore ? "score" : "is-upcoming"} ${game.status === "PLAYED" ? "has-report" : ""}">
            <span class="fixture-result-text">${centerText}</span>

            ${
              hasReport
                ? `<button
                      class="match-report-button"
                      type="button"
                      data-match-id="${game.id}"
                   >Leikskýrsla <span class="match-report-arrow" aria-hidden="true"></span></button>`
                : ""
            }
          </div>

          <div class="team team-away">
            <div class="team-logo">
              ${createTeamLogo(game.awayLogo, game.away)}
            </div>
            <div class="team-name" title="${escapeHtml(game.away)}">${formatTeamName(game.away)}</div>
          </div>

        </div>

      </div>

      <div class="officials">
        <div class="officials-title">Dómarateymi</div>
        ${createOfficialRows(officials, game)}
      </div>

      </div>
    </article>
  `;
}


// =====================================
// GROUP AND DISPLAY GAMES
// =====================================
function renderGamesForSelectedDay(forcedGame = null) {
    const selectedDate = getDateForOffset(selectedDayOffset);
    const selectedDateKey = getDateKey(selectedDate);
const search = searchInput.value
    .toLowerCase()
    .trim();

// Search results span every season, so the day selector does not apply.
// Mobile hides the fixed date bar while this class is set (css/v3.css).
document.body.classList.toggle("is-searching", Boolean(search) && !forcedGame);

let gamesForDay = forcedGame
    ? [forcedGame]
    : allGames
    .filter(game => {

        if (search) {
            return true;
        }

        return getGameDateKey(game.date) === selectedDateKey;
    })

    .filter(game => {

        if (!search) {
            return true;
        }

        const officials = (game.officials || [])
            .map(official =>
                (official.name || "").toLowerCase()
            )
            .join(" ");

        const home = (game.home || "").toLowerCase();
const away = (game.away || "").toLowerCase();

if (search.length < 3) {
    return (
        home === search ||
        away === search ||
        officials
            .split(" ")
            .some(namePart => namePart === search)
    );
}

return (
    home.includes(search) ||
    away.includes(search) ||
    (game.competition || "").toLowerCase().includes(search) ||
    (game.facility || "").toLowerCase().includes(search) ||
    officials.includes(search)
);
    })
    .sort((firstGame, secondGame) => {
    const firstDate = new Date(firstGame.date);
    const secondDate = new Date(secondGame.date);

    if (!search) {
        return firstDate - secondDate;
    }

    const now = new Date();

    const firstIsUpcoming = firstDate >= now;
    const secondIsUpcoming = secondDate >= now;

    if (firstIsUpcoming && !secondIsUpcoming) {
        return -1;
    }

    if (!firstIsUpcoming && secondIsUpcoming) {
        return 1;
    }

    if (firstIsUpcoming && secondIsUpcoming) {
        return firstDate - secondDate;
    }

    return secondDate - firstDate;
});

// -----------------------------------------
// FILTERS ("Allir leikir": gender, competition)
// The same filter for the day view and the search results: in a
// search it works on every matching game (all seasons), so the
// counts, Næstu leikir and the season groups follow it.
// -----------------------------------------
const isDayView = !search && !forcedGame;
const isSearchView = Boolean(search) && !forcedGame;

// What the filter counts: the search matches, else the selected day
searchFilterGames = isSearchView ? gamesForDay : null;

if (!forcedGame && selectedGender !== "all") {
    gamesForDay = gamesForDay.filter(game => game.gender === selectedGender);
}

if (isDayView || isSearchView) {
    const competitionCounts = new Map();

    gamesForDay.forEach(game => {
        const name = filterCompetitionName(game);
        competitionCounts.set(name, (competitionCounts.get(name) || 0) + 1);
    });

    // A chosen competition stays active across days (it is cleared
    // explicitly), so keep it visible even when it has no games today.
    if (
        selectedCompetition !== "all" &&
        !competitionCounts.has(selectedCompetition)
    ) {
        competitionCounts.set(selectedCompetition, 0);
    }

    if (isDayView) renderCompetitionFilter(competitionCounts, gamesForDay.length);
    else renderCompetitionFilter(new Map(), 0);
    dayFilterCompetitions = competitionCounts;

    if (selectedCompetition !== "all") {
        gamesForDay = gamesForDay.filter(game =>
            gameInFilterCompetition(game, selectedCompetition)
        );
    }
} else {
    renderCompetitionFilter(new Map(), 0);
    dayFilterCompetitions = null;
}

 if (gamesForDay.length === 0) {
    gamesContainer.innerHTML = search
        ? (searchFilterGames?.length
            // Matches exist, the filter hides them: keep the filter to clear it
            ? createSearchHeader(0) + `
                <p class="loading-message">
                    Engir leikir í leitarniðurstöðunum passa við síuna.
                </p>
            `
            : `
            <p class="loading-message">
                Engar niðurstöður fundust.
            </p>
        `)
        : createDayHeader(selectedDate, 0) +
          createEmptyDayState(selectedDateKey);

    return;
}
if (search) {
    const now = new Date();
    const upcomingSearchGames = gamesForDay
    .filter(game => new Date(game.date) >= now)
    .sort((firstGame, secondGame) => {
        return new Date(firstGame.date) - new Date(secondGame.date);
    });

    // Past matches grouped by season, newest first. No season is
    // hard-coded: a new season gets its own section automatically.
    const pastSearchGamesByYear = new Map();

    gamesForDay
        .filter(game => new Date(game.date) < now)
        .forEach(game => {
            // KSÍ's season (a December match can open the next season)
            const year = Number(gameSeason(game));

            if (!pastSearchGamesByYear.has(year)) {
                pastSearchGamesByYear.set(year, []);
            }

            pastSearchGamesByYear.get(year).push(game);
        });

    pastSearchGamesByYear.forEach(games =>
        games.sort((firstGame, secondGame) =>
            new Date(secondGame.date) - new Date(firstGame.date)
        )
    );

    const searchYears = [...pastSearchGamesByYear.keys()]
        .sort((a, b) => b - a);

    // Any official in the match data (3.1), whatever their roles
    const matchedProfileName =
    typeof profilePersonName === "function"
        ? profilePersonName(search)
        : Object.keys(refereeProfiles).find(name =>
            name.toLowerCase() === search.toLowerCase()
        );

const matchedProfile = matchedProfileName
    ? (refereeProfiles[matchedProfileName] || {})
    : null;

const profileSection = matchedProfile
    ? `
        <section class="referee-profile-entry">
            <button
    type="button"
    class="referee-profile-button"
    data-referee-profile="${matchedProfileName}"
>
    ${matchedProfile.image
        ? `<img class="referee-profile-button-image" src="${matchedProfile.image}" alt="${matchedProfileName}">`
        : `<span class="referee-profile-button-image is-initials" aria-hidden="true">${escapeHtml(profileInitials(matchedProfileName))}</span>`}

    <span class="referee-profile-button-text">
        <span class="referee-profile-button-name">
            ${matchedProfileName}
        </span>

        <span class="referee-profile-button-subtitle">
            Leikir og tölfræði
        </span>
    </span>
    <span class="referee-profile-button-chevron" aria-hidden="true"></span>
</button>
        </section>
    `
    : "";
    const upcomingSection = upcomingSearchGames.length
        ? `
            <section class="search-timeline-section">

                <h2 class="search-section-title">
                    Næstu leikir
                </h2>

                ${upcomingSearchGames
                    .slice(0, 2)
                    .map(createGameCard)
                    .join("")}

                ${
    upcomingSearchGames.length > 2
        ? `
            <button class="show-more-search-games">
               Fleiri leikir framundan <span class="v3-chevron is-inline" aria-hidden="true"></span>
            </button>

            <div class="more-search-games" style="display: none;">
                ${upcomingSearchGames
                    .slice(2)
                    .map(createGameCard)
                    .join("")}
            </div>
        `
        : ""
}

            </section>
        `
        : "";

    // The current season (and a newer one that has started) start open,
    // earlier seasons start collapsed.
    const currentSeason = getCurrentSeasonYear();

    const yearSections = searchYears
        .map(year => createSearchYearSection(
            year,
            pastSearchGamesByYear.get(year),
            year >= currentSeason
        ))
        .join("");

    gamesContainer.innerHTML =
    createSearchHeader(gamesForDay.length) +
    profileSection +
    upcomingSection +
    yearSections;
    
    
    updateGameCardResultsFromReports();

    const showMoreButton =
    gamesContainer.querySelector(".show-more-search-games");

    const moreSearchGames =
    gamesContainer.querySelector(".more-search-games");

    if (showMoreButton && moreSearchGames) {
        showMoreButton.addEventListener("click", () => {
            const isHidden =
            moreSearchGames.style.display === "none";

        moreSearchGames.style.display =
            isHidden ? "block" : "none";

        showMoreButton.innerHTML =
            isHidden
                ? 'Fela leiki <span class="v3-chevron is-inline is-up" aria-hidden="true"></span>'
                : 'Sýna fleiri leiki framundan <span class="v3-chevron is-inline" aria-hidden="true"></span>';
    });
}
    const searchYearToggles =
    gamesContainer.querySelectorAll("[data-search-year-toggle]");

searchYearToggles.forEach(toggle => {
    toggle.addEventListener("click", () => {
        const year = toggle.dataset.searchYearToggle;

        const games =
            gamesContainer.querySelector(
                `[data-search-year="${year}"]`
            );

        if (!games) return;

        const isOpen =
            toggle.getAttribute("aria-expanded") === "true";

        games.style.display =
            isOpen ? "none" : "block";

        toggle.setAttribute(
            "aria-expanded",
            isOpen ? "false" : "true"
        );

        toggle.classList.toggle("is-open", !isOpen);

    });
});


const profileButton =
    gamesContainer.querySelector(".referee-profile-button");

if (profileButton) {
    profileButton.addEventListener("click", () => {
        const refereeName =
            profileButton.dataset.refereeProfile;

        HomeNav.profile(refereeName, profileButton);
    });
}

return;

}
  const competitionGroups = {};

  gamesForDay.forEach(game => {
    const competition =
      cleanCompetitionName(game.competition);

    if (!competitionGroups[competition]) {
      competitionGroups[competition] = [];
    }

    competitionGroups[competition].push(game);
  });
const sortedCompetitionEntries = Object.entries(
    competitionGroups
).sort(([firstCompetition], [secondCompetition]) => {
    const firstIndex = competitionOrder.indexOf(
        firstCompetition
    );

    const secondIndex = competitionOrder.indexOf(
        secondCompetition
    );

    const firstPriority =
        firstIndex === -1
            ? competitionOrder.length
            : firstIndex;

    const secondPriority =
        secondIndex === -1
            ? competitionOrder.length
            : secondIndex;

    if (firstPriority !== secondPriority) {
        return firstPriority - secondPriority;
    }

    return firstCompetition.localeCompare(
        secondCompetition,
        "is"
    );
});
  gamesContainer.innerHTML =
    createDayHeader(selectedDate, gamesForDay.length) +
    sortedCompetitionEntries
    .map(
      ([competition, games]) => `
        <section class="competition-group" data-competition="${escapeHtml(competition)}">

          ${games.map(createGameCard).join("")}

        </section>
      `
    )
    .join("");
updateGameCardResultsFromReports();
}


// =====================================
// DAY HEADER, EMPTY DAY AND COMPETITION FILTER
// =====================================

const competitionOrder = [
    "Besta deild karla",
    "Lengjudeild karla",
    "Besta deild kvenna",
    "2. deild karla",
    "3. deild karla",
    "4. deild karla",
    "Gatorade bikarinn - Bikarkeppni neðri deilda",
    "Lengjudeild kvenna"
];

function getCompetitionPriority(name) {
    const index = competitionOrder.indexOf(name);
    return index === -1 ? competitionOrder.length : index;
}

function formatGameCount(count) {
    const word =
        count % 10 === 1 && count % 100 !== 11
            ? "leikur"
            : "leikir";

    return `${count} ${word}`;
}

function getSelectedDayLabel() {
    const tab = dateTabs[selectedDayOffset + 2];
    if (tab) return tab.querySelector("strong")?.textContent.trim() || "";

    // A day outside the five tabs (opened from Næstu leikir): its weekday
    return icelandicWeekdaysShort[getDateForOffset(selectedDayOffset).getUTCDay()] || "";
}

// "lau. 12. des." → "Laugardagur 12. des." (phone day heading)
const FULL_WEEKDAYS = {
    "sun.": "Sunnudagur",
    "mán.": "Mánudagur",
    "þri.": "Þriðjudagur",
    "mið.": "Miðvikudagur",
    "fim.": "Fimmtudagur",
    "fös.": "Föstudagur",
    "lau.": "Laugardagur"
};

function formatIcelandicDateLong(dateString) {
    const short = formatIcelandicDate(dateString);
    const space = short.indexOf(" ");
    const weekday = FULL_WEEKDAYS[short.slice(0, space)];

    return weekday ? `${weekday}${short.slice(space)}` : short;
}

// Desktop: "Í dag  lau. 12. des. ……… 23 leikir" on one line.
// Phones: two centred lines – the day label, then "Laugardagur 12. des. ·
// 23 leikir" (.day-subline). Each layout hides the other's parts, so
// screen readers hear the date and count once.
function createDayHeader(selectedDate, count) {
    const iso = selectedDate.toISOString();

    return `
        <div class="day-header">
            <h2 class="day-title">
                <span class="day-title-label">${getSelectedDayLabel()}</span>
                <span class="day-title-date">${formatIcelandicDate(iso)}</span>
            </h2>
            <span class="day-count">${formatGameCount(count)}</span>
            <p class="day-subline">${formatIcelandicDateLong(iso)} · ${formatGameCount(count)}</p>
            ${createDayFilter()}
        </div>
    `;
}

// =====================================
// DESKTOP DAY FILTER ("Allir leikir")
// One dropdown on the right of the day heading replaces the gender
// dropdown and competition chips on desktop. It sets the same
// selectedGender / selectedCompetition state as the mobile filter sheet.
// Hidden on phones (css/v3.css), where the filter sheet is used.
// =====================================

// Competitions on the selected day – or in the search results – after
// the gender filter, with counts. Set by renderGamesForSelectedDay; null
// when no filter applies (a single forced match).
let dayFilterCompetitions = null;

// Every game matching the current search (before the filters), across
// all seasons; null outside a search. Set by renderGamesForSelectedDay.
let searchFilterGames = null;

// The games the filter (dropdown and phone sheet) counts and offers
function getFilterScopeGames() {
    return searchFilterGames || getSelectedDayGames();
}

// A game's competition in the filter. The day view lists each stage
// as KSÍ names it ("Besta deild karla - Efri hluti"); search results
// span many seasons, so there every stage is one competition, as on
// the referee profiles ("Besta deild karla", "Mjólkurbikar karla",
// "Reykjavíkurmót karla").
function filterCompetitionName(game) {
    return searchFilterGames && typeof profileCompetitionName === "function"
        ? profileCompetitionName(game.competition)
        : cleanCompetitionName(game.competition);
}

function gameInFilterCompetition(game, competition) {
    return competition === "all" ||
        filterCompetitionName(game) === competition ||
        // a stage chosen in the day view, kept into a search
        cleanCompetitionName(game.competition) === competition;
}

// Search results: the day heading's row, with the same filter on the right
function createSearchHeader(count) {
    return `
        <div class="day-header search-results-header">
            <h2 class="day-title">
                <span class="day-title-label">Leitarniðurstöður</span>
            </h2>
            <span class="day-count">${formatGameCount(count)}</span>
            <p class="day-subline">${formatGameCount(count)}</p>
            ${createDayFilter()}
        </div>
    `;
}

function getDayFilterLabel() {
    const gender = genderChoices.find(choice => choice.value === selectedGender);
    const parts = [];

    if (selectedGender !== "all" && gender) parts.push(gender.label);
    if (selectedCompetition !== "all") parts.push(selectedCompetition);

    return parts.length ? parts.join(" · ") : "Allir leikir";
}

function createDayFilter() {
    if (!dayFilterCompetitions) return "";

    const active = isFilterActive();

    // Nothing to filter on a day without games (unless a filter is on,
    // so it can still be cleared here).
    if (!active && getFilterScopeGames().length === 0) return "";

    const competitions = [...dayFilterCompetitions.keys()].sort((a, b) =>
        getCompetitionPriority(a) - getCompetitionPriority(b) ||
        a.localeCompare(b, "is")
    );

    const option = (attrs, label, count, checked) => `
        <button type="button" class="day-filter-option${checked ? " is-selected" : ""}"
                role="menuitemradio" aria-checked="${checked}" ${attrs}>
            <span class="day-filter-check" aria-hidden="true"></span>
            <span class="day-filter-option-label">${escapeHtml(label)}</span>
            <span class="day-filter-option-count">${count}</span>
        </button>
    `;

    const genderOptions = [
        { value: "Male", label: "Karlar" },
        { value: "Female", label: "Konur" }
    ]
        .map(choice => option(
            `data-day-filter-gender="${choice.value}"`,
            choice.label,
            countGamesFor(choice.value, selectedCompetition),
            selectedGender === choice.value
        ))
        .join("");

    const competitionOptions = competitions
        .map(name => option(
            `data-day-filter-competition="${escapeHtml(name)}"`,
            name,
            dayFilterCompetitions.get(name),
            selectedCompetition === name
        ))
        .join("");

    const label = getDayFilterLabel();

    return `
        <div class="day-filter${active ? " is-active" : ""}">
            <button type="button" class="day-filter-button"
                    aria-haspopup="menu" aria-expanded="false"
                    aria-controls="day-filter-menu"
                    aria-label="${active ? `Sía: ${escapeHtml(label)}` : "Sía leiki: Allir leikir"}">
                <svg class="day-filter-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                    <path d="M2.5 4h11M4.5 8h7M6.5 12h3" />
                </svg>
                <span class="day-filter-label">${escapeHtml(label)}</span>
                <span class="day-filter-arrow" aria-hidden="true"></span>
            </button>
            ${active
                ? `<button type="button" class="day-filter-clear" data-day-filter-reset
                           aria-label="Hreinsa síu og sýna alla leiki" title="Sýna alla leiki">
                       <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
                   </button>`
                : ""}
            <div class="day-filter-menu" id="day-filter-menu" role="menu" aria-label="Sía leiki" hidden>
                ${option("data-day-filter-reset", "Allir leikir", countGamesFor("all", "all"), !active)}
                <p class="day-filter-heading">Kyn</p>
                ${genderOptions}
                ${competitions.length
                    ? `<p class="day-filter-heading">${searchFilterGames ? "Keppnir" : "Keppnir dagsins"}${selectedGender === "all" ? "" : ` · ${selectedGender === "Male" ? "karlar" : "konur"}`}</p>
                       <div class="day-filter-competitions">${competitionOptions}</div>`
                    : ""}
            </div>
        </div>
    `;
}

function setDayFilterOpen(filter, open) {
    const button = filter.querySelector(".day-filter-button");
    const menu = filter.querySelector(".day-filter-menu");

    filter.classList.toggle("open", open);
    menu.hidden = !open;
    button.setAttribute("aria-expanded", String(open));

    if (open) {
        (menu.querySelector(".is-selected") || menu.querySelector(".day-filter-option"))?.focus();
    }
}

function closeDayFilters(except = null) {
    document.querySelectorAll(".day-filter.open").forEach(filter => {
        if (filter !== except) setDayFilterOpen(filter, false);
    });
}

function applyDayFilter() {
    syncGenderDropdown();
    renderGamesForSelectedDay();

    // Keep keyboard focus on the (re-rendered) trigger.
    document.querySelector("#games-container .day-filter-button")?.focus();
}

document.addEventListener("click", event => {
    const filter = event.target.closest(".day-filter");

    if (!filter) {
        closeDayFilters();
        return;
    }

    if (event.target.closest(".day-filter-button")) {
        const open = !filter.classList.contains("open");
        closeDayFilters(filter);
        setDayFilterOpen(filter, open);
        return;
    }

    if (event.target.closest("[data-day-filter-reset]")) {
        selectedGender = "all";
        selectedCompetition = "all";
        applyDayFilter();
        return;
    }

    const genderOption = event.target.closest("[data-day-filter-gender]");

    if (genderOption) {
        const value = genderOption.dataset.dayFilterGender;
        // Choosing the active gender again turns it off.
        selectedGender = selectedGender === value ? "all" : value;
        applyDayFilter();
        return;
    }

    const competitionOption = event.target.closest("[data-day-filter-competition]");

    if (competitionOption) {
        const value = competitionOption.dataset.dayFilterCompetition;
        selectedCompetition = selectedCompetition === value ? "all" : value;
        applyDayFilter();
    }
});

document.addEventListener("keydown", event => {
    const filter = event.target.closest?.(".day-filter");

    if (!filter || !filter.classList.contains("open")) return;

    if (event.key === "Escape") {
        event.preventDefault();
        setDayFilterOpen(filter, false);
        filter.querySelector(".day-filter-button").focus();
        return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();

        const options = [...filter.querySelectorAll(".day-filter-option")];
        const index = options.indexOf(document.activeElement);
        const step = event.key === "ArrowDown" ? 1 : -1;
        const next = options[(index + step + options.length) % options.length];

        next?.focus();
    }
});

function createEmptyDayState(selectedDateKey) {
    const todayKey = getDateKey(getDateForOffset(0));

    // Only real fixtures from games.json are considered.
    const futureGames = upcomingGames
        .filter(game => getGameDateKey(game.date) >= todayKey)
        .sort((a, b) => new Date(a.date) - new Date(b.date));

    const nextGame = futureGames.find(
        game => getGameDateKey(game.date) > selectedDateKey
    );

    let nextGameAction = "";

    if (nextGame) {
        const nextKey = getGameDateKey(nextGame.date);
        const tabIndex = [-2, -1, 0, 1, 2].findIndex(
            offset => getDateKey(getDateForOffset(offset)) === nextKey
        );

        nextGameAction = tabIndex >= 0
            ? `<button type="button" class="empty-day-action is-primary" data-jump-tab="${tabIndex}">
                   Næstu leikir: ${formatIcelandicDate(nextGame.date)} <span class="v3-chevron is-inline is-right" aria-hidden="true"></span>
               </button>`
            : `<span class="empty-day-note">Næstu leikir: ${formatIcelandicDate(nextGame.date)}</span>`;
    }

    const filtered =
        selectedGender !== "all" || selectedCompetition !== "all";

    const message = futureGames.length === 0
        ? "Engir leikir eru skráðir hjá KSÍ næstu daga. Leitaðu að dómara, liði eða keppni til að skoða leiki fyrri tímabila."
        : filtered
            ? "Engir leikir passa við valda síu þennan dag."
            : "Engir leikir eru skráðir þennan dag.";

    return `
        <div class="empty-day">
            <svg class="empty-day-icon" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3.5" y="5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.5"/>
                <path d="M3.5 9.5h17M8 3v4M16 3v4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
            <h3 class="empty-day-title">Engir leikir á dagskrá</h3>
            <p class="empty-day-text">${message}</p>
            <div class="empty-day-actions">
                ${nextGameAction}
                <button type="button" class="empty-day-action" data-focus-search>
                    Leita í eldri leikjum
                </button>
            </div>
        </div>
    `;
}

let selectedCompetition = "all";

const competitionFilter =
    document.getElementById("competition-filter");

function renderCompetitionFilter(competitionCounts, totalCount) {
    if (!competitionFilter) return;

    updateFilterIndicator();

    if (competitionCounts.size < 2 && selectedCompetition === "all") {
        competitionFilter.hidden = true;
        competitionFilter.innerHTML = "";
        return;
    }

    const competitions = [...competitionCounts.keys()].sort((a, b) =>
        getCompetitionPriority(a) - getCompetitionPriority(b) ||
        a.localeCompare(b, "is")
    );

    const chip = (value, label, count) => `
        <button
            type="button"
            class="competition-chip${selectedCompetition === value ? " active" : ""}"
            data-competition-filter="${escapeHtml(value)}"
            aria-pressed="${selectedCompetition === value}"
        >
            <span>${escapeHtml(label)}</span>
            <span class="competition-chip-count">${count}</span>
        </button>
    `;

    competitionFilter.innerHTML =
        chip("all", "Allar keppnir", totalCount) +
        competitions
            .map(name => chip(name, name, competitionCounts.get(name)))
            .join("");

    competitionFilter.hidden = false;
}

competitionFilter?.addEventListener("click", event => {
    const chip = event.target.closest("[data-competition-filter]");

    if (!chip) return;

    selectedCompetition = chip.dataset.competitionFilter;
    renderGamesForSelectedDay();
});


// =====================================
// MOBILE FILTER SHEET
// Sets the same selectedGender / selectedCompetition state
// the desktop dropdown and chips use.
// =====================================

const filterToggle = document.getElementById("filter-toggle");
const filterSheet = document.getElementById("filter-sheet");
const filterSheetBackdrop =
    document.getElementById("filter-sheet-backdrop");

let draftGender = "all";
let draftCompetition = "all";
let filterSheetCloseTimer = null;

const genderChoices = [
    { value: "all", label: "Allir" },
    { value: "Male", label: "Karlar" },
    { value: "Female", label: "Konur" }
];

function isFilterActive() {
    return selectedGender !== "all" || selectedCompetition !== "all";
}

function updateFilterIndicator() {
    if (!filterToggle) return;

    const active = isFilterActive();

    filterToggle.classList.toggle("is-active", active);
    filterToggle.setAttribute(
        "aria-label",
        active ? "Sía leiki – sía er virk" : "Sía leiki"
    );
}

function syncGenderDropdown() {
    genderDropdownOptions.forEach(option => {
        option.classList.toggle(
            "active",
            option.dataset.gender === selectedGender
        );
    });

    const activeOption = [...genderDropdownOptions].find(
        option => option.dataset.gender === selectedGender
    );

    if (activeOption) {
        genderDropdownLabel.textContent = activeOption.textContent.trim();
    }
}

function getSelectedDayGames() {
    const dateKey = getDateKey(getDateForOffset(selectedDayOffset));

    return allGames.filter(game => getGameDateKey(game.date) === dateKey);
}

function getFilterSheetCompetitions() {
    // In a search: the competitions in the results (all seasons).
    // Otherwise the competitions in the current fixtures window
    // (games.json) plus anything on the selected day.
    const names = new Set(
        (searchFilterGames || [...upcomingGames, ...getSelectedDayGames()]).map(filterCompetitionName)
    );

    if (selectedCompetition !== "all") {
        names.add(selectedCompetition);
    }

    return [...names].sort((a, b) =>
        getCompetitionPriority(a) - getCompetitionPriority(b) ||
        a.localeCompare(b, "is")
    );
}

function countGamesFor(gender, competition) {
    return getFilterScopeGames()
        .filter(game => gender === "all" || game.gender === gender)
        .filter(game => gameInFilterCompetition(game, competition))
        .length;
}

function renderFilterSheet() {
    if (!filterSheet) return;

    const previousList = filterSheet.querySelector(".sheet-options");
    const previousScroll = previousList ? previousList.scrollTop : 0;

    const competitions = getFilterSheetCompetitions();
    const resultCount = countGamesFor(draftGender, draftCompetition);

    const competitionOption = (value, label) => {
        const count = countGamesFor(draftGender, value);
        const checked = draftCompetition === value;

        return `
            <button
                type="button"
                class="sheet-option${checked ? " is-checked" : ""}${count === 0 ? " is-empty" : ""}"
                role="radio"
                aria-checked="${checked}"
                data-draft-competition="${escapeHtml(value)}"
            >
                <span class="sheet-radio" aria-hidden="true"></span>
                <span class="sheet-option-label">${escapeHtml(label)}</span>
                <span class="sheet-option-count">${count}</span>
            </button>
        `;
    };

    filterSheet.innerHTML = `
        <div class="sheet-grabber" data-sheet-drag aria-hidden="true"></div>

        <header class="sheet-head" data-sheet-drag>
            <h2 class="sheet-title" id="filter-sheet-title">Sía leiki</h2>
            <button type="button" class="sheet-close" data-sheet-close aria-label="Loka síu">×</button>
        </header>

        <div class="sheet-body">

            <section class="sheet-section">
                <h3 class="sheet-section-title">Leikir</h3>
                <div class="sheet-segment" role="radiogroup" aria-label="Kyn">
                    ${genderChoices.map(choice => `
                        <button
                            type="button"
                            role="radio"
                            aria-checked="${draftGender === choice.value}"
                            class="${draftGender === choice.value ? "is-checked" : ""}"
                            data-draft-gender="${choice.value}"
                        >${choice.label}</button>
                    `).join("")}
                </div>
            </section>

            <section class="sheet-section">
                <h3 class="sheet-section-title">
                    Keppni
                    <span>${searchFilterGames
                        ? "Leitarniðurstöður"
                        : `${escapeHtml(getSelectedDayLabel())} · ${formatIcelandicDate(getDateForOffset(selectedDayOffset).toISOString())}`}</span>
                </h3>
                ${
                    competitions.length
                        ? `<div class="sheet-options" role="radiogroup" aria-label="Keppni">
                               ${competitionOption("all", "Allar keppnir")}
                               ${competitions.map(name => competitionOption(name, name)).join("")}
                           </div>`
                        : `<p class="sheet-empty">Engar keppnir eru skráðar hjá KSÍ næstu daga.</p>`
                }
            </section>

        </div>

        <footer class="sheet-actions">
            <button type="button" class="sheet-button" data-sheet-reset>Hreinsa</button>
            <button type="button" class="sheet-button is-primary" data-sheet-apply>
                Sýna leiki <span class="sheet-button-count">(${resultCount})</span>
            </button>
        </footer>
    `;

    const list = filterSheet.querySelector(".sheet-options");

    if (list) list.scrollTop = previousScroll;
}

function openFilterSheet() {
    if (!filterSheet || !filterSheetBackdrop) return;

    clearTimeout(filterSheetCloseTimer);

    draftGender = selectedGender;
    draftCompetition = selectedCompetition;

    renderFilterSheet();

    filterSheet.hidden = false;
    filterSheetBackdrop.hidden = false;
    document.body.classList.add("sheet-open");
    filterToggle?.setAttribute("aria-expanded", "true");

    requestAnimationFrame(() => {
        filterSheet.classList.add("is-open");
        filterSheetBackdrop.classList.add("is-open");
        filterSheet.querySelector(".sheet-segment .is-checked")?.focus({ preventScroll: true });
    });
}

function closeFilterSheet({ restoreFocus = true } = {}) {
    if (!filterSheet || filterSheet.hidden) return;

    filterSheet.classList.remove("is-open");
    filterSheetBackdrop.classList.remove("is-open");
    filterSheet.style.transform = "";
    document.body.classList.remove("sheet-open");
    filterToggle?.setAttribute("aria-expanded", "false");

    filterSheetCloseTimer = setTimeout(() => {
        filterSheet.hidden = true;
        filterSheetBackdrop.hidden = true;
    }, 240);

    if (restoreFocus) {
        filterToggle?.focus({ preventScroll: true });
    }
}

filterToggle?.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    openFilterSheet();
});

filterSheetBackdrop?.addEventListener("click", () => closeFilterSheet());

filterSheet?.addEventListener("click", event => {
    const genderButton = event.target.closest("[data-draft-gender]");

    if (genderButton) {
        draftGender = genderButton.dataset.draftGender;
        renderFilterSheet();
        filterSheet.querySelector(`[data-draft-gender="${draftGender}"]`)?.focus({ preventScroll: true });
        return;
    }

    const competitionButton = event.target.closest("[data-draft-competition]");

    if (competitionButton) {
        draftCompetition = competitionButton.dataset.draftCompetition;
        renderFilterSheet();
        return;
    }

    if (event.target.closest("[data-sheet-reset]")) {
        draftGender = "all";
        draftCompetition = "all";
        renderFilterSheet();
        return;
    }

    if (event.target.closest("[data-sheet-apply]")) {
        selectedGender = draftGender;
        selectedCompetition = draftCompetition;
        syncGenderDropdown();
        closeFilterSheet();
        renderGamesForSelectedDay();
        return;
    }

    if (event.target.closest("[data-sheet-close]")) {
        closeFilterSheet();
    }
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && filterSheet && !filterSheet.hidden) {
        closeFilterSheet();
    }
});

// Drag the sheet down by its handle/header to dismiss.
let sheetDragStartY = null;

filterSheet?.addEventListener("touchstart", event => {
    if (!event.target.closest("[data-sheet-drag]")) return;
    sheetDragStartY = event.touches[0].clientY;
    filterSheet.style.transition = "none";
}, { passive: true });

filterSheet?.addEventListener("touchmove", event => {
    if (sheetDragStartY === null) return;
    const deltaY = Math.max(0, event.touches[0].clientY - sheetDragStartY);
    filterSheet.style.transform = `translateY(${deltaY}px)`;
}, { passive: true });

filterSheet?.addEventListener("touchend", event => {
    if (sheetDragStartY === null) return;

    const deltaY = event.changedTouches[0].clientY - sheetDragStartY;

    sheetDragStartY = null;
    filterSheet.style.transition = "";
    filterSheet.style.transform = "";

    if (deltaY > 90) {
        closeFilterSheet();
    }
});


// =====================================
// SEARCH SHORTCUTS
// Referee names, sidebar shortcuts and empty-day actions
// reuse the existing search flow.
// =====================================

async function runSearchFor(term) {
    if (!term) return;

    if (activeDayBeforeSearch === null) {
        activeDayBeforeSearch = [...dateTabs].findIndex(tab =>
            tab.classList.contains("active")
        );
    }

    searchInput.value = term;
    searchClear.hidden = false;
    searchSuggestions.hidden = true;
    searchSuggestions.innerHTML = "";
    searchBackdrop.hidden = true;

    dateTabs.forEach(tab => {
        tab.classList.remove("active");
    });

    if (loadArchives !== null) {
        try {
            await loadArchives();
        } catch (error) {
            console.error("Villa við að sækja skjalasafn:", error);
        }
    }

    // Another search may have started while the archive loaded.
    if (searchInput.value !== term) return;

    renderGamesForSelectedDay();

    window.scrollTo({ top: 0, behavior: "smooth" });
}

document.addEventListener("click", event => {
    const searchTrigger = event.target.closest("[data-search-term]");

    if (searchTrigger) {
        event.preventDefault();
        // A name search gets its own history entry, so browser back
        // (and the search's ×) returns to this exact page (js/home-nav.js)
        HomeNav.search(searchTrigger.dataset.searchTerm, searchTrigger);
        return;
    }

    const jumpTrigger = event.target.closest("[data-jump-tab]");

    if (jumpTrigger) {
        dateTabs[Number(jumpTrigger.dataset.jumpTab)]?.click();
        return;
    }

    if (event.target.closest("[data-focus-search]")) {
        window.scrollTo({ top: 0, behavior: "smooth" });
        searchInput.focus({ preventScroll: true });
    }
});


// =====================================
// DATE TAB CLICKS
// =====================================

dateTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => {
    searchInput.value = "";
    // Choosing a day leaves the search: the clear (×) button goes too.
    searchClear.hidden = true;
    selectedDayOffset = index - 2;

    dateTabs.forEach(button => {
      button.classList.remove("active");
    });

    tab.classList.add("active");

    moveActiveDayIndicator();

    renderGamesForSelectedDay();
  });
});

// =====================================
// ANIMATED ACTIVE DAY HIGHLIGHT
// =====================================

const dateTabsContainer = dateTabs[0]?.parentElement;

let activeDayIndicator = null;

if (dateTabsContainer) {
    activeDayIndicator = document.createElement("div");
    activeDayIndicator.className = "date-tab-active-indicator";

    dateTabsContainer.style.position = "relative";

    dateTabsContainer.prepend(activeDayIndicator);
}

function moveActiveDayIndicator() {
    if (!activeDayIndicator) return;

    const activeTab = [...dateTabs].find(tab =>
        tab.classList.contains("active")
    );

    // No tab selected (a day outside the five tabs): no highlight
    activeDayIndicator.style.opacity = activeTab ? "" : "0";

    if (!activeTab) return;

    activeDayIndicator.style.width =
        `${activeTab.offsetWidth}px`;

    activeDayIndicator.style.height =
        `${activeTab.offsetHeight}px`;

    activeDayIndicator.style.transform =
        `translateX(${activeTab.offsetLeft}px)`;
}
async function initializeActiveDayIndicator() {
    if (document.fonts?.ready) {
        await document.fonts.ready;
    }

    requestAnimationFrame(() => {
        moveActiveDayIndicator();

        requestAnimationFrame(() => {
            activeDayIndicator?.classList.add("ready");
        });
    });
}

initializeActiveDayIndicator();

window.addEventListener("resize", moveActiveDayIndicator);


// =====================================
// MOBILE SWIPE BETWEEN DAYS
// Swipe right = previous day
// Swipe left  = next day
// =====================================

let daySwipeStartX = 0;
let daySwipeStartY = 0;
let daySwipeActive = false;

gamesContainer.addEventListener("touchstart", event => {
    if (window.innerWidth > 600) return;
    if (document.body.classList.contains("modal-open")) return;

    daySwipeStartX = event.touches[0].clientX;
    daySwipeStartY = event.touches[0].clientY;
    daySwipeActive = true;

    gamesContainer.style.transition = "none";
}, { passive: true });


gamesContainer.addEventListener("touchmove", event => {
    if (!daySwipeActive) return;

    const currentX = event.touches[0].clientX;
    const currentY = event.touches[0].clientY;

    const deltaX = currentX - daySwipeStartX;
    const deltaY = currentY - daySwipeStartY;

    // Leave normal vertical scrolling alone.
    if (Math.abs(deltaX) <= Math.abs(deltaY) * 1.3) {
        return;
    }

    // Very subtle movement only.
    const dragX = deltaX * 0.18;

    gamesContainer.style.transform =
        `translateX(${dragX}px)`;
}, { passive: true });


gamesContainer.addEventListener("touchend", event => {
    if (!daySwipeActive) return;

    daySwipeActive = false;

    const endX = event.changedTouches[0].clientX;
    const endY = event.changedTouches[0].clientY;

    const deltaX = endX - daySwipeStartX;
    const deltaY = endY - daySwipeStartY;

    // Always settle smoothly back into place.
    gamesContainer.style.transition =
        "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";

    gamesContainer.style.transform = "translateX(0)";

    setTimeout(() => {
        gamesContainer.style.transition = "";
        gamesContainer.style.transform = "";
    }, 230);

    // Not a deliberate horizontal swipe.
    if (Math.abs(deltaX) < 70) return;
    if (Math.abs(deltaX) <= Math.abs(deltaY) * 1.3) return;

    let newOffset = selectedDayOffset;

    // RIGHT = previous
    if (deltaX > 0) {
        newOffset -= 1;
    }

    // LEFT = next
    if (deltaX < 0) {
        newOffset += 1;
    }

    // Stay within visible five-day range. From a day outside it (opened
    // from Næstu leikir) a swipe returns to the nearest tab.
    if (selectedDayOffset < -2 || selectedDayOffset > 2) {
        newOffset = Math.max(-2, Math.min(2, selectedDayOffset));
    } else if (newOffset < -2 || newOffset > 2) {
        return;
    }

    selectedDayOffset = newOffset;

    searchInput.value = "";
    searchClear.hidden = true;

    dateTabs.forEach((tab, index) => {
        const tabOffset = index - 2;

        tab.classList.toggle(
            "active",
            tabOffset === selectedDayOffset
        );
    });

    moveActiveDayIndicator();

    renderGamesForSelectedDay();
}, { passive: true });

let loadArchives = null;
let archiveLoadPromise = null;

// =====================================
// LOAD REAL GAME DATA
// =====================================
async function loadGames() {
    try {
        // 1. Load current/upcoming games FIRST
        const upcomingResponse = await fetch("data/games.json", {
            cache: "no-store"
        });

        if (!upcomingResponse.ok) {
            throw new Error(
                `Upcoming games HTTP error: ${upcomingResponse.status}`
            );
        }

        const upcomingData = await upcomingResponse.json();

        upcomingGames = Array.isArray(upcomingData.games)
            ? upcomingData.games
            : [];

        // Make current games available immediately
        allGames = [...upcomingGames];

        // Render the page NOW
        renderGamesForSelectedDay();

        loadArchives = function() {
            if (archiveLoadPromise !== null) {
                return archiveLoadPromise;
            }

            archiveLoadPromise = (async () => {
                // archive.json already contains every available season.
                const archiveResponse = await fetch("data/archive.json");

                if (!archiveResponse.ok) {
                    throw new Error(
                        `Archive HTTP error: ${archiveResponse.status}`
                    );
                }

                const archiveData = await archiveResponse.json();

                archiveGames = Array.isArray(archiveData.games)
                    ? archiveData.games
                    : [];

                const gamesById = new Map();

                archiveGames.forEach(game => {
                    if (game.id !== null && game.id !== undefined) {
                        gamesById.set(game.id, game);
                    }
                });

                // Current data wins when a game exists in both files.
                upcomingGames.forEach(game => {
                    if (game.id !== null && game.id !== undefined) {
                        gamesById.set(game.id, game);
                    }
                });

                allGames = Array.from(gamesById.values());
            })().catch(error => {
                // Permit a later search to retry after a temporary failure.
                archiveLoadPromise = null;
                throw error;
            });

            return archiveLoadPromise;
        };

    } catch (error) {
        console.error(
            "Villa við að sækja leiki og skjalasafn:",
            error
        );

        gamesContainer.innerHTML = `
            <p class="loading-message">
                Ekki tókst að sækja leiki.
            </p>
        `;
    }
}



// =====================================
// START APP
// =====================================
genderDropdownButton.addEventListener("click", event => {
    event.stopPropagation();

    const isOpen = genderDropdown.classList.toggle("open");

    genderDropdownMenu.hidden = !isOpen;
    genderDropdownButton.setAttribute(
        "aria-expanded",
        String(isOpen)
    );
});

genderDropdownOptions.forEach(option => {
    option.addEventListener("click", () => {
        selectedGender = option.dataset.gender;

        genderDropdownLabel.textContent =
            option.textContent.trim();

        genderDropdownOptions.forEach(item => {
            item.classList.remove("active");
        });

        option.classList.add("active");

        genderDropdown.classList.remove("open");
        genderDropdownMenu.hidden = true;
        genderDropdownButton.setAttribute(
            "aria-expanded",
            "false"
        );

        renderGamesForSelectedDay();
    });
});

document.addEventListener("click", event => {
    if (!genderDropdown.contains(event.target)) {
        genderDropdown.classList.remove("open");
        genderDropdownMenu.hidden = true;
        genderDropdownButton.setAttribute(
            "aria-expanded",
            "false"
        );
    }
});

searchInput.addEventListener("focus", () => {
    if (loadArchives !== null) {
        loadArchives().catch(error => {
            console.error("Villa við að sækja skjalasafn:", error);
        });
    }
});


let searchDebounceTimer = null;


searchInput.addEventListener("input", () => {

    clearTimeout(searchDebounceTimer);

    searchDebounceTimer = setTimeout(async () => {

        const search =
            searchInput.value.trim();


        if (
            search !== "" &&
            loadArchives !== null
        ) {
            try {
                await loadArchives();
            } catch (error) {
                console.error("Villa við að sækja skjalasafn:", error);
            }

            // A newer debounced search will render the current value.
            if (search !== searchInput.value.trim()) {
                return;
            }
        }


        // -----------------------------------------
        // SMART SEARCH
        // -----------------------------------------

        if (
            isSmartSearchQuestion(search)
        ) {

            const parsed =
                parseSmartSearchQuestion(search);


            if (parsed) {

                const game =
                    findLatestRefereeTeamGame(
                        parsed.referee,
                        parsed.team
                    );


                if (game) {

                    renderGamesForSelectedDay(
                        game
                    );

                    return;
                }
            }
        }


        // -----------------------------------------
        // SEARCH CLEAR BUTTON
        // -----------------------------------------

        searchClear.hidden =
            search === "";


        // -----------------------------------------
        // SUGGESTIONS
        // -----------------------------------------

        const suggestions =
            getRefereeSuggestions(
                search
            );


        if (
            suggestions.length === 0
        ) {

            searchSuggestions.hidden =
                true;

            searchSuggestions.innerHTML =
                "";

            searchBackdrop.hidden =
                true;

        } else {

            searchSuggestions.innerHTML =
                suggestions
                    .map(name => `
                        <button
                            type="button"
                            class="search-suggestion"
                            data-name="${name}"
                        >
                            ${name}
                        </button>
                    `)
                    .join("");


            searchSuggestions.hidden =
                false;

            searchBackdrop.hidden =
                false;
        }


        // -----------------------------------------
        // ACTIVE DAY STATE
        // -----------------------------------------

        if (search) {

            if (
                activeDayBeforeSearch === null
            ) {

                activeDayBeforeSearch =
                    [...dateTabs]
                        .findIndex(
                            tab =>
                                tab.classList.contains(
                                    "active"
                                )
                        );
            }

        } else {

            dateTabs.forEach(
                tab => {
                    tab.classList.remove(
                        "active"
                    );
                }
            );


            if (
                activeDayBeforeSearch !== null &&
                activeDayBeforeSearch >= 0
            ) {

                dateTabs[
                    activeDayBeforeSearch
                ].classList.add(
                    "active"
                );
            }


            activeDayBeforeSearch =
                null;
        }


        renderGamesForSelectedDay();

    }, 220);
});
searchSuggestions.addEventListener("click", event => {
    const button = event.target.closest(".search-suggestion");

    if (!button) {
        return;
    }

    const name = button.dataset.name;

    searchInput.value = name;
    searchClear.hidden = false;

    searchSuggestions.hidden = true;
    searchSuggestions.innerHTML = "";
    searchBackdrop.hidden = true;

    dateTabs.forEach(tab => {
        tab.classList.remove("active");
    });

    renderGamesForSelectedDay();
});
searchClear.addEventListener("click", () => {
    // A name search opened from the day view: × returns to that exact
    // day view (day, filters and scroll) through the browser history
    if (HomeNav.closeSearch()) return;

    searchInput.value = "";
    searchClear.hidden = true;
    searchSuggestions.hidden = true;
    searchSuggestions.innerHTML = "";
    searchBackdrop.hidden = true;

    dateTabs.forEach(tab => {
  tab.classList.remove("active");
});

if (activeDayBeforeSearch !== null && activeDayBeforeSearch >= 0) {
  dateTabs[activeDayBeforeSearch].classList.add("active");
}

activeDayBeforeSearch = null;

    renderGamesForSelectedDay();

    searchInput.focus();
});

// Leikskýrsla (match report) lives in js/match-report.js, shared with
// Hverjir dæma hvar? (Leikjasaga).


// ============================================================
// MOBILE EDGE SWIPE TO CLOSE
// Top edge    -> swipe DOWN
// Bottom edge -> swipe UP
// ============================================================


// Match report swipe-to-close: js/match-report.js


// -----------------------------
// REFEREE PROFILE
// -----------------------------
let refereeProfileTouchStartY = 0;
let refereeProfileSwipeY = 0;
let refereeProfileIsSwiping = false;
let refereeProfileSwipeDirection = null;

document.addEventListener("touchstart", event => {
    if (window.innerWidth > 600) return;

    const overlay = event.target.closest(
    ".referee-profile-overlay, .referee-profile-overlay-v2"
);

const card = event.target.closest(
    ".referee-profile-card, .referee-profile-card-v2"
);

    if (!overlay || !card) return;

    const rect = card.getBoundingClientRect();
    const touchY = event.touches[0].clientY;

    const distanceFromTop = touchY - rect.top;
    const distanceFromBottom = rect.bottom - touchY;

    // v3: only treat the gesture as "close" when the profile cannot
    // scroll further in that direction, so long profiles scroll normally.
    const atTop = card.scrollTop <= 0;
    const atBottom =
        card.scrollTop + card.clientHeight >= card.scrollHeight - 2;

    const inTopSwipeArea = distanceFromTop <= 160 && atTop;
    const inBottomSwipeArea = distanceFromBottom <= 140 && atBottom;

    if (!inTopSwipeArea && !inBottomSwipeArea) return;

    refereeProfileTouchStartY = touchY;
    refereeProfileSwipeY = 0;
    refereeProfileIsSwiping = true;

    if (inTopSwipeArea) {
        refereeProfileSwipeDirection = "down";
    } else {
        refereeProfileSwipeDirection = "up";
    }

    card.classList.add("swiping");
}, { passive: true });


document.addEventListener("touchmove", event => {
    if (!refereeProfileIsSwiping) return;

    const card = document.querySelector(
    ".referee-profile-card, .referee-profile-card-v2"
);
    if (!card) return;

    const currentY = event.touches[0].clientY;
    const deltaY = currentY - refereeProfileTouchStartY;

    // TOP: only allow downward movement
    if (
        refereeProfileSwipeDirection === "down" &&
        deltaY < 0
    ) {
        return;
    }

    // BOTTOM: only allow upward movement
    if (
        refereeProfileSwipeDirection === "up" &&
        deltaY > 0
    ) {
        return;
    }

    refereeProfileSwipeY = deltaY;

    const progress = Math.min(
        Math.abs(deltaY) / 220,
        1
    );

    card.style.transform =
        `translateY(${deltaY}px) scale(${1 - progress * 0.018})`;

    card.style.opacity =
        `${1 - progress * 0.12}`;

    event.preventDefault();
}, { passive: false });


document.addEventListener("touchend", () => {
    if (!refereeProfileIsSwiping) return;

    const card = document.querySelector(
    ".referee-profile-card, .referee-profile-card-v2"
);

    refereeProfileIsSwiping = false;

    if (!card) return;

    card.classList.remove("swiping");

    const shouldCloseDown =
        refereeProfileSwipeDirection === "down" &&
        refereeProfileSwipeY > 90;

    const shouldCloseUp =
        refereeProfileSwipeDirection === "up" &&
        refereeProfileSwipeY < -90;

    if (shouldCloseDown || shouldCloseUp) {

        card.style.transition =
            "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease";

        card.style.transform = shouldCloseDown
            ? "translateY(110vh) scale(0.98)"
            : "translateY(-110vh) scale(0.98)";

        card.style.opacity = "0";

        setTimeout(() => {
            if (returnFromRefereeProfile()) return;
            // Opened from this page: back to the exact page state
            if (HomeNav.closeProfile()) return;
            document.body.classList.remove("modal-open");
            renderGamesForSelectedDay();
        }, 260);

    } else {

        card.style.transition =
            "transform 280ms cubic-bezier(0.34, 1.35, 0.64, 1), opacity 220ms ease";

        card.style.transform = "translateY(0) scale(1)";
        card.style.opacity = "1";

        setTimeout(() => {
            card.style.transition = "";
            card.style.transform = "";
            card.style.opacity = "";
        }, 280);
    }

    refereeProfileSwipeY = 0;
    refereeProfileSwipeDirection = null;
});

updateDateTabs();
loadGames().then(handleV3DeepLink);

// v3 deep links from other pages:
//   index.html#stodutoflur        → Stöðutöflur (last table shown)
//   index.html#domari=<name>      → that referee's matches (search)
//   index.html#profill=<name>&timabil=<year>[&fra=tolfraedi]
//                                 → that referee's profile; from
//                                   Hverjir dæma hvar? its "Til baka"
//                                   returns there (referee-profile.js)
function handleV3DeepLink() {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const profileName = params.get("profill");

    // Every official has a profile (3.1); an unknown name opens nothing
    if (profileName) {
        if (params.get("fra") === "tolfraedi") {
            setRefereeProfileReturn("referee-stats.html");
        }

        // The link stays in the address while the profile is open, so a
        // reload or the browser's forward button reopens it; closing to the
        // homepage clears it (endProfileBoot, referee-profile.js). A name
        // without a profile shows the homepage.
        renderRefereeProfileV2(profileName, params.get("timabil") || undefined)
            .catch(error => console.error(error))
            .finally(() => {
                if (!document.querySelector(".referee-profile-overlay-v2")) endProfileBoot();
            });
        return;
    }

    let hash = "";

    try {
        hash = decodeURIComponent(window.location.hash.slice(1));
    } catch (error) {
        return;
    }

    if (!hash) return;

    if (hash === "stodutoflur" && typeof openStandingsMenu === "function") {
        openStandingsMenu();
    } else if (hash.startsWith("domari=") && hash.length > 7) {
        runSearchFor(hash.slice(7));
    } else {
        return;
    }

    history.replaceState(null, "", window.location.pathname + window.location.search);
}

document.addEventListener("click", async event => {
    const shareButton =
        event.target.closest(".referee-share-button");

    if (!shareButton) return;

    console.log("SHARE BUTTON CLICKED");

    const shareCard =
        document.getElementById("referee-share-card");

    if (!shareCard) {
        console.error("Share card not found");
        return;
    }

    const refereeName =
        shareButton.dataset.refereeName || "domari";

    try {
        shareButton.disabled = true;
        shareButton.textContent = "Bý til mynd...";

        const canvas = await html2canvas(shareCard, {
            scale: 2,
            backgroundColor: null,
            useCORS: true
        });

        const blob = await new Promise(resolve =>
            canvas.toBlob(resolve, "image/png")
        );

        if (!blob) {
            throw new Error("Could not create PNG");
        }

        const file = new File(
            [blob],
            `${refereeName}-domarar.png`,
            { type: "image/png" }
        );

        if (
            navigator.canShare &&
            navigator.canShare({ files: [file] })
        ) {
            await navigator.share({
                files: [file],
                title: refereeName
            });
        } else {
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");

            link.href = url;
            link.download = `${refereeName}-domarar.png`;

            document.body.appendChild(link);
            link.click();
            link.remove();

            URL.revokeObjectURL(url);
        }

    } catch (error) {
        console.error("Could not create share card:", error);
    } finally {
        shareButton.disabled = false;
        shareButton.textContent = "Deila";
    }
});

document.addEventListener("click", (event) => {
    const toggle = event.target.closest(".search-section-toggle");

    if (!toggle) return;

    const section = toggle.closest(".search-collapsible-section");
    const content = section.querySelector(".search-section-content");

    const isOpen = toggle.getAttribute("aria-expanded") === "true";

    toggle.setAttribute("aria-expanded", String(!isOpen));
    content.hidden = isOpen;
});