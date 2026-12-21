// Dómarar 3.6 (real data unless stated):
//   about    Um Dómarar follows the active theme on both pages: background,
//            text, × and scrollbar; through theme changes while it is open,
//            reloads and repeated opening and closing; desktop and phone.
//   season   Hverjir dæma hvar?: a new season keeps the competition and the
//            role where the season has them (4. deild karla 2024 → 2025 stays
//            on 4. deild karla), Allar keppnir and its role too; otherwise the
//            first competition / Dómari as before; desktop and phone.
//   cards    Fróðleikur – Spjaldamesti leikurinn: the person's actual role on
//            every record match; a second record "… sem dómari" (main-referee
//            matches) only when lower than the overall one; never centre
//            referee → the overall record only; independent recount (every
//            season and Öll), ties and Leikskýrsla links kept.
//   crew     Dómarateymi on every Leikjasaga match (stats page, profile
//            lists) and in Leikskýrsla: equal to the archive officials, in
//            role order, collapsed, no requests, compact on phones, readable
//            in both themes; a name opens that profile and back returns.
//   ui       desktop search in the header (wordmark | search | links, links
//            where the stats page has them; widens while typing), day tabs
//            at the top; phones/tablets unchanged; no day count; no ranking
//            subtitles; "Aðstoðardómarar" never clipped; card colours;
//            Dómarar dagsins contrast; thin lines removed; Um Dómarar has
//            the same wording on both main pages.
//   global   (owner's review) the header search on Hverjir dæma hvar?
//            and over Stöðutöflur: same place, fixed width, links always
//            visible, suggestions in a dropdown, results on Leikir, no
//            match data fetched before typing; phones/tablets unchanged.
//   teams    "Fullorðnir Karlar/Konur" left out where team names are
//            shown (search, suggestions, Stöðutöflur, profile, Leikjasaga,
//            Leikskýrsla); no distinct teams merged; data untouched.
//   tiles    Gul / leik and Rauð / leik: light on Víti / leik's neutral
//            background, dark unchanged, icons keep their colours.
//   (cards also checks the tie order: Dómari matches first, then newest.)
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
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const KEY = "domarar.theme";
const ONLY = (process.env.V36_ONLY || "").split(",").filter(Boolean);
const wanted = section => !ONLY.length || ONLY.includes(section);

// ---- colour helpers ----
const rgb = s => (String(s).match(/[\d.]+/g) || []).slice(0, 4).map(Number);
const lum = s => { const [r, g, b] = rgb(s).map(v => v / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const isLight = s => lum(s) > 0.6;
const isDark = s => lum(s) < 0.05;

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new" });
  const errors = [];

  // A clean browser profile per page; theme = remembered choice or null (device)
  async function open(viewport, url, { theme = null, scheme = "dark" } = {}) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport(viewport);
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
    page.on("pageerror", e => errors.push(`${url}: ${e.message}`));
    // Only the first visit: later reloads keep whatever the page remembered
    if (theme) await page.evaluateOnNewDocument((k, t) => { try { if (!localStorage.getItem(k)) localStorage.setItem(k, t); } catch (e) {} }, KEY, theme);
    await page.goto(PREVIEW + url, { waitUntil: "networkidle0", timeout: 120000 });
    return { page, close: () => context.close() };
  }

  // ===================================================================
  // about – Um Dómarar
  // ===================================================================
  if (wanted("about")) {
    // Everything the modal paints, as the browser computes it
    const aboutLook = page => page.evaluate(() => {
      const card = document.querySelector(".about-card");
      const cs = getComputedStyle(card);
      const close = getComputedStyle(document.querySelector(".about-close"));
      const texts = [...card.querySelectorAll("h2, p, strong")].map(el => getComputedStyle(el).color);
      return {
        theme: document.documentElement.dataset.theme,
        open: document.querySelector(".about-overlay").classList.contains("open"),
        bg: cs.backgroundColor, image: cs.backgroundImage, border: cs.borderTopWidth,
        color: cs.color, texts, close: close.color,
        scrollbar: cs.scrollbarColor, thumb: getComputedStyle(card, "::-webkit-scrollbar-thumb").backgroundColor,
        meta: document.querySelector(".about-meta")?.textContent.trim() || null,
        year: (card.textContent.match(/tímabilinu\s+(\d{4})/) || [])[1] || null,
      };
    });
    const toggleOpen = async page => {
      await page.click("#aboutButton");
      await page.waitForFunction(() => document.querySelector(".about-overlay.open") && getComputedStyle(document.querySelector(".about-overlay")).opacity === "1", { timeout: 5000 });
    };
    const closeIt = async (page, how) => {
      if (how === "x") await page.click("#aboutClose");
      else if (how === "esc") await page.keyboard.press("Escape");
      else await page.mouse.click(5, 5);
      await page.waitForFunction(() => !document.querySelector(".about-overlay.open") && getComputedStyle(document.querySelector(".about-overlay")).visibility === "hidden", { timeout: 5000 });
    };
    const followsTheme = (look, theme) => {
      const surfaceOk = theme === "light" ? isLight(look.bg) : isDark(look.bg) || lum(look.bg) < 0.03;
      const minText = Math.min(...look.texts.map(c => contrast(c, look.bg)));
      const thumbOk = theme === "light" ? lum(look.thumb) > 0.5 : lum(look.thumb) < 0.1;
      return {
        ok: look.open && look.theme === theme && look.image === "none" && look.border === "0px" && surfaceOk && minText >= 4.5 && contrast(look.close, look.bg) >= 4.5 && thumbOk && /^rgb/.test(look.scrollbar.split(" ")[0] || "") ,
        detail: { ...look, minText: minText.toFixed(2), closeContrast: contrast(look.close, look.bg).toFixed(2) },
      };
    };

    for (const [pageName, url] of [["Leikir", "index.html"], ["Hverjir dæma hvar?", "referee-stats.html"]]) {
      for (const [vpName, vp] of [["desktop", DESKTOP], ["phone", PHONE]]) {
        for (const theme of ["light", "dark"]) {
          // The device prefers the other theme: the remembered choice must win
          const { page, close } = await open(vp, url, { theme, scheme: theme === "light" ? "dark" : "light" });
          await toggleOpen(page);
          let r = followsTheme(await aboutLook(page), theme);
          check(`about (${pageName}, ${vpName}, ${theme}): background, text, × and scrollbar follow the theme`, r.ok, short(r.detail));

          // Switch the theme while it is open (the header toggle is under the
          // backdrop, so the same function the toggle calls is used)
          const other = theme === "light" ? "dark" : "light";
          await page.evaluate(t => { document.documentElement.dataset.theme = t; try { localStorage.setItem("domarar.theme", t); } catch (e) {} }, other);
          await sleep(300);
          r = followsTheme(await aboutLook(page), other);
          check(`about (${pageName}, ${vpName}, ${theme} → ${other} while open): follows at once`, r.ok, short(r.detail));

          // Repeated opening and closing (×, Escape, backdrop), then a reload
          let stable = true; const seen = [];
          for (const how of ["x", "esc", "backdrop", "x", "esc"]) {
            await closeIt(page, how);
            await toggleOpen(page);
            const look = await aboutLook(page); seen.push(look.bg);
            stable = stable && followsTheme(look, other).ok;
          }
          check(`about (${pageName}, ${vpName}): five more open / close rounds (×, Escape, backdrop) keep the ${other} theme`, stable, short(seen));
          await closeIt(page, "esc");
          await page.reload({ waitUntil: "networkidle0" });
          await toggleOpen(page);
          r = followsTheme(await aboutLook(page), other);
          check(`about (${pageName}, ${vpName}): after a reload the remembered ${other} theme is used`, r.ok, short(r.detail));
          await close();
        }
      }
    }

    // Device preference only (nothing remembered), both pages
    for (const scheme of ["light", "dark"]) {
      for (const url of ["index.html", "referee-stats.html"]) {
        const { page, close } = await open(DESKTOP, url, { scheme });
        await toggleOpen(page);
        const r = followsTheme(await aboutLook(page), scheme);
        check(`about (${url}, nothing remembered, device ${scheme}): follows the device`, r.ok, short(r.detail));
        await close();
      }
    }

    // Content facts: data from 2022 on both pages, version 3.6 on Leikir
    {
      const { page, close } = await open(DESKTOP, "index.html", { theme: "light" });
      const a = await aboutLook(page);
      const { page: p2, close: c2 } = await open(DESKTOP, "referee-stats.html", { theme: "light" });
      const b = await aboutLook(p2);
      check("about: both pages say the data starts with the 2022 season; Leikir shows Útgáfa 3.6", a.year === "2022" && b.year === "2022" && a.meta === "Dómarar · Útgáfa 3.6", short({ leikir: [a.year, a.meta], stats: b.year }));
      await close(); await c2();
    }
  }

  // ===================================================================
  // season – Hverjir dæma hvar? keeps competition and role
  // ===================================================================
  if (wanted("season")) {
    const STATS = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "referee-stats.json"), "utf8"));
    const YEARS = Object.keys(STATS.seasons).sort();
    const ROLES = ["referees", "assistants", "fourthOfficials", "topTen"];
    const leagueOf = (year, name) => (STATS.seasons[year] || []).find(l => l.name === name);
    // What the page should show after moving from (from, league, role) to `to`
    const expected = (to, league, role) => {
      if (league === "__all_competitions__") return { league, role };
      const target = leagueOf(to, league);
      if (!target) return { league: STATS.seasons[to][0].name, role };
      return { league, role: role === "topTen" || (target[role] || []).length ? role : "referees" };
    };
    const view = page => page.evaluate(() => ({
      year: document.getElementById("statsYearSelect").value,
      league: document.getElementById("statsLeagueSelect").value,
      role: document.querySelector("#statsRoleTabs .is-active")?.dataset.role || null,
      rail: document.querySelector(".stats-rail-item.is-active .stats-rail-name")?.textContent.trim() || null,
      title: document.getElementById("statsRankingTitle").textContent.replace(/\s+/g, " ").trim(),
      rows: document.querySelectorAll("#statsRanking .stats-row").length,
      url: location.search,
    }));
    const settle = page => page.waitForFunction(() => !/Sæki/.test(document.getElementById("statsRanking").textContent), { timeout: 60000 });
    const choose = async (page, { year, league, role }) => {
      if (year) { await page.select("#statsYearSelect", year); await settle(page); }
      if (league) { await page.select("#statsLeagueSelect", league); await settle(page); }
      if (role) { await page.evaluate(r => document.querySelector(`#statsRoleTabs [data-role="${r}"]`).click(), role); await settle(page); }
    };

    for (const [vpName, vp] of [["desktop", DESKTOP], ["phone", PHONE]]) {
      const { page, close } = await open(vp, "referee-stats.html");
      await settle(page);

      // The owner's example, both directions
      await choose(page, { year: "2024", league: "4. deild karla", role: "referees" });
      await choose(page, { year: "2025" });
      let v = await view(page);
      check(`season (${vpName}): 4. deild karla 2024 → 2025 stays on 4. deild karla (Dómari)`,
        v.year === "2025" && v.league === "4. deild karla" && v.role === "referees" && /^4\. deild karla/.test(v.title) && v.rows > 0 && /keppni=4\.\+deild\+karla/.test(v.url) && (vpName === "phone" || v.rail === "4. deild karla"), short(v));
      await choose(page, { year: "2024" });
      v = await view(page);
      check(`season (${vpName}): and back to 2024, still 4. deild karla`, v.year === "2024" && v.league === "4. deild karla" && /^4\. deild karla/.test(v.title), short(v));

      // Every competition and role from the newest season, moved to every other season
      const newest = YEARS[YEARS.length - 1];
      let total = 0; const wrong = [];
      for (const league of STATS.seasons[newest].map(l => l.name)) {
        for (const role of ROLES) {
          await choose(page, { year: newest, league, role });
          for (const to of YEARS.filter(y => y !== newest)) {
            await choose(page, { year: to });
            v = await view(page);
            const e = expected(to, league, role);
            total++;
            if (v.year !== to || v.league !== e.league || v.role !== e.role) wrong.push({ league, role, to, got: [v.league, v.role], want: [e.league, e.role] });
            await choose(page, { year: newest });
            // Moving back keeps the view where the newest season has it
            const back = await view(page);
            const eb = expected(newest, e.league, e.role);
            if (back.league !== eb.league || back.role !== eb.role) wrong.push({ league, role, back: [back.league, back.role], want: [eb.league, eb.role] });
            await choose(page, { league, role });
          }
        }
      }
      check(`season (${vpName}): every competition × role of ${newest} moved to every other season and back keeps competition and role where available (${total} moves)`, wrong.length === 0 && total > 50, short(wrong.slice(0, 4)));

      // Allar keppnir and its roles
      const allWrong = [];
      for (const role of ROLES) {
        await choose(page, { year: newest, league: "__all_competitions__", role });
        await choose(page, { year: YEARS[0] });
        v = await view(page);
        if (v.league !== "__all_competitions__" || v.role !== role || !/^Allar keppnir/.test(v.title) || !/keppni=allar/.test(v.url)) allWrong.push({ role, v });
      }
      check(`season (${vpName}): Allar keppnir keeps Allar keppnir and its role (Dómari, AD, Fjórði, TOPP 20)`, allWrong.length === 0, short(allWrong));

      // Leaving Allar keppnir afterwards still returns to the competition role used before
      await choose(page, { year: newest, league: "Besta deild karla", role: "assistants" });
      await choose(page, { league: "__all_competitions__" });
      await choose(page, { year: YEARS[0] });
      await choose(page, { league: "Besta deild karla" });
      v = await view(page);
      check(`season (${vpName}): Allar keppnir across a season change, then a competition: the earlier competition role (AD) returns`, v.league === "Besta deild karla" && v.role === "assistants", short(v));

      // A reload keeps the season, competition and role (URL)
      await choose(page, { year: "2023", league: "3. deild karla", role: "assistants" });
      await page.reload({ waitUntil: "networkidle0" }); await settle(page);
      v = await view(page);
      check(`season (${vpName}): reload keeps 2023 / 3. deild karla / AD`, v.year === "2023" && v.league === "3. deild karla" && v.role === "assistants", short(v));
      await close();
    }

    // Synthetic: a competition the next season does not have falls back to the
    // first competition, the role kept (the data has every league in every
    // season, so one is removed in the browser only)
    {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport(DESKTOP);
      page.on("pageerror", e => errors.push(e.message));
      await page.setRequestInterception(true);
      page.on("request", req => {
        if (/\/data\/referee-stats\.json/.test(req.url())) {
          const copy = JSON.parse(JSON.stringify(STATS));
          copy.seasons["2025"] = copy.seasons["2025"].filter(l => l.name !== "4. deild karla");
          return req.respond({ status: 200, contentType: "application/json", body: JSON.stringify(copy) });
        }
        req.continue();
      });
      await page.goto(PREVIEW + "referee-stats.html", { waitUntil: "networkidle0" });
      await settle(page);
      await choose(page, { year: "2024", league: "4. deild karla", role: "assistants" });
      await choose(page, { year: "2025" });
      const v = await view(page);
      check("season (synthetic): a competition missing from the new season falls back to its first competition, the role (AD) kept", v.year === "2025" && v.league === STATS.seasons["2025"][0].name && v.role === "assistants", short(v));
      await context.close();
    }
  }

  // ===================================================================
  // cards – Spjaldamesti leikurinn (overall and as main referee)
  // ===================================================================
  if (wanted("cards")) {
    const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
    const STAT = ARCHIVE.filter(countsInStatistics).filter(g => g.status === "PLAYED");
    const seasonOf = g => (/^20\d{2}$/.test(String(g.season || "")) ? String(g.season) : String(g.date).slice(0, 4));
    const REPORT_DIR = path.join(DATA_DIR, "match-reports");
    const reportCache = new Map();
    const report = id => {
      id = String(id);
      if (!reportCache.has(id)) { const f = path.join(REPORT_DIR, `${id}.json`); reportCache.set(id, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null); }
      return reportCache.get(id);
    };
    const lc = v => String(v || "").replace(/\s+/g, " ").trim().toLowerCase();
    const SHORT = { "dómari": "Dómari", "referee": "Dómari", "aðstoðardómari 1": "AD1", "assistant referee 1": "AD1", "aðstoðardómari 2": "AD2", "assistant referee 2": "AD2", "fjórði dómari": "4. dómari", "fourth official": "4. dómari", "vara aðstoðardómari": "Vara AD", "reserve assistant referee": "Vara AD" };
    const CARD = new Set(["YELLOW", "SECOND_YELLOW", "RED", "EXPULSION"]);
    // Independent recount: { overall, centre } records, each { value, ids, roles: id → label }
    const expected = (name, season) => {
      const items = [];
      const seen = new Set();
      for (const g of STAT) {
        if (season !== "all" && seasonOf(g) !== season) continue;
        if (seen.has(String(g.id))) continue;
        const mine = (g.officials || []).filter(o => o.name === name && SHORT[lc(o.role)]);
        if (!mine.length) continue;
        seen.add(String(g.id));
        const r = report(g.id); if (!r) continue;
        items.push({ id: String(g.id), date: String(g.date), value: (r.events || []).filter(e => CARD.has(e.eventType?.fcdName)).length, centre: mine.some(o => SHORT[lc(o.role)] === "Dómari"), role: [...new Set(mine.map(o => SHORT[lc(o.role)]))].join(" · ") });
      }
      const record = list => {
        if (list.length < 2) return null;
        const best = Math.max(...list.map(i => i.value)); if (best <= 0) return null;
        const tied = list.filter(i => i.value === best);
        return { value: best, ids: tied.map(i => i.id).sort(), roles: Object.fromEntries(tied.map(i => [i.id, i.role])), info: Object.fromEntries(tied.map(i => [i.id, { centre: i.centre ? 1 : 0, date: i.date }])) };
      };
      return { overall: record(items), centre: record(items.filter(i => i.centre)) };
    };
    // People for each case, chosen from the data (all seasons)
    const people = new Map();
    for (const g of STAT) for (const o of g.officials || []) if (SHORT[lc(o.role)]) people.set(o.name, (people.get(o.name) || 0) + 1);
    const byCount = [...people].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 120);
    const cases = { higher: [], equal: [], never: [] };
    for (const n of byCount) {
      const e = expected(n, "all");
      if (!e.overall) continue;
      if (!e.centre) { if (!STAT.some(g => g.officials.some(o => o.name === n && SHORT[lc(o.role)] === "Dómari"))) cases.never.push(n); }
      else if (e.centre.value < e.overall.value) cases.higher.push(n);
      else cases.equal.push(n);
    }
    const chosen = [...new Set([...cases.higher.slice(0, 3), ...cases.equal.slice(0, 2), ...cases.never.slice(0, 2), "Nour Natan Ninir", "Gunnar Oddur Hafliðason"])].filter(n => people.has(n));

    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport(DESKTOP);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", req => /\/data\/games\.json/.test(req.url())
      ? req.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ updatedAt: new Date().toISOString(), games: [] }) })
      : req.continue());
    await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    await page.waitForFunction(() => typeof renderRefereeProfileV2 === "function");
    const openProfile = async (name, season) => {
      await page.evaluate((n, s) => renderRefereeProfileV2(n, s), name, season);
      await page.waitForFunction(s => document.querySelector(`.rp-season.is-active[data-profile-season="${s}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 60000 }, season);
      await sleep(120);
    };
    const read = () => page.evaluate(() => {
      const one = kind => {
        const f = document.querySelector(`.rp-fact[data-fact="${kind}"]`); if (!f) return null;
        const buttons = [...f.querySelectorAll("[data-fact-report]")];
        return {
          label: f.querySelector(".rp-fact-label").textContent.trim(),
          count: f.querySelector(".rp-fact-count").textContent.trim(),
          ids: buttons.map(b => b.dataset.factReport).sort(),
          order: buttons.map(b => b.dataset.factReport),
          roles: Object.fromEntries(buttons.map(b => [b.dataset.factReport, b.querySelector(".rp-fact-role")?.textContent.trim() || null])),
          aria: buttons.every(b => /Leikskýrsla: .+, \d+\. .+ \d{4}, .+/.test(b.getAttribute("aria-label"))),
          more: f.querySelector(".rp-fact-more")?.textContent.replace(/\s+/g, " ").trim() || null,
        };
      };
      const labels = [...document.querySelectorAll(".rp-fact-label")].map(l => l.textContent.trim());
      return { overall: one("cards"), centre: one("cards-centre"), labels };
    });
    const unit = n => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "spjald" : "spjöld"}`;
    const same = (got, want, label) => {
      const bad = [];
      if (!want) { if (got) bad.push(`${label} shown, expected none`); return bad; }
      if (!got) return [`${label} missing`];
      if (got.count !== unit(want.value)) bad.push(`${label} value ${got.count} ≠ ${want.value}`);
      if (got.ids.join() !== want.ids.join()) bad.push(`${label} matches ${got.ids} ≠ ${want.ids}`);
      for (const id of want.ids) if (got.roles[id] !== want.roles[id]) bad.push(`${label} ${id} role ${got.roles[id]} ≠ ${want.roles[id]}`);
      if (!got.aria) bad.push(`${label} aria-label without role`);
      if (want.ids.length > 1 && got.more !== `Jafnt í ${want.ids.length} leikjum`) bad.push(`${label} tie text ${got.more}`);
      // 3.6 (owner's review): tied matches – main referee first, then newest first
      const keys = got.order.map(id => want.info[id]);
      for (let i = 1; i < keys.length; i++) {
        const [a, b] = [keys[i - 1], keys[i]];
        if (!a || !b) continue;
        if (a.centre < b.centre || (a.centre === b.centre && a.date < b.date)) bad.push(`${label} order ${got.order}`);
      }
      if (label.endsWith("overall") && keys.length > 1 && keys.some(k => k.centre) && keys.some(k => !k.centre)) {
        mixedTies++;
        const newest = [...keys].sort((x, y) => (y.date > x.date ? 1 : -1))[0];
        if (!newest.centre) mixedTiesNewestOther++;
      }
      return bad;
    };

    let mixedTies = 0, mixedTiesNewestOther = 0;
    const bad = []; const seenCase = { both: 0, single: 0, neverCentre: 0, centreRoleOnly: 0, otherRole: 0 }; let views = 0;
    for (const name of chosen) {
      const seasons = [...new Set(STAT.filter(g => g.officials.some(o => o.name === name)).map(seasonOf))].sort().reverse();
      for (const season of [...seasons, "all"]) {
        await openProfile(name, season);
        const got = await read(); const want = expected(name, season); views++;
        const where = `${name} ${season}`;
        bad.push(...same(got.overall, want.overall, `${where} overall`).map(String));
        const showCentre = want.overall && want.centre && want.centre.value < want.overall.value;
        bad.push(...same(got.centre, showCentre ? want.centre : null, `${where} centre`));
        if (got.centre && got.centre.label !== "Spjaldamesti leikurinn sem dómari") bad.push(`${where} centre label ${got.centre.label}`);
        if (got.centre && Object.values(got.centre.roles).some(r => !/Dómari/.test(r || ""))) bad.push(`${where} centre record lists a non-referee match`);
        // Order: the centre record directly after the overall one
        const i = got.labels.indexOf("Spjaldamesti leikurinn");
        if (got.centre && got.labels[i + 1] !== "Spjaldamesti leikurinn sem dómari") bad.push(`${where} order ${got.labels}`);
        if (showCentre) seenCase.both++; else if (want.overall) seenCase.single++;
        if (want.overall && !want.centre) seenCase.neverCentre++;
        if (got.overall) for (const r of Object.values(got.overall.roles)) { if (r === "Dómari") seenCase.centreRoleOnly++; else seenCase.otherRole++; }
      }
    }
    check(`cards: both records equal an independent recount – value, tied matches, each match's role (${chosen.length} people, ${views} views: every season and Öll)`, bad.length === 0 && views >= 20, short(bad.slice(0, 5)));
    check("cards: all three cases occur – overall higher (both shown), equal or no centre record (one shown), never centre referee", seenCase.both > 0 && seenCase.single > 0 && seenCase.neverCentre > 0 && cases.higher.length && cases.equal.length && cases.never.length, short({ seenCase, cases: { higher: cases.higher.slice(0, 3), equal: cases.equal.slice(0, 3), never: cases.never.slice(0, 3) } }));
    check("cards: the role is shown on record matches in every role (Dómari and others)", seenCase.centreRoleOnly > 0 && seenCase.otherRole > 0, short(seenCase));
    check(`cards: tied records with Dómari and other roles occur (${mixedTies}, ${mixedTiesNewestOther} where a newer match was in another role) – Dómari matches listed first (order checked in the recount above)`, mixedTies > 0, short({ mixedTies, mixedTiesNewestOther }));

    // Nour Natan Ninir, Öll tímabil: the owner-visible example
    await openProfile("Nour Natan Ninir", "all");
    const nour = await read();
    check("cards: Nour Natan Ninir, Öll tímabil – 14 spjöld as AD1 and, separately, 6 spjöld sem dómari (5 tied matches)", nour.overall?.count === "14 spjöld" && Object.values(nour.overall.roles).includes("AD1") && nour.centre?.count === "6 spjöld" && nour.centre.ids.length === 5, short(nour));
    await openProfile("Gunnar Oddur Hafliðason", "all");
    const gunnar = await read();
    check("cards: Gunnar Oddur Hafliðason, Öll tímabil – one record (as Dómari), no duplicate", gunnar.overall && !gunnar.centre && Object.values(gunnar.overall.roles).every(r => r === "Dómari"), short(gunnar));

    // Leikskýrsla from the centre record (hit-tested) and back to the profile
    await openProfile("Nour Natan Ninir", "all");
    const target = await page.evaluate(() => { const b = document.querySelector('.rp-fact[data-fact="cards-centre"] .rp-fact-main[data-fact-report]'); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { id: b.dataset.factReport, x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(target.x, target.y);
    await page.waitForFunction(() => { const o = document.getElementById("match-report-overlay"); return o && !o.hidden && document.getElementById("match-report-content").children.length; }, { timeout: 20000 }).catch(() => {});
    const opened = await page.evaluate(id => document.getElementById("match-report-overlay")?.dataset.matchId === id && !document.getElementById("match-report-overlay").hidden, target.id);
    await page.keyboard.press("Escape"); await sleep(400);
    const back = await page.evaluate(() => document.getElementById("match-report-overlay").hidden && Boolean(document.querySelector('.referee-profile-overlay-v2 .rp-fact[data-fact="cards-centre"]')));
    check("cards: a match in Spjaldamesti leikurinn sem dómari opens Leikskýrsla, Escape returns to the profile", opened && back, short({ target, opened, back }));
    await context.close();
  }

  // ===================================================================
  // crew – Dómarateymi in Leikjasaga (every list) and in Leikskýrsla
  // ===================================================================
  if (wanted("crew")) {
    const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
    const BY_ID = new Map(ARCHIVE.map(g => [String(g.id), g]));
    // Independent label map (the data's Icelandic and English role names)
    const LABEL = { "dómari": "Dómari", "referee": "Dómari", "aðstoðardómari 1": "Aðstoðardómari 1", "assistant referee 1": "Aðstoðardómari 1", "aðstoðardómari 2": "Aðstoðardómari 2", "assistant referee 2": "Aðstoðardómari 2", "fjórði dómari": "4. dómari", "fourth official": "4. dómari", "vara aðstoðardómari": "Vara aðstoðardómari", "reserve assistant referee": "Vara aðstoðardómari", "dómaraeftirlitsmaður": "Eftirlitsmaður", "referee observer": "Eftirlitsmaður", "match delegate": "Eftirlitsmaður" };
    const ORDER = ["Dómari", "Aðstoðardómari 1", "Aðstoðardómari 2", "4. dómari", "Vara aðstoðardómari", "Eftirlitsmaður"];
    const norm = v => String(v || "").replace(/\s+/g, " ").trim();
    const expectedCrew = game => {
      const out = []; const seen = new Set();
      for (const o of game.officials || []) {
        const name = norm(o.name); if (!name) continue;
        const label = LABEL[norm(o.role).toLowerCase()] || norm(o.role); if (!label) continue;
        if (seen.has(label + "|" + name)) continue; seen.add(label + "|" + name);
        out.push([label, name]);
      }
      const rank = l => (ORDER.includes(l) ? ORDER.indexOf(l) : ORDER.length);
      return out.map((p, i) => [p, i]).sort((a, b) => rank(a[0][0]) - rank(b[0][0]) || a[1] - b[1]).map(([p]) => p.join(": ")).join(" | ");
    };
    // Every row in the open list: collapsed (and its list not built yet –
    // 3.6 builds it on first opening), then opened by the button, read and
    // closed again
    const readRows = page => page.evaluate(() => [...document.querySelectorAll(".sh-panel .sh-match")].map(li => {
      const crew = li.querySelector(".sh-crew");
      const toggle = crew?.querySelector(".sh-crew-toggle");
      const list = crew ? document.getElementById(toggle.getAttribute("aria-controls")) : null;
      const collapsed = !toggle || (toggle.getAttribute("aria-expanded") === "false" && list.hidden && list.getBoundingClientRect().height === 0 && !list.children.length);
      if (toggle) toggle.click();
      const out = {
        id: li.dataset.gameId,
        crew: list ? [...list.querySelectorAll(".sh-crew-person")].map(p => `${p.querySelector(".sh-crew-role").textContent.trim()}: ${p.querySelector(".sh-crew-name").textContent.trim()}`).join(" | ") : "",
        opened: !toggle || (toggle.getAttribute("aria-expanded") === "true" && !list.hidden),
        collapsed,
        links: list ? list.querySelectorAll("button.sh-crew-name[data-sh-person]").length === list.querySelectorAll(".sh-crew-name").length : true,
      };
      if (toggle) toggle.click();
      return out;
    }));
    const compare = rows => {
      const bad = [];
      for (const r of rows) {
        const g = BY_ID.get(String(r.id));
        if (!g) { bad.push(`${r.id} not in archive`); continue; }
        const want = expectedCrew(g);
        if (r.crew !== want) bad.push(`${r.id}: ${r.crew} ≠ ${want}`);
      }
      return bad;
    };
    // Expand one row's Dómarateymi by a real click; geometry and colours
    const expandFirst = async page => {
      const at = await page.evaluate(() => { const t = document.querySelector(".sh-panel .sh-crew-toggle"); t.scrollIntoView({ block: "center" }); const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.click(at.x, at.y); await sleep(150);
      return page.evaluate(() => {
        const t = document.querySelector(".sh-panel .sh-crew-toggle");
        const list = document.getElementById(t.getAttribute("aria-controls"));
        const r = list.getBoundingClientRect(), row = t.closest(".sh-match").getBoundingClientRect();
        let el = list, bg = "rgba(0, 0, 0, 0)";
        while (el && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(el).backgroundColor; el = el.parentElement; }
        const role = getComputedStyle(list.querySelector(".sh-crew-role")).color, name = getComputedStyle(list.querySelector(".sh-crew-name")).color;
        return { expanded: t.getAttribute("aria-expanded") === "true" && !list.hidden && r.height > 0, inRow: r.left >= row.left - 1 && r.right <= row.right + 1, overflow: document.documentElement.scrollWidth - innerWidth, toggleH: Math.round(t.getBoundingClientRect().height), rowsPx: Math.round(r.height / list.querySelectorAll(".sh-crew-person").length), bg, role, name };
      });
    };

    for (const [label, viewport] of [["desktop", DESKTOP], ["phone", PHONE]]) for (const theme of ["dark", "light"]) {
      const { page, close } = await open(viewport, "referee-stats.html?timabil=2025&keppni=Besta%20deild%20karla&hlutverk=domari", { theme });
      await page.waitForFunction(() => document.querySelector("button.stats-row-button[data-name]"), { timeout: 60000 }); await page.evaluate(() => document.querySelector("button.stats-row-button[data-name]").click()); await page.waitForFunction(() => document.querySelector("[data-stats-history]"), { timeout: 10000 });
      const name = await page.evaluate(() => document.querySelector("[data-stats-history]").dataset.statsHistory);
      await page.evaluate(() => document.querySelector("[data-stats-history]").click());
      await page.waitForFunction(() => document.querySelectorAll(".sh-panel .sh-match").length, { timeout: 60000 });
      await sleep(300);
      const rows = await readRows(page);
      if (label === "desktop" && theme === "dark") {
        const bad = compare(rows);
        check(`crew: Leikjasaga (Hverjir dæma hvar?, ${name}, Besta deild karla 2025) – every match has Dómarateymi equal to its officials in the archive, in role order (${rows.length} matches)`, rows.length > 5 && bad.length === 0 && rows.every(r => r.crew), short(bad.slice(0, 4)));
        check("crew: Dómarateymi is collapsed by default (built on first opening), opens from its button, every name is a profile link", rows.every(r => r.collapsed && r.opened && r.links), short(rows.filter(r => !r.collapsed || !r.links).slice(0, 3)));
        // No requests from opening and closing (logos excluded: lazy images)
        const requests = [];
        page.on("request", req => { if (req.resourceType() !== "image") requests.push(req.url()); });
        await expandFirst(page);
        await page.evaluate(() => document.querySelector(".sh-panel .sh-crew-toggle").click());
        await sleep(300);
        const closedAgain = await page.evaluate(() => { const t = document.querySelector(".sh-panel .sh-crew-toggle"); return t.getAttribute("aria-expanded") === "false" && document.getElementById(t.getAttribute("aria-controls")).hidden; });
        check("crew: opening and closing Dómarateymi makes no network request (the list's own game data)", requests.length === 0 && closedAgain, short({ requests, closedAgain }));
      }
      const look = await expandFirst(page);
      const cRole = contrast(look.role, look.bg), cName = contrast(look.name, look.bg);
      const compact = label === "phone" ? look.toggleH <= 26 && look.rowsPx <= 48 : look.toggleH <= 28 && look.rowsPx <= 32;
      check(`crew: ${label} ${theme} – expands on click inside its row, no sideways scroll, compact (toggle ${look.toggleH}px, ${look.rowsPx}px a person), role ${cRole.toFixed(1)}:1 and name ${cName.toFixed(1)}:1`, look.expanded && look.inRow && look.overflow <= 0 && compact && cRole >= 4.5 && cName >= 4.5, short(look));
      await close();
    }

    // A name → that person's profile (index.html, from=stats); back → Leikjasaga again
    {
      const { page, close } = await open(DESKTOP, "referee-stats.html?timabil=2025&keppni=Besta%20deild%20karla&hlutverk=domari", { theme: "dark" });
      await page.waitForFunction(() => document.querySelector("button.stats-row-button[data-name]"), { timeout: 60000 }); await page.evaluate(() => document.querySelector("button.stats-row-button[data-name]").click()); await page.waitForFunction(() => document.querySelector("[data-stats-history]"), { timeout: 10000 });
      await page.evaluate(() => document.querySelector("[data-stats-history]").click());
      await page.waitForFunction(() => document.querySelectorAll(".sh-panel .sh-match").length, { timeout: 60000 });
      const owner = await page.evaluate(() => new URLSearchParams(location.search).get("leikjasaga"));
      await expandFirst(page);
      const person = await page.evaluate(() => { const b = [...document.querySelectorAll(".sh-panel .sh-crew-list:not([hidden]) [data-sh-person]")].pop(); const r = b.getBoundingClientRect(); return { name: b.dataset.shPerson, x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 60000 }), page.mouse.click(person.x, person.y)]);
      await page.waitForFunction(() => document.querySelector(".referee-profile-overlay-v2 h1"), { timeout: 60000 });
      const prof = await page.evaluate(() => ({ h1: document.querySelector(".referee-profile-overlay-v2 h1").textContent.trim(), hash: location.hash }));
      check("crew: a name in Dómarateymi opens that person's profile (index.html#profill=…&fra=tolfraedi, same season)", prof.h1 === person.name && /fra=tolfraedi/.test(prof.hash) && /timabil=2025/.test(prof.hash), short({ person: person.name, prof }));
      await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 60000 }), page.goBack()]);
      await page.waitForFunction(() => document.querySelectorAll(".sh-panel .sh-match").length, { timeout: 60000 }).catch(() => {});
      const back = await page.evaluate(() => ({ path: location.pathname, list: new URLSearchParams(location.search).get("leikjasaga"), rows: document.querySelectorAll(".sh-panel .sh-match").length }));
      check("crew: browser back from that profile returns to the same Leikjasaga", /referee-stats\.html$/.test(back.path) && back.list === owner && back.rows > 0, short({ owner, back }));

      // Leikskýrsla from the list: its own Dómarateymi (same people), name → profile via the report's entry
      const report = await page.evaluate(() => { const b = document.querySelector(".sh-panel .sh-score.is-link"); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { id: b.dataset.reportId, x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.click(report.x, report.y);
      await page.waitForFunction(() => document.querySelector("#match-report-content .sh-crew.is-report"), { timeout: 20000 }).catch(() => {});
      const inReport = await page.evaluate(() => { const c = document.querySelector("#match-report-content .sh-crew.is-report"); if (!c) return null; const t = c.querySelector(".sh-crew-toggle"); const list = document.getElementById(t.getAttribute("aria-controls")); const collapsed = t.getAttribute("aria-expanded") === "false" && list.hidden && !list.children.length; t.click(); const crew = [...list.querySelectorAll(".sh-crew-person")].map(p => `${p.querySelector(".sh-crew-role").textContent.trim()}: ${p.querySelector(".sh-crew-name").textContent.trim()}`).join(" | "); t.click(); return { collapsed, crew }; });
      check("crew: Leikskýrsla (from Leikjasaga) has its own Dómarateymi – collapsed, the same officials as the archive", inReport && inReport.collapsed && inReport.crew === expectedCrew(BY_ID.get(String(report.id))), short({ id: report.id, inReport }));
      await page.keyboard.press("Escape"); await sleep(400);
      const afterEsc = await page.evaluate(() => ({ report: !document.getElementById("match-report-overlay").hidden, list: document.querySelectorAll(".sh-panel .sh-match").length }));
      check("crew: Escape closes Leikskýrsla only – Leikjasaga stays", !afterEsc.report && afterEsc.list > 0, short(afterEsc));
      await close();
    }

    // Profile lists on index.html (Keppnir and Sjá alla leiki): Dómarateymi,
    // a name → the other profile in place, back → the first profile
    {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport(DESKTOP);
      page.on("pageerror", e => errors.push(e.message));
      await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
      await page.waitForFunction(() => typeof renderRefereeProfileV2 === "function");
      const first = "Gunnar Oddur Hafliðason";
      await page.evaluate(n => HomeNav.profile(n), first);
      await page.waitForFunction(() => document.querySelector(".rp-card [data-rp-all-matches]") && !document.querySelector(".rp-card.is-loading"), { timeout: 60000 });
      await page.evaluate(() => document.querySelector(".rp-card [data-rp-all-matches]").click());
      await page.waitForFunction(() => document.querySelectorAll("#profileHistory .sh-match").length, { timeout: 60000 });
      const rows = await page.evaluate(() => [...document.querySelectorAll("#profileHistory .sh-match")].map(li => { const t = li.querySelector(".sh-crew-toggle"); const list = t && document.getElementById(t.getAttribute("aria-controls")); const collapsed = !t || (list.hidden && !list.children.length); if (t) t.click(); const crew = list ? [...list.querySelectorAll(".sh-crew-person")].map(p => `${p.querySelector(".sh-crew-role").textContent.trim()}: ${p.querySelector(".sh-crew-name").textContent.trim()}`).join(" | ") : ""; if (t) t.click(); return { id: li.dataset.gameId, crew, collapsed }; }));
      const bad = compare(rows);
      check(`crew: profile Sjá alla leiki (${first}) – Dómarateymi on every match equals the archive, collapsed (${rows.length} matches)`, rows.length > 20 && bad.length === 0 && rows.every(r => r.crew && r.collapsed), short(bad.slice(0, 4)));
      const at = await page.evaluate(me => {
        const t = document.querySelector("#profileHistory .sh-crew-toggle"); t.click();
        const b = [...document.getElementById(t.getAttribute("aria-controls")).querySelectorAll("[data-sh-person]")].find(x => x.dataset.shPerson !== me);
        b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { name: b.dataset.shPerson, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, first);
      await page.mouse.click(at.x, at.y);
      await page.waitForFunction(n => document.querySelector(".referee-profile-overlay-v2 h1")?.textContent.trim() === n && !document.querySelector(".rp-card.is-loading"), { timeout: 60000 }, at.name).catch(() => {});
      const now = await page.evaluate(() => ({ h1: document.querySelector(".referee-profile-overlay-v2 h1")?.textContent.trim(), list: Boolean(document.querySelector("#profileHistory .sh-panel")) }));
      check("crew: a name in a profile's list opens that person's profile (the list closes)", now.h1 === at.name && !now.list, short({ at: at.name, now }));
      await page.goBack(); await sleep(800);
      const prev = await page.evaluate(() => ({ h1: document.querySelector(".referee-profile-overlay-v2 h1")?.textContent.trim(), list: Boolean(document.querySelector("#profileHistory .sh-panel")) }));
      check("crew: back returns to the first profile", prev.h1 === first, short(prev));
      await context.close();
    }
  }

  // ===================================================================
  // ui – header search, day tabs, labels, subtitles, colours
  // ===================================================================
  if (wanted("ui")) {
    const box = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), inHeader: Boolean(e.closest(".site-header")) }; }, sel);
    // Header: wordmark | search | links on desktop; links where the stats page has them
    for (const width of [1100, 1280, 1440, 1920]) {
      const vp = { width, height: 900 };
      const home = await open(vp, "index.html", { theme: "dark" });
      const stats = await open(vp, "referee-stats.html", { theme: "dark" });
      const [brand, search, nav, header, tabs, controls, games] = await Promise.all([".brand", ".search-row", ".site-nav", ".site-header", ".date-tabs", ".top-controls-row", "#games-container"].map(s => box(home.page, s)));
      const statsNav = await box(stats.page, ".site-nav"), statsHeader = await box(stats.page, ".site-header"), statsSearch = await box(stats.page, ".site-header .search-row");
      const order = search.inHeader && search.l >= brand.r + 16 && search.r <= nav.l - 16 && search.t >= header.t && search.b <= header.b;
      // 3.6 (owner's review): the same search, in the same place, on Hverjir dæma hvar?
      const navSame = nav.l === statsNav.l && nav.r === statsNav.r && header.h === statsHeader.h &&
        statsSearch && statsSearch.inHeader && statsSearch.l === search.l && statsSearch.r === search.r && statsSearch.t === search.t && statsSearch.h === search.h;
      const tabsTop = !tabs.inHeader && tabs.t < games.t && (!controls.h || tabs.b <= controls.t);
      check(`ui: ${width}px – search in the header between the wordmark and the links (${search.r - search.l}px), the same field in the same place on Hverjir dæma hvar?, links where it has them, header ${header.h}px; day tabs at the top of the page`, order && navSame && tabsTop && search.r - search.l >= 120, short({ brand, search, statsSearch, nav, statsNav, header, statsHeader, tabs, games }));
      await home.close(); await stats.close();
    }
    // Typing (both pages): the field keeps its width, the links stay where
    // they are and visible; suggestions in a dropdown under the field
    for (const url of ["index.html", "referee-stats.html"]) for (const width of [1100, 1440]) {
      const { page, close } = await open({ width, height: 900 }, url, { theme: "light" });
      const rest = await box(page, ".site-header .search-row"), navRest = await box(page, ".site-nav");
      await page.click("#search-input"); await page.keyboard.type("Þórð", { delay: 20 });
      await page.waitForFunction(() => !document.querySelector("#search-suggestions").hidden, { timeout: 30000 }).catch(() => {});
      const typing = await page.evaluate(() => {
        const r = document.querySelector(".site-header .search-row").getBoundingClientRect(), n = document.querySelector(".site-nav"), s = document.querySelector("#search-suggestions"), sr = s.getBoundingClientRect();
        const items = [...s.querySelectorAll(".search-suggestion")];
        return { l: Math.round(r.left), r: Math.round(r.right), navL: Math.round(n.getBoundingClientRect().left), navR: Math.round(n.getBoundingClientRect().right), navVisible: getComputedStyle(n).visibility === "visible" && Number(getComputedStyle(n).opacity) === 1,
          sugg: !s.hidden, under: sr.top >= r.bottom - 1, left: Math.round(sr.left - r.left), w: Math.round(sr.width), items: items.length, clipped: items.filter(b => b.scrollWidth > b.clientWidth + 1).length,
          navHit: (() => { const a = n.querySelector(".site-nav-link:not(.active)").getBoundingClientRect(); const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2); return Boolean(hit?.closest(".site-nav")); })() };
      });
      const sameWidth = typing.l === rest.l && typing.r === rest.r && typing.navL === navRest.l && typing.navR === navRest.r;
      check(`ui: ${url} ${width}px – typing keeps the field's width (${rest.r - rest.l}px) and the links visible and clickable; suggestions in a dropdown under it (${typing.w}px, ${typing.items} names, none cut off)`, sameWidth && typing.navVisible && typing.navHit && typing.sugg && typing.under && Math.abs(typing.left) <= 1 && typing.w >= Math.max(rest.r - rest.l, 300) && typing.items > 0 && typing.clipped === 0, short({ rest, navRest, typing }));
      if (url === "index.html" && width === 1100) {
        const tint = await page.evaluate(() => getComputedStyle(document.querySelector(".site-header-inner .search-box")).backgroundColor);
        await page.keyboard.press("Escape"); await page.mouse.click(5, 700);
        check("ui: the header search field is visible on the white header (tinted, not white)", !/^rgba?\(255, 255, 255(, 1)?\)$/.test(tint) && !/rgba\(0, 0, 0, 0\)/.test(tint), tint);
      }
      await close();
    }
    // Phones and tablets: search and day tabs exactly where 3.5 had them
    for (const [label, vp] of [["phone 390", PHONE], ["tablet 768", { width: 768, height: 1024 }], ["tablet 1024", { width: 1024, height: 768 }]]) {
      const { page, close } = await open(vp, "index.html", { theme: "dark" });
      const search = await box(page, ".search-row"), tabs = await box(page, ".date-tabs"), games = await box(page, "#games-container");
      const pos = await page.evaluate(() => getComputedStyle(document.querySelector(".date-tabs")).position);
      const first = await page.evaluate(() => document.querySelector("main.app").firstElementChild.className);
      const ok = !search.inHeader && first === "search-row" && search.t < games.t && (label.startsWith("phone") ? pos === "fixed" && tabs.b <= vp.height : tabs.t > search.b && tabs.t < games.t);
      check(`ui: ${label} – search stays at the top of the page, day tabs unchanged (${label.startsWith("phone") ? "bottom bar" : "above the matches"})`, ok, short({ search, tabs, games, pos, first }));
      await close();
    }
    // Resize across 1100px: nodes move back and forth, search keeps working
    {
      const { page, close } = await open({ width: 1280, height: 900 }, "index.html", { theme: "dark" });
      await page.setViewport({ width: 900, height: 900 }); await sleep(200);
      const narrow = await page.evaluate(() => ({ first: document.querySelector("main.app").firstElementChild.className, inHeader: Boolean(document.querySelector(".site-header .search-row")) }));
      await page.setViewport({ width: 1280, height: 900 }); await sleep(200);
      await page.click("#search-input"); await page.keyboard.type("Valur", { delay: 20 }); await sleep(400);
      const wide = await page.evaluate(() => ({ inHeader: Boolean(document.querySelector(".site-header .search-row")), first: document.querySelector("main.app").firstElementChild.className, searching: document.body.classList.contains("is-searching") }));
      check("ui: resizing across 1100px moves the search and day tabs back and forth; the search still works", narrow.first === "search-row" && !narrow.inHeader && wide.inHeader && /date-tabs/.test(wide.first) && wide.searching, short({ narrow, wide }));
      await close();
    }
    // Day heading: no match count (desktop and phone)
    for (const [label, vp] of [["desktop", DESKTOP], ["phone", PHONE]]) {
      const { page, close } = await open(vp, "index.html", { theme: "dark" });
      const day = await page.evaluate(() => { const h = document.querySelector(".day-header"); return h ? { count: Boolean(h.querySelector(".day-count")), text: h.innerText.replace(/\s+/g, " ") } : null; });
      check(`ui: ${label} – the day heading has no match count`, day && !day.count && !/\d+\s+leik(ur|ir)\b/.test(day.text), short(day));
      await close();
    }
    // Hverjir dæma hvar?: no coverage subtitle on any ranking card; "Aðstoðardómarar" in full, never clipped
    {
      const { page, close } = await open(DESKTOP, "referee-stats.html", { theme: "dark" });
      await page.waitForFunction(() => document.querySelector(".stats-row, [data-stats-history]"), { timeout: 60000 });
      const notes = [];
      for (const league of ["allar", null]) for (const role of ["domari", "ad", "fjordi", "topp10"]) {
        const url = `referee-stats.html?timabil=2026&${league ? `keppni=${league}&` : ""}hlutverk=${role}`;
        await page.goto(PREVIEW + url, { waitUntil: "networkidle0" });
        await page.waitForFunction(() => document.querySelector("#statsCoverage") && !/Sæki/.test(document.body.innerText.slice(0, 2000)), { timeout: 60000 }).catch(() => {});
        await sleep(150);
        notes.push(await page.evaluate(u => ({ u, text: document.querySelector("#statsCoverage").textContent.trim(), shown: document.querySelector("#statsCoverage").getBoundingClientRect().height > 0 }), url));
      }
      check("ui: Hverjir dæma hvar? – no explanatory subtitle under Dómari, AD, Fjórði or TOPP 20 / TOPP 10 (Allar keppnir and a competition)", notes.every(n => !n.text && !n.shown), short(notes.filter(n => n.text || n.shown)));
      await close();
      const labels = [];
      for (const width of [320, 360, 390, 430, 768, 1100, 1440]) {
        const vp = width < 600 ? { ...PHONE, width } : { width, height: 900 };
        const s = await open(vp, "referee-stats.html", { theme: "light" });
        await s.page.waitForFunction(() => document.querySelector('#statsRoleTabs [data-role="assistants"]'), { timeout: 60000 });
        labels.push(await s.page.evaluate(w => { const b = document.querySelector('#statsRoleTabs [data-role="assistants"]'); const bar = document.getElementById("statsRoleTabs").getBoundingClientRect(); return { w, text: b.innerText.trim(), clipped: b.scrollWidth > b.clientWidth + 1, inBar: b.getBoundingClientRect().right <= bar.right + 1, overflow: document.documentElement.scrollWidth - innerWidth }; }, width));
        await s.close();
      }
      check("ui: the role tab reads Aðstoðardómarar in full at 320–1440px – not clipped, inside the bar, no sideways scroll", labels.every(l => l.text === "Aðstoðardómarar" && !l.clipped && l.inBar && l.overflow <= 0), short(labels.filter(l => l.text !== "Aðstoðardómarar" || l.clipped || !l.inBar || l.overflow > 0)));
    }
    // Card colours: the site palette everywhere (not the share card's pure #ff0/#f00)
    {
      const { page, close } = await open(DESKTOP, "index.html", { theme: "dark" });
      const colours = await page.evaluate(() => {
        const probe = cls => { const s = document.createElement("span"); s.className = cls; document.body.appendChild(s); const c = getComputedStyle(s); const out = { bg: c.backgroundColor, glow: c.boxShadow }; s.remove(); return out; };
        return { yellow: probe("event-card-icon yellow-card"), red: probe("event-card-icon red-card"), shareYellow: probe("share-card-icon yellow-card"), shareRed: probe("share-card-icon red-card") };
      });
      const pure = c => /^rgb\(255, 255, 0\)$|^rgb\(255, 0, 0\)$/.test(c);
      check("ui: yellow and red card icons use the site palette (not pure #ff0 / #f00 or their glow); the share card keeps its own", !pure(colours.yellow.bg) && !pure(colours.red.bg) && !/rgba?\(255, 255, 0[,)]|rgba?\(255, 0, 0[,)]/.test(colours.yellow.glow + colours.red.glow) && pure(colours.shareYellow.bg) && pure(colours.shareRed.bg), short(colours));
      await close();
    }
    // Dómarar dagsins: text contrast ≥ 7:1 in both themes
    for (const theme of ["dark", "light"]) {
      const { page, close } = await open(DESKTOP, "index.html", { theme });
      const c = await page.evaluate(() => {
        const bgOf = el => { let bg = "rgba(0, 0, 0, 0)"; while (el && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(el).backgroundColor; el = el.parentElement; } return bg; };
        return [...document.querySelectorAll("#sidebar-left .sb-referee-game, #sidebar-left .sb-panel-meta")].slice(0, 6).map(e => ({ fg: getComputedStyle(e).color, bg: bgOf(e) }));
      });
      const min = Math.min(...c.map(x => contrast(x.fg, x.bg)));
      check(`ui: Dómarar dagsins (${theme}) – matches and date at ≥ 7:1 contrast (${min.toFixed(1)}:1)`, c.length >= 1 && min >= 7, short(c.slice(0, 2)));
      await close();
    }
    // Um Dómarar: the Leikir wording on Hverjir dæma hvar? too (owner's review)
    {
      const html = async file => (await (await fetch(PREVIEW + file)).text());
      const aboutText = h => { const i = h.indexOf('<div class="about-content">'); const j = h.indexOf("</section>", i); return h.slice(i, j).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(); };
      const [a, b] = [aboutText(await html("index.html")), aboutText(await html("referee-stats.html"))];
      check("ui: Um Dómarar – Hverjir dæma hvar? has exactly the Leikir wording (2022, Útgáfa 3.6)", a.length > 200 && a === b && /2022/.test(a) && /Útgáfa 3\.6/.test(a), short({ a: a.slice(0, 120), b: b.slice(0, 120) }));
    }
    // Thin outlines removed: stats rail divider, Samanburður rows, Leikjasaga header
    {
      const { page, close } = await open(DESKTOP, "referee-stats.html", { theme: "dark" });
      await page.waitForFunction(() => document.querySelector("button.stats-row-button[data-name]"), { timeout: 60000 }); await page.evaluate(() => document.querySelector("button.stats-row-button[data-name]").click()); await page.waitForFunction(() => document.querySelector("[data-stats-history]"), { timeout: 10000 });
      await page.evaluate(() => document.querySelector("[data-stats-history]").click());
      await page.waitForFunction(() => document.querySelector(".sh-head"), { timeout: 60000 });
      const lines = await page.evaluate(() => {
        const w = (sel, side) => [...document.querySelectorAll(sel)].map(e => parseFloat(getComputedStyle(e)[`border${side}Width`]) || 0);
        return { rail: w(".stats-rail-group", "Top"), head: w(".sh-head", "Bottom") };
      });
      check("ui: no thin divider lines – stats rail groups and the Leikjasaga header", lines.rail.every(v => v === 0) && lines.head.every(v => v === 0) && lines.head.length > 0, short(lines));
      await close();
    }
  }

  // ===================================================================
  // global – one header search on Leikir, Hverjir dæma hvar? and over
  // Stöðutöflur (desktop); phones and tablets unchanged
  // ===================================================================
  if (wanted("global")) {
    const box = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height) }; }, sel);
    // Hverjir dæma hvar?: nothing fetched for the search before typing;
    // the first letter fetches the match archive once; Enter and a
    // suggestion open the results on Leikir; back returns
    {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport({ width: 1440, height: 900 });
      page.on("pageerror", e => errors.push(e.message));
      const requests = [];
      page.on("request", r => requests.push(r.url()));
      await page.goto(PREVIEW + "referee-stats.html", { waitUntil: "networkidle0" });
      const startUrl = page.url();
      const archiveBefore = requests.filter(u => /\/data\/archive(-\d{4})?\.json/.test(u)).length;
      await page.click("#search-input"); await page.keyboard.type("Þórð", { delay: 30 });
      await page.waitForFunction(() => !document.querySelector("#search-suggestions").hidden, { timeout: 30000 }).catch(() => {});
      await page.keyboard.type("u", { delay: 30 }); await sleep(600);
      const archiveAfter = requests.filter(u => /\/data\/archive(-\d{4})?\.json/.test(u)).length;
      const sugg = await page.$$eval("#search-suggestions .search-suggestion", b => b.map(x => ({ label: x.textContent.trim(), term: x.dataset.name })));
      check(`global: Hverjir dæma hvar? – no match data fetched for the search until typing; then the archive once (${archiveAfter - archiveBefore}), suggestions shown (${sugg.length})`, archiveBefore === 0 && archiveAfter === 1 && sugg.length > 0 && sugg.every(s => /^Þórðu/i.test(s.label)), short({ archiveBefore, archiveAfter, sugg: sugg.slice(0, 3) }));
      await page.keyboard.press("Escape"); await sleep(150);
      const escaped = await page.evaluate(() => document.querySelector("#search-suggestions").hidden && document.querySelector("#search-backdrop").hidden);
      check("global: Escape closes the suggestions (as on Leikir; the browser clears a search field's text)", escaped);
      if (await page.$eval("#search-input", i => i.value === "")) await page.keyboard.type("Þórðu", { delay: 30 });
      // a suggestion → Leikir results for that term
      await page.keyboard.type("r", { delay: 30 });
      await page.waitForFunction(() => !document.querySelector("#search-suggestions").hidden, { timeout: 30000 }).catch(() => {});
      const pick = await page.evaluate(() => { const b = document.querySelector(".search-suggestion"); const r = b.getBoundingClientRect(); return { term: b.dataset.name, x: r.left + 20, y: r.top + r.height / 2 }; });
      await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 60000 }), page.mouse.click(pick.x, pick.y)]);
      await page.waitForFunction(() => document.body.classList.contains("is-searching") && document.querySelector(".fixture-card"), { timeout: 60000 }).catch(() => {});
      const results = await page.evaluate(() => ({ path: location.pathname, value: document.querySelector("#search-input").value, searching: document.body.classList.contains("is-searching"), cards: document.querySelectorAll(".fixture-card").length, inHeader: Boolean(document.querySelector(".site-header .search-row")) }));
      check(`global: a suggestion on Hverjir dæma hvar? opens its results on Leikir (${pick.term}, ${results.cards} matches), the search in the same place`, /index\.html$/.test(results.path) && results.value === pick.term && results.searching && results.cards > 0 && results.inHeader, short({ pick, results }));
      await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 60000 }), page.goBack()]);
      const back = page.url();
      check("global: browser back returns to Hverjir dæma hvar? as it was", back === startUrl, short({ startUrl, back }));
      // Enter → the typed text
      await page.click("#search-input", { clickCount: 3 }); await page.keyboard.type("Valur");
      await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 60000 }), page.keyboard.press("Enter")]);
      await page.waitForFunction(() => document.body.classList.contains("is-searching") && document.querySelector(".fixture-card"), { timeout: 60000 }).catch(() => {});
      const entered = await page.evaluate(() => ({ value: document.querySelector("#search-input").value, cards: document.querySelectorAll(".fixture-card").length }));
      check(`global: Enter on Hverjir dæma hvar? searches Leikir for the typed text (Valur, ${entered.cards} matches)`, entered.value === "Valur" && entered.cards > 0, short(entered));
      await context.close();
    }
    // Phones and tablets: no header search on Hverjir dæma hvar? (as in 3.5)
    for (const [label, vp] of [["phone 390", PHONE], ["tablet 768", { width: 768, height: 1024 }], ["tablet 1024", { width: 1024, height: 768 }]]) {
      const { page, close } = await open(vp, "referee-stats.html", { theme: "dark" });
      const shown = await page.evaluate(() => { const e = document.querySelector(".site-header .search-row"); return e && e.getClientRects().length > 0; });
      check(`global: ${label} – Hverjir dæma hvar? has no header search (unchanged)`, shown === false, String(shown));
      await close();
    }
    // Stöðutöflur: the header (wordmark, search, links) stays above the table;
    // clicking into the search closes the table and the search works
    for (const width of [1100, 1440]) {
      const { page, close } = await open({ width, height: 900 }, "index.html", { theme: "light" });
      const before = await box(page, ".site-header .search-row");
      await page.click(".site-nav [data-open-standings]");
      await page.waitForFunction(() => document.querySelector(".st-overlay .st-table, .st-overlay .st-panel"), { timeout: 30000 });
      await sleep(400);
      const over = await page.evaluate(() => {
        const header = document.querySelector(".site-header").getBoundingClientRect(), overlay = document.querySelector(".st-overlay").getBoundingClientRect();
        const hit = sel => { const r = document.querySelector(sel).getBoundingClientRect(); return document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + r.height / 2); };
        return { overlayTop: Math.round(overlay.top), headerBottom: Math.round(header.bottom), searchHit: hit("#search-input")?.id === "search-input", navHit: Boolean(hit(".site-nav .site-nav-link")?.closest(".site-nav")), brandHit: Boolean(hit(".brand")?.closest(".brand")) };
      });
      const during = await box(page, ".site-header .search-row");
      await page.click("#search-input"); await sleep(350);
      const afterClick = await page.evaluate(() => ({ standings: document.body.classList.contains("standings-open") || Boolean(document.querySelector(".st-overlay:not(.is-closing)")), focus: document.activeElement?.id }));
      await page.keyboard.type("Valur", { delay: 30 });
      await page.waitForFunction(() => document.body.classList.contains("is-searching"), { timeout: 30000 }).catch(() => {});
      const searching = await page.evaluate(() => document.body.classList.contains("is-searching") && document.querySelectorAll(".fixture-card").length > 0);
      check(`global: ${width}px Stöðutöflur – the table opens below the header; the search is in the same place and usable, the links and wordmark too`, over.overlayTop >= over.headerBottom && over.searchHit && over.navHit && over.brandHit && during.l === before.l && during.r === before.r && during.t === before.t, short({ over, before, during }));
      check(`global: ${width}px – clicking into the search over Stöðutöflur closes the table, keeps the focus there, typing searches`, !afterClick.standings && afterClick.focus === "search-input" && searching, short({ afterClick, searching }));
      await close();
    }
  }

  // ===================================================================
  // teams – "Fullorðnir" left out of team names where they are shown;
  // data, keys and matching unchanged; no distinct teams merged
  // ===================================================================
  if (wanted("teams")) {
    const { execSync } = require("child_process");
    const SUFFIX = /\s+Fullorðnir\s+(Karlar|Konur)\s*$/i;
    const shown = name => { const s = String(name).replace(SUFFIX, ""); return s.trim() ? s : String(name); };
    // Every team name in the data (all seasons, upcoming and standings)
    const names = new Map(); // raw|gender → count
    const files = fs.readdirSync(DATA_DIR).filter(f => /^archive-\d{4}\.json$/.test(f)).concat(["games.json"]);
    for (const f of files) for (const g of JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf8")).games || []) for (const t of [g.home, g.away]) if (t) names.set(`${t}|${g.gender || ""}`, (names.get(`${t}|${g.gender || ""}`) || 0) + 1);
    const suffixed = [...names.keys()].filter(k => SUFFIX.test(k.split("|")[0]));
    // Two different names shown alike for the same gender: only where the
    // data uses both names for one club (approved: KFA men, Grindavík women)
    const byShown = new Map();
    for (const k of names.keys()) { const [raw, gender] = k.split("|"); const key = `${shown(raw)}|${gender}`; byShown.set(key, [...(byShown.get(key) || []), raw]); }
    const merged = [...byShown].filter(([, raws]) => new Set(raws).size > 1).map(([key, raws]) => `${key}: ${[...new Set(raws)].sort().join(" + ")}`).sort();
    check(`teams: ${suffixed.length} names carry "Fullorðnir Karlar/Konur"; shown without it, only names that are the same club meet (KFA men, Grindavík women) – no other teams merged`, suffixed.length === 16 && merged.join(" ; ") === "Grindavík|Female: Grindavík + Grindavík Fullorðnir Konur ; KFA|Male: KFA + KFA Fullorðnir Karlar", short(merged));
    const unchangedOthers = [...names.keys()].every(k => { const raw = k.split("|")[0]; return SUFFIX.test(raw) || shown(raw) === raw; });
    check("teams: every other team name is shown exactly as in the data", unchangedOthers);
    const dataDiff = execSync("git status --porcelain -- data", { cwd: path.join(DATA_DIR, "..") }).toString().trim();
    check("teams: the data files are untouched (git: no changes under data/)", dataDiff === "", dataDiff.slice(0, 200));

    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport(DESKTOP);
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    await page.waitForFunction(() => typeof TeamNames !== "undefined" && typeof HomeNav !== "undefined");
    const pageRule = await page.evaluate(list => list.map(n => TeamNames.display(n)), [...names.keys()].map(k => k.split("|")[0]));
    check("teams: the page's display rule equals this test's for every team name in the data", pageRule.every((v, i) => v === shown([...names.keys()][i].split("|")[0])));
    await page.evaluate(() => loadArchives());
    const visibleText = sel => page.evaluate(s => [...document.querySelectorAll(s)].map(e => e.innerText).join(" \n "), sel);
    // Search results for each suffixed team: the cards show the short name; the same matches as before
    const RAWS = ["Höttur/Huginn Fullorðnir Karlar", "KÁ Fullorðnir Konur", "Grindavík Fullorðnir Konur", "GG Fullorðnir Karlar"];
    const results = [];
    for (const raw of RAWS) {
      await page.evaluate(n => HomeNav.search(n), raw);
      await page.waitForFunction(() => document.body.classList.contains("is-searching") && document.querySelector(".fixture-card"), { timeout: 60000 }).catch(() => {});
      await page.evaluate(() => document.querySelectorAll(".search-year-toggle:not(.is-open)").forEach(b => b.click())); await sleep(300);
      const text = await visibleText("#games-container .fixture-card");
      const expected = [...names].filter(([k]) => k.startsWith(raw + "|")).reduce((n, [, c]) => n + c, 0);
      const cards = await page.$$eval("#games-container .fixture-card", c => c.length);
      results.push({ raw, cards, expected, suffix: /Fullorðnir/.test(text), short: text.includes(shown(raw)) });
    }
    check(`teams: search results – each suffixed team's matches found as before, shown without "Fullorðnir" (${results.map(r => `${shown(r.raw)} ${r.cards}`).join(", ")})`, results.every(r => r.cards >= r.expected && r.expected > 0 && !r.suffix && r.short), short(results));
    // Suggestions: short names; KÁ (women) apart from KÁ (men)
    const suggest = async q => { await page.evaluate(() => { const i = document.querySelector("#search-input"); i.value = ""; }); await page.click("#search-input", { clickCount: 3 }); await page.keyboard.type(q, { delay: 20 }); await page.waitForFunction(() => !document.querySelector("#search-suggestions").hidden, { timeout: 30000 }).catch(() => {}); await sleep(300); return page.$$eval("#search-suggestions .search-suggestion", b => b.map(x => ({ label: x.textContent.trim(), term: x.dataset.name }))); };
    const hottur = await suggest("Höttur/H"), ka = await suggest("KÁ");
    check("teams: suggestions show the short names (Höttur/Huginn); KÁ and the women's KÁ stay two entries (KÁ, KÁ (konur)) with their own searches", !hottur.some(s => /Fullorðnir/.test(s.label)) && hottur.some(s => s.label === "Höttur/Huginn") && ka.some(s => s.label === "KÁ" && s.term === "KÁ") && ka.some(s => s.label === "KÁ (konur)" && s.term === "KÁ Fullorðnir Konur"), short({ hottur, ka }));
    await page.evaluate(() => { document.querySelector("#search-clear")?.click(); });
    // Stöðutöflur 2023 (KFA Fullorðnir Karlar in 2. deild karla)
    await page.evaluate(() => openStandings("2. deild karla", null, null, "2023"));
    await page.waitForFunction(() => document.querySelector(".st-overlay .st-team-name"), { timeout: 30000 });
    const table = await page.$$eval(".st-overlay .st-team-name", e => e.map(x => x.textContent.trim()));
    check("teams: Stöðutöflur 2023 – 2. deild karla shows KFA, no \"Fullorðnir\"", table.includes("KFA") && !table.some(t => /Fullorðnir/.test(t)), short(table));
    await page.evaluate(() => closeStandings()); await sleep(300);
    // A referee of a suffixed team's match: profile, Sjá alla leiki (Leikjasaga), Leikskýrsla
    const ARCH = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
    const game = ARCH.find(g => /Fullorðnir/.test(g.home + g.away) && g.status === "PLAYED" && fs.existsSync(path.join(DATA_DIR, "match-reports", `${g.id}.json`)) && (g.officials || []).some(o => /^(dómari|referee)$/i.test(o.role) && o.name));
    const ref = game.officials.find(o => /^(dómari|referee)$/i.test(o.role)).name;
    await page.evaluate(n => HomeNav.profile(n), ref);
    await page.waitForFunction(() => document.querySelector(".rp-card [data-rp-all-matches]") && !document.querySelector(".rp-card.is-loading"), { timeout: 60000 });
    await page.evaluate(() => { const all = document.querySelector('.rp-season[data-profile-season="all"]'); all?.click(); });
    await page.waitForFunction(() => document.querySelector('.rp-season.is-active[data-profile-season="all"]') && !document.querySelector(".rp-card.is-loading"), { timeout: 60000 }).catch(() => {});
    const profileText = await visibleText(".referee-profile-overlay-v2");
    await page.evaluate(() => document.querySelector(".rp-card [data-rp-all-matches]").click());
    await page.waitForFunction(() => document.querySelectorAll("#profileHistory .sh-match").length, { timeout: 60000 });
    const listText = await page.evaluate(() => document.querySelector("#profileHistory").innerText);
    const row = await page.evaluate(id => { const li = document.querySelector(`#profileHistory .sh-match[data-game-id="${id}"]`); if (!li) return null; li.scrollIntoView({ block: "center" }); return li.innerText; }, String(game.id));
    await page.evaluate(id => document.querySelector(`#profileHistory .sh-match[data-game-id="${id}"] .sh-score.is-link`)?.click(), String(game.id));
    await page.waitForFunction(() => document.querySelector("#match-report-content .match-report-team-name"), { timeout: 30000 }).catch(() => {});
    const reportNames = await page.$$eval("#match-report-content .match-report-team-name", e => e.map(x => x.textContent.trim()));
    check(`teams: ${ref}'s profile, Leikjasaga and Leikskýrsla (${shown(game.home)} – ${shown(game.away)}, ${String(game.date).slice(0, 10)}) show the short names, no "Fullorðnir"`, !/Fullorðnir/.test(profileText + listText) && row && row.includes(shown(game.home)) && row.includes(shown(game.away)) && reportNames.join("|") === `${shown(game.home)}|${shown(game.away)}`, short({ row, reportNames, inProfile: /Fullorðnir/.test(profileText), inList: /Fullorðnir/.test(listText) }));
    await page.keyboard.press("Escape"); await sleep(300);
    await context.close();
  }

  // ===================================================================
  // tiles – Gul / leik and Rauð / leik: light = Víti / leik's neutral
  // background; dark unchanged; the card icons keep their colours
  // ===================================================================
  if (wanted("tiles")) {
    for (const [label, vp] of [["desktop", DESKTOP], ["phone", PHONE]]) for (const theme of ["light", "dark"]) {
      const { page, close } = await open(vp, "index.html", { theme });
      await page.evaluate(() => HomeNav.profile("Gunnar Oddur Hafliðason"));
      await page.waitForFunction(() => document.querySelector(".rp-event.is-highlight.is-yellow") && !document.querySelector(".rp-card.is-loading"), { timeout: 60000 });
      const t = await page.evaluate(() => {
        const bg = s => getComputedStyle(document.querySelector(s)).backgroundColor;
        // measured inside the profile (it sets its own surfaces)
        const probe = v => { const i = document.createElement("i"); i.style.background = v; document.querySelector(".rp-events").append(i); const c = getComputedStyle(i).backgroundColor; i.remove(); return c; };
        return { yellow: bg(".rp-event.is-highlight.is-yellow"), red: bg(".rp-event.is-highlight.is-red"), penalty: bg(".rp-event.is-highlight.is-penalty"), surface3: probe("var(--v3-surface-3)"),
          yIcon: getComputedStyle(document.querySelector(".rp-event.is-yellow .event-card-icon")).backgroundColor, rIcon: getComputedStyle(document.querySelector(".rp-event.is-red .event-card-icon")).backgroundColor };
      });
      const ok = theme === "light" ? t.yellow === t.penalty && t.red === t.penalty : t.yellow === t.surface3 && t.red === t.surface3;
      check(`tiles: ${label} ${theme} – Gul / leik and Rauð / leik ${theme === "light" ? "on Víti / leik's neutral background (no pastel)" : "unchanged (the dark neutral surface)"}; the icons stay yellow (#f6c945) and red (#e74c4c)`, ok && t.yIcon === "rgb(246, 201, 69)" && t.rIcon === "rgb(231, 76, 76)", short(t));
      await close();
    }
  }

  // ===================================================================
  // years – Leitarniðurstöður year bars: year + count centred, the year
  // 20–22px bold in the theme's KSÍ blue, chevron far right, neutral bar,
  // expand/collapse unchanged
  // ===================================================================
  if (wanted("years")) {
    for (const [label, vp] of [["desktop", DESKTOP], ["phone", PHONE]]) for (const theme of ["light", "dark"]) {
      const { page, close } = await open(vp, "index.html#domari=" + encodeURIComponent("Gunnar Oddur Hafliðason"), { theme });
      await page.waitForFunction(() => document.querySelectorAll(".search-year-toggle").length > 1, { timeout: 60000 });
      const y = await page.evaluate(() => {
        const probe = (v, prop = "color") => { const i = document.createElement("i"); i.style[prop] = v; document.body.append(i); const c = getComputedStyle(i)[prop]; i.remove(); return c; };
        return [...document.querySelectorAll(".search-year-toggle")].map(t => {
          const lab = t.querySelector(".search-year-label"), count = t.querySelector(".search-year-count"), chev = t.querySelector(".search-year-chevron");
          const text = [...lab.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
          const r = document.createRange(); r.selectNodeContents(text); const yr = r.getBoundingClientRect();
          const tb = t.getBoundingClientRect(), lb = lab.getBoundingClientRect(), cb = count.getBoundingClientRect(), hb = chev.getBoundingClientRect();
          const ls = getComputedStyle(lab), ts = getComputedStyle(t);
          return { year: text.textContent.trim(), count: count.textContent.trim(), expanded: t.getAttribute("aria-expanded"),
            centreOff: Math.round(Math.abs((lb.left + lb.right) / 2 - (tb.left + tb.right) / 2)),
            vOff: Math.round(Math.abs((yr.top + yr.bottom) / 2 - (cb.top + cb.bottom) / 2)),
            gap: Math.round(cb.left - yr.right), size: parseFloat(ls.fontSize), weight: Number(ls.fontWeight),
            color: ls.color, blue: probe("var(--v3-accent-text)"), bg: ts.backgroundColor,
            neutral: [probe("var(--v3-surface)", "backgroundColor"), probe("var(--v3-surface-2)", "backgroundColor")],
            chevRight: Math.round(tb.right - hb.right), pad: parseFloat(ts.paddingRight), oneLine: Math.round(lb.height) < 40 };
        });
      });
      const n = y.filter(b => !(b.centreOff <= 2 && b.vOff <= 3 && b.gap > 0 && b.gap <= 16)).length;
      check(`years: ${label} ${theme} – year and match count centred in every bar (${y.length} bars), the count right beside the year`, y.length > 1 && n === 0, short(y.map(b => [b.year, b.centreOff, b.vOff, b.gap])));
      check(`years: ${label} ${theme} – the year 20–22px, bold, the theme's KSÍ blue (contrast ≥ 4.5:1 on the bar)`, y.every(b => b.size >= 20 && b.size <= 22 && b.weight >= 700 && b.color === b.blue && contrast(b.color, b.bg) >= 4.5 && b.oneLine), short(y[0]));
      check(`years: ${label} ${theme} – chevron on the far right; the bar keeps its neutral background`, y.every(b => Math.abs(b.chevRight - b.pad) <= 1 && b.neutral.includes(b.bg)), short(y.map(b => [b.chevRight, b.pad, b.bg, b.neutral])));
      // expand/collapse still works
      const before = await page.$$eval(".search-year-toggle", ts => ts.map(t => t.getAttribute("aria-expanded")));
      const i = before.indexOf("false");
      await page.evaluate(i => document.querySelectorAll(".search-year-toggle")[i].click(), i);
      await sleep(400);
      const opened = await page.evaluate(i => { const t = document.querySelectorAll(".search-year-toggle")[i]; const g = document.querySelector(`[data-search-year="${t.dataset.searchYearToggle}"]`); return t.getAttribute("aria-expanded") === "true" && g.offsetHeight > 0 && g.querySelectorAll(".game-card, article, .match-card").length > 0; }, i);
      await page.evaluate(i => document.querySelectorAll(".search-year-toggle")[i].click(), i);
      await sleep(400);
      const closed = await page.evaluate(i => { const t = document.querySelectorAll(".search-year-toggle")[i]; const g = document.querySelector(`[data-search-year="${t.dataset.searchYearToggle}"]`); return t.getAttribute("aria-expanded") === "false" && g.offsetHeight === 0; }, i);
      check(`years: ${label} ${theme} – a closed year opens and closes again`, i >= 0 && opened && closed, short({ before, i, opened, closed }));
      await close();
    }
  }

  // ===================================================================
  // profilebox – the referee box above Leitarniðurstöður: 60px photo,
  // larger bolder name, subtle KSÍ blue tint, "Skoða dómaraprófíl" in
  // KSÍ blue, chevron far right, the whole box one button
  // ===================================================================
  if (wanted("profilebox")) {
    for (const [label, vp] of [["desktop", DESKTOP], ["phone", PHONE]]) for (const theme of ["light", "dark"]) {
      const { page, close } = await open(vp, "index.html#domari=" + encodeURIComponent("Gunnar Oddur Hafliðason"), { theme });
      await page.waitForSelector(".referee-profile-button", { timeout: 60000 });
      const b = await page.evaluate(() => {
        const probe = (v, prop = "color") => { const i = document.createElement("i"); i.style[prop] = v; document.body.append(i); const c = getComputedStyle(i)[prop]; i.remove(); return c; };
        const btn = document.querySelector(".referee-profile-button"), img = btn.querySelector(".referee-profile-button-image"), name = btn.querySelector(".referee-profile-button-name"), sub = btn.querySelector(".referee-profile-button-subtitle"), chev = btn.querySelector(".referee-profile-button-chevron");
        const bb = btn.getBoundingClientRect(), ib = img.getBoundingClientRect(), hb = chev.getBoundingClientRect(), nb = name.getBoundingClientRect(), year = document.querySelector(".search-year-toggle");
        // the box's painted colour: render its background layers on a probe
        const paint = document.createElement("div"); paint.style.cssText = "position:fixed;left:0;top:0;width:10px;height:10px"; paint.style.background = getComputedStyle(btn).backgroundImage + ", " + getComputedStyle(btn).backgroundColor;
        const ns = getComputedStyle(name), ss = getComputedStyle(sub);
        return { photo: [Math.round(ib.width), Math.round(ib.height)], nameSize: parseFloat(ns.fontSize), nameWeight: Number(ns.fontWeight), nameColor: ns.color, nameLeft: Math.round(nb.left - ib.right), align: getComputedStyle(btn.querySelector(".referee-profile-button-text")).textAlign,
          sub: sub.textContent.trim(), subColor: ss.color, blue: probe("var(--v3-accent-text)"), tint: getComputedStyle(btn).backgroundImage, surface: probe("var(--v3-surface)", "backgroundColor"), yearBg: getComputedStyle(year).backgroundColor,
          chevRight: Math.round(bb.right - hb.right), pad: parseFloat(getComputedStyle(btn).paddingRight), tag: btn.tagName, above: bb.bottom <= year.getBoundingClientRect().top };
      });
      // the painted box colour (tint over the surface), measured from a screenshot pixel
      const box = await page.$(".referee-profile-button");
      const bbox = await box.boundingBox();
      const px = await page.evaluate(async ({ x, y }) => null, { x: bbox.x, y: bbox.y });
      const shot = await page.screenshot({ clip: { x: bbox.x + bbox.width * 0.55, y: bbox.y + 4, width: 1, height: 1 }, encoding: "base64" });
      const pixel = await page.evaluate(async src => { const im = new Image(); im.src = "data:image/png;base64," + src; await im.decode(); const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d"); x.drawImage(im, 0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]}, ${d[1]}, ${d[2]})`; }, shot);
      const [r, g, bl] = rgb(pixel), [sr, sg, sb] = rgb(b.surface);
      const tinted = bl > r && bl - r >= 4 && Math.abs(bl - sb) <= 30 && Math.max(Math.abs(r - sr), Math.abs(g - sg), Math.abs(bl - sb)) >= 3;
      check(`profilebox: ${label} ${theme} – 60px photo, larger bolder name (≥ 18px, ≥ 800), left-aligned beside the photo`, b.photo[0] === 60 && b.photo[1] === 60 && b.nameSize >= 18 && b.nameWeight >= 800 && b.align === "left" && b.nameLeft > 0 && b.nameLeft <= 20, short(b));
      check(`profilebox: ${label} ${theme} – "Skoða dómaraprófíl" in the theme's KSÍ blue, readable (≥ 4.5:1)`, b.sub === "Skoða dómaraprófíl" && b.subColor === b.blue && contrast(b.subColor, pixel) >= 4.5 && contrast(b.nameColor, pixel) >= 4.5, short({ sub: b.sub, subColor: b.subColor, blue: b.blue, pixel }));
      check(`profilebox: ${label} ${theme} – ${theme === "light" ? "the light KSÍ blue #D6E5F9" : "a subtle KSÍ blue tint over the neutral surface"} (stands out from the page and year bars, not loud)`, (theme === "light" ? pixel === "rgb(214, 229, 249)" : /gradient/.test(b.tint) && tinted) && pixel !== b.yearBg, short({ pixel, surface: b.surface, yearBg: b.yearBg }));
      check(`profilebox: ${label} ${theme} – chevron on the far right; box above the year bars`, Math.abs(b.chevRight - b.pad) <= 1 && b.above && b.tag === "BUTTON", short(b));
      const frame = await page.evaluate(() => { const s = getComputedStyle(document.querySelector(".referee-profile-button")); return { border: s.borderTopWidth + " " + s.borderRightWidth + " " + s.borderBottomWidth + " " + s.borderLeftWidth, shadow: s.boxShadow, outline: s.outlineStyle }; });
      check(`profilebox: ${label} ${theme} – no permanent border (no border, ring shadow or outline at rest)`, frame.border === "0px 0px 0px 0px" && frame.shadow === "none" && frame.outline === "none", short(frame));
      // keyboard focus still shows the site's focus ring
      await page.evaluate(() => { const b = document.querySelector(".referee-profile-button"); const prev = b.closest("section").previousElementSibling; document.body.focus(); });
      let ring = null;
      for (let i = 0; i < 60 && !ring; i++) {
        await page.keyboard.press("Tab");
        ring = await page.evaluate(() => { const b = document.activeElement; if (!b?.classList.contains("referee-profile-button")) return null; const s = getComputedStyle(b); return { style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor, visible: b.matches(":focus-visible") }; });
      }
      const blue = await page.evaluate(() => { const i = document.createElement("i"); i.style.color = "var(--v3-accent)"; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; });
      check(`profilebox: ${label} ${theme} – keyboard focus shows the 2px KSÍ blue focus ring`, !!ring && ring.visible && ring.style === "solid" && ring.width === "2px" && ring.color === blue, short({ ring, blue }));
      // the whole box opens the profile: click the photo, the subtitle and the empty middle
      const opens = [];
      for (const target of ["photo", "subtitle", "middle"]) {
        if (opens.length) { await page.evaluate(() => document.querySelector(".referee-profile-back")?.click()); await page.waitForSelector(".referee-profile-button", { visible: true, timeout: 15000 }).catch(() => {}); await sleep(400); }
        const pt = await page.evaluate(t => { const btn = document.querySelector(".referee-profile-button"); const el = t === "photo" ? btn.querySelector(".referee-profile-button-image") : t === "subtitle" ? btn.querySelector(".referee-profile-button-subtitle") : btn; const r = el.getBoundingClientRect(); btn.scrollIntoView({ block: "center" }); const r2 = el.getBoundingClientRect(); return t === "middle" ? { x: r2.left + r2.width * 0.7, y: r2.top + r2.height / 2 } : { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 }; }, target);
        await page.mouse.click(pt.x, pt.y);
        opens.push(await page.waitForFunction(() => document.querySelector(".rp-card")?.dataset.rpPerson === "Gunnar Oddur Hafliðason", { timeout: 15000 }).then(() => true, () => false));
      }
      check(`profilebox: ${label} ${theme} – the whole box is clickable (photo, subtitle, empty space → profile)`, opens.every(Boolean), short(opens));
      await close();
    }
  }

  check("no page errors", errors.length === 0, short(errors));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
