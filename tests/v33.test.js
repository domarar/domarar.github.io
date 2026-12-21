// Dómarar 3.3 – the referee profile's visual and structural upgrade
// (real data):
//   1. Light and dark: the system's choice at first, a toggle in the top
//      bar that is remembered (reload, season switch, system change), set
//      before the first paint; the card itself is not rebuilt.
//   2. KSÍ blue accent (selected season, Leikir alls, competition bars)
//      in both themes; card colours unchanged; readable text (≥ 4.5:1)
//      in both themes.
//   3. Layout: desktop three columns (summary and Spjöld og víti |
//      Keppnir | Síðustu leikir) with Fróðleikur full width below; two
//      columns at 1024px; phones one column in a clean order; no
//      sideways overflow.
//   4. Síðustu leikir: the five latest played matches of the season (or
//      every season), newest first, date, both team logos and names,
//      score – matching an independent recount from the data files; a
//      match opens Leikskýrsla and closing it returns to the profile;
//      Sjá alla leiki lists every match of the season and back closes
//      only the list.
//   Round 2: one theme for the whole site (header toggle, every page);
//      Síðustu leikir across all seasons, the same for every season
//      choice; Sjá alla leiki with a season filter; Fróðleikur logos.
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
const { countsInStatistics } = require("./policy");

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  — " + detail : ""}`); };
const short = v => { const s = typeof v === "string" ? v : JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };

const DESKTOP = { width: 1440, height: 1000 };
const TABLET = { width: 1024, height: 900 };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const KEY = "domarar.theme";

// ---- independent recount from the data files ----
const ALL = new Map();
for (const file of ["archive.json", "games.json"]) {
  for (const g of JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")).games || []) ALL.set(String(g.id ?? `${g.date}|${g.home}|${g.away}`), g);
}
const seasonOf = g => (/^20\d{2}$/.test(String(g.season || "")) ? String(g.season) : String(g.date).slice(0, 4));
const gamesOf = (name, season) => [...ALL.values()].filter(g => (g.officials || []).some(o => o.name === name) && (season === "all" || seasonOf(g) === season));
const played = g => Number.isInteger(g.homeScore) && Number.isInteger(g.awayScore);

// People with many matches in different roles (a referee, an assistant,
// an observer) – chosen from the data, so the suite follows new seasons
const countBy = pick => {
  const counts = new Map();
  for (const g of ALL.values()) for (const o of (g.officials || []).filter(pick)) counts.set(o.name, (counts.get(o.name) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
};
const REFEREE = countBy(o => o.role === "Dómari")[0];
const ASSISTANT = countBy(o => /Aðstoðardómari 1|AD1|Assistant referee 1/i.test(o.role || ""))[0];
const OBSERVER = countBy(o => /eftirlit|observer/i.test(o.role || ""))[0];
const PEOPLE = [REFEREE, ASSISTANT, OBSERVER].filter(Boolean);
// The referee's latest season with played matches that count in the
// statistics (a new season may have only fixtures, or only Reykjavíkurmót
// matches, which the profile lists but does not count – tests/policy.js)
const latestSeason = String(Math.max(...gamesOf(REFEREE, "all").filter(played).filter(countsInStatistics).map(g => Number(seasonOf(g)))));

// ---- colour helpers ----
const rgb = s => (String(s).match(/[\d.]+/g) || []).slice(0, 4).map(Number);
const lum = s => { const [r, g, b] = rgb(s).map(v => v / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const isBlue = s => { const [r, g, b] = rgb(s); return b > 150 && b - r > 80 && b - g > 40; };
const isGreen = s => { const [r, g, b] = rgb(s); return g > 150 && g - r > 60 && g - b > 40; };

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new" });
  const errors = [];

  // A clean browser profile per page (no remembered theme)
  async function open(viewport, name, { scheme = "dark", season = null } = {}) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport(viewport);
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => (r.url().includes("cloudflareinsights") ? r.abort() : r.continue()));
    await page.goto(PREVIEW + "index.html#" + new URLSearchParams(season ? { profill: name, timabil: season } : { profill: name }), { waitUntil: "networkidle0" });
    await page.waitForSelector(".rp-card .rp-season", { timeout: 20000 });
    await sleep(600);
    page.closeAll = () => context.close();
    return page;
  }
  const switchSeason = (page, season) => page.evaluate(async sv => {
    document.querySelector(`.rp-season[data-profile-season="${sv}"]`).click();
    const t0 = performance.now();
    while (document.querySelector(".rp-card.is-loading") && performance.now() - t0 < 10000) await new Promise(r => requestAnimationFrame(r));
    await new Promise(r => setTimeout(r, 150));
  }, season);
  const press = async (page, el, touch) => { if (!el) return; await el.evaluate(e => e.scrollIntoView({ block: "center" })); await sleep(150); if (touch) await el.tap(); else await el.click(); };

  try {
    console.log(`People: ${PEOPLE.join(" · ")} · latest season ${latestSeason}`);

    // ---------------------------------------------------------------
    // 1. Light and dark – one theme for the whole site, toggled in the
    //    site header
    // ---------------------------------------------------------------
    const themeState = page => page.evaluate(k => {
      const solid = el => getComputedStyle(el).backgroundColor;
      const header = document.querySelector(".site-header");
      return {
        theme: document.documentElement.dataset.theme, stored: localStorage.getItem(k),
        toggles: [...document.querySelectorAll(".theme-toggle")].map(b => ({ pressed: b.getAttribute("aria-pressed"), inHeader: Boolean(b.closest(".site-header")), label: b.getAttribute("aria-label") })),
        meta: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
        header: header ? solid(header) : null, body: solid(document.body),
        card: document.querySelector(".rp-card") ? solid(document.querySelector(".rp-card")) : null,
      };
    }, KEY);
    for (const scheme of ["dark", "light"]) {
      for (const file of ["index.html", "referee-stats.html"]) {
        const context = await browser.createBrowserContext();
        const page = await context.newPage();
        await page.setViewport(DESKTOP);
        await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
        page.on("pageerror", e => errors.push(e.message));
        await page.goto(PREVIEW + file, { waitUntil: "networkidle0" }); await sleep(400);
        const s = await themeState(page);
        const palette = scheme === "light"
          ? s.header === "rgb(255, 255, 255)" && s.body === "rgb(240, 242, 245)" && s.meta === "#ffffff"
          : lum(s.header) < 0.02 && lum(s.body) < 0.02 && s.meta === "#0b0e11";
        check(`theme (${file}, ${scheme} device): follows the device at first; one sun / moon toggle in the site header; ${scheme === "light" ? "white header (#FFFFFF) on a #F0F2F5 page" : "dark header and page"}`,
          s.theme === scheme && s.stored === null && s.toggles.length === 1 && s.toggles[0].inHeader && s.toggles[0].pressed === String(scheme === "light") && Boolean(s.toggles[0].label) && palette, short(s));
        await context.close();
      }
    }
    for (const file of ["index.html#" + new URLSearchParams({ profill: REFEREE }), "referee-stats.html"]) {
      // set before the first paint: the attribute exists while the page loads
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
      await page.evaluateOnNewDocument(k => { localStorage.setItem(k, "light"); document.addEventListener("DOMContentLoaded", () => { window.__early = document.documentElement.getAttribute("data-theme"); window.__boot = getComputedStyle(document.querySelector(".rp-boot-card") || document.body).backgroundColor; }); }, KEY);
      await page.goto(PREVIEW + file, { waitUntil: "domcontentloaded" });
      const early = await page.evaluate(() => ({ theme: window.__early, boot: window.__boot }));
      check(`theme (${file.split("#")[0]}${file.includes("#") ? " – profile link" : ""}): a remembered choice is set before the first paint, against the device – no flash`, early.theme === "light" && lum(early.boot) > 0.75, short(early));
      await context.close();
    }
    {
      // the device's preference is followed live until the person chooses
      // – an open profile follows without being rebuilt
      const page = await open(DESKTOP, REFEREE, { scheme: "dark" });
      await page.evaluate(() => { window.__card = document.querySelector(".rp-card"); window.__overlay = document.querySelector(".referee-profile-overlay-v2"); });
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]); await sleep(200);
      const s = await page.evaluate(k => ({ theme: document.documentElement.dataset.theme, stored: localStorage.getItem(k), same: window.__card === document.querySelector(".rp-card") && window.__overlay === document.querySelector(".referee-profile-overlay-v2"), locked: document.body.classList.contains("modal-open"), bg: getComputedStyle(document.querySelector(".rp-card")).backgroundColor, pressed: document.querySelector(".theme-toggle").getAttribute("aria-pressed") }), KEY);
      check("theme: a device change is followed at once (nothing chosen yet) – the open profile turns light, not rebuilt, page still locked",
        s.theme === "light" && s.stored === null && s.same && s.locked && lum(s.bg) > 0.75 && s.pressed === "true", short(s));
      await page.closeAll();
    }
    for (const [vp, label, touch] of [[DESKTOP, "desktop", false], [PHONE, "phone", true]]) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport(vp);
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
      page.on("pageerror", e => errors.push(e.message));
      await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" }); await sleep(400);
      const box = await page.$eval(".theme-toggle", b => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), right: Math.round(innerWidth - r.right), visible: getComputedStyle(b).visibility === "visible" && r.width > 0 }; });
      await press(page, await page.$(".theme-toggle"), touch); await sleep(200);
      const toggled = await themeState(page);
      check(`theme (${label}): the header toggle is visible and easy to hit (≥ 32px); it switches to light at once and is remembered`,
        box.visible && box.w >= 32 && box.h >= 32 && box.top >= 0 && box.right >= 0 && toggled.theme === "light" && toggled.stored === "light" && toggled.toggles[0].pressed === "true" && toggled.meta === "#ffffff" && toggled.header === "rgb(255, 255, 255)", short({ box, toggled }));
      await page.evaluate(name => HomeNav.profile(name), REFEREE);
      await page.waitForSelector(".rp-card .rp-season", { timeout: 20000 }); await sleep(500);
      await switchSeason(page, "all");
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]); await sleep(100);
      const inProfile = await themeState(page);
      await page.reload({ waitUntil: "networkidle0" }); await sleep(400);
      const afterReload = await themeState(page);
      await page.goto(PREVIEW + "referee-stats.html", { waitUntil: "networkidle0" }); await sleep(400);
      const stats = await themeState(page);
      check(`theme (${label}): the choice carries into profiles, through a season switch, a device change, a reload and to Tölfræði`,
        inProfile.theme === "light" && lum(inProfile.card) > 0.75 && afterReload.theme === "light" && stats.theme === "light" && stats.toggles[0].pressed === "true" && stats.header === "rgb(255, 255, 255)", short({ inProfile, afterReload, stats }));
      await press(page, await page.$(".theme-toggle"), touch); await sleep(200);
      const back = await themeState(page);
      await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" }); await sleep(300);
      const home = await themeState(page);
      check(`theme (${label}): toggling again on Tölfræði returns the whole site to dark`, back.theme === "dark" && back.stored === "dark" && home.theme === "dark" && home.toggles[0].pressed === "false" && lum(home.header) < 0.02, short({ back, home }));
      await context.close();
    }

    // ---------------------------------------------------------------
    // 2. Blue accent, card colours, contrast – both themes
    // ---------------------------------------------------------------
    for (const scheme of ["dark", "light"]) {
      for (const [vp, label] of [[DESKTOP, "desktop"], [PHONE, "phone"]]) {
        const page = await open(vp, REFEREE, { scheme, season: latestSeason });
        const r = await page.evaluate(() => {
          const cs = s => { const e = document.querySelector(s); return e && getComputedStyle(e); };
          const solidBg = el => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c) && !/, 0\.\d+\)$/.test(c)) return c; } return "rgb(0, 0, 0)"; };
          const pairs = sel => [...document.querySelectorAll(sel)].map(e => [e.textContent.trim().slice(0, 24), getComputedStyle(e).color, solidBg(e)]);
          return {
            pill: [cs(".rp-season.is-active").backgroundColor, cs(".rp-season.is-active").color],
            total: [cs(".rp-stat.is-total").backgroundColor, cs(".rp-stat.is-total .rp-stat-value").color, cs(".rp-stat.is-total .rp-stat-label").color],
            bar: cs(".rp-comp-row:first-child .rp-comp-bar span")?.backgroundColor,
            yellow: cs(".rp-events .event-card-icon.yellow-card")?.backgroundColor,
            red: cs(".rp-events .event-card-icon.red-card")?.backgroundColor,
            text: pairs(".rp-stat:not(.is-total) .rp-stat-label, .rp-stat-value, .rp-section-title, .rp-comp-name, .rp-comp-roles, .rp-comp-count, .rp-fact-label, .rp-fact-value, .rp-recent-date, .rp-recent-comp, .rp-recent-role, .rp-recent-name, .rp-recent-score, .rp-event-label, .rp-event-value, .rp-recent-all, .rp-identity h1, .rp-hero-total span"),
            greens: [...document.querySelectorAll(".rp-card *")].filter(e => { const c = getComputedStyle(e); return [c.backgroundColor, c.color].some(v => /62, 207, 110|79, 217, 127|54, 194, 102|110, 226, 147/.test(v)); }).length,
          };
        });
        check(`accent (${scheme}, ${label}): the selected season and Leikir alls in solid KSÍ blue with white text (≥ 4.5:1), the leading bar blue`,
          isBlue(r.pill[0]) && r.pill[1] === "rgb(255, 255, 255)" && contrast(r.pill[0], r.pill[1]) >= 4.5 && isBlue(r.total[0]) && r.total[1] === "rgb(255, 255, 255)" && contrast(r.total[0], r.total[2]) >= 4.5 && isBlue(r.bar), short(r.pill.concat(r.total, [r.bar])));
        // 3.6: the cards use the site's softer yellow / red (#f6c945 / #e74c4c,
        // no longer the share card's pure #ff0 / #f00) – still clearly yellow and red
        const chan = c => (String(c || "").match(/\d+/g) || []).slice(0, 3).map(Number);
        const isYellow = c => { const [r, g, b] = chan(c); return r >= 220 && g >= 180 && b <= 120 && r - b >= 120; };
        const isRed = c => { const [r, g, b] = chan(c); return r >= 200 && g <= 110 && b <= 110 && r - g >= 100; };
        check(`accent (${scheme}, ${label}): no green left in the profile; yellow and red cards keep clearly yellow and red colours`,
          r.greens === 0 && !isGreen(r.bar) && isYellow(r.yellow) && isRed(r.red), short({ greens: r.greens, yellow: r.yellow, red: r.red }));
        const low = r.text.filter(([, fg, bg]) => contrast(fg, bg) < 4.5);
        check(`contrast (${scheme}, ${label}): every label, name and value readable (≥ 4.5:1, ${r.text.length} texts)`, r.text.length > 30 && low.length === 0, short(low));
        await page.closeAll();
      }
    }

    // ---------------------------------------------------------------
    // 3. Layout
    // ---------------------------------------------------------------
    const layoutOf = page => page.evaluate(() => {
      const box = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) }; };
      const card = document.querySelector(".rp-card");
      return { summary: box(".rp-summary"), events: box(".rp-events"), comps: box(".rp-competitions"), recent: box(".rp-recent"), facts: box(".rp-facts"), overflow: card.scrollWidth - card.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth, cardWidth: Math.round(card.getBoundingClientRect().width) };
    });
    for (const scheme of ["dark", "light"]) {
      const page = await open(DESKTOP, REFEREE, { scheme, season: latestSeason });
      const L = await layoutOf(page);
      const three = L.summary.right < L.comps.left && L.comps.right < L.recent.left && Math.abs(L.summary.top - L.comps.top) <= 1 && Math.abs(L.comps.top - L.recent.top) <= 1 &&
        L.events.left === L.summary.left && L.events.top > L.summary.bottom;
      check(`layout (desktop 1440, ${scheme}): three columns – summary and Spjöld og víti | Keppnir | Síðustu leikir`, three, short(L));
      check(`layout (desktop 1440, ${scheme}): Fróðleikur full width below all three; the card wider (≥ 1180px); no sideways overflow`,
        L.facts.top >= Math.max(L.events.bottom, L.comps.bottom, L.recent.bottom) && Math.abs(L.facts.left - L.summary.left) <= 1 && Math.abs(L.facts.right - L.recent.right) <= 1 && L.cardWidth >= 1180 && L.overflow <= 0 && L.pageOverflow <= 0, short(L));
      await page.closeAll();
    }
    {
      const page = await open(TABLET, REFEREE, { season: latestSeason });
      const L = await layoutOf(page);
      check("layout (1024px): two columns – summary and Spjöld og víti | Keppnir with Síðustu leikir under it; Fróðleikur full width",
        L.summary.right < L.comps.left && Math.abs(L.recent.left - L.comps.left) <= 1 && L.recent.top > L.comps.bottom && L.facts.top >= Math.max(L.events.bottom, L.recent.bottom) && Math.abs(L.facts.left - L.summary.left) <= 1 && Math.abs(L.facts.right - L.comps.right) <= 1 && L.overflow <= 0, short(L));
      await page.closeAll();
    }
    for (const width of [390, 360]) {
      const page = await open({ ...PHONE, width }, REFEREE, { season: latestSeason });
      const L = await layoutOf(page);
      const order = ["summary", "events", "comps", "recent", "facts"].map(k => L[k]);
      check(`layout (phone ${width}px): one column, in order – summary, Spjöld og víti, Keppnir, Síðustu leikir, Fróðleikur; no sideways overflow`,
        order.every(Boolean) && order.every((b, i) => i === 0 || b.top >= order[i - 1].bottom) && order.every(b => b.left === order[0].left && b.right === order[0].right) && L.overflow <= 0 && L.pageOverflow <= 0, short(L));
      await page.closeAll();
    }

    // ---------------------------------------------------------------
    // 4. Síðustu leikir
    // ---------------------------------------------------------------
    const readRecent = page => page.evaluate(() => [...document.querySelectorAll(".rp-recent .rp-recent-match")].map(m => {
      const teams = [...m.querySelectorAll(".rp-recent-team")];
      return {
        id: m.dataset.reportId || null, link: m.matches("button[data-report-id]"),
        date: m.querySelector(".rp-recent-date")?.textContent.trim(),
        names: teams.map(t => t.querySelector(".rp-recent-name").textContent.trim()),
        scores: teams.map(t => Number(t.querySelector(".rp-recent-score").textContent)),
        logos: teams.map(t => t.querySelector("img.rp-recent-logo")?.getAttribute("src") || null),
        loaded: teams.every(t => { const i = t.querySelector("img.rp-recent-logo"); return !i || (i.complete && i.naturalWidth > 0); }),
        role: m.querySelector(".rp-recent-role")?.textContent.trim() || "",
        aria: m.getAttribute("aria-label") || "",
      };
    }));
    const seasons = [latestSeason, String(Number(latestSeason) - 2), String(Number(latestSeason) + 1), "all"];
    const rows = [];
    for (const name of PEOPLE) {
      const page = await open(DESKTOP, name, { season: latestSeason });
      for (const season of seasons) {
        if (!(await page.$(`.rp-season[data-profile-season="${season}"]`))) continue;
        await switchSeason(page, season);
        await page.evaluate(() => Promise.all([...document.querySelectorAll(".rp-recent img")].map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r; })))));
        const shown = await readRecent(page);
        const all = await page.evaluate(() => Number(document.querySelector("[data-rp-all-matches] span")?.textContent || 0));
        // the same five whatever the season: every season counts
        const expected = [...new Map(gamesOf(name, "all").filter(played).map(g => [String(g.id), g])).values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
        rows.push({ name, season, shown, expected, all, total: gamesOf(name, "all").length });
      }
      await page.closeAll();
    }
    const problems = [];
    for (const r of rows) {
      const want = Math.min(5, r.expected.length);
      const byId = new Map(r.expected.map(g => [String(g.id), g]));
      if (r.shown.length !== want) problems.push(`${r.name} ${r.season}: ${r.shown.length} rows, expected ${want}`);
      r.shown.forEach((s, i) => {
        const g = byId.get(String(s.id));
        if (!g) { problems.push(`${r.name} ${r.season}: row ${i} (${s.id}) is not a played match of the person`); return; }
        if (s.names[0] !== g.home || s.names[1] !== g.away || s.scores[0] !== g.homeScore || s.scores[1] !== g.awayScore) problems.push(`${r.name} ${r.season}: ${s.id} teams/score differ`);
        if ((g.homeLogo || null) !== s.logos[0] || (g.awayLogo || null) !== s.logos[1]) problems.push(`${r.name} ${r.season}: ${s.id} logos differ`);
        if (i > 0 && String(g.date) > String(byId.get(String(r.shown[i - 1].id))?.date)) problems.push(`${r.name} ${r.season}: not newest first at ${i}`);
        if (!/^(sun|mán|þri|mið|fim|fös|lau)\. \d{1,2}\. \S+ \d{4}$/.test(s.date) || !s.date.endsWith(String(g.date).slice(0, 4))) problems.push(`${r.name} ${r.season}: date "${s.date}"`);
        if (!s.role) problems.push(`${r.name} ${r.season}: ${s.id} without a role`);
      });
      // nothing newer was left out
      const last = r.shown.length ? String(byId.get(String(r.shown.at(-1).id))?.date) : "";
      const missed = r.expected.filter(g => String(g.date) > last && !r.shown.some(s => String(s.id) === String(g.id)));
      if (missed.length) problems.push(`${r.name} ${r.season}: newer matches missing ${missed.map(g => g.id)}`);
      if (r.total > r.shown.length && r.all !== r.total) problems.push(`${r.name} ${r.season}: Sjá alla leiki ${r.all}, expected ${r.total}`);
    }
    // unchanged by the season selection
    for (const name of PEOPLE) {
      const mine = rows.filter(r => r.name === name);
      const ids = mine.map(r => r.shown.map(s => `${s.id}|${s.role}|${s.date}`).join(","));
      if (mine.length < 2 || new Set(ids).size !== 1) problems.push(`${name}: Síðustu leikir change with the season (${mine.map(r => r.season).join("/")})`);
    }
    check(`Síðustu leikir: the five latest played matches of every season, newest first – teams, scores, logos, dates with the year and role as in the data; the same five for every season choice (${rows.length} profiles × seasons, independent recount)`,
      rows.length >= 6 && problems.length === 0, short(problems));
    check("Síðustu leikir: team logos load; every match with a report is a button that names the match",
      rows.every(r => r.shown.every(s => s.loaded && (!s.link || (s.id && s.aria.startsWith("Leikskýrsla: "))))) && rows.some(r => r.shown.some(s => s.logos.every(Boolean))), short(rows.flatMap(r => r.shown.filter(s => !s.loaded).map(s => s.id))));

    for (const [vp, label, touch] of [[DESKTOP, "desktop", false], [PHONE, "phone", true]]) {
      // Arrive as people do: the homepage, then Sjá prófíl (the name menu's
      // call), so back has the site's own history entries under it
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      page.closeAll = () => context.close();
      await page.setViewport(vp);
      page.on("pageerror", e => errors.push(e.message));
      await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
      await page.evaluate(name => HomeNav.profile(name), REFEREE);
      await page.waitForSelector(".rp-card .rp-season", { timeout: 20000 }); await sleep(500);
      await switchSeason(page, latestSeason);
      const state = () => page.evaluate(() => {
        const card = document.querySelector(".rp-card");
        return { report: Boolean(window.MatchReport?.isOpen?.()), list: Boolean(document.getElementById("profileHistory")) && !document.getElementById("profileHistory").hidden,
          title: document.getElementById("profileHistoryTitle")?.textContent || null, rows: document.querySelectorAll("#profileHistory .sh-match").length,
          profile: Boolean(card), locked: document.body.classList.contains("modal-open"), season: document.querySelector(".rp-season.is-active")?.dataset.profileSeason, scroll: card ? Math.round(card.scrollTop) : null,
          header: document.querySelector("[class*=match-report] .match-report-score, [class*=match-report] [class*=score]")?.textContent.replace(/\s+/g, " ").trim() || "" };
      });
      const match = await page.$(".rp-recent-match.is-link");
      const want = await match.evaluate(m => ({ id: m.dataset.reportId, score: m.dataset.score }));
      await press(page, match, touch); await sleep(1200);
      const opened = await state();
      const before = await page.evaluate(() => Math.round(document.querySelector(".rp-card").scrollTop));
      await page.keyboard.press("Escape"); await sleep(600);
      const closed = await state();
      check(`Síðustu leikir (${label}): a match opens Leikskýrsla; Escape returns to the profile – same season and scroll, still locked`,
        opened.report && opened.profile && !closed.report && closed.profile && closed.locked && closed.season === latestSeason && Math.abs(closed.scroll - before) <= 1, short({ want, opened, closed }));
      await press(page, match, touch); await sleep(1000);
      await page.goBack(); await sleep(700);
      const swiped = await state();
      check(`Síðustu leikir (${label}): back / swipe-back closes Leikskýrsla only`, !swiped.report && swiped.profile && swiped.locked && swiped.season === latestSeason, short(swiped));

      // every match of every season, whatever season the profile shows;
      // a season filter inside the list
      const total = gamesOf(REFEREE, "all").length;
      const older = String(Number(latestSeason) - 1);
      const chips = () => page.evaluate(() => [...document.querySelectorAll("#profileHistory .sh-filter-chip")].map(c => ({ season: c.dataset.shSeason, text: c.textContent.trim(), active: c.classList.contains("is-active"), pressed: c.getAttribute("aria-pressed") })));
      const wantSeasons = [...new Set(gamesOf(REFEREE, "all").map(seasonOf))].sort((a, b) => b - a);
      await press(page, await page.$("[data-rp-all-matches]"), touch); await sleep(700);
      const list = await state();
      const count = await page.evaluate(() => Number(document.querySelector("[data-rp-all-matches] span")?.textContent || 0));
      const c0 = await chips();
      check(`Sjá alla leiki (${label}): every match of every season in the list (${total}), not only the profile's season`,
        list.list && list.title === "Allir leikir" && list.rows === total && count === total && list.locked, short({ total, count, list }));
      check(`Sjá alla leiki (${label}): a season filter in the list – each season with matches and Öll tímabil, Öll tímabil selected`,
        c0.map(c => c.season).filter(v => v !== "all").sort((a, b) => b - a).join() === wantSeasons.join() && c0.some(c => c.season === "all" && c.text === "Öll tímabil" && c.active && c.pressed === "true") && c0.filter(c => c.active).length === 1, short(c0));
      const filtered = [];
      for (const season of [older, latestSeason, "all"]) {
        await press(page, await page.$(`#profileHistory [data-sh-season="${season}"]`), touch); await sleep(400);
        const st = await state();
        const ch = await chips();
        filtered.push({ season, rows: st.rows, want: gamesOf(REFEREE, season).length, active: ch.filter(c => c.active).map(c => c.season), list: st.list });
      }
      check(`Sjá alla leiki (${label}): choosing a season lists exactly that season's matches; Öll tímabil restores all; the list stays open`,
        filtered.every(f => f.list && f.rows === f.want && f.active.length === 1 && f.active[0] === f.season) && filtered[0].rows > 0 && filtered[0].rows < total, short(filtered));
      await page.goBack(); await sleep(700);
      const afterList = await state();
      check(`Sjá alla leiki (${label}): back closes only the list – the profile keeps its season`,
        !afterList.list && afterList.profile && afterList.locked && afterList.season === latestSeason, short(afterList));
      await page.closeAll();
    }

    // ---------------------------------------------------------------
    // 5. Fróðleikur: team logos on the record matches; a venue's logo only
    //    when the data names one home club for it
    // ---------------------------------------------------------------
    {
      const facts = [];
      let aliases = {};
      for (const name of PEOPLE) {
        for (const [vp, label] of [[DESKTOP, "desktop"], [PHONE, "phone"]]) {
          const page = await open(vp, name, { season: "all" });
          await page.evaluate(() => Promise.all([...document.querySelectorAll(".rp-facts img")].map(i => { i.loading = "eager"; return i.complete ? null : new Promise(r => { i.onload = i.onerror = r; }); })));
          aliases = await page.evaluate(() => ProfileFacts.VENUE_ALIASES || {});
          facts.push({ name, label, ...(await page.evaluate(() => {
            const text = el => { const c = el.cloneNode(true); c.querySelectorAll(".rp-fact-tie, .rp-fact-date, .rp-fact-tag").forEach(x => x.remove()); return c.textContent.replace(/\s+/g, " ").trim(); };
            const imgs = el => [...el.querySelectorAll("img.rp-fact-logo")].map(i => ({ src: i.getAttribute("src"), ok: i.complete && i.naturalWidth > 0, w: Math.round(i.getBoundingClientRect().width), h: Math.round(i.getBoundingClientRect().height), alt: i.getAttribute("alt") }));
            const records = [...document.querySelectorAll('.rp-fact[data-fact="cards"] [data-fact-report], .rp-fact[data-fact="goals"] [data-fact-report]')].map(b => ({ kind: b.closest(".rp-fact").dataset.fact, id: b.dataset.factReport, imgs: imgs(b) }));
            const venues = [...document.querySelectorAll('.rp-fact[data-fact="venue"] :is(.rp-fact-value, .rp-fact-name)')].map(e => ({ venue: text(e), imgs: imgs(e) }));
            const others = [...document.querySelectorAll('.rp-fact[data-fact="colleague"] img, .rp-fact[data-fact="team"] img')].length;
            const card = document.querySelector(".rp-card");
            return { records, venues, others, overflow: card.scrollWidth - card.clientWidth };
          })) });
          await page.closeAll();
        }
      }
      const byId = new Map([...ALL.values()].map(g => [String(g.id), g]));
      const rec = [];
      for (const f of facts) for (const r of f.records) {
        const g = byId.get(String(r.id));
        const want = g ? [g.homeLogo, g.awayLogo].filter(Boolean) : null;
        if (!g || r.imgs.map(i => i.src).join("|") !== want.join("|")) rec.push(`${f.name} ${f.label} ${r.kind} ${r.id}: ${r.imgs.map(i => i.src)} vs ${want}`);
        if (r.imgs.some(i => !i.ok || i.w > 22 || i.h > 22 || i.alt !== "")) rec.push(`${f.name} ${f.label} ${r.kind} ${r.id}: logo not loaded, wrong size or not decorative ${short(r.imgs)}`);
      }
      check(`Fróðleikur: Spjaldamesti leikurinn and Flest mörk í dæmdum leik show both teams' logos from the data, small and loaded (${facts.reduce((n, f) => n + f.records.length, 0)} matches)`,
        facts.some(f => f.records.some(r => r.kind === "cards" && r.imgs.length === 2)) && facts.some(f => f.records.some(r => r.kind === "goals" && r.imgs.length === 2)) && rec.length === 0, short(rec));
      // independent recount: a venue's home clubs and logos across all data
      const clean = t => String(t || "").replace(/\s+/g, " ").trim();
      const venueKey = f => aliases[clean(f)] || clean(f);
      const club = n => clean(n).replace(/\s+Fullorðnir\s+(Karlar|Konur)$/i, "");
      const at = new Map();
      for (const g of ALL.values()) {
        const k = venueKey(g.facility); if (!k) continue;
        const e = at.get(k) || { clubs: new Set(), logos: new Set() };
        e.clubs.add(club(g.home)); e.logos.add(g.homeLogo || ""); at.set(k, e);
      }
      const ven = [];
      let withLogo = 0, without = 0;
      for (const f of facts) for (const v of f.venues) {
        const e = at.get(v.venue);
        const want = e && e.clubs.size === 1 && e.logos.size === 1 && [...e.logos][0] ? [...e.logos][0] : null;
        const got = v.imgs.map(i => i.src);
        if (want ? got.length !== 1 || got[0] !== want || !v.imgs[0].ok : got.length !== 0) ven.push(`${f.name} ${f.label} ${v.venue}: ${got} vs ${want} (${e ? [...e.clubs].join("/") : "unknown venue"})`);
        if (want) withLogo++; else without++;
      }
      check(`Fróðleikur: Dæmt flesta leiki á þessum velli – a logo only where the data names one home club with one logo (${withLogo} with, ${without} without)`,
        facts.filter(f => f.name !== OBSERVER).every(f => f.venues.length > 0) && withLogo > 0 && ven.length === 0, short(ven.length ? ven : facts.map(f => [f.name, f.label, f.venues.length])));
      check("Fróðleikur: Oftast í teymi með and Dæmt flesta leiki hjá þessu liði unchanged – no logos; no sideways overflow on phones",
        facts.every(f => f.others === 0 && f.overflow <= 0), short(facts.map(f => [f.name, f.label, f.others, f.overflow])));
    }

    check("no page errors", errors.length === 0, errors.join(" | "));
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
