// Leikskýrsla suite: the match report shared by the homepage and
// "Hverjir dæma hvar?" (js/match-report.js).
//
//   Leikjasaga  – the score opens Leikskýrsla on top of the list; ×,
//                 Escape, the browser's back button and (on phones) a
//                 swipe close it and return to Leikjasaga with the list
//                 at the same scroll position. A played match without a
//                 report shows the teams and a note.
//   Homepage    – the "Leikskýrsla" button works exactly as before (no
//                 history entry), now also with Escape.
//   Layout      – no "Leikjasaga" kicker above the name; tighter space
//                 around the Tímabil selector.
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR, readData } = require("./config");
const { sampleWeek } = require("./sample-week");

const SAMPLE = JSON.stringify(sampleWeek(path.join(DATA_DIR, "archive.json")));
const ARCHIVE = readData("archive.json").games;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 240 ? s.slice(0, 237) + "…" : s; };

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

// A played match without a report file (data/match-reports/<id>.json)
const MISSING_ID = "767936";
const MISSING_GAME = ARCHIVE.find(g => String(g.id) === MISSING_ID);
const MISSING_REF = MISSING_GAME?.officials.find(o => /^(dómari|referee)$/i.test(o.role))?.name;

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 180000 });
  const errors = [];

  async function newPage(viewport) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: SAMPLE });
      return r.continue();
    });
    return page;
  }

  const statsLoaded = page => page.waitForFunction(() =>
    document.querySelector("#statsRanking .stats-row") && typeof statsReady !== "undefined", { timeout: 20000 })
    .then(() => page.evaluate(() => statsReady)).then(() => sleep(250));

  const reportOpen = page => page.waitForFunction(() => {
    const o = document.getElementById("match-report-overlay");
    return o && !o.hidden && document.querySelector("#match-report-content .match-report-header");
  }, { timeout: 10000 }).then(() => sleep(200));

  const press = (page, mobile, selector) => mobile ? page.tap(selector) : page.click(selector);

  // Leikjasaga + report state in one read
  const state = page => page.evaluate(() => {
    const overlay = document.getElementById("match-report-overlay");
    const body = document.querySelector("#statsHistory .sh-body");
    const params = new URLSearchParams(location.search);
    return {
      report: Boolean(overlay && !overlay.hidden),
      history: !document.getElementById("statsHistory").hidden && Boolean(document.querySelector("#statsHistory .sh-list")),
      listScroll: body ? Math.round(body.scrollTop) : null,
      pageScroll: Math.round(window.scrollY),
      leikjasaga: params.get("leikjasaga"),
      leikskyrsla: params.get("leikskyrsla"),
      locked: document.body.classList.contains("modal-open"),
      focus: document.activeElement?.dataset?.reportId || null,
    };
  });

  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const mobile = label === "mobile";
    const page = await newPage(viewport);

    // ---- Tímabil: less space above and below ----
    await page.goto(PREVIEW + "referee-stats.html", { waitUntil: "networkidle0" });
    await statsLoaded(page);
    const space = await page.evaluate(() => {
      const header = document.querySelector(".site-header, header").getBoundingClientRect();
      const select = document.querySelector(".stats-season-select").getBoundingClientRect();
      const next = (innerWidth <= 767 ? document.querySelector(".stats-filter-row") : document.querySelector(".stats-overview:not([hidden]), .stats-ranking")).getBoundingClientRect();
      // Desktop (3.2.3): the season shares the role row; measure that row
      const row = innerWidth <= 767 ? select : document.querySelector(".stats-filters").getBoundingClientRect();
      return { above: Math.round(row.top - header.bottom), below: Math.round(next.top - row.bottom) };
    });
    const [maxAbove, maxBelow, min] = mobile ? [12, 12, 8] : [22, 18, 12];
    check(`${label}: tighter space around Tímabil`, space.above <= maxAbove && space.below <= maxBelow && space.above >= min && space.below >= min, short(space));

    // ---- A long Leikjasaga: Allar keppnir, TOPP 20, the first official ----
    await page.goto(PREVIEW + "referee-stats.html?timabil=2026&keppni=allar&hlutverk=topp10", { waitUntil: "networkidle0" });
    await statsLoaded(page);
    await page.waitForFunction(() => document.querySelectorAll(".stats-row").length === 20, { timeout: 20000 });
    await page.evaluate(() => document.querySelector("#statsRanking .stats-row-button").click()); await sleep(250);
    await page.evaluate(() => window.scrollTo(0, 120)); await sleep(250);
    await press(page, mobile, ".stats-row.is-open [data-stats-history]");
    await page.waitForSelector(".sh-list"); await sleep(300);

    // Header: no kicker, the name at the top of the title block
    const head = await page.evaluate(() => {
      const title = document.querySelector(".sh-title");
      const h2 = document.getElementById("statsHistoryTitle");
      return {
        kicker: document.querySelectorAll(".sh-kicker").length,
        word: /leikjasaga/i.test(document.querySelector(".sh-head").textContent),
        first: title.firstElementChild === h2,
        offset: Math.round(h2.getBoundingClientRect().top - title.getBoundingClientRect().top),
      };
    });
    check(`${label}: no LEIKJASAGA heading above the name, no space left for it`, head.kicker === 0 && !head.word && head.first && head.offset <= 1, short(head));

    const scores = await page.evaluate(() => ({
      rows: document.querySelectorAll(".sh-match").length,
      links: document.querySelectorAll(".sh-match button.sh-score[data-report-id]").length,
      label: document.querySelector("button.sh-score")?.getAttribute("aria-label"),
      cursor: getComputedStyle(document.querySelector("button.sh-score")).cursor,
    }));
    check(`${label}: every score in Leikjasaga opens Leikskýrsla`, scores.rows > 10 && scores.links === scores.rows && /^Leikskýrsla: /.test(scores.label) && scores.cursor === "pointer", short(scores));

    // Scroll the list, then open a score that is in view
    await page.evaluate(() => { const b = document.querySelector(".sh-body"); b.scrollTop = Math.round((b.scrollHeight - b.clientHeight) / 2); });
    await sleep(250);
    const before = await state(page);
    check(`${label}: the Leikjasaga list scrolls (test setup)`, before.listScroll > 50, short(before));

    const target = await page.evaluate(() => {
      const body = document.querySelector(".sh-body").getBoundingClientRect();
      const button = [...document.querySelectorAll("button.sh-score")].find(b => {
        const r = b.getBoundingClientRect();
        return r.top > body.top + 10 && r.bottom < body.bottom - 10;
      });
      button.id = "test-score";
      return { id: button.dataset.reportId, home: button.dataset.home, away: button.dataset.away, score: button.textContent.trim() };
    });

    const openReport = async () => { await press(page, mobile, "#test-score"); await reportOpen(page); };
    await openReport();
    const report = await page.evaluate(() => {
      const modal = document.querySelector(".match-report-modal").getBoundingClientRect();
      const top = document.elementFromPoint(modal.left + modal.width / 2, modal.top + Math.min(modal.height / 2, 200));
      const names = [...document.querySelectorAll(".match-report-team-name")].map(e => e.textContent.trim());
      return {
        names,
        score: document.querySelector(".match-report-score").textContent.replace(/\s+/g, ""),
        timeline: Boolean(document.querySelector(".match-report-timeline")),
        onTop: Boolean(top?.closest(".match-report-modal")),
        background: getComputedStyle(document.querySelector(".match-report-modal")).backgroundColor,
        surface: getComputedStyle(document.body).getPropertyValue("--v3-surface").trim(),
        width: Math.round(modal.width),
      };
    });
    check(`${label}: the score opens that match's Leikskýrsla above Leikjasaga`,
      report.names.join("|") === `${target.home}|${target.away}` && (report.score.match(/\d+/g) || []).join("-") === (target.score.match(/\d+/g) || []).join("-") && report.timeline && report.onTop,
      short({ report, target }));
    check(`${label}: Leikskýrsla has the homepage design (v3 surface)`, report.background !== "rgba(0, 0, 0, 0)" && report.width >= (mobile ? 340 : 400), short({ bg: report.background, surface: report.surface, width: report.width }));
    let s = await state(page);
    check(`${label}: Leikskýrsla has its own history entry, Leikjasaga stays below`, s.report && s.history && s.leikskyrsla === target.id && s.leikjasaga && s.locked, short(s));

    // × returns to Leikjasaga, same scroll
    await press(page, mobile, "#match-report-close"); await sleep(400);
    s = await state(page);
    check(`${label}: × closes Leikskýrsla back to Leikjasaga at the same scroll position`,
      !s.report && s.history && s.listScroll === before.listScroll && s.pageScroll === before.pageScroll && !s.leikskyrsla && s.leikjasaga === before.leikjasaga && s.locked, short({ s, before: before.listScroll }));

    // Escape closes only the report
    await openReport();
    await page.keyboard.press("Escape"); await sleep(400);
    s = await state(page);
    check(`${label}: Escape closes Leikskýrsla only, Leikjasaga stays at the same scroll (page still locked)`, !s.report && s.history && s.listScroll === before.listScroll && !s.leikskyrsla && s.locked, short(s));

    // Browser back closes the report, not Leikjasaga
    await openReport();
    await page.goBack(); await sleep(500);
    s = await state(page);
    check(`${label}: browser back closes Leikskýrsla, Leikjasaga stays at the same scroll`, !s.report && s.history && s.listScroll === before.listScroll && !s.leikskyrsla && s.leikjasaga === before.leikjasaga && s.locked, short(s));

    // Keyboard: Enter on the score, focus on ×, Escape back to the score
    if (!mobile) {
      await page.focus("#test-score");
      await page.keyboard.press("Enter"); await reportOpen(page);
      const onClose = await page.evaluate(() => document.activeElement?.id);
      await page.keyboard.press("Escape"); await sleep(400);
      s = await state(page);
      check("desktop: keyboard – Enter opens Leikskýrsla on ×, Escape returns focus to the score", onClose === "match-report-close" && !s.report && s.history && s.focus === target.id && s.listScroll === before.listScroll, short({ onClose, s }));
    }

    // Swipe to close on phones
    if (mobile) {
      await openReport();
      const box = await page.$eval(".match-report-modal", e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 40 }; });
      await page.touchscreen.touchStart(box.x, box.y);
      for (let i = 1; i <= 8; i++) await page.touchscreen.touchMove(box.x, box.y + i * 20);
      await page.touchscreen.touchEnd(); await sleep(700);
      s = await state(page);
      check("mobile: swiping Leikskýrsla down returns to Leikjasaga at the same scroll", !s.report && s.history && s.listScroll === before.listScroll && !s.leikskyrsla && s.leikjasaga === before.leikjasaga && s.locked, short(s));
    }

    // No stray history entries: one back step closes Leikjasaga
    await page.goBack(); await sleep(500);
    s = await state(page);
    const ranking = await page.evaluate(() => ({ open: document.querySelector(".stats-row.is-open .stats-name")?.textContent.trim() || null, keppni: new URLSearchParams(location.search).get("keppni") }));
    check(`${label}: the next back step closes Leikjasaga and keeps the ranking view`, !s.history && !s.report && !s.leikjasaga && ranking.open && ranking.keppni === "allar" && s.pageScroll === before.pageScroll && !s.locked, short({ s, ranking }));

    // ---- A played match without a report ----
    await page.goto(PREVIEW + "referee-stats.html?timabil=2025&keppni=Lengjudeild%20karla&hlutverk=domari&leikjasaga=" + encodeURIComponent(MISSING_REF), { waitUntil: "networkidle0" });
    await statsLoaded(page); await page.waitForSelector(".sh-list"); await sleep(250);
    await page.evaluate(id => { const b = document.querySelector(`button.sh-score[data-report-id="${id}"]`); b.id = "test-missing"; b.scrollIntoView({ block: "center" }); }, MISSING_ID);
    await sleep(200);
    await press(page, mobile, "#test-missing"); await reportOpen(page);
    const missing = await page.evaluate(() => ({
      note: document.querySelector(".match-report-missing")?.textContent.trim(),
      names: [...document.querySelectorAll(".match-report-team-name")].map(e => e.textContent.trim()).join("|"),
      score: document.querySelector(".match-report-score").textContent.trim(),
      timeline: Boolean(document.querySelector(".match-report-timeline")),
    }));
    check(`${label}: a match without a report shows the teams and a note`,
      missing.note === "Leikskýrsla er ekki aðgengileg fyrir þennan leik." && missing.names === `${MISSING_GAME.home}|${MISSING_GAME.away}` &&
      missing.score === `${MISSING_GAME.homeScore} – ${MISSING_GAME.awayScore}` && !missing.timeline, short(missing));
    await press(page, mobile, "#match-report-close"); await sleep(400);
    s = await state(page);
    check(`${label}: …and closes back to Leikjasaga`, !s.report && s.history && !s.leikskyrsla, short(s));

    // A report opened after the missing one renders normally again
    await page.evaluate(id => { const b = [...document.querySelectorAll("button.sh-score")].find(x => x.dataset.reportId !== id); b.id = "test-other"; b.scrollIntoView({ block: "center" }); }, MISSING_ID);
    await sleep(200);
    await press(page, mobile, "#test-other"); await reportOpen(page);
    const other = await page.evaluate(() => ({ note: Boolean(document.querySelector(".match-report-missing")), timeline: Boolean(document.querySelector(".match-report-timeline")) }));
    check(`${label}: the next report renders normally`, !other.note && other.timeline, short(other));
    await page.close();
  }

  // ================= homepage: unchanged behaviour =================
  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const mobile = label === "mobile";
    const page = await newPage(viewport);
    await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    await page.waitForSelector("#games-container .match-report-button", { timeout: 15000 }); await sleep(300);
    const start = await page.evaluate(() => ({ len: history.length, url: location.href }));
    await page.evaluate(() => document.querySelector("#games-container .match-report-button").id = "test-home-report");
    await press(page, mobile, "#test-home-report"); await reportOpen(page);
    const opened = await page.evaluate(() => ({
      timeline: Boolean(document.querySelector(".match-report-timeline")),
      locked: document.body.classList.contains("modal-open"),
      len: history.length, url: location.href,
      dock: getComputedStyle(document.querySelector(".date-tabs")).visibility,
    }));
    check(`homepage ${label}: Leikskýrsla opens as before (no history entry)`, opened.timeline && opened.locked && opened.len === start.len && opened.url === start.url && (!mobile || opened.dock === "hidden"), short(opened));
    await press(page, mobile, "#match-report-close"); await sleep(300);
    let closed = await page.evaluate(() => ({ hidden: document.getElementById("match-report-overlay").hidden, locked: document.body.classList.contains("modal-open") }));
    check(`homepage ${label}: × closes it and unlocks the page`, closed.hidden && !closed.locked, short(closed));
    await press(page, mobile, "#test-home-report"); await reportOpen(page);
    await page.keyboard.press("Escape"); await sleep(300);
    closed = await page.evaluate(() => ({ hidden: document.getElementById("match-report-overlay").hidden, locked: document.body.classList.contains("modal-open"), url: location.href }));
    check(`homepage ${label}: Escape closes it`, closed.hidden && !closed.locked && closed.url === start.url, short(closed));
    if (mobile) {
      await page.tap("#test-home-report"); await reportOpen(page);
      const box = await page.$eval(".match-report-modal", e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 40 }; });
      await page.touchscreen.touchStart(box.x, box.y);
      for (let i = 1; i <= 8; i++) await page.touchscreen.touchMove(box.x, box.y + i * 20);
      await page.touchscreen.touchEnd(); await sleep(700);
      closed = await page.evaluate(() => ({ hidden: document.getElementById("match-report-overlay").hidden, locked: document.body.classList.contains("modal-open"), len: history.length }));
      check("homepage mobile: swipe down closes it", closed.hidden && !closed.locked && closed.len === start.len, short(closed));
    }
    await page.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
