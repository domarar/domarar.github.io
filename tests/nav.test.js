// Navigation header suite (index.html and referee-stats.html).
//
// Desktop ≥ 1440px: the header follows the homepage's three columns – the
//   wordmark starting at the left edge of the match-card column (3.2.3),
//   the links together at the column's right end, the (i) Um Dómarar
//   button on the right edge – identical on both main pages.
// 768–1439px: logo, the three links and (i) on one row, identical on
//   both pages, nothing overlapping.
// Phones: brand row unchanged, then a compact two-tab row – Leikir |
//   Hverjir dæma hvar? – with the active section in solid KSÍ blue (3.3);
//   Stöðutöflur stays on its own controls; the floating day / role bars
//   are kept; the large stats heading is hidden (kept for screen readers).
// (i) replaces the former hamburger menu: it opens Um Dómarar directly
//   (×, backdrop, Escape close it); no menu panel is left on either page.
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
const { sampleWeek } = require("./sample-week");

const SAMPLE = JSON.stringify(sampleWeek(path.join(DATA_DIR, "archive.json")));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 220 ? s.slice(0, 217) + "…" : s; };
const mobile = width => ({ width, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const GREEN = "rgb(7, 20, 12)";

const header = page => page.evaluate(() => {
  const box = sel => {
    const e = document.querySelector(sel);
    if (!e || getComputedStyle(e).display === "none") return null;
    const r = e.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) };
  };
  const links = [...document.querySelectorAll(".site-nav .site-nav-link")].map(e => {
    const cs = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    return {
      text: e.textContent.trim(), visible: cs.display !== "none" && r.width > 0,
      left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom),
      active: e.classList.contains("active"), current: e.getAttribute("aria-current"),
      // 3.3: solid KSÍ blue (was the green gradient)
      green: (cs => cs.backgroundImage === "none" && (([r, g, b]) => b > 150 && b - r > 80 && b - g > 40)((cs.backgroundColor.match(/\d+/g) || []).map(Number)) && cs.color === "rgb(255, 255, 255)")(cs),
      fits: e.scrollWidth <= e.clientWidth + 1,
    };
  });
  return {
    vw: innerWidth,
    brand: box("header .brand"), nav: box(".site-nav"), menu: box("#aboutButton"), inner: box(".site-header-inner"),
    header: box(".site-header"), links,
    app: box(".app"), left: box("#sidebar-left"), right: box("#sidebar"),
    overflow: document.documentElement.scrollWidth - innerWidth,
  };
});

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];

  async function open(file, viewport) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(`${file}: ${e.message}`));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: SAMPLE });
      r.continue();
    });
    await page.goto(PREVIEW + file, { waitUntil: "networkidle0" });
    await sleep(400);
    return page;
  }

  // ================= desktop and tablet =================
  for (const width of [1920, 1600, 1440, 1439, 1280, 1100, 1024, 768]) {
    const home = await open("index.html", { width, height: 900 });
    const h = await header(home);
    await home.close();
    const stats = await open("referee-stats.html", { width, height: 900 });
    const s = await header(stats);
    await stats.close();

    const leikir = h.links[0];
    if (width >= 1440) {
      // 3.2.3: the wordmark starts where "Leikir" used to begin (the
      // match-card column); the links end with the column's right edge
      check(`${width}px: wordmark starts at the left edge of the match-card column`, h.brand.left === h.app.left, `${h.brand.left} vs ${h.app.left}`);
      check(`${width}px: links together at the right of the match-card column (Stöðutöflur ends with it)`, h.links[2].right === h.app.right && leikir.left > h.brand.right, `${h.links[2].right} vs ${h.app.right}`);
      check(`${width}px: (i) button on the page's right edge (Næstu leikir column)`, h.menu.right === h.right.right, `${h.menu.right} vs ${h.right?.right}`);
    } else {
      check(`${width}px: logo, links and (i) on one row without overlap`,
        h.links.every(l => l.visible) && h.brand.right < leikir.left && h.links[2].right < h.menu.left &&
        new Set([h.brand, ...h.links, h.menu].map(b => Math.round((b.top + b.bottom) / 2))).size <= 2, short({ brand: h.brand, links: h.links.map(l => [l.left, l.right]), menu: h.menu }));
      if (width >= 1100) check(`${width}px: logo on the page's left edge, (i) on the right edge`, h.brand.left === h.app.left && h.menu.right === h.right.right, short({ brand: h.brand.left, app: h.app.left, menu: h.menu.right, right: h.right?.right }));
    }
    const same = JSON.stringify([h.brand, h.links.map(l => [l.left, l.right, l.top]), h.menu, h.header.bottom]) ===
      JSON.stringify([s.brand, s.links.map(l => [l.left, l.right, l.top]), s.menu, s.header.bottom]);
    check(`${width}px: header identical on Leikir and Hverjir dæma hvar?`, same, short({ home: h.links.map(l => l.left), stats: s.links.map(l => l.left) }));
    check(`${width}px: Leikir, Hverjir dæma hvar?, Stöðutöflur shown; active section marked`,
      h.links.map(l => l.text).join("|") === "Leikir|Hverjir dæma hvar?|Stöðutöflur" && h.links.every(l => l.visible) &&
      h.links[0].active && h.links[0].current === "page" && s.links[1].active && s.links[1].current === "page", short(h.links.map(l => [l.text, l.active])));
    check(`${width}px: no horizontal scrolling`, h.overflow <= 0 && s.overflow <= 0, `${h.overflow} / ${s.overflow}`);
  }

  // ================= phones =================
  for (const width of [390, 320]) {
    const home = await open("index.html", mobile(width));
    const h = await header(home);
    const stats = await open("referee-stats.html", mobile(width));
    const s = await header(stats);

    const tabs = page => page.links.filter(l => l.visible);
    check(`mobile ${width}px: brand row keeps the wordmark and (i)`, h.brand && h.menu && Math.abs((h.brand.top + h.brand.bottom) / 2 - (h.menu.top + h.menu.bottom) / 2) <= 2, short({ brand: h.brand, menu: h.menu }));
    check(`mobile ${width}px: two tabs under the brand row – Leikir | Hverjir dæma hvar?`,
      tabs(h).map(l => l.text).join("|") === "Leikir|Hverjir dæma hvar?" && tabs(h).every(l => l.top >= h.brand.bottom && l.fits) &&
      tabs(h)[0].top === tabs(h)[1].top, short(tabs(h)));
    check(`mobile ${width}px: the row spans the page and stays compact`,
      h.nav.left === h.app.left && h.nav.right === h.app.right && h.nav.bottom - h.nav.top <= 42 && h.header.bottom - h.header.top <= 104,
      short({ nav: h.nav, app: [h.app.left, h.app.right], header: h.header.bottom - h.header.top }));
    check(`mobile ${width}px: active section in solid KSÍ blue on each page`,
      tabs(h)[0].green && !tabs(h)[1].green && tabs(s)[1].green && !tabs(s)[0].green, short({ home: tabs(h).map(l => l.green), stats: tabs(s).map(l => l.green) }));
    check(`mobile ${width}px: header identical on both pages`,
      JSON.stringify([h.brand, tabs(h).map(l => [l.left, l.top]), h.menu, h.header.bottom]) === JSON.stringify([s.brand, tabs(s).map(l => [l.left, l.top]), s.menu, s.header.bottom]));
    check(`mobile ${width}px: no horizontal scrolling`, h.overflow <= 0 && s.overflow <= 0);

    // Stats page: heading hidden on screen, kept for screen readers; season dropdown first
    const heading = await stats.evaluate(() => {
      const h2 = document.querySelector(".stats-heading h2");
      const r = h2.getBoundingClientRect();
      const season = document.getElementById("statsYearSelect").getBoundingClientRect();
      const header = document.querySelector(".site-header").getBoundingClientRect();
      return { text: h2.textContent.trim(), hidden: r.width <= 1 && r.height <= 1, gap: Math.round(season.top - header.bottom) };
    });
    check(`mobile ${width}px: large stats heading hidden (still in the page for screen readers)`, heading.text === "Hverjir dæma hvar?" && heading.hidden && heading.gap <= 24, short(heading));

    // Floating bars kept
    const homeDock = await home.$eval(".date-tabs", e => ({ pos: getComputedStyle(e).position, vis: getComputedStyle(e).visibility }));
    const statsDock = await stats.$eval("#statsRoleTabs", e => ({ pos: getComputedStyle(e).position, vis: getComputedStyle(e).visibility }));
    check(`mobile ${width}px: floating day bar and role bar kept`, homeDock.pos === "fixed" && homeDock.vis === "visible" && statsDock.pos === "fixed" && statsDock.vis === "visible");

    // Stöðutöflur through its existing controls
    const standings = await home.evaluate(() => {
      const button = [...document.querySelectorAll("[data-open-standings], .standings-icon-button")].find(e => {
        const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility === "visible" && !e.closest(".site-nav");
      });
      return { button: !!button };
    });
    check(`mobile ${width}px: Stöðutöflur reachable from the Staðan button`, standings.button, short(standings));
    await home.evaluate(() => [...document.querySelectorAll("[data-open-standings], .standings-icon-button")].find(e => e.getBoundingClientRect().width > 0 && !e.closest(".site-nav"))?.click());
    await sleep(800);
    const opened = await home.evaluate(() => !!document.querySelector(".standings-overlay .st-table"));
    check(`mobile ${width}px: the standings button still opens Stöðutöflur`, opened);
    await home.close();

    // Tabs navigate between the sections
    await Promise.all([stats.waitForNavigation({ waitUntil: "networkidle0" }), stats.click(".site-nav a[href='index.html']")]);
    const onHome = await stats.evaluate(() => location.pathname.endsWith("/index.html") || location.pathname.endsWith("/"));
    await Promise.all([stats.waitForNavigation({ waitUntil: "networkidle0" }), stats.click(".site-nav a[href='referee-stats.html']")]);
    const onStats = await stats.evaluate(() => location.pathname.endsWith("/referee-stats.html"));
    check(`mobile ${width}px: tabs switch between Leikir and Hverjir dæma hvar?`, onHome && onStats);

    // Overlays still cover the header tabs
    await stats.waitForSelector("#statsRanking .stats-row"); await sleep(300);
    await stats.click("#statsRanking .stats-row-button"); await sleep(250);
    await stats.click(".stats-row.is-open [data-stats-history]"); await stats.waitForSelector(".sh-list"); await sleep(250);
    const covered = await stats.evaluate(() => {
      const tab = document.querySelector(".site-nav .site-nav-link.active").getBoundingClientRect();
      const top = document.elementFromPoint(tab.left + tab.width / 2, tab.top + tab.height / 2);
      return !!top?.closest(".stats-history");
    });
    check(`mobile ${width}px: Leikjasaga covers the header tabs`, covered);
    await stats.close();
  }

  // ================= (i) → Um Dómarar, no hamburger menu =================
  for (const [label, viewport] of [["desktop", { width: 1600, height: 900 }], ["mobile", { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
    for (const file of ["index.html", "referee-stats.html"]) {
      const page = await open(file, viewport);
      const where = `${label} ${file}`;
      const info = await page.evaluate(() => {
        const b = document.getElementById("aboutButton");
        const svg = b?.querySelector("svg");
        const cs = b && getComputedStyle(b), is = svg && getComputedStyle(svg);
        const r = svg?.getBoundingClientRect();
        return {
          menu: Boolean(document.querySelector("#menuButton, #menuOverlay, .menu-panel, .menu-button, #aboutMenuButton")),
          label: b?.getAttribute("aria-label"), expanded: b?.getAttribute("aria-expanded"),
          svg: Boolean(svg), w: Math.round(r?.width || 0), h: Math.round(r?.height || 0),
          circle: svg?.querySelectorAll("circle").length, stroke: is?.stroke, fill: is?.fill,
          bg: cs?.backgroundColor, border: cs?.borderTopWidth, shadow: cs?.boxShadow,
        };
      });
      check(`${where}: hamburger menu and its panel are gone`, !info.menu, short(info));
      check(`${where}: (i) is an outlined 24px SVG info icon, grey, no decoration`,
        info.svg && info.w === 24 && info.h === 24 && info.circle === 2 && info.fill === "none" && info.stroke === "rgb(195, 202, 208)" &&
        info.bg === "rgba(0, 0, 0, 0)" && info.border === "0px" && info.shadow === "none" && info.label === "Um Dómarar" && info.expanded === "false", short(info));

      // opens Um Dómarar directly; ×, Escape and the backdrop close it
      const isOpen = () => page.evaluate(() => ({
        open: document.getElementById("aboutOverlay").classList.contains("open"),
        title: document.querySelector("#aboutOverlay h2")?.textContent.trim(),
        expanded: document.getElementById("aboutButton").getAttribute("aria-expanded"),
        overflow: document.body.style.overflow,
        focus: document.activeElement?.id,
      }));
      if (label === "mobile") await page.tap("#aboutButton"); else await page.click("#aboutButton");
      await sleep(400);
      let s = await isOpen();
      check(`${where}: (i) opens Um Dómarar directly`, s.open && s.title === "Um Dómarar" && s.expanded === "true" && s.overflow === "hidden", short(s));
      await page.click("#aboutClose"); await sleep(400);
      s = await isOpen();
      check(`${where}: × closes it, focus back on (i)`, !s.open && s.expanded === "false" && s.overflow === "" && s.focus === "aboutButton", short(s));
      await page.focus("#aboutButton"); await page.keyboard.press("Enter"); await sleep(400);
      const kb = await isOpen();
      await page.keyboard.press("Escape"); await sleep(400);
      s = await isOpen();
      check(`${where}: keyboard – Enter opens with focus on ×, Escape closes`, kb.open && kb.focus === "aboutClose" && !s.open && s.focus === "aboutButton", short({ kb, s }));
      await page.click("#aboutButton"); await sleep(400);
      await page.mouse.click(5, viewport.height - 5); await sleep(400);
      s = await isOpen();
      check(`${where}: a click on the backdrop closes it`, !s.open, short(s));

      // Stöðutöflur: desktop navigation link
      if (label === "desktop") {
        const link = await page.evaluate(() => { const a = [...document.querySelectorAll(".site-nav a, .site-nav button")].find(e => /Stöðutöflur/.test(e.textContent)); return a ? { visible: a.getBoundingClientRect().width > 0, href: a.getAttribute("href"), open: a.hasAttribute("data-open-standings") } : null; });
        check(`${where}: Stöðutöflur in the desktop navigation`, link && link.visible && (link.open || link.href === "index.html#stodutoflur"), short(link));
      }
      await page.close();
    }
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
