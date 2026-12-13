// Chevron suite: every dropdown, expand/collapse and navigation indicator
// uses the one shared SVG chevron (css/v3.css, --v3-chevron-*), on the
// homepage, Hverjir dæma hvar?, Stöðutöflur, Leikjasaga and the referee
// profile, desktop and mobile:
//   – 18px, drawn from the SVG (mask), neutral grey, no text glyph left
//   – down when closed, turned up when open (rotation), right/left for
//     onward/back navigation
//   – native selects keep working (only their arrow changed)
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
const { sampleWeek } = require("./sample-week");

const SAMPLE = JSON.stringify(sampleWeek(path.join(DATA_DIR, "archive.json")));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 260 ? s.slice(0, 257) + "…" : s; };

const DESKTOP = { width: 1600, height: 1000 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const GREY = "rgb(148, 157, 165)";   // --v3-text-3
const LEGACY = /[›‹⌄⌃→←]/;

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

  // Shape of every chevron matching the selector (or a pseudo-element)
  const icons = (page, selector, pseudo = null) => page.evaluate((selector, pseudo) =>
    [...document.querySelectorAll(selector)].filter(e => pseudo || e.getClientRects().length).map(e => {
      const cs = getComputedStyle(e, pseudo);
      const mask = cs.webkitMaskImage || cs.maskImage || "";
      const dir = /M6\.875 4\.75/.test(decodeURIComponent(mask)) ? "right" : /M11\.125 4\.75/.test(decodeURIComponent(mask)) ? "left" : /M4\.75 6\.875/.test(decodeURIComponent(mask)) ? "down" : "none";
      const m = cs.transform.match(/matrix\(([^,]+),/);
      return {
        dir, up: Boolean(m && Number(m[1]) < -0.99),
        w: Math.round(parseFloat(cs.width)), h: Math.round(parseFloat(cs.height)),
        color: cs.backgroundColor, text: pseudo ? cs.content.replace(/"/g, "") : e.textContent.trim(),
        border: cs.borderRightWidth, shadow: cs.boxShadow,
      };
    }), selector, pseudo);

  const allOk = (list, dir, { up = false, color = GREY } = {}) => list.length > 0 && list.every(i =>
    i.dir === dir && i.up === up && i.w === 18 && i.h === 18 && i.text === "" && i.border === "0px" && i.shadow === "none" && (!color || i.color === color));

  const legacyText = page => page.evaluate(re => {
    const rx = new RegExp(re);
    return [...document.querySelectorAll("button, a, summary, .sb-link, .st-link-button")]
      .filter(e => e.getClientRects().length && !e.closest(".match-report-overlay"))
      .map(e => e.textContent.replace(/\s+/g, " ").trim()).filter(t => rx.test(t)).slice(0, 5);
  }, LEGACY.source);

  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const mobile = label === "mobile";

    // ================= homepage =================
    const home = await newPage(viewport);
    await home.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    await home.waitForSelector(".fixture-card"); await sleep(400);
    check(`${label} homepage: competition links → right chevron`, allOk(await icons(home, ".standings-trigger-chevron"), "right"), short((await icons(home, ".standings-trigger-chevron"))[0]));
    const actions = [...await icons(home, ".vs-compare-arrow"), ...await icons(home, ".match-report-arrow")];
    check(`${label} homepage: Samanburður / Leikskýrsla → right chevron`, allOk(actions, "right"), short(actions[0]));
    check(`${label} homepage: no text arrows left`, (await legacyText(home)).length === 0, short(await legacyText(home)));

    if (!mobile) {
      let filter = await icons(home, ".day-filter-arrow");
      check("desktop homepage: Allir leikir dropdown → down chevron", allOk(filter, "down"), short(filter[0]));
      await home.click(".day-filter-button"); await sleep(300);
      filter = await icons(home, ".day-filter-arrow");
      // (pointer still over the button: hover grey)
      check("desktop homepage: open dropdown turns the chevron up", allOk(filter, "down", { up: true, color: null }), short(filter[0]));
      await home.click(".day-filter-button"); await sleep(300);
      const sbBefore = await icons(home, ".sb-link .v3-chevron");
      await home.evaluate(() => document.querySelector("[data-sb-toggle-referees]")?.click()); await sleep(300);
      const sbAfter = await icons(home, ".sb-link .v3-chevron");
      check("desktop homepage: Sýna alla / Sýna færri → down / up chevron", allOk(sbBefore, "down") && allOk(sbAfter, "down", { up: true }), short({ sbBefore, sbAfter }));
      const sideRef = await icons(home, ".referee-profile-button-chevron");
      if (sideRef.length) check("desktop homepage: referee links → right chevron", allOk(sideRef, "right"), short(sideRef[0]));
    }


    // search: year sections expand / collapse
    await home.evaluate(() => { const i = document.getElementById("search-input"); i.value = "Vilhjálmur Alvar Þórarinsson"; i.dispatchEvent(new Event("input", { bubbles: true })); });
    await sleep(1500);
    await home.evaluate(() => document.querySelector(".search-suggestion")?.click()); await sleep(1500);
    const years = await home.evaluate(() => [...document.querySelectorAll(".search-year-toggle")].map(t => t.getAttribute("aria-expanded")));
    const yearIcons = await icons(home, ".search-year-chevron");
    const yearOk = yearIcons.length === years.length && yearIcons.every((i, n) => i.dir === "down" && i.w === 18 && i.text === "" && i.up === (years[n] === "true"));
    check(`${label} search: year sections – down when closed, up when open`, yearOk && yearIcons.length > 1, short({ years, yearIcons: yearIcons.map(i => [i.dir, i.up]) }));
    const closedIndex = years.indexOf("false");
    if (closedIndex >= 0) {
      await home.evaluate(i => document.querySelectorAll(".search-year-toggle")[i].click(), closedIndex); await sleep(400);
      const after = (await icons(home, ".search-year-chevron"))[closedIndex];
      check(`${label} search: opening a year turns its chevron up`, after.up, short(after));
    }
    await home.close();

    // ================= Hverjir dæma hvar? =================
    const stats = await newPage(viewport);
    await stats.goto(PREVIEW + "referee-stats.html?timabil=2025&keppni=Lengjudeild%20karla&hlutverk=domari&opinn=" + encodeURIComponent("Arnar Þór Stefánsson"), { waitUntil: "networkidle0" });
    await stats.waitForSelector(".stats-row.is-open"); await sleep(400);
    const rows = await stats.evaluate(() => [...document.querySelectorAll(".stats-row")].map(r => r.classList.contains("is-open")));
    const rowIcons = await icons(stats, ".stats-chevron");
    check(`${label} stats: rows – down when closed, up when expanded`, rowIcons.length === rows.length && rowIcons.every((i, n) => i.dir === "down" && i.w === 18 && i.text === "" && i.up === rows[n]), short(rowIcons.slice(0, 2)));
    check(`${label} stats: Dómaraprófíll / Leikjasaga → right chevron`, allOk(await icons(stats, ".stats-action-arrow"), "right"));
    const selects = [...await icons(stats, ".stats-season-select", "::after"), ...(mobile ? await icons(stats, ".stats-select-wrap", "::after") : [])];
    check(`${label} stats: Tímabil${mobile ? " and Keppni" : ""} selects → down chevron`, allOk(selects, "down"), short(selects));
    // native select still works
    await stats.select("#statsYearSelect", "2024"); await sleep(500);
    const year = await stats.evaluate(() => ({ tag: document.getElementById("statsYearSelect").tagName, url: new URLSearchParams(location.search).get("timabil") }));
    check(`${label} stats: the season select is still a native select`, year.tag === "SELECT" && year.url === "2024", short(year));
    check(`${label} stats: no text arrows left`, (await legacyText(stats)).length === 0, short(await legacyText(stats)));

    // Leikjasaga: Til baka
    await stats.goto(PREVIEW + "referee-stats.html?timabil=2025&keppni=Lengjudeild%20karla&hlutverk=domari&leikjasaga=" + encodeURIComponent("Arnar Þór Stefánsson"), { waitUntil: "networkidle0" });
    await stats.waitForSelector(".sh-list"); await sleep(300);
    const back = await icons(stats, ".sh-back .v3-chevron");
    const backText = await stats.$eval(".sh-back", e => e.textContent.replace(/\s+/g, " ").trim());
    check(`${label} Leikjasaga: Til baka ← left chevron`, allOk(back, "left") && backText === "Til baka", short({ back, backText }));
    await stats.close();

    // ================= Stöðutöflur =================
    const st = await newPage(viewport);
    await st.goto(PREVIEW + "index.html#stodutoflur", { waitUntil: "networkidle0" });
    await st.waitForSelector(".standings-overlay .st-table"); await sleep(300);
    const stSelect = await icons(st, ".st-select", "::after");
    check(`${label} Stöðutöflur: competition dropdown → down chevron`, allOk(stSelect, "down"), short(stSelect));
    await st.evaluate(() => { const s = document.querySelector("[data-st-competition-select]"); s.value = "Lengjudeild karla"; s.dispatchEvent(new Event("change", { bubbles: true })); }); await sleep(800);
    check(`${label} Stöðutöflur: the dropdown is still a native select`, await st.evaluate(() => document.querySelector("[data-st-competition-select]").tagName === "SELECT" && document.querySelector(".st-title").textContent.trim() === "Lengjudeild karla"));

    // referee profile: Til baka
    await st.evaluate(() => closeStandings()); await sleep(300);
    await st.evaluate(() => renderRefereeProfileV2("Arnar Þór Stefánsson")); await st.waitForSelector(".referee-profile-back"); await sleep(400);
    const pBack = await icons(st, ".referee-profile-back .v3-chevron");
    check(`${label} referee profile: Til baka ← left chevron`, allOk(pBack, "left"), short(pBack));
    await st.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
