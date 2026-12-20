// Dómaraprófíll suite (phase 3 refinements), desktop and mobile.
//
//   Competition consolidation (presentation only): stages of one
//   competition count as that competition – Besta deild + Efri/Neðri
//   hluti, Lengjudeild + Umspil, 2. deild kvenna + A/B/C úrslit,
//   Mjólkurbikar + Undankeppni/Aðalkeppni – without organiser prefixes
//   ("Bikarkeppni KSÍ - "). Men's and women's competitions stay apart.
//   For every season and Öll: no match and no role count is lost – each
//   row is the sum of its stages, rows add up to the match total, and each
//   role adds up to its role card.
//   Presentation: green active season (day-selector style), no
//   "Hlutverk" heading, no "Tímabilið …" labels in the sections, the
//   "Byggt á …" note only when reports are missing, Deila hidden (still
//   in the page with its share card).
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
const { sampleWeek } = require("./sample-week");
const { statisticalEvents, BY_MATCH } = require("./ksi-corrections");
const { RM, countsInStatistics, isReykjavikurmot } = require("./policy");

const SAMPLE = JSON.stringify(sampleWeek(path.join(DATA_DIR, "archive.json")));
const REPORTS = new Set(fs.readdirSync(path.join(DATA_DIR, "match-reports")).map(f => f.replace(/\.json$/, "")));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 260 ? s.slice(0, 257) + "…" : s; };

const DESKTOP = { width: 1440, height: 1000 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

// Every competition name in the data (year removed) → its profile name.
// Written out by hand so the page's rule is checked, not reused.
const EXPECTED_NAMES = {
  "Besta deild karla": "Besta deild karla",
  "Besta deild karla - Efri hluti": "Besta deild karla",
  "Besta deild karla - Neðri hluti": "Besta deild karla",
  "Besta deild kvenna": "Besta deild kvenna",
  "Besta deild kvenna - Efri hluti": "Besta deild kvenna",
  "Besta deild kvenna - Neðri hluti": "Besta deild kvenna",
  "Lengjudeild karla": "Lengjudeild karla",
  "Lengjudeild karla - Umspil": "Lengjudeild karla",
  "Lengjudeild kvenna": "Lengjudeild kvenna",
  "2. deild karla": "2. deild karla",
  "2. deild kvenna": "2. deild kvenna",
  "2. deild kvenna - A úrslit": "2. deild kvenna",
  "2. deild kvenna - B úrslit": "2. deild kvenna",
  "2. deild kvenna - C úrslit": "2. deild kvenna",
  "3. deild karla": "3. deild karla",
  "4. deild karla": "4. deild karla",
  "Bikarkeppni KSÍ - Mjólkurbikar karla | Aðalkeppni": "Mjólkurbikar karla",
  "Bikarkeppni KSÍ - Mjólkurbikar karla | Undankeppni": "Mjólkurbikar karla",
  "Bikarkeppni KSÍ - Mjólkurbikar kvenna | Aðalkeppni": "Mjólkurbikar kvenna",
  "Bikarkeppni KSÍ - Mjólkurbikar kvenna | Undankeppni": "Mjólkurbikar kvenna",
  "Gatorade bikarinn - Bikarkeppni neðri deilda": "Gatorade bikarinn",
  // 2023–2025 name of the lower-division cup
  "Fótbolti.net bikarinn": "Fótbolti.net bikarinn",
  // Reykjavíkurmót (in the data from December 2026): every group and the
  // final stage are one competition per gender on the profile
  "Reykjavíkurmót karla – A riðill": "Reykjavíkurmót karla",
  "Reykjavíkurmót karla – B riðill": "Reykjavíkurmót karla",
  "Reykjavíkurmót karla – Úrslit": "Reykjavíkurmót karla",
  "Reykjavíkurmót kvenna – A riðill": "Reykjavíkurmót kvenna",
  "Reykjavíkurmót kvenna – B riðill": "Reykjavíkurmót kvenna",
  "Reykjavíkurmót kvenna – Úrslit": "Reykjavíkurmót kvenna",
  // 2022 (historical KSÍ names, js/competitions.js canonicalCompetitionName):
  // 4. deild karla in five groups with a final and a relegation playoff,
  // 2. deild kvenna split, the cups as one competition, Lengjubikarinn and
  // "RM m.fl." Reykjavíkurmót – each one competition on the profile
  "4. deild karla - A riðill": "4. deild karla",
  "4. deild karla - B riðill": "4. deild karla",
  "4. deild karla - C riðill": "4. deild karla",
  "4. deild karla - D riðill": "4. deild karla",
  "4. deild karla - E riðill": "4. deild karla",
  "4. deild karla - Úrslit": "4. deild karla",
  "4. deild karla - umspil um sæti í 5. deild": "4. deild karla",
  "2. deild kvenna - Efri hluti": "2. deild kvenna",
  "2. deild kvenna - Neðri hluti": "2. deild kvenna",
  "Bikarkeppni KSÍ - Mjólkurbikar karla": "Mjólkurbikar karla",
  "Bikarkeppni KSÍ - Mjólkurbikar kvenna": "Mjólkurbikar kvenna",
  "Lengjubikar karla - A deild riðill 1": "Lengjubikar karla",
  "Lengjubikar karla - A deild riðill 2": "Lengjubikar karla",
  "Lengjubikar karla - A deild riðill 3": "Lengjubikar karla",
  "Lengjubikar karla - A deild riðill 4": "Lengjubikar karla",
  "Lengjubikar karla - A deild Úrslit": "Lengjubikar karla",
  "Lengjubikar kvenna - A deild riðill 1": "Lengjubikar kvenna",
  "Lengjubikar kvenna - A deild riðill 2": "Lengjubikar kvenna",
  "Lengjubikar kvenna - A deild Úrslit": "Lengjubikar kvenna",
  "Lengjubikar karla - B deild riðill 1": "Lengjubikar karla",
  "Lengjubikar karla - B deild riðill 2": "Lengjubikar karla",
  "Lengjubikar karla - B deild riðill 3": "Lengjubikar karla",
  "Lengjubikar karla - B deild riðill 4": "Lengjubikar karla",
  "Lengjubikar karla - B deild Úrslit": "Lengjubikar karla",
  "Lengjubikar karla - C deild riðill 1": "Lengjubikar karla",
  "Lengjubikar karla - C deild riðill 2": "Lengjubikar karla",
  "Lengjubikar karla - C deild riðill 3": "Lengjubikar karla",
  "Lengjubikar karla - C deild riðill 4": "Lengjubikar karla",
  "Lengjubikar karla - C deild riðill 5": "Lengjubikar karla",
  "Lengjubikar karla - C deild riðill 6": "Lengjubikar karla",
  "Lengjubikar karla - C deild Úrslit": "Lengjubikar karla",
  "Lengjubikar kvenna - C deild riðill 1": "Lengjubikar kvenna",
  "Lengjubikar kvenna - C deild riðill 2": "Lengjubikar kvenna",
  "Lengjubikar kvenna - C deild Úrslit": "Lengjubikar kvenna",
  "Lengjubikar kvenna - B deild": "Lengjubikar kvenna",
  // 2026 on: KSÍ's names say "Riðill" (2022–2025: "riðill")
  "Lengjubikar karla - A deild Riðill 1": "Lengjubikar karla",
  "Lengjubikar karla - A deild Riðill 2": "Lengjubikar karla",
  "Lengjubikar karla - A deild Riðill 3": "Lengjubikar karla",
  "Lengjubikar karla - A deild Riðill 4": "Lengjubikar karla",
  "Lengjubikar karla - B deild Riðill 1": "Lengjubikar karla",
  "Lengjubikar karla - B deild Riðill 2": "Lengjubikar karla",
  "Lengjubikar karla - B deild Riðill 3": "Lengjubikar karla",
  "Lengjubikar karla - B deild Riðill 4": "Lengjubikar karla",
  "Lengjubikar kvenna - A deild Riðill 1": "Lengjubikar kvenna",
  "Lengjubikar kvenna - A deild Riðill 2": "Lengjubikar kvenna",
  "Reykjavíkurmót kvenna": "Reykjavíkurmót kvenna",
};
const SHORT_TO_CARD = { "Dómari": "Dómari", "AD1": "Aðstoðardómari 1", "AD2": "Aðstoðardómari 2", "4. dómari": "Fjórði dómari", "Vara AD": "Vara aðstoðardómari", "Eftirlitsmaður": "Eftirlitsmaður" };

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 300000 });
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
    await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    await page.evaluate(() => loadArchives()); await sleep(300);
    return page;
  }

  // ---------- 1. the naming rule on every competition in the data ----------
  const page = await newPage(DESKTOP);
  const names = await page.evaluate(() => {
    const raw = [...new Set(allGames.map(g => g.competition))];
    return raw.map(r => ({ raw: r, clean: cleanCompetitionName(r), profile: profileCompetitionName(r) }));
  });
  const unknown = names.filter(n => !(n.clean in EXPECTED_NAMES)).map(n => n.clean);
  const wrong = names.filter(n => n.clean in EXPECTED_NAMES && EXPECTED_NAMES[n.clean] !== n.profile).map(n => `${n.raw} → ${n.profile}`);
  check("every competition in the data has a known profile name (test table up to date)", unknown.length === 0, unknown.join(", "));
  check("stages are merged and prefixes removed exactly as specified", wrong.length === 0 && names.length > 15, wrong.slice(0, 3).join(" | ") || `${names.length} names`);
  const gender = names.filter(n => /karla/i.test(n.raw) !== /karla/i.test(n.profile) || /kvenna/i.test(n.raw) !== /kvenna/i.test(n.profile));
  check("men's and women's competitions are never merged", gender.length === 0, gender.map(n => n.raw).join(", "));
  check("no stage words, organiser prefixes or years left in profile names",
    names.every(n => !/Efri hluti|Neðri hluti|Umspil|úrslit|Aðalkeppni|Undankeppni|Forkeppni|\||Bikarkeppni KSÍ|Íslandsmót KSÍ|20\d{2}/.test(n.profile)));
  const examples = await page.evaluate(() => [
    "Íslandsmót KSÍ - Besta deild karla 2026 - Efri hluti", "Íslandsmót KSÍ - Lengjudeild karla 2025 - Umspil",
    "Bikarkeppni KSÍ - Mjólkurbikar karla 2026 | Forkeppni", "Bikarkeppni KSÍ - Mjólkurbikar kvenna 2024 | Aðalkeppni",
  ].map(profileCompetitionName));
  check("examples: Besta deild karla, Lengjudeild karla, Mjólkurbikar karla (incl. Forkeppni), Mjólkurbikar kvenna",
    examples.join("|") === "Besta deild karla|Lengjudeild karla|Mjólkurbikar karla|Mjólkurbikar kvenna", examples.join("|"));

  // ---------- 2. no matches or role counts lost, every season + Öll ----------
  // Referees whose matches include merged stages, plus a few others
  const referees = await page.evaluate(() => {
    const staged = /Efri hluti|Neðri hluti|Umspil|úrslit|Aðalkeppni|Undankeppni/;
    const score = name => allGames.filter(g => staged.test(g.competition) && (g.officials || []).some(o => o.name === name)).length;
    const list = Object.keys(refereeProfiles).map(name => [name, score(name)]).sort((a, b) => b[1] - a[1]);
    return [...list.slice(0, 5), ...list.slice(-1)].map(([name]) => name);
  });
  const seasons = await page.evaluate(() => [...getProfileSeasons(), "all"]);

  const lost = [], merged = [];
  let views = 0, stagedViews = 0, rmViews = 0;
  const rmRows = [];
  for (const name of referees) {
    for (const season of seasons) {
      await page.evaluate((n, s) => renderRefereeProfileV2(n, s), name, season);
      await page.waitForFunction(s => document.querySelector(`.rp-season.is-active[data-profile-season="${s}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 30000 }, season);
      const shown = await page.evaluate(() => ({
        total: Number(document.querySelector(".rp-stat.is-total .rp-stat-value").textContent),
        hero: Number(document.querySelector(".rp-hero-total strong").textContent),
        cards: Object.fromEntries([...document.querySelectorAll(".rp-stat:not(.is-total)")].map(c => [c.querySelector(".rp-stat-label").textContent.trim(), Number(c.querySelector(".rp-stat-value").textContent)])),
        rows: [...document.querySelectorAll(".rp-comp-row")].map(r => ({
          name: r.querySelector(".rp-comp-name").textContent.trim(),
          count: Number(r.querySelector(".rp-comp-count").textContent),
          rolesText: r.querySelector(".rp-comp-roles").textContent.trim(),
          roles: Object.fromEntries(r.querySelector(".rp-comp-roles").textContent.split("·").map(t => t.trim()).filter(Boolean).map(t => { const m = t.match(/^(.*\S)\s+(\d+)$/); return [m[1], Number(m[2])]; })),
        })),
      }));
      // expected from the raw data with the hand-written name table;
      // Reykjavíkurmót is listed but never counted (tests/policy.js)
      const expected = await page.evaluate((n, s, table, RM) => {
        const counts = g => !(new RegExp(RM.type, "i").test(g.competitionType || "") || new RegExp(RM.name, "i").test(g.competition || ""));
        const games = allGames.filter(g => counts(g) && (g.officials || []).some(o => o.name === n) && (s === "all" || String(new Date(g.date).getFullYear()) === s));
        const rows = {}, raw = new Set();
        games.forEach(g => {
          const clean = cleanCompetitionName(g.competition);
          raw.add(clean);
          const key = table[clean] || clean;
          rows[key] = (rows[key] || 0) + 1;
        });
        const rm = allGames.filter(g => !counts(g) && (g.officials || []).some(o => o.name === n) && (s === "all" || String(new Date(g.date).getFullYear()) === s)).length;
        return { total: games.length, rows, raw: raw.size, rm };
      }, name, season, EXPECTED_NAMES, RM);

      views++;
      if (expected.raw > Object.keys(expected.rows).length) stagedViews++;
      const where = `${name} ${season}`;
      const rowMap = Object.fromEntries(shown.rows.map(r => [r.name, r.count]));
      const sum = shown.rows.reduce((t, r) => t + r.count, 0);
      if (shown.total !== expected.total || shown.hero !== expected.total || sum !== expected.total) lost.push(`${where}: total ${shown.total}/${shown.hero}, rows ${sum}, data ${expected.total}`);
      if (shown.rows.length !== new Set(shown.rows.map(r => r.name)).size) merged.push(`${where}: duplicate rows`);
      if (expected.rm) rmViews++;
      if (shown.rows.some(r => /^Reykjavíkurmót/.test(r.name))) rmRows.push(where);
      if (JSON.stringify(Object.entries(rowMap).sort()) !== JSON.stringify(Object.entries(expected.rows).sort())) merged.push(`${where}: ${short(rowMap)} vs ${short(expected.rows)}`);
      shown.rows.forEach(r => { const labels = r.rolesText.split("·").map(t => t.trim().replace(/\s+\d+$/, "")); if (labels.length !== new Set(labels).size) lost.push(`${where} ${r.name}: a role listed twice (${r.rolesText})`); });
      shown.rows.forEach(r => { const roleSum = Object.values(r.roles).reduce((a, b) => a + b, 0); if (roleSum !== r.count) lost.push(`${where} ${r.name}: roles ${roleSum} vs ${r.count}`); });
      const roleTotals = {};
      shown.rows.forEach(r => Object.entries(r.roles).forEach(([k, v]) => { const card = SHORT_TO_CARD[k] || k; roleTotals[card] = (roleTotals[card] || 0) + v; }));
      if (JSON.stringify(Object.entries(roleTotals).sort()) !== JSON.stringify(Object.entries(shown.cards).sort())) lost.push(`${where}: role rows ${short(roleTotals)} vs cards ${short(shown.cards)}`);
    }
  }
  check("every season and Öll: total = sum of competition rows = matches in the data", lost.filter(l => /total/.test(l)).length === 0, lost.filter(l => /total/.test(l)).slice(0, 2).join(" | ") || `${views} profile views`);
  check("Reykjavíkurmót matches are not counted: no Reykjavíkurmót row in Keppnir, totals without them", rmRows.length === 0 && rmViews > 0, rmRows.slice(0, 3).join(" | ") || `${rmViews} views with Reykjavíkurmót matches`);
  check("each competition row is the sum of its stages (no duplicates)", merged.length === 0 && stagedViews > 0, merged.slice(0, 2).join(" | ") || `${stagedViews} views with merged stages`);
  check("role counts kept: each role once per row, rows add up, and each role adds up to its card", lost.filter(l => !/total/.test(l)).length === 0, lost.filter(l => !/total/.test(l)).slice(0, 2).join(" | ") || `${referees.length} referees`);
  await page.close();

  // ---------- 3. presentation, desktop and mobile ----------
  // A referee/season with every report, and one with a report missing
  const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
  const asReferee = (name, year) => ARCHIVE.filter(g => countsInStatistics(g) && g.status === "PLAYED" && g.date.startsWith(year) && g.officials.some(o => o.name === name && /^(dómari|referee)$/i.test(o.role)));
  const missingCase = { name: "Arnar Þór Stefánsson", year: "2025" };
  const complete = (() => {
    for (const year of ["2025", "2024", "2026"]) for (const name of referees) {
      const games = asReferee(name, year);
      if (games.length > 3 && games.every(g => REPORTS.has(String(g.id)))) return { name, year };
    }
    return null;
  })();

  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const p = await newPage(viewport);
    const open = async (name, season) => {
      await p.evaluate((n, s) => renderRefereeProfileV2(n, s), name, season);
      await p.waitForFunction(s => document.querySelector(`.rp-season.is-active[data-profile-season="${s}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 30000 }, season);
      await sleep(300);
    };
    await open(missingCase.name, missingCase.year);
    const ui = await p.evaluate(() => {
      const active = document.querySelector(".rp-season.is-active");
      const cs = getComputedStyle(active);
      const share = document.querySelector(".referee-share-button");
      return {
        // 3.3: solid KSÍ blue with white text
        blue: (() => { const [r, g, b] = cs.backgroundColor.match(/\d+/g).map(Number); return b > 150 && b - r > 80 && b - g > 40; })() && cs.color === "rgb(255, 255, 255)",
        pills: [...document.querySelectorAll(".rp-season")].map(b => b.textContent.trim()),
        titles: [...document.querySelectorAll(".rp-section-title")].map(h => h.textContent.replace(/\s+/g, " ").trim()),
        hlutverk: /Hlutverk/.test([...document.querySelectorAll(".rp-card h2, .rp-card h3")].map(h => h.textContent).join(" ")),
        seasonLabels: [...document.querySelectorAll(".rp-section")].some(s => /Tímabilið|Öll tímabil/.test(s.innerText)),
        note: document.querySelector(".rp-note")?.textContent.trim() || null,
        share: { inPage: !!share, hidden: share && share.hidden && share.getClientRects().length === 0, card: !!document.getElementById("referee-share-card"), name: share?.dataset.refereeName },
        overflow: document.querySelector(".rp-card").scrollWidth - document.querySelector(".rp-card").clientWidth,
      };
    });
    check(`${label}: active season in solid KSÍ blue with white text`, ui.blue, short(ui.pills));
    check(`${label}: seasons and Öll tímabil kept`, ui.pills.at(-1) === "Öll tímabil" && ui.pills.includes("2025") && ui.pills.length >= 5, ui.pills.join(" "));
    check(`${label}: no Hlutverk heading`, !ui.hlutverk, short(ui.titles));
    check(`${label}: no "Tímabilið …" labels in the statistics sections`, !ui.seasonLabels && ui.titles.includes("Keppnir"), short(ui.titles));
    const missingGames = asReferee(missingCase.name, missingCase.year);
    const withReport = missingGames.filter(g => REPORTS.has(String(g.id))).length;
    check(`${label}: a missing report keeps a muted note`, ui.note === `Byggt á ${withReport} af ${missingGames.length} leikjum sem aðaldómari með leikskýrslu.` && withReport < missingGames.length, ui.note);
    check(`${label}: Deila hidden, its button and share card kept`, ui.share.inPage && ui.share.hidden && ui.share.card && ui.share.name === missingCase.name, short(ui.share));
    check(`${label}: no sideways overflow`, ui.overflow <= 0, `${ui.overflow}px`);

    // Spjöld og víti: three stacked full-width per-game rows, then the four totals
    const ev = await p.evaluate(() => {
      const section = document.querySelector(".rp-events");
      const inner = section.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(section).paddingLeft) + parseFloat(getComputedStyle(section).paddingRight);
      const row = el => {
        const r = el.getBoundingClientRect();
        const v = el.querySelector(".rp-event-value"), l = el.querySelector(".rp-event-label");
        return { label: l.textContent.trim(), value: v.textContent.trim(), left: Math.round(r.left), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height),
          vFont: getComputedStyle(v).fontSize, lFont: getComputedStyle(l).fontSize, vRight: Math.round(v.getBoundingClientRect().right) };
      };
      return {
        content: Math.round(inner.width - pad),
        rates: [...section.querySelectorAll(".rp-event-rates .rp-event")].map(row),
        totals: [...section.querySelectorAll(".rp-event-grid .rp-event")].map(row),
        glow: [...section.querySelectorAll(".event-card-icon")].map(i => getComputedStyle(i)).filter(cs => cs.boxShadow !== "none" || cs.filter !== "none").length,
        icons: section.querySelectorAll(".event-card-icon").length,
      };
    });
    const rates = ev.rates;
    check(`${label}: Gul / leik, Rauð / leik, Víti / leik as three rows`, rates.map(r => r.label).join("|") === "Gul / leik|Rauð / leik|Víti / leik", rates.map(r => r.label).join("|"));
    check(`${label}: per-game rows are full width and stacked vertically`,
      rates.length === 3 && rates.every(r => Math.abs(r.width - ev.content) <= 1 && r.left === rates[0].left) && rates[1].top >= rates[0].bottom && rates[2].top >= rates[1].bottom,
      short(rates.map(r => [r.left, r.top, r.width])) + ` content ${ev.content}`);
    check(`${label}: per-game rows share size, typography and alignment`,
      rates.every(r => r.height === rates[0].height && r.vFont === rates[0].vFont && r.lFont === rates[0].lFont && r.vRight === rates[0].vRight),
      short(rates.map(r => [r.height, r.vFont, r.lFont, r.vRight])));
    // Expected from the reports with the Hverjir dæma hvar? rules
    const reps = missingGames.filter(g => REPORTS.has(String(g.id))).map(g => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "match-reports", `${g.id}.json`), "utf8")));
    const count = test => reps.reduce((n, r) => n + (r.events || []).filter(test).length, 0);
    const type = e => e.eventType?.fcdName;
    const rate = n => (Math.round((n / reps.length) * 100 + 1e-9) / 100).toFixed(2).replace(".", ",");
    const want = [
      rate(count(e => type(e) === "YELLOW")),
      rate(count(e => ["RED", "SECOND_YELLOW", "EXPULSION"].includes(type(e)))),
      rate(count(e => ["PENALTY", "PENALTY_FAILED"].includes(type(e)) && e.matchPhase?.fcdName !== "PEN")),
    ];
    check(`${label}: per-game values follow the Hverjir dæma hvar? rules, two decimals`, rates.map(r => r.value.replace(",", ".")).join(" ") === want.join(" ").replace(/,/g, "."), `${rates.map(r => r.value).join(" ")} vs ${want.join(" ")}`);
    check(`${label}: four totals kept underneath`,
      ev.totals.map(r => r.label).join("|") === "Gul spjöld|Seinna gula|Rauð spjöld|Víti" && ev.totals.every(r => r.top >= rates[2].bottom && /^\d+$/.test(r.value)),
      short(ev.totals.map(r => [r.label, r.value])));
    check(`${label}: card icons without glow`, ev.icons >= 6 && ev.glow === 0, `${ev.glow} of ${ev.icons} with shadow/filter`);

    if (complete) {
      await open(complete.name, complete.year);
      const note = await p.evaluate(() => document.querySelector(".rp-note")?.textContent.trim() || null);
      check(`${label}: every report available → no "Byggt á" note`, note === null, `${complete.name} ${complete.year}: ${note}`);
    } else {
      check(`${label}: every report available → no "Byggt á" note`, false, "no complete referee/season found");
    }

    // season pills still switch, Öll included
    await p.evaluate(() => document.querySelector('.rp-season[data-profile-season="all"]').click());
    await p.waitForFunction(() => document.querySelector('.rp-season.is-active[data-profile-season="all"]') && !document.querySelector(".rp-card.is-loading"), { timeout: 30000 }); await sleep(300);
    const all = await p.evaluate(() => ({ hero: document.querySelector(".rp-hero-total span").textContent.trim(), select: document.getElementById("refereeSeasonSelect").value }));
    check(`${label}: Öll still works`, all.hero === "leikir alls" && all.select === "all", short(all));
    await p.close();
  }

  // ---------- 4. statistical consistency with Hverjir dæma hvar? ----------
  // Dismissals: one event per dismissal (no SECOND_YELLOW that is also a RED,
  // a second YELLOW or an EXPULSION; EXPULSION is for team officials).
  // Penalties: a missed/saved penalty is its own PENALTY_FAILED event, never
  // a second record of a PENALTY, so PENALTY + PENALTY_FAILED counts each once.
  {
    const who = e => e.player?.personId != null ? "p" + e.player.personId : "o" + (e.teamOfficial?.personId ?? e.teamOfficial?.name);
    const t = e => e.eventType?.fcdName;
    // Counted as the website counts: KSÍ's events with the documented
    // corrections (data/ksi-corrections.json); every double dismissal in
    // KSÍ's own data must be one of them (sourceDouble ⊆ documented)
    let doubleDismissal = [], expulsionPlayer = 0, doublePenalty = [], failed = 0, sourceDouble = [];
    const isDouble = (e, ev) => {
      const same = ev.filter(x => x !== e && who(x) === who(e));
      return t(e) === "SECOND_YELLOW" && (same.some(x => ["RED", "EXPULSION", "SECOND_YELLOW"].includes(t(x))) || same.filter(x => t(x) === "YELLOW").length > 1);
    };
    for (const file of fs.readdirSync(path.join(DATA_DIR, "match-reports"))) {
      const report = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "match-reports", file), "utf8"));
      if ((report.events || []).some(e => isDouble(e, report.events))) sourceDouble.push(file.replace(".json", ""));
      const ev = statisticalEvents(report);
      for (const e of ev) {
        const same = ev.filter(x => x !== e && who(x) === who(e));
        if (t(e) === "SECOND_YELLOW" && (same.some(x => ["RED", "EXPULSION", "SECOND_YELLOW"].includes(t(x))) || same.filter(x => t(x) === "YELLOW").length > 1)) doubleDismissal.push(file);
        if (t(e) === "EXPULSION" && (e.player || same.some(x => t(x) === "RED"))) expulsionPlayer += 1;
        if (t(e) === "PENALTY_FAILED" && e.matchPhase?.fcdName !== "PEN") {
          failed += 1;
          if (ev.some(x => t(x) === "PENALTY" && x.displayMinute === e.displayMinute && x.homeTeam === e.homeTeam)) doublePenalty.push(file);
        }
      }
    }
    const undocumented = sourceDouble.filter(id => !(BY_MATCH.get(id) || []).some(c => c.action === "excludeFromStatistics"));
    check("no double-counted dismissals: a second yellow is one SECOND_YELLOW event, EXPULSION only for team officials (KSÍ's double records only where documented in ksi-corrections.json)", doubleDismissal.length === 0 && expulsionPlayer === 0 && undocumented.length === 0, short({ doubleDismissal, expulsionPlayer, sourceDouble, undocumented }));
    check("missed/saved penalties are separate PENALTY_FAILED events (no penalty counted twice)", doublePenalty.length === 0 && failed > 0, `${failed} outside shoot-outs, ${doublePenalty.length} paired`);

    const STATS = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "referee-stats.json"), "utf8"));
    check("Hverjir dæma hvar? counts every penalty awarded (PENALTY + PENALTY_FAILED, no shoot-outs)", /PENALTY_FAILED/.test(STATS.methodology.penalty) && /shoot-out/.test(STATS.methodology.penalty), STATS.methodology.penalty);

    // Referees whose refereed games in a season are all league games on the
    // statistics page: the profile must show the same numbers as the
    // referee's league rows there, added up.
    const LEAGUE = /(Besta deild (?:karla|kvenna)|Lengjudeild (?:karla|kvenna)|[234]\. deild karla)/i;
    const failedIds = new Set();
    for (const file of fs.readdirSync(path.join(DATA_DIR, "match-reports"))) {
      const ev = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "match-reports", file), "utf8")).events || [];
      if (ev.some(e => t(e) === "PENALTY_FAILED" && e.matchPhase?.fcdName !== "PEN")) failedIds.add(file.replace(/\.json$/, ""));
    }
    const cp = await newPage(DESKTOP);
    const profileNames = new Set(await cp.evaluate(() => Object.keys(refereeProfiles)));
    const cases = [];
    for (const [year, leagues] of Object.entries(STATS.seasons)) {
      const sums = {};
      for (const lg of leagues) for (const ref of lg.referees) {
        const x = sums[ref.name] ||= { appearances: 0, reportedGames: 0, yellow: 0, red: 0, penalty: 0 };
        for (const k of Object.keys(x)) x[k] += ref[k];
      }
      for (const [name, x] of Object.entries(sums)) {
        if (!profileNames.has(name) || !x.reportedGames) continue;
        const games = asReferee(name, year);
        if (games.length !== x.appearances || !games.every(g => LEAGUE.test(g.competition))) continue;
        // the games the profile itself sees (the test page's games.json is a sample week)
        const seen = await cp.evaluate((n, y) => allGames.filter(g => String(g.date || "").startsWith(y) && (g.officials || []).some(o => o.name === n && /^(dómari|referee)$/i.test(o.role))).map(g => String(g.id)), name, year);
        const ids = new Set(games.map(g => String(g.id)));
        if (seen.length !== ids.size || !seen.every(id => ids.has(id))) continue;
        cases.push({ year, name, x, failed: games.some(g => failedIds.has(String(g.id))) });
      }
    }
    const pick = [...cases.filter(c => c.failed).slice(0, 3), ...cases.filter(c => !c.failed && c.x.penalty > 0 && c.x.red > 0).slice(0, 3)];
    const mismatch = [];
    const r2 = v => (Math.round(v * 100 + 1e-9) / 100).toFixed(2);
    for (const c of pick) {
      await cp.evaluate((n, y) => renderRefereeProfileV2(n, y), c.name, c.year);
      await cp.waitForFunction(y => document.querySelector(`.rp-season.is-active[data-profile-season="${y}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 30000 }, c.year);
      await sleep(200);
      const shown = await cp.evaluate(() => Object.fromEntries([...document.querySelectorAll(".rp-events .rp-event")].map(e => [e.querySelector(".rp-event-label").textContent.trim(), e.querySelector(".rp-event-value").textContent.trim().replace(",", ".")])));
      const n = c.x.reportedGames;
      const want = { "Gul / leik": r2(c.x.yellow / n), "Rauð / leik": r2(c.x.red / n), "Víti / leik": r2(c.x.penalty / n), "Gul spjöld": String(c.x.yellow), "Víti": String(c.x.penalty) };
      const bad = Object.entries(want).filter(([k, v]) => shown[k] !== v);
      // Rauð / leik = Seinna gula + Rauð spjöld + team-official expulsions: never below the two player totals
      const players = Number(shown["Seinna gula"]) + Number(shown["Rauð spjöld"]);
      if (bad.length || players > c.x.red) mismatch.push({ c: `${c.name} ${c.year}`, bad, shown, want });
    }
    check("profile Gul / Rauð / Víti per leik and the Gul / Víti totals equal Hverjir dæma hvar?",
      pick.length >= 3 && mismatch.length === 0,
      mismatch.length ? short(mismatch) : `${pick.length} referee seasons`);

    // Every referee with a missed/saved penalty: both pages count it.
    // Profile: Víti = recount over the games it shows; statistics page:
    // the league row = recount over that league's games.
    const reportOf = id => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "match-reports", `${id}.json`), "utf8")).events || [];
    const awarded = id => REPORTS.has(String(id)) ? reportOf(id).filter(e => ["PENALTY", "PENALTY_FAILED"].includes(t(e)) && e.matchPhase?.fcdName !== "PEN").length : 0;
    const failedCases = [];
    for (const id of failedIds) {
      const g = ARCHIVE.find(x => String(x.id) === id);
      const ref = g && g.officials.find(o => /^(dómari|referee)$/i.test(o.role));
      if (ref) failedCases.push({ id, year: g.date.slice(0, 4), name: ref.name, league: (g.competition.match(LEAGUE) || [])[1] });
    }
    const missedBad = [];
    for (const c of failedCases) {
      const lg = STATS.seasons[c.year]?.find(l => l.name.toLowerCase() === String(c.league).toLowerCase());
      const row = lg?.referees.find(r => r.name === c.name);
      const leagueGames = asReferee(c.name, c.year).filter(g => (g.competition.match(LEAGUE) || [])[1]?.toLowerCase() === lg?.name.toLowerCase());
      const statsWant = leagueGames.reduce((n, g) => n + awarded(g.id), 0);
      if (c.league && (!row || row.penalty !== statsWant)) missedBad.push({ page: "stats", c, got: row?.penalty, want: statsWant });
      if (!profileNames.has(c.name)) continue;
      await cp.evaluate((n, y) => renderRefereeProfileV2(n, y), c.name, c.year);
      await cp.waitForFunction(y => document.querySelector(`.rp-season.is-active[data-profile-season="${y}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 30000 }, c.year);
      await sleep(200);
      const seen = await cp.evaluate((n, y) => allGames.filter(g => String(g.date || "").startsWith(y) && (g.officials || []).some(o => o.name === n && /^(dómari|referee)$/i.test(o.role))).map(g => String(g.id)), c.name, c.year);
      const shown = await cp.evaluate(() => [...document.querySelectorAll(".rp-event-grid .rp-event")].find(e => e.querySelector(".rp-event-label").textContent.trim() === "Víti")?.querySelector(".rp-event-value").textContent.trim());
      const profileWant = [...new Set(seen)].reduce((n, id) => n + awarded(id), 0);
      if (Number(shown) !== profileWant || !seen.includes(c.id)) missedBad.push({ page: "profile", c, got: shown, want: profileWant });
    }
    await cp.close();
    check("missed/saved penalties counted on both pages (Víti total and the Hverjir dæma hvar? league rows)",
      failedCases.length >= 5 && missedBad.length === 0,
      missedBad.length ? short(missedBad) : `${failedCases.length} matches with a missed penalty, ${failedCases.filter(c => c.league).length} in statistics leagues`);
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
