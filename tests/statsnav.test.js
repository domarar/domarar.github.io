// Navigation suite for "Hverjir dæma hvar?": the actions in an opened
// ranking row and getting back to exactly the same place.
//
//   Dómaraprófíll – the existing referee profile on the match page
//                   (index.html#profill=…&fra=tolfraedi); its "Til baka",
//                   Escape and the browser's back button return here
//   Leikjasaga    – the official's matches for the selected season,
//                   competition and role, in a panel; "Til baka", Escape
//                   and the browser's back button close it
//
// Each return must keep the season, competition, role, opened referee and
// scroll position, on desktop and mobile, also after a reload. Leikjasaga
// must list exactly the matches behind the ranking's count.
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, readData } = require("./config");
const { countsInStatistics } = require("./policy");

const ARCHIVE = readData("archive.json").games;
const STATS = readData("referee-stats.json");
const LINKED_AD = STATS.seasons["2026"].find(l => l.name === "Besta deild kvenna").assistants[0].name;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 220 ? s.slice(0, 217) + "…" : s; };

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

// Same rules as build_referee_stats.py (league view) for the expected list
const LEAGUE = /(Besta deild (?:karla|kvenna)|Lengjudeild (?:karla|kvenna)|[234]\. deild karla)/i;
const ROLES = {
  referees: ["dómari", "referee"],
  assistants: ["aðstoðardómari 1", "aðstoðardómari 2", "assistant referee 1", "assistant referee 2"],
  fourthOfficials: ["fjórði dómari", "fourth official"],
};
const expectedMatches = (name, year, league, role) => ARCHIVE.filter(g =>
  g.status === "PLAYED" && g.date.startsWith(year) && (g.competition.match(LEAGUE) || [])[1] === league &&
  (g.officials || []).some(o => o.name.trim().toLowerCase() === name.toLowerCase() && ROLES[role].includes(String(o.role).trim().toLowerCase()))
).map(g => g.id).sort();

// Allar keppnir by role: every competition, a match once per official
// (personId, else the name), fourth official with varadómari / reserve
const OVERALL_ROLES = { ...ROLES, fourthOfficials: [...ROLES.fourthOfficials, "varadómari", "reserve referee"] };
// Same counts in the same order; officials with equal counts may differ in
// order (Icelandic collation in Chrome vs Node's ICU), so ties compare as sets
const sameRanking = (shown, expected) => {
  const key = rows => rows.map(([, n]) => n).join(",");
  const groups = rows => rows.reduce((m, [name, n]) => m.set(n, [...(m.get(n) || []), name]), new Map());
  if (shown.length !== expected.length || key(shown) !== key(expected)) return false;
  const a = groups(shown), b = groups(expected);
  return [...a].every(([n, names]) => names.slice().sort().join("|") === b.get(n).slice().sort().join("|"));
};
const overallCounts = (year, role) => {
  const people = new Map();
  // Reykjavíkurmót is not counted (tests/policy.js) – it is also the only competition whose
  // season starts in the previous December, so the date's year is the season here
  ARCHIVE.filter(g => g.status === "PLAYED" && countsInStatistics(g) && String(g.date).startsWith(year)).forEach(g => {
    const seen = new Set();
    (g.officials || []).forEach(o => {
      if (!OVERALL_ROLES[role].includes(String(o.role || "").toLowerCase())) return;
      const name = String(o.name || "").trim(); if (!name) return;
      const key = o.personId != null ? "id:" + o.personId : "name:" + name.toLocaleLowerCase("is");
      if (seen.has(key)) return; seen.add(key);
      const p = people.get(key) || { name, n: 0 }; p.n++; people.set(key, p);
    });
  });
  return [...people.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "is"));
};

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 180000 });
  const errors = [];

  async function newPage(viewport) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => (r.url().includes("cloudflareinsights") ? r.abort() : r.continue()));
    return page;
  }

  const statsLoaded = page => page.waitForFunction(() =>
    document.querySelector("#statsRanking .stats-row") && typeof statsReady !== "undefined", { timeout: 20000 })
    .then(() => page.evaluate(() => statsReady)).then(() => sleep(250));

  // Everything that must survive a round trip
  const view = page => page.evaluate(() => ({
    path: location.pathname.split("/").pop(),
    year: document.getElementById("statsYearSelect").value,
    league: document.getElementById("statsLeagueSelect").value,
    role: document.querySelector("#statsRoleTabs button.is-active")?.dataset.role,
    open: document.querySelector(".stats-row.is-open .stats-name")?.textContent.trim() || null,
    scrollY: Math.round(window.scrollY),
    panel: !document.getElementById("statsHistory").hidden,
  }));
  const sameView = (a, b) => a.path === b.path && a.year === b.year && a.league === b.league && a.role === b.role && a.open === b.open && Math.abs(a.scrollY - b.scrollY) <= 2 && a.panel === b.panel;

  const choose = async (page, id, value) => { await page.select("#" + id, value); await sleep(300); };

  // Set up a view, open a referee who has a profile, and scroll somewhere
  async function prepare(page, { year, league, role }) {
    await page.goto(PREVIEW + "referee-stats.html", { waitUntil: "networkidle0" });
    await statsLoaded(page);
    await choose(page, "statsYearSelect", year);
    await choose(page, "statsLeagueSelect", league);
    if (role) { await page.click(`#statsRoleTabs [data-role="${role}"]`); await sleep(250); }
    const name = await page.evaluate(() => {
      const rows = [...document.querySelectorAll("#statsRanking .stats-row")];
      const has = n => Object.keys(refereeProfiles).some(k => k.toLowerCase() === n.toLowerCase());
      const row = rows.slice(2).find(r => has(r.querySelector(".stats-name").textContent.trim())) || rows[0];
      row.querySelector(".stats-row-button").click();
      return row.querySelector(".stats-name").textContent.trim();
    });
    await sleep(300);
    await page.evaluate(() => {
      const row = document.querySelector(".stats-row.is-open");
      window.scrollTo(0, Math.max(0, row.getBoundingClientRect().top + window.scrollY - 140));
    });
    await sleep(400);
    return name;
  }

  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const page = await newPage(viewport);
    const name = await prepare(page, { year: "2025", league: "Lengjudeild karla", role: "referees" });
    const before = await view(page);

    // ---- the URL holds the view ----
    const params = await page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));
    check(`${label}: URL keeps season, competition, role and opened referee`,
      params.timabil === "2025" && params.keppni === "Lengjudeild karla" && params.hlutverk === "domari" && params.opinn === name, short(params));

    // ---- actions in the opened row ----
    const actions = await page.evaluate(() => {
      const open = document.querySelector(".stats-row.is-open");
      return [...open.querySelectorAll(".stats-action")].map(a => ({ text: a.textContent.replace(/\s+/g, " ").trim(), tag: a.tagName, href: a.getAttribute("href") }));
    });
    check(`${label}: opened referee offers Dómaraprófíll and Leikjasaga`,
      actions.length === 2 && actions[0].text === "Dómaraprófíll" && actions[1].text === "Leikjasaga" &&
      /^index\.html#profill=/.test(actions[0].href) && /timabil=2025/.test(actions[0].href) && /fra=tolfraedi/.test(actions[0].href), short(actions));

    // ---- Leikjasaga: content ----
    await page.click(".stats-row.is-open [data-stats-history]");
    await page.waitForSelector(".sh-list, .sh-empty"); await sleep(250);
    const panel = await page.evaluate(() => ({
      url: new URLSearchParams(location.search).get("leikjasaga"),
      title: document.getElementById("statsHistoryTitle")?.textContent.trim(),
      context: document.querySelector(".sh-context")?.textContent.trim(),
      count: Number(document.querySelector(".sh-count strong")?.textContent),
      rows: document.querySelectorAll(".sh-match").length,
      rankingCount: Number(document.querySelector(".stats-row.is-open .stats-games strong").textContent),
      focus: document.activeElement?.className,
      bodyLocked: document.body.classList.contains("modal-open"),
      roleBar: getComputedStyle(document.getElementById("statsRoleTabs")).visibility,
    }));
    const expected = expectedMatches(name, "2025", "Lengjudeild karla", "referees");
    check(`${label}: Leikjasaga opens for the referee in the selected view`, panel.url === name && panel.title === name && panel.context === "Lengjudeild karla · Dómari · 2025" && /sh-back/.test(panel.focus), short(panel));
    check(`${label}: Leikjasaga lists exactly the matches behind the count`, panel.rows === panel.rankingCount && panel.count === panel.rankingCount && panel.rows === expected.length, `${panel.rows} rows, ranking ${panel.rankingCount}, data ${expected.length}`);
    if (label === "mobile") {
      const full = await page.$eval(".sh-panel", e => { const r = e.getBoundingClientRect(); return Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight; });
      check("mobile: Leikjasaga is full screen and hides the role bar", full && panel.roleBar === "hidden", short({ full, roleBar: panel.roleBar }));
    }

    // ---- Leikjasaga: Til baka ----
    await page.click(".sh-back"); await sleep(400);
    let after = await view(page);
    const focusBack = await page.evaluate(() => document.activeElement?.hasAttribute("data-stats-history"));
    check(`${label}: Leikjasaga "Til baka" returns to the same view and scroll`, sameView(before, after) && focusBack, short({ before, after, focusBack }));

    // ---- Leikjasaga: browser back / forward ----
    await page.click(".stats-row.is-open [data-stats-history]"); await page.waitForSelector(".sh-list"); await sleep(200);
    await page.goBack(); await sleep(400);
    after = await view(page);
    check(`${label}: browser back closes Leikjasaga, view and scroll kept`, sameView(before, after), short({ before, after }));
    await page.goForward(); await sleep(500);
    check(`${label}: browser forward reopens Leikjasaga`, (await view(page)).panel === true);
    await page.keyboard.press("Escape"); await sleep(400);
    after = await view(page);
    check(`${label}: Escape closes Leikjasaga, view and scroll kept`, sameView(before, after), short(after));

    // ---- Dómaraprófíll: Til baka ----
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click(".stats-row.is-open [data-stats-profile]")]);
    await page.waitForSelector(".referee-profile-overlay-v2", { timeout: 20000 }); await sleep(400);
    const profile = await page.evaluate(() => ({
      path: location.pathname.split("/").pop(),
      hash: location.hash,
      name: document.querySelector(".referee-profile-card-v2")?.getAttribute("aria-label"),
      season: document.querySelector("#refereeSeasonSelect")?.value || document.querySelector("[data-profile-season].is-active")?.dataset.profileSeason || null,
      back: document.querySelector(".referee-profile-overlay-v2 .referee-profile-back")?.textContent.replace(/\s+/g, " ").trim(),
    }));
    check(`${label}: Dómaraprófíll opens the existing profile for the selected season`, profile.path === "index.html" && profile.name === name && profile.season === "2025" && /Til baka/.test(profile.back || ""), short(profile));
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click(".referee-profile-overlay-v2 .referee-profile-back")]);
    await statsLoaded(page);
    after = await view(page);
    check(`${label}: profile "Til baka" restores season, competition, role, opened referee and scroll`, sameView(before, after), short({ before, after }));

    // ---- Dómaraprófíll: browser back ----
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click(".stats-row.is-open [data-stats-profile]")]);
    await page.waitForSelector(".referee-profile-overlay-v2", { timeout: 20000 }); await sleep(300);
    await page.goBack({ waitUntil: "networkidle0" });
    await statsLoaded(page);
    after = await view(page);
    check(`${label}: browser back from the profile restores the same view and scroll`, sameView(before, after), short({ before, after }));

    // ---- Dómaraprófíll: Escape ----
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click(".stats-row.is-open [data-stats-profile]")]);
    await page.waitForSelector(".referee-profile-overlay-v2", { timeout: 20000 }); await sleep(300);
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.keyboard.press("Escape")]);
    await statsLoaded(page);
    after = await view(page);
    check(`${label}: Escape in the profile returns to the same view`, sameView(before, after), short(after));

    // ---- reload keeps everything ----
    await page.reload({ waitUntil: "networkidle0" });
    await statsLoaded(page);
    after = await view(page);
    check(`${label}: reload keeps the view and scroll`, sameView(before, after), short({ before, after }));
    await page.close();
  }

  // ================= Leikjasaga counts across roles =================
  {
    const page = await newPage(DESKTOP);
    await page.goto(PREVIEW + "referee-stats.html?timabil=2026&keppni=Besta%20deild%20karla&hlutverk=domari", { waitUntil: "networkidle0" });
    await statsLoaded(page);
    const wrong = [];
    let checked = 0;
    for (const role of ["referees", "assistants", "fourthOfficials", "topTen"]) {
      await page.click(`#statsRoleTabs [data-role="${role}"]`); await sleep(250);
      const count = await page.$$eval("#statsRanking .stats-row", rows => rows.length);
      for (let i = 0; i < Math.min(count, 8); i++) {
        await page.evaluate(i => document.querySelectorAll("#statsRanking .stats-row-button")[i].click(), i); await sleep(120);
        const ranking = await page.$eval(".stats-row.is-open .stats-games strong", e => Number(e.textContent));
        const who = await page.$eval(".stats-row.is-open .stats-name", e => e.textContent.trim());
        await page.click(".stats-row.is-open [data-stats-history]"); await page.waitForSelector(".sh-list, .sh-empty"); await sleep(80);
        const rows = await page.$$eval(".sh-match", e => e.length);
        const tags = await page.$$eval(".sh-tag.is-role", e => e.length);
        if (rows !== ranking || (role === "topTen" && tags < rows)) wrong.push(`${role} ${who}: ${rows} vs ${ranking}`);
        checked++;
        await page.click(".sh-back"); await sleep(150);
      }
    }
    check("Leikjasaga count equals the ranking for Dómari, AD, Fjórði and TOPP 10", wrong.length === 0 && checked > 20, wrong.slice(0, 3).join(" | ") || `${checked} officials`);

    // Allar keppnir: opens on TOPP 20 (every competition and role, unique matches)
    await page.select("#statsLeagueSelect", "__all_competitions__");
    await page.waitForFunction(() => /TOPP 20/.test(document.getElementById("statsRankingTitle").textContent) && document.querySelectorAll(".stats-row").length === 20, { timeout: 20000 });
    const allDefault = await page.evaluate(() => ({ role: document.querySelector("#statsRoleTabs .is-active")?.dataset.role, shown: !document.getElementById("statsRoleTabs").hidden }));
    check("Allar keppnir opens on TOPP 20 with the role selector shown", allDefault.role === "topTen" && allDefault.shown, short(allDefault));
    const allWrong = [];
    for (let i = 0; i < 6; i++) {
      await page.evaluate(i => document.querySelectorAll("#statsRanking .stats-row-button")[i].click(), i); await sleep(120);
      const ranking = await page.$eval(".stats-row.is-open .stats-games strong", e => Number(e.textContent));
      await page.click(".stats-row.is-open [data-stats-history]"); await page.waitForSelector(".sh-list"); await sleep(80);
      const info = await page.evaluate(() => ({ rows: document.querySelectorAll(".sh-match").length, context: document.querySelector(".sh-context").textContent.trim(), competitions: document.querySelectorAll(".sh-match .sh-tag:not(.is-role)").length }));
      if (info.rows !== ranking || info.competitions !== info.rows || info.context !== "Allar keppnir · Öll hlutverk · 2026") allWrong.push(`${i}: ${short(info)} vs ${ranking}`);
      await page.click(".sh-back"); await sleep(150);
    }
    check("Allar keppnir: Leikjasaga matches the TOPP 20 count, with competition and role", allWrong.length === 0, allWrong.slice(0, 2).join(" | ") || "6 officials");
    const url = await page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));
    check("Allar keppnir is kept in the URL", url.keppni === "allar" && url.hlutverk === "topp10", short(url));

    // Allar keppnir by role: ranking = archive counts, Leikjasaga = count
    const ROLE_TEXT = { referees: "Dómari", assistants: "AD", fourthOfficials: "Fjórði" };
    for (const role of Object.keys(ROLE_TEXT)) {
      await page.evaluate(r => document.querySelector(`#statsRoleTabs [data-role="${r}"]`).click(), role); await sleep(300);
      const shown = await page.evaluate(() => ({
        // as shown: 3.3 names Aðstoðardómarar in full on desktop
        title: document.getElementById("statsRankingTitle").innerText.replace(/\s+/g, " ").trim(),
        rows: [...document.querySelectorAll(".stats-row")].map(r => [r.querySelector(".stats-name").textContent.trim(), Number(r.querySelector(".stats-games strong").textContent)]),
        breakdown: document.querySelectorAll(".stats-role-breakdown").length,
      }));
      const expectedRows = overallCounts("2026", role).map(p => [p.name, p.n]);
      check(`Allar keppnir – ${ROLE_TEXT[role]}: every official ranked by matches in that role across all competitions`,
        shown.title === `Allar keppnir · ${role === "assistants" ? "Aðstoðardómarar" : ROLE_TEXT[role]} · 2026` && shown.breakdown === 0 && shown.rows.length > 20 &&
        sameRanking(shown.rows, expectedRows), `${shown.title}: ${shown.rows.length} rows, data ${expectedRows.length}; top ${short(shown.rows.slice(0, 2))}`);
      const roleWrong = [];
      for (const i of [0, 1, 4]) {
        await page.evaluate(i => document.querySelectorAll("#statsRanking .stats-row-button")[i].click(), i); await sleep(120);
        const ranking = await page.$eval(".stats-row.is-open .stats-games strong", e => Number(e.textContent));
        const table = await page.$$eval(".stats-row.is-open .stats-compare", e => e.length);
        await page.click(".stats-row.is-open [data-stats-history]"); await page.waitForSelector(".sh-list"); await sleep(80);
        const info = await page.evaluate(() => ({ rows: document.querySelectorAll(".sh-match").length, context: document.querySelector(".sh-context").textContent.trim(), competitions: document.querySelectorAll(".sh-match .sh-tag:not(.is-role)").length, roleTags: document.querySelectorAll(".sh-tag.is-role").length }));
        if (info.rows !== ranking || info.competitions !== info.rows || info.roleTags !== 0 || table !== 0 || info.context !== `Allar keppnir · ${ROLE_TEXT[role]} · 2026`) roleWrong.push(`${i}: ${short(info)} vs ${ranking}`);
        await page.click(".sh-back"); await sleep(150);
      }
      check(`Allar keppnir – ${ROLE_TEXT[role]}: Leikjasaga lists the matches behind the count`, roleWrong.length === 0, roleWrong.slice(0, 2).join(" | ") || "3 officials");
    }
    const roleUrl = await page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));
    check("Allar keppnir keeps the role in the URL", roleUrl.keppni === "allar" && roleUrl.hlutverk === "fjordi", short(roleUrl));
    const beforeReload = await view(page);
    await page.reload({ waitUntil: "networkidle0" }); await statsLoaded(page);
    const afterReload = await view(page);
    check("Allar keppnir with a role survives a reload", sameView(beforeReload, afterReload) && afterReload.role === "fourthOfficials", short(afterReload));
    await page.evaluate(() => document.querySelector('#statsRoleTabs [data-role="topTen"]').click()); await sleep(300);

    // 3.1: every official has a profile – also those outside the photograph list
    const noProfile = await page.evaluate(() => {
      const has = n => Object.keys(refereeProfiles).some(k => k.toLowerCase() === n.toLowerCase());
      return [...document.querySelectorAll(".stats-row .stats-name")].map(e => e.textContent.trim()).find(n => !has(n)) || null;
    });
    if (noProfile) {
      await page.evaluate(n => [...document.querySelectorAll(".stats-row")].find(r => r.querySelector(".stats-name").textContent.trim() === n).querySelector(".stats-row-button").click(), noProfile); await sleep(200);
      const acts = await page.$$eval(".stats-row.is-open .stats-action", e => e.map(a => a.textContent.replace(/\s+/g, " ").trim()));
      check("an official outside the photograph list gets Dómaraprófíll and Leikjasaga (3.1)", acts.join("|") === "Dómaraprófíll|Leikjasaga", `${noProfile}: ${acts.join(", ")}`);
    }
    await page.close();
  }

  // ================= links and edge cases =================
  {
    // A shared link with Leikjasaga open: Til baka closes it and stays here
    const page = await newPage(DESKTOP);
    await page.goto(PREVIEW + "referee-stats.html?timabil=2026&keppni=Besta%20deild%20kvenna&hlutverk=ad&leikjasaga=" + encodeURIComponent(LINKED_AD), { waitUntil: "networkidle0" });
    await statsLoaded(page); await page.waitForSelector(".sh-list, .sh-empty"); await sleep(200);
    const linked = await page.evaluate(() => ({ title: document.getElementById("statsHistoryTitle")?.textContent.trim(), context: document.querySelector(".sh-context")?.textContent.trim() }));
    check("a link to Leikjasaga opens it in the linked view", linked.title === LINKED_AD && linked.context === "Besta deild kvenna · AD · 2026", short(linked));
    await page.click(".sh-back"); await sleep(300);
    const stay = await view(page);
    const param = await page.evaluate(() => new URLSearchParams(location.search).get("leikjasaga"));
    check("…and Til baka closes it without leaving the page", stay.path === "referee-stats.html" && !stay.panel && param === null && stay.league === "Besta deild kvenna" && stay.role === "assistants", short(stay));

    // Unknown values in the URL fall back to the defaults
    await page.goto(PREVIEW + "referee-stats.html?timabil=1999&keppni=Engin&hlutverk=xyz", { waitUntil: "networkidle0" });
    await statsLoaded(page);
    const fallback = await view(page);
    check("unknown season/competition/role in the URL fall back to the newest season", fallback.year === "2026" && fallback.league === "Besta deild karla" && fallback.role === "referees", short(fallback));

    // The homepage profile still behaves as before when opened there
    await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" }); await sleep(300);
    await page.evaluate(() => renderRefereeProfileV2("Jóhann Ingi Jónsson"));
    await page.waitForSelector(".referee-profile-overlay-v2"); await sleep(300);
    await page.click(".referee-profile-overlay-v2 .referee-profile-back"); await sleep(500);
    const home = await page.evaluate(() => ({ path: location.pathname.split("/").pop(), overlay: !!document.querySelector(".referee-profile-overlay-v2"), tabs: document.querySelectorAll(".date-tab").length }));
    check("homepage: a profile opened there still closes back to the matches", (home.path === "index.html" || home.path === "") && !home.overlay && home.tabs === 5, short(home));
    await page.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
