// =====================================================
// "Hverjir dæma hvar?" – Leikjasaga
//
// An official's matches for the selected season, competition and role,
// in a panel above the page. Built from data/archive.json (the file the
// ranking's "Allar keppnir" already loads, via loadOverallArchive in
// js/referee-stats.js) with the same rules that produce the counts:
//   competition – build_referee_stats.py (league name in the competition,
//                 so "Efri hluti", "Neðri hluti" and "Umspil" belong to
//                 their league); Allar keppnir – every competition
//   roles       – build_referee_stats.py; Allar keppnir as overallTopTwenty
//                 and overallRoleRanking (adds varadómari / reserve
//                 referee); TOPP 10 / TOPP 20 – every role
//   matches     – played matches only
// so the list is as long as the count in the ranking.
//
// Navigation: opening adds a history entry (?…&leikjasaga=<name>), so
// "Til baka", Escape and the browser's back button all close the panel
// and leave season, competition, role, the opened referee and the scroll
// position exactly as they were. The score opens Leikskýrsla on top
// (js/match-report.js); closing it returns to the list as it was.
// =====================================================

(() => {
    const root = document.getElementById("statsHistory");

    if (!root || typeof state === "undefined") return;

    const LEAGUE_PATTERN =
        /(Besta deild (?:karla|kvenna)|Lengjudeild (?:karla|kvenna)|[234]\. deild karla)/i;

    const REFEREE = ["dómari", "referee"];
    const ASSISTANT = ["aðstoðardómari 1", "aðstoðardómari 2", "assistant referee 1", "assistant referee 2"];
    const FOURTH_LEAGUE = ["fjórði dómari", "fourth official"];
    const FOURTH_OVERALL = [...FOURTH_LEAGUE, "varadómari", "reserve referee"];

    const ROLE_LABELS = { referees: "Dómari", assistants: "AD", fourthOfficials: "Fjórði", topTen: "Topp 10" };
    const FIRST_REPORT_SEASON = 2023;
    const WEEKDAYS = ["sun.", "mán.", "þri.", "mið.", "fim.", "fös.", "lau."];
    const MONTHS = ["jan.", "feb.", "mar.", "apr.", "maí", "jún.", "júl.", "ágú.", "sep.", "okt.", "nóv.", "des."];

    let current = null;      // { name, pushed }
    let returnFocus = null;
    let openToken = 0;

    const esc = value =>
        String(value ?? "").replace(/[&<>'"]/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
        }[char]));

    const norm = value => String(value ?? "").trim().split(/\s+/).join(" ");
    const lower = value => norm(value).toLocaleLowerCase("is");

    function leagueOf(competition, gender) {
        const match = norm(competition).match(LEAGUE_PATTERN);
        if (!match) return competitionFamilyName(competition, gender);   // Reykjavíkurmót / Lengjubikar
        return match[1][0].toUpperCase() + match[1].slice(1);
    }

    function competitionLabel(competition) {
        const reykjavikurmot = reykjavikurmotDisplayName(competition);   // js/competitions.js
        if (reykjavikurmot) return reykjavikurmot;
        return norm(competition)
            .replace("Íslandsmót KSÍ - ", "")
            .replace(/\s20\d{2}(?=\s[-|]|\s*$)/, "");
    }

    function dateLabel(value) {
        const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
        const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        return `${WEEKDAYS[weekday]} ${d}. ${MONTHS[m - 1]}`;
    }

    // The matches behind the official's count in the current view
    function matchesFor(name) {
        const overall = state.league === ALL_LEAGUES;
        const groups = {
            referees: REFEREE,
            assistants: ASSISTANT,
            fourthOfficials: overall ? FOURTH_OVERALL : FOURTH_LEAGUE,
        };
        const roles = state.role === "topTen"
            ? ["referees", "assistants", "fourthOfficials"]
            : [state.role];
        const person = lower(name);

        return (overallArchiveGames || [])
            .filter(game =>
                norm(game.status).toUpperCase() === "PLAYED" &&
                gameSeason(game) === String(state.year) &&
                (overall || leagueOf(game.competition, game.gender) === state.league)
            )
            .map(game => {
                const played = (game.officials || [])
                    .filter(official => lower(official.name) === person)
                    .map(official => roles.find(role => groups[role].includes(lower(official.role))))
                    .filter(Boolean);
                return played.length ? { game, roles: [...new Set(played)] } : null;
            })
            .filter(Boolean)
            .sort((a, b) => String(b.game.date).localeCompare(String(a.game.date)));
    }

    function logo(src) {
        return src
            ? `<img class="sh-logo" src="${esc(src)}" alt="" loading="lazy">`
            : `<span class="sh-logo sh-logo-empty" aria-hidden="true"></span>`;
    }

    // The score opens Leikskýrsla (js/match-report.js). Reports exist from
    // the 2023 season (FIRST_MATCH_REPORT_SEASON in js/app.js); a played
    // match without one shows the teams and a note instead.
    function reportButton(game, score) {
        if (!game.id || Number(String(game.date).slice(0, 4)) < FIRST_REPORT_SEASON || typeof MatchReport === "undefined") {
            return `<strong class="sh-score">${esc(score)}</strong>`;
        }
        return `<button class="sh-score is-link" type="button"
                        data-report-id="${esc(game.id)}"
                        data-home="${esc(game.home)}" data-away="${esc(game.away)}"
                        data-home-logo="${esc(game.homeLogo || "")}" data-away-logo="${esc(game.awayLogo || "")}"
                        aria-label="Leikskýrsla: ${esc(game.home)} ${esc(score)} ${esc(game.away)}">${esc(score)}</button>`;
    }

    function matchRow({ game, roles }, showRole, showCompetition) {
        const label = competitionLabel(game.competition);
        const extraCompetition = showCompetition || label !== state.league;
        const score = Number.isInteger(game.homeScore) && Number.isInteger(game.awayScore)
            ? `${game.homeScore} – ${game.awayScore}`
            : "–";

        return `
            <li class="sh-match">
                <span class="sh-date">${esc(dateLabel(game.date))}</span>
                <span class="sh-teams">
                    <span class="sh-team sh-home"><span class="sh-team-name">${esc(game.home)}</span>${logo(game.homeLogo)}</span>
                    ${reportButton(game, score)}
                    <span class="sh-team sh-away">${logo(game.awayLogo)}<span class="sh-team-name">${esc(game.away)}</span></span>
                </span>
                <span class="sh-tags">
                    ${extraCompetition ? `<span class="sh-tag">${esc(label)}</span>` : ""}
                    ${showRole ? roles.map(role => `<span class="sh-tag is-role">${ROLE_LABELS[role]}</span>`).join("") : ""}
                </span>
            </li>`;
    }

    function panelHtml(name, body, count) {
        const overall = state.league === ALL_LEAGUES;
        const context = [
            overall ? "Allar keppnir" : state.league,
            state.role === "topTen" ? "Öll hlutverk" : ROLE_LABELS[state.role],
            state.year,
        ].join(" · ");

        return `
            <div class="sh-backdrop" data-sh-close></div>
            <section class="sh-panel" role="dialog" aria-modal="true" aria-labelledby="statsHistoryTitle" tabindex="-1">
                <header class="sh-head">
                    <button class="sh-back" type="button" data-sh-close>
                        <span class="v3-chevron is-inline is-left" aria-hidden="true"></span> Til baka
                    </button>
                    <div class="sh-title">
                        <h2 id="statsHistoryTitle">${esc(name)}</h2>
                        <p class="sh-context">${esc(context)}</p>
                    </div>
                    ${count == null ? "" : `<p class="sh-count"><strong>${count}</strong> ${count === 1 ? "leikur" : "leikir"}</p>`}
                </header>
                <div class="sh-body">${body}</div>
            </section>`;
    }

    async function open(name, { pushed }) {
        const token = ++openToken;
        returnFocus = document.activeElement;
        current = { name, pushed };

        root.hidden = false;
        document.body.classList.add("modal-open", "stats-history-open");

        if (!overallArchiveGames) {
            root.innerHTML = panelHtml(name, `<p class="sh-empty">Sæki leikjagögn…</p>`, null);
            root.querySelector(".sh-back")?.focus();
            await loadOverallArchive();
            if (token !== openToken || !current) return;
        }

        const matches = matchesFor(name);
        const overall = state.league === ALL_LEAGUES;
        const showRole = state.role === "topTen";
        const body = matches.length
            ? `<ol class="sh-list">${matches.map(item => matchRow(item, showRole, overall)).join("")}</ol>`
            : `<p class="sh-empty">${overallArchiveGames ? "Engir leikir fundust." : "Ekki tókst að sækja leikjagögn."}</p>`;

        root.innerHTML = panelHtml(name, body, matches.length);
        root.querySelector(".sh-back")?.focus({ preventScroll: true });
    }

    function close() {
        if (!current) return;
        openToken++;
        current = null;
        root.hidden = true;
        root.innerHTML = "";
        document.body.classList.remove("modal-open", "stats-history-open");

        // Back to the button that opened the panel (the row stays open)
        const target = returnFocus?.isConnected
            ? returnFocus
            : document.querySelector(".stats-row.is-open [data-stats-history]");
        target?.focus({ preventScroll: true });
        returnFocus = null;
    }

    // "Til baka", Escape and the backdrop: step back in history when the
    // panel has its own entry, so browser back and Til baka agree.
    function requestClose() {
        if (!current) return;
        if (current.pushed) {
            history.back();
            return;
        }
        close();
        history.replaceState({ ...(history.state || {}) }, "", statsUrl());
    }

    function historyParam() {
        return new URLSearchParams(location.search).get("leikjasaga");
    }

    document.addEventListener("click", event => {
        const trigger = event.target.closest("[data-stats-history]");
        if (trigger) {
            const name = trigger.dataset.statsHistory;
            history.pushState({ ...(history.state || {}) }, "", statsUrl({ leikjasaga: name }));
            open(name, { pushed: true });
            return;
        }
        if (current && event.target.closest("[data-sh-close]")) requestClose();
    });

    document.addEventListener("keydown", event => {
        // Escape with Leikskýrsla open closes the report only
        if (event.key === "Escape" && current && !event.defaultPrevented) {
            event.preventDefault();
            requestClose();
        }
    });

    window.addEventListener("popstate", () => {
        const name = historyParam();
        if (!name && current) close();
        // forward again to an open panel: it has its own entry
        else if (name && !current) open(name, { pushed: true });
    });

    // A report opened from the list gets its own history entry, so the
    // browser's back button returns to Leikjasaga (list and scroll intact).
    if (typeof MatchReport !== "undefined") {
        MatchReport.historyUrl = id => statsUrl(current ? { leikjasaga: current.name, leikskyrsla: id } : { leikskyrsla: id });
    }

    // Opened from a link or restored on reload: no entry of its own.
    // Read before referee-stats.js rewrites the URL with the view.
    const linkedName = historyParam();

    statsReady.then(() => {
        if (!linkedName || current) return;
        history.replaceState({ ...(history.state || {}) }, "", statsUrl({ leikjasaga: linkedName }));
        open(linkedName, { pushed: false });
    });
})();
