// Layout suite: the desktop homepage layout and its responsive transitions,
// on the sample week from sample-week.js (so match cards are always present).
//
//   ≥ 1440px     three columns: Dómarar dagsins (left) · matches · Næstu leikir (right),
//                equal 300px sidebars, wider 1720px page and header (no footer)
//   1100–1439px  two columns: matches · Dómarar dagsins + Næstu leikir (right)
//   < 1100px     tablet / mobile: no sidebars
//
// The referee statistics panel is gone from every homepage layout (statistics
// live on Hverjir dæma hvar?), and the homepage no longer requests
// data/referee-stats.json.
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
const { sampleWeek } = require("./sample-week");

const SAMPLE = JSON.stringify(sampleWeek(path.join(DATA_DIR, "archive.json")));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 200 ? s.slice(0, 197) + "…" : s; };

const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

// Everything the layout checks need, measured in the page
const measure = page => page.evaluate(() => {
  const box = sel => {
    const e = document.querySelector(sel);
    if (!e || getComputedStyle(e).display === "none") return null;
    const r = e.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) };
  };
  const titles = sel => [...document.querySelectorAll(`${sel} .sb-panel-title`)].map(e => e.textContent.trim());
  const card = document.querySelector("#games-container .fixture-card");
  return {
    vw: innerWidth,
    left: box("#sidebar-left"), main: box(".app"), right: box("#sidebar"),
    leftPanels: titles("#sidebar-left"), rightPanels: titles("#sidebar"),
    leftChildren: document.querySelector("#sidebar-left").children.length,
    rightChildren: document.querySelector("#sidebar").children.length,
    dayPanels: document.querySelectorAll(".sb-panel-day").length,
    header: box(".site-header-inner"), footer: box(".site-footer"),
    footerGone: !document.querySelector(".site-footer, body > footer") && !/Upplýsingar byggja á gögnum sem birt eru af KSÍ/.test([...document.body.children].filter(e => !e.matches(".about-overlay, script")).map(e => e.innerText || "").join(" ")),
    aboutKsi: /Upplýsingar um leiki og dómgæslu byggja á gögnum sem birt eru af KSÍ/.test(document.querySelector(".about-content")?.textContent || ""),
    // space below the lowest column, at sub-pixel precision: scrollHeight is
    // rounded up to a whole pixel while the columns end on fractions that
    // depend on the text; a page shorter than the window counts to the window
    pageEnd: Math.round(Math.max(document.documentElement.getBoundingClientRect().height, innerHeight) - Math.max(...[".app", "#sidebar", "#sidebar-left"].map(s => document.querySelector(s)).filter(Boolean).map(e => e.getBoundingClientRect().bottom + scrollY))),
    card: card ? Math.round(card.getBoundingClientRect().width) : 0,
    time: card ? parseFloat(getComputedStyle(card.querySelector(".fixture-time")).fontSize) : 0,
    hScroll: document.documentElement.scrollWidth - innerWidth,
    stats: /Flestir leikir sem dómari/.test(document.body.textContent) || !!document.querySelector(".sb-ranking"),
  };
});

const dayTitle = /^Dómarar (dagsins|á morgun|gærdagsins|\S+dags)$/;

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];
  const statsRequests = [];

  async function open(viewport) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => {
      const url = r.url();
      if (url.includes("cloudflareinsights")) return r.abort();
      if (url.includes("referee-stats.json")) statsRequests.push(url);
      if (url.includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: SAMPLE });
      r.continue();
    });
    await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    await sleep(500);
    return page;
  }

  const resize = async (page, width, height = 1000) => {
    await page.setViewport({ width, height });
    await sleep(350);
    return measure(page);
  };

  // ---------- three columns ----------
  const threeCol = (w, m) => {
    check(`${w}px: three columns – Dómarar dagsins | matches | Næstu leikir`,
      m.left && m.main && m.right && m.left.right <= m.main.left && m.main.right <= m.right.left &&
      m.leftPanels.length === 1 && dayTitle.test(m.leftPanels[0]) && m.rightPanels.join() === "Næstu leikir", short(m));
    check(`${w}px: equal-width sidebars, wider centre than either`,
      m.left && m.right && m.left.width === m.right.width && m.left.width === 300 && m.main.width > m.left.width * 2, `${m.left?.width} / ${m.main?.width} / ${m.right?.width}`);
    check(`${w}px: match cards keep the wide desktop design (≥ 640px, 30px kickoff time)`, m.card >= 640 && m.time === 30, `card ${m.card}px, time ${m.time}px`);
    check(`${w}px: header widens with the page (1720px max)`,
      m.header?.width === Math.min(1720, m.vw), `header ${m.header?.width}`);
    check(`${w}px: no horizontal scrolling, no statistics panel`, m.hScroll === 0 && !m.stats);
    // 3.2.3: no visible footer; the KSÍ attribution stays in Um Dómarar
    // and the page ends with the layout's own bottom padding (48px)
    check(`${w}px: no footer text, KSÍ attribution kept in Um Dómarar, no leftover space`, m.footerGone && m.aboutKsi && m.pageEnd <= 48, short({ gone: m.footerGone, about: m.aboutKsi, pageEnd: m.pageEnd }));
  };

  // ---------- two columns ----------
  const twoCol = (w, m) => {
    check(`${w}px: two columns – matches | Dómarar dagsins + Næstu leikir`,
      !m.left && m.leftChildren === 0 && m.main && m.right && m.main.right <= m.right.left &&
      m.rightPanels.length === 2 && dayTitle.test(m.rightPanels[0]) && m.rightPanels[1] === "Næstu leikir", short(m));
    check(`${w}px: match cards keep the wide desktop design, no scrolling, no statistics`, m.card >= 640 && m.time === 30 && m.hScroll === 0 && !m.stats, `card ${m.card}px, time ${m.time}px`);
  };

  // ---------- tablet ----------
  const noSidebars = (w, m) => {
    check(`${w}px: no sidebars below 1100px`, !m.left && !m.right && m.leftChildren === 0 && m.rightChildren === 0 && m.hScroll === 0 && !m.stats, short(m));
  };

  // ================= fresh loads at each width =================
  for (const w of [1920, 1600, 1440]) {
    const p = await open({ width: w, height: 1000 });
    threeCol(w, await measure(p));
    await p.close();
  }
  for (const w of [1439, 1280, 1100]) {
    const p = await open({ width: w, height: 1000 });
    twoCol(w, await measure(p));
    await p.close();
  }
  for (const w of [1099, 1024, 768]) {
    const p = await open({ width: w, height: 1000 });
    noSidebars(w, await measure(p));
    await p.close();
  }

  // ================= mobile =================
  const mob = await open(MOBILE);
  const mm = await measure(mob);
  check("mobile: no sidebars, no scrolling, no statistics", !mm.left && !mm.right && mm.leftChildren === 0 && mm.rightChildren === 0 && mm.hScroll === 0 && !mm.stats, short(mm));
  check("mobile: page keeps its 14px side padding and full-width cards", mm.main.left === 14 && mm.main.width === 390 - 28 && mm.card === mm.main.width, short(mm.main));
  await mob.close();

  // ================= transitions on one page =================
  const t = await open({ width: 1920, height: 1000 });
  let m = await measure(t);
  check("resize: starts in three columns", !!m.left && m.dayPanels === 1);
  m = await resize(t, 1280);
  check("resize 1920 → 1280: Dómarar dagsins moves to the right column", !m.left && m.leftChildren === 0 && dayTitle.test(m.rightPanels[0]) && m.dayPanels === 1, short(m.rightPanels));
  m = await resize(t, 1600);
  check("resize 1280 → 1600: Dómarar dagsins moves back to the left column", !!m.left && dayTitle.test(m.leftPanels[0]) && m.rightPanels.join() === "Næstu leikir" && m.dayPanels === 1, short([m.leftPanels, m.rightPanels]));
  m = await resize(t, 1024);
  check("resize 1600 → 1024: both sidebars emptied", m.leftChildren === 0 && m.rightChildren === 0 && !m.left && !m.right);
  m = await resize(t, 1440);
  check("resize 1024 → 1440: three columns again", !!m.left && !!m.right && m.dayPanels === 1 && m.rightPanels.join() === "Næstu leikir");
  m = await resize(t, 1439);
  check("resize 1440 → 1439: two columns at the boundary", !m.left && m.rightPanels.length === 2 && m.dayPanels === 1);

  // ================= left column behaviour =================
  await resize(t, 1600);
  // 3.2.5: the left column shows today's referees whatever day is selected
  const leftPanel = () => t.$eval("#sidebar-left .sb-panel-day", e => e.textContent.replace(/\s+/g, " ").trim());
  const leftToday = await leftPanel();
  await t.evaluate(() => document.querySelectorAll(".date-tab")[3].click()); await sleep(400);
  const leftTomorrow = await leftPanel();
  check("left column stays on today's referees when another day is selected", leftTomorrow === leftToday && /^Dómarar dagsins/.test(leftTomorrow), short([leftToday, leftTomorrow]));
  await t.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(400);
  const day = await t.evaluate(() => ({
    refs: document.querySelectorAll("#sidebar-left .sb-referee").length,
    searchable: [...document.querySelectorAll("#sidebar-left .sb-referee")].every(e => e.dataset.searchTerm),
    hasToggle: !!document.querySelector("#sidebar-left [data-sb-toggle-referees]"),
    total: [...document.querySelectorAll("#games-container .fixture-card .official-row.is-referee")].length,
  }));
  check("left column lists the day's referees, each linked to search", day.refs > 0 && day.searchable, short(day));
  if (day.hasToggle) {
    await t.click("#sidebar-left [data-sb-toggle-referees]"); await sleep(300);
    const all = await t.$$eval("#sidebar-left .sb-referee-list.is-collapsed", e => e.length);
    check("'Sýna alla' expands the list in the left column", all === 0);
  }
  await t.click("#sidebar-left .sb-referee"); await sleep(400);
  const sbMenu = await t.evaluate(() => ({ menu: !document.getElementById("official-menu")?.hidden, value: document.querySelector("#search-input").value }));
  await t.evaluate(() => document.querySelector('#official-menu .official-menu-item[data-action="games"]')?.click()); await sleep(600);
  const searched = await t.$eval("#search-input", e => e.value).catch(() => null);
  check("clicking a referee in the left column opens the name menu (no search); Sýna alla leiki searches for them", sbMenu.menu && sbMenu.value === "" && !!searched, `${JSON.stringify(sbMenu)} ${searched}`);
  await t.close();

  check("homepage never requests referee-stats.json", statsRequests.length === 0, statsRequests.slice(0, 2).join(" "));
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
