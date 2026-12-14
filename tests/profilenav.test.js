// Dómaraprófíll links – straight into the profile, no homepage on the way
//
// index.html#profill=<name>[&timabil=…][&fra=tolfraedi] (Hverjir dæma
// hvar?'s Dómaraprófíll, shared links). Checked on a throttled connection,
// every animation frame from the first one:
//   - the Leikir homepage is never shown before or under the profile; the
//     profile's loading frame shows from the first frame
//   - the archive download starts at once (preload, one download) and the
//     standings preload is skipped
//   - browser back returns to Hverjir dæma hvar? with season, competition,
//     role, every expanded referee and the scroll position; forward and
//     reload reopen the profile
//   - a direct link opens the profile; "Til baka" then shows the homepage
//     and clears the link; an unknown name shows the homepage
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH } = require("./config");

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };

// Frame recorder on index.html: is the homepage visible, is the profile (or
// its loading frame) there?
function recorder() {
  if (!/index\.html$|\/$/.test(location.pathname)) return;
  const t0 = performance.now();
  const rec = window.__frames = { frames: 0, home: 0, firstContent: null, firstCover: null, profileAt: null, firstHomeAt: null };
  const tick = () => {
    rec.frames++;
    const header = document.querySelector(".site-header");
    const cover = document.querySelector(".rp-boot-overlay, .referee-profile-overlay-v2");
    if (header && rec.firstContent === null) rec.firstContent = rec.frames;
    const headerShown = header && getComputedStyle(header).visibility !== "hidden" && header.getBoundingClientRect().height > 0;
    if (headerShown && !document.querySelector(".referee-profile-overlay-v2 .rp-card")) { rec.home++; if (rec.firstHomeAt === null) rec.firstHomeAt = Math.round(performance.now() - t0); }
    if (cover && rec.firstCover === null) rec.firstCover = rec.frames;
    if (document.querySelector(".referee-profile-overlay-v2 .rp-card")) { rec.profileAt = Math.round(performance.now() - t0); return; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new" });
  const errors = [];
  async function newPage(viewport) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    const cdp = await page.target().createCDPSession();
    await cdp.send("Network.enable");
    // A mobile-like connection, so a homepage frame would be caught
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 60, downloadThroughput: 12e6 / 8, uploadThroughput: 3e6 / 8 });
    await page.evaluateOnNewDocument(recorder);
    return page;
  }
  const frames = page => page.evaluate(() => window.__frames);
  const statsView = page => page.evaluate(() => ({
    path: location.pathname.split("/").pop(),
    year: document.getElementById("statsYearSelect")?.value,
    league: document.getElementById("statsLeagueSelect")?.value,
    role: document.querySelector("#statsRoleTabs .is-active")?.dataset.role,
    open: [...document.querySelectorAll(".stats-row.is-open .stats-name")].map(e => e.textContent.trim()).sort(),
    scrollY: Math.round(scrollY)
  }));

  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const page = await newPage(viewport);
    await page.goto(PREVIEW + "referee-stats.html?timabil=2025&keppni=Lengjudeild%20karla&hlutverk=domari", { waitUntil: "networkidle0" });
    await page.waitForSelector("#statsRanking .stats-row");
    // Two referees expanded, scrolled down to the second
    await page.evaluate(() => document.querySelectorAll("#statsRanking .stats-row-button")[1].click());
    await page.evaluate(() => document.querySelectorAll("#statsRanking .stats-row-button")[3].click());
    await page.evaluate(() => { const r = document.querySelectorAll(".stats-row.is-open")[1]; r.scrollIntoView({ block: "center" }); });
    await sleep(300);
    const before = await statsView(page);
    const target = await page.evaluate(() => document.querySelectorAll(".stats-row.is-open")[1].querySelector(".stats-name").textContent.trim());

    // ---- Dómaraprófíll ----
    await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.evaluate(() => document.querySelectorAll(".stats-row.is-open")[1].querySelector("[data-stats-profile]").click())]);
    await page.waitForSelector(".referee-profile-overlay-v2 .rp-card", { timeout: 60000 }); await sleep(200);
    const f1 = await frames(page);
    const shown = await page.evaluate(() => ({ name: document.querySelector(".rp-hero h1")?.textContent.trim(), boot: !!document.querySelector(".rp-boot-overlay"), hash: /profill=/.test(location.hash) }));
    check(`${label}: Dómaraprófíll opens with no homepage frame, the loading frame from the first frame with page content`, f1.home === 0 && f1.firstCover !== null && f1.firstCover <= f1.firstContent && shown.name === target && !shown.boot, short({ ...f1, ...shown, target }));
    const res = await page.evaluate(() => {
      const entries = performance.getEntriesByType("resource");
      const archive = entries.filter(e => /data\/archive\.json/.test(e.name));
      const games = entries.find(e => /data\/games\.json/.test(e.name));
      return { archive: archive.length, archiveStart: Math.round(archive[0]?.startTime), gamesEnd: Math.round(games?.responseEnd), standings: entries.filter(e => /standings-\d{4}\.json|standings\.json$/.test(e.name)).length };
    });
    check(`${label}: the archive download starts at once, alongside games.json, and only once; no standings download`, res.archive === 1 && res.archiveStart < res.gamesEnd && res.standings === 0, short(res));

    // ---- browser back: the same view, every expanded referee, scroll ----
    await page.goBack({ waitUntil: "networkidle0" });
    await page.waitForSelector("#statsRanking .stats-row.is-open"); await sleep(400);
    const back = await statsView(page);
    check(`${label}: browser back restores season, competition, role, every expanded referee and the scroll position`, JSON.stringify(back) === JSON.stringify(before) && back.open.length === 2, short({ before, back }));

    // ---- forward and reload reopen the profile, again with no homepage ----
    await page.goForward({ waitUntil: "load" });
    await page.waitForSelector(".referee-profile-overlay-v2 .rp-card", { timeout: 60000 }); await sleep(200);
    const f2 = await frames(page);
    const fwd = await page.evaluate(() => document.querySelector(".rp-hero h1")?.textContent.trim());
    check(`${label}: browser forward reopens the profile without a homepage frame`, fwd === target && (f2 === null || f2.home === 0), short({ fwd, f2 }));
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".referee-profile-overlay-v2 .rp-card", { timeout: 60000 }); await sleep(200);
    const f3 = await frames(page);
    check(`${label}: reload keeps the profile open, without a homepage frame`, (await page.evaluate(() => document.querySelector(".rp-hero h1")?.textContent.trim())) === target && f3.home === 0, short(f3));

    // ---- "Til baka" returns to the same stats view ----
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click(".referee-profile-overlay-v2 .referee-profile-back")]);
    await page.waitForSelector("#statsRanking .stats-row.is-open"); await sleep(400);
    const tilBaka = await statsView(page);
    check(`${label}: "Til baka" returns to the same view, expanded referees and scroll`, JSON.stringify(tilBaka) === JSON.stringify(before), short({ before, tilBaka }));
    await page.close();

    // ---- a direct (shared) link ----
    const direct = await newPage(viewport);
    await direct.goto(PREVIEW + "index.html#" + new URLSearchParams({ profill: target, timabil: "2025" }), { waitUntil: "load" });
    await direct.waitForSelector(".referee-profile-overlay-v2 .rp-card", { timeout: 60000 }); await sleep(200);
    const f4 = await frames(direct);
    check(`${label}: a direct profile link opens the profile with no homepage frame`, f4.home === 0 && f4.firstCover !== null && f4.firstCover <= f4.firstContent && (await direct.evaluate(() => document.querySelector(".rp-hero h1")?.textContent.trim())) === target, short(f4));
    await direct.click(".referee-profile-overlay-v2 .referee-profile-back"); await sleep(500);
    const home = await direct.evaluate(() => ({
      profile: !!document.querySelector(".referee-profile-overlay-v2"), boot: document.documentElement.classList.contains("profile-boot"),
      header: getComputedStyle(document.querySelector(".site-header")).visibility, games: !!document.querySelector("#games-container > *"), hash: location.hash
    }));
    check(`${label}: "Til baka" from a direct link shows the homepage and clears the link`, !home.profile && !home.boot && home.header === "visible" && home.games && home.hash === "", short(home));
    await direct.close();

    // ---- an unknown name shows the homepage ----
    const unknown = await newPage(viewport);
    await unknown.goto(PREVIEW + "index.html#profill=Enginn%20Svona%20Ma%C3%B0ur", { waitUntil: "networkidle0" });
    await sleep(500);
    const u = await unknown.evaluate(() => ({ boot: !!document.querySelector(".rp-boot-overlay"), cls: document.documentElement.classList.contains("profile-boot"), header: getComputedStyle(document.querySelector(".site-header")).visibility, profile: !!document.querySelector(".referee-profile-overlay-v2"), hash: location.hash }));
    check(`${label}: a link to an unknown name shows the homepage`, !u.boot && !u.cls && u.header === "visible" && !u.profile && u.hash === "", short(u));
    await unknown.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
