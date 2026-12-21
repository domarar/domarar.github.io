// Core suite (83 checks): production parity, day view, interactions, mobile dock,
// round-2 card/sidebar/contrast checks, mobile filter sheet, other pages.
// Run via `npm test` (see README.md); needs the preview + baseline servers.
const puppeteer = require("puppeteer-core");
const { PREVIEW, BASELINE, CHROME_PATH, readData } = require("./config");
const ARCHIVE = readData("archive-2026.json");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };

function simJson() {
  const byDay = {};
  ARCHIVE.games.forEach(g => (byDay[g.date.slice(0, 10)] ||= []).push(g));
  const iso = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  // real days 2026-08-28..2026-08-31 mapped onto -1..+2 (+2 as unplayed fixtures)
  const map = { "2026-08-28": -1, "2026-08-29": 0, "2026-08-30": 1, "2026-08-31": 2 };
  const games = [];
  for (const [real, off] of Object.entries(map)) (byDay[real] || []).forEach(g => games.push({
    ...g, date: iso(off) + g.date.slice(10),
    ...(off >= 1 ? { status: "FIXTURE", homeScore: null, awayScore: null } : {})
  }));
  return JSON.stringify({ games });
}
const SIM = simJson();

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 60000 });
  const pageErrors = [];
  const failed404 = new Set();

  async function open(base, { mobile = false, simulate = false, query = "" } = {}) {
    const page = await browser.newPage();
    await page.setViewport(mobile ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1440, height: 900 });
    page.on("pageerror", e => pageErrors.push(`${base}${mobile ? " mobile" : ""}: ${e.message}`));
    page.on("response", r => { if (r.status() === 404) failed404.add(r.url()); });
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (simulate && r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: SIM });
      r.continue();
    });
    await page.goto(base + "index.html" + query, { waitUntil: "networkidle0" });
    await sleep(300);
    return page;
  }
  async function typeSearch(page, text) {
    await page.bringToFront();
    await page.click("#search-input", { clickCount: 3 });
    await page.keyboard.press("Backspace");
    await page.type("#search-input", text, { delay: 5 });
    await sleep(1800);
  }
  const snapshot = async page => { await page.bringToFront(); return page.evaluate(() => ({
    cards: document.querySelectorAll("#games-container .fixture-card").length,
    // Round 3 rewords the "no officials" placeholder (upcoming vs. past), so placeholder text is excluded on both sides.
    officials: [...document.querySelectorAll("#games-container .official-name")].map(e => e.textContent.trim()).filter(t => !/^(Nöfn dómara eru birt|Engar upplýsingar um dómara)/.test(t)).join("|"),
    suggestions: [...document.querySelectorAll(".search-suggestion")].map(e => e.dataset.name).join("|"),
    profile: !!document.querySelector(".referee-profile-button"),
    years: [...document.querySelectorAll("[data-search-year-toggle]")].map(e => e.dataset.searchYearToggle + ":" + e.querySelector(".search-year-count")?.textContent.trim()).join(","),
    reports: document.querySelectorAll("#games-container .match-report-button").length,
    vs: document.querySelectorAll("#games-container .vs-button").length,
    // 2022 results (3.4): how many (the search's own year count) and their
    // report buttons, by the match's KSÍ season
    cards2022: Number(document.querySelector('[data-search-year-toggle="2022"] .search-year-count')?.textContent.trim() || 0),
    reports2022: [...document.querySelectorAll("#games-container .match-report-button[data-match-id]")].filter(b => {
      const g = allGames.find(x => String(x.id) === b.dataset.matchId);
      return g && String(g.season || g.date.slice(0, 4)) === "2022";
    }).length,
  })); };

  // ---------- 1. Search parity: production vs preview ----------
  const searches = ["Vilhjálmur Alvar Þórarinsson", "Víkingur R.", "Besta deild karla", "Mjólkurbikar", "KR", "Fram", "Helgi", "Jóhann Ingi Jónsson", "hvenær dæmdi Vilhjálmur síðast hjá Fram"];
  const base = await open(BASELINE), prev = await open(PREVIEW);
  for (const term of searches) {
    await typeSearch(base, term); await typeSearch(prev, term);
    const a = await snapshot(base), b = await snapshot(prev);
    // 3.4: Leikskýrsla buttons on 2022 matches are new (verified match by match
    // on 2026-12-17) – the only difference allowed: every 2022 result has one,
    // and the report count differs by exactly those buttons
    const differing = ["cards", "officials", "suggestions", "profile", "years", "reports", "vs"].filter(k => a[k] !== b[k])
      .filter(k => !(k === "reports" && b.reports - a.reports === b.reports2022 - a.reports2022));
    const same = differing.length === 0 && b.cards2022 === a.cards2022 && b.reports2022 === b.cards2022;
    check(`search parity "${term}"`, same && a.cards > 0, `cards ${a.cards}→${b.cards}, years [${b.years}], reports ${a.reports}→${b.reports} (2022: ${a.reports2022}→${b.reports2022} of ${b.cards2022}), profile ${b.profile}${same ? "" : "; differs: " + differing.map(k => `${k} ${String(a[k]).slice(0, 60)} → ${String(b[k]).slice(0, 60)}`).join("; ")}`);
  }
  await base.close(); await prev.close();

  // ---------- 2. Day-view parity with simulated fixtures ----------
  const baseSim = await open(BASELINE, { simulate: true }), prevSim = await open(PREVIEW, { simulate: true });
  for (const tab of [0, 1, 2, 3, 4]) {
    for (const gender of ["all", "Female"]) {
      for (const p of [baseSim, prevSim]) {
        await p.bringToFront();
        if (p === prevSim) {
          // Preview desktop: gender lives in the "Allir leikir" day filter
          await p.evaluate(g => {
            if (g === "all") return document.querySelector("[data-day-filter-reset]")?.click();
            const opt = document.querySelector(`[data-day-filter-gender="${g}"]`);
            // Empty days show no filter; fall back to the shared (hidden) gender control
            if (selectedGender !== g) (opt || document.querySelector(`.gender-dropdown-option[data-gender="${g}"]`)).click();
          }, gender);
        } else {
          await p.evaluate((g) => document.querySelector(`.gender-dropdown-option[data-gender="${g}"]`).click(), gender);
        }
        await p.evaluate(i => document.querySelectorAll(".date-tab")[i].click(), tab);
        await sleep(250);
      }
      const a = await snapshot(baseSim), b = await snapshot(prevSim);
      check(`day parity tab ${tab - 2} gender ${gender}`, a.cards === b.cards && a.officials === b.officials, `${a.cards}→${b.cards} cards`);
    }
  }
  await prevSim.evaluate(() => document.querySelector("[data-day-filter-reset]")?.click());
  await baseSim.close();

  // ---------- 3. Preview interactions (desktop) ----------
  const p = prevSim;
  await p.bringToFront();
  await p.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(250);
  let s = await snapshot(p);
  // Desktop "Allir leikir" day filter (replaces the gender dropdown + chips)
  const filterMenu = await p.evaluate(() => {
    const dayComps = [...new Set([...document.querySelectorAll(".competition-group")].map(g => g.dataset.competition))].sort();
    const options = [...document.querySelectorAll("[data-day-filter-competition]")].map(o => o.dataset.dayFilterCompetition);
    return {
      label: document.querySelector(".day-filter-label")?.textContent.trim(),
      inHeader: !!document.querySelector(".day-header .day-filter"),
      genders: [...document.querySelectorAll("[data-day-filter-gender]")].map(o => o.dataset.dayFilterGender),
      dayComps, options,
      chipsVisible: [...document.querySelectorAll(".competition-chip")].some(c => c.getClientRects().length),
    };
  });
  check("desktop filter: one 'Allir leikir' dropdown in the day heading", filterMenu.inHeader && filterMenu.label === "Allir leikir", filterMenu.label);
  check("desktop filter: men's/women's options", filterMenu.genders.join() === "Male,Female");
  check("desktop filter: competitions are exactly those on the selected day",
    filterMenu.options.length > 1 && JSON.stringify(filterMenu.options.slice().sort()) === JSON.stringify(filterMenu.dayComps), `${filterMenu.options.length} options`);
  check("desktop filter: no visible competition chips", !filterMenu.chipsVisible);

  await p.click(".day-filter-button"); await sleep(150);
  const opened = await p.evaluate(() => ({ open: !document.querySelector(".day-filter-menu").hidden, expanded: document.querySelector(".day-filter-button").getAttribute("aria-expanded") }));
  await p.keyboard.press("Escape"); await sleep(150);
  const escaped = await p.evaluate(() => ({ closed: document.querySelector(".day-filter-menu").hidden, focus: document.activeElement.classList.contains("day-filter-button") }));
  check("desktop filter: opens, and Escape closes it back to the button", opened.open && opened.expanded === "true" && escaped.closed && escaped.focus);

  await p.click(".day-filter-button"); await sleep(150);
  await p.click("[data-day-filter-competition]"); await sleep(250);
  const filtered = await p.evaluate(() => ({
    cards: document.querySelectorAll(".fixture-card").length,
    count: Number(document.querySelector("[data-day-filter-competition].is-selected .day-filter-option-count").textContent),
    groups: document.querySelectorAll(".competition-group").length,
    label: document.querySelector(".day-filter-label").textContent.trim(),
    selected: selectedCompetition,
    active: document.querySelector(".day-filter").classList.contains("is-active"),
    clear: !!document.querySelector(".day-filter-clear"),
    closed: document.querySelector(".day-filter-menu").hidden }));
  check("desktop filter: competition filters cards (existing logic)", filtered.cards === filtered.count && filtered.groups === 1 && filtered.closed, JSON.stringify(filtered));
  check("desktop filter: active filter is shown on the button, with a reset", filtered.active && filtered.clear && filtered.label === filtered.selected, filtered.label);

  await p.evaluate(() => document.querySelector('[data-day-filter-gender="Female"]').click()); await sleep(250);
  const both = await p.evaluate(() => ({
    cards: document.querySelectorAll(".fixture-card").length,
    expected: allGames.filter(g => getGameDateKey(g.date) === getDateKey(getDateForOffset(selectedDayOffset)) && g.gender === "Female" && cleanCompetitionName(g.competition) === selectedCompetition).length,
    label: document.querySelector(".day-filter-label").textContent.trim(),
    sheetLabel: document.querySelector("#gender-dropdown-label").textContent.trim() }));
  check("desktop filter: gender + competition combine", both.cards === both.expected && both.label.startsWith("Konur · ") && both.sheetLabel === "Konur", JSON.stringify(both));

  await p.click(".day-filter-clear"); await sleep(250);
  const reset = await p.evaluate(() => ({ label: document.querySelector(".day-filter-label").textContent.trim(), active: document.querySelector(".day-filter").classList.contains("is-active"), g: selectedGender, c: selectedCompetition }));
  check("desktop filter: reset restores 'Allir leikir' and all cards", (await snapshot(p)).cards === s.cards && reset.label === "Allir leikir" && !reset.active && reset.g === "all" && reset.c === "all", JSON.stringify(reset));

  const dayHeader = await p.$eval(".day-header", e => e.textContent.replace(/\s+/g, " ").trim());
  // 3.6: the day heading names the day and the date only – no match count (owner's request)
  check("day header shows label + date, no match count", /Í dag .*\d+\. \S+/.test(dayHeader) && !/\d+ leik/.test(dayHeader) && !(await p.$(".day-header .day-count")), dayHeader);

  const sidebar = await p.evaluate(() => {
    const mins = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
    const times = [...document.querySelectorAll(".sb-panel-day .sb-referee-time")].map(e => mins(e.textContent.trim()));
    return {
      title: document.querySelector(".sb-panel-day .sb-panel-title")?.textContent.trim(),
      refs: document.querySelectorAll(".sb-referee").length,
      chronological: times.every((t, i) => !i || t >= times[i - 1]),
      removed: !document.querySelector(".sb-day-count, .sb-subtitle, .sb-table, .sb-shortcut") &&
        !/með birt dómarateymi|Aðaldómarar/.test(document.querySelector("#sidebar").textContent),
      panels: [...document.querySelectorAll(".sb-panel-title")].map(e => e.textContent.trim()),
    };
  });
  // This round: the day panel lost its match count, the "Aðaldómarar" subheading,
  // and the standings and competition panels left the sidebar (intentional).
  check("sidebar: 'Dómarar dagsins' lists referees in kickoff order", sidebar.title === "Dómarar dagsins" && sidebar.chronological, JSON.stringify(sidebar));
  check("sidebar: no match count, standings table or competition picker", sidebar.removed && !sidebar.panels.some(t => /Staðan|Keppnir/.test(t)), sidebar.panels.join(" | "));
  // 3.2.5: Dómarar dagsins is always today, whatever day tab is selected
  const dayPanel = () => p.$eval(".sb-panel-day", e => e.textContent.replace(/\s+/g, " ").trim());
  const todayPanel = await dayPanel();
  await p.evaluate(() => document.querySelectorAll(".date-tab")[3].click()); await sleep(300);
  const tomorrowPanel = await dayPanel();
  await p.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(300);
  check("sidebar: Dómarar dagsins stays on today when another day is selected", tomorrowPanel === todayPanel && /^Dómarar dagsins/.test(tomorrowPanel), JSON.stringify([todayPanel, tomorrowPanel]).slice(0, 300));
  const mainRefs = await p.$$eval(".fixture-card .official-row.is-referee", e => e.length);
  check("Dómarar dagsins lists every main referee", sidebar.refs === mainRefs, `${sidebar.refs} vs ${mainRefs}`);

  // referee name in card -> name menu (3.2.1) -> Sýna alla leiki -> search
  const refName = await p.$eval(".fixture-card .official-link", e => e.dataset.searchTerm);
  await p.click(".fixture-card .official-link"); await sleep(400);
  const menuOnly = await p.evaluate(() => ({ menu: !document.getElementById("official-menu")?.hidden, value: document.querySelector("#search-input").value }));
  await p.evaluate(() => document.querySelector('#official-menu .official-menu-item[data-action="games"]').click()); await sleep(1800);
  const afterClick = await p.evaluate(() => ({ value: document.querySelector("#search-input").value, cards: document.querySelectorAll(".fixture-card").length, years: document.querySelectorAll("[data-search-year-toggle]").length }));
  check("clicking a referee name opens its menu (no search); Sýna alla leiki opens their history", menuOnly.menu && menuOnly.value === "" && afterClick.value === refName && afterClick.cards > 0 && afterClick.years > 0, `${refName}: ${JSON.stringify(menuOnly)} ${afterClick.cards} cards`);

  // profile button (search a referee that has a profile)
  await typeSearch(p, "Jóhann Ingi");
  await p.click(".search-suggestion"); await sleep(600);
  await p.click(".referee-profile-button"); await sleep(800);
  check("referee profile opens", await p.evaluate(() => !!document.querySelector(".referee-profile-card-v2, .referee-profile-card, .referee-profile-overlay-v2")));
  await p.evaluate(() => document.querySelector(".referee-profile-back")?.click()); await sleep(300);

  // clear search restores day
  await typeSearch(p, "Vilhjálmur");
  await p.evaluate(() => document.querySelector(".search-suggestion")?.click()); await sleep(600);
  await p.click("#search-clear"); await sleep(500);
  const restored = await p.evaluate(() => ({ active: [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")), header: !!document.querySelector(".day-header") }));
  check("clearing search restores the day view", restored.header && restored.active === 2, JSON.stringify(restored));

  // match report
  await p.click(".fixture-card .match-report-button"); await sleep(800);
  check("match report opens", await p.$eval("#match-report-overlay", e => !e.hidden && e.querySelector(".match-report-timeline") !== null));
  await p.click("#match-report-close"); await sleep(200);

  // standings from card + header + sidebar
  await p.click(".fixture-card .standings-trigger"); await sleep(600);
  check("card competition opens standings", await p.evaluate(() => !!document.querySelector(".standings-overlay")));
  await p.evaluate(() => closeStandings()); await sleep(400);
  await p.click(".site-nav [data-open-standings]"); await sleep(300);
  check("header 'Stöðutöflur' opens the standings table directly", await p.evaluate(() => !!document.querySelector(".standings-overlay .st-table") && !document.querySelector(".standings-menu-overlay, .st-back")));
  await p.evaluate(() => closeStandingsMenu()); await sleep(300);

  // VS card on tomorrow's fixtures
  await p.evaluate(() => document.querySelectorAll(".date-tab")[3].click()); await sleep(300);
  const vsCount = await p.$$eval(".vs-button", e => e.length);
  await p.click(".vs-button"); await sleep(800);
  check("VS card opens for upcoming fixture", vsCount > 0 && await p.evaluate(() => !!document.querySelector(".vs-card-overlay")), `${vsCount} VS buttons`);
  await p.evaluate(() => typeof closeVsCard === "function" && closeVsCard()); await sleep(300);

  // (i) opens Um Dómarar; no hamburger menu; no laws link anywhere
  await p.click("#aboutButton"); await sleep(300);
  const menu = await p.evaluate(() => ({ open: document.querySelector("#aboutOverlay").classList.contains("open"), noMenu: !document.querySelector("#menuOverlay, #menuButton"), laws: document.body.innerHTML.includes("laws.html") || /Knattspyrnulög/.test(document.body.innerText) }));
  check("(i) opens Um Dómarar, no hamburger menu, no Knattspyrnulögin link", menu.open && menu.noMenu && !menu.laws, JSON.stringify(menu));
  await p.close();

  // ---------- 4. Mobile ----------
  const m = await open(PREVIEW, { mobile: true, simulate: true });
  // The bar floats (this round): rounded, inset from the screen edges and lifted
  // 10px above the bottom edge (or above the iPhone home indicator).
  const dock = await m.evaluate(() => { const e = document.querySelector(".date-tabs"), r = e.getBoundingClientRect(); return { pos: getComputedStyle(e).position, radius: parseFloat(getComputedStyle(e).borderTopLeftRadius), left: r.left, right: innerWidth - r.right, bottom: innerHeight - r.bottom, height: r.height }; });
  check("mobile: date bar fixed near the bottom, floating, compact", dock.pos === "fixed" && dock.bottom >= 8 && dock.bottom <= 14 && dock.left >= 6 && dock.right >= 6 && dock.radius >= 16 && dock.height <= 64, JSON.stringify(dock));
  check("mobile: sidebar not rendered", await m.$eval("#sidebar", e => e.children.length === 0 && getComputedStyle(e).display === "none"));
  await m.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(300);
  const overlap = await m.evaluate(() => { const dockTop = document.querySelector(".date-tabs").getBoundingClientRect().top; const footer = document.querySelector(".site-footer")?.getBoundingClientRect() || { bottom: 0 }; const cards = [...document.querySelectorAll(".fixture-card")]; const last = cards[cards.length - 1].getBoundingClientRect(); return { dockTop, footerBottom: footer.bottom, lastCardBottom: last.bottom }; });
  check("mobile: dock never covers last card/footer", overlap.lastCardBottom <= overlap.dockTop && (overlap.footerBottom === 0 || overlap.footerBottom <= overlap.dockTop + 0.5), JSON.stringify(overlap));
  const dockStill = await m.evaluate(() => { const r = document.querySelector(".date-tabs").getBoundingClientRect(); return getComputedStyle(document.querySelector(".date-tabs")).visibility === "visible" && r.bottom <= innerHeight && innerHeight - r.bottom <= 14; });
  check("mobile: dock stays visible while scrolled", dockStill);
  const officialsVisible = await m.evaluate(() => [...document.querySelectorAll(".official-name")].every(e => { const s = getComputedStyle(e); return s.display !== "none" && s.visibility !== "hidden" && e.getBoundingClientRect().height > 0; }));
  check("mobile: every official name visible", officialsVisible);
  // dock tab works
  await m.evaluate(() => window.scrollTo(0, 0));
  await m.tap(".date-tab:nth-child(5)"); await sleep(400); // nth-child counts the indicator div
  check("mobile: tapping dock tab changes day", (await m.$eval(".day-title-label", e => e.textContent.trim())) === "Á morgun");
  // swipe left -> next day
  const box = await m.$eval("#games-container", e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: Math.max(r.y + 200, 300) }; });
  await m.touchscreen.touchStart(box.x + 120, box.y);
  for (let i = 1; i <= 8; i++) await m.touchscreen.touchMove(box.x + 120 - i * 30, box.y);
  await m.touchscreen.touchEnd(); await sleep(500);
  check("mobile: swipe changes day", (await m.$eval(".day-title-label", e => e.textContent.trim())) !== "Á morgun", await m.$eval(".day-title-label", e => e.textContent.trim()));
  // match report hides dock
  await m.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(300);
  await m.evaluate(() => document.querySelector(".match-report-button").click()); await sleep(800);
  check("mobile: dock hidden behind match report", await m.$eval(".date-tabs", e => getComputedStyle(e).visibility === "hidden"));
  await m.close();

  // narrow phones: no horizontal overflow
  for (const w of [320, 360, 390, 430]) {
    const n = await browser.newPage();
    await n.setViewport({ width: w, height: 800, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await n.setRequestInterception(true);
    n.on("request", r => r.url().includes("cloudflareinsights") ? r.abort() : r.url().includes("data/games.json") ? r.respond({ status: 200, contentType: "application/json", body: SIM }) : r.continue());
    await n.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    const ov = await n.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`no horizontal overflow at ${w}px`, ov <= 0, `overflow ${ov}px`);
    await n.close();
  }

  // ---------- DESKTOP CARD: centred match; centred DÓMARATEYMI heading; the referee team
  //            as a stacked list (full roles), the main referee on a soft filled row ----------
  {
    const x = await open(PREVIEW, { simulate: true });
    await x.bringToFront();
    const exp = await x.evaluate(() => {
      const cards = [...document.querySelectorAll(".fixture-card")];
      const full = cards.filter(c => c.querySelectorAll(".official-row:not(.official-row-pending)").length >= 3);
      return {
        cards: full.length,
        heading: cards.every(c => { const h = c.querySelector(".officials-title"), hr = h.getBoundingClientRect(), cr = c.getBoundingClientRect();
          return getComputedStyle(h).display !== "none" && /Dómarateymi/i.test(h.textContent) && Math.abs((hr.left + hr.right) / 2 - (cr.left + cr.right) / 2) < 3; }),
        meta: (() => { const c = cards[0], r = s => c.querySelector(s).getBoundingClientRect();
          return r(".fixture-when").right <= r(".fixture-competition").left + 1 && r(".fixture-competition").right <= r(".fixture-venue").left + 1; })(),
        // This round: no referee pictures on match cards (sidebar and profiles keep them)
        noPictures: !document.querySelector("#games-container .official-avatar, #games-container .official-row img"),
        aligned: full.every(c => new Set([...c.querySelectorAll(".official-row:not(.official-row-pending) .official-name")].map(n => Math.round(n.getBoundingClientRect().left))).size === 1),
        referee: full.every(c => {
          const ref = c.querySelector(".official-row.is-referee"), other = c.querySelector(".official-row:not(.is-referee)");
          const cs = e => getComputedStyle(e);
          // 3.2.5: no filled row – the hierarchy is typographic; every
          // role label in the same green capitals
          return cs(ref).backgroundColor === "rgba(0, 0, 0, 0)" &&
            parseFloat(cs(ref.querySelector(".official-name")).fontSize) > parseFloat(cs(other.querySelector(".official-name")).fontSize) &&
            cs(ref.querySelector(".official-role")).color === cs(other.querySelector(".official-role")).color &&
            /^DÓMARI$/.test(ref.querySelector(".official-role").innerText.trim());
        }),
        truncated: [...document.querySelectorAll(".fixture-card .official-name")].filter(n => n.scrollWidth > n.clientWidth + 1 || getComputedStyle(n).textOverflow === "ellipsis").map(n => n.textContent.trim()),
      };
    });
    check("desktop card: centred 'Dómarateymi' heading on every card", exp.heading);
    check("desktop card: date/time left, competition centre, venue right", exp.meta);
    check("desktop card: no referee pictures on match cards", exp.noPictures);
    check("desktop card: every official's name starts on the same line", exp.aligned, `${exp.cards} cards`);
    check("desktop card: main referee without a box, green DÓMARI like every role, larger name", exp.referee);
    check("desktop card: long names wrap, never truncated", exp.truncated.length === 0, exp.truncated.join(", ") || "none");
    await x.close();
  }

  // ---------- DESKTOP CARD: stacked referee team, rows and contrast ----------
  {
    const d = await open(PREVIEW, { simulate: true });
    await d.bringToFront();
    const cardInfo = await d.evaluate(() => {
      const cards = [...document.querySelectorAll(".fixture-card")];
      const rowsOk = cards.every(card => {
        const rows = [...card.querySelectorAll(".official-row:not(.official-row-pending):not(.is-referee)")];
        return rows.every((row, i) => {
          const role = row.querySelector(".official-role").getBoundingClientRect();
          const name = row.querySelector(".official-name").getBoundingClientRect();
          const prev = i ? rows[i - 1].getBoundingClientRect() : null;
          return role.right <= name.left + 1 && (!prev || row.getBoundingClientRect().top >= prev.bottom - 1);
        });
      });
      const names = [...document.querySelectorAll(".fixture-card .official-name")];
      const wrapped = names.filter(n => {
        const lh = parseFloat(getComputedStyle(n).lineHeight);
        return n.getBoundingClientRect().height > lh * 1.5;
      }).map(n => n.textContent.trim());
      const first = cards[0];
      const teams = first.querySelector(".teams").getBoundingClientRect();
      const officials = first.querySelector(".officials").getBoundingClientRect();
      const ref = first.querySelector(".official-row.is-referee");
      const other = first.querySelector(".official-row:not(.is-referee)");
      const cs = el => getComputedStyle(el);
      const logo = first.querySelector(".team-logo").getBoundingClientRect();
      const officialsInData = cards.reduce((n, c) => n + c.querySelectorAll(".official-row:not(.official-row-pending)").length, 0);
      return {
        cards: cards.length, rowsOk, wrapped,
        stackedCentred: officials.top >= teams.bottom - 1 &&
          Math.abs((officials.left + officials.right) / 2 - (teams.left + teams.right) / 2) < 3,
        fullRoles: [...first.querySelectorAll(".official-row:not(.is-referee) .official-role")].map(r => r.innerText.trim()),
        refRoleColor: cs(ref.querySelector(".official-role")).color,
        otherRoleColor: cs(other.querySelector(".official-role")).color,
        refNameWeight: Number(cs(ref.querySelector(".official-name")).fontWeight),
        otherNameWeight: Number(cs(other.querySelector(".official-name")).fontWeight),
        refNameColor: cs(ref.querySelector(".official-name")).color,
        otherNameColor: cs(other.querySelector(".official-name")).color,
        links: document.querySelectorAll(".fixture-card .official-link").length,
        officialsInData,
        logo: logo.width,
        mobileControlsHidden: getComputedStyle(document.querySelector(".search-filter-button")).display === "none" &&
          getComputedStyle(document.querySelector(".standings-icon-button")).display === "none",
        oldControlsHidden: getComputedStyle(document.querySelector(".top-controls-row")).display === "none" &&
          getComputedStyle(document.querySelector(".competition-filter")).display === "none",
        // 3.6: from 1100px the search is in the header and the day tabs take
        // its place at the top of the page; below that, directly under the search
        daysUnderSearch: (() => {
          const s = document.querySelector(".search-row").getBoundingClientRect(), t = document.querySelector(".date-tabs").getBoundingClientRect();
          if (innerWidth >= 1100) {
            const h = document.querySelector(".site-header").getBoundingClientRect();
            return Boolean(document.querySelector(".site-header .search-row")) && s.bottom <= h.bottom &&
              document.querySelector("main.app").firstElementChild === document.querySelector(".date-tabs") && t.top >= h.bottom && t.top - h.bottom <= 32;
          }
          return t.top >= s.bottom && t.top - s.bottom <= 24;
        })(),
        dayFilterVisible: !!document.querySelector(".day-filter")?.getClientRects().length,
      };
    });
    check("desktop card: officials in role–name rows", cardInfo.rowsOk, `${cardInfo.cards} cards`);
    check("desktop card: no referee name wraps at 1440px", cardInfo.wrapped.length === 0, cardInfo.wrapped.join(", ") || "all single-line");
    check("desktop card: stacked team centred under the match", cardInfo.stackedCentred);
    // 3.2.5: role labels are shown in capitals (text-transform), so compare case-insensitively
    check("desktop card: full role names", cardInfo.fullRoles.some(r => r.toLowerCase() === "aðstoðardómari 1") && !cardInfo.fullRoles.some(r => r.toLowerCase() === "ad1"), cardInfo.fullRoles.join(", "));
    check("desktop card: main referee distinguishable (by its name: larger, bolder; role labels alike)", cardInfo.refRoleColor === cardInfo.otherRoleColor && cardInfo.refNameWeight > cardInfo.otherNameWeight,
      `role ${cardInfo.refRoleColor} vs ${cardInfo.otherRoleColor}, weight ${cardInfo.refNameWeight} vs ${cardInfo.otherNameWeight}`);
    // Softer hierarchy (this round): other officials use the secondary text colour on purpose;
    // their readability is covered by the contrast check below (otherName ≥ 4.5:1).
    check("desktop card: every referee name is clickable", cardInfo.links === cardInfo.officialsInData, `${cardInfo.links}/${cardInfo.officialsInData}`);
    // Round 3: stacked scoreboard rows use 34px logos (was 48px in round 2) – intentional design change.
    check("desktop card: club logos shown at scoreboard size (≥ 32px)", cardInfo.logo >= 32, `${cardInfo.logo}px`);
    check("desktop: mobile icons hidden, search in the header and the day selector at the top of the page (3.6), filters in one dropdown",
      cardInfo.mobileControlsHidden && cardInfo.oldControlsHidden && cardInfo.daysUnderSearch && cardInfo.dayFilterVisible);

    // contrast of secondary text (WCAG relative luminance)
    const contrast = await d.evaluate(() => {
      const rgb = c => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const card = "rgb(21, 25, 29)", page = "rgb(14, 17, 20)";
      const pick = sel => getComputedStyle(document.querySelector(sel)).color;
      return {
        role: ratio(pick(".fixture-card .official-row:not(.is-referee) .official-role"), card),
        otherName: ratio(pick(".fixture-card .official-row:not(.is-referee) .official-name"), card),
        venue: ratio(pick(".fixture-card .fixture-venue"), card),
        sidebarMeta: ratio(pick(".sb-panel-meta"), page),
        sidebarSecondary: ratio(pick(".sb-referee-game"), page),
      };
    });
    const minC = Math.min(...Object.values(contrast));
    check("contrast: secondary text ≥ 4.5:1 (WCAG AA)", minC >= 4.5, Object.entries(contrast).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", "));

    // Referee statistics left the homepage (they live on Hverjir dæma hvar?) – intentional.
    const panelTitles = await d.$$eval(".sb-panel-title", e => e.map(x => x.textContent.trim()));
    check("sidebar: no referee statistics panel on the homepage", panelTitles.length > 0 && !panelTitles.some(t => /Flestir leikir/.test(t)) && !(await d.$(".sb-ranking")), panelTitles.join(" | "));
    await d.close();

    // tablet: narrower card stacks officials under the match
    const t = await browser.newPage();
    await t.setViewport({ width: 900, height: 1100 });
    await t.setRequestInterception(true);
    t.on("request", r => r.url().includes("cloudflareinsights") ? r.abort() : r.url().includes("data/games.json") ? r.respond({ status: 200, contentType: "application/json", body: SIM }) : r.continue());
    await t.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    const stacked = await t.evaluate(() => { const c = document.querySelector(".fixture-card"); return c.querySelector(".officials").getBoundingClientRect().top >= c.querySelector(".teams").getBoundingClientRect().bottom - 1; });
    check("tablet card: officials stack below match", stacked);
    await t.close();
  }

  // ---------- ROUND 2: mobile search row + filter sheet ----------
  {
    const mm = await open(PREVIEW, { mobile: true, simulate: true });
    await mm.bringToFront();
    const row = await mm.evaluate(() => {
      const box = document.querySelector(".search-box").getBoundingClientRect();
      const filter = document.querySelector("#filter-toggle").getBoundingClientRect();
      const st = document.querySelector(".standings-icon-button");
      const sr = st.getBoundingClientRect();
      return {
        filterInside: filter.left >= box.left && filter.right <= box.right && filter.top >= box.top && filter.bottom <= box.bottom,
        filterRight: filter.left > box.left + box.width / 2,
        standingsBeside: sr.left >= box.right && Math.abs(sr.top - box.top) < 2,
        standingsLabel: st.getAttribute("aria-label"),
        filterLabel: document.querySelector("#filter-toggle").getAttribute("aria-label"),
        controlsHidden: getComputedStyle(document.querySelector(".top-controls-row")).display === "none" && getComputedStyle(document.querySelector(".competition-filter")).display === "none",
        footerHidden: !document.querySelector(".site-footer") || getComputedStyle(document.querySelector(".site-footer")).display === "none",
        aboutHasFooterInfo: /Útgáfa 3\.6/.test(document.querySelector(".about-content").textContent) && /KSÍ/.test(document.querySelector(".about-content").textContent),
        indicator: document.querySelector("#filter-toggle").classList.contains("is-active"),
        cards: document.querySelectorAll(".fixture-card").length,
      };
    });
    check("mobile: filter icon inside right side of search field", row.filterInside && row.filterRight);
    check("mobile: standings icon button beside search field, labelled", row.standingsBeside && row.standingsLabel === "Opna stöðutöflur", row.standingsLabel);
    check("mobile: 'Allir leikir' dropdown and chips removed from view", row.controlsHidden);
    check("mobile: info footer hidden, its info in Um Dómarar", row.footerHidden && row.aboutHasFooterInfo);
    check("mobile: no filter indicator by default", !row.indicator && row.filterLabel === "Sía leiki");

    await mm.tap("#filter-toggle"); await sleep(450);
    const sheet = await mm.evaluate(() => {
      const el = document.querySelector("#filter-sheet");
      const r = el.getBoundingClientRect();
      return {
        open: !el.hidden && el.classList.contains("is-open") && Math.abs(r.bottom - innerHeight) < 1,
        expanded: document.querySelector("#filter-toggle").getAttribute("aria-expanded"),
        dockHidden: getComputedStyle(document.querySelector(".date-tabs")).visibility === "hidden",
        genders: [...el.querySelectorAll("[data-draft-gender]")].map(b => b.textContent.trim()).join("/"),
        comps: [...el.querySelectorAll("[data-draft-competition]")].map(b => b.dataset.draftCompetition),
        reset: !!el.querySelector("[data-sheet-reset]") && /Hreinsa/.test(el.textContent),
        apply: /Sýna leiki/.test(el.querySelector("[data-sheet-apply]")?.textContent || ""),
        role: el.getAttribute("role"), modal: el.getAttribute("aria-modal"),
      };
    });
    const expectedComps = await mm.evaluate(() => new Set(upcomingGames.map(g => cleanCompetitionName(g.competition))).size);
    check("filter sheet opens from the bottom as a dialog", sheet.open && sheet.expanded === "true" && sheet.role === "dialog" && sheet.modal === "true");
    check("filter sheet: Allir / Karlar / Konur", sheet.genders === "Allir/Karlar/Konur", sheet.genders);
    check("filter sheet: competitions from available data", sheet.comps[0] === "all" && sheet.comps.length - 1 === expectedComps, `${sheet.comps.length - 1} competitions`);
    check("filter sheet: Hreinsa and Sýna leiki present", sheet.reset && sheet.apply);
    check("filter sheet hides the fixed date bar", sheet.dockHidden);

    // Konur -> apply -> must equal the existing gender filter (Female)
    await mm.tap('[data-draft-gender="Female"]'); await sleep(150);
    const preview = await mm.$eval("[data-sheet-apply] .sheet-button-count", e => Number(e.textContent.replace(/\D/g, "")));
    await mm.tap("[data-sheet-apply]"); await sleep(500);
    const afterKonur = await mm.evaluate(() => ({
      cards: [...document.querySelectorAll(".fixture-card")].length,
      expected: allGames.filter(g => getGameDateKey(g.date) === getDateKey(getDateForOffset(selectedDayOffset)) && g.gender === "Female").length,
      indicator: document.querySelector("#filter-toggle").classList.contains("is-active"),
      dot: getComputedStyle(document.querySelector(".filter-dot")).opacity,
      label: document.querySelector("#gender-dropdown-label").textContent.trim(),
      sheetClosed: !document.querySelector("#filter-sheet").classList.contains("is-open"),
      dockBack: getComputedStyle(document.querySelector(".date-tabs")).visibility === "visible",
    }));
    check("filter Konur shows only women's games (existing logic)", afterKonur.cards === afterKonur.expected && afterKonur.cards === preview && afterKonur.cards > 0, `${afterKonur.cards} cards, sheet preview ${preview}`);
    check("active filter shows green indicator", afterKonur.indicator && afterKonur.dot === "1");
    check("sheet and desktop dropdown share state", afterKonur.label === "Konur", afterKonur.label);
    check("sheet closes and date bar returns after apply", afterKonur.sheetClosed && afterKonur.dockBack);

    // competition selection
    await mm.tap("#filter-toggle"); await sleep(450);
    const comp = await mm.evaluate(() => [...document.querySelectorAll("[data-draft-competition]")]
      .find(b => b.dataset.draftCompetition !== "all" && Number(b.querySelector(".sheet-option-count").textContent) > 0)?.dataset.draftCompetition);
    await mm.evaluate(c => document.querySelector(`[data-draft-competition="${CSS.escape(c)}"]`).click(), comp); await sleep(150);
    await mm.tap("[data-sheet-apply]"); await sleep(500);
    const afterComp = await mm.evaluate(c => {
      const cards = [...document.querySelectorAll(".fixture-card")];
      return { n: cards.length, ok: cards.every(card => card.querySelector(".standings-trigger-text").textContent.trim() === c) };
    }, comp);
    check("competition selection filters cards", afterComp.n > 0 && afterComp.ok, `${comp}: ${afterComp.n} cards`);

    // filter persists across days
    await mm.evaluate(() => document.querySelectorAll(".date-tab")[3].click()); await sleep(400);
    const persisted = await mm.evaluate(c => {
      const cards = [...document.querySelectorAll(".fixture-card")];
      return { indicator: document.querySelector("#filter-toggle").classList.contains("is-active"),
        ok: cards.every(card => card.querySelector(".standings-trigger-text").textContent.trim() === c),
        empty: !!document.querySelector(".empty-day"), n: cards.length };
    }, comp);
    check("filter stays active when changing day", persisted.indicator && persisted.ok, persisted.n ? `${persisted.n} cards` : "empty-state with filter message");
    await mm.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(400);

    // backdrop closes without applying draft changes
    await mm.tap("#filter-toggle"); await sleep(450);
    await mm.tap('[data-draft-gender="Male"]'); await sleep(100);
    await mm.mouse.click(195, 60); await sleep(400);
    const discarded = await mm.evaluate(() => ({ g: selectedGender, closed: document.querySelector("#filter-sheet").hidden }));
    check("tapping backdrop closes sheet without applying", discarded.closed && discarded.g === "Female", JSON.stringify(discarded));

    // Escape closes
    await mm.tap("#filter-toggle"); await sleep(450);
    await mm.keyboard.press("Escape"); await sleep(400);
    check("Escape closes the sheet", await mm.$eval("#filter-sheet", e => e.hidden));

    // drag down on handle closes
    await mm.tap("#filter-toggle"); await sleep(450);
    const head = await mm.$eval(".sheet-head", e => { const r = e.getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2 }; });
    await mm.touchscreen.touchStart(head.x, head.y);
    for (let i = 1; i <= 6; i++) await mm.touchscreen.touchMove(head.x, head.y + i * 30);
    await mm.touchscreen.touchEnd(); await sleep(450);
    check("dragging the sheet down closes it", await mm.$eval("#filter-sheet", e => e.hidden));

    // Hreinsa + Sýna leiki -> back to all
    await mm.tap("#filter-toggle"); await sleep(450);
    await mm.tap("[data-sheet-reset]"); await sleep(100);
    await mm.tap("[data-sheet-apply]"); await sleep(500);
    const cleared = await mm.evaluate(() => ({ n: document.querySelectorAll(".fixture-card").length, indicator: document.querySelector("#filter-toggle").classList.contains("is-active"), g: selectedGender, c: selectedCompetition }));
    check("Hreinsa clears all filters", cleared.n === row.cards && !cleared.indicator && cleared.g === "all" && cleared.c === "all", JSON.stringify(cleared));

    // standings icon opens existing standings menu, dock hides
    await mm.tap(".standings-icon-button"); await sleep(400);
    const stand = await mm.evaluate(() => ({ table: !!document.querySelector(".standings-overlay .st-table"), dock: getComputedStyle(document.querySelector(".date-tabs")).visibility }));
    check("standings icon opens the standings table directly", stand.table && stand.dock === "hidden", JSON.stringify(stand));
    await mm.evaluate(() => closeStandingsMenu()); await sleep(200);

    // keyboard: dock hidden while typing, back on blur
    await mm.tap("#search-input"); await sleep(200);
    const dockWhileTyping = await mm.$eval(".date-tabs", e => getComputedStyle(e).visibility);
    await mm.evaluate(() => document.activeElement.blur()); await sleep(200);
    const dockAfter = await mm.$eval(".date-tabs", e => getComputedStyle(e).visibility);
    check("search keyboard: date bar hidden while typing, back after", dockWhileTyping === "hidden" && dockAfter === "visible");

    // mobile officials stay in vertical rows. The role sits left of the name, or above it
    // (main referee: photo + DÓMARI over the name, this round; rare long roles) – never on it.
    const mrows = await mm.evaluate(() => [...document.querySelectorAll(".fixture-card .official-row:not(.official-row-pending)")].every(r => {
      const a = r.querySelector(".official-role").getBoundingClientRect(), b = r.querySelector(".official-name").getBoundingClientRect();
      return (a.right <= b.left + 1 || a.bottom <= b.top + 1) && b.width > 0; }));
    check("mobile: role–name rows with every name visible", mrows);

    // page padding 12–16px and full-width cards
    const pad = await mm.evaluate(() => { const c = document.querySelector(".fixture-card").getBoundingClientRect(); return { left: c.left, right: innerWidth - c.right }; });
    check("mobile: page padding 12–16px, cards full width", pad.left >= 12 && pad.left <= 16 && Math.abs(pad.left - pad.right) < 1, JSON.stringify(pad));
    await mm.close();
  }

  // ---------- ROUND 2: gender filter parity on search (sheet vs production dropdown) ----------
  {
    const b0 = await open(BASELINE);
    await b0.bringToFront();
    await b0.evaluate(() => document.querySelector('.gender-dropdown-option[data-gender="Female"]').click());
    await typeSearch(b0, "Fram");
    const baseN = (await snapshot(b0)).cards;
    await b0.close();
    const m2 = await open(PREVIEW, { mobile: true });
    await m2.bringToFront();
    await m2.tap("#filter-toggle"); await sleep(450);
    await m2.tap('[data-draft-gender="Female"]'); await m2.tap("[data-sheet-apply]"); await sleep(400);
    await typeSearch(m2, "Fram");
    const prevN = (await snapshot(m2)).cards;
    check("sheet gender filter on search matches production dropdown", baseN === prevN && baseN > 0, `Fram + Konur: ${baseN} → ${prevN}`);
    await m2.close();
  }

  // ---------- 5. Other pages ----------
  const rs = await browser.newPage();
  rs.on("pageerror", e => pageErrors.push("referee-stats: " + e.message));
  await rs.setViewport({ width: 1440, height: 900 });
  await rs.goto(PREVIEW + "referee-stats.html", { waitUntil: "networkidle0" });
  check("referee-stats: no laws link, stadium photo removed", await rs.evaluate(() => !document.body.innerHTML.includes("laws.html") && getComputedStyle(document.body, "::before").backgroundImage === "none"));
  await rs.close();

  check("no JavaScript page errors", pageErrors.length === 0, pageErrors.join(" | "));
  console.log("404s:", [...failed404].join("\n      ") || "none");
  console.log(`\n${results.filter(r => r.ok).length}/${results.length} passed`);
  process.exitCode = results.every(r => r.ok) ? 0 : 1;
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
