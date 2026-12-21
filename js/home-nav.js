// =====================================
// HOMEPAGE HISTORY (Leikir)
//
// A name search or a referee profile opened from the Leikir page gets
// its own browser history entry. Leaving the page view first saves its
// exact state into the current entry: the selected day, filters, search
// text, open year sections in search results, and the match card the
// name was on (with its position on screen). Browser back, "Til baka",
// swipe-to-close, Escape and the search's × all return through history,
// so the page comes back as it was, on the same match card.
//
// No URL changes: the entries only carry state. Leikskýrsla keeps its
// own entries on top of these (js/match-report.js); its states carry the
// entry they were opened from, so closing a report changes nothing here.
// =====================================

const HomeNav = (() => {
  const memory = new Map();   // entry id -> latest saved state
  let counter = 0;
  const newId = () => `home-${Date.now().toString(36)}-${++counter}`;

  // The view on screen and the history entry that holds it
  let current = { view: "page", id: newId() };

  const headerBottom = () => {
    const header = document.querySelector(".site-header");
    return header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
  };

  // The match card to come back to: the one the name was on, else the
  // first card at the top of the screen.
  function anchorCard(from) {
    const own = from?.closest?.(".fixture-card[data-game-key]");
    if (own && own.getClientRects().length) {
      return { key: own.dataset.gameKey, top: own.getBoundingClientRect().top };
    }

    const limit = headerBottom() + 1;
    const card = [...gamesContainer.querySelectorAll(".fixture-card[data-game-key]")]
      .find(element => element.getClientRects().length && element.getBoundingClientRect().bottom > limit);

    return card ? { key: card.dataset.gameKey, top: card.getBoundingClientRect().top } : null;
  }

  function capturePage(from) {
    return {
      search: searchInput.value,
      day: selectedDayOffset,
      tab: [...dateTabs].findIndex(tab => tab.classList.contains("active")),
      before: activeDayBeforeSearch,
      gender: selectedGender,
      competition: selectedCompetition,
      years: [...gamesContainer.querySelectorAll("[data-search-year-toggle]")]
        .map(toggle => [toggle.dataset.searchYearToggle, toggle.classList.contains("is-open")]),
      anchor: anchorCard(from),
      y: window.scrollY,
    };
  }

  function profileSeason() {
    return document.querySelector(".referee-profile-overlay-v2 .rp-season.is-active")?.dataset.profileSeason
      || document.querySelector("#refereeSeasonSelect")?.value
      || undefined;
  }

  const profileOpen = () => Boolean(document.querySelector(".referee-profile-overlay-v2"));

  // Save the view on screen into its history entry
  function save(from) {
    const entry = current.view === "profile"
      ? { ...current, season: profileSeason() }
      : { view: "page", id: current.id, term: current.term, fromSearch: current.fromSearch, snap: capturePage(from) };

    memory.set(entry.id, entry);
    history.replaceState({ ...(history.state || {}), homeNav: entry }, "");
  }

  function push(entry) {
    current = entry;
    memory.set(entry.id, entry);
    history.pushState({ homeNav: entry }, "");
  }

  function scrollInstant(top) {
    window.scrollTo({ top: Math.max(0, top), left: 0, behavior: "instant" });
  }

  async function restorePage(entry) {
    const snap = entry.snap;

    document.body.classList.remove("modal-open");
    if (typeof endProfileBoot === "function") endProfileBoot();

    if (!snap) {
      // Never saved (e.g. reached with the forward button): run it again
      if (entry.term) {
        await runSearchFor(entry.term);
      } else {
        renderGamesForSelectedDay();
      }
      return;
    }

    searchInput.value = snap.search;
    searchClear.hidden = !snap.search;
    searchSuggestions.hidden = true;
    searchSuggestions.innerHTML = "";
    searchBackdrop.hidden = true;

    selectedDayOffset = snap.day;
    selectedGender = snap.gender;
    selectedCompetition = snap.competition;
    activeDayBeforeSearch = snap.before;

    dateTabs.forEach((tab, index) => tab.classList.toggle("active", index === snap.tab));
    if (typeof syncGenderDropdown === "function") syncGenderDropdown();
    if (typeof updateFilterIndicator === "function") updateFilterIndicator();

    if (snap.search && typeof loadArchives === "function") {
      await loadArchives().catch(() => {});
    }

    renderGamesForSelectedDay();
    if (typeof moveActiveDayIndicator === "function") moveActiveDayIndicator();

    // Year sections in search results as they were
    const open = new Map(snap.years);
    gamesContainer.querySelectorAll("[data-search-year-toggle]").forEach(toggle => {
      const wanted = open.get(toggle.dataset.searchYearToggle);
      if (wanted !== undefined && wanted !== toggle.classList.contains("is-open")) toggle.click();
    });

    // Back on the same match card, at the same place on screen
    const card = snap.anchor
      ? gamesContainer.querySelector(`.fixture-card[data-game-key="${CSS.escape(snap.anchor.key)}"]`)
      : null;

    if (card && card.getClientRects().length) {
      pinCard(snap.anchor);
    } else {
      scrollInstant(snap.y);
    }
  }

  // Scores from the match reports are filled into the cards after they
  // render (updateGameCardResultsFromReports, app.js), so cards above can
  // still grow. Keep the card in place while that settles, until the
  // reader scrolls, touches or types (at most a few seconds).
  let unpin = null;

  function pinCard(anchor) {
    unpin?.();

    const place = () => {
      const card = gamesContainer.querySelector(`.fixture-card[data-game-key="${CSS.escape(anchor.key)}"]`);
      if (!card || !card.getClientRects().length) return;
      const off = card.getBoundingClientRect().top - anchor.top;
      if (Math.abs(off) > 0.5) scrollInstant(window.scrollY + off);
    };

    place();

    const observer = new ResizeObserver(place);
    observer.observe(gamesContainer);
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];
    const timer = setTimeout(() => unpin?.(), 2500);

    unpin = () => {
      observer.disconnect();
      clearTimeout(timer);
      inputs.forEach(type => removeEventListener(type, unpin, true));
      unpin = null;
    };
    inputs.forEach(type => addEventListener(type, unpin, { capture: true, passive: true }));
  }

  window.addEventListener("popstate", event => {
    const entry = event.state?.homeNav;

    // Not ours, or the same view (e.g. Leikskýrsla closed over it)
    if (!entry || entry.id === current.id) return;

    // A Leikskýrsla opened on this page has no history entry of its own
    // (js/match-report.js): back closes the report only, and the view
    // under it stays, with its entry put back.
    if (window.MatchReport?.isOpen?.() && !history.state?.matchReport) {
      window.MatchReport.close();
      const stay = current.view === "profile" ? { ...current, season: profileSeason() } : (memory.get(current.id) || current);
      history.pushState({ homeNav: stay }, "");
      return;
    }

    // Keep the view being left, for the forward button
    if (current.view === "profile") {
      memory.set(current.id, { ...current, season: profileSeason() });
    } else if (!profileOpen()) {
      memory.set(current.id, { ...current, snap: capturePage() });
    }

    const target = memory.get(entry.id) || entry;
    current = { ...target };

    if (target.view === "profile") {
      renderRefereeProfileV2(target.name, target.season).catch(error => console.error(error));
    } else {
      restorePage(target).catch(error => console.error(error));
    }
  });

  return {
    // Name search (official name, Dómarar dagsins, the menu's Sýna alla leiki)
    search(term, from = null) {
      if (!term) return;
      const fromSearch = Boolean(searchInput.value.trim());
      if (!profileOpen()) save(from);
      push({ view: "page", id: newId(), term, fromSearch });
      return runSearchFor(term);
    },

    // Referee profile (the menu's Sjá prófíl, the search results' profile button)
    profile(name, from = null) {
      if (!name) return;
      if (!profileOpen()) save(from);
      push({ view: "profile", id: newId(), name });
      return renderRefereeProfileV2(name);
    },

    // "Til baka" / swipe / Escape on a profile opened here: true when handled
    closeProfile() {
      if (current.view !== "profile" || history.state?.homeNav?.id !== current.id) return false;
      history.back();
      return true;
    },

    // Sjá leikspjald (Dómarar dagsins) and Næstu leikir: bring that match's
    // card into view and mark it briefly. Found by match id. When the search
    // or a filter hides the card, the page goes to the match's day with the
    // filter that hides it cleared – also a day outside the five day tabs
    // (shown with no tab selected). No reload, no search.
    showCard(gameId) {
      if (!gameId) return false;

      const findCard = () => gamesContainer.querySelector(`.fixture-card[data-game-key="${CSS.escape(String(gameId))}"]`);
      let card = findCard();

      if (!card || !card.getClientRects().length) {
        const game = [...upcomingGames, ...allGames].find(g => String(g.id ?? `${g.date}|${g.home}|${g.away}`) === String(gameId));
        if (!game) return false;

        // Days from today (Icelandic calendar dates, "YYYY-MM-DD")
        const dayOffset = Math.round(
          (Date.parse(getGameDateKey(game.date)) - Date.parse(getDateKey(new Date()))) / 86400000);
        if (!Number.isFinite(dayOffset)) return false;

        searchInput.value = "";
        searchClear.hidden = true;
        searchSuggestions.hidden = true;
        searchSuggestions.innerHTML = "";
        searchBackdrop.hidden = true;
        activeDayBeforeSearch = null;

        selectedDayOffset = dayOffset;
        dateTabs.forEach((tab, index) => tab.classList.toggle("active", index - 2 === dayOffset));

        if (selectedGender !== "all" && game.gender !== selectedGender) selectedGender = "all";
        if (selectedCompetition !== "all" && !gameInFilterCompetition(game, selectedCompetition)) selectedCompetition = "all";
        if (typeof syncGenderDropdown === "function") syncGenderDropdown();
        if (typeof updateFilterIndicator === "function") updateFilterIndicator();

        renderGamesForSelectedDay();
        if (typeof moveActiveDayIndicator === "function") moveActiveDayIndicator();

        card = findCard();
        if (!card) return false;
      }

      unpin?.();
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const top = window.scrollY + card.getBoundingClientRect().top - headerBottom() - 16;
      window.scrollTo({ top: Math.max(0, top), left: 0, behavior: reduce ? "instant" : "smooth" });

      card.classList.remove("is-located");
      void card.offsetWidth;  // restart the outline if it is already shown
      card.classList.add("is-located");
      clearTimeout(card._locatedTimer);
      card._locatedTimer = setTimeout(() => card.classList.remove("is-located"), 2400);
      return true;
    },

    // The search's × on a name search opened from the day view
    closeSearch() {
      if (current.view !== "page" || !current.term || current.fromSearch) return false;
      if (history.state?.homeNav?.id !== current.id) return false;
      history.back();
      return true;
    },
  };
})();

// 3.6: a name in Dómarateymi (Leikjasaga, Leikskýrsla – js/match-history.js)
// opens that person's profile in front of the current view, like the name
// menu's Sjá prófíl: an open Leikskýrsla (no history entry here) and the
// profile's Leikjasaga (its own entry) close first, so browser back returns
// to the view the list was opened from.
if (typeof MatchHistory !== "undefined") {
    MatchHistory.openProfile = async name => {
        if (!name) return;
        try {
            if (typeof loadArchives === "function") await loadArchives();
        } catch (error) {
            console.error("Villa við að sækja skjalasafn:", error);
        }
        if (window.MatchReport?.isOpen?.()) window.MatchReport.close();
        const go = () => HomeNav.profile(name);
        if (typeof ProfileCompetitionHistory !== "undefined" && ProfileCompetitionHistory.isOpen()) {
            ProfileCompetitionHistory.closeThen(go);
        } else {
            go();
        }
    };
}
