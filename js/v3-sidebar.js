"use strict";

// =====================================================
// DÓMARAR v3 – DESKTOP SIDEBAR
//
// Read-only. Everything here is derived from data the
// site already loads:
//   - upcomingGames / allGames  (data/games.json via app.js)
//
// Both panels follow the clock only (Icelandic time), never the
// selected day tab, the filters or the search:
//   Dómarar dagsins – today's main referees (KSÍ often publishes
//                     later assignments only shortly before a match)
//   Næstu leikir    – the next five matches not yet started
//   - refereeProfiles           (js/referee-profile.js)
//
// Layout: from 1440px Dómarar dagsins sits in the left column
// (#sidebar-left) and Næstu leikir in the right (#sidebar);
// from 1100px to 1439px both panels share the right column.
// Referee statistics live on Hverjir dæma hvar?, not here.
//
// Standings and the competition list are not repeated here:
// standings stay one click away (menu, Stöðutöflur, the
// competition link on every card) and the competition
// chips above the day selector filter the day's matches.
//
// Nothing is calculated that the data does not already
// contain; we only count, filter and sort.
// =====================================================

(function () {

    const sidebar = document.getElementById("sidebar");

    if (!sidebar) return;

    const desktopQuery = window.matchMedia("(min-width: 1100px)");

    // Three columns only where they fit without squeezing the cards.
    const wideQuery = window.matchMedia("(min-width: 1440px)");
    const leftSidebar = document.getElementById("sidebar-left");

    let showAllReferees = false;
    let renderQueued = false;


    // -------------------------------------------------
    // Helpers
    // -------------------------------------------------

    function getInitials(name = "") {
        const parts = name.trim().split(/\s+/).filter(Boolean);

        if (parts.length === 0) return "?";

        const first = parts[0].charAt(0);
        const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : "";

        return (first + last).toUpperCase();
    }

    function createAvatar(name) {
        const profile =
            typeof refereeProfiles !== "undefined"
                ? refereeProfiles[name]
                : null;

        if (profile?.image) {
            return `<img class="sb-avatar" src="${escapeHtml(profile.image)}" alt="" loading="lazy">`;
        }

        return `<span class="sb-avatar sb-avatar-initials" aria-hidden="true">${escapeHtml(getInitials(name))}</span>`;
    }

    // Today in Icelandic time (getDateKey uses Atlantic/Reykjavik)
    function getTodayKey(now = Date.now()) {
        return getDateKey(new Date(now));
    }

    // Today's matches, every competition and gender, each once
    function getTodayGames(now = Date.now()) {
        const todayKey = getTodayKey(now);

        return getKnownGames()
            .filter(game => getGameDateKey(game.date) === todayKey)
            .sort((a, b) => new Date(a.date) - new Date(b.date));
    }

    function panel(title, body, options = {}) {
        return `
            <section class="sb-panel${options.className ? " " + options.className : ""}">
                <header class="sb-panel-head">
                    <h2 class="sb-panel-title">${title}</h2>
                    ${options.meta ? `<span class="sb-panel-meta">${options.meta}</span>` : ""}
                </header>
                ${body}
            </section>
        `;
    }


    // -------------------------------------------------
    // Panel: today's referees, in kickoff order
    //
    // Always today (Icelandic time), whatever day tab, gender or
    // competition filter is selected: later days often have no
    // referees published yet. Matches already played today stay.
    // -------------------------------------------------

    function renderDayPanel() {
        const games = getTodayGames();
        const dateText = formatIcelandicDate(new Date().toISOString());

        const referees = games
            .map(game => ({
                game,
                referee: (game.officials || []).find(
                    official =>
                        (official.role || "").trim().toLowerCase() === "dómari"
                )
            }))
            .filter(item => item.referee?.name)
            .sort((a, b) =>
                new Date(a.game.date) - new Date(b.game.date) ||
                a.referee.name.localeCompare(b.referee.name, "is")
            );

        const visibleLimit = 8;
        const canCollapse = referees.length > visibleLimit + 1;

        const refereeList = referees.length
            ? `
                <ul class="sb-referee-list${canCollapse && !showAllReferees ? " is-collapsed" : ""}">
                    ${referees.map(({ game, referee }, index) => `
                        <li${canCollapse && index >= visibleLimit ? ' class="sb-extra"' : ""}>
                            <button
                                type="button"
                                class="sb-referee"
                                data-search-term="${escapeHtml(referee.name)}"
                                data-game-id="${escapeHtml(String(game.id ?? `${game.date}|${game.home}|${game.away}`))}"
                                aria-haspopup="menu"
                                aria-expanded="false"
                            >
                                ${createAvatar(referee.name)}
                                <span class="sb-referee-text">
                                    <span class="sb-referee-name">${escapeHtml(referee.name)}</span>
                                    <span class="sb-referee-game">
                                        ${escapeHtml(teamDisplayName(game.home))} – ${escapeHtml(teamDisplayName(game.away))}
                                    </span>
                                </span>
                                <span class="sb-referee-time">${formatTime(game.date)}</span>
                            </button>
                        </li>
                    `).join("")}
                </ul>
                ${
                    canCollapse
                        ? `<div class="sb-links">
                               <button type="button" class="sb-link" data-sb-toggle-referees>
                                   ${showAllReferees ? 'Sýna færri <span class="v3-chevron is-inline is-up" aria-hidden="true"></span>' : `Sýna alla (${referees.length}) <span class="v3-chevron is-inline" aria-hidden="true"></span>`}
                               </button>
                           </div>`
                        : ""
                }
            `
            : `<p class="sb-empty">${
                games.length
                    ? "Dómarar hafa ekki verið birtir fyrir leiki dagsins."
                    : "Engir leikir eru á dagskrá í dag."
            }</p>`;

        return panel(
            "Dómarar dagsins",
            refereeList,
            { meta: escapeHtml(dateText), className: "sb-panel-day" }
        );
    }


    // -------------------------------------------------
    // Panel: upcoming matches
    //
    // Always the next five matches after the actual current time,
    // across all competitions and genders. Independent of the
    // selected day, the filters and the search: Dómarar dagsins
    // follows the selected day, Næstu leikir follows the clock.
    // A match leaves the list once its kickoff time has passed.
    // -------------------------------------------------

    const UPCOMING_LIMIT = 5;

    // Every match the page has loaded (games.json, and the archive once
    // it is in), each once
    function getKnownGames() {
        const byId = new Map();

        [...upcomingGames, ...allGames].forEach(game => {
            const key = game.id ?? `${game.date}|${game.home}|${game.away}`;
            if (!byId.has(key)) byId.set(key, game);
        });

        return [...byId.values()];
    }

    // Finished or called-off matches never count as upcoming, even
    // when KSÍ's kickoff time is still ahead (e.g. a moved match)
    const NOT_UPCOMING_STATUS = /^(PLAYED|FINISHED|COMPLETED|CANCELL?ED|ABANDONED|POSTPONED)$/i;

    function getNextGames(now = Date.now()) {
        return getKnownGames()
            .filter(game => {
                const kickoff = new Date(game.date).getTime();
                return Number.isFinite(kickoff) && kickoff > now &&
                    !NOT_UPCOMING_STATUS.test(String(game.status || "").trim());
            })
            .sort((a, b) =>
                new Date(a.date) - new Date(b.date) ||
                String(a.home).localeCompare(String(b.home), "is")
            )
            .slice(0, UPCOMING_LIMIT);
    }

    function renderUpcomingPanel() {
        const upcoming = getNextGames();

        const body = upcoming.length
            ? `
                <ul class="sb-list">
                    ${upcoming.map(game => {
                        // The whole row goes to the match's card (by match
                        // id, js/home-nav.js showCard) – any day, also
                        // beyond the five day tabs.
                        const gameKey = String(game.id ?? `${game.date}|${game.home}|${game.away}`);

                        return `
                            <li>
                                <button class="sb-upcoming" type="button" data-upcoming-id="${escapeHtml(gameKey)}">
                                    <span class="sb-upcoming-when">
                                        <span>${formatIcelandicDate(game.date)}</span>
                                        <strong>${formatTime(game.date)}</strong>
                                    </span>
                                    <span class="sb-upcoming-teams">
                                        ${escapeHtml(teamDisplayName(game.home))} – ${escapeHtml(teamDisplayName(game.away))}
                                    </span>
                                    <span class="sb-upcoming-comp">
                                        ${escapeHtml(cleanCompetitionName(game.competition))}
                                    </span>
                                </button>
                            </li>
                        `;
                    }).join("")}
                </ul>
            `
            : `<p class="sb-empty">Engir leikir eru skráðir hjá KSÍ næstu daga.</p>`;

        return panel("Næstu leikir", body, { className: "sb-panel-upcoming" });
    }

    // Keep Næstu leikir current as time passes: when the first listed
    // kickoff passes, at least once a minute (the day tabs move at
    // midnight), and when the tab is shown again. Only this panel is
    // replaced, and only when it changes, so nothing else is disturbed
    // (an open name menu in Dómarar dagsins stays open).
    let upcomingTimer = null;
    let renderedDayKey = null;

    function scheduleUpcomingRefresh() {
        clearTimeout(upcomingTimer);

        if (!desktopQuery.matches) return;

        const next = getNextGames()[0];
        const untilKickoff = next ? new Date(next.date).getTime() - Date.now() + 250 : Infinity;

        upcomingTimer = setTimeout(refreshUpcoming, Math.max(250, Math.min(untilKickoff, 60000)));
    }

    function refreshUpcoming() {
        // A new day (midnight in Iceland): Dómarar dagsins moves on too
        if (renderedDayKey && renderedDayKey !== getTodayKey()) {
            renderSidebar();
            return;
        }

        const current = document.querySelector(".sb-panel-upcoming");

        if (current) {
            const html = renderUpcomingPanel().trim();

            if (current.outerHTML.replace(/\s+/g, " ") !== html.replace(/\s+/g, " ")) {
                const holder = document.createElement("div");
                holder.innerHTML = html;
                current.replaceWith(holder.firstElementChild);
            }
        }

        scheduleUpcomingRefresh();
    }

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") refreshUpcoming();
    });


    // -------------------------------------------------
    // Render
    // -------------------------------------------------

    function renderSidebar() {
        renderQueued = false;

        if (!desktopQuery.matches) {
            sidebar.innerHTML = "";
            if (leftSidebar) leftSidebar.innerHTML = "";
            return;
        }

        const useLeft = Boolean(leftSidebar) && wideQuery.matches;
        renderedDayKey = getTodayKey();

        if (leftSidebar) leftSidebar.innerHTML = useLeft ? renderDayPanel() : "";

        sidebar.innerHTML =
            (useLeft ? "" : renderDayPanel()) +
            renderUpcomingPanel();

        scheduleUpcomingRefresh();
    }

    function queueRender() {
        if (renderQueued) return;

        renderQueued = true;
        requestAnimationFrame(renderSidebar);
    }


    // Re-render whenever app.js re-renders the games list
    // (day change, gender/competition filter, search, data load).
    new MutationObserver(queueRender).observe(
        document.getElementById("games-container"),
        { childList: true }
    );

    desktopQuery.addEventListener("change", queueRender);
    wideQuery.addEventListener("change", queueRender);


    // -------------------------------------------------
    // Sidebar-only interactions
    // -------------------------------------------------

    document.addEventListener("click", event => {
        if (event.target.closest("[data-sb-toggle-referees]")) {
            showAllReferees = !showAllReferees;
            renderSidebar();
            return;
        }

        // Næstu leikir: go to the match's card on the page (no overlay)
        const upcoming = event.target.closest(".sb-upcoming[data-upcoming-id]");
        if (upcoming) HomeNav.showCard(upcoming.dataset.upcomingId);
    });


    queueRender();

})();
