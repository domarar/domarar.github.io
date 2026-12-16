// Dómarar 3.3 – one theme for the whole website (real data):
// every page and overlay – Leikir, a name search (Hverjir dæma hvar?),
// the name menu, Um vefinn, Stöðutöflur, a referee profile, Keppnir and
// Sjá alla leiki lists, Leikskýrsla, Samanburður, Tölfræði and its
// Leikjasaga – in light and dark, desktop and phone:
//   1. Light: no dark surface anywhere (the page is #F0F2F5, the header
//      and cards white); dark: the dark look kept.
//   2. No green left outside the football meanings (yellow and red
//      cards, the substitution arrow, standings promotion marks).
//   3. Every text readable on what is actually behind it (≥ 4.5:1, or
//      3:1 for large text).
//   4. The selected states solid KSÍ blue without a glow; the cards and
//      stat boxes without decorative outlines; focus rings kept.
//   5. No page errors.
// Icons drawn with a CSS mask (chevrons, the wordmark) are coloured
// glyphs, not surfaces, so they are left out of the surface check; their
// colour is part of the text check instead.
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  — " + detail : ""}`); };
const short = v => { const s = typeof v === "string" ? v : JSON.stringify(v); return s.length > 400 ? s.slice(0, 397) + "…" : s; };

const DESKTOP = { width: 1440, height: 1000 };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const REF = "Vilhjálmur Alvar Þórarinsson";
// An observer (eftirlitsmaður) from the data, for the search suggestions
const OBSERVER = (() => {
  const counts = new Map();
  for (const file of ["games.json", "archive.json"]) {
    for (const g of JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")).games || []) {
      for (const o of g.officials || []) if (/eftirlit|observer/i.test(o.role || "") && o.name) counts.set(o.name, (counts.get(o.name) || 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
})();

// Runs in the page: dark surfaces (light theme), green anywhere, contrast
const SCAN = () => {
  const rgba = s => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = c => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const mix = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const greenish = c => c && c.a > 0.05 && c.g > 120 && c.g - c.r > 50 && c.g - c.b > 25;
  const blueSolid = c => c && c.b > 140 && c.b - c.r > 80;
  const sig = el => { const parts = []; for (let e = el; e && e !== document.body && parts.length < 3; e = e.parentElement) parts.unshift(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + [...e.classList].slice(0, 2).map(c => "." + c).join("")); return parts.join(" > "); };
  // on screen (or in the first three screens of a scrolled list), not
  // parked off-screen like the share card's render target
  const visible = el => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; if (r.bottom < 0 || r.top > innerHeight * 3 || r.right <= 0 || r.left >= innerWidth) return false; const cs = getComputedStyle(el); return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05; };
  const pageBg = rgba(getComputedStyle(document.body).backgroundColor) || { r: 0, g: 0, b: 0, a: 1 };
  const indicator = document.querySelector(".date-tab-active-indicator");
  const bgOf = el => {
    // the active date tab's text sits on the sliding indicator (a sibling)
    if (indicator && el.closest(".date-tab.active")) { const c = rgba(getComputedStyle(indicator).backgroundColor); if (c && c.a >= 0.99) return c; }
    const stack = [];
    for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break; } }
    let base = stack.length && stack[stack.length - 1].a >= 0.99 ? stack.pop() : pageBg;
    while (stack.length) base = mix(stack.pop(), base);
    return base;
  };
  // pictures and the football colours (cards, penalties, logos, standings
  // marks, substitution arrows) keep their own colours
  const SKIP = "img, svg, video, canvas, .event-card-icon, .yellow-card, .red-card, .penalty-ball, .penalty-spot, .card-icon, [class*=yellow], [class*=red-card], .st-mark, [class*=st-mark], .standings-position, [class*=logo], .sub-in, .sub-out, .sub-arrow";
  const masked = cs => (cs.maskImage && cs.maskImage !== "none") || (cs.webkitMaskImage && cs.webkitMaskImage !== "none");
  const out = { dark: [], contrast: [], green: [], texts: 0 };
  const light = document.documentElement.dataset.theme === "light";
  for (const el of document.querySelectorAll("body *")) {
    if (!visible(el) || el.matches(SKIP) || el.closest("svg") || el.closest(".substitution-in .sub-arrow")) continue;
    const cs = getComputedStyle(el);
    const bg = rgba(cs.backgroundColor);
    for (const [prop, val] of [["color", cs.color], ["bg", cs.backgroundColor], ["border", parseFloat(cs.borderTopWidth) ? cs.borderTopColor : ""], ["shadow", cs.boxShadow], ["bgimg", cs.backgroundImage], ["outline", cs.outlineStyle !== "none" ? cs.outlineColor : ""]]) {
      const found = String(val).match(/rgba?\([^)]+\)/g) || [];
      if (found.some(v => greenish(rgba(v)))) out.green.push(sig(el) + " :: " + prop + " " + String(val).slice(0, 60));
    }
    if (light && bg && bg.a > 0.5 && lum(bg) < 0.2 && !blueSolid(bg) && !masked(cs)) {
      const r = el.getBoundingClientRect();
      const scrim = cs.position === "fixed" && r.width >= innerWidth - 2 && bg.a < 0.9;
      if (!scrim) out.dark.push(sig(el) + " :: " + cs.backgroundColor);
    }
    const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    const glyph = masked(cs) && bg && bg.a > 0;
    if (hasText || glyph) {
      const fg = glyph ? bg : rgba(cs.color); if (!fg) continue;
      const back = glyph ? bgOf(el.parentElement) : bgOf(el);
      const shown = fg.a < 1 ? mix(fg, back) : fg;
      const big = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && Number(cs.fontWeight) >= 700);
      const need = glyph ? 3 : big ? 3 : 4.5;
      const c = ratio(shown, back);
      out.texts++;
      if (c < need) out.contrast.push(sig(el) + ` :: ${c.toFixed(2)} "${(el.textContent || "").trim().slice(0, 24)}"`);
    }
  }
  const uniq = a => { const m = new Map(); a.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return [...m].map(([k, v]) => (v > 1 ? `${v}× ` : "") + k); };
  return { dark: uniq(out.dark), contrast: uniq(out.contrast), green: uniq(out.green), texts: out.texts };
};

const profile = async p => { await p.evaluate(n => HomeNav.profile(n), REF); await p.waitForSelector(".rp-card .rp-season", { timeout: 20000 }); await p.waitForFunction(() => !document.querySelector(".rp-card.is-loading"), { timeout: 20000 }); await sleep(600); };
const search = async p => { await p.evaluate(n => HomeNav.search(n), REF); await p.waitForSelector(".fixture-card", { timeout: 20000 }); await sleep(1200); };

// Tölfræði: the latest season and competition with at least three
// ranked referees, then the first referee's row opened
const openRow = async p => {
  await sleep(1200);
  const ok = await p.evaluate(async () => {
    const pick = (id, value) => { const el = document.getElementById(id); el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); };
    for (const year of [...document.getElementById("statsYearSelect").options].map(o => o.value)) {
      pick("statsYearSelect", year); await new Promise(r => setTimeout(r, 400));
      for (const league of [...document.getElementById("statsLeagueSelect").options].map(o => o.value).filter(v => v && !v.startsWith("__"))) {
        pick("statsLeagueSelect", league); await new Promise(r => setTimeout(r, 500));
        const row = document.querySelector(".stats-row-button[data-name]");
        if (row && document.querySelectorAll(".stats-row").length >= 3) { row.click(); return true; }
      }
    }
    return false;
  });
  if (!ok) throw new Error("no referee row to open");
  await sleep(800);
};

const STATES = [
  { id: "Leikir", url: "index.html" },
  { id: "Hverjir dæma hvar? (search)", url: "index.html", act: search },
  { id: "name menu", url: "index.html", act: async p => { await search(p); const n = await p.$(".fixture-card [data-search-term]"); await n.evaluate(e => e.scrollIntoView({ block: "center" })); await n.click(); await p.waitForSelector("#official-menu:not([hidden])", { timeout: 5000 }); await sleep(300); } },
  { id: "Um vefinn", url: "index.html", act: async p => { await p.click("#aboutButton"); await sleep(500); } },
  // a search always has match cards, also between seasons
  { id: "Stöðutöflur", url: "index.html", act: async p => { await search(p); const ok = await p.evaluate(() => { const b = document.querySelector(".standings-trigger"); b?.click(); return Boolean(b); }); if (!ok) throw new Error("no standings trigger"); await sleep(2500); } },
  { id: "profile", url: "index.html", act: profile },
  { id: "Keppnir list", url: "index.html", act: async p => { await profile(p); await p.evaluate(() => document.querySelector(".rp-comp-row.is-clickable, .rp-comp-row").click()); await p.waitForSelector("#profileHistory:not([hidden])", { timeout: 5000 }); await sleep(500); } },
  { id: "Sjá alla leiki", url: "index.html", act: async p => { await profile(p); await p.evaluate(() => document.querySelector("[data-rp-all-matches]").click()); await p.waitForSelector("#profileHistory .sh-filter", { timeout: 5000 }); await sleep(500); } },
  { id: "Leikskýrsla", url: "index.html", act: async p => { await profile(p); await p.evaluate(() => document.querySelector(".rp-recent-match.is-link").click()); await p.waitForFunction(() => window.MatchReport?.isOpen?.(), { timeout: 10000 }); await sleep(1500); } },
  // Samanburður is offered on upcoming matches; between seasons there are
  // none, so the same button (vs-card.js's trigger) is made for two teams
  // of a real match
  { id: "Samanburður", url: "index.html", act: async p => {
      const made = await p.evaluate(() => {
        let b = document.querySelector(".vs-button");
        if (!b) {
          const g = allGames.filter(x => x.homeLogo && x.awayLogo).at(-1);
          if (!g) return false;
          b = Object.assign(document.createElement("button"), { type: "button", className: "vs-button vs-compare-button", textContent: "Samanburður" });
          Object.assign(b.dataset, { home: g.home, away: g.away, homeLogo: g.homeLogo, awayLogo: g.awayLogo, gender: g.gender || "", competition: g.competition || "" });
          document.querySelector("main, #games-container, body").appendChild(b);
        }
        b.click();
        return true;
      });
      if (!made) throw new Error("no Samanburður button");
      await sleep(2000);
      if (!(await p.evaluate(() => document.body.classList.contains("vs-card-open")))) throw new Error("Samanburður did not open");
    } },
  { id: "Tölfræði", url: "referee-stats.html", act: async () => sleep(1200) },
  { id: "Tölfræði – a referee's row", url: "referee-stats.html", act: async p => { await openRow(p); } },
  { id: "Tölfræði – Leikjasaga", url: "referee-stats.html", act: async p => { await openRow(p); if (!(await p.evaluate(() => { const b = document.querySelector(".stats-row.is-open [data-stats-history]"); b?.click(); return Boolean(b); }))) throw new Error("no Leikjasaga link"); await sleep(1500); if (!(await p.$("#statsHistoryTitle"))) throw new Error("Leikjasaga did not open"); } },
];

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new" });
  const errors = [];
  try {
    for (const theme of ["light", "dark"]) {
      for (const [vp, label] of [[DESKTOP, "desktop"], [PHONE, "phone"]]) {
        const found = { dark: [], green: [], contrast: [], failed: [], texts: 0 };
        for (const st of STATES) {
          const context = await browser.createBrowserContext();
          const page = await context.newPage();
          await page.setViewport(vp);
          // the opposite device preference: the remembered choice must win
          await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: theme === "light" ? "dark" : "light" }]);
          await page.evaluateOnNewDocument(t => localStorage.setItem("domarar.theme", t), theme);
          page.on("pageerror", e => errors.push(`${theme}/${label}/${st.id}: ${e.message}`));
          await page.setRequestInterception(true);
          page.on("request", r => (r.url().includes("cloudflareinsights") ? r.abort() : r.continue()));
          try {
            await page.goto(PREVIEW + st.url, { waitUntil: "networkidle0", timeout: 60000 });
            await sleep(600);
            if (st.act) await st.act(page);
            const attr = await page.evaluate(() => document.documentElement.dataset.theme);
            if (attr !== theme) found.failed.push(`${st.id}: theme ${attr}`);
            const r = await page.evaluate(SCAN);
            found.texts += r.texts;
            r.dark.forEach(x => found.dark.push(`${st.id}: ${x}`));
            r.green.forEach(x => found.green.push(`${st.id}: ${x}`));
            r.contrast.forEach(x => found.contrast.push(`${st.id}: ${x}`));
          } catch (e) { found.failed.push(`${st.id}: ${e.message}`); }
          await context.close();
        }
        const where = `${theme}, ${label}`;
        check(`(${where}) all ${STATES.length} pages and overlays open in the chosen theme, against the device preference`, found.failed.length === 0, short(found.failed));
        if (theme === "light") check(`(${where}) no dark surface anywhere – pages, cards, menus, overlays, Leikskýrsla, Samanburður, Tölfræði`, found.dark.length === 0, short(found.dark));
        check(`(${where}) no green outside the football meanings`, found.green.length === 0, short(found.green));
        check(`(${where}) every text and icon readable on its real background (${found.texts} checked)`, found.texts > 500 && found.contrast.length === 0, short(found.contrast));
      }
    }

    // Search suggestions (a light-mode bug: white names on the white
    // pop-up until hovered). Every kind – a referee, an observer, a team,
    // a competition – typed into the search field, in both themes on
    // desktop and phone: readable at rest without hovering, on hover, with
    // keyboard focus (and a visible focus ring); choosing one runs the
    // search and closes the list.
    for (const theme of ["light", "dark"]) {
      for (const [vp, label, touch] of [[DESKTOP, "desktop", false], [PHONE, "phone", true]]) {
        const context = await browser.createBrowserContext();
        const page = await context.newPage();
        await page.setViewport(vp);
        await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: theme === "light" ? "dark" : "light" }]);
        await page.evaluateOnNewDocument(t => localStorage.setItem("domarar.theme", t), theme);
        page.on("pageerror", e => errors.push(`${theme}/${label}/suggestions: ${e.message}`));
        await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" }); await sleep(500);
        const look = () => page.evaluate(() => {
          const rgba = s => { const m = String(s).match(/rgba?\(([^)]+)\)/); const p = m ? m[1].split(/[ ,/]+/).filter(Boolean).map(Number) : [0, 0, 0]; return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
          const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
          const lum = c => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
          const mix = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
          const pageBg = rgba(getComputedStyle(document.body).backgroundColor);
          const bgOf = el => { const st = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c.a > 0) { st.push(c); if (c.a >= 0.99) break; } } let b = st.length && st[st.length - 1].a >= 0.99 ? st.pop() : pageBg; while (st.length) b = mix(st.pop(), b); return b; };
          const probe = document.createElement("i"); probe.style.color = "var(--v3-text)"; document.body.append(probe);
          const token = getComputedStyle(probe).color; probe.remove();
          const list = document.getElementById("search-suggestions");
          return {
            open: Boolean(list) && !list.hidden,
            listBg: list ? getComputedStyle(list).backgroundColor : null,
            token,
            items: [...document.querySelectorAll(".search-suggestion")].map(b => {
              const cs = getComputedStyle(b), fg = rgba(cs.color), back = bgOf(b);
              const shown = fg.a < 1 ? mix(fg, back) : fg;
              const [x, y] = [lum(shown), lum(back)].sort((p, q) => q - p);
              return { text: b.textContent.trim(), color: cs.color, ratio: Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100,
                focused: document.activeElement === b, ring: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2, bg: cs.backgroundColor };
            }),
          };
        });
        const typeQuery = async q => {
          await page.click("#search-input", { clickCount: 3 });
          await page.keyboard.press("Backspace");
          await page.type("#search-input", q, { delay: 10 });
          await page.waitForFunction(() => document.querySelector(".search-suggestion"), { timeout: 5000 }).catch(() => {});
          await sleep(250);
        };
        const kinds = [["referee", REF.split(" ").slice(0, 2).join(" "), REF], ["observer", OBSERVER, OBSERVER], ["team", "Breiðabl", "Breiðablik"], ["competition", "Besta deild kar", null]];
        const rest = [], found = [];
        for (const [kind, query, want] of kinds) {
          await typeQuery(query);
          const r = await look();
          const hit = r.items.find(i => (want ? i.text === want : /Besta deild karla/.test(i.text)));
          found.push(`${kind}:${hit ? "yes" : "no"}`);
          if (!r.open || !hit) rest.push(`${kind} "${query}": list ${r.open ? "open" : "closed"}, ${r.items.map(i => i.text).slice(0, 3)}`);
          r.items.forEach(i => { if (i.ratio < 4.5 || i.color !== r.token) rest.push(`${kind}: "${i.text}" ${i.color} ${i.ratio}:1 (token ${r.token})`); });
          if (theme === "light" && r.listBg !== "rgb(255, 255, 255)") rest.push(`${kind}: list background ${r.listBg}`);
        }
        check(`search suggestions (${theme}, ${label}): referees, observers, teams and competitions readable at rest without hovering (primary text, ≥ 4.5:1${theme === "light" ? ", white pop-up" : ""})`,
          Boolean(OBSERVER) && rest.length === 0, short(rest.length ? rest : found));

        await typeQuery(REF.split(" ")[0]);
        const states = [];
        if (!touch) {
          const first = await page.$(".search-suggestion");
          await first.hover(); await sleep(200);
          const h = (await look()).items[0];
          states.push(["hover", h]);
          await page.mouse.move(0, vp.height - 1); await sleep(150);
        }
        // the keyboard path: from the field, Tab passes the × button and
        // (and on phones the filter and Staðan buttons) reaches the suggestions
        await page.focus("#search-input");
        let f = null;
        for (let i = 0; i < 5 && !f; i++) { await page.keyboard.press("Tab"); await sleep(150); f = (await look()).items.find(x => x.focused) || null; }
        states.push(["keyboard focus", f]);
        const bad = states.filter(([, s]) => !s || s.ratio < 4.5 || (s === f && !s.ring));
        check(`search suggestions (${theme}, ${label}): ${touch ? "" : "hover and "}keyboard focus readable (≥ 4.5:1), focus ring visible`, states.length === (touch ? 1 : 2) && bad.length === 0, short(states));

        const chosen = await page.$eval(".search-suggestion", b => b.textContent.trim());
        if (touch) await (await page.$(".search-suggestion")).tap(); else await page.click(".search-suggestion");
        await sleep(1200);
        const after = await page.evaluate(() => ({ value: document.getElementById("search-input").value.trim(), open: !document.getElementById("search-suggestions").hidden, cards: document.querySelectorAll(".fixture-card").length }));
        check(`search suggestions (${theme}, ${label}): choosing one runs that search and closes the list`, after.value === chosen && !after.open && after.cards > 0, short({ chosen, after }));
        await context.close();
      }
    }

    // Light palette, selected states and outlines, both themes
    for (const theme of ["light", "dark"]) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport(DESKTOP);
      await page.evaluateOnNewDocument(t => localStorage.setItem("domarar.theme", t), theme);
      page.on("pageerror", e => errors.push(`${theme}/palette: ${e.message}`));
      await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" }); await sleep(600);
      await search(page);
      const home = await page.evaluate(() => {
        const cs = s => { const e = document.querySelector(s); return e ? getComputedStyle(e) : null; };
        const card = cs(".fixture-card");
        return { html: getComputedStyle(document.documentElement).backgroundColor, body: getComputedStyle(document.body).backgroundColor, header: cs(".site-header").backgroundColor, card: card?.backgroundColor, cardBorder: card ? [card.borderTopWidth, card.borderTopStyle] : null, cardImage: card?.backgroundImage };
      });
      if (theme === "light") {
        check("(light) palette: white header (#FFFFFF), #F0F2F5 page behind, white match cards – not all white",
          home.header === "rgb(255, 255, 255)" && home.body === "rgb(240, 242, 245)" && home.html === "rgb(240, 242, 245)" && home.card === "rgb(255, 255, 255)", short(home));
      }
      check(`(${theme}) match cards: no decorative outline, no gradient`, home.cardBorder && (home.cardBorder[0] === "0px" || home.cardBorder[1] === "none") && home.cardImage === "none", short(home));
      // 3.3 polish: the text scale, the selected main tab, flat logos and
      // sharper inactive day tabs
      const polish = await page.evaluate(() => {
        const probe = v => { const i = document.createElement("i"); i.style.color = `var(${v})`; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
        const active = document.querySelector(".site-nav .site-nav-link.active");
        const acs = active && getComputedStyle(active);
        const accent = (() => { const i = document.createElement("i"); i.style.background = "var(--v3-accent-solid)"; document.body.append(i); const c = getComputedStyle(i).backgroundColor; i.remove(); return c; })();
        const logos = [...document.querySelectorAll("img")].filter(i => /logo/i.test(i.className + " " + (i.parentElement?.className || "") + " " + i.getAttribute("src")) && i.getBoundingClientRect().width > 0)
          .map(i => { const c = getComputedStyle(i); const p = getComputedStyle(i.parentElement); return { src: (i.getAttribute("src") || "").slice(-28), filter: c.filter, shadow: c.boxShadow, parentShadow: p.boxShadow, parentFilter: p.filter }; });
        const inactive = [...document.querySelectorAll(".date-tab:not(.active)")].map(t => ({ strong: getComputedStyle(t.querySelector("strong")).fontWeight, strongColor: getComputedStyle(t.querySelector("strong")).color, span: getComputedStyle(t.querySelector("span")).color }));
        return { text: [probe("--v3-text"), probe("--v3-text-2"), probe("--v3-text-3")], nav: active ? { bg: acs.backgroundColor, image: acs.backgroundImage, color: acs.color, shadow: acs.boxShadow } : null, accent, logos, inactive };
      });
      if (theme === "light") {
        check("(light) text scale: primary #111827, secondary #374151, muted #4B5563",
          polish.text.join() === ["rgb(17, 24, 39)", "rgb(55, 65, 81)", "rgb(75, 85, 99)"].join(), short(polish.text));
        const shadowed = polish.logos.filter(l => l.filter !== "none" || l.shadow !== "none" || /rgba?\(/.test(l.parentShadow) || l.parentFilter !== "none");
        check(`(light) team logos sit flat – no shadow or drop-shadow on any logo (${polish.logos.length} logos)`, polish.logos.length > 4 && shadowed.length === 0, short(shadowed));
        check("(light) inactive day tabs sharper: bold day name in the primary colour, date in the secondary colour",
          polish.inactive.length >= 2 && polish.inactive.every(t => Number(t.strong) >= 700 && t.strongColor === polish.text[0] && t.span === polish.text[1]), short(polish.inactive));
      } else {
        check("(dark) text colours kept (#f3f5f6, #c3cad0, #949da5)", polish.text.join() === ["rgb(243, 245, 246)", "rgb(195, 202, 208)", "rgb(148, 157, 165)"].join(), short(polish.text));
        const strong = polish.logos.filter(l => /drop-shadow\([^)]*\b([4-9]|\d{2,})px/.test(l.filter));
        check(`(dark) team logo shadows reduced – no drop-shadow blur of 4px or more (${polish.logos.length} logos)`, polish.logos.length > 4 && strong.length === 0, short(strong));
      }
      check(`(${theme}) the selected main navigation tab in solid KSÍ blue with white text – no gradient or glow`,
        polish.nav && polish.nav.bg === polish.accent && polish.nav.image === "none" && polish.nav.color === "rgb(255, 255, 255)" && polish.nav.shadow === "none", short(polish.nav));
      await profile(page);
      const prof = await page.evaluate(() => {
        const cs = s => { const e = document.querySelector(s); return e ? getComputedStyle(e) : null; };
        const outline = s => [...document.querySelectorAll(s)].filter(e => { const c = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some(side => parseFloat(c[`border${side}Width`]) > 0 && c[`border${side}Style`] !== "none" && !/rgba\(0, 0, 0, 0\)|transparent/.test(c[`border${side}Color`])); }).map(e => e.className).slice(0, 4);
        const pill = cs(".rp-season.is-active");
        return { pill: [pill.backgroundColor, pill.backgroundImage, pill.boxShadow, pill.color],
          outlines: outline(".rp-card, .rp-section, .rp-stat, .rp-event, .rp-comp-row, .rp-recent-match, .rp-fact, .rp-recent-all") };
      });
      const [bg, image, shadow, color] = prof.pill;
      const [r, g, b] = (bg.match(/\d+/g) || []).map(Number);
      check(`(${theme}) the selected season pill solid KSÍ blue with white text – no glow, no gradient`, b > 150 && b - r > 80 && image === "none" && shadow === "none" && color === "rgb(255, 255, 255)", short(prof.pill));
      check(`(${theme}) profile cards and stat boxes without decorative outlines`, prof.outlines.length === 0, short(prof.outlines));
      // focus indicators kept
      await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await sleep(150);
      const focus = await page.evaluate(() => { const e = document.activeElement; const c = getComputedStyle(e); return { el: e.className, outline: c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0, shadow: c.boxShadow !== "none" }; });
      check(`(${theme}) keyboard focus still shows a visible indicator`, focus.outline || focus.shadow, short(focus));
      // Tölfræði: the appearance bars – blue on a grey track
      await page.goto(PREVIEW + "referee-stats.html", { waitUntil: "networkidle0" });
      await openRow(page);
      const bars = await page.evaluate(() => {
        const rgb = s => (s.match(/[\d.]+/g) || []).map(Number);
        const mix = (top, under) => { const a = top[3] ?? 1; return [0, 1, 2].map(i => top[i] * a + under[i] * (1 - a)); };
        const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
        const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
        const track = document.querySelector(".stats-appearance-bar:not(.is-leader)");
        if (!track) return null;
        const t = rgb(getComputedStyle(track).backgroundColor), f = rgb(getComputedStyle(track.querySelector("i")).backgroundColor);
        const shown = mix(f, t);
        const [x, y] = [lum(shown), lum(t)].sort((a, b) => b - a);
        const grey = c => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) <= 16; // neutral (the dark theme's grey is slightly cool)
        const blue = c => c[2] > 150 && c[2] - c[0] > 80 && c[2] - c[1] > 40;
        const leader = document.querySelector(".stats-appearance-bar.is-leader i");
        return { track: t, fill: f, ratio: Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100, greyTrack: grey(t), blueFill: blue(f), blueLeader: leader ? blue(rgb(getComputedStyle(leader).backgroundColor)) : false };
      });
      check(`(${theme}) Tölfræði: every appearance bar blue (leaders full, the rest a lighter tint) on a neutral grey track, standing out from it (≥ 1.4:1)`, bars && bars.ratio >= 1.4 && bars.greyTrack && bars.blueFill && bars.blueLeader, short(bars));
      await context.close();
    }

    check("no page errors", errors.length === 0, short(errors));
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
