// Dómaraprófíll – season selector at every screen width
//
//   "Öll tímabil" for all seasons (pill and dropdown); the horizontal pills
//   wherever they fit at their normal size, the compact dropdown otherwise
//   (decided by measuring, re-checked on resize); no wrapping, no sideways
//   overflow, no small text (dropdown 16px: no iOS zoom); both controls
//   filter exactly as before
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
const { countsInStatistics } = require("./policy");

const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
const EMPTY_WEEK = JSON.stringify({ updatedAt: new Date().toISOString(), games: [] });
const WIDTHS = [280, 320, 344, 360, 375, 390, 412, 430, 600, 768, 1024, 1440];
const NAME = "Helgi Mikael Jónasson";

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };
// the profile total: every match except Reykjavíkurmót (tests/policy.js)
const games = season => ARCHIVE.filter(g => countsInStatistics(g) && (season === "all" || g.date.startsWith(season)) && (g.officials || []).some(o => o.name === NAME)).length;

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new" });
  const errors = [];
  async function open(width) {
    const page = await browser.newPage();
    const mobile = width < 768;
    await page.setViewport({ width, height: 844, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: EMPTY_WEEK });
      return r.continue();
    });
    await page.goto(PREVIEW + "index.html#" + new URLSearchParams({ profill: NAME, timabil: "2025" }), { waitUntil: "networkidle0" });
    await page.waitForSelector(".rp-card .rp-seasons-bar", { timeout: 30000 }); await sleep(200);
    return page;
  }
  const readBar = page => page.evaluate(() => {
    const bar = document.querySelector(".rp-seasons-bar"), card = document.querySelector(".rp-card");
    const pills = [...bar.querySelectorAll(".rp-season")], select = bar.querySelector("select");
    // Natural width of the pills (no flex growth or shrinking)
    const clone = bar.querySelector(".rp-seasons").cloneNode(true);
    clone.style.cssText = "position:absolute;visibility:hidden;display:inline-flex;width:max-content";
    clone.querySelectorAll(".rp-season").forEach(p => { p.style.flex = "none"; });
    bar.appendChild(clone);
    const needed = clone.getBoundingClientRect().width; clone.remove();
    const cs = getComputedStyle(bar);
    const room = bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const visible = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && el.getBoundingClientRect().width > 1;
    return {
      compact: bar.classList.contains("is-compact"), needed: Math.round(needed), room: Math.round(room),
      pillsVisible: pills.some(visible), selectVisible: visible(bar.querySelector(".rp-season-select")),
      labels: pills.map(p => p.textContent.trim()), options: [...select.options].map(o => o.textContent.trim()),
      wraps: pills.filter(visible).some(p => p.scrollWidth > p.clientWidth + 1 || p.getBoundingClientRect().height > 40),
      pillFont: parseFloat(getComputedStyle(pills[0]).fontSize), selectFont: parseFloat(getComputedStyle(select).fontSize),
      overflow: Math.max(card.scrollWidth - card.clientWidth, bar.scrollWidth - bar.clientWidth, document.documentElement.scrollWidth - innerWidth),
      season: document.querySelector(".rp-season.is-active")?.dataset.profileSeason, selectValue: select.value,
      total: Number(document.querySelector(".rp-hero-total strong")?.textContent)
    };
  });

  const bad = { label: [], mode: [], layout: [], text: [] };
  const seen = { pills: [], compact: [] };
  for (const width of WIDTHS) {
    const page = await open(width);
    const b = await readBar(page);
    if (b.labels.at(-1) !== "Öll tímabil" || b.options.at(-1) !== "Öll tímabil" || b.labels.includes("Öll")) bad.label.push(`${width}: ${b.labels.join("|")}`);
    const shouldCompact = b.needed > b.room + 0.5;
    if (b.compact !== shouldCompact || b.pillsVisible === b.compact || b.selectVisible !== b.compact) bad.mode.push(`${width}: ${short(b)}`);
    if (b.wraps || b.overflow > 0) bad.layout.push(`${width}: wraps ${b.wraps}, overflow ${b.overflow}`);
    if (b.compact ? b.selectFont < 16 : b.pillFont < 13) bad.text.push(`${width}: ${b.compact ? b.selectFont : b.pillFont}px`);
    (b.compact ? seen.compact : seen.pills).push(width);

    // Filtering, by whichever control is showing: a season, then Öll tímabil
    for (const season of ["2024", "all"]) {
      if (b.compact) await page.evaluate(s => { const sel = document.getElementById("refereeSeasonSelect"); sel.value = s; sel.dispatchEvent(new Event("change")); }, season);
      else await page.click(`.rp-season[data-profile-season="${season}"]`);
      await page.waitForFunction(s => document.querySelector(`.rp-season.is-active[data-profile-season="${s}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 30000 }, season); await sleep(250);
      const after = await readBar(page);
      if (after.total !== games(season) || after.selectValue !== season || after.compact !== b.compact) bad.mode.push(`${width} → ${season}: total ${after.total} ≠ ${games(season)} or ${short({ value: after.selectValue, compact: after.compact })}`);
    }
    await page.close();
  }
  check("'Öll tímabil' for all seasons, in the pills and the dropdown", bad.label.length === 0, bad.label.slice(0, 3).join(" | "));
  check("pills wherever they fit at their normal size, the compact dropdown otherwise", bad.mode.length === 0 && seen.pills.length > 0 && seen.compact.length > 0, bad.mode.slice(0, 2).join(" | ") || `pills: ${seen.pills.join(", ")} · dropdown: ${seen.compact.join(", ")}`);
  check("no wrapping and no sideways overflow at any width", bad.layout.length === 0, bad.layout.slice(0, 3).join(" | ") || `${WIDTHS.length} widths`);
  check("no small text (pills ≥ 13px, dropdown 16px)", bad.text.length === 0, bad.text.slice(0, 3).join(" | "));
  check("filtering unchanged: a season and Öll tímabil give the same matches with either control", !bad.mode.some(m => m.includes("→")), "2024 and Öll tímabil at every width");

  // Intended (approved 2026-12-17, with the 2022 season): the pills only
  // where every season fits at its normal size – desktop keeps them – and
  // the dropdown otherwise, which on phones grows more likely with every
  // historical season added
  check("desktop keeps the season pills (1024, 1440); widths where they do not fit get the dropdown",
    [1024, 1440].every(w => seen.pills.includes(w)) && seen.compact.length > 0 && Math.max(...seen.compact) < Math.min(...seen.pills),
    `pills from ${Math.min(...seen.pills)}px, dropdown up to ${Math.max(...seen.compact)}px`);

  // Turning the phone / resizing switches between the two: from the
  // narrowest width where the pills fit, down to 300px and back
  {
    const fits = Math.min(...seen.pills);
    const page = await open(fits);
    const wide = await readBar(page);
    await page.setViewport({ width: 300, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await sleep(300);
    const narrow = await readBar(page);
    await page.setViewport({ width: fits, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await sleep(300);
    const back = await readBar(page);
    check("resizing switches to the dropdown and back, keeping the season", !wide.compact && narrow.compact && !back.compact && narrow.selectValue === "2025" && back.season === "2025", short({ fits, wide: wide.compact, narrow: narrow.compact, back: back.compact, value: narrow.selectValue }));
    await page.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
