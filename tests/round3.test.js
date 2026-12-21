// Round 3 suite (76 checks): game cards, search field, standings, referee profile, stats page.
const puppeteer = require("puppeteer-core");
const { PREVIEW, BASELINE, CHROME_PATH, readData } = require("./config");
const ARCHIVE = readData("archive-2026.json");
const { isReykjavikurmot, countsInStatistics } = require("./policy");
// Search lists every match; the profile leaves Reykjavíkurmót out (tests/policy.js)
const ALL_GAMES = readData("archive.json").games;
const rmMatches = (name, season) => ALL_GAMES.filter(g => isReykjavikurmot(g) && String(g.season || g.date.slice(0, 4)) === season && (g.officials || []).some(o => o.name === name)).length;
const profileCount = (searchCount, name, season) => String(Number(searchCount) - rmMatches(name, season));
const STANDINGS = readData("standings.json");
const STANDINGS23 = readData("standings-2023.json");
const STATS = readData("referee-stats.json");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 220 ? s.slice(0, 217) + "…" : s; };

// Simulated day (browser only): real archive days re-dated around today,
// plus one past and one upcoming real game with their officials removed
// to exercise both "no referee team" states.
function simJson() {
  const byDay = {};
  ARCHIVE.games.forEach(g => (byDay[g.date.slice(0, 10)] ||= []).push(g));
  const iso = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  const map = { "2026-08-28": -1, "2026-08-29": 0, "2026-08-30": 1, "2026-08-31": 2 };
  const games = [];
  for (const [real, off] of Object.entries(map)) (byDay[real] || []).forEach(g => games.push({
    ...g, date: iso(off) + g.date.slice(10),
    ...(off >= 1 ? { status: "FIXTURE", homeScore: null, awayScore: null, liveStatus: null } : {})
  }));
  const pastNoRefs = games.find(g => g.date.startsWith(iso(-1)));
  const futureNoRefs = games.find(g => g.date.startsWith(iso(1)));
  pastNoRefs.officials = []; futureNoRefs.officials = [];
  return { json: JSON.stringify({ games }), pastNoRefs, futureNoRefs };
}
const SIM = simJson();

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 90000 });
  const pageErrors = [];

  async function open(url, { mobile = false, width = null, simulate = false } = {}) {
    const page = await browser.newPage();
    await page.setViewport(mobile
      ? { width: width || 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { width: width || 1440, height: 950 });
    await page.bringToFront();
    page.on("pageerror", e => pageErrors.push(`${url}: ${e.message}`));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (simulate && r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: SIM.json });
      r.continue();
    });
    await page.goto(url, { waitUntil: "networkidle0" });
    await sleep(400);
    return page;
  }

  // ================= GAME CARDS =================
  // Production card layout: home | score or VS (+ Leikskýrsla) | away,
  // logo centred above each team name.
  const cardGeometry = page => page.evaluate(() => [...document.querySelectorAll(".fixture-card")].map(card => {
    const home = card.querySelector(".team-home"), away = card.querySelector(".team-away"), mid = card.querySelector(".versus");
    const r = el => el.getBoundingClientRect();
    const cx = el => { const b = r(el); return b.left + b.width / 2; };
    const centred = team => Math.abs(cx(team.querySelector(".team-logo")) - cx(team.querySelector(".team-name"))) < 2;
    const names = [...card.querySelectorAll(".team-name")];
    return {
      sideBySide: r(home).right <= r(mid).left + 1 && r(mid).right <= r(away).left + 1 && Math.abs(r(home).top - r(away).top) < 1,
      centred: centred(home) && centred(away),
      midCentred: Math.abs(cx(mid) - (r(home).left + r(away).right) / 2) < 3,
      namesFit: names.every(n => n.scrollWidth <= n.clientWidth + 1 && r(n).right <= r(card).right),
      officials: card.querySelectorAll(".official-row:not(.official-row-pending)").length,
      dataOfficials: Number(card.dataset.officials),
    };
  }));

  for (const [label, opts] of [["desktop", {}], ["mobile 390", { mobile: true }], ["mobile 320", { mobile: true, width: 320 }]]) {
    const p = await open(PREVIEW + "index.html", { ...opts, simulate: true });
    const g = await cardGeometry(p);
    check(`cards ${label}: home | centre | away side by side`, g.length > 0 && g.every(c => c.sideBySide), `${g.length} cards`);
    check(`cards ${label}: logos centred over names, score/VS centred`, g.every(c => c.centred && c.midCentred));
    check(`cards ${label}: team names never overflow or get cut off`, g.every(c => c.namesFit));
    check(`cards ${label}: one row per official in the data`, g.every(c => c.officials === c.dataOfficials));
    if (opts.width === 320) {
      // role left of the name, or above it (main referee with photo; rare long roles)
      const roles = await p.evaluate(() => [...document.querySelectorAll(".official-row:not(.official-row-pending)")].every(row => {
        const a = row.querySelector(".official-role").getBoundingClientRect(), b = row.querySelector(".official-name").getBoundingClientRect();
        return a.right <= b.left + 1 || a.bottom <= b.top + 1; }));
      check("cards 320: long roles (Dómaraeftirlitsmaður) never overlap names", roles);
      // Phones show "EM"; the full role stays in the markup for screen readers.
      const roleText = await p.evaluate(() => [...document.querySelectorAll(".official-role .role-full")].some(e => e.textContent === "Dómaraeftirlitsmaður"));
      check("cards 320: full role text kept (unchanged by the line-break hint)", roleText);
    }
    await p.close();
  }

  {
    const p = await open(PREVIEW + "index.html", { simulate: true });
    // yesterday: played games + one without officials
    await p.evaluate(() => document.querySelectorAll(".date-tab")[1].click()); await sleep(400);
    const past = await p.evaluate(() => {
      const cards = [...document.querySelectorAll(".fixture-card")];
      const played = cards.filter(c => c.classList.contains("is-played"));
      const noRefs = cards.find(c => c.classList.contains("has-no-officials"));
      return {
        scores: played.every(c => c.querySelector(".versus.score") && /^\d+ - \d+/.test(c.querySelector(".fixture-result-text").textContent.trim())),
        noVsOnPlayed: played.every(c => !c.querySelector(".vs-button")),
        reports: played.every(c => /^\d+$/.test(c.querySelector(".versus .match-report-button")?.dataset.matchId || "")),
        played: played.length,
        noRefsTitle: noRefs?.querySelector(".official-pending-title")?.textContent.trim(),
        noRefsText: noRefs?.querySelector(".official-name")?.textContent.trim(),
      };
    });
    check("completed cards: 'h - a' score in the centre column", past.played > 0 && past.scores, `${past.played} played`);
    check("completed cards: Leikskýrsla button with match id under the score", past.reports);
    check("completed cards: no VS comparison button", past.noVsOnPlayed);
    check("no-referees card (past): explains nothing was recorded", past.noRefsTitle === "Dómarateymi ekki skráð" && /Engar upplýsingar/.test(past.noRefsText || ""), past.noRefsTitle);

    await p.evaluate(() => document.querySelectorAll(".date-tab")[3].click()); await sleep(400);
    const future = await p.evaluate(() => {
      const cards = [...document.querySelectorAll(".fixture-card")];
      const noRefs = cards.find(c => c.classList.contains("has-no-officials"));
      return {
        n: cards.length,
        upcoming: cards.every(c => !c.classList.contains("is-played") && /^\d\d:\d\d$/.test(c.querySelector(".fixture-time").textContent.trim())),
        vs: cards.every(c => c.querySelector(".vs-button[data-home][data-away][data-competition]")),
        noReport: cards.every(c => !c.querySelector(".match-report-button")),
        noRefsTitle: noRefs?.querySelector(".official-pending-title")?.textContent.trim(),
        noRefsText: noRefs?.querySelector(".official-name")?.textContent.trim(),
      };
    });
    check("upcoming cards: kickoff time, VS button with data, no report", future.n > 0 && future.upcoming && future.vs && future.noReport, `${future.n} cards`);
    check("no-referees card (upcoming): original KSÍ 24h sentence kept", future.noRefsTitle === "Dómarateymi ekki birt" && /^Nöfn dómara eru birt af KSÍ um 24 klukkustundum/.test(future.noRefsText || ""));

    const meta = await p.evaluate(() => [...document.querySelectorAll(".fixture-card")].every(c =>
      [".fixture-time", ".fixture-date", ".fixture-venue span", ".fixture-competition.standings-trigger"].every(s => {
        const e = c.querySelector(s); return e && e.textContent.trim() && getComputedStyle(e).display !== "none";
      })));
    check("cards: time, date, venue and competition (production meta) all shown", meta);
    await p.close();
  }

  {
    // penalty shoot-out from the match report (Kormákur/Hvöt – Haukar, cup)
    const p = await open(PREVIEW + "index.html");
    await p.evaluate(t => runSearchFor(t), "Kormákur/Hvöt"); await sleep(2500);
    const pen = await p.evaluate(() => {
      const card = [...document.querySelectorAll(".fixture-card")].find(c => c.querySelector(".match-card-penalty-score"));
      if (!card) return null;
      const score = card.querySelector(".fixture-result-text > div").getBoundingClientRect();
      const penEl = card.querySelector(".match-card-penalty-score");
      return {
        text: penEl.textContent.trim().replace(/\s+/g, " "),
        below: penEl.getBoundingClientRect().top >= score.bottom - 1,
        searchDate: getComputedStyle(card.querySelector(".fixture-date")).display !== "none",
      };
    });
    check("penalty shoot-out (from match report) shown under the score", pen && /^\d+ - \d+ í vítum$/.test(pen.text) && pen.below, JSON.stringify(pen));
    check("search results: date shown in the card", pen?.searchDate);

    // search field never turns white
    const field = await p.evaluate(() => ({
      // 3.6: on desktop the field is a translucent tint in the header – the
      // colour actually painted (composited over what is behind it) is checked
      box: (() => {
        const parse = c => { const v = (c.match(/[\d.]+/g) || []).map(Number); return { r: v[0] || 0, g: v[1] || 0, b: v[2] || 0, a: v.length > 3 ? v[3] : 1 }; };
        const layers = [];
        for (let el = document.querySelector(".search-box"); el; el = el.parentElement) {
          const c = parse(getComputedStyle(el).backgroundColor);
          if (c.a > 0) layers.push(c);
          if (c.a >= 1) break;
        }
        if (!layers.length || layers[layers.length - 1].a < 1) layers.push(parse(getComputedStyle(document.documentElement).backgroundColor || "rgb(0, 0, 0)"));
        let out = layers.pop();
        while (layers.length) { const c = layers.pop(); out = { r: c.r * c.a + out.r * (1 - c.a), g: c.g * c.a + out.g * (1 - c.a), b: c.b * c.a + out.b * (1 - c.a), a: 1 }; }
        return `rgb(${Math.round(out.r)}, ${Math.round(out.g)}, ${Math.round(out.b)})`;
      })(),
      input: getComputedStyle(document.querySelector("#search-input")).backgroundColor,
      scheme: getComputedStyle(document.body).colorScheme,
      autocomplete: document.querySelector("#search-input").getAttribute("autocomplete"),
    }));
    // dark surface (every channel ≤ 40) rather than one exact colour, so surface tokens can evolve
    const darkBox = (field.box.match(/\d+/g) || []).slice(0, 3).map(Number).every(c => c <= 40);
    check("search field stays dark with text entered", darkBox && field.input === "rgba(0, 0, 0, 0)" && field.scheme === "dark" && field.autocomplete === "off", JSON.stringify(field));
    await p.close();
  }

  {
    // mobile: the fixed day bar stays available during a search (as the
    // day tabs do in production); choosing a day leaves the search.
    const m = await open(PREVIEW + "index.html", { mobile: true, simulate: true });
    await m.evaluate(t => runSearchFor(t), "Fram"); await sleep(1500);
    await m.evaluate(() => document.activeElement?.blur()); await sleep(200);
    const during = await m.evaluate(() => ({ cls: document.body.classList.contains("is-searching"), dock: getComputedStyle(document.querySelector(".date-tabs")).visibility, pos: getComputedStyle(document.querySelector(".date-tabs")).position }));
    await m.tap(".date-tab.today-tab"); await sleep(600);
    const after = await m.evaluate(() => ({ cls: document.body.classList.contains("is-searching"), value: document.querySelector("#search-input").value, dock: getComputedStyle(document.querySelector(".date-tabs")).visibility }));
    check("mobile: fixed day bar visible during search; a day tap leaves the search", during.cls && during.dock === "visible" && during.pos === "fixed" && !after.cls && after.value === "" && after.dock === "visible", JSON.stringify({ during, after }));
    await m.close();
  }

  // ================= STANDINGS =================
  {
    const p = await open(PREVIEW + "index.html", { simulate: true });
    // "Stöðutöflur" opens straight on a table: Besta deild karla, current season
    const INDEX = readData("standings-index.json");
    await p.evaluate(() => sessionStorage.clear());
    await p.click(".site-nav [data-open-standings]"); await sleep(900);
    const direct = await p.evaluate(() => ({
      table: !!document.querySelector(".standings-overlay:not(.is-closing) .st-table"),
      list: !!document.querySelector(".standings-menu-overlay, .st-item"),
      title: document.querySelector(".st-title")?.textContent.trim(),
      select: document.querySelector("[data-st-competition-select]")?.value,
      active: document.querySelector(".st-season.is-active")?.textContent.trim(),
      back: !!document.querySelector(".st-back, [data-st-menu]"),
      close: document.querySelector(".st-head .st-close")?.getAttribute("aria-label"),
      rows: [...document.querySelectorAll(".st-row .st-team-name")].map(e => e.textContent.trim()),
      bodyClass: document.body.classList.contains("standings-open") && !document.body.classList.contains("standings-menu-open"),
    }));
    check("standings: Stöðutöflur opens straight on the table (no competition list)", direct.table && !direct.list && direct.bodyClass, short(direct));
    check("standings: default is Besta deild karla in the current season", direct.title === "Besta deild karla" && direct.select === "Besta deild karla" && direct.active === INDEX.current &&
      STANDINGS["Besta deild karla"].map(r => r.team).join() === direct.rows.join(), `${direct.title} · ${direct.active}`);
    check("standings: no back arrow, close button kept", !direct.back && direct.close === "Loka stöðutöflu", short(direct));

    // Season pills and the grouped competition dropdown in the table header
    const menuHead = await p.evaluate(() => {
      const active = document.querySelector(".st-season.is-active");
      const select = document.querySelector("[data-st-competition-select]");
      return {
        // 3.3: solid KSÍ blue (was the green gradient)
        green: (cs => cs.backgroundImage === "none" && (([r, g, b]) => b > 150 && b - r > 80 && b - g > 40)((cs.backgroundColor.match(/\d+/g) || []).map(Number)) && cs.color === "rgb(255, 255, 255)")(getComputedStyle(active)),
        name: document.getElementById(document.querySelector(".st-panel").getAttribute("aria-labelledby"))?.textContent.trim(),
        seasonsLabel: document.querySelector(".st-head .st-seasons").getAttribute("aria-label"),
        pressed: active.getAttribute("aria-pressed"),
        groups: [...select.querySelectorAll("optgroup")].map(g => g.label),
        items: [...select.querySelectorAll("option")].map(o => o.value).filter(Boolean),
        seasons: [...document.querySelectorAll(".st-season")].map(e => e.textContent.trim()),
      };
    });
    const menu = menuHead;
    check("standings: active season uses the solid KSÍ blue day-selector style", menuHead.green);
    check("standings: accessible names kept (dialog, seasons)", menuHead.name === "Besta deild karla" && menuHead.seasonsLabel === "Tímabil" && menuHead.pressed === "true", short(menuHead));
    // Knockout cups have no real standings: KSÍ classifies their games
    // as "Bikarkeppni …" (competitionType). Those tables leave the selector; every
    // league, split and final-round group stays.
    const norm = c => c.replace("Íslandsmót KSÍ - ", "").replace(/\s20\d{2}(?=\s[-|]|$)/, "").trim();
    const cupKeys = new Set(ARCHIVE.games.filter(g => /^Bikarkeppni/i.test(g.competitionType || "")).map(g => norm(g.competition)));
    const keys = Object.keys(STANDINGS);
    // Promotion playoffs ("Umspil") are knockout ties filed under the league's type; also excluded,
    // as are the finals of Lengjubikar and Reykjavíkurmót ("Úrslit": semi-finals and a final, no table)
    const isKnockout = k => cupKeys.has(k) || /umspil/i.test(k) || /Úrslit$/.test(k);
    const leagueKeys = keys.filter(k => !isKnockout(k)), cups = keys.filter(isKnockout);
    check("standings dropdown: Karlar / Konur groups (no knockout cups)", menu.groups.join("|") === "Karlar|Konur", menu.groups.join(", "));
    check("standings dropdown: every league and group table is reachable", leagueKeys.every(k => menu.items.includes(k)) && menu.items.length === leagueKeys.length, `${menu.items.length}/${leagueKeys.length}`);
    check("standings dropdown: knockout cup tables are not offered", cups.length > 0 && cups.every(k => !menu.items.includes(k)), cups.join(", "));
    check("standings dropdown: promotion playoff (Umspil) is not offered", keys.some(k => /umspil/i.test(k)) && !menu.items.some(k => /umspil/i.test(k)));
    // Seasons come from data/standings-index.json (generate_standings.py), newest first
    check("standings: season selector lists every generated season", menu.seasons.join(",") === INDEX.seasons.join(","), menu.seasons.join(","));

    // Remembered during the visit: season + competition
    const pick = async (year, comp) => {
      if (year) { await p.evaluate(y => document.querySelector(`[data-st-season="${y}"]`).click(), year); await sleep(900); }
      if (comp) { await p.evaluate(c => { const s = document.querySelector("[data-st-competition-select]"); s.value = c; s.dispatchEvent(new Event("change", { bubbles: true })); }, comp); await sleep(900); }
    };
    const shownNow = () => p.evaluate(() => ({ title: document.querySelector(".st-title")?.textContent.trim(), year: document.querySelector(".st-season.is-active")?.textContent.trim(), rows: [...document.querySelectorAll(".st-row .st-team-name")].map(e => e.textContent.trim()).join() }));
    await pick("2023", "Besta deild kvenna");
    await p.click(".st-head .st-close"); await sleep(400);
    await p.click(".site-nav [data-open-standings]"); await sleep(900);
    let again = await shownNow();
    check("standings: reopening shows the last competition and season", again.title === "Besta deild kvenna" && again.year === "2023" && again.rows === STANDINGS23["Besta deild kvenna"].map(r => r.team).join(), short(again));
    await p.keyboard.press("Escape"); await sleep(400);
    await p.reload({ waitUntil: "networkidle0" }); await sleep(600);
    await p.evaluate(() => openStandingsMenu()); await sleep(900);
    again = await shownNow();
    check("standings: remembered across pages of the same visit", again.title === "Besta deild kvenna" && again.year === "2023", short(again));

    // Season switch keeps the competition when that season has it, else Besta deild karla.
    // 2022's 4. deild karla was played in groups (A–E); 2023 has one table, no groups.
    // (Was 2. deild kvenna in 2026 → 2023, before 2. deild kvenna was excluded.)
    const STANDINGS22 = readData("standings-2022.json");
    await pick("2022", "4. deild karla - A riðill");
    const kept = await shownNow();
    await pick("2023");
    const fell = await shownNow();
    await pick(INDEX.current);
    check("standings: a competition missing from a season falls back to Besta deild karla", kept.title === "4. deild karla - A riðill" && kept.year === "2022" && !!STANDINGS22["4. deild karla - A riðill"] && !STANDINGS23["4. deild karla - A riðill"] && fell.title === "Besta deild karla" && fell.year === "2023" && fell.rows === STANDINGS23["Besta deild karla"].map(r => r.team).join(), short({ kept: [kept.title, kept.year], fell }));
    const keptBack = await shownNow();
    check("standings: season switch keeps a competition the season has", keptBack.title === "Besta deild karla" && keptBack.year === INDEX.current, short(keptBack));

    // A new visit (new tab) starts from the default again
    const fresh = await open(PREVIEW + "index.html", { simulate: true });
    await fresh.evaluate(() => openStandingsMenu()); await sleep(900);
    const freshShown = await fresh.evaluate(() => ({ title: document.querySelector(".st-title")?.textContent.trim(), year: document.querySelector(".st-season.is-active")?.textContent.trim() }));
    check("standings: a new visit starts on Besta deild karla, current season", freshShown.title === "Besta deild karla" && freshShown.year === INDEX.current, short(freshShown));
    await fresh.close();

    // open from a card: highlighted teams, all columns, data equality
    await p.evaluate(() => closeStandingsMenu()); await sleep(300);
    const card = await p.evaluate(() => {
      const c = [...document.querySelectorAll(".fixture-card")].find(c => /Lengjudeild karla|Besta deild karla/.test(c.querySelector(".standings-trigger-text").textContent));
      return { home: c.querySelector(".team-home .team-name").textContent.trim(), away: c.querySelector(".team-away .team-name").textContent.trim(), comp: c.querySelector(".standings-trigger-text").textContent.trim(), sel: null };
    });
    await p.evaluate(comp => [...document.querySelectorAll(".fixture-card")].find(c => c.querySelector(".standings-trigger-text").textContent.trim() === comp).querySelector(".standings-trigger").click(), card.comp);
    await sleep(1500);
    const table = await p.evaluate(() => ({
      title: document.querySelector(".st-title")?.textContent.trim(),
      head: [...document.querySelectorAll(".st-table thead th")].map(th => th.textContent.trim()),
      rows: [...document.querySelectorAll(".st-row")].map(r => ({ team: r.querySelector(".st-team-name").textContent.trim(), pts: r.querySelector(".st-points").textContent.trim(), played: r.querySelector("td.st-num").textContent.trim() })),
      highlighted: [...document.querySelectorAll(".st-row.is-highlight .st-team-name")].map(e => e.textContent.trim()),
      logos: document.querySelectorAll(".st-row .st-logo img").length,
      marks: document.querySelectorAll(".st-row.st-mark").length,
      legend: document.querySelectorAll(".st-legend-item").length,
      select: document.querySelector("[data-st-competition-select]")?.value,
    }));
    const data = STANDINGS[table.title];
    check("standings table: opened from a card on the right competition", !!data && table.select === table.title, `${card.comp} → ${table.title}`);
    check("standings table: original columns kept (#, Lið, L, +/-, Stig) + U J T Mörk", ["#", "Lið", "L", "U", "J", "T", "Mörk", "+/-", "Stig"].every(h => table.head.includes(h)), table.head.join(" "));
    check("standings table: rows identical to standings data", !!data && data.length === table.rows.length && data.every((r, i) => r.team === table.rows[i].team && String(r.points) === table.rows[i].pts && String(r.played) === table.rows[i].played));
    check("standings table: both teams of the match highlighted", table.highlighted.length === 2 && table.highlighted.includes(card.home) && table.highlighted.includes(card.away), table.highlighted.join(" / "));
    check("standings table: club logos from game data", table.logos >= table.rows.length - 1, `${table.logos}/${table.rows.length}`);
    check("standings table: zone markers + legend kept", table.marks > 0 && table.legend > 0, `${table.marks} marked rows, ${table.legend} legend items`);

    // switch season to 2023 inside the panel
    await p.evaluate(() => document.querySelector('[data-st-season="2023"]').click()); await sleep(1200);
    const t23 = await p.evaluate(() => ({ title: document.querySelector(".st-title").textContent.trim(), rows: [...document.querySelectorAll(".st-row .st-team-name")].map(e => e.textContent.trim()) }));
    const d23 = STANDINGS23[t23.title];
    check("standings: season switch loads the 2023 table", !!d23 && d23.map(r => r.team).join() === t23.rows.join(), t23.title);

    // competition switcher
    await p.evaluate(() => { const s = document.querySelector("[data-st-competition-select]"); s.value = "Besta deild kvenna"; s.dispatchEvent(new Event("change", { bubbles: true })); }); await sleep(900);
    const sw = await p.evaluate(() => document.querySelector(".st-title").textContent.trim());
    check("standings: competition switcher changes table", sw === "Besta deild kvenna");

    // no back arrow from a card either; Escape closes, body classes cleaned up
    check("standings: no back arrow in a table opened from a card", await p.evaluate(() => !document.querySelector(".st-back, [data-st-menu]") && !!document.querySelector(".st-head .st-close")));
    await p.keyboard.press("Escape"); await sleep(500);
    const closed = await p.evaluate(() => !document.querySelector(".st-overlay") && !document.body.classList.contains("standings-menu-open") && !document.body.classList.contains("standings-open"));
    check("standings: Escape closes and clears body state", closed);

    // a season without a published file: message instead of silent failure
    // (2025, then 2022, used to be such a season; every season from 2022 now has a file)
    await p.evaluate(() => openStandings("Íslandsmót KSÍ - Besta deild karla 2021", "KR", "FH", "2021")); await sleep(800);
    const missing = await p.evaluate(() => ({ text: document.querySelector(".st-empty")?.textContent.replace(/\s+/g, " ").trim(), open: document.body.classList.contains("standings-open") }));
    check("standings: season without a table shows a clear message", missing.open && /2021/.test(missing.text || ""), missing.text);
    await p.evaluate(() => closeStandings()); await sleep(300);

    // a cup link from a card ("… 2026 | Aðalkeppni") explains instead of showing a computed table
    await p.evaluate(() => openStandings("Bikarkeppni KSÍ - Mjólkurbikar karla 2026 | Aðalkeppni")); await sleep(800);
    const cup = await p.evaluate(() => ({ rows: document.querySelectorAll(".st-row").length, text: document.querySelector(".st-empty")?.textContent.replace(/\s+/g, " ").trim(), back: !!document.querySelector("[data-st-menu]"), select: !!document.querySelector("[data-st-competition-select]") }));
    check("standings: a cup link explains there is no table (knockout), the dropdown offers the others", cup.rows === 0 && /útsláttar/.test(cup.text || "") && /Veldu aðra keppni/.test(cup.text || "") && !cup.back && cup.select, cup.text);
    await p.evaluate(() => closeStandings()); await sleep(300);
    await p.close();
  }

  {
    const m = await open(PREVIEW + "index.html", { mobile: true, simulate: true });
    await m.evaluate(() => sessionStorage.clear());
    await m.tap(".standings-icon-button"); await sleep(900);
    const mDirect = await m.evaluate(() => ({ title: document.querySelector(".st-title")?.textContent.trim(), list: !!document.querySelector(".st-item, .standings-menu-overlay"), back: !!document.querySelector(".st-back"), close: !!document.querySelector(".st-head .st-close"), rows: document.querySelectorAll(".st-row").length }));
    check("standings mobile: the icon opens straight on Besta deild karla, close kept, no back arrow", mDirect.title === "Besta deild karla" && !mDirect.list && !mDirect.back && mDirect.close && mDirect.rows > 0, JSON.stringify(mDirect));
    await m.evaluate(() => { const s = document.querySelector("[data-st-competition-select]"); s.value = "Lengjudeild karla"; s.dispatchEvent(new Event("change", { bubbles: true })); }); await sleep(1200);
    const mob = await m.evaluate(() => {
      const visible = [...document.querySelectorAll(".st-table thead th")].filter(th => getComputedStyle(th).display !== "none").map(th => th.textContent.trim());
      const panel = document.querySelector(".st-panel").getBoundingClientRect();
      return { visible, sheet: Math.abs(panel.bottom - innerHeight) < 1 && panel.left === 0, overflow: document.querySelector(".st-table-wrap").scrollWidth - document.querySelector(".st-table-wrap").clientWidth, dock: getComputedStyle(document.querySelector(".date-tabs")).visibility };
    });
    check("standings mobile: bottom sheet with # Lið L +/- Stig", mob.sheet && mob.visible.join(" ") === "# Lið L +/- Stig", mob.visible.join(" "));
    check("standings mobile: table fits without sideways scrolling, date bar hidden", mob.overflow <= 0 && mob.dock === "hidden", JSON.stringify(mob));
    // drag the sheet down by its header to close
    const head = await m.$eval(".st-head", e => { const r = e.getBoundingClientRect(); return { x: r.x + 60, y: r.y + 12 }; });
    await m.touchscreen.touchStart(head.x, head.y);
    for (let i = 1; i <= 8; i++) await m.touchscreen.touchMove(head.x, head.y + i * 20);
    await m.touchscreen.touchEnd(); await sleep(500);
    check("standings mobile: drag down closes the sheet", await m.evaluate(() => !document.querySelector(".st-overlay")));
    await m.close();
  }

  {
    // deep links used by the stats page header
    const a = await open(PREVIEW + "index.html#stodutoflur");
    await sleep(800);
    check("deep link #stodutoflur opens Stöðutöflur on the table", await a.evaluate(() => !!document.querySelector(".standings-overlay .st-table") && document.querySelector(".st-title")?.textContent.trim() === "Besta deild karla" && location.hash === ""));
    await a.close();
    const b = await open(PREVIEW + "index.html#domari=" + encodeURIComponent("Vilhjálmur Alvar Þórarinsson"));
    await sleep(2500);
    const dl = await b.evaluate(() => ({ v: document.querySelector("#search-input").value, cards: document.querySelectorAll(".fixture-card").length }));
    check("deep link #domari= opens that referee's matches", dl.v === "Vilhjálmur Alvar Þórarinsson" && dl.cards > 0, `${dl.cards} cards`);
    await b.close();
  }

  // ================= REFEREE PROFILE =================
  for (const [label, opts] of [["desktop", {}], ["mobile", { mobile: true }]]) {
    const p = await open(PREVIEW + "index.html", opts);
    await p.evaluate(t => runSearchFor(t), "Vilhjálmur Alvar Þórarinsson"); await sleep(2500);
    const yearCounts = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-search-year-toggle]")].map(e => [e.dataset.searchYearToggle, e.querySelector(".search-year-count").textContent.trim()])));
    await p.evaluate(() => document.querySelector(".referee-profile-button").click()); await sleep(3500);
    const prof = await p.evaluate(() => ({
      name: document.querySelector(".rp-identity h1")?.textContent.trim(),
      // 3.1: the photograph when there is one, otherwise the initials avatar
      photo: document.querySelector(".rp-photo-img")?.naturalWidth > 0 || /^[A-ZÁÐÉÍÓÚÝÞÆÖ]{2}$/.test(document.querySelector(".rp-photo-initials")?.textContent.trim() || ""),
      total: document.querySelector(".rp-stat.is-total .rp-stat-value")?.textContent.trim(),
      hero: document.querySelector(".rp-hero-total strong")?.textContent.trim(),
      events: document.querySelectorAll(".rp-event").length,
      comps: document.querySelectorAll(".rp-comp-row").length,
      share: !!document.querySelector(".referee-share-button") && !!document.getElementById("referee-share-card"),
      overflow: document.querySelector(".rp-card").scrollWidth - document.querySelector(".rp-card").clientWidth,
      note: document.querySelector(".rp-note")?.textContent.trim(),
    }));
    check(`profile ${label}: header with photo (or initials) and name`, prof.name === "Vilhjálmur Alvar Þórarinsson" && prof.photo);
    check(`profile ${label}: season total equals the search count for 2026 less its Reykjavíkurmót matches`, prof.total === profileCount(yearCounts["2026"], "Vilhjálmur Alvar Þórarinsson", "2026"), `${prof.total} vs ${yearCounts["2026"]} − ${rmMatches("Vilhjálmur Alvar Þórarinsson", "2026")}`);
    check(`profile ${label}: card/penalty stats, competitions, share kept`, prof.events === 7 && prof.comps > 0 && prof.share, prof.note);
    check(`profile ${label}: no sideways overflow`, prof.overflow <= 0, `${prof.overflow}px`);

    await p.evaluate(() => document.querySelector('[data-profile-season="2024"]').click()); await sleep(3500);
    const s24 = await p.evaluate(() => ({ total: document.querySelector(".rp-stat.is-total .rp-stat-value").textContent.trim(), select: document.querySelector("#refereeSeasonSelect").value, active: document.querySelector(".rp-season.is-active").textContent.trim() }));
    check(`profile ${label}: season pill switches season (2024)`, s24.total === profileCount(yearCounts["2024"], "Vilhjálmur Alvar Þórarinsson", "2024") && s24.select === "2024" && s24.active === "2024", JSON.stringify(s24));

    await p.keyboard.press("Escape"); await sleep(600);
    check(`profile ${label}: Escape closes and returns to results`, await p.evaluate(() => !document.querySelector(".referee-profile-overlay-v2") && !document.body.classList.contains("modal-open") && document.querySelectorAll(".fixture-card").length > 0));
    await p.close();
  }

  // ================= STATS PAGE =================
  {
    const rankingOf = page => page.evaluate(() => ({
      title: document.getElementById("statsRankingTitle").textContent.replace(/\s+/g, " ").trim(),
      names: [...document.querySelectorAll(".stats-row .stats-name")].map(e => e.textContent.trim()).join("|"),
      games: [...document.querySelectorAll(".stats-row .stats-games strong")].map(e => e.textContent.trim()).join("|"),
    }));
    const prev = await open(PREVIEW + "referee-stats.html");
    const base = await open(BASELINE + "referee-stats.html");

    // parity with production for every role in two leagues + overall
    const setSel = (page, id, v) => page.evaluate((id, v) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, id, v);
    for (const [year, league] of [["2026", "Besta deild karla"], ["2025", "Besta deild kvenna"]]) {
      for (const role of ["referees", "assistants", "fourthOfficials", "topTen"]) {
        const out = [];
        for (const pg of [base, prev]) {
          await pg.bringToFront();
          await setSel(pg, "statsYearSelect", year); await sleep(200);
          await setSel(pg, "statsLeagueSelect", league); await sleep(200);
          await pg.evaluate(r => document.querySelector(`#statsRoleTabs [data-role="${r}"]`).click(), role); await sleep(200);
          out.push(await rankingOf(pg));
        }
        check(`stats parity ${year} ${league} ${role}`, out[0].names === out[1].names && out[0].games === out[1].games && out[0].names.length > 0, `${out[1].names.split("|").length} people`);
      }
    }
    // overall top 20 – against an independent recount from the data (production's code
    // still counts Reykjavíkurmót, which the preview leaves out: tests/policy.js)
    const ROLE = { "dómari": "ref", "referee": "ref", "aðstoðardómari 1": "ad", "aðstoðardómari 2": "ad", "assistant referee 1": "ad", "assistant referee 2": "ad", "fjórði dómari": "4", "varadómari": "4", "fourth official": "4", "reserve referee": "4" };
    const people = new Map();
    for (const g of ALL_GAMES.filter(g => String(g.season || g.date.slice(0, 4)) === "2026" && g.status === "PLAYED" && countsInStatistics(g))) {
      const seen = new Set();
      for (const o of g.officials || []) {
        const role = ROLE[String(o.role || "").toLowerCase()], name = String(o.name || "").trim();
        if (!role || !name) continue;
        const key = o.personId != null ? `id:${o.personId}` : `name:${name.toLocaleLowerCase("is")}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const p = people.get(key) || { name, n: 0, ref: 0 };
        p.n++; if (role === "ref") p.ref++;
        people.set(key, p);
      }
    }
    const top = [...people.values()].sort((a, b) => b.n - a.n || b.ref - a.ref || a.name.localeCompare(b.name, "is")).slice(0, 20);
    await prev.bringToFront();
    await setSel(prev, "statsYearSelect", "2026"); await sleep(200);
    await setSel(prev, "statsLeagueSelect", "__all_competitions__"); await sleep(5000);
    const allOut = await rankingOf(prev);
    check("stats: Allar keppnir TOPP 20 equals an independent recount (2026, Reykjavíkurmót not counted)", allOut.names === top.map(p => p.name).join("|") && allOut.games === top.map(p => String(p.n)).join("|") && top.length === 20, short({ shown: allOut.names.split("|").slice(0, 4), want: top.slice(0, 4) }));
    await base.close();

    // season dropdown (seasons from the data) and competition rail drive the ranking
    await prev.bringToFront();
    const seasonInfo = await prev.evaluate(() => ({ opts: [...document.querySelectorAll("#statsYearSelect option")].map(o => o.textContent.trim()), inHeading: !!document.querySelector(".stats-filters #statsYearSelect") }));
    check("stats: season dropdown lists every season in the data, newest first", seasonInfo.opts.join() === Object.keys(STATS.seasons).sort().reverse().join() && seasonInfo.inHeading, seasonInfo.opts.join(" "));
    await setSel(prev, "statsYearSelect", "2024"); await sleep(400);
    await prev.evaluate(() => document.querySelector('[data-v3-league="Lengjudeild karla"]').click()); await sleep(400);
    const railInfo = await prev.evaluate(() => ({
      year: document.getElementById("statsYearSelect").value,
      league: document.getElementById("statsLeagueSelect").value,
      title: document.getElementById("statsRankingTitle").textContent.trim(),
      rail: document.querySelectorAll(".stats-rail-item").length,
      options: document.querySelectorAll("#statsLeagueSelect option").length,
      activeRail: document.querySelector(".stats-rail-item.is-active")?.dataset.v3League,
      overviewGames: document.querySelector(".stats-ov-item[data-stat=\"games\"] .stats-ov-value")?.textContent.trim(),
    }));
    const lk = STATS.seasons["2024"].find(l => l.name === "Lengjudeild karla");
    check("stats: rail lists every competition + Allar keppnir", railInfo.rail === railInfo.options, `${railInfo.rail}/${railInfo.options}`);
    check("stats: pill + rail selection updates the ranking", railInfo.year === "2024" && railInfo.league === "Lengjudeild karla" && railInfo.activeRail === "Lengjudeild karla" && /^Lengjudeild karla/.test(railInfo.title), railInfo.title);
    check("stats: overview shows the competition's played games from data", railInfo.overviewGames === String(lk.playedGames), `${railInfo.overviewGames} vs ${lk.playedGames}`);

    await setSel(prev, "statsYearSelect", "2026"); await sleep(400);
    await prev.evaluate(() => document.querySelector('#statsRoleTabs [data-role="referees"]').click()); await sleep(300);
    await prev.evaluate(() => document.querySelector("#statsRanking button[data-name]").click()); await sleep(400);
    const acts = await prev.evaluate(() => [...document.querySelectorAll(".stats-row.is-open .stats-action")].map(a => a.textContent.replace(/\s+/g, " ").trim()));
    check("stats: opened referee offers Dómaraprófíll and Leikjasaga (statsnav suite tests them)", acts.join("|") === "Dómaraprófíll|Leikjasaga", acts.join(", "));
    const header = await prev.evaluate(() => ({ nav: [...document.querySelectorAll(".site-nav a")].map(a => a.getAttribute("href")).join(","), active: document.querySelector(".site-nav .active")?.textContent.trim() }));
    check("stats: shared site header with active section", header.nav === "index.html,referee-stats.html,index.html#stodutoflur" && header.active === "Hverjir dæma hvar?", header.nav);
    await prev.close();

    for (const w of [320, 390]) {
      const m = await open(PREVIEW + "referee-stats.html", { mobile: true, width: w });
      const mi = await m.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        rail: getComputedStyle(document.querySelector(".stats-rail")).display,
        league: getComputedStyle(document.querySelector(".stats-league-wrap")).display,
        seasons: document.querySelectorAll("#statsYearSelect option").length,
        names: [...document.querySelectorAll(".stats-name")].every(n => n.scrollWidth <= n.clientWidth + 1),
      }));
      check(`stats mobile ${w}px: no overflow, competition select instead of rail, full names`, mi.overflow <= 0 && mi.rail === "none" && mi.league !== "none" && mi.seasons >= 4 && mi.names, JSON.stringify(mi));
      await m.close();
    }
  }

  // ================= DESIGN SYSTEM =================
  {
    const tokens = [];
    for (const page of ["index.html", "referee-stats.html"]) {
      const p = await open(PREVIEW + page);
      tokens.push(await p.evaluate(() => { const cs = getComputedStyle(document.body); return ["--v3-bg", "--v3-surface", "--v3-accent", "--v3-text"].map(t => cs.getPropertyValue(t).trim()).join(" ") + " | " + getComputedStyle(document.querySelector(".site-header")).backgroundColor; }));
      await p.close();
    }
    check("design system: same tokens and header on both pages", tokens[0] === tokens[1], tokens[1]);
  }

  check("round 3: no JavaScript page errors", pageErrors.length === 0, pageErrors.join(" | "));
  console.log(`\n${results.filter(r => r.ok).length}/${results.length} passed`);
  process.exitCode = results.every(r => r.ok) ? 0 : 1;
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
