// Red cards – agreed rules (2026-12-14), checked against every match report
//
//   Gul spjöld   = YELLOW
//   Seinna gula  = SECOND_YELLOW
//   Rauð spjöld  = RED + EXPULSION   (a red card is a red card, player or
//                                     team official)
//   Rauð / leik  = (RED + EXPULSION + SECOND_YELLOW) / match reports
//
//   source data  – every report in data/match-reports (3,648 at the time of
//                  writing): event counts, no duplicate events, one
//                  dismissal event per person and match, RED = player,
//                  EXPULSION = team official
//   statistics   – data/referee-stats.json (Hverjir dæma hvar?) equals an
//                  independent recount for every season, league and referee:
//                  appearances, reports (the denominator), totals, averages
//   profiles     – every main referee, every season and Öll: the totals shown
//                  equal the recount, EXPULSION counted once, Rauð / leik
//                  reconciles with Rauð spjöld + Seinna gula over the number
//                  of reports, the "Byggt á X af Y" note is exact; profile
//                  and Hverjir dæma hvar? agree where they cover the same
//                  matches; a match in both games.json and the archive counts
//                  once
//   Leikskýrsla  – team officials' second yellows and red cards carry the
//                  Liðsstjórn label (every such report); players' do not
//
// The test page gets an empty games.json, so the data is the archive.
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
const { statisticalEvents, BY_MATCH } = require("./ksi-corrections");
const { countsInStatistics } = require("./policy");

const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
// KSÍ's season (stored since 3.2.4), else the year of the date – as the
// profile and the statistics count them (a December match can be 2027's)
const seasonOf = g => (/^20\d{2}$/.test(String(g.season || "")) ? String(g.season) : String(g.date).slice(0, 4));
const STATS = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "referee-stats.json"), "utf8"));
const REPORT_DIR = path.join(DATA_DIR, "match-reports");
const REPORT_FILES = fs.readdirSync(REPORT_DIR).filter(f => f.endsWith(".json"));
const REPORTS = new Map(REPORT_FILES.map(f => [f.replace(/\.json$/, ""), JSON.parse(fs.readFileSync(path.join(REPORT_DIR, f), "utf8"))]));
const EMPTY_WEEK = JSON.stringify({ updatedAt: new Date().toISOString(), games: [] });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };

const norm = s => String(s || "").replace(/\s+/g, " ").trim();
const lc = s => norm(s).toLowerCase();
const REF = new Set(["dómari", "referee"]);
const type = e => norm(e.eventType?.fcdName).toUpperCase();
const isRef = (g, name) => (g.officials || []).some(o => o.name === name && REF.has(lc(o.role)));
const round2 = x => Math.round(x * 100 + 1e-9) / 100;
const LEAGUE = /(Besta deild (?:karla|kvenna)|Lengjudeild (?:karla|kvenna)|[234]\. deild karla)/i;
const leagueName = c => { const m = norm(c).match(LEAGUE); return m ? m[1][0].toUpperCase() + m[1].slice(1) : null; };
// Hverjir dæma hvar? also lists Reykjavíkurmót and Lengjubikar (since 3.2.4),
// every stage as one competition – recounted here independently of
// ksi_competitions.py: KSÍ's 2027 names and the 2022 ones ("RM m.fl.",
// "Lengjubikarinn - …"); karla/kvenna from the name, else the gender field
const FAMILY = [[/^Reykjavíkurmót\b|^RM\s+m\.\s?fl\./i, "Reykjavíkurmót"], [/^Lengjubikar/i, "Lengjubikar"]];
const statsLeague = g => {
  const league = leagueName(g.competition);
  if (league) return league;
  const family = FAMILY.find(([re]) => re.test(norm(g.competition)));
  if (!family) return null;
  const word = (lc(g.competition).match(/\b(karla|kvenna)\b/) || [])[1] || { male: "karla", female: "kvenna" }[lc(g.gender)];
  return word ? `${family[1]} ${word}` : null;
};
// The KSÍ season (a December Reykjavíkurmót match belongs to the next season), else the date's year
const statsSeason = g => (/^20\d{2}$/.test(norm(g.season)) ? norm(g.season) : (norm(g.date).match(/^(20\d{2})/) || [])[1]);

// Counts for one report, by the agreed rules – with the documented
// corrections (data/ksi-corrections.json), as the website counts
function counts(rep) {
  const c = { yellow: 0, second: 0, red: 0, expulsion: 0, redOnly: 0, penalty: 0 };
  for (const e of statisticalEvents(rep)) {
    const t = type(e);
    if (t === "YELLOW") c.yellow++;
    else if (t === "SECOND_YELLOW") c.second++;
    else if (t === "RED") { c.red++; c.redOnly++; }
    else if (t === "EXPULSION") { c.red++; c.expulsion++; }
    else if ((t === "PENALTY" || t === "PENALTY_FAILED") && norm(e.matchPhase?.fcdName).toUpperCase() !== "PEN") c.penalty++;
  }
  return c;
}

// The profile view of one person: main-referee matches in a season (or all);
// Reykjavíkurmót is not counted (tests/policy.js)
function expectedProfile(name, season) {
  const games = ARCHIVE.filter(g => countsInStatistics(g) && isRef(g, name) && (season === "all" || seasonOf(g) === season));
  const t = { games: games.length, reports: 0, yellow: 0, second: 0, red: 0, expulsion: 0, redOnly: 0, penalty: 0 };
  for (const g of games) {
    const rep = REPORTS.get(String(g.id));
    if (!rep) continue;
    t.reports++;
    const c = counts(rep);
    for (const k of ["yellow", "second", "red", "expulsion", "redOnly", "penalty"]) t[k] += c[k];
  }
  return t;
}

(async () => {
  // ================= 1. source data: every match report =================
  {
    const totals = { reports: REPORTS.size, YELLOW: 0, SECOND_YELLOW: 0, RED: 0, EXPULSION: 0 };
    const bad = { dupIds: [], dupEvents: [], multi: [], sourceMulti: [], redNotPlayer: [], expNotOfficial: [], nobody: [] };
    for (const [id, rep] of REPORTS) {
      const events = rep.events || [];
      const ids = events.map(e => e.eventId).filter(v => v !== null && v !== undefined);
      if (new Set(ids).size !== ids.length) bad.dupIds.push(id);
      const seen = new Map(), perPerson = new Map();
      for (const e of events) {
        const t = type(e);
        if (!["YELLOW", "SECOND_YELLOW", "RED", "EXPULSION"].includes(t)) continue;
        totals[t]++;
        if (t === "YELLOW") continue;
        const sig = JSON.stringify([t, e.displayMinute, e.matchPhase?.fcdName, e.homeTeam, e.player?.personId, e.teamOfficial?.personId, e.teamOfficial?.name]);
        if (seen.has(sig)) bad.dupEvents.push(id); seen.set(sig, true);
        const who = e.player ? `P${e.player.personId}` : e.teamOfficial ? `O${e.teamOfficial.personId || e.teamOfficial.name}` : null;
        if (!who) { bad.nobody.push(id); continue; }
        perPerson.set(who, (perPerson.get(who) || 0) + 1);
        if (t === "RED" && !e.player) bad.redNotPlayer.push(id);
        if (t === "EXPULSION" && !e.teamOfficial) bad.expNotOfficial.push(id);
      }
      if ([...perPerson.values()].some(n => n > 1)) {
        // KSÍ's own record has it: allowed only where documented, and never counted twice
        bad.sourceMulti.push(id);
        const person = new Map();
        for (const e of statisticalEvents(rep).filter(e => ["SECOND_YELLOW", "RED", "EXPULSION"].includes(type(e)))) {
          const who = e.player ? `P${e.player.personId}` : `O${e.teamOfficial?.personId || e.teamOfficial?.name}`;
          person.set(who, (person.get(who) || 0) + 1);
        }
        if ([...person.values()].some(n => n > 1) || !(BY_MATCH.get(id) || []).some(c => c.action === "excludeFromStatistics")) bad.multi.push(id);
      }
    }
    check(`every match report read (${REPORTS.size})`, REPORTS.size >= 3648 && REPORT_FILES.length === REPORTS.size, short(totals));
    check("no duplicate event ids, no repeated dismissal events", bad.dupIds.length === 0 && bad.dupEvents.length === 0, short({ ids: bad.dupIds.slice(0, 5), events: bad.dupEvents.slice(0, 5) }));
    check("one dismissal event per person and match (a second yellow is never also a RED; KSÍ's double records only where documented in ksi-corrections.json, counted once)", bad.multi.length === 0, short({ counted: bad.multi.slice(0, 5), documented: bad.sourceMulti }));
    check("RED is a player, EXPULSION a team official, every dismissal names someone", !bad.redNotPlayer.length && !bad.expNotOfficial.length && !bad.nobody.length, short({ red: bad.redNotPlayer.slice(0, 3), exp: bad.expNotOfficial.slice(0, 3), nobody: bad.nobody.slice(0, 3) }));
    console.log(`      events: ${short(totals)}`);
  }

  // ================= 2. Hverjir dæma hvar? (referee-stats.json) =================
  {
    // Independent recount per season and league, the methodology of the file
    const groups = new Map();
    for (const g of ARCHIVE) {
      if (lc(g.status) !== "played") continue;
      const league = statsLeague(g);
      const year = statsSeason(g);
      if (!league || !year) continue;
      const key = `${year}|${league}`;
      const grp = groups.get(key) || { games: 0, reports: 0, ev: { yellow: 0, red: 0, penalty: 0 }, refs: new Map() };
      groups.set(key, grp);
      grp.games++;
      const ref = (g.officials || []).find(o => REF.has(lc(o.role)) && norm(o.name));
      let entry = null;
      if (ref) {
        const id = norm(ref.name).toLowerCase();
        entry = grp.refs.get(id) || { appearances: 0, reportedGames: 0, yellow: 0, red: 0, penalty: 0 };
        grp.refs.set(id, entry);
        entry.appearances++;
      }
      const rep = REPORTS.get(String(g.id));
      if (!rep) continue;
      const c = counts(rep);
      const v = { yellow: c.yellow, red: c.red + c.second, penalty: c.penalty };
      grp.reports++;
      for (const m in v) grp.ev[m] += v[m];
      if (entry) { entry.reportedGames++; for (const m in v) entry[m] += v[m]; }
    }
    const bad = [];
    let rows = 0, leagues = 0;
    for (const [year, list] of Object.entries(STATS.seasons)) {
      for (const L of list) {
        leagues++;
        const grp = groups.get(`${year}|${L.name}`);
        if (!grp) { bad.push(`${year} ${L.name}: no matches`); continue; }
        if (L.playedGames !== grp.games || L.reportCoverage.available !== grp.reports || L.reportCoverage.total !== grp.games) bad.push(`${year} ${L.name} coverage ${short(L.reportCoverage)} ≠ ${grp.reports}/${grp.games}`);
        for (const m of ["yellow", "red", "penalty"]) {
          const want = grp.reports ? round2(grp.ev[m] / grp.reports) : null;
          if (L.leagueAverages[m] !== want) bad.push(`${year} ${L.name} league ${m} ${L.leagueAverages[m]} ≠ ${want}`);
        }
        for (const r of L.referees) {
          rows++;
          const e = grp.refs.get(norm(r.name).toLowerCase());
          if (!e) { bad.push(`${year} ${L.name} ${r.name}: not found`); continue; }
          for (const k of ["appearances", "reportedGames", "yellow", "red", "penalty"]) if (r[k] !== e[k]) bad.push(`${year} ${L.name} ${r.name} ${k} ${r[k]} ≠ ${e[k]}`);
          for (const m of ["yellow", "red", "penalty"]) {
            const want = e.reportedGames ? round2(e[m] / e.reportedGames) : null;
            if (r.averages[m] !== want) bad.push(`${year} ${L.name} ${r.name} avg ${m} ${r.averages[m]} ≠ ${want}`);
          }
          if (r.reportedGames > r.appearances) bad.push(`${year} ${L.name} ${r.name} more reports than matches`);
        }
        if (L.referees.length !== grp.refs.size) bad.push(`${year} ${L.name}: ${L.referees.length} referees ≠ ${grp.refs.size}`);
      }
    }
    check("Hverjir dæma hvar?: every league and referee equals a recount from the reports (appearances, reports = denominator, yellow, red = RED + EXPULSION + SECOND_YELLOW, penalties, averages)", bad.length === 0 && rows > 100, bad.slice(0, 4).join(" | ") || `${leagues} leagues, ${rows} referee rows`);
    check("Hverjir dæma hvar?: methodology text names the red-card rule", /RED/.test(STATS.methodology.red) && /SECOND_YELLOW/.test(STATS.methodology.red) && /EXPULSION/.test(STATS.methodology.red), STATS.methodology.red);
    var statsGroups = groups;
  }

  // ================= 3. Dómaraprófíll: every main referee =================
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 600000 });
  const errors = [];
  async function newPage({ week = EMPTY_WEEK, viewport = { width: 1440, height: 1000 } } = {}) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: week });
      return r.continue();
    });
    await page.goto(PREVIEW + "index.html", { waitUntil: "networkidle0" });
    await page.evaluate(() => loadArchives());
    return page;
  }
  const readProfile = (page, name, season) => page.evaluate(async (n, s) => {
    await renderRefereeProfileV2(n, s);
    // "0,32" (is-IS) or "0.32" (a browser without Icelandic number data); totals have no separators
    const num = v => { const t = String(v || "").replace(/\s/g, ""); return t === "–" ? null : Number(t.replace(",", ".")); };
    const out = {};
    document.querySelectorAll(".rp-events .rp-event").forEach(c => { out[c.querySelector(".rp-event-label").textContent.trim()] = num(c.querySelector(".rp-event-value").textContent); });
    out.note = document.querySelector(".rp-events .rp-note")?.textContent.trim() || null;
    out.season = document.querySelector(".rp-season.is-active")?.dataset.profileSeason || null;
    out.name = document.querySelector(".rp-hero h1")?.textContent.trim() || null;
    return out;
  }, name, season);

  const page = await newPage();
  const referees = [...new Set(ARCHIVE.flatMap(g => (g.officials || []).filter(o => REF.has(lc(o.role)) && o.name).map(o => o.name)))].sort((a, b) => a.localeCompare(b, "is"));
  const bad = { totals: [], reconcile: [], note: [], cross: [], seen: [] };
  let views = 0, withExpulsion = 0, partial = 0, crossChecked = 0;
  for (const name of referees) {
    const seasons = [...new Set(ARCHIVE.filter(g => isRef(g, name)).map(seasonOf))].sort();
    for (const season of [...seasons, "all"]) {
      const got = await readProfile(page, name, season);
      const want = expectedProfile(name, season);
      views++;
      const where = `${name} ${season}`;
      if (got.name !== name || got.season !== season) { bad.seen.push(`${where}: showed ${got.name} ${got.season}`); continue; }
      if (want.expulsion) withExpulsion++;
      // Totals: Rauð spjöld = RED + EXPULSION, counted once
      const shown = { yellow: got["Gul spjöld"], second: got["Seinna gula"], red: got["Rauð spjöld"], penalty: got["Víti"] };
      for (const k of ["yellow", "second", "red", "penalty"]) if (shown[k] !== want[k]) bad.totals.push(`${where} ${k} ${shown[k]} ≠ ${want[k]}${k === "red" ? ` (RED ${want.redOnly} + EXPULSION ${want.expulsion})` : ""}`);
      // Rates: by the rule, and reconciled with the totals shown
      if (want.reports) {
        const rule = { "Gul / leik": round2(want.yellow / want.reports), "Rauð / leik": round2((want.red + want.second) / want.reports), "Víti / leik": round2(want.penalty / want.reports) };
        for (const [label, v] of Object.entries(rule)) if (got[label] !== v) bad.totals.push(`${where} ${label} ${got[label]} ≠ ${v}`);
        const fromShown = (shown.red + shown.second) / want.reports;
        if (!(Math.abs(got["Rauð / leik"] - fromShown) <= 0.005 + 1e-9)) bad.reconcile.push(`${where}: Rauð / leik ${got["Rauð / leik"]} vs (${shown.red} + ${shown.second}) / ${want.reports} = ${fromShown.toFixed(4)}`);
      } else if (got["Rauð / leik"] !== null) bad.totals.push(`${where}: rate without reports`);
      // Denominator note
      const note = want.games === 0 ? "Engir leikir sem aðaldómari á tímabilinu."
        : want.reports === 0 ? "Engar leikskýrslur aðgengilegar fyrir leiki sem aðaldómari."
        : want.reports < want.games ? `Byggt á ${want.reports} af ${want.games} leikjum sem aðaldómari með leikskýrslu.` : null;
      if (got.note !== note) bad.note.push(`${where}: "${got.note}" ≠ "${note}"`);
      if (want.reports < want.games) partial++;
      // Same matches as Hverjir dæma hvar?: a season whose main-referee matches are all league matches
      if (season !== "all") {
        const games = ARCHIVE.filter(g => countsInStatistics(g) && isRef(g, name) && seasonOf(g) === season);
        if (games.length && games.every(g => leagueName(g.competition) && lc(g.status) === "played")) {
          const rows = (STATS.seasons[season] || []).flatMap(L => L.referees.filter(r => r.name === name));
          const sum = rows.reduce((t, r) => ({ reports: t.reports + r.reportedGames, red: t.red + r.red, games: t.games + r.appearances }), { reports: 0, red: 0, games: 0 });
          crossChecked++;
          if (sum.games !== want.games || sum.reports !== want.reports || sum.red !== shown.red + shown.second) bad.cross.push(`${where}: stats ${short(sum)} vs profile ${short({ games: want.games, reports: want.reports, red: shown.red + shown.second })}`);
        }
      }
    }
  }
  check(`profiles: every main referee, every season and Öll opened (${referees.length} referees)`, bad.seen.length === 0 && views > referees.length, bad.seen.slice(0, 3).join(" | ") || `${views} views`);
  check("profiles: Gul spjöld, Seinna gula, Rauð spjöld (RED + EXPULSION, once), Víti and the three rates equal the recount", bad.totals.length === 0 && withExpulsion > 50, bad.totals.slice(0, 4).join(" | ") || `${views} views, ${withExpulsion} with team-official red cards`);
  check("profiles: Rauð / leik = (Rauð spjöld + Seinna gula) / match reports, within rounding, for every view", bad.reconcile.length === 0, bad.reconcile.slice(0, 4).join(" | ") || `${views} views`);
  check("profiles: denominator = match reports; 'Byggt á X af Y' exact where reports are missing", bad.note.length === 0 && partial > 0, bad.note.slice(0, 3).join(" | ") || `${partial} views with missing reports`);
  check("profile and Hverjir dæma hvar? agree on the same matches (games, reports, red cards + second yellows)", bad.cross.length === 0 && crossChecked > 20, bad.cross.slice(0, 3).join(" | ") || `${crossChecked} referee seasons compared`);

  // The four examples from the investigation. Values since the 2023–2026 import
  // (Lengjubikar 2023–2026 and the 2023–2025 cups added; Reykjavíkurmót not
  // counted); before it: 6/2/0.32, 23/8/0.23, 9/5/0.41, 2/1/0.16
  const examples = [["Helgi Mikael Jónasson", "2026", 8, 2, 0.33], ["Jóhann Ingi Jónsson", "all", 28, 12, 0.25], ["Þórður Þorsteinsson Þórðarson", "2026", 11, 6, 0.45], ["Arnar Þór Stefánsson", "2026", 2, 1, 0.14]];
  for (const [name, season, red, second, rate] of examples) {
    const got = await readProfile(page, name, season);
    check(`example: ${name} (${season === "all" ? "Öll" : season}) – Rauð spjöld ${red}, Seinna gula ${second}, Rauð / leik ${rate}`, got["Rauð spjöld"] === red && got["Seinna gula"] === second && got["Rauð / leik"] === rate, short({ red: got["Rauð spjöld"], second: got["Seinna gula"], rate: got["Rauð / leik"] }));
  }
  await page.close();

  // A match in both games.json and the archive counts once
  {
    const name = "Jóhann Ingi Jónsson";
    const mine = ARCHIVE.filter(g => isRef(g, name) && g.date.startsWith("2026"));
    const week = JSON.stringify({ updatedAt: new Date().toISOString(), games: mine.map(g => ({ ...g })) });
    const p = await newPage({ week });
    const both = await readProfile(p, name, "2026");
    const want = expectedProfile(name, "2026");
    check("duplicate prevention: the same matches in games.json and the archive are counted once", both["Rauð spjöld"] === want.red && both["Seinna gula"] === want.second && both["Rauð / leik"] === round2((want.red + want.second) / want.reports) && both.note === null, short({ shown: both, want: { red: want.red, second: want.second, reports: want.reports } }));
    await p.close();
  }

  // ================= 4. Leikskýrsla: Liðsstjórn label =================
  {
    const officialIds = [...REPORTS].filter(([, r]) => (r.events || []).some(e => e.teamOfficial && ["SECOND_YELLOW", "EXPULSION"].includes(type(e)))).map(([id]) => id);
    const playerSecond = [...REPORTS].find(([, r]) => (r.events || []).some(e => e.player && type(e) === "SECOND_YELLOW") && !(r.events || []).some(e => e.teamOfficial))?.[0];
    const p = await newPage({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } });
    const readReport = id => p.evaluate(async id => {
      await MatchReport.open(id);
      const rows = [...document.querySelectorAll("#match-report-content .match-report-event-main")].map(r => ({
        text: r.querySelector(".match-report-event-text")?.textContent.replace(/\s+/g, " ").trim() || "",
        label: !!r.querySelector(".match-report-official-label"),
        second: !!r.querySelector(".second-yellow-symbol"),
        red: !!r.querySelector(".event-card-icon.red-card") && !r.querySelector(".second-yellow-symbol")
      }));
      MatchReport.close();
      return rows;
    }, id);
    const bad = [];
    let second = 0, red = 0;
    for (const id of officialIds) {
      const rep = REPORTS.get(id);
      const rows = await readReport(id);
      for (const e of rep.events.filter(e => e.teamOfficial && ["SECOND_YELLOW", "EXPULSION"].includes(type(e)))) {
        const kind = type(e) === "SECOND_YELLOW" ? "second" : "red";
        const name = norm(e.teamOfficial.name);
        const row = rows.find(r => r[kind] && r.text.startsWith(name));
        if (!row || !row.label || !row.text.endsWith("Liðsstjórn")) bad.push(`${id} ${kind} ${name}: ${short(row)}`);
        kind === "second" ? second++ : red++;
      }
    }
    check("Leikskýrsla: every team official's second yellow and red card is labelled Liðsstjórn (every report)", bad.length === 0 && second >= 18 && red >= 155, bad.slice(0, 3).join(" | ") || `${officialIds.length} reports, ${second} second yellows, ${red} red cards`);
    const pRows = playerSecond ? await readReport(playerSecond) : [];
    const pSecond = pRows.filter(r => r.second);
    check("Leikskýrsla: a player's second yellow has no Liðsstjórn label", pSecond.length > 0 && pSecond.every(r => !r.label && r.text.length > 0), short({ id: playerSecond, rows: pSecond }));
    await p.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
