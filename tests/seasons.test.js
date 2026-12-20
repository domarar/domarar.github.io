// Seasons suite: no season is hard-coded in the frontend.
//
// 1. Today's data: Stöðutöflur offers every season that has a standings
//    file (from data/standings-index.json), and still works without the index.
// 2. A simulated new season (2027): the browser clock is set to late 2027 and
//    the archive, standings index and referee statistics get a synthetic 2027
//    season (2026 Besta deild karla games moved one year, ids that do not
//    exist in real data). Search, competition names, Leikskýrsla, standings,
//    referee profiles and the statistics page must all pick it up.
// The synthetic season only exists inside the browser (request interception);
// nothing in data/ is read for writing.
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, readData } = require("./config");
const { RM } = require("./policy");

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 180 ? s.slice(0, 177) + "…" : s; };

const ARCHIVE = readData("archive.json");
const GAMES = readData("games.json");
const INDEX = readData("standings-index.json");
const STATS = readData("referee-stats.json");
const STANDINGS_2026 = readData("standings-2026.json");

// ---------- synthetic 2027 season ----------
const SYN_YEAR = "2027";
const synthetic = ARCHIVE.games
  .filter(g => /Besta deild karla 2026$/.test(g.competition))
  // records carry KSÍ's season since 3.2.4: the copies are season 2027
  .map((g, i) => ({ ...g, id: 9000000 + i, date: g.date.replace(/^2026/, SYN_YEAR), season: SYN_YEAR, competition: g.competition.replace("2026", SYN_YEAR) }));
// The simulated 2027 season is the only one: real records of KSÍ season
// 2027 or later (e.g. Reykjavíkurmót 2027 from December 2026) are left out,
// and the statistics' default season is what the pipeline sets once a
// 2027 league exists.
const realSeason = g => (/^20\d{2}$/.test(String(g.season || "")) ? String(g.season) : String(g.date).slice(0, 4));
const WORLD_2027 = {
  "data/archive.json": { ...ARCHIVE, years: [...(ARCHIVE.years || []), 2027], games: [...ARCHIVE.games.filter(g => realSeason(g) < SYN_YEAR), ...synthetic] },
  "data/games.json": { ...GAMES, games: (GAMES.games || []).filter(g => realSeason(g) < SYN_YEAR) },
  "data/standings-index.json": { current: SYN_YEAR, seasons: [SYN_YEAR, ...INDEX.seasons.filter(y => y < SYN_YEAR)] },
  "data/standings-2027.json": STANDINGS_2026, // stands in for the 2027 table (selector test only)
  "data/referee-stats.json": { ...STATS, defaultSeason: SYN_YEAR, seasons: { ...STATS.seasons, [SYN_YEAR]: STATS.seasons["2026"] } },
};
const FAKE_NOW = Date.parse("2027-11-01T12:00:00Z");
// The seasons before the simulated one (the real index may already list 2027).
const PRIOR_SEASONS = INDEX.seasons.filter(y => y < SYN_YEAR);

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const pageErrors = [];

  async function open(path, { world = null, now = null, missing = [] } = {}) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 950 });
    page.on("pageerror", e => pageErrors.push(`${path}: ${e.message}`));
    if (now) {
      await page.evaluateOnNewDocument(fakeNow => {
        const RealDate = Date;
        const shift = fakeNow - RealDate.now();
        class FakeDate extends RealDate {
          constructor(...args) { if (args.length === 0) super(RealDate.now() + shift); else super(...args); }
          static now() { return RealDate.now() + shift; }
        }
        window.Date = FakeDate;
      }, now);
    }
    await page.setRequestInterception(true);
    page.on("request", r => {
      const url = r.url();
      if (url.includes("cloudflareinsights")) return r.abort();
      if (missing.some(m => url.includes(m))) return r.respond({ status: 404, body: "" });
      const hit = world && Object.keys(world).find(k => url.split("?")[0].endsWith(k));
      if (hit) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify(world[hit]) });
      r.continue();
    });
    await page.goto(PREVIEW + path, { waitUntil: "networkidle0" });
    await sleep(400);
    return page;
  }

  // "Stöðutöflur" opens straight on a table; its dropdown lists the season's competitions
  const standingsMenu = async page => {
    await page.evaluate(() => openStandingsMenu()); await sleep(900);
    return page.evaluate(() => ({
      seasons: [...document.querySelectorAll(".st-season")].map(e => e.textContent.trim()),
      active: document.querySelector(".st-season.is-active")?.textContent.trim(),
      items: [...document.querySelectorAll("[data-st-competition-select] option")].map(e => e.value).filter(Boolean),
    }));
  };

  // ================= 1. today's data =================
  {
    const p = await open("index.html");
    const menu = await standingsMenu(p);
    check("standings: every season with a file is offered, newest first", menu.seasons.join(",") === INDEX.seasons.join(",") && INDEX.seasons.length >= 4, menu.seasons.join(","));
    check("standings: the newest season is the default", menu.active === INDEX.current, menu.active);

    for (const year of ["2024", "2025"]) {
      await p.evaluate(y => document.querySelector(`.st-season[data-st-season="${y}"]`).click(), year); await sleep(600);
      const shown = await p.evaluate(() => ({
        active: document.querySelector(".st-season.is-active")?.textContent.trim(),
        items: [...document.querySelectorAll("[data-st-competition-select] option")].map(e => e.value).filter(Boolean),
      }));
      check(`standings ${year}: leagues listed, playoffs left out`, shown.active === year && shown.items.includes("Besta deild karla") && shown.items.includes("Besta deild karla - Efri hluti") && !shown.items.some(k => /umspil/i.test(k)), `${shown.items.length} tables`);
    }

    await p.evaluate(() => openStandings("Besta deild karla - Efri hluti", "", "", "2024")); await sleep(700);
    const table = await p.evaluate(() => [...document.querySelectorAll(".st-row, tr[data-team], .standings-row")].length);
    const file = readData("standings-2024.json")["Besta deild karla - Efri hluti"];
    const firstTeam = await p.evaluate(() => document.querySelector(".st-panel")?.textContent.replace(/\s+/g, " "));
    check("standings 2024: a card from 2024 opens its 2024 table", table >= 6 || (firstTeam || "").includes(file[0].team), file[0].team);
    await p.close();

    const noIndex = await open("index.html", { missing: ["standings-index.json"] });
    const fallback = await standingsMenu(noIndex);
    check("standings: without the index, season files are still found", fallback.seasons.join(",") === INDEX.seasons.join(",") && fallback.items.length > 0, fallback.seasons.join(","));
    await noIndex.close();
  }

  // ================= 2. a new season (2027) =================
  const p = await open("index.html", { world: WORLD_2027, now: FAKE_NOW });

  // standings
  const menu = await standingsMenu(p);
  check("2027: standings selector adds the new season first and opens it", menu.seasons[0] === SYN_YEAR && menu.active === SYN_YEAR && menu.seasons.slice(1).join(",") === PRIOR_SEASONS.join(","), menu.seasons.join(","));
  await p.evaluate(() => closeStandingsMenu()); await sleep(300);

  // a referee who has games in 2027 and in earlier seasons
  const referee = await p.evaluate(async () => {
    await loadArchives();
    const names = Object.keys(refereeProfiles);
    const yearsOf = name => new Set(allGames.filter(g => (g.officials || []).some(o => o.name === name)).map(g => new Date(g.date).getFullYear()));
    return names.find(n => { const y = yearsOf(n); return y.has(2027) && y.has(2025); }) || null;
  });
  check("2027: sample has a referee with games in 2027 and earlier seasons", !!referee, referee || "none");

  if (referee) {
    // search
    await p.evaluate(name => { const input = document.querySelector("#search-input, .search-box input"); input.value = name; input.dispatchEvent(new Event("input", { bubbles: true })); }, referee);
    for (let t = 0; t < 40 && !(await p.$(".search-year-toggle")); t++) await sleep(150);
    await sleep(600);
    const search = await p.evaluate(() => {
      const toggles = [...document.querySelectorAll(".search-year-toggle")];
      const section = y => document.querySelector(`.search-year-games[data-search-year="${y}"]`);
      const cards = y => [...(section(y)?.querySelectorAll(".fixture-card") || [])];
      return {
        years: toggles.map(t => t.dataset.searchYearToggle),
        open: toggles.filter(t => t.classList.contains("is-open")).map(t => t.dataset.searchYearToggle),
        visible: toggles.map(t => getComputedStyle(section(t.dataset.searchYearToggle)).display !== "none"),
        names2027: [...new Set(cards("2027").map(c => c.querySelector(".standings-trigger-text")?.textContent.trim()))],
        names2025: [...new Set(cards("2025").map(c => c.querySelector(".standings-trigger-text")?.textContent.trim()))],
        reports2027: cards("2027").filter(c => c.querySelector(".match-report-button")).length,
        played2027: cards("2027").filter(c => c.querySelector(".versus.score")).length,
      };
    });
    const sorted = [...search.years].sort((a, b) => b.localeCompare(a));
    check("2027: search groups past matches by season, newest first", search.years[0] === SYN_YEAR && search.years.join() === sorted.join() && search.years.includes("2025"), search.years.join(","));
    check("2027: the new season is open, earlier seasons start collapsed", search.open.join() === SYN_YEAR && search.visible[0] && search.visible.slice(1).every(v => !v), short(search.open));
    check("2027: competition names drop the season year", search.names2027.join() === "Besta deild karla" && search.names2025.every(n => !/20\d{2}/.test(n)), short([...search.names2027, ...search.names2025]));
    check("2027: played matches offer Leikskýrsla", search.played2027 > 0 && search.reports2027 === search.played2027, `${search.reports2027}/${search.played2027}`);

    // referee profile
    await p.evaluate(name => renderRefereeProfileV2(name), referee); await sleep(1200);
    const profile = async () => p.evaluate((name, RM) => {
      // Reykjavíkurmót is not counted on the profile (tests/policy.js)
      const counts = g => !(new RegExp(RM.type, "i").test(g.competitionType || "") || new RegExp(RM.name, "i").test(g.competition || ""));
      const count = y => allGames.filter(g => counts(g) && new Date(g.date).getFullYear() === Number(y) && (g.officials || []).some(o => o.name === name)).length;
      const active = document.querySelector(".rp-season.is-active")?.dataset.profileSeason;
      return {
        pills: [...document.querySelectorAll(".rp-season")].map(b => b.dataset.profileSeason),
        options: [...document.querySelectorAll("#refereeSeasonSelect option")].map(o => o.value),
        active,
        total: Number(document.querySelector(".rp-hero-total strong")?.textContent),
        expected: count(active),
        share: document.querySelector(".referee-share-season")?.textContent.trim(),
      };
    }, referee, RM);
    const p27 = await profile();
    check("2027: referee profile offers the new season first, then every earlier season", p27.pills.join() === [SYN_YEAR, ...PRIOR_SEASONS, "all"].join() && p27.options.join() === p27.pills.join(), p27.pills.join(","));
    check("2027: profile opens on the new season with its games", p27.active === SYN_YEAR && p27.total === p27.expected && p27.total > 0, `${p27.total}/${p27.expected}`);
    check("2027: share card names the selected season", p27.share === `Tímabilið ${SYN_YEAR}`, p27.share);
    await p.evaluate(() => document.querySelector('.rp-season[data-profile-season="2025"]').click()); await sleep(1200);
    const p25 = await profile();
    check("2027: switching the profile to 2025 shows 2025 games and label", p25.active === "2025" && p25.total === p25.expected && p25.share === "Tímabilið 2025", `${p25.total}/${p25.expected}, ${p25.share}`);
  }
  await p.close();

  // statistics page
  const s = await open("referee-stats.html", { world: WORLD_2027, now: FAKE_NOW });
  const years = await s.evaluate(() => ({
    options: [...document.querySelectorAll("#statsYearSelect option")].map(o => o.value),
    selected: document.querySelector("#statsYearSelect")?.value,
  }));
  check("2027: statistics page lists the new season first and selects it", years.options[0] === SYN_YEAR && years.selected === SYN_YEAR && years.options.includes("2023"), years.options.join(","));
  await s.close();

  check("no page errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
