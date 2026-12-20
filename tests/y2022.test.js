// The 2022 season (historical import, import_ksi_archive_2022.py).
//
//   Data: data/archive-2022.json has the approved 1,539 matches – every
//   senior league, the Mjólkurbikar cups, Lengjubikarinn and Reykjavíkurmót
//   (no Meistarakeppni / Faxaflóamót) – with KSÍ's own competition names,
//   KSÍ season "2022", person ids and Icelandic roles; every match once in
//   archive.json and with a match report; no 2022 id in another season;
//   the 2023–2027 archives, standings and match reports untouched
//   (compared with origin/main).
//   Names: KSÍ's 2022 spellings ("Lengjubikarinn - A deild karla riðill 1",
//   "RM m.fl. karla A-riðill", "4. deild karla A riðill") join today's
//   competitions – Lengjubikar karla / kvenna, Reykjavíkurmót karla /
//   kvenna, 4. deild karla – in the profile, Hverjir dæma hvar? and
//   Stöðutöflur, with no duplicate categories; JS and Python agree.
//   Site: 2022 in every season selector; a referee's 2022 matches, Keppnir
//   and Öll tímabil equal an independent recount; a 2022 score opens its
//   Leikskýrsla; Hverjir dæma hvar? 2022 equals referee-stats.json; the
//   2022 tables (Besta deild karla equal to KSÍ's official table, the
//   Lengjubikar groups with the leagues, the cups left out); 2026 stays
//   the default season everywhere.
const puppeteer = require("puppeteer-core");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { PREVIEW, CHROME_PATH, REPO_ROOT, DATA_DIR, readData } = require("./config");
const { countsInStatistics } = require("./policy");

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };
const EMPTY_WEEK = JSON.stringify({ updatedAt: new Date().toISOString(), games: [] });
const DESKTOP = { width: 1440, height: 1000 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const A22 = readData("archive-2022.json");
// Competitions excluded by policy (2026-12-19: 2. deild kvenna, Lengjubikar C
// deild) were moved, unchanged, to data/excluded/archive-2022.json: the 2022
// import as released in 3.4 = published + excluded.
const X22 = readData("excluded/archive-2022.json");
const EXCLUDED_NAME = /^2\. deild kvenna|^Lengjubikarinn - C deild/;
const ARCHIVE = readData("archive.json");
const STATS = readData("referee-stats.json");
const INDEX = readData("standings-index.json");
const ST22 = readData("standings-2022.json");
const BASE = process.env.BASELINE_REF || "origin/main";
const git = (...args) => execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

// The approved scope, per family (KSÍ's 2022 competition pages)
const FAMILY = name =>
  /^Lengjubikarinn/.test(name) ? "lengjubikar" :
  /^RM /.test(name) ? "reykjavikurmot" :
  /Mjólkurbikar/.test(name) ? "cups" :
  /kvenna/.test(name) ? "women" : "men";
const EXPECTED_FAMILIES = { men: 836, women: 271, cups: 114, lengjubikar: 283, reykjavikurmot: 35 };   // as imported (3.4)
const EXCLUDED_FAMILIES = { women: 91, lengjubikar: 96 };   // 2. deild kvenna; Lengjubikar C deild karla + kvenna

// KSÍ's official final table, Besta deild karla 2022 before the split
// (ksi.is/oll-mot/mot?id=190173): team, P, W, D, L, GF, GA, Pts
const KSI_BESTA_KARLA_2022 = [
  ["Breiðablik", 22, 16, 3, 3, 55, 23, 51], ["Víkingur R.", 22, 12, 7, 3, 58, 32, 43], ["KA", 22, 13, 4, 5, 45, 26, 43],
  ["Valur", 22, 9, 5, 8, 38, 32, 32], ["KR", 22, 7, 10, 5, 37, 34, 31], ["Stjarnan", 22, 8, 7, 7, 40, 42, 31],
  ["Keflavík", 22, 8, 4, 10, 39, 40, 28], ["Fram", 22, 5, 10, 7, 44, 51, 25], ["ÍBV", 22, 4, 8, 10, 33, 44, 20],
  ["Leiknir R.", 22, 5, 5, 12, 21, 49, 20], ["FH", 22, 4, 7, 11, 27, 35, 19], ["ÍA", 22, 3, 6, 13, 24, 53, 15],
];

(async () => {
  // ---------- 1. data ----------
  const games = A22.games;
  const ids = games.map(g => g.id);
  const families = {};
  games.forEach(g => { const f = FAMILY(g.competition); families[f] = (families[f] || 0) + 1; });
  const xIds = X22.games.map(g => g.id);
  const xFamilies = {};
  X22.games.forEach(g => { const f = FAMILY(g.competition); xFamilies[f] = (xFamilies[f] || 0) + 1; });
  check("data: the 1,539 imported 2022 matches = 1,352 in data/archive-2022.json + 187 excluded in data/excluded/archive-2022.json, ids unique",
    games.length === 1352 && A22.gameCount === 1352 && X22.games.length === 187 && new Set([...ids, ...xIds]).size === 1539, `${games.length} + ${X22.games.length}`);
  check("data: excluded = exactly 2. deild kvenna (91) and Lengjubikar C deild (96); none of them published",
    X22.games.every(g => EXCLUDED_NAME.test(g.competition)) && !games.some(g => EXCLUDED_NAME.test(g.competition)) && JSON.stringify(xFamilies) === JSON.stringify(Object.fromEntries(Object.keys(xFamilies).map(k => [k, EXCLUDED_FAMILIES[k]]))) && Object.keys(xFamilies).length === 2, short(xFamilies));
  check("data: the approved scope per family (men 836, women 271, cups 114, Lengjubikar 283, Reykjavíkurmót 35) = published + excluded",
    Object.keys(EXPECTED_FAMILIES).every(k => (families[k] || 0) + (xFamilies[k] || 0) === EXPECTED_FAMILIES[k]) && Object.keys(families).length === 5, short({ families, xFamilies }));
  check("data: no Meistarakeppni or Faxaflóamót", !games.some(g => /Meistarakeppni|^FM /.test(g.competition)));
  check("data: every match KSÍ season 2022, dated 2022, played with a score",
    games.every(g => g.season === "2022" && g.date.startsWith("2022") && g.status === "PLAYED" && Number.isInteger(g.homeScore) && Number.isInteger(g.awayScore)));
  check("data: KSÍ's own competition names and ids kept (e.g. Lengjubikarinn, RM m.fl., 4. deild karla A riðill)",
    games.some(g => g.competition === "Lengjubikarinn - A deild karla riðill 1") && games.some(g => g.competition === "RM m.fl. karla A-riðill") && games.some(g => g.competition === "4. deild karla A riðill") && games.every(g => Number.isInteger(g.competitionId)));
  check("data: every match has a main referee; every official a person id and an Icelandic role",
    games.every(g => g.officials.some(o => o.role === "Dómari")) && games.every(g => g.officials.every(o => Number.isInteger(o.personId) && /^(Dómari|Aðstoðardómari [12]|Fjórði dómari|Dómaraeftirlitsmaður|Varadómari|Vara aðstoðardómari|Eftirlitsmaður)$/.test(o.role))),
    short([...new Set(games.flatMap(g => g.officials.map(o => o.role)))]));
  const otherIds = new Set(["2023", "2024", "2025", "2026"].flatMap(y => readData(`archive-${y}.json`).games.map(g => g.id)).concat(readData("games.json").games.map(g => g.id)));
  check("data: no 2022 match id in another season or in games.json", !ids.some(id => otherIds.has(id)));
  const inCombined = ARCHIVE.games.filter(g => ids.includes(g.id));
  check("data: every 2022 match exactly once in archive.json, identical to archive-2022.json",
    inCombined.length === 1352 && new Set(ARCHIVE.games.map(g => g.id)).size === ARCHIVE.games.length &&
    inCombined.every(g => JSON.stringify(g) === JSON.stringify(games.find(x => x.id === g.id))) && !ARCHIVE.games.some(g => xIds.includes(g.id)));
  const noReport = ids.filter(id => { const f = path.join(DATA_DIR, "match-reports", `${id}.json`); return !fs.existsSync(f) || String(JSON.parse(fs.readFileSync(f, "utf8")).id) !== String(id); });
  check("data: a match report for every 2022 match", noReport.length === 0, short(noReport.slice(0, 5)));
  const pidNames = new Map();
  [...games, ...readData("archive-2026.json").games].forEach(g => g.officials.forEach(o => { if (o.personId) { if (!pidNames.has(o.personId)) pidNames.set(o.personId, new Set()); pidNames.get(o.personId).add(o.name); } }));
  const split = [...pidNames].filter(([, n]) => n.size > 1);
  check("data: one name per KSÍ person id (2022 and 2026) – no duplicate referee identities", split.length === 0, short(split.map(([p, n]) => [p, [...n]])));
  // Logos in the 2023–2026 form (a full KSÍ file URL, which loads), or none where KSÍ has none
  const logos = [...games, ...X22.games].flatMap(g => [g.homeLogo, g.awayLogo]);   // as imported: published + excluded
  const badLogo = logos.filter(l => l && !/^https:\/\/comet\.ksi\.is\/file\?id=[0-9a-f-]{36}$/.test(l));
  check("data: every team logo a KSÍ file URL like 2023–2026 (none only where KSÍ has no logo)", badLogo.length === 0 && logos.filter(Boolean).length === 2980, short({ bad: badLogo.slice(0, 3), withLogo: logos.filter(Boolean).length }));
  // 2023–2026 import (approved 2026-12-19): only these files change; no file removed
  const touched = git("diff", "--name-only", "--diff-filter=MD", BASE, "--", "data").split("\n").filter(Boolean);
  const ALLOWED = /^data\/(archive(-20(22|23|24|25|26))?\.json|referee-stats\.json|standings(-index|-20\d\d)?\.json|ksi-corrections\.json|match-reports\/(7041432|7042092|7042090|7050864)\.json)$/;
  check("data: only the approved data files differ from production (season archives 2022–2026, archive.json, statistics, standings, corrections, the 4 refreshed 2026 reports); nothing deleted",
    touched.every(f => ALLOWED.test(f)) && !git("diff", "--name-only", "--diff-filter=D", BASE, "--", "data").trim() && !touched.includes("data/archive-2027.json"), touched.filter(f => !ALLOWED.test(f)).join(", "));
  const prod22 = JSON.parse(git("show", `${BASE}:data/archive-2022.json`)).games;
  const nowById = new Map([...games, ...X22.games].map(g => [g.id, g]));
  check("data: every production 2022 match unchanged – published or excluded, byte-identical",
    prod22.length === 1539 && nowById.size === 1539 && prod22.every(g => JSON.stringify(nowById.get(g.id)) === JSON.stringify(g)));
  const prodArchive = JSON.parse(git("show", `${BASE}:data/archive.json`));
  const mine = new Map(ARCHIVE.games.map(g => [g.id, g]));
  check("data: every production match in archive.json byte-identical", prodArchive.games.every(g => JSON.stringify(mine.get(g.id)) === JSON.stringify(g)) && ARCHIVE.games.length === prodArchive.games.length + 1539);
  const prodStats = JSON.parse(git("show", `${BASE}:data/referee-stats.json`));
  check("data: referee-stats.json – the same seasons, default season unchanged; no Reykjavíkurmót or excluded competition in any season",
    Object.keys(STATS.seasons).join() === Object.keys(prodStats.seasons).filter(y => STATS.seasons[y]).join() && STATS.defaultSeason === prodStats.defaultSeason && !!STATS.seasons["2022"] &&
    Object.values(STATS.seasons).flat().every(l => !/^(Reykjavíkurmót|2\. deild kvenna)/.test(l.name)), short({ default: STATS.defaultSeason, seasons: Object.keys(STATS.seasons) }));
  const prodIndex = JSON.parse(git("show", `${BASE}:data/standings-index.json`));
  check("data: standings-index.json – 2022 added after 2023, current season unchanged",
    INDEX.current === prodIndex.current && INDEX.seasons.join() === [...prodIndex.seasons, "2022"].join(), short(INDEX));

  // ---------- 2. names: no duplicate categories ----------
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 300000 });
  const errors = [];
  async function open(url, viewport = DESKTOP) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: EMPTY_WEEK });
      r.continue();
    });
    await page.goto(PREVIEW + url, { waitUntil: "networkidle0" });
    return page;
  }

  try {
    const page = await open("index.html");
    await page.evaluate(() => loadArchives()); await sleep(300);
    const names = await page.evaluate(() => {
      const raw = [...new Set(allGames.filter(g => gameSeason(g) === "2022").map(g => g.competition))];
      return raw.map(r => ({ raw: r, clean: cleanCompetitionName(r), profile: profileCompetitionName(r), family: competitionFamilyName(r) }));
    });
    const profileNames = [...new Set(names.map(n => n.profile))].sort();
    const EXPECTED_PROFILE = ["2. deild karla", "3. deild karla", "4. deild karla", "Besta deild karla", "Besta deild kvenna", "Lengjubikar karla", "Lengjubikar kvenna", "Lengjudeild karla", "Lengjudeild kvenna", "Mjólkurbikar karla", "Mjólkurbikar kvenna", "Reykjavíkurmót karla", "Reykjavíkurmót kvenna"];
    const excludedNames = new Set(X22.games.map(g => g.competition));
    check("names: the 48 KSÍ 2022 competitions – 35 published (13 excluded) – become today's 13 profile competitions", profileNames.join("|") === EXPECTED_PROFILE.join("|") && names.length === 35 && excludedNames.size === 13 && names.every(n => !excludedNames.has(n.raw)), profileNames.join(", "));
    check("names: no historical spelling shown (Lengjubikarinn, RM m.fl., a group without its league)",
      names.every(n => !/Lengjubikarinn|^RM |m\.fl\./.test(n.clean + n.profile) && !/^4\. deild karla [A-E] riðill$/.test(n.clean)), short(names.filter(n => /Lengjubikarinn|RM /.test(n.clean))));
    const otherProfile = await page.evaluate(() => [...new Set(allGames.filter(g => gameSeason(g) !== "2022").map(g => profileCompetitionName(g.competition)))]);
    check("names: every 2022 profile competition but the two league cups and Reykjavíkurmót kvenna (no other season has them) already exists in other seasons (same category, not a new one)",
      profileNames.filter(n => !otherProfile.includes(n)).every(n => /^(Lengjubikar (karla|kvenna)|Reykjavíkurmót kvenna)$/.test(n)), profileNames.filter(n => !otherProfile.includes(n)).join(", "));
    const examples = await page.evaluate(() => ({
      rvk: cleanCompetitionName("RM m.fl. karla A-riðill"), rvkW: cleanCompetitionName("RM m.fl. kvenna"),
      lb: cleanCompetitionName("Lengjubikarinn - A deild karla riðill 1"), lbW: cleanCompetitionName("Lengjubikarinn - B deild kvenna"),
      d4: cleanCompetitionName("4. deild karla A riðill"), cup: profileCompetitionName("Bikarkeppni KSÍ - Mjólkurbikar karla"),
      lbKey: normaliseStandingsKey("Lengjubikarinn - A deild karla Úrslit"), lb27: competitionFamilyName("Lengjubikar karla 2027 - A deild Riðill 1"),
      lb22: competitionFamilyName("Lengjubikarinn - C deild karla riðill 6"), rvk27: competitionFamilyName("Reykjavíkurmót 2027 - Meistaraflokkur karla A riðill"),
    }));
    check("names: Reykjavíkurmót karla – A riðill / Reykjavíkurmót kvenna; Lengjubikar karla - A deild riðill 1 / Lengjubikar kvenna - B deild; 4. deild karla - A riðill; Mjólkurbikar karla",
      examples.rvk === "Reykjavíkurmót karla – A riðill" && examples.rvkW === "Reykjavíkurmót kvenna" && examples.lb === "Lengjubikar karla - A deild riðill 1" && examples.lbW === "Lengjubikar kvenna - B deild" && examples.d4 === "4. deild karla - A riðill" && examples.cup === "Mjólkurbikar karla" && examples.lbKey === "Lengjubikar karla - A deild Úrslit", short(examples));
    check("names: 2022 and 2027 league cup / Reykjavíkurmót share one family", examples.lb22 === examples.lb27 && examples.lb27 === "Lengjubikar karla" && examples.rvk27 === "Reykjavíkurmót karla");
    // JS and Python agree on every 2022 name
    const py = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
    const pyOut = JSON.parse(execFileSync(py, ["-B", "-c", [
      "import json, sys", "sys.path.insert(0, '.')",
      "import ksi_competitions as k, generate_standings as g, build_referee_stats as b",
      "names = json.loads(sys.stdin.read())",
      "print(json.dumps({n: [g.clean_competition_name(n), k.competition_family(n), b.league_name(n, 'Female' if 'kvenna' in n else 'Male')] for n in names}, ensure_ascii=False))",
    ].join("\n")], { cwd: REPO_ROOT, input: JSON.stringify(names.map(n => n.raw)), encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } }));
    const jsKey = await page.evaluate(raw => raw.map(r => [r, cleanCompetitionName(r), competitionFamilyName(r)]), names.map(n => n.raw));
    const disagree = jsKey.filter(([r, clean, fam]) => {
      const [pyClean, pyFam] = pyOut[r];
      return (pyFam || null) !== (fam || null) || (fam ? false : pyClean !== clean.replace("Bikarkeppni KSÍ - ", "Bikarkeppni KSÍ - "));
    });
    check("names: JavaScript and Python give the same table name and family for every 2022 competition", disagree.length === 0, short(disagree.map(d => [d[0], d[1], pyOut[d[0]]])));
    const statLeagues = [...new Set(Object.values(pyOut).map(v => v[2]).filter(Boolean))].sort();
    check("names: Hverjir dæma hvar? leagues for 2022 – today's names only", statLeagues.join("|") === ["2. deild karla", "3. deild karla", "4. deild karla", "Besta deild karla", "Besta deild kvenna", "Lengjubikar karla", "Lengjubikar kvenna", "Lengjudeild karla", "Lengjudeild kvenna", "Reykjavíkurmót karla", "Reykjavíkurmót kvenna"].join("|"), statLeagues.join(", "));
    await page.close();

    // ---------- 3. referee profile ----------
    // The busiest 2022 main referee who also refereed in later seasons
    const refCount = {};
    games.forEach(g => g.officials.filter(o => o.role === "Dómari").forEach(o => { refCount[o.name] = (refCount[o.name] || 0) + 1; }));
    const later = new Set(ARCHIVE.games.filter(g => !g.date.startsWith("2022")).flatMap(g => (g.officials || []).map(o => o.name)));
    const ref = Object.entries(refCount).filter(([n]) => later.has(n)).sort((a, b) => b[1] - a[1])[0][0];
    const seasonOf = g => (/^20\d{2}$/.test(String(g.season || "")) ? String(g.season) : g.date.slice(0, 4));
    // the profile counts every match except Reykjavíkurmót (tests/policy.js)
    const mineAll = ARCHIVE.games.filter(g => countsInStatistics(g) && (g.officials || []).some(o => o.name === ref) && (g.status === "PLAYED" || Number.isInteger(g.homeScore)));
    const mine22 = mineAll.filter(g => seasonOf(g) === "2022");
    for (const viewport of [DESKTOP, MOBILE]) {
      const label = viewport === DESKTOP ? "desktop" : "phone";
      const p = await open("index.html#" + new URLSearchParams({ profill: ref }), viewport);
      await p.waitForFunction(n => document.querySelector(".rp-hero h1")?.textContent.trim() === n, { timeout: 60000 }, ref);
      const seasons = await p.$$eval(".rp-season[data-profile-season]", b => b.map(x => x.dataset.profileSeason));
      const defaultSeason = await p.$eval(".rp-season.is-active", b => b.dataset.profileSeason);
      check(`profile (${label}): 2022 in the season selector (pills and dropdown), 2026 still the default`, seasons.includes("2022") && seasons.indexOf("2022") === seasons.length - 2 && seasons.at(-1) === "all" && defaultSeason === "2026" &&
        await p.$eval("#refereeSeasonSelect", s => [...s.options].some(o => o.value === "2022")), short({ seasons, defaultSeason }));
      await p.evaluate(() => document.querySelector('.rp-season[data-profile-season="2022"]').click()); await sleep(1200);
      const view = await p.evaluate(() => ({
        total: document.querySelector(".rp-hero-total")?.textContent.replace(/\s+/g, " ").trim(),
        comps: [...document.querySelectorAll(".rp-competitions .rp-comp-row")].map(r => ({ name: r.querySelector(".rp-comp-name").textContent.trim(), count: Number(r.querySelector(".rp-comp-count").textContent) })),
      }));
      const compSum = view.comps.reduce((s, c) => s + c.count, 0);
      check(`profile (${label}): ${ref} 2022 – "leikir 2022" equals an independent recount (${mine22.length}) and the Keppnir rows add up to it`,
        new RegExp(`^${mine22.length}\\b`).test(view.total || "") && /2022/.test(view.total || "") && compSum === mine22.length, short({ total: view.total, compSum, expected: mine22.length }));
      const compNames = view.comps.map(c => c.name);
      check(`profile (${label}): Keppnir 2022 in today's names, each once`, new Set(compNames).size === compNames.length && compNames.every(n => !/Lengjubikarinn|RM |riðill|Úrslit|umspil|Efri|Neðri/.test(n)), compNames.join(", "));
      await p.evaluate(() => document.querySelector('.rp-season[data-profile-season="all"]').click()); await sleep(1200);
      const all = await p.evaluate(() => document.querySelector(".rp-hero-total")?.textContent.replace(/\s+/g, " ").trim());
      check(`profile (${label}): Öll tímabil includes 2022 (${mineAll.length} matches)`, new RegExp(`^${mineAll.length}\\b`).test(all || ""), short({ all, expected: mineAll.length }));
      // a 2022 match opens its Leikskýrsla (Sjá alla leiki → 2022)
      await p.evaluate(() => document.querySelector('.rp-season[data-profile-season="2022"]').click()); await sleep(900);
      const report = await p.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const all = document.querySelector(".rp-card [data-rp-all-matches]"); if (!all) return { error: "no Sjá alla leiki" };
        all.click(); await wait(900);
        const chip = document.querySelector('#profileHistory [data-sh-season="2022"]');
        if (!chip) return { error: "no 2022 season chip in Sjá alla leiki" };
        chip.click(); await wait(600);
        const button = document.querySelector("#profileHistory button[data-report-id]");
        if (!button) return { error: "no 2022 report button" };
        const id = button.dataset.reportId; button.click();
        for (let i = 0; i < 60 && !document.querySelector(".timeline-event-card"); i++) await wait(200);
        return { id, events: document.querySelectorAll(".timeline-event-card").length };
      });
      check(`profile (${label}): a 2022 score opens its Leikskýrsla with the match events`, !report.error && report.events > 0 && ids.includes(Number(report.id)), short(report));
      await p.close();
    }

    // ---------- 4. Hverjir dæma hvar? ----------
    const s = await open("referee-stats.html");
    await s.waitForSelector(".stats-row", { timeout: 60000 });
    const opts = await s.evaluate(() => ({ options: [...document.querySelectorAll("#statsYearSelect option")].map(o => o.value), selected: document.getElementById("statsYearSelect").value }));
    check("Hverjir dæma hvar?: 2022 is the oldest season in the dropdown, 2026 still selected", opts.options.at(-1) === "2022" && opts.selected === STATS.defaultSeason, short(opts));
    await s.evaluate(() => { const sel = document.getElementById("statsYearSelect"); sel.value = "2022"; sel.dispatchEvent(new Event("change", { bubbles: true })); }); await sleep(1200);
    const rail = await s.evaluate(() => [...document.querySelectorAll(".stats-rail-item")].map(i => i.textContent.replace(/\s+/g, " ").trim()));
    const leagues22 = STATS.seasons["2022"].map(l => l.name);
    check("Hverjir dæma hvar?: the 2022 competitions are today's names, each once (Lengjubikar merged); no Reykjavíkurmót (not counted) or excluded competition",
      new Set(leagues22).size === leagues22.length && leagues22.includes("Lengjubikar karla") && !leagues22.some(n => /^Reykjavíkurmót|^2\. deild kvenna/.test(n)) && !leagues22.some(n => /Lengjubikarinn|RM |riðill/.test(n)) && leagues22.every(n => rail.some(r => r.includes(n))) && !rail.some(r => /Reykjavíkurmót|2\. deild kvenna/.test(r)), short({ leagues22, rail }));
    const besta = STATS.seasons["2022"].find(l => l.name === "Besta deild karla");
    const bestaGames = games.filter(g => /^Besta deild karla/.test(g.competition));
    const refs = {};
    bestaGames.forEach(g => g.officials.filter(o => o.role === "Dómari").forEach(o => { refs[o.name] = (refs[o.name] || 0) + 1; }));
    const statRefs = Object.fromEntries((besta?.referees || []).map(r => [r.name, r.appearances ?? r.games ?? r.count]));
    const diffs = Object.entries(refs).filter(([n, c]) => statRefs[n] !== c);
    check("Hverjir dæma hvar?: Besta deild karla 2022 referee counts equal an independent recount (regular season + Efri/Neðri hluti)", !!besta && diffs.length === 0 && bestaGames.length === 162, short({ diffs: diffs.slice(0, 3), sample: Object.entries(statRefs).slice(0, 2) }));
    await s.close();

    // ---------- 5. Stöðutöflur ----------
    const st = await open("index.html");
    await st.evaluate(() => openStandingsMenu()); await sleep(900);
    const pills = await st.$$eval("[data-st-season]", b => b.map(x => x.dataset.stSeason));
    check("Stöðutöflur: 2022 in the season selector after 2023", pills.join() === INDEX.seasons.join() && pills.at(-1) === "2022", pills.join());
    await st.evaluate(() => document.querySelector('[data-st-season="2022"]').click()); await sleep(1200);
    const menu = await st.evaluate(() => {
      const sel = document.querySelector("[data-st-competition-select]");
      return { groups: [...sel.querySelectorAll("optgroup")].map(g => ({ label: g.label, items: [...g.querySelectorAll("option")].map(o => o.value) })) };
    });
    const groupOf = k => menu.groups.find(g => g.items.includes(k))?.label;
    const all22 = menu.groups.flatMap(g => g.items);
    check("Stöðutöflur 2022: Karlar / Konur only; the cups (knockout) and Úrslit / umspil stages not offered",
      menu.groups.map(g => g.label).join("|") === "Karlar|Konur" && !all22.some(k => /Mjólkurbikar|Úrslit|umspil/i.test(k)), short(menu.groups.map(g => g.label)));
    check("Stöðutöflur 2022: every league, split and group table offered (4. deild A–E, Lengjubikar groups with the leagues, Reykjavíkurmót groups); excluded competitions (2. deild kvenna, Lengjubikar C deild) not offered",
      ["Besta deild karla", "Besta deild karla - Efri hluti", "Lengjudeild karla", "2. deild karla", "3. deild karla", "4. deild karla - A riðill", "4. deild karla - E riðill", "Lengjubikar karla - A deild riðill 1"].every(k => groupOf(k) === "Karlar") &&
      ["Besta deild kvenna", "Lengjudeild kvenna", "Lengjubikar kvenna - B deild"].every(k => groupOf(k) === "Konur") &&
      all22.some(k => /^Reykjavíkurmót karla – A riðill$/.test(k)) && !all22.some(k => /^2\. deild kvenna|C deild/.test(k)), short(menu.groups));
    await st.evaluate(() => { const sel = document.querySelector("[data-st-competition-select]"); sel.value = "Besta deild karla"; sel.dispatchEvent(new Event("change", { bubbles: true })); }); await sleep(900);
    const table = await st.evaluate(() => [...document.querySelectorAll(".st-row")].map(r => ({ team: r.querySelector(".st-team-name").textContent.trim(), pts: Number(r.querySelector(".st-points").textContent) })));
    const official = KSI_BESTA_KARLA_2022.map(r => ({ team: r[0], pts: r[7] }));
    check("Stöðutöflur 2022: Besta deild karla equals KSÍ's official table (order and points) on the page", JSON.stringify(table) === JSON.stringify(official), short(table));
    const data = (ST22["Besta deild karla"] || []).map(r => [r.team, r.played, r.won, r.drawn, r.lost, r.goalsFor, r.goalsAgainst, r.points]);
    check("Stöðutöflur 2022: standings-2022.json Besta deild karla equals KSÍ's official table (P W D L GF GA Pts)", JSON.stringify(data) === JSON.stringify(KSI_BESTA_KARLA_2022), short(data.slice(0, 2)));
    await st.close();

    // ---------- 6. documented KSÍ corrections (data/ksi-corrections.json) ----------
    // KSÍ's files unchanged; the corrections counted everywhere; the match
    // report shows KSÍ's record with the corrections marked; no shoot-out result
    const { CORRECTIONS, statisticalEvents } = require("./ksi-corrections");
    const reportOf = id => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "match-reports", `${id}.json`), "utf8"));
    const REQUIRED = ["id", "matchId", "season", "date", "competition", "match", "referee", "action", "status", "events", "evidence", "reasoning", "effect", "displayNote", "checked"];
    const incomplete = CORRECTIONS.filter(c => REQUIRED.some(k => c[k] === undefined || c[k] === "" || (Array.isArray(c[k]) && !c[k].length)) || !/^\d{4}-\d{2}-\d{2}$/.test(c.checked));
    // 2022 (3.4): two inferred corrections; 2023–2025 import: shoot-outs confirmed by KSÍ's match page
    check("corrections: each entry documented (evidence, reasoning, effect, event ids, status, date checked)",
      CORRECTIONS.length >= 2 && incomplete.length === 0 && CORRECTIONS.filter(c => c.season === "2022").every(c => c.status === "inferred") && CORRECTIONS.every(c => ["inferred", "confirmed"].includes(c.status)), short(incomplete.map(c => c.id)));
    const shoot = reportOf(689436), dup = reportOf(762832);
    const kicks = shoot.events.filter(e => [5576421, 5576418, 5576422, 5576424].includes(e.eventId));
    const red = dup.events.find(e => e.eventId === 6135324);
    check("corrections: KSÍ's reports unchanged (four PENALTY events in SECOND_HALF; the RED still there)",
      kicks.length === 4 && kicks.every(e => e.eventType.fcdName === "PENALTY" && e.matchPhase.fcdName === "SECOND_HALF") && red?.eventType.fcdName === "RED" &&
      git("status", "--porcelain", "--", "data/match-reports/689436.json", "data/match-reports/762832.json").split("\n").every(l => !l || l.startsWith("??")));
    const pyCheck = execFileSync(py, ["-B", "ksi_corrections.py", "check"], { cwd: REPO_ROOT, encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    check("corrections: Python verifies every correction against the KSÍ reports", new RegExp(`^${CORRECTIONS.length} corrections verified`).test(pyCheck.trim()), pyCheck.trim());
    const statRow = (league, name) => STATS.seasons["2022"].find(l => l.name === league)?.referees.find(r => r.name === name);
    const lbW = STATS.seasons["2022"].find(l => l.name === "Lengjubikar kvenna");
    const twana = statRow("Lengjubikar kvenna", "Twana Khalid Ahmed"), samir = statRow("Lengjubikar karla", "Samir Mesetovic");
    // Both 2022 corrected matches are in Lengjubikar C deild, now excluded: kept with their
    // reports and corrections, and counted nowhere (the corrections keep verifying above)
    const lbRefs = (re, name) => games.filter(g => re.test(g.competition) && g.status === "PLAYED" && g.officials.some(o => o.name === name && o.role === "Dómari")).length;
    check("corrections: the two corrected 2022 matches (ÍA – Sindri, RB – Árbær) are in excluded competitions – kept in data/excluded, not in the published archive",
      [689436, 762832].every(id => xIds.includes(id) && !ids.includes(id) && !ARCHIVE.games.some(g => g.id === id)));
    check("corrections: Hverjir dæma hvar? Lengjubikar 2022 – Twana Khalid Ahmed and Samir Mesetovic counted only in published matches (independent recount)",
      (twana?.appearances || 0) === lbRefs(/^Lengjubikarinn - .*kvenna/, "Twana Khalid Ahmed") && (samir?.appearances || 0) === lbRefs(/^Lengjubikarinn - .*karla/, "Samir Mesetovic"), short({ twana, samir }));
    // Profiles: Víti / Rauð spjöld / Seinna gula equal a recount with the corrections
    const seasonGames = season => ARCHIVE.games.filter(g => countsInStatistics(g) && (/^20\d{2}$/.test(String(g.season || "")) ? String(g.season) : g.date.slice(0, 4)) === season);
    const recount = (name, season) => {
      const c = { "Víti": 0, "Rauð spjöld": 0, "Seinna gula": 0, raw: 0 };
      for (const g of seasonGames(season).filter(g => g.officials.some(o => o.name === name && /^(Dómari|Referee)$/.test(o.role)))) {
        const rep = reportOf(g.id);
        for (const e of statisticalEvents(rep)) {
          const t = e.eventType.fcdName;
          if ((t === "PENALTY" || t === "PENALTY_FAILED") && e.matchPhase?.fcdName !== "PEN") c["Víti"]++;
          if (t === "RED" || t === "EXPULSION") c["Rauð spjöld"]++;
          if (t === "SECOND_YELLOW") c["Seinna gula"]++;
        }
        c.raw += (rep.events || []).filter(e => ["PENALTY", "PENALTY_FAILED", "RED", "EXPULSION", "SECOND_YELLOW"].includes(e.eventType.fcdName) && e.matchPhase?.fcdName !== "PEN").length;
      }
      return c;
    };
    // The two 2022 corrections are in Lengjubikar C deild, excluded since 2026-12-19, so they no
    // longer change a profile (0 removed); the 2023 and 2025 shoot-out corrections do
    const CASES = [["Twana Khalid Ahmed", "2022", 0], ["Samir Mesetovic", "2022", 0], ["Einar Ingi Jóhannsson", "2023", 3], ["Tomasz Piotr Zietal", "2025", 8]];
    for (const [name, season, removed] of CASES) {
      const want = recount(name, season);
      const p = await open("index.html#" + new URLSearchParams({ profill: name }));
      await p.waitForFunction(n => document.querySelector(".rp-hero h1")?.textContent.trim() === n, { timeout: 60000 }, name);
      await p.evaluate(s => document.querySelector(`.rp-season[data-profile-season="${s}"]`).click(), season);
      await p.waitForFunction(s => document.querySelector(`.rp-season.is-active[data-profile-season="${s}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 60000 }, season); await sleep(600);
      const got = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll(".rp-event")].map(e => [e.querySelector(".rp-event-label")?.textContent.trim(), Number(e.querySelector(".rp-event-value")?.textContent.trim())])));
      check(`corrections: profile ${name} ${season} – Víti, Rauð spjöld, Seinna gula equal a recount with the corrections (${removed} KSÍ event${removed > 1 ? "s" : ""} not counted)`,
        ["Víti", "Rauð spjöld", "Seinna gula"].every(k => got[k] === want[k]) && want.raw - (want["Víti"] + want["Rauð spjöld"] + want["Seinna gula"]) === removed, short({ got, want }));
      await p.close();
    }
    // Match reports: KSÍ's record, corrections marked, no shoot-out result inferred
    const mr = await open("index.html");
    const show = async id => mr.evaluate(async id => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const prev = document.getElementById("match-report-content"); if (prev) prev.innerHTML = "";
      MatchReport.open(String(id));
      for (let i = 0; i < 60 && !document.querySelector("#match-report-content .timeline-event-card"); i++) await wait(200);
      const content = document.getElementById("match-report-content");
      const out = {
        scores: [...content.querySelectorAll(".match-report-score-progress")].map(s => s.textContent.trim()),
        penaltyBlocks: [...content.querySelectorAll(".penalty-result")].map(b => b.textContent.replace(/\s+/g, " ").trim()),
        notes: [...content.querySelectorAll("[data-ksi-correction]")].map(n => n.dataset.ksiCorrection),
        reds: content.querySelectorAll(".timeline-event-card .red-card").length,
        events: content.querySelectorAll(".timeline-event-card").length,
      };
      MatchReport.close(); await wait(200);
      return out;
    }, id);
    const a = await show(689436), b = await show(762832);
    check("corrections: ÍA – Sindri report – the timeline ends 2 - 2, the four kicks shown as a shoot-out with KSÍ's note and no result",
      a.scores.at(-1) === "2 - 2" && a.scores.length === 4 && a.penaltyBlocks.length === 1 && /VÍTASPYRNUKEPPNI/.test(a.penaltyBlocks[0]) && !/\d\s*-\s*\d/.test(a.penaltyBlocks[0]) && a.notes.includes("2022-689436-shootout"), short(a));
    check("corrections: RB – Árbær report – KSÍ's red still shown, marked as not counted", b.notes.includes("2022-762832-duplicate-dismissal") && b.reds >= 1, short(b));
    await mr.close();
  } finally {
    await browser.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
