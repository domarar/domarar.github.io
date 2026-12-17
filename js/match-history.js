// =====================================================
// Leikjasaga – shared match list (panel, rows, report link)
//
// One design for every match history: "Hverjir dæma hvar?" Leikjasaga
// (js/stats-history.js) and a competition opened from Keppnir on
// Dómaraprófíll (js/referee-profile.js). Callers choose the matches and
// the tags; this file only builds the markup (css/v3-history.css).
// The score opens Leikskýrsla (js/match-report.js) for played matches.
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
                        aria-label="Leikskýrsla: ${esc(game.home)} ${esc(score)} ${esc(game.away)}">${esc(score)}</button>`;
    }

    // tags: [{ text, role }] – competition / stage and role labels
    function rowHtml(game, { tags = [], withYear = false } = {}) {
        const score = hasScore(game) ? `${game.homeScore} – ${game.awayScore}` : "–";

        return `
            <li class="sh-match" data-game-id="${esc(game.id ?? "")}">
                <span class="sh-date">${esc(dateLabel(game.date, { withYear }))}</span>
                <span class="sh-teams">
                    <span class="sh-team sh-home"><span class="sh-team-name">${esc(game.home)}</span>${logo(game.homeLogo)}</span>
                    ${reportButton(game, score)}
                    <span class="sh-team sh-away">${logo(game.awayLogo)}<span class="sh-team-name">${esc(game.away)}</span></span>
                </span>
                <span class="sh-tags">
                    ${tags.map(tag => `<span class="sh-tag${tag.role ? " is-role" : ""}">${esc(tag.text)}</span>`).join("")}
                </span>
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

    return { esc, dateLabel, rowHtml, panelHtml, byDateDesc };
})();
