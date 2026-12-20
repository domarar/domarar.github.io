// Dómaraprófíll – Spjöld og víti match lists
//
// Seinna gula, Rauð spjöld and Víti open the matches behind them (Gul
// spjöld does not):
//   lists   – every main referee, every season and Öll: each list equals an
//             independent recount from the match reports (main-referee
//             matches of that season; SECOND_YELLOW / RED + EXPULSION /
//             PENALTY + PENALTY_FAILED outside a shoot-out), one row per
//             match, newest first, and adds up to the card it opens; a card
//             with nothing to list is not a button
//   use     – desktop + mobile: one list at a time, the same card closes it,
//             keyboard; a match opens its Leikskýrsla on top of the profile
//             (hit-tested) without downloading the report again; closing it
//             leaves the profile, season, open list and scroll as they were
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
// Counted as the website counts: KSÍ's events with the documented corrections (data/ksi-corrections.json)
const { statisticalEvents } = require("./ksi-corrections");
const { countsInStatistics } = require("./policy");

const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
const REPORT_DIR = path.join(DATA_DIR, "match-reports");
const REPORTS = new Map(fs.readdirSync(REPORT_DIR).filter(f => f.endsWith(".json")).map(f => [f.replace(/\.json$/, ""), JSON.parse(fs.readFileSync(path.join(REPORT_DIR, f), "utf8"))]));
const EMPTY_WEEK = JSON.stringify({ updatedAt: new Date().toISOString(), games: [] });
const DESKTOP = { width: 1440, height: 1000 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };

const REF = new Set(["dómari", "referee"]);
const lc = s => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
const isRef = (g, name) => (g.officials || []).some(o => o.name === name && REF.has(lc(o.role)));
const TESTS = {
  second: e => e.eventType?.fcdName === "SECOND_YELLOW",
  red: e => e.eventType?.fcdName === "RED" || e.eventType?.fcdName === "EXPULSION",
  penalty: e => e.matchPhase?.fcdName !== "PEN" && (e.eventType?.fcdName === "PENALTY" || e.eventType?.fcdName === "PENALTY_FAILED")
};
const LABEL = { second: "Seinna gula", red: "Rauð spjöld", penalty: "Víti" };

function expected(name, season) {
  const out = { second: [], red: [], penalty: [] };
  for (const g of ARCHIVE) {
    // Reykjavíkurmót is not counted (tests/policy.js)
    if (!countsInStatistics(g) || !isRef(g, name) || (season !== "all" && !g.date.startsWith(season))) continue;
    const rep = REPORTS.get(String(g.id));
    if (!rep) continue;
    for (const k in TESTS) { const n = statisticalEvents(rep).filter(TESTS[k]).length; if (n) out[k].push({ id: String(g.id), date: Date.parse(g.date), count: n }); }
  }
  return out;
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 600000 });
  const errors = [];
  async function newPage(viewport) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: EMPTY_WEEK });
      return r.continue();
    });
    await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    await page.evaluate(() => loadArchives());
    return page;
  }

  // ================= 1. every referee, every season and Öll =================
  {
    const page = await newPage(DESKTOP);
    const read = (name, season) => page.evaluate(async (n, s) => {
      await renderRefereeProfileV2(n, s);
      const sec = document.querySelector(".rp-events");
      const card = label => [...sec.querySelectorAll(".rp-event-grid .rp-event")].find(c => c.querySelector(".rp-event-label").textContent.trim() === label);
      const out = { season: document.querySelector(".rp-season.is-active")?.dataset.profileSeason };
      out.yellowButton = card("Gul spjöld")?.tagName === "BUTTON";
      for (const [k, label] of Object.entries({ second: "Seinna gula", red: "Rauð spjöld", penalty: "Víti" })) {
        const c = card(label);
        const panel = sec.querySelector(`[data-rp-event-panel="${k}"]`);
        out[k] = {
          value: Number(c.querySelector(".rp-event-value").textContent), button: c.tagName === "BUTTON", controls: c.getAttribute("aria-controls"),
          hidden: panel ? panel.hidden : null, panelId: panel?.id || null,
          sum: panel?.querySelector(".rp-event-list-sum")?.textContent.trim() || null,
          rows: panel ? [...panel.querySelectorAll("[data-rp-report]")].map(b => ({ id: b.dataset.rpReport, count: Number(b.querySelector(".rp-event-match-count").textContent), teams: b.querySelector(".rp-event-match-teams").textContent.trim(), date: b.querySelector(".rp-event-match-date").textContent.trim(), comp: b.querySelector(".rp-event-match-comp").textContent.trim() })) : []
        };
      }
      return out;
    }, name, season);

    const referees = [...new Set(ARCHIVE.flatMap(g => (g.officials || []).filter(o => REF.has(lc(o.role)) && o.name).map(o => o.name)))];
    const bad = { recount: [], sum: [], order: [], once: [], button: [], fields: [] };
    let views = 0, rows = 0, multi = 0;
    for (const name of referees) {
      const seasons = [...new Set(ARCHIVE.filter(g => isRef(g, name)).map(g => g.date.slice(0, 4)))];
      for (const season of [...seasons, "all"]) {
        const got = await read(name, season);
        const want = expected(name, season);
        views++;
        const where = `${name} ${season}`;
        if (got.yellowButton) bad.button.push(`${where}: Gul spjöld is a button`);
        for (const k of ["second", "red", "penalty"]) {
          const g = got[k], w = want[k];
          rows += g.rows.length;
          multi += g.rows.filter(r => r.count > 1).length;
          const wantSorted = [...w].sort((a, b) => b.date - a.date);
          // Same matches and counts as the recount (order checked separately)
          const key = list => list.map(r => `${r.id}:${r.count}`).sort().join("|");
          if (key(g.rows) !== key(w)) bad.recount.push(`${where} ${k}: ${g.rows.length} rows ≠ ${w.length}`);
          if (g.rows.reduce((n, r) => n + r.count, 0) !== g.value) bad.sum.push(`${where} ${k}: rows add to ${g.rows.reduce((n, r) => n + r.count, 0)}, card ${g.value}`);
          if (g.rows.length && !(g.sum || "").startsWith(`${g.value} `)) bad.sum.push(`${where} ${k}: heading "${g.sum}" vs ${g.value}`);
          const dates = g.rows.map(r => w.find(x => x.id === r.id)?.date ?? 0);
          if (dates.some((d, i) => i && d > dates[i - 1])) bad.order.push(`${where} ${k}`);
          if (new Set(g.rows.map(r => r.id)).size !== g.rows.length) bad.once.push(`${where} ${k}`);
          if (g.button !== (w.length > 0) || (g.button && (g.controls !== g.panelId || g.hidden !== true))) bad.button.push(`${where} ${k}: button ${g.button}, ${w.length} matches, ${short({ c: g.controls, p: g.panelId, h: g.hidden })}`);
          if (g.rows.some(r => !r.teams.includes(" – ") || !/\d{4}$/.test(r.date) || !r.comp)) bad.fields.push(`${where} ${k}`);
        }
      }
    }
    check(`lists equal an independent recount for every main referee, season and Öll (${referees.length} referees)`, bad.recount.length === 0 && views > 400, bad.recount.slice(0, 3).join(" | ") || `${views} views, ${rows} rows`);
    check("every list adds up to its card (Seinna gula, Rauð spjöld = RED + EXPULSION, Víti)", bad.sum.length === 0, bad.sum.slice(0, 3).join(" | ") || `${views * 3} lists`);
    check("one row per match, with its number of events; newest first", bad.once.length === 0 && bad.order.length === 0 && multi > 0, (bad.once.concat(bad.order)).slice(0, 3).join(" | ") || `${multi} rows with more than one event`);
    check("Seinna gula, Rauð spjöld and Víti are buttons when there are matches to list; Gul spjöld never", bad.button.length === 0, bad.button.slice(0, 3).join(" | "));
    check("each row shows date, competition and teams", bad.fields.length === 0, bad.fields.slice(0, 3).join(" | "));
    await page.close();
  }

  // ================= 2. using the lists =================
  const rich = "Þórður Þorsteinsson Þórðarson";
  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const page = await newPage(viewport);
    const reportRequests = [];
    page.on("request", r => { if (/data\/match-reports\//.test(r.url())) reportRequests.push(r.url()); });
    await page.evaluate(n => renderRefereeProfileV2(n, "2026"), rich);
    await sleep(300);
    const state = () => page.evaluate(() => {
      const sec = document.querySelector(".rp-events");
      const card = document.querySelector(".referee-profile-overlay-v2 .rp-card");
      return {
        name: document.querySelector(".rp-hero h1")?.textContent.trim(), season: document.querySelector(".rp-season.is-active")?.dataset.profileSeason,
        open: [...sec.querySelectorAll("[data-rp-event-panel]")].filter(p => !p.hidden).map(p => p.dataset.rpEventPanel),
        expanded: [...sec.querySelectorAll("[data-rp-event-list]")].filter(b => b.getAttribute("aria-expanded") === "true").map(b => b.dataset.rpEventList),
        scroll: Math.round(card.scrollTop)
      };
    });
    const clickCard = k => page.evaluate(k => document.querySelector(`[data-rp-event-list="${k}"]`).click(), k);

    await clickCard("red"); await sleep(150);
    const s1 = await state();
    await clickCard("second"); await sleep(150);
    const s2 = await state();
    await clickCard("second"); await sleep(150);
    const s3 = await state();
    check(`${label}: a card opens its list, another card switches to its list, the same card closes it`, s1.open.join() === "red" && s1.expanded.join() === "red" && s2.open.join() === "second" && s2.expanded.join() === "second" && s3.open.length === 0 && s3.expanded.length === 0, short({ s1: s1.open, s2: s2.open, s3: s3.open }));

    // Keyboard: Enter on the card
    await page.evaluate(() => document.querySelector('[data-rp-event-list="penalty"]').focus());
    await page.keyboard.press("Enter"); await sleep(200);
    const kb = await state();
    check(`${label}: keyboard – Enter on a card opens its list`, kb.open.join() === "penalty" && kb.expanded.join() === "penalty", short(kb));

    // A match → Leikskýrsla on top, no second download, profile kept
    const row = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-rp-event-panel="penalty"] [data-rp-report]')].pop(); b.scrollIntoView({ block: "center" }); b.id = "test-event-row"; return b.dataset.rpReport; });
    await sleep(400);
    const before = await state();
    reportRequests.length = 0;
    await page.click("#test-event-row");
    await page.waitForFunction(id => { const o = document.getElementById("match-report-overlay"); return o && !o.hidden && o.dataset.matchId === id; }, { timeout: 15000 }, row).catch(() => {});
    const top = await page.evaluate(() => {
      const rep = document.getElementById("match-report-overlay"); const m = rep.querySelector(".match-report-modal").getBoundingClientRect();
      const r = document.getElementById("test-event-row").getBoundingClientRect();
      return { modal: rep.contains(document.elementFromPoint(m.left + m.width / 2, m.top + Math.min(60, m.height / 2))), overRow: rep.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), id: rep.dataset.matchId, content: document.getElementById("match-report-content").textContent.trim().length };
    });
    check(`${label}: a match opens its Leikskýrsla in front of the profile`, top.modal && top.overRow && top.id === row && top.content > 20, short(top));
    check(`${label}: the report already loaded is used – no new download`, reportRequests.length === 0, short(reportRequests));
    await page.keyboard.press("Escape"); await sleep(400);
    const after = await state();
    check(`${label}: closing Leikskýrsla keeps profile, season, open list and scroll`, JSON.stringify(after) === JSON.stringify(before), short({ before, after }));

    // Keyboard on a match row: focus returns to it
    await page.evaluate(() => document.getElementById("test-event-row").focus());
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.getElementById("match-report-overlay").hidden, { timeout: 15000 }).catch(() => {});
    await page.keyboard.press("Escape"); await sleep(400);
    const focus = await page.evaluate(() => ({ focused: document.activeElement?.id, open: [...document.querySelectorAll("[data-rp-event-panel]")].filter(p => !p.hidden).map(p => p.dataset.rpEventPanel) }));
    check(`${label}: keyboard – Enter on a match opens the report, Escape returns to the same row`, focus.focused === "test-event-row" && focus.open.join() === "penalty", short(focus));

    // Season pills: the lists follow the season
    await page.evaluate(() => document.querySelector('.rp-season[data-profile-season="2025"]').click());
    await page.waitForFunction(() => document.querySelector('.rp-season.is-active[data-profile-season="2025"]') && !document.querySelector(".rp-card.is-loading"), { timeout: 20000 }); await sleep(300);
    const s25 = await page.evaluate(() => [...document.querySelectorAll('[data-rp-event-panel="red"] [data-rp-report]')].map(b => b.dataset.rpReport).sort().join());
    const w25 = expected(rich, "2025").red.map(r => r.id).sort().join();
    check(`${label}: changing season gives that season's matches`, s25 === w25 && s25.length > 0, short({ shown: s25.split(",").length, expected: w25.split(",").length }));

    // Layout: no sideways overflow with a list open
    await page.evaluate(() => document.querySelector('[data-rp-event-list="red"]').click()); await sleep(200);
    const overflow = await page.evaluate(() => { const c = document.querySelector(".rp-card"); return c.scrollWidth - c.clientWidth; });
    check(`${label}: no sideways overflow with a list open`, overflow <= 0, `${overflow}px`);
    await page.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
