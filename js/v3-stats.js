// =====================================================
// "Hverjir dæma hvar?" – v3 presentation layer
//
// Display only. All figures and rankings still come from
// js/referee-stats.js (state, renderRanking, overallTopTwenty …).
// This file:
//   • mirrors #statsLeagueSelect as a grouped competition rail
//   • shows the selected competition's existing figures
//     (playedGames, leagueAverages) as four cards, with a
//     note when match-report coverage affects the averages
// =====================================================

(() => {
    const yearSelect = document.getElementById("statsYearSelect");
    const leagueSelect = document.getElementById("statsLeagueSelect");
    const ranking = document.getElementById("statsRanking");
    const rail = document.getElementById("statsLeagueRail");
    const overview = document.getElementById("statsOverview");

    if (!yearSelect || !leagueSelect || !ranking) return;

    const esc = value =>
        String(value ?? "").replace(/[&<>'"]/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
        }[char]));

    const statsState = () =>
        typeof state !== "undefined" ? state : null;

    const leagueData = name => {
        const current = statsState();
        return (current?.data?.seasons?.[current.year] || [])
            .find(item => item.name === name) || null;
    };

    // Lengjubikar (the league cup) sits with Reykjavíkurmót under
    // Karlar / Konur, after the leagues; other cups under Bikarkeppnir.
    const groupOf = name =>
        /bikar/i.test(name) && !/^Lengjubikar\b/.test(name)
            ? "cups"
            : /kvenna/i.test(name) ? "women" : "men";

    const groupLabels = { men: "Karlar", women: "Konur", cups: "Bikarkeppnir" };

    // Same select → same "change" handler as before
    function choose(select, value) {
        if (select.value === value) return;
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function renderRail() {
        const options = [...leagueSelect.options];
        const [all, ...leagues] = options;
        const groups = { men: [], women: [], cups: [] };

        leagues.forEach(option => groups[groupOf(option.value)].push(option));

        const item = option => {
            const data = leagueData(option.value);

            return `
                <button
                    type="button"
                    class="stats-rail-item${option.selected ? " is-active" : ""}"
                    data-v3-league="${esc(option.value)}"
                    aria-pressed="${option.selected}"
                >
                    <span class="stats-rail-name">${esc(option.textContent.trim())}</span>
                    ${data?.playedGames != null
                        ? `<span class="stats-rail-count" title="Spilaðir leikir">${data.playedGames}</span>`
                        : ""}
                </button>
            `;
        };

        rail.innerHTML = `
            ${all ? `
                <button
                    type="button"
                    class="stats-rail-item stats-rail-all${all.selected ? " is-active" : ""}"
                    data-v3-league="${esc(all.value)}"
                    aria-pressed="${all.selected}"
                >
                    <span class="stats-rail-name">${esc(all.textContent.trim())}</span>
                    <span class="stats-rail-hint">Topp 20</span>
                </button>
            ` : ""}
            ${Object.entries(groups)
                .filter(([, list]) => list.length)
                .map(([id, list]) => `
                    <div class="stats-rail-group stats-rail-${id}">
                        <div class="stats-rail-group-title">${groupLabels[id]}</div>
                        ${list.map(item).join("")}
                    </div>
                `).join("")}
        `;
    }

    const fmt = value =>
        value == null || Number.isNaN(Number(value))
            ? "–"
            : Number(value).toLocaleString("is-IS", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            });

    function renderOverview() {
        const current = statsState();
        const data = current && current.league !== ALL_LEAGUES
            ? leagueData(current.league)
            : null;

        if (!data) {
            overview.hidden = true;
            overview.innerHTML = "";
            return;
        }

        const coverage = data.reportCoverage || {};
        const averages = data.leagueAverages || {};
        const available = Number(coverage.available) || 0;
        const total = Number(coverage.total ?? data.playedGames) || 0;
        const hasReports = available > 0;
        const average = value => (hasReports ? fmt(value) : "–");

        // Card and penalty averages come from match reports. Explain
        // only when coverage affects them: no reports, or not every match.
        const note = !hasReports
            ? "Spjalda- og vítatölfræði er ekki tiltæk fyrir þessa keppni."
            : total && available < total
                ? `Meðaltöl byggja á ${available} af ${total} leikskýrslum.`
                : "";

        const item = (stat, label, value) => `
            <div class="stats-ov-item" data-stat="${stat}">
                <span class="stats-ov-label">${label}</span>
                <strong class="stats-ov-value">${value}</strong>
            </div>`;

        overview.hidden = false;
        overview.innerHTML = `
            <div class="stats-ov-grid">
                ${item("games", "Leikir", data.playedGames ?? "–")}
                ${item("yellow", '<i class="stats-ov-card is-yellow"></i>Gul / leik', average(averages.yellow))}
                ${item("red", '<i class="stats-ov-card is-red"></i>Rauð / leik', average(averages.red))}
                ${item("penalty", "Víti / leik", average(averages.penalty))}
            </div>
            ${note ? `<p class="stats-ov-note">${note}</p>` : ""}
        `;
    }

    function sync() {
        renderRail();
        renderOverview();
    }

    rail.addEventListener("click", event => {
        const button = event.target.closest("[data-v3-league]");
        if (button) choose(leagueSelect, button.dataset.v3League);
    });

    // referee-stats.js re-renders the ranking after every change
    new MutationObserver(sync).observe(ranking, { childList: true });
    new MutationObserver(sync).observe(leagueSelect, { childList: true });
    leagueSelect.addEventListener("change", () => setTimeout(sync));
    yearSelect.addEventListener("change", () => setTimeout(sync));
})();
