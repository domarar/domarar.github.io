// Dómarar 3.2.3 – official wordmark and header refinement.
//
// Wordmark: images/brand/domarar-wordmark.svg – one solid white path,
//   transparent background, no gradients / filters / strokes / embedded
//   images, viewBox tight to the artwork; shown in the header of Leikir,
//   Hverjir dæma hvar? and with Stöðutöflur open, in place of the former
//   app icon, "DÓMARAR" and "Leikir og dómarateymi"; no glow or shadow.
// Desktop ≥ 1440px: the wordmark starts at the match-card column (where
//   "Leikir" used to begin), the links follow it, (i) on the right edge;
//   identical on all three views. 1100–1439px: wordmark on the content's
//   left edge. Header no taller than before (≤ 66px).
// Phones (320–430px): wordmark readable (≥ 26px tall), on the (i) row,
//   tabs under it, header ≤ 104px, nothing clipped, no sideways scroll.
// In-page logo unchanged (baseline); manifest background #0b0e11 (3.3);
//   3.3: the approved
//   blue-on-white home-screen icon and a new favicon.
// Hverjir dæma hvar?: heading visually hidden but kept for screen
//   readers; Tímabil right-aligned on the Dómari / AD / Fjórði / TOPP 10
//   row on desktop; the rail top level with the content; phones keep
//   the season first, centred, above the competition select.
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, BASELINE, CHROME_PATH, DATA_DIR } = require("./config");
const { sampleWeek } = require("./sample-week");

const SAMPLE = JSON.stringify(sampleWeek(path.join(DATA_DIR, "archive.json")));
const WORDMARK = "images/brand/domarar-wordmark.svg";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 260 ? s.slice(0, 257) + "…" : s; };
const mobile = width => ({ width, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

const header = page => page.evaluate(() => {
  const box = e => {
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) };
  };
  const brand = document.querySelector(".site-header .brand");
  const img = brand?.querySelector(".brand-wordmark img");
  const cs = img && getComputedStyle(img);
  const chain = [];
  for (let e = img; e && e !== document.body; e = e.parentElement) {
    const s = getComputedStyle(e);
    chain.push({ filter: s.filter, shadow: s.boxShadow, opacity: s.opacity });
  }
  const links = [...document.querySelectorAll(".site-nav .site-nav-link")].filter(e => getComputedStyle(e).display !== "none").map(box);
  return {
    vw: innerWidth,
    src: img?.getAttribute("src") || "", alt: img?.alt, loaded: !!img && img.complete && img.naturalWidth > 0,
    h1: brand?.querySelector("h1")?.contains(img) || false,
    oldParts: !!document.querySelector(".site-header .brand-logo, .site-header .brand-text, .site-header img[src*='domarinn_logo']"),
    headerText: document.querySelector(".site-header").textContent.replace(/\s+/g, " "),
    // 3.3: the wordmark is drawn by its h1 – the same SVG as a mask over
    // the theme's wordmark colour (white on dark, ink on the white
    // header); the img keeps the size and alt text at opacity 0. Either
    // way: nothing on the way adds a filter, shadow or transparency, the
    // drawing is the file itself, in an opaque colour, in the img's box.
    effects: (() => {
      const h1 = img?.closest(".brand-wordmark");
      if (!h1) return false;
      const plain = c => c.filter === "none" && c.shadow === "none";
      const [own, ...up] = chain;
      const ms = getComputedStyle(h1);
      const mask = String(ms.maskImage || ms.webkitMaskImage || "");
      const fill = (ms.backgroundColor.match(/[\d.]+/g) || []).map(Number);
      const probe = document.createElement("i"); probe.style.background = "var(--v3-wordmark)"; document.body.append(probe);
      const want = getComputedStyle(probe).backgroundColor; probe.remove();
      const ib = img.getBoundingClientRect(), hb = h1.getBoundingClientRect();
      const drawnByMask = own.opacity === "0" && /domarar-wordmark\.svg/.test(mask) && ms.backgroundImage === "none" && ms.backgroundColor === want && (fill[3] ?? 1) === 1 &&
        Math.abs(ib.width - hb.width) <= 1 && Math.abs(ib.height - hb.height) <= 1 && /contain/.test(ms.maskSize || ms.webkitMaskSize || "");
      return plain(own) && up.every(c => plain(c) && c.opacity === "1") && (own.opacity === "1" || drawnByMask);
    })(),
    brand: box(brand), img: box(img), imgRatio: img ? img.getBoundingClientRect().width / img.getBoundingClientRect().height : 0,
    links, menu: box(document.getElementById("aboutButton")), header: box(document.querySelector(".site-header")),
    inner: box(document.querySelector(".site-header-inner")),
    app: box(document.querySelector("body.v3-home .app")), left: box(document.getElementById("sidebar-left")), right: box(document.getElementById("sidebar")),
    overflow: document.documentElement.scrollWidth - innerWidth,
    clipped: img ? (() => { const r = img.getBoundingClientRect(), h = document.querySelector(".site-header").getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.top < h.top || r.bottom > h.bottom; })() : true,
    fit: cs ? cs.objectFit : "",
  };
});

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];

  async function open(file, viewport, base = PREVIEW) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(`${file}: ${e.message}`));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: SAMPLE });
      r.continue();
    });
    await page.goto(base + file, { waitUntil: "networkidle0" });
    await sleep(400);
    return page;
  }

  // ================= the SVG itself =================
  const probe = await open("index.html", { width: 1280, height: 800 });
  const svg = await probe.evaluate(async url => {
    const text = await (await fetch(url, { cache: "no-store" })).text();
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const root = doc.documentElement;
    const paths = [...root.querySelectorAll("path")];
    const drawn = [...root.querySelectorAll("*")].filter(e => !["title", "desc", "path"].includes(e.localName));
    const vb = (root.getAttribute("viewBox") || "").split(/\s+/).map(Number);
    // Rasterise on a transparent canvas: every opaque pixel white, the
    // background transparent, artwork touching all four edges (no margin)
    const img = new Image();
    await new Promise(ok => { img.onload = ok; img.src = url; });
    const W = 1332, H = Math.round(W * vb[3] / vb[2]);
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data;
    let opaque = 0, nonWhite = 0, minX = W, maxX = 0, minY = H, maxY = 0, corners = 0;
    for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) {
      const k = (y * W + i) * 4, a = d[k + 3];
      if (a > 200) {
        opaque++;
        if (d[k] < 250 || d[k + 1] < 250 || d[k + 2] < 250) nonWhite++;
        minX = Math.min(minX, i); maxX = Math.max(maxX, i); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
    for (const [i, y] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]]) corners += d[(y * W + i) * 4 + 3];
    return {
      bytes: text.length, root: root.localName, paths: paths.length, drawn: drawn.map(e => e.localName),
      fills: paths.map(p => p.getAttribute("fill")), strokes: paths.filter(p => p.hasAttribute("stroke")).length,
      noEffects: !/gradient|filter|<image|stroke=|opacity|style=|shadow|blur/i.test(text),
      ratio: vb[2] / vb[3], opaque: opaque / (W * H), nonWhite, corners,
      margins: [minX, W - 1 - maxX, minY, H - 1 - maxY],
    };
  }, PREVIEW + WORDMARK);
  await probe.close();
  check("wordmark SVG: one solid white path, nothing else drawn", svg.root === "svg" && svg.paths === 1 && svg.drawn.length === 0 && svg.fills[0] === "#fff" && svg.strokes === 0, short(svg));
  check("wordmark SVG: no gradients, filters, shadows, strokes, opacity or embedded images", svg.noEffects);
  check("wordmark SVG: transparent background, every drawn pixel pure white", svg.corners === 0 && svg.nonWhite === 0 && svg.opaque > 0.2 && svg.opaque < 0.6, short({ corners: svg.corners, nonWhite: svg.nonWhite, opaque: svg.opaque }));
  check("wordmark SVG: no surrounding whitespace (artwork touches every edge)", svg.margins.every(m => m <= 2), short(svg.margins));
  check("wordmark SVG: Version B proportions (≈ 4.45 : 1) and compact (< 20 kB)", Math.abs(svg.ratio - 4.446) < 0.02 && svg.bytes < 20000, short({ ratio: svg.ratio, bytes: svg.bytes }));

  // ================= desktop and tablet =================
  for (const width of [1920, 1600, 1440, 1439, 1280, 1100, 1024, 768]) {
    const home = await open("index.html", { width, height: 900 });
    const h = await header(home);
    // Stöðutöflur: open it and measure the header again
    await home.evaluate(() => document.querySelector(".site-nav [data-open-standings]")?.click());
    await sleep(500);
    const t = await header(home);
    const standingsOpen = await home.evaluate(() => !!document.querySelector(".standings-overlay.open, .standings-modal.open, [data-standings].open, .standings-panel.open, body.standings-open, body.modal-open"));
    await home.close();
    const stats = await open("referee-stats.html", { width, height: 900 });
    const s = await header(stats);
    await stats.close();

    check(`${width}px: wordmark replaces the app icon, DÓMARAR and the subtitle`,
      h.loaded && h.src.startsWith(WORDMARK) && h.h1 && h.alt === "Dómarar" && !h.oldParts && !/DÓMARAR|Leikir og dómarateymi/.test(h.headerText) &&
      s.loaded && !s.oldParts && !/DÓMARAR|Leikir og dómarateymi/.test(s.headerText), short({ src: h.src, old: [h.oldParts, s.oldParts] }));
    check(`${width}px: wordmark shown as drawn – no glow, shadow, filter; true proportions`, h.effects && s.effects && Math.abs(h.imgRatio - 4.446) < 0.05 && h.img.height >= 30 && h.img.height <= 44, short({ ratio: h.imgRatio, height: h.img.height }));
    if (width >= 1100) {
      // Wordmark at the match-card column's left edge (≥ 1440px: where
      // "Leikir" used to begin), the three links together at its right
      // end – Stöðutöflur's right edge = the match cards' right edge –
      // and (i) on the page's right edge (Næstu leikir column)
      check(`${width}px: wordmark at the match-card column's left edge, (i) on the right edge`,
        h.img.left === h.app.left && h.menu.right === h.right.right, short({ img: h.img.left, app: h.app.left, menu: h.menu.right, right: h.right?.right }));
      check(`${width}px: links together at the right; Stöðutöflur ends with the match-card column`,
        h.links[2].right === h.app.right && h.links[0].left > h.img.right + 40, short({ stodutoflur: h.links[2].right, app: h.app.right, leikir: h.links[0].left, img: h.img.right }));
    } else {
      check(`${width}px: wordmark, links and (i) on one row without overlap`,
        h.links.length === 3 && h.img.right < h.links[0].left && h.links[2].right < h.menu.left, short({ img: h.img, links: h.links.map(l => [l.left, l.right]) }));
    }
    const mid = b => Math.round((b.top + b.bottom) / 2);
    check(`${width}px: balanced – wordmark, links and (i) share one centre line; header ≤ 66px`,
      [h.img, ...h.links, h.menu].every(b => Math.abs(mid(b) - mid(h.menu)) <= 2) && h.header.height <= 66, short({ mids: [h.img, ...h.links, h.menu].map(mid), header: h.header.height }));
    const key = x => JSON.stringify([x.img, x.links.map(l => [l.left, l.top]), x.menu, x.header.bottom]);
    check(`${width}px: header identical on Leikir, Hverjir dæma hvar? and with Stöðutöflur open`, key(h) === key(s) && key(h) === key(t), short({ home: h.img, stats: s.img, standings: t.img, standingsOpen }));
    check(`${width}px: no horizontal scrolling, wordmark not clipped`, h.overflow <= 0 && s.overflow <= 0 && !h.clipped && !s.clipped);
  }

  // Spacing between the links and their sizes unchanged from production
  for (const width of [1920, 1440, 1280, 1100]) {
    const spacing = async base => {
      const p = await open("index.html", { width, height: 900 }, base);
      const out = await header(p); await p.close();
      return { widths: out.links.map(l => l.right - l.left), gaps: out.links.slice(1).map((l, i) => l.left - out.links[i].right) };
    };
    const now = await spacing(PREVIEW), was = await spacing(BASELINE);
    // gaps exact; widths within 1px (edges are rounded to whole pixels)
    check(`${width}px: spacing between Leikir, Hverjir dæma hvar? and Stöðutöflur unchanged`, JSON.stringify(now.gaps) === JSON.stringify(was.gaps) && now.widths.every((w, i) => Math.abs(w - was.widths[i]) <= 1), short({ now, was }));
  }

  // ================= phones =================
  for (const width of [430, 390, 375, 360, 320]) {
    const home = await open("index.html", mobile(width));
    const h = await header(home);
    const stats = await open("referee-stats.html", mobile(width));
    const s = await header(stats);
    const mid = b => (b.top + b.bottom) / 2;
    check(`mobile ${width}px: wordmark readable and on the (i) row`,
      h.loaded && h.img.height >= 26 && h.img.height <= 34 && Math.abs(mid(h.img) - mid(h.menu)) <= 2 && h.img.right < h.menu.left - 16 && h.effects,
      short({ img: h.img, menu: h.menu }));
    check(`mobile ${width}px: tabs under the wordmark, header compact (≤ 104px)`,
      h.links.length === 2 && h.links.every(l => l.top >= h.img.bottom) && h.header.height <= 104, short({ header: h.header.height, links: h.links }));
    check(`mobile ${width}px: nothing clipped, no horizontal scrolling`, !h.clipped && !s.clipped && h.overflow <= 0 && s.overflow <= 0, short({ overflow: [h.overflow, s.overflow] }));
    check(`mobile ${width}px: header identical on both pages`,
      JSON.stringify([h.img, h.links.map(l => [l.left, l.top]), h.menu, h.header.bottom]) === JSON.stringify([s.img, s.links.map(l => [l.left, l.top]), s.menu, s.header.bottom]));

    // Season first and centred, then the competition select
    const m = await stats.evaluate(() => {
      const r = sel => document.querySelector(sel).getBoundingClientRect();
      const season = r(".stats-season-select"), league = r(".stats-league-wrap"), header = r(".site-header");
      return { centred: Math.abs((season.left + season.right) / 2 - innerWidth / 2) <= 2, order: season.bottom <= league.top, gap: Math.round(season.top - header.bottom) };
    });
    check(`mobile ${width}px: Tímabil first, centred, close under the header`, m.centred && m.order && m.gap <= 24, short(m));
    await home.close(); await stats.close();
  }

  // ================= Hverjir dæma hvar? =================
  for (const width of [1920, 1440, 1280, 1100]) {
    const p = await open("referee-stats.html", { width, height: 900 });
    const r = await p.evaluate(() => {
      const box = sel => { const e = document.querySelector(sel); const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height }; };
      const h2 = document.querySelector(".stats-heading h2");
      const tabs = box("#statsRoleTabs"), season = box(".stats-season-select"), main = box(".stats-main"), rail = box(".stats-rail"), header = box(".site-header");
      const big = [...document.querySelectorAll(".stats-app h1, .stats-app h2")].filter(e => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && getComputedStyle(e).fontSize.replace("px", "") >= 28; });
      return {
        h2: h2?.textContent.trim(), h2Hidden: h2 ? h2.getBoundingClientRect().width <= 1 && h2.getBoundingClientRect().height <= 1 : false,
        named: document.querySelector("main [aria-label], main h2") ? [...document.querySelectorAll("h2")].some(e => e.textContent.trim() === "Hverjir dæma hvar?") : false,
        bigHeadings: big.length,
        sameRow: Math.abs((tabs.top + tabs.bottom) / 2 - (season.top + season.bottom) / 2) <= 2,
        rightAligned: Math.abs(season.right - main.right) <= 1, afterTabs: season.left > tabs.right,
        railTop: Math.round(rail.top), mainTop: Math.round(main.top), tabsTop: Math.round(tabs.top),
        gap: Math.round(main.top - header.bottom),
      };
    });
    check(`stats ${width}px: large heading gone; "Hverjir dæma hvar?" kept for screen readers`, r.h2 === "Hverjir dæma hvar?" && r.h2Hidden && r.named && r.bigHeadings === 0, short(r));
    check(`stats ${width}px: Tímabil on the Dómari / AD / Fjórði / TOPP 10 row, right-aligned`, r.sameRow && r.rightAligned && r.afterTabs, short(r));
    check(`stats ${width}px: competition rail level with the content, close under the header`, r.railTop === r.mainTop && r.mainTop === r.tabsTop && r.gap <= 28, short({ rail: r.railTop, main: r.mainTop, tabs: r.tabsTop, gap: r.gap }));

    // The season still works from its new place
    if (width === 1440) {
      await p.select("#statsYearSelect", "2024"); await sleep(500);
      const year = await p.evaluate(() => ({ url: new URLSearchParams(location.search).get("timabil"), value: document.getElementById("statsYearSelect").value }));
      check("stats 1440px: Tímabil still switches the season (URL and select)", year.url === "2024" && year.value === "2024", short(year));
    }
    await p.close();
  }
  // Tablet: competition select on its own line, roles and Tímabil under it
  {
    const p = await open("referee-stats.html", { width: 820, height: 1000 });
    const r = await p.evaluate(() => {
      const box = sel => document.querySelector(sel).getBoundingClientRect();
      const league = box(".stats-league-wrap"), tabs = box("#statsRoleTabs"), season = box(".stats-season-select"), main = box(".stats-main");
      return { leagueFirst: league.bottom <= tabs.top, sameRow: Math.abs((tabs.top + tabs.bottom) / 2 - (season.top + season.bottom) / 2) <= 2, right: Math.abs(season.right - main.right) <= 1 };
    });
    check("stats 820px: competition select, then roles with Tímabil on the right", r.leagueFirst && r.sameRow && r.right, short(r));
    await p.close();
  }

  // ================= icons =================
  const iconLinks = async base => {
    const p = await open("index.html", { width: 1280, height: 800 }, base);
    const out = await p.evaluate(async () => {
      // theme-color follows the site theme from 3.3 (checked below)
      const links = [...document.querySelectorAll("link[rel~='icon'], link[rel='apple-touch-icon'], link[rel='manifest'], meta[name='apple-mobile-web-app-title']")]
        .map(e => e.outerHTML.replace(/\s+/g, " "));
      const files = {};
      for (const u of ["apple-touch-icon.png", "manifest.json", "logos/domarinn_logo.png", "favicon.ico"]) {
        const r = await fetch(u, { cache: "no-store" });
        const b = new Uint8Array(await r.arrayBuffer());
        let hsh = 0; for (const x of b) hsh = (hsh * 31 + x) >>> 0;
        files[u] = r.ok ? `${b.length}:${hsh}` : `status ${r.status}`;
      }
      return { links, files };
    });
    await p.close();
    return out;
  };
  const nowIcons = await iconLinks(PREVIEW), wasIcons = await iconLinks(BASELINE);
  // 3.3: the approved blue-on-white icon replaces the home-screen icon and
  // adds a favicon (there was none); the manifest and the in-page logo
  // (logos/domarinn_logo.png) stay as in production
  // 3.3: the manifest's background colour is the new dark (#0b0e11, was
  // the old green #07110b); every other field as in production
  const manifestOf = async base => { const p = await open("index.html", { width: 800, height: 600 }, base); const m = await p.evaluate(async () => (await fetch("manifest.json", { cache: "no-store" })).json()); await p.close(); return m; };
  const mNow = await manifestOf(PREVIEW), mWas = await manifestOf(BASELINE);
  check("manifest: background colour #0b0e11 (was #07110b); every other field unchanged",
    mNow.background_color === "#0b0e11" && JSON.stringify({ ...mNow, background_color: null }) === JSON.stringify({ ...mWas, background_color: null }), short({ now: mNow, was: mWas }));
  check("the in-page logo unchanged; apple-mobile-web-app-title and manifest links as before",
    nowIcons.files["logos/domarinn_logo.png"] === wasIcons.files["logos/domarinn_logo.png"] &&
    JSON.stringify(nowIcons.links.filter(l => !/apple-touch-icon|rel="icon"/.test(l))) === JSON.stringify(wasIcons.links.filter(l => !/apple-touch-icon|rel="icon"/.test(l))),
    short({ now: nowIcons.files, was: wasIcons.files }));
  const icon = async file => {
    const p = await open("index.html", { width: 1280, height: 800 });
    const out = await p.evaluate(async () => {
      const links = Object.fromEntries([...document.querySelectorAll("link[rel='apple-touch-icon'], link[rel='icon']")].map(l => [l.rel, { href: l.getAttribute("href"), sizes: l.getAttribute("sizes") }]));
      // draw an icon at a size and sample it: white outside the symbol,
      // the 3.3 blue in it, nothing else (no gradient, shadow or text)
      const sample = async (href, size) => {
        const img = new Image(); img.src = href; await img.decode();
        const c = document.createElement("canvas"); c.width = c.height = size;
        const g = c.getContext("2d"); g.drawImage(img, 0, 0, size, size);
        const d = g.getImageData(0, 0, size, size).data;
        let white = 0, blue = 0, other = 0;
        for (let i = 0; i < d.length; i += 4) {
          const [r, gr, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
          if (a < 250) other++;
          else if (r > 235 && gr > 235 && b > 235) white++;
          else if (b > 150 && b - r > 60 && b - gr > 40) blue++;
          else if (b > r && b > gr) blue++; // anti-aliased edge between the two
          else other++;
        }
        const corners = [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].join());
        return { natural: [img.naturalWidth, img.naturalHeight], white, blue, other, corners };
      };
      return { links, touch: await sample(links["apple-touch-icon"].href, 180), fav: await sample(links.icon.href, 32) };
    });
    await p.close();
    return out;
  };
  const ic = await icon();
  const clean = x => x.other === 0 && x.blue > 0 && x.white > x.blue && x.corners.every(c => c === "255,255,255,255");
  check("home-screen icon: the approved blue-on-white icon, 180×180, white background, only white and blue (no gradient, shadow or text), cache-busted",
    ic.links["apple-touch-icon"].href === "/apple-touch-icon.png?v=2" && ic.links["apple-touch-icon"].sizes === "180x180" && ic.touch.natural.join() === "180,180" && clean(ic.touch), short(ic.touch));
  check("favicon: the same symbol in blue on white, 16 / 32 / 48 px, linked on the page",
    /^\/favicon\.ico\?v=\d+$/.test(ic.links.icon.href) && ic.links.icon.sizes === "16x16 32x32 48x48" && clean(ic.fav) && nowIcons.files["favicon.ico"] !== "status 404", short({ fav: ic.fav, file: nowIcons.files["favicon.ico"] }));
  // 3.3: the browser bar matches the theme – one theme-color tag, the dark
  // page colour in dark, white (the header) in light, on both pages
  const bars = [];
  for (const file of ["index.html", "referee-stats.html"]) for (const theme of ["dark", "light"]) {
    const ctx = await browser.createBrowserContext();
    const p = await ctx.newPage();
    await p.evaluateOnNewDocument(t => localStorage.setItem("domarar.theme", t), theme);
    await p.goto(PREVIEW + file, { waitUntil: "networkidle0" });
    bars.push(await p.evaluate(t => ({ t, tags: document.querySelectorAll("meta[name='theme-color']").length, color: document.querySelector("meta[name='theme-color']")?.getAttribute("content"), header: getComputedStyle(document.querySelector(".site-header")).backgroundColor }), theme));
    await ctx.close();
  }
  check("browser bar colour (theme-color) follows the theme on both pages – #0b0e11 dark, #ffffff light, white header in light", bars.every(b => b.tags === 1 && b.color === (b.t === "light" ? "#ffffff" : "#0b0e11") && (b.t === "dark" || b.header === "rgb(255, 255, 255)")), short(bars));

  check("no page errors", errors.length === 0, short(errors));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
