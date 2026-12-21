// =====================================================
// Leikskýrsla – the match report
//
// Shared by the homepage (the "Leikskýrsla" button on a match card)
// and "Hverjir dæma hvar?" (the score in Leikjasaga). The report is
// data/match-reports/<id>.json; the markup is the homepage's and the
// design comes from style.css and css/v3.css.
//
//   MatchReport.open(id, fallback)  – fallback { home, away, homeLogo,
//                                     awayLogo, score } is shown with a
//                                     note when the match has no report
//   MatchReport.requestClose()      – ×, Escape and swipe
//   MatchReport.historyUrl          – set by a page that wants a history
//                                     entry per report (browser back
//                                     closes it); unset on the homepage
//
// 3.6: Dómarateymi under the score – the officials assigned to the match,
// from the match data the page has already loaded (the report files have
// no officials): Leikir's allGames, Hverjir dæma hvar?'s archive. Nothing
// is downloaded for it; a match the page does not hold shows no section.
// =====================================================

(() => {
    const MISSING_TEXT = "Leikskýrsla er ekki aðgengileg fyrir þennan leik.";

    let lockedBefore = false;   // page was already locked (e.g. Leikjasaga)
    let pushed = false;          // the open report has its own history entry
    let returnFocus = null;      // keyboard use only: × gets focus, then back
    let openToken = 0;

    const esc = value =>
        String(value ?? "").replace(/[&<>'"]/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
        }[char]));

    function teamLogo(logoUrl, teamName) {
        if (logoUrl) {
            return `
      <img
        src="${logoUrl}"
        alt="${teamName} merki"
        loading="lazy"
      >
    `;
        }
        return String(teamName || "").trim().charAt(0).toUpperCase() || "?";
    }

    function ensureOverlay() {
        let overlay = document.getElementById("match-report-overlay");
        if (!overlay) {
            document.body.insertAdjacentHTML("beforeend", `
<div class="match-report-overlay" id="match-report-overlay" hidden>
  <div class="match-report-modal" role="dialog" aria-modal="true" aria-label="Leikskýrsla">
    <button class="match-report-close" id="match-report-close" type="button" aria-label="Loka leikskýrslu">×</button>
    <div id="match-report-content"></div>
  </div>
</div>`);
            overlay = document.getElementById("match-report-overlay");
        }
        return overlay;
    }

    // The match's record in the data the page already has
    let gameIndex = { sources: [], map: new Map() };
    function findGame(matchId) {
        const sources = [
            typeof allGames !== "undefined" ? allGames : null,
            typeof overallArchiveGames !== "undefined" ? overallArchiveGames : null,
        ].filter(Array.isArray);
        if (sources.length !== gameIndex.sources.length || sources.some((list, i) => list !== gameIndex.sources[i] || list.length !== gameIndex.sizes[i])) {
            const map = new Map();
            sources.forEach(list => list.forEach(game => { if (game?.id != null && !map.has(String(game.id))) map.set(String(game.id), game); }));
            gameIndex = { sources, sizes: sources.map(list => list.length), map };
        }
        return gameIndex.map.get(String(matchId)) || null;
    }

    function crewSection(matchId) {
        if (typeof MatchHistory === "undefined" || !MatchHistory.crewHtml) return "";
        return MatchHistory.crewHtml(findGame(matchId), { variant: "report" });
    }

    function isOpen() {
        const overlay = document.getElementById("match-report-overlay");
        return Boolean(overlay && !overlay.hidden);
    }

    function headerHtml(home, away, homeLogo, awayLogo, scoreText) {
        return `
    <div class="match-report-header">
    <div class="match-report-team">
        <div class="match-report-team-logo">${teamLogo(homeLogo, home)}</div>
        <div class="match-report-team-name">${home}</div>
    </div>
    <div class="match-report-score-wrap">
    <div class="match-report-score">${scoreText}</div>
</div>
    <div class="match-report-team">
        <div class="match-report-team-logo">${teamLogo(awayLogo, away)}</div>
        <div class="match-report-team-name">${away}</div>
    </div>
</div>`;
    }

    // The homepage's report markup, unchanged
    function renderReport(report, content) {
        const home = teamDisplayName(report.homeTeam?.name || "");
        const away = teamDisplayName(report.awayTeam?.name || "");

        const homePicture = report.homeTeam?.picture || "";
        const awayPicture = report.awayTeam?.picture || "";

        const homeLogo = homePicture
            ? `https://comet.ksi.is/file?id=${homePicture}`
            : "";

        const awayLogo = awayPicture
            ? `https://comet.ksi.is/file?id=${awayPicture}`
            : "";
        const homeScore = report.homeTeamResult?.current ?? "";
        const awayScore = report.awayTeamResult?.current ?? "";
        const events = report.events || [];
        const matchEvents = events.filter(
            event => event.matchPhase?.fcdName !== "PEN"
        );

        const penaltyEvents = events.filter(
            event => event.matchPhase?.fcdName === "PEN"
        );

        let runningHomeScore = 0;
        let runningAwayScore = 0;

        const timelineHtml = matchEvents.map((matchEvent, index) => {
            const minute = matchEvent.displayMinute || "";
            const isAfterMatch =
          matchEvent.matchPhase?.fcdName === "AFTER_THE_MATCH" || !minute;
            const type = matchEvent.eventType?.fcdName || "";
            if (
            type === "END" &&
            matchEvent.matchPhase?.fcdName === "FIRST_HALF"
        ) {
            return `
                <div class="timeline-phase-row">
                    <div class="timeline-phase-marker">HT</div>
                </div>
            `;
        }

        if (
            type === "START" ||
            type === "END" ||
            type === "FULL_TIME"
        ) {
            return "";
        }

            const player = matchEvent.player?.name || "";
            const teamOfficial = matchEvent.teamOfficial?.name || "";
            const player2 = matchEvent.player2?.name || "";
            const side =
            type === "OWN_GOAL"
                ? (matchEvent.homeTeam ? "away" : "home")
                : (matchEvent.homeTeam ? "home" : "away");
            const phase = matchEvent.matchPhase?.fcdName || "";
            let scoreProgress = "";
            
            const previousPhase =
                index > 0
                    ? matchEvents[index - 1].matchPhase?.fcdName || ""
                    : "";

        let phaseMarker = "";

        if (
            phase === "SECOND_HALF" &&
            previousPhase === "FIRST_HALF"
        ) {
            phaseMarker = `
                <div class="timeline-phase-row">
                    <div class="timeline-phase-marker">HT</div>
                </div>
            `;
        }
        if (
            phase === "FIRST_ET" &&
            previousPhase === "SECOND_HALF"
        ) {
            phaseMarker = `
                <div class="timeline-phase-row">
                    <div class="timeline-phase-marker">ET</div>
                </div>
            `;
        }
        if (
          phase === "AFTER_THE_MATCH" &&
          previousPhase !== "AFTER_THE_MATCH"
        ) {
          phaseMarker = `
            <div class="timeline-phase-row">
              <div class="timeline-phase-marker">LEIK LOKIÐ</div>
            </div>
          `;
        }

            let symbol = "";
            let text = player || teamOfficial;

            if (type === "GOAL") {
            symbol = `<span class="goal-ball">⚽</span>`;

            if (matchEvent.homeTeam) {
                runningHomeScore += 1;
            } else {
                runningAwayScore += 1;
            }

            scoreProgress = `${runningHomeScore} - ${runningAwayScore}`;

            } else if (type === "OWN_GOAL") {
            symbol = `
                <span class="own-goal-symbol">
                    <span class="own-goal-ball">⚽</span>
                    <span class="own-goal-label">S.M</span>
                </span>
            `;

            if (matchEvent.homeTeam) {
                runningAwayScore += 1;
            } else {
                runningHomeScore += 1;
            }

            scoreProgress = `${runningHomeScore} - ${runningAwayScore}`;

        } else if (type === "PENALTY") {
            symbol = "⚽";
            text = `${player} (víti)`;

            if (matchEvent.homeTeam) {
                runningHomeScore += 1;
            } else {
                runningAwayScore += 1;
            }

            scoreProgress = `${runningHomeScore} - ${runningAwayScore}`;
            } else if (type === "PENALTY_FAILED") {
            symbol = '<span class="penalty-failed-icon">×</span>';
            text = `${player} (víti)`;
            } else if (type === "YELLOW") {
            symbol = `<span class="event-card-icon yellow-card"></span>`;

            if (!player && teamOfficial) {
                text = `${teamOfficial}<span class="match-report-official-label">Liðsstjórn</span>`;
            }
            } else if (type === "SECOND_YELLOW") {
            symbol = `
                <span class="second-yellow-symbol">
                    <span class="event-card-icon yellow-card"></span>
                    <span class="event-card-icon red-card"></span>
                </span>
            `;

            if (!player && teamOfficial) {
                text = `${teamOfficial}<span class="match-report-official-label">Liðsstjórn</span>`;
            }

        } else if (type === "RED" || type === "EXPULSION") {
            symbol = `<span class="event-card-icon red-card"></span>`;

            if (!player && teamOfficial) {
                text = `${teamOfficial}<span class="match-report-official-label">Liðsstjórn</span>`;
            }
            } else if (type === "SUBSTITUTION") {

              const supportedTypes = [
                "GOAL",
                "OWN_GOAL",
                "PENALTY",
                "PENALTY_FAILED",
                "YELLOW",
                "SECOND_YELLOW",
                "RED",
                "EXPULSION",
                "SUBSTITUTION",
            ];

            if (!supportedTypes.includes(type)) {
            return phaseMarker || "";
            }  
            
            return `
            ${phaseMarker}

            <div class="timeline-row ${side}">

                <div class="timeline-event-card substitution-event">

                    <div class="substitution-details">

                        <div class="substitution-in">
                            <span class="sub-arrow">↑</span>
                            <span>${player}</span>
                        </div>

                        <div class="substitution-out">
                            <span class="sub-arrow">↓</span>
                            <span>${player2}</span>
                        </div>

                    </div>

                </div>

                <div class="timeline-minute">
            ${isAfterMatch ? "LEIK LOKIÐ" : minute}
        </div>

            </div>
        `;
        }
            return `
            ${phaseMarker}

            <div class="timeline-row ${side}">

                <div class="timeline-event-card">

            <div class="match-report-event-main">
                <span class="match-report-event-text">${text}</span>
                <span class="match-report-symbol">${symbol}</span>
            </div>

            ${
                scoreProgress
                    ? `<div class="match-report-score-progress">${scoreProgress}</div>`
                    : ""
            }
            ${
                matchEvent.ksiCorrection
                    ? `<div class="match-report-correction-note" data-ksi-correction="${esc(matchEvent.ksiCorrection.id)}">${esc(matchEvent.ksiCorrection.displayNote)}</div>`
                    : ""
            }

        </div>

                <div class="timeline-minute">
                    ${minute}
                </div>

            </div>
        `;
        }).join("");
        const homePenaltyScore = penaltyEvents.filter(
            event =>
                event.homeTeam &&
                event.eventType?.fcdName === "PENALTY_GOAL"
        ).length;

        const awayPenaltyScore = penaltyEvents.filter(
            event =>
                !event.homeTeam &&
                event.eventType?.fcdName === "PENALTY_GOAL"
        ).length;

        // A shoot-out KSÍ recorded as ordinary penalties (data/ksi-corrections.json):
        // out of the timeline, shown without a result – none is inferred
        const correctedShootout = report.ksiShootout && penaltyEvents.length === 0
            ? `
                    <div class="penalty-result" data-ksi-correction="${esc(report.ksiShootout.correction?.id)}">
                        <div class="penalty-result-label">VÍTASPYRNUKEPPNI</div>
                        <div class="match-report-correction-note">${esc(report.ksiShootout.correction?.displayNote)}</div>
                    </div>
                `
            : "";

        const penaltyResultHtml = correctedShootout || (
            penaltyEvents.length > 0
                ? `
                    <div class="penalty-result">
                        <div class="penalty-result-label">VÍTI</div>
                        <div class="penalty-result-score">
                            ${homePenaltyScore} - ${awayPenaltyScore}
                        </div>
                    </div>
                `
                : "");

        content.innerHTML = `
            <div class="match-report-header">

            <div class="match-report-team">
                <div class="match-report-team-logo">
                    ${teamLogo(homeLogo, home)}
                </div>

                <div class="match-report-team-name">
                    ${home}
                </div>
            </div>

            <div class="match-report-score-wrap">
            <div class="match-report-score">
                ${homeScore} - ${awayScore}
            </div>
        </div>

            <div class="match-report-team">
                <div class="match-report-team-logo">
                    ${teamLogo(awayLogo, away)}
                </div>

                <div class="match-report-team-name">
                    ${away}
                </div>
            </div>

        </div>
            ${crewSection(report.id)}
            <div class="match-report-timeline">
            ${timelineHtml}
        </div>

        ${penaltyResultHtml}
        `;

    }

    function renderMissing(fallback, content, matchId) {
        const info = fallback || {};
        content.innerHTML = `
${headerHtml(esc(teamDisplayName(info.home)), esc(teamDisplayName(info.away)), esc(info.homeLogo), esc(info.awayLogo), esc(info.score || ""))}
    ${crewSection(matchId)}
    <p class="match-report-missing">${MISSING_TEXT}</p>`;
    }

    function show(overlay, matchId, keyboard) {
        if (overlay.hidden) {
            lockedBefore = document.body.classList.contains("modal-open");
            returnFocus = keyboard ? document.activeElement : null;
        }
        overlay.hidden = false;
        document.body.classList.add("modal-open");

        if (typeof MatchReport.historyUrl === "function" && !pushed) {
            history.pushState({ ...(history.state || {}), matchReport: String(matchId) }, "", MatchReport.historyUrl(matchId));
            pushed = true;
        }
        if (keyboard) overlay.querySelector("#match-report-close")?.focus({ preventScroll: true });
    }

    // report: the match report when the caller already has it (Dómaraprófíll
    // has loaded it for its statistics) – no second download
    async function open(matchId, fallback, { keyboard = false, report: known = null } = {}) {
        if (!matchId) return;
        const token = ++openToken;
        const overlay = ensureOverlay();
        const content = document.getElementById("match-report-content");
        if (!content) return;

        let report = known;
        if (!report) {
            try {
                const response = await fetch(`data/match-reports/${encodeURIComponent(matchId)}.json`);
                if (response.ok) report = await response.json();
            } catch (error) {
                console.log("Could not load match report:", error);
            }
        }
        // KSÍ's own report with the documented corrections marked
        // (data/ksi-corrections.json): a mis-recorded shoot-out out of the
        // timeline, an event not counted in statistics labelled as such
        if (report && typeof KsiCorrections !== "undefined") {
            await KsiCorrections.ready();
            report = KsiCorrections.forDisplay(report);
        }
        if (token !== openToken) return;

        if (report) {
            renderReport(report, content);
            overlay.dataset.matchId = matchId;
            delete overlay.dataset.missing;
        } else if (fallback) {
            renderMissing(fallback, content, matchId);
            overlay.dataset.matchId = matchId;
            overlay.dataset.missing = "true";
        } else {
            // Homepage behaviour: nothing to show
            console.log("Could not load match report:", matchId);
            return;
        }

        const modal = overlay.querySelector(".match-report-modal");
        if (modal) modal.scrollTop = 0;
        show(overlay, matchId, keyboard);
    }

    // Hide the report; the page under it (Leikjasaga with its scroll
    // position) is left exactly as it was.
    function finishClose() {
        const overlay = document.getElementById("match-report-overlay");
        if (!overlay || overlay.hidden) return;
        openToken++;
        overlay.hidden = true;
        if (!lockedBefore) document.body.classList.remove("modal-open");
        pushed = false;
        const target = returnFocus;
        returnFocus = null;
        if (target?.isConnected) target.focus({ preventScroll: true });
    }

    // ×, Escape and swipe: close now, then drop the report's own history
    // entry so browser back and × agree.
    function requestClose() {
        if (!isOpen()) return;
        const unwind = pushed && Boolean(history.state?.matchReport);
        finishClose();
        if (unwind) history.back();
    }

    const MatchReport = { open, close: finishClose, requestClose, isOpen, historyUrl: null };
    window.MatchReport = MatchReport;

    document.addEventListener("click", event => {
        if (event.target.closest("#match-report-close")) {
            event.preventDefault();
            requestClose();
            return;
        }

        const button = event.target.closest(".match-report-button, [data-report-id]");
        if (!button) return;

        event.preventDefault();
        event.stopPropagation();

        const matchId = button.dataset.matchId || button.dataset.reportId;
        let fallback = null;
        if (button.dataset.reportId) {
            fallback = {
                home: button.dataset.home,
                away: button.dataset.away,
                homeLogo: button.dataset.homeLogo,
                awayLogo: button.dataset.awayLogo,
                score: button.dataset.score || button.textContent.trim(),
            };
        }
        // detail 0: Enter / Space on the button
        open(matchId, fallback, { keyboard: event.detail === 0 });
    });

    // Escape closes the report first; the page's own Escape handling
    // (Leikjasaga) skips a handled event.
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !isOpen()) return;
        event.preventDefault();
        requestClose();
    });

    window.addEventListener("popstate", () => {
        if (pushed && isOpen() && !history.state?.matchReport) {
            pushed = false;
            finishClose();
        }
    });

    // -----------------------------
    // Mobile edge swipe to close
    // Top edge -> swipe DOWN, bottom edge -> swipe UP
    // -----------------------------
        let matchReportTouchStartY = 0;
        let matchReportSwipeY = 0;
        let matchReportIsSwiping = false;
        let matchReportSwipeDirection = null;

        document.addEventListener("touchstart", event => {
            if (window.innerWidth > 600) return;

            const overlay = document.getElementById("match-report-overlay");
            const modal = event.target.closest(".match-report-modal");

            if (!overlay || overlay.hidden || !modal) return;

            const rect = modal.getBoundingClientRect();
            const touchY = event.touches[0].clientY;

            const distanceFromTop = touchY - rect.top;
            const distanceFromBottom = rect.bottom - touchY;

            const inTopSwipeArea = distanceFromTop <= 160;
            const inBottomSwipeArea = distanceFromBottom <= 140;

            if (!inTopSwipeArea && !inBottomSwipeArea) return;

            matchReportTouchStartY = touchY;
            matchReportSwipeY = 0;
            matchReportIsSwiping = true;

            if (inTopSwipeArea) {
                matchReportSwipeDirection = "down";
            } else {
                matchReportSwipeDirection = "up";
            }

            modal.classList.add("swiping");
        }, { passive: true });


        document.addEventListener("touchmove", event => {
            if (!matchReportIsSwiping) return;

            const modal = document.querySelector(".match-report-modal");
            if (!modal) return;

            const currentY = event.touches[0].clientY;
            const deltaY = currentY - matchReportTouchStartY;

            // TOP: only allow downward movement
            if (
                matchReportSwipeDirection === "down" &&
                deltaY < 0
            ) {
                return;
            }

            // BOTTOM: only allow upward movement
            if (
                matchReportSwipeDirection === "up" &&
                deltaY > 0
            ) {
                return;
            }

            matchReportSwipeY = deltaY;

            const progress = Math.min(
                Math.abs(deltaY) / 220,
                1
            );

            modal.style.transform =
                `translateY(${deltaY}px) scale(${1 - progress * 0.018})`;

            modal.style.opacity =
                `${1 - progress * 0.12}`;

            event.preventDefault();
        }, { passive: false });


        document.addEventListener("touchend", () => {
            if (!matchReportIsSwiping) return;

            const overlay = document.getElementById("match-report-overlay");
            const modal = document.querySelector(".match-report-modal");

            matchReportIsSwiping = false;

            if (!modal || !overlay) return;

            modal.classList.remove("swiping");

            const shouldCloseDown =
                matchReportSwipeDirection === "down" &&
                matchReportSwipeY > 90;

            const shouldCloseUp =
                matchReportSwipeDirection === "up" &&
                matchReportSwipeY < -90;

            if (shouldCloseDown || shouldCloseUp) {

                modal.style.transition =
                    "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease";

                modal.style.transform = shouldCloseDown
                    ? "translateY(110vh) scale(0.98)"
                    : "translateY(-110vh) scale(0.98)";

                modal.style.opacity = "0";

                setTimeout(() => {
                    requestClose();

                    modal.style.transition = "";
                    modal.style.transform = "";
                    modal.style.opacity = "";
                }, 260);

            } else {

                modal.style.transition =
                    "transform 280ms cubic-bezier(0.34, 1.35, 0.64, 1), opacity 220ms ease";

                modal.style.transform = "translateY(0) scale(1)";
                modal.style.opacity = "1";

                setTimeout(() => {
                    modal.style.transition = "";
                    modal.style.transform = "";
                    modal.style.opacity = "";
                }, 280);
            }

            matchReportSwipeY = 0;
            matchReportSwipeDirection = null;
        });




})();
