// openNames: the expanded referee rows – several may be open at once
const state = { data: null, year: null, league: null, role: "referees", openNames: new Set() };
// Seasons come from data/referee-stats.json (build_referee_stats.py), newest first.
function getStatsYears() {
  return Object.keys((state.data && state.data.seasons) || {})
    .filter(year => /^\d{4}$/.test(year))
    .sort((a, b) => b.localeCompare(a));
}
const ALL_LEAGUES = "__all_competitions__";

// -------------------------------------------------
// Page state in the URL
//   referee-stats.html?timabil=2026&keppni=Besta deild karla&hlutverk=domari&opinn=<name>[&opinn=<name>…]
// Every selection replaces the current history entry (no extra back
// steps), so a reload, a link or the browser's back button from a
// referee profile returns to the same view. The scroll position is kept
// in history.state. Leikjasaga adds its own entry (js/stats-history.js).
// -------------------------------------------------
const ROLE_SLUGS = { referees: "domari", assistants: "ad", fourthOfficials: "fjordi", topTen: "topp10" };
const STATS_RETURN_KEY = "domarar:stats-return";

function readUrlState() {
  const params = new URLSearchParams(location.search);
  return {
    year: params.get("timabil"),
    league: params.get("keppni") === "allar" ? ALL_LEAGUES : params.get("keppni"),
    role: Object.keys(ROLE_SLUGS).find(key => ROLE_SLUGS[key] === params.get("hlutverk")) || null,
    open: params.getAll("opinn"),
  };
}

function statsUrl(extra = {}) {
  const params = new URLSearchParams();
  if (state.year) params.set("timabil", state.year);
  if (state.league) params.set("keppni", state.league === ALL_LEAGUES ? "allar" : state.league);
  if (state.league) params.set("hlutverk", ROLE_SLUGS[state.role]);
  state.openNames.forEach(name => params.append("opinn", name));
  Object.entries(extra).forEach(([key, value]) => params.set(key, value));
  return `${location.pathname}?${params}`;
}

function syncUrl() {
  if (!state.data) return;
  const url = statsUrl();
  history.replaceState({ ...(history.state || {}) }, "", url);
  try { sessionStorage.setItem(STATS_RETURN_KEY, url); } catch (error) { /* private mode */ }
}

function saveScroll() {
  if (!state.data) return;
  history.replaceState({ ...(history.state || {}), scrollY: Math.round(window.scrollY) }, "", location.href);
}

if ("scrollRestoration" in history) history.scrollRestoration = "manual";
let saveScrollTimer = 0;
window.addEventListener("scroll", () => {
  clearTimeout(saveScrollTimer);
  saveScrollTimer = setTimeout(saveScroll, 150);
}, { passive: true });
window.addEventListener("pagehide", saveScroll);
let overallArchivePromise = null;
let overallArchiveGames = null;
let previousRole = "referees";   // the role in a single competition, kept while in Allar keppnir
let inOverall = false;

// Allar keppnir by role: played matches as referee, assistant referee
// (1 and 2) or fourth official (with varadómari / reserve referee, as in
// overallTopTwenty), across every competition. A match counts once per
// official.
const OVERALL_ROLE_NAMES = {
  referees: ["dómari", "referee"],
  assistants: ["aðstoðardómari 1", "aðstoðardómari 2", "assistant referee 1", "assistant referee 2"],
  fourthOfficials: ["fjórði dómari", "varadómari", "fourth official", "reserve referee"],
};

function overallRoleRanking(year, roleKey) {
  const names = OVERALL_ROLE_NAMES[roleKey] || [];
  const people = new Map();
  (overallArchiveGames || [])
    // Reykjavíkurmót is not counted (js/competitions.js countsInStatistics)
    .filter(game => gameSeason(game) === String(year) && game.status === "PLAYED" && countsInStatistics(game))
    .forEach(game => {
      const seen = new Set();
      (game.officials || []).forEach(official => {
        if (!names.includes(String(official.role || "").toLowerCase())) return;
        const name = String(official.name || "").trim();
        if (!name) return;
        const key = official.personId != null
          ? `id:${official.personId}`
          : `name:${name.toLocaleLowerCase("is")}`;
        if (seen.has(key)) return;
        seen.add(key);
        const person = people.get(key) || { name, personId: official.personId ?? null, appearances: 0 };
        person.appearances += 1;
        people.set(key, person);
      });
    });
  return [...people.values()].sort((a, b) =>
    b.appearances - a.appearances || a.name.localeCompare(b.name, "is")
  );
}

// Count unique played matches per official, across all competitions and roles.
function overallTopTwenty(year) {
  const people = new Map();
  const games = (overallArchiveGames || []).filter(game =>
    gameSeason(game) === String(year) && game.status === "PLAYED" && countsInStatistics(game)
  );

  games.forEach(game => {
    const seen = new Set();
    (game.officials || []).forEach(official => {
      const role = String(official.role || "").toLowerCase();
      let roleKey;
      
if (
    role === "dómari" ||
    role === "referee"
) {
    roleKey = "referees";

} else if (
    role === "aðstoðardómari 1" ||
    role === "aðstoðardómari 2" ||
    role === "assistant referee 1" ||
    role === "assistant referee 2"
) {
    roleKey = "assistants";

} else if (
    role === "fjórði dómari" ||
    role === "varadómari" ||
    role === "fourth official" ||
    role === "reserve referee"
) {
    roleKey = "fourthOfficials";

} else {
    return;
}


      const name = String(official.name || "").trim();
      if (!name) return;
      const key = official.personId != null
        ? `id:${official.personId}`
        : `name:${name.toLocaleLowerCase("is")}`;
      if (seen.has(key)) return;
      seen.add(key);

      const person = people.get(key) || {
        name, personId: official.personId ?? null,
        appearances: 0,
        roleCounts: { referees: 0, assistants: 0, fourthOfficials: 0 }
      };
      person.appearances += 1;
      person.roleCounts[roleKey] += 1;
      people.set(key, person);
    });
  });

  
return [...people.values()]
    .sort((a, b) =>
        b.appearances - a.appearances ||
        b.roleCounts.referees - a.roleCounts.referees ||
        a.name.localeCompare(b.name, "is")
    )
    .slice(0, 20);

}

function loadOverallArchive() {
  if (overallArchivePromise) return overallArchivePromise;
  overallArchivePromise = fetch("data/archive.json", { cache: "no-store" })
    .then(response => {
      if (!response.ok) throw new Error("Could not load combined archive");
      return response.json();
    })
    .then(data => {
      if (!Array.isArray(data.games)) throw new Error("Archive is missing games");
      overallArchiveGames = data.games;
      if (state.league === ALL_LEAGUES) renderRanking();
    })
    .catch(error => {
      console.error(error);
      overallArchivePromise = null;
      if (state.league === ALL_LEAGUES) {
        els.ranking.innerHTML = '<p class="stats-empty">Ekki tókst að sækja leikjagögn.</p>';
      }
    });
  return overallArchivePromise;
}

const els = {
  years: document.getElementById("statsYearSelect"),
  league: document.getElementById("statsLeagueSelect"),
  roles: document.getElementById("statsRoleTabs"),
  title: document.getElementById("statsRankingTitle"),
  coverage: document.getElementById("statsCoverage"),
  ranking: document.getElementById("statsRanking"),
};
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[char]));
}
function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}
function refereePhoto(name) {
  if (typeof refereeProfiles === "undefined") return "";
  const matchedName = Object.keys(refereeProfiles).find(
    profileName =>
      profileName.toLowerCase() === name.toLowerCase()
  );
  return matchedName
    ? refereeProfiles[matchedName]?.image || ""
    : "";
}
function refereeAvatar(person) {
  const image = refereePhoto(person.name);
  if (!image) {
    return `
      <span class="stats-avatar">
        ${escapeHtml(initials(person.name))}
      </span>
    `;
  }
  return `
    <span class="stats-avatar stats-avatar-has-photo">
      <img
        class="stats-avatar-image"
        src="${escapeHtml(image)}"
        alt="${escapeHtml(person.name)}"
        loading="lazy"
      >
    </span>
  `;
}
function currentLeague() {
  return (state.data?.seasons?.[state.year] || []).find(item => item.name === state.league);
}
function buildTopTen(league) {
  const combined = new Map();
  ["referees", "assistants", "fourthOfficials"]
    .forEach(role => {
      (league[role] || []).forEach(person => {
        const key = person.personId
          ? `id:${person.personId}`
          : `name:${person.name.toLowerCase()}`;
        const existing = combined.get(key) || {
  name: person.name,
  personId: person.personId || null,
  appearances: 0,
  roleCounts: {
    referees: 0,
    assistants: 0,
    fourthOfficials: 0
  }
};
const appearances = Number(person.appearances || 0);
existing.appearances += appearances;
existing.roleCounts[role] += appearances;
combined.set(key, existing);
      });
    });
  return [...combined.values()]
    .sort((a, b) =>
      b.appearances - a.appearances ||
      a.name.localeCompare(b.name, "is")
    )
    .slice(0, 10);
}
function formatNumber(value) {
  return Number(value).toLocaleString("is-IS", { minimumFractionDigits: value < 1 ? 2 : 1, maximumFractionDigits: 2 });
}
function metricLabel(metric) {
  return { yellow: "Gul spjöld / leik", red: "Rauð spjöld / leik", penalty: "Víti / leik" }[metric];
}
function metricIcon(metric) {
  return metric === "penalty" ? "" : `<i class="stats-card-icon is-${metric}" aria-hidden="true"></i>`;
}
// The referee profile and the match history for the current season,
// competition and role. Every official has a profile (Dómarar 3.1): the
// names here come from the match data itself.
function profileKey(name) {
  if (!name) return null;
  if (typeof refereeProfiles === "undefined") return name;
  const wanted = name.toLocaleLowerCase("is");
  return Object.keys(refereeProfiles).find(key => key.toLocaleLowerCase("is") === wanted) || name;
}
function actionsHtml(person) {
  const profile = profileKey(person.name);
  const profileHref = profile
    ? `index.html#${new URLSearchParams({ profill: profile, timabil: state.year, fra: "tolfraedi" })}`
    : "";
  return `
    <div class="stats-actions">
      ${profile ? `<a class="stats-action" href="${escapeHtml(profileHref)}" data-stats-profile>Dómaraprófíll <span class="stats-action-arrow" aria-hidden="true"></span></a>` : ""}
      <button class="stats-action" type="button" data-stats-history="${escapeHtml(person.name)}">Leikjasaga <span class="stats-action-arrow" aria-hidden="true"></span></button>
    </div>`;
}
// Opened referee: their card and penalty averages next to the
// competition's, as a compact three-column table. Neutral colours only:
// the figures are not marked as good or bad.
function detailHtml(person, league) {
  if (!person.reportedGames) return "";
  const metrics = ["yellow", "red", "penalty"];
  const partial = person.reportedGames < person.appearances
    ? `<p class="stats-detail-note">Byggt á ${person.reportedGames} af ${person.appearances} leikjum með leikskýrslu.</p>`
    : "";
  return `
      <table class="stats-compare">
        <thead>
          <tr><th scope="col">Tölfræði</th><th scope="col">Dómari</th><th scope="col">Meðaltal deildar</th></tr>
        </thead>
        <tbody>
          ${metrics.map(metric => `
            <tr>
              <th scope="row">${metricIcon(metric)}${metricLabel(metric)}</th>
              <td class="stats-compare-referee">${formatNumber(person.averages[metric])}</td>
              <td class="stats-compare-league">${formatNumber(league.leagueAverages[metric])}</td>
            </tr>`).join("")}
        </tbody>
      </table>
      ${partial}`;
}
function renderYears() {
    const years = getStatsYears();
    els.years.innerHTML = years
        .map(year => `<option value="${year}"${year === state.year ? " selected" : ""}>${year}</option>`)
        .join("");
}
function renderLeagues() {
  const leagues = state.data.seasons[state.year] || [];
  els.league.innerHTML = `<option value="${ALL_LEAGUES}" ${state.league === ALL_LEAGUES ? "selected" : ""}>Allar keppnir</option>` +
    leagues.map(item => `<option value="${escapeHtml(item.name)}" ${item.name === state.league ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("");
}

// Allar keppnir has the same roles; it opens on TOPP 20 (the combined
// ranking) and leaving it returns to the role used before.
function updateRoleTabs(overallRole = null) {
  const all = state.league === ALL_LEAGUES;
  if (all && !inOverall) {
    previousRole = state.role;
    state.role = "topTen";
  } else if (!all && inOverall) {
    state.role = previousRole;
  }
  if (all && overallRole) state.role = overallRole;
  inOverall = all;
  paintRoleTabs();
}

function paintRoleTabs() {
  const all = state.league === ALL_LEAGUES;
  els.roles.hidden = false;
  els.roles.style.display = "";
  els.roles.querySelectorAll("button").forEach(item => {
    item.classList.toggle("is-active", item.dataset.role === state.role);
    if (item.dataset.role === "topTen") item.textContent = all ? "TOPP 20" : "TOPP 10";
  });
}
function renderRanking() {
  const isOverall = state.league === ALL_LEAGUES;
  const league = isOverall ? null : currentLeague();
  if (!isOverall && !league) return;
  if (isOverall && !overallArchiveGames) {
    // 3.6: "Aðstoðardómarar" in full on every screen
    const loadingLabel = { referees: "Dómari", assistants: "Aðstoðardómarar", fourthOfficials: "Fjórði", topTen: "TOPP 20" }[state.role];
    els.title.innerHTML = `Allar keppnir <span>· ${loadingLabel} · ${escapeHtml(state.year)}</span>`;
    // 3.6: no explanatory subtitle under the Allar keppnir rankings
    els.coverage.textContent = "";
    els.ranking.innerHTML = '<p class="stats-empty">Sæki leikjagögn…</p>';
    loadOverallArchive();
    return;
  }
  const isReferee = !isOverall && state.role === "referees";
  const people = isOverall
    ? state.role === "topTen" ? overallTopTwenty(state.year) : overallRoleRanking(state.year, state.role)
    : state.role === "topTen"
    ? buildTopTen(league)
    : league[state.role] || [];
const maximum = people[0]?.appearances || 1;
// Standard competition ranking (1, 1, 3, 4, 4, 6): equal match counts share
// a rank and the next rank skips the tied places. The list keeps its own
// order within a tie. Rank 1 – every referee tied for the most matches –
// gets the green number and the green bar.
const ranks = people.map(person => 1 + people.filter(other => other.appearances > person.appearances).length);
const roleLabel = {
  referees: "Dómari",
  // 3.6: in full on every screen
  assistants: "Aðstoðardómarar",
  fourthOfficials: "Fjórði",
  topTen: isOverall ? "TOPP 20" : "TOPP 10"
}[state.role];
els.title.innerHTML =
  `${isOverall ? "Allar keppnir" : escapeHtml(league.name)} <span>· ${roleLabel}${isOverall ? ` · ${escapeHtml(state.year)}` : ""}</span>`;
// 3.6: no ranking (Dómari, AD, Fjórði, TOPP 10 / TOPP 20; a competition
// or Allar keppnir) has an explanatory subtitle – the heading says what it
// is. Referees' report coverage is explained under the figures (js/v3-stats.js).
els.coverage.textContent = "";
  if (!people.length) {
    els.ranking.innerHTML = '<p class="stats-empty">Engar upplýsingar fundust.</p>';
    return;
  }
  // Every row opens: referees with match reports show their card and
  // penalty figures, and every row offers Dómaraprófíll / Leikjasaga.
  els.ranking.innerHTML = people.map((person, index) => {
    const canOpen = true;
    const isOpen = state.openNames.has(person.name);
    const stats = isReferee && person.reportedGames > 0 ? detailHtml(person, league) : "";
    const tag = canOpen ? "button" : "div";
    const rank = ranks[index];
    const rankClass = rank === 1 ? " is-leader is-top3" : rank <= 3 ? " is-top3" : "";
    return `<article class="stats-row${isOpen ? " is-open" : ""}${rankClass}">
      <${tag} class="stats-row-button" ${canOpen ? `type="button" data-name="${escapeHtml(person.name)}" aria-expanded="${isOpen}"` : ""}>
        <span class="stats-rank">${rank}</span>
       ${refereeAvatar(person)}
        <span class="stats-name-block">
  <span class="stats-name">
    ${escapeHtml(person.name)}
  </span>
  ${state.role === "topTen" ? `
    <span class="stats-role-breakdown">
      Dómari ${person.roleCounts.referees}
      · AD ${person.roleCounts.assistants}
      · Fjórði ${person.roleCounts.fourthOfficials}
    </span>
  ` : ""}
</span>
        <span class="stats-appearance-bar${rank === 1 ? " is-leader" : ""}"><i style="width:${(person.appearances / maximum) * 100}%"></i></span>
        <span class="stats-games"><strong>${person.appearances}</strong> leikir</span>
        ${canOpen ? '<span class="stats-chevron" aria-hidden="true"></span>' : '<span></span>'}
      </${tag}>
      ${isOpen ? `<div class="stats-detail${stats ? "" : " is-actions-only"}">${stats}${actionsHtml(person)}</div>` : ""}
    </article>`;
  }).join("");
}
// restore: the view read from the URL (reload, back from a profile)
function selectYear(year, restore = null) {
  state.year = year;
  const leagues = state.data.seasons[year] || [];
  const wanted = restore?.league;
  state.league = wanted && (wanted === ALL_LEAGUES || leagues.some(item => item.name === wanted))
    ? wanted
    : leagues[0]?.name || null;
  if (restore?.role && state.league !== ALL_LEAGUES) {
    state.role = restore.role;
    previousRole = restore.role;
  }
  state.openNames = new Set(restore?.open || []);
  updateRoleTabs(state.league === ALL_LEAGUES ? restore?.role : null);
  renderYears(); renderLeagues(); renderRanking();
  syncUrl();
}
// Resolves once the ranking shows (Allar keppnir waits for the archive)
function rankingReady() {
  return state.league === ALL_LEAGUES ? loadOverallArchive() : Promise.resolve();
}
// The header's (i) button and Um Dómarar: js/menu.js
async function start() {
  try {
    const response = await fetch("data/referee-stats.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load statistics");
    state.data = await response.json();
    const saved = readUrlState();
    const years = getStatsYears();
    // Default: the newest season with Íslandsmót leagues (defaultSeason in
    // referee-stats.json); a newer season with only Reykjavíkurmót is
    // selectable but not the default.
    const fallback = years.includes(String(state.data.defaultSeason)) ? String(state.data.defaultSeason) : years[0];
    selectYear(years.includes(saved.year) ? saved.year : fallback, saved);
    await rankingReady();
    // Back on the page (reload, or back from a referee profile):
    // return to the same place.
    const scrollY = history.state?.scrollY;
    if (scrollY > 0) {
      window.scrollTo(0, scrollY);
    } else if (state.openNames.size) {
      els.ranking.querySelector(".stats-row.is-open")?.scrollIntoView({ block: "center" });
    }
  } catch (error) {
    console.error(error);
    els.ranking.innerHTML = '<p class="stats-empty">Ekki tókst að sækja tölfræði.</p>';
  }
}
// 3.6: a new season keeps the competition and role where that season has
// them (4. deild karla 2024 → 2025 stays on 4. deild karla); otherwise it
// falls back as before (first competition; Dómari when the role is empty)
els.years.addEventListener("change", () => {
  const year = els.years.value;
  const leagues = state.data.seasons[year] || [];
  const league = state.league === ALL_LEAGUES ? null : leagues.find(item => item.name === state.league);
  const keep = state.league === ALL_LEAGUES || Boolean(league);
  const role = !keep || state.role === "topTen" || state.league === ALL_LEAGUES || (league[state.role] || []).length
    ? state.role
    : "referees";
  selectYear(year, keep ? { league: state.league, role } : null);
});
els.league.addEventListener("change", () => {
  state.league = els.league.value;
  state.openNames = new Set();
  updateRoleTabs();
  renderRanking();
  syncUrl();
});
els.roles.addEventListener("click", event => {
  const button = event.target.closest("[data-role]"); if (!button) return;
  state.role = button.dataset.role; state.openNames = new Set();
  // Allar keppnir keeps the competition role for when the user leaves it
  if (state.league !== ALL_LEAGUES) previousRole = state.role;
  paintRoleTabs();
  renderRanking();
  syncUrl();
});
els.ranking.addEventListener("click", event => {
  // Leaving for a referee profile: remember exactly where we are
  if (event.target.closest("[data-stats-profile]")) { syncUrl(); saveScroll(); return; }
  const button = event.target.closest("button[data-name]"); if (!button) return;
  // Each row opens and closes on its own; other open rows stay open
  const name = button.dataset.name;
  if (state.openNames.has(name)) state.openNames.delete(name); else state.openNames.add(name);
  renderRanking();
  syncUrl();
});
const statsReady = start();
(() => {
    const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true;
    if (!isStandalone) return;
    document.addEventListener("click", event => {
        const link = event.target.closest("a[href]");
        if (
            !link ||
            link.hasAttribute("download") ||
            (link.target && link.target !== "_self")
        ) {
            return;
        }
        const url = new URL(
            link.getAttribute("href"),
            window.location.href
        );
        if (
            url.origin !== window.location.origin ||
            !["http:", "https:"].includes(url.protocol)
        ) {
            return;
        }
        event.preventDefault();
        window.location.assign(url.href);
    });
})();
// 3.6: the header search (desktop) – the Leikir suggestions from this
// page's match archive, fetched on the first letter typed (the same file
// Leikjasaga and Allar keppnir use, so at most once); a suggestion or
// Enter opens the results on Leikir. js/site-search.js
if (typeof SiteSearch !== "undefined") {
  SiteSearch.attachLink({
    loadGames: () => loadOverallArchive().then(() => overallArchiveGames || []),
    beforeLeave: () => saveScroll(),
  });
}
