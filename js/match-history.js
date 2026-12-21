// =====================================================
// Leikjasaga – shared match list (panel, rows, report link)
//
// One design for every match history: "Hverjir dæma hvar?" Leikjasaga
// (js/stats-history.js) and a competition opened from Keppnir on
// Dómaraprófíll (js/referee-profile.js). Callers choose the matches and
// the tags; this file only builds the markup (css/v3-history.css).
// The score opens Leikskýrsla (js/match-report.js) for played matches.
//
// 3.6 – Dómarateymi: every row has a collapsed "Dómarateymi" button that
// lists the officials assigned to the match (from the match data the page
// already has – no extra request), in a fixed role order. The list is
// built when it is first opened (a long Leikjasaga stays as fast to show as
// before; the row keeps a reference to its game). Leikskýrsla uses
// the same section (crewHtml). A name opens that person's referee profile
// through MatchHistory.openProfile, which each page sets (Leikir: in front
// of the current view; Hverjir dæma hvar?: the profile page, like the
// Dómaraprófíll link); without it the names are plain text.
// =====================================================

const MatchHistory = (() => {
    // Match reports exist from the 2022 season
    const FIRST_REPORT_SEASON = 2022;
    const WEEKDAYS = ["sun.", "mán.", "þri.", "mið.", "fim.", "fös.", "lau."];
    const MONTHS = ["jan.", "feb.", "mar.", "apr.", "maí", "jún.", "júl.", "ágú.", "sep.", "okt.", "nóv.", "des."];

    const esc = value =>
        String(value ?? "").replace(/[&<>'"]/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
        }[char]));

    // "lau. 12. des." – with the year ("lau. 12. des. 2025") when the
    // list spans several seasons
    function dateLabel(value, { withYear = false } = {}) {
        const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
        const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        return `${WEEKDAYS[weekday]} ${d}. ${MONTHS[m - 1]}${withYear ? ` ${y}` : ""}`;
    }

    function logo(src) {
        return src
            ? `<img class="sh-logo" src="${esc(src)}" alt="" loading="lazy">`
            : `<span class="sh-logo sh-logo-empty" aria-hidden="true"></span>`;
    }

    const hasScore = game => Number.isInteger(game.homeScore) && Number.isInteger(game.awayScore);

    // ---------- Dómarateymi ----------
    // The data's Icelandic and English role names → label and order
    const CREW_ROLES = [
        [["dómari", "referee"], "Dómari"],
        [["aðstoðardómari 1", "assistant referee 1"], "Aðstoðardómari 1"],
        [["aðstoðardómari 2", "assistant referee 2"], "Aðstoðardómari 2"],
        [["fjórði dómari", "fourth official"], "4. dómari"],
        [["vara aðstoðardómari", "reserve assistant referee"], "Vara aðstoðardómari"],
        // Observer and match delegate: Eftirlitsmaður (as on the profile cards)
        [["dómaraeftirlitsmaður", "referee observer", "match delegate"], "Eftirlitsmaður"],
    ];
    const roleKey = role => String(role || "").replace(/\s+/g, " ").trim().toLowerCase();

    // The officials actually assigned (a name), in role order; another
    // role keeps its own name and comes last
    function crew(game) {
        const seen = new Set();
        return (game?.officials || [])
            .map(official => {
                const name = String(official?.name || "").replace(/\s+/g, " ").trim();
                const index = CREW_ROLES.findIndex(([keys]) => keys.includes(roleKey(official?.role)));
                const label = index >= 0 ? CREW_ROLES[index][1] : String(official?.role || "").trim();
                return { name, label, order: index >= 0 ? index : CREW_ROLES.length };
            })
            .filter(person => person.name && person.label && !seen.has(`${person.label}|${person.name}`) && seen.add(`${person.label}|${person.name}`))
            .sort((a, b) => a.order - b.order);
    }

    let crewId = 0;
    // list id → its game, until the list is built (first opened). Entries
    // whose row has left the page are dropped now and then.
    const pendingCrews = new Map();
    function pruneCrews() {
        if (pendingCrews.size < 4000) return;
        for (const id of pendingCrews.keys()) if (!document.getElementById(id)) pendingCrews.delete(id);
    }
    const hasCrew = game => (game?.officials || []).some(official => String(official?.name || "").trim() && String(official?.role || "").trim());

    function personHtml(name) {
        return typeof api.openProfile === "function"
            ? `<button class="sh-crew-name is-link" type="button" data-sh-person="${esc(name)}" aria-label="Dómaraprófíll: ${esc(name)}">${esc(name)}</button>`
            : `<span class="sh-crew-name">${esc(name)}</span>`;
    }

    function crewListHtml(game) {
        return crew(game).map(person => `
                        <div class="sh-crew-person">
                            <dt class="sh-crew-role">${esc(person.label)}</dt>
                            <dd>${personHtml(person.name)}</dd>
                        </div>`).join("");
    }

    // The button and its (hidden, still empty) list; "" when nobody is assigned
    function crewHtml(game, { variant = "row" } = {}) {
        if (!hasCrew(game)) return "";
        const id = `sh-crew-${++crewId}`;
        pruneCrews();
        pendingCrews.set(id, game);
        return `
            <div class="sh-crew${variant === "report" ? " is-report" : ""}">
                <button class="sh-crew-toggle" type="button" aria-expanded="false" aria-controls="${id}">
                    Dómarateymi <span class="v3-chevron" aria-hidden="true"></span>
                </button>
                <dl class="sh-crew-list" id="${id}" hidden></dl>
            </div>`;
    }

    // The score opens Leikskýrsla; a match without a report (before 2022,
    // or not played yet) shows the score or "–" only.
    function reportButton(game, score) {
        const played = hasScore(game) || String(game.status || "").toUpperCase() === "PLAYED";
        if (!game.id || !played || Number(String(game.date).slice(0, 4)) < FIRST_REPORT_SEASON || typeof MatchReport === "undefined") {
            return `<strong class="sh-score">${esc(score)}</strong>`;
        }
        return `<button class="sh-score is-link" type="button"
                        data-report-id="${esc(game.id)}"
                        data-home="${esc(game.home)}" data-away="${esc(game.away)}"
                        data-home-logo="${esc(game.homeLogo || "")}" data-away-logo="${esc(game.awayLogo || "")}"
                        aria-label="Leikskýrsla: ${esc(teamDisplayName(game.home))} ${esc(score)} ${esc(teamDisplayName(game.away))}">${esc(score)}</button>`;
    }

    // tags: [{ text, role }] – competition / stage and role labels
    function rowHtml(game, { tags = [], withYear = false } = {}) {
        const score = hasScore(game) ? `${game.homeScore} – ${game.awayScore}` : "–";

        return `
            <li class="sh-match" data-game-id="${esc(game.id ?? "")}">
                <span class="sh-date">${esc(dateLabel(game.date, { withYear }))}</span>
                <span class="sh-teams">
                    <span class="sh-team sh-home"><span class="sh-team-name">${esc(teamDisplayName(game.home))}</span>${logo(game.homeLogo)}</span>
                    ${reportButton(game, score)}
                    <span class="sh-team sh-away">${logo(game.awayLogo)}<span class="sh-team-name">${esc(teamDisplayName(game.away))}</span></span>
                </span>
                <span class="sh-tags">
                    ${tags.map(tag => `<span class="sh-tag${tag.role ? " is-role" : ""}">${esc(tag.text)}</span>`).join("")}
                </span>
                ${crewHtml(game)}
            </li>`;
    }

    function panelHtml({ title, context, count, body, titleId = "statsHistoryTitle" }) {
        return `
            <div class="sh-backdrop" data-sh-close></div>
            <section class="sh-panel" role="dialog" aria-modal="true" aria-labelledby="${titleId}" tabindex="-1">
                <header class="sh-head">
                    <button class="sh-back" type="button" data-sh-close>
                        <span class="v3-chevron is-inline is-left" aria-hidden="true"></span> Til baka
                    </button>
                    <div class="sh-title">
                        <h2 id="${titleId}">${esc(title)}</h2>
                        <p class="sh-context">${esc(context)}</p>
                    </div>
                    ${count == null ? "" : `<p class="sh-count"><strong>${count}</strong> ${count === 1 ? "leikur" : "leikir"}</p>`}
                </header>
                <div class="sh-body">${body}</div>
            </section>`;
    }

    // Newest first
    const byDateDesc = (a, b) => String(b.date).localeCompare(String(a.date));

    // One handler for every list and report: open / close a Dómarateymi,
    // a name → the person's profile (set per page: MatchHistory.openProfile)
    document.addEventListener("click", event => {
        const toggle = event.target.closest(".sh-crew-toggle");
        if (toggle) {
            const list = document.getElementById(toggle.getAttribute("aria-controls"));
            const open = toggle.getAttribute("aria-expanded") !== "true";
            if (open && list && pendingCrews.has(list.id)) {
                list.innerHTML = crewListHtml(pendingCrews.get(list.id));
                pendingCrews.delete(list.id);
            }
            toggle.setAttribute("aria-expanded", String(open));
            toggle.querySelector(".v3-chevron")?.classList.toggle("is-up", open);
            if (list) list.hidden = !open;
            return;
        }
        const person = event.target.closest("[data-sh-person]");
        if (person && typeof api.openProfile === "function") {
            event.preventDefault();
            api.openProfile(person.dataset.shPerson, person);
        }
    });

    const api = { esc, dateLabel, rowHtml, panelHtml, byDateDesc, crew, crewHtml, openProfile: null };
    return api;
})();
