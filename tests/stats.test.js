// "Hverjir dæma hvar?" suite (referee-stats.html), design round 1.
//
// Desktop: same header width as the homepage (logo, navigation and menu
// button do not move between pages), content narrower (1180px) and centred,
// heading without the "Tölfræði" eyebrow and explanatory sentence, a
// compact season dropdown (seasons from the data), solid blue selected
// competition and role.
// Figures (desktop + mobile): four cards – Leikir, Gul / leik, Rauð / leik,
// Víti / leik – with values straight from data/referee-stats.json; no
// Leikskýrslur card or coverage line; a note only when report coverage is
// incomplete.
// Mobile: centred heading, 2 × 2 figures, the role selector as a fixed
// floating bottom bar styled like the homepage's day selector.
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, readData } = require("./config");

const STATS = readData("referee-stats.json");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 200 ? s.slice(0, 197) + "…" : s; };

const LABELS = ["Leikir", "Gul / leik", "Rauð / leik", "Víti / leik"];
const num = text => Number(String(text).replace(",", "."));
const mobile = width => ({ width, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

// Figures, note and selected (accent) state as the page shows them
const snapshot = page => page.evaluate(() => {
  // 3.3: the selected state is solid KSÍ blue (no gradient, no glow)
  // with white text, readable (≥ 4.5:1)
  const accent = el => {
    if (!el) return false;
    const cs = getComputedStyle(el);
    const [r, g, b, a = 1] = (cs.backgroundColor.match(/[\d.]+/g) || []).map(Number);
    const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return cs.backgroundImage === "none" && a === 1 && b > 150 && b - r > 80 && b - g > 40 &&
      cs.color === "rgb(255, 255, 255)" && 1.05 / (lum + 0.05) >= 4.5 && !/rgba?\(/.test(cs.boxShadow);
  };
  return {
    cards: [...document.querySelectorAll("#statsOverview .stats-ov-item")].map(e => ({
      stat: e.dataset.stat,
      label: e.querySelector(".stats-ov-label").textContent.trim(),
      value: e.querySelector(".stats-ov-value").textContent.trim(),
      bg: getComputedStyle(e).backgroundColor,
    })),
    note: document.querySelector("#statsOverview .stats-ov-note")?.textContent.trim() || null,
    head: document.getElementById("statsCoverage").textContent.trim(),
    title: document.getElementById("statsRankingTitle").innerText.replace(/\s+/g, " ").trim(),
    reportsMentioned: /Leikskýrsl/.test(document.querySelector("#statsOverview").textContent.replace(/leikskýrslum\.$/, "")) ||
      /Leikskýrslur/.test(document.getElementById("statsCoverage").textContent),
    season: document.getElementById("statsYearSelect").value,
    seasonOptions: [...document.querySelectorAll("#statsYearSelect option")].map(o => o.textContent.trim()),
    accentRail: accent(document.querySelector(".stats-rail-item.is-active")),
    accentRole: accent(document.querySelector("#statsRoleTabs button.is-active")),
    activeRole: document.querySelector("#statsRoleTabs button.is-active")?.dataset.role,
  };
});

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];

  async function open(path, viewport) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(`${path}: ${e.message}`));
    await page.setRequestInterception(true);
    page.on("request", r => (r.url().includes("cloudflareinsights") ? r.abort() : r.continue()));
    await page.goto(PREVIEW + path, { waitUntil: "networkidle0" });
    await sleep(400);
    return page;
  }
  const choose = async (page, id, value) => {
    await page.select("#" + id, value);
    await sleep(350);
  };

  // ================= header: no shift between pages =================
  for (const width of [1920, 1600, 1440, 1280, 1100]) {
    const pos = {};
    for (const path of ["index.html", "referee-stats.html"]) {
      const p = await open(path, { width, height: 900 });
      pos[path] = await p.evaluate(() => ["header .brand", ".site-nav", "#aboutButton", ".site-header-inner"].map(s => {
        const r = document.querySelector(s).getBoundingClientRect();
        return [Math.round(r.left), Math.round(r.width)];
      }));
      await p.close();
    }
    check(`${width}px: logo, navigation and (i) button in the same place as on the homepage`,
      JSON.stringify(pos["index.html"]) === JSON.stringify(pos["referee-stats.html"]), short(pos));
  }

  // ================= desktop =================
  const d = await open("referee-stats.html", { width: 1600, height: 1000 });
  const heading = await d.evaluate(() => ({
    children: [...document.querySelector(".stats-heading").children].map(e => e.tagName),
    h2Hidden: document.querySelector(".stats-heading h2").getBoundingClientRect().width <= 1,
    h2: document.querySelector(".stats-heading h2").textContent.trim(),
    eyebrow: !!document.querySelector(".stats-eyebrow") || /Tölfræði/i.test(document.querySelector(".stats-heading").textContent),
    sentence: /Leikir tímabilsins eftir keppnum/.test(document.body.textContent),
    page: (() => { const r = document.querySelector(".stats-app").getBoundingClientRect(); return { width: Math.round(r.width), centred: Math.abs(r.left - (innerWidth - r.right)) <= 1 }; })(),
    season: (() => { const sel = document.getElementById("statsYearSelect"), h = document.getElementById("statsRoleTabs").getBoundingClientRect(), m = document.querySelector(".stats-main").getBoundingClientRect(), r = sel.getBoundingClientRect();
      return { tag: sel.tagName, shown: getComputedStyle(sel).display !== "none" && r.width > 0 && r.width < 220, inHeading: Math.abs((r.top + r.bottom) / 2 - (h.top + h.bottom) / 2) <= 2 && Math.abs(m.right - r.right) <= 1, right: Math.round(m.right - r.right), pills: document.querySelectorAll(".stats-season-pill").length }; })(),
    rail: (() => { const r = document.querySelector(".stats-rail").getBoundingClientRect(), m = document.querySelector(".stats-main").getBoundingClientRect(); return { width: Math.round(r.width), left: r.right <= m.left }; })(),
    roleFixed: getComputedStyle(document.getElementById("statsRoleTabs")).position,
  }));
  check("desktop: heading is only 'Hverjir dæma hvar?' (no eyebrow, no sentence), for screen readers (3.2.3)", heading.children.join() === "H2" && heading.h2Hidden && heading.h2 === "Hverjir dæma hvar?" && !heading.eyebrow && !heading.sentence, short(heading));
  check("desktop: content narrower than the header (1180px) and centred", heading.page.width === 1180 && heading.page.centred, short(heading.page));
  check("desktop: competition list stays on the left", heading.rail.left && heading.rail.width === 260, short(heading.rail));
  check("desktop: season is a compact dropdown, right-aligned on the role row (no year buttons)", heading.season.tag === "SELECT" && heading.season.shown && heading.season.inHeading && heading.season.pills === 0, short(heading.season));
  check("desktop: role selector stays above the figures (not floating)", heading.roleFixed !== "fixed", heading.roleFixed);

  let s = await snapshot(d);
  check("desktop: selected competition and role are solid KSÍ blue with white text", s.accentRail && s.accentRole, short(s));
  check("season dropdown: every season in the data, newest first, newest selected", s.seasonOptions.join() === Object.keys(STATS.seasons).sort().reverse().join() && s.season === s.seasonOptions[0], s.seasonOptions.join(" "));

  // Ranking rows: name, bar and count close together (no stretched gap)
  const row = await d.evaluate(() => {
    const r = sel => document.querySelector(".stats-row:nth-child(2) " + sel).getBoundingClientRect();
    return { nameToBar: Math.round(r(".stats-appearance-bar").left - r(".stats-name-block").left), barToCount: Math.round(r(".stats-games").left - r(".stats-appearance-bar").right), bar: Math.round(r(".stats-appearance-bar").width) };
  });
  check("desktop: ranking rows not stretched – the bar joins name and count", row.nameToBar <= 310 && row.barToCount <= 30 && row.bar >= 100, short(row));
  check("desktop: four figures – Leikir, Gul / leik, Rauð / leik, Víti / leik", s.cards.map(c => c.label).join("|") === LABELS.join("|"), s.cards.map(c => c.label).join(" | "));
  check("desktop: no white match-count card – all four share one background", new Set(s.cards.map(c => c.bg)).size === 1 && s.cards[0].bg !== "rgb(243, 245, 246)", s.cards.map(c => c.bg).join(" "));
  check("desktop: no Leikskýrslur card or coverage line above the ranking", !s.reportsMentioned && s.head === "", short({ head: s.head }));

  // Every competition of every season: figures straight from the data,
  // a note exactly when report coverage is incomplete
  const mismatches = [];
  const notes = [];
  for (const year of Object.keys(STATS.seasons)) {
    await choose(d, "statsYearSelect", year);
    for (const league of STATS.seasons[year]) {
      await d.evaluate(n => document.querySelector(`[data-v3-league="${CSS.escape(n)}"]`).click(), league.name); await sleep(200);
      s = await snapshot(d);
      const want = [league.playedGames, league.leagueAverages.yellow, league.leagueAverages.red, league.leagueAverages.penalty];
      const got = s.cards.map(c => num(c.value));
      if (got.length !== 4 || got.some((v, i) => Math.abs(v - want[i]) > 0.005)) mismatches.push(`${year} ${league.name}: ${got} vs ${want}`);
      const c = league.reportCoverage || {};
      const expectNote = c.available > 0 && c.available < c.total ? `Meðaltöl byggja á ${c.available} af ${c.total} leikskýrslum.` : null;
      if (s.note !== expectNote) mismatches.push(`${year} ${league.name}: note ${s.note} vs ${expectNote}`);
      if (expectNote) notes.push(`${year} ${league.name}`);
      if (!s.accentRail || s.season !== year) mismatches.push(`${year} ${league.name}: selection not shown`);
    }
  }
  check("every season and competition: figures equal referee-stats.json", mismatches.length === 0, mismatches.slice(0, 3).join(" | ") || `${Object.values(STATS.seasons).flat().length} competitions`);
  check("incomplete report coverage keeps an explanatory note", notes.length > 0 || mismatches.length === 0, notes.join(", ") || "no incomplete competition in the data");

  // Roles and Allar keppnir still work
  await choose(d, "statsYearSelect", "2026");
  await d.evaluate(() => document.querySelector('[data-v3-league="Besta deild karla"]').click()); await sleep(300);
  await d.click('#statsRoleTabs [data-role="assistants"]'); await sleep(300);
  s = await snapshot(d);
  check("desktop: role selection switches the ranking – heading names Aðstoðardómarar in full, no extra note", s.activeRole === "assistants" && /· Aðstoðardómarar$/.test(s.title) && s.accentRole && s.head === "", short({ title: s.title, head: s.head }));
  await d.evaluate(() => document.querySelector('[data-v3-league="__all_competitions__"]').click()); await sleep(3500);
  s = await snapshot(d);
  const allTabs = () => d.$eval("#statsRoleTabs", e => ({ hidden: e.hidden || getComputedStyle(e).display === "none", labels: [...e.querySelectorAll("button")].map(b => b.textContent.trim()).join("|") }));
  let tabs = await allTabs();
  check("desktop: Allar keppnir opens on TOPP 20, no figures, role selector shown", /TOPP 20/.test(s.title) && s.cards.length === 0 && s.activeRole === "topTen" && s.accentRole && !tabs.hidden && tabs.labels === "Dómari|Aðstoðardómarar|Fjórði|TOPP 20", short({ title: s.title, role: s.activeRole, tabs }));
  await d.click('#statsRoleTabs [data-role="referees"]'); await sleep(300);
  s = await snapshot(d);
  check("desktop: Allar keppnir – Dómari ranking", s.activeRole === "referees" && /Allar keppnir · Dómari · 2026$/.test(s.title) && s.cards.length === 0, s.title);
  await d.evaluate(() => document.querySelector('[data-v3-league="Besta deild karla"]').click()); await sleep(300);
  s = await snapshot(d);
  tabs = await allTabs();
  check("desktop: leaving Allar keppnir restores the previous role", s.activeRole === "assistants" && tabs.labels === "Dómari|Aðstoðardómarar|Fjórði|TOPP 10", s.activeRole);
  await d.evaluate(() => document.querySelector('[data-v3-league="__all_competitions__"]').click()); await sleep(300);
  s = await snapshot(d);
  check("desktop: entering Allar keppnir again selects TOPP 20", s.activeRole === "topTen" && /TOPP 20/.test(s.title), s.title);
  await d.evaluate(() => document.querySelector('[data-v3-league="Besta deild karla"]').click()); await sleep(300);
  // ---- Opened referee: compact comparison table ----
  const compare = async (page, year, leagueName, refName) => {
    await choose(page, "statsYearSelect", year);
    await choose(page, "statsLeagueSelect", leagueName);
    await page.click('#statsRoleTabs [data-role="referees"]'); await sleep(250);
    await page.evaluate(n => [...document.querySelectorAll(".stats-row")].find(r => r.querySelector(".stats-name").textContent.trim() === n).querySelector(".stats-row-button").click(), refName);
    await sleep(300);
    return page.evaluate(() => {
      const open = document.querySelector(".stats-row.is-open .stats-detail");
      const table = open.querySelector("table.stats-compare");
      const cells = sel => [...table.querySelectorAll(sel)];
      const color = el => getComputedStyle(el).color;
      return {
        head: cells("thead th").map(e => e.textContent.trim()),
        labels: cells("tbody th").map(e => e.textContent.trim()),
        icons: cells("tbody th").map(e => { const i = e.querySelector(".stats-card-icon"); return i ? getComputedStyle(i).backgroundColor : null; }),
        referee: cells(".stats-compare-referee").map(e => e.textContent.trim()),
        league: cells(".stats-compare-league").map(e => e.textContent.trim()),
        refColors: [...new Set(cells(".stats-compare-referee").map(color))],
        leagueColors: [...new Set(cells(".stats-compare-league").map(color))],
        refWeight: getComputedStyle(cells(".stats-compare-referee")[0]).fontWeight,
        removed: !open.querySelector(".stats-detail-head, .stats-legend, .stats-metric, .stats-mini-bar, .stats-difference, h4") &&
          !/TÖLFRÆÐI SEM DÓMARI|yfir meðaltali|undir meðaltali|sama og meðaltal/i.test(open.textContent),
        actionsBelow: (() => { const a = open.querySelector(".stats-actions"); return !!a && a.getBoundingClientRect().top >= table.getBoundingClientRect().bottom; })(),
        actions: [...open.querySelectorAll(".stats-action")].map(a => a.textContent.replace(/\s+/g, " ").trim()),
        note: open.querySelector(".stats-detail-note")?.textContent.trim() || null,
        tableWidth: Math.round(table.getBoundingClientRect().width),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
  };
  const fmtIs = v => Number(v).toLocaleString("is-IS", { minimumFractionDigits: v < 1 ? 2 : 1, maximumFractionDigits: 2 });
  const tableChecks = async (page, label) => {
    const lg = STATS.seasons["2026"].find(l => l.name === "Besta deild karla");
    const ref = lg.referees[0];
    const t = await compare(page, "2026", "Besta deild karla", ref.name);
    const page2 = await page.evaluate(() => (1.5).toLocaleString("is-IS")); // the page's own number format
    const fmt = v => fmtIs(v).replace(/[.,]/, page2.includes(",") ? "," : ".");
    check(`${label}: opened referee shows a three-column table (Tölfræði | Dómari | Meðaltal deildar)`,
      t.head.join("|") === "Tölfræði|Dómari|Meðaltal deildar" && t.labels.join("|") === "Gul spjöld / leik|Rauð spjöld / leik|Víti / leik", short(t.head.concat(t.labels)));
    check(`${label}: yellow and red card indicators on the card rows only`,
      t.icons[0] === "rgb(243, 210, 60)" && t.icons[1] === "rgb(229, 72, 77)" && t.icons[2] === null, short(t.icons));
    check(`${label}: table values equal referee-stats.json (referee and competition averages)`,
      t.referee.join("|") === ["yellow", "red", "penalty"].map(m => fmt(ref.averages[m])).join("|") &&
      t.league.join("|") === ["yellow", "red", "penalty"].map(m => fmt(lg.leagueAverages[m])).join("|"), short({ referee: t.referee, league: t.league }));
    check(`${label}: referee values white and prominent, averages muted, no good/bad colours`,
      t.refColors.join() === "rgb(243, 245, 246)" && t.leagueColors.length === 1 && t.leagueColors[0] !== t.refColors[0] &&
      !/rgb\((6[0-9]|5[0-9]), 2[0-9][0-9]/.test(t.leagueColors[0]) && Number(t.refWeight) >= 700, short({ ref: t.refColors, league: t.leagueColors, w: t.refWeight }));
    check(`${label}: no heading, legend, tiles, bars or above/below-average text`, t.removed);
    check(`${label}: Dómaraprófíll and Leikjasaga underneath the table`, t.actionsBelow && t.actions.join("|") === "Dómaraprófíll|Leikjasaga", short(t.actions));
    check(`${label}: complete reports – no coverage note`, t.note === null, t.note);
    const partial = await compare(page, "2025", "Lengjudeild karla", "Arnar Þór Stefánsson");
    check(`${label}: incomplete reports keep the note under the table`, partial.note === "Byggt á 8 af 9 leikjum með leikskýrslu." && partial.head.length === 3, partial.note);
    check(`${label}: table fits without horizontal scrolling`, partial.overflow <= 0, `table ${partial.tableWidth}px`);
  };
  await tableChecks(d, "desktop");

  const photos = await d.$$eval("#statsRanking .stats-avatar-image", e => e.length);
  check("ranking keeps referee profile pictures", photos > 0, `${photos} photos`);
  await d.close();

  // ================= mobile =================
  for (const width of [390, 320]) {
    const m = await open("referee-stats.html", mobile(width));
    const info = await m.evaluate(() => {
      const box = el => el.getBoundingClientRect();
      const h2 = document.querySelector(".stats-heading h2");
      const range = document.createRange(); range.selectNodeContents(h2);
      const text = range.getBoundingClientRect();
      const cards = [...document.querySelectorAll("#statsOverview .stats-ov-item")].map(box);
      const bar = document.getElementById("statsRoleTabs");
      const cs = getComputedStyle(bar);
      const buttons = [...bar.querySelectorAll("button")].map(box);
      return {
        headingOffset: Math.round((text.left + text.right) / 2 - innerWidth / 2),
        rows: new Set(cards.map(c => Math.round(c.top))).size,
        cols: new Set(cards.map(c => Math.round(c.left))).size,
        sameSize: new Set(cards.map(c => `${Math.round(c.width)}x${Math.round(c.height)}`)).size === 1,
        position: cs.position,
        gapBottom: Math.round(innerHeight - box(bar).bottom),
        sides: [Math.round(box(bar).left), Math.round(innerWidth - box(bar).right)],
        radius: cs.borderRadius,
        oneRow: new Set(buttons.map(b => Math.round(b.top))).size === 1 && buttons.length === 4,
        labels: [...bar.querySelectorAll("button")].map(b => b.textContent.trim()),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    const side = width <= 374 ? 6 : 12;
    // The header's section tab names the page on phones (nav suite); the h2 stays for screen readers
    check(`mobile ${width}px: large heading hidden on screen, kept in the page`, await m.$eval(".stats-heading h2", e => e.textContent.trim() === "Hverjir dæma hvar?" && e.getBoundingClientRect().width <= 1));
    check(`mobile ${width}px: four figures in a 2 × 2 grid`, info.rows === 2 && info.cols === 2 && info.sameSize, short(info));
    check(`mobile ${width}px: role selector is a fixed floating bottom bar`, info.position === "fixed" && info.gapBottom === 10 && info.sides[0] === side && info.sides[1] === side && info.radius === "22px" && info.oneRow, short(info));
    check(`mobile ${width}px: bar holds Dómari, Aðstoðardómarar, Fjórði, TOPP 10`, info.labels.join("|") === "Dómari|Aðstoðardómarar|Fjórði|TOPP 10", info.labels.join(" | "));
    check(`mobile ${width}px: no horizontal scrolling`, info.overflow <= 0, `${info.overflow}px`);

    // same design as the homepage day selector
    if (width === 390) {
      const home = await open("index.html", mobile(390));
      const dock = await home.$eval(".date-tabs", e => { const cs = getComputedStyle(e); return [cs.backgroundColor, cs.borderRadius, cs.boxShadow, cs.paddingTop, Math.round(e.getBoundingClientRect().height)]; });
      await home.close();
      const bar = await m.$eval("#statsRoleTabs", e => { const cs = getComputedStyle(e); return [cs.backgroundColor, cs.borderRadius, cs.boxShadow, cs.paddingTop, Math.round(e.getBoundingClientRect().height)]; });
      check("mobile: role bar matches the homepage day bar (colour, radius, shadow, padding, height)", JSON.stringify(bar) === JSON.stringify(dock), short({ bar, dock }));
    }

    s = await snapshot(m);
    check(`mobile ${width}px: season dropdown shows the selected year, selected role solid KSÍ blue`, s.season === s.seasonOptions[0] && s.accentRole, short(s));
    const seasonBox = await m.evaluate(() => { const r = document.getElementById("statsYearSelect").getBoundingClientRect(); return { centre: Math.round((r.left + r.right) / 2 - innerWidth / 2), width: Math.round(r.width) }; });
    check(`mobile ${width}px: compact season dropdown centred at the top of the page`, Math.abs(seasonBox.centre) <= 1 && seasonBox.width < 200, short(seasonBox));
    check(`mobile ${width}px: four figures, no Leikskýrslur`, s.cards.map(c => c.label).join("|") === LABELS.join("|") && !s.reportsMentioned && s.head === "");

    await m.click('#statsRoleTabs [data-role="fourthOfficials"]'); await sleep(300);
    s = await snapshot(m);
    check(`mobile ${width}px: tapping the bar switches the role`, s.activeRole === "fourthOfficials" && /Fjórði$/.test(s.title), s.title);
    await choose(m, "statsLeagueSelect", "3. deild karla");
    s = await snapshot(m);
    check(`mobile ${width}px: competition select still drives the figures`, /^3\. deild karla/.test(s.title) && s.cards.length === 4, s.title);

    // The last row clears the bar at the end of the page
    await m.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(300);
    const clear = await m.evaluate(() => Math.round(document.getElementById("statsRoleTabs").getBoundingClientRect().top - document.querySelector(".stats-ranking-card").getBoundingClientRect().bottom));
    check(`mobile ${width}px: the ranking ends above the bar`, clear >= 10, `${clear}px clear`);

    await choose(m, "statsLeagueSelect", "__all_competitions__");
    const allBar = await m.$eval("#statsRoleTabs", e => ({ hidden: e.hidden, display: getComputedStyle(e).display, pos: getComputedStyle(e).position, vis: getComputedStyle(e).visibility, bottom: Math.round(innerHeight - e.getBoundingClientRect().bottom), active: e.querySelector(".is-active")?.textContent.trim() }));
    check(`mobile ${width}px: the bar stays for Allar keppnir, TOPP 20 selected`, !allBar.hidden && allBar.display !== "none" && allBar.pos === "fixed" && allBar.vis === "visible" && allBar.bottom >= 0 && allBar.active === "TOPP 20", short(allBar));
    await m.tap('#statsRoleTabs [data-role="assistants"]'); await sleep(300);
    s = await snapshot(m);
    check(`mobile ${width}px: Allar keppnir – Aðstoðardómarar from the bar`, s.activeRole === "assistants" && /Allar keppnir · Aðstoðardómarar · 2026$/.test(s.title), s.title);
    await choose(m, "statsLeagueSelect", "Besta deild karla");
    check(`mobile ${width}px: bar returns with the previous role`, (await snapshot(m)).activeRole === "fourthOfficials");

    await tableChecks(m, `mobile ${width}px`);

    await m.click("#aboutButton"); await sleep(400);
    check(`mobile ${width}px: bar hidden behind Um Dómarar`, await m.$eval("#statsRoleTabs", e => getComputedStyle(e).visibility === "hidden"));
    await m.close();
  }

  // tablet: selector back in the page flow
  const t = await open("referee-stats.html", { width: 900, height: 1000 });
  const tab = await t.evaluate(() => ({ pos: getComputedStyle(document.getElementById("statsRoleTabs")).position, cols: new Set([...document.querySelectorAll(".stats-ov-item")].map(e => Math.round(e.getBoundingClientRect().left))).size }));
  check("tablet 900px: role selector in the page, figures in one row of four", tab.pos !== "fixed" && tab.cols === 4, short(tab));
  await t.close();

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
