// Dómarar 3.1 – profiles for every official, and Fróðleikur
//
//   availability – every official in the match data (all roles, with or
//                  without a photograph) has a profile, from every entry
//                  point: deep link, the name menu on a match card, the
//                  search profile button and "Hverjir dæma hvar?"
//   header       – initials without a photograph, no DÓMARI label,
//                  classification only when known
//   roles        – one career profile: every role counted once (English
//                  and Icelandic names merged), Keppnir adds up; Spjöld og
//                  víti only for people who have been main referee
//   Fróðleikur   – values recomputed here from data/archive.json and the
//                  match reports (independent code) for several people,
//                  every season and Öll; all five facts count every
//                  on-field role (Dómari, AD1/AD2, Fjórði dómari, Vara
//                  aðstoðardómari), never observer or delegate matches;
//                  synthetic cases for ties, roles, awarded results,
//                  shoot-outs, thresholds
//   interface    – TOPP 5 lists expand, match records open Leikskýrsla
//                  in front of the profile (hit-tested, every match link
//                  incl. tied records), closing keeps the profile's scroll
//                  and expanded lists, Escape closes only the topmost
//                  panel, desktop + mobile layout
//
// The test page gets an empty games.json, so the data is the archive.
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");
const { RM, countsInStatistics } = require("./policy");

const EMPTY_WEEK = JSON.stringify({ updatedAt: new Date().toISOString(), games: [] });
const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
// Profile statistics and Fróðleikur count every match except Reykjavíkurmót (tests/policy.js);
// ARCHIVE (every match) is kept for who has a profile.
const STAT = ARCHIVE.filter(countsInStatistics);
const REPORT_DIR = path.join(DATA_DIR, "match-reports");
const REPORT_IDS = new Set(fs.readdirSync(REPORT_DIR).map(f => f.replace(/\.json$/, "")));
const reportCache = new Map();
const report = id => {
  id = String(id);
  if (!REPORT_IDS.has(id)) return null;
  if (!reportCache.has(id)) reportCache.set(id, JSON.parse(fs.readFileSync(path.join(REPORT_DIR, `${id}.json`), "utf8")));
  return reportCache.get(id);
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };
const DESKTOP = { width: 1440, height: 1000 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

// ---------- independent expectations (Node) ----------
const lc = s => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
const ON_FIELD = new Set(["dómari", "referee", "aðstoðardómari 1", "assistant referee 1", "aðstoðardómari 2", "assistant referee 2", "fjórði dómari", "fourth official", "vara aðstoðardómari", "reserve assistant referee"]);
const REFEREE = new Set(["dómari", "referee"]);
const CARDS = new Set(["YELLOW", "SECOND_YELLOW", "RED", "EXPULSION"]);
const GOALS = new Set(["GOAL", "OWN_GOAL", "PENALTY"]);
const SEASONS = [...new Set(ARCHIVE.map(g => g.date.slice(0, 4)))].sort().reverse();

function expected(name, season) {
  const games = STAT.filter(g => g.status === "PLAYED" && (season === "all" || g.date.startsWith(season)) && (g.officials || []).some(o => o.name === name));
  const colleagues = new Map(), venues = new Map(), teams = new Map(); const cards = [], goals = [];
  const bump = (map, key, extra, g) => { const e = map.get(key) || { key, count: 0, last: 0, ...extra }; e.count++; e.last = Math.max(e.last, Date.parse(g.date)); map.set(key, e); };
  for (const g of games) {
    const mine = g.officials.filter(o => o.name === name);
    // Every fact: any on-field role; observer and delegate matches count for nothing
    if (!mine.some(o => ON_FIELD.has(lc(o.role)))) continue;
    new Set(g.officials.filter(o => o.name && o.name !== name && ON_FIELD.has(lc(o.role))).map(o => o.name.trim())).forEach(n => bump(colleagues, n, { label: n }, g));
    const v = g.facility.replace(/\s+/g, " ").trim(); if (v) bump(venues, v, { label: v }, g);
    for (const t of [g.home, g.away]) { const base = t.replace(/\s+/g, " ").trim().replace(/\s+Fullorðnir\s+(Karlar|Konur)$/i, ""); bump(teams, `${base}|${g.gender}`, { label: base, women: g.gender === "Female" }, g); }
    const r = report(g.id); if (!r) continue;
    const ev = r.events || [];
    cards.push({ id: String(g.id), date: Date.parse(g.date), centre: mine.some(o => REFEREE.has(lc(o.role))), value: ev.filter(e => CARDS.has(e.eventType?.fcdName)).length });
    const h = r.homeTeamResult?.current, a = r.awayTeamResult?.current;
    if (Number.isInteger(h) && Number.isInteger(a)) {
      const goalEvents = ev.filter(e => GOALS.has(e.eventType?.fcdName) && e.matchPhase?.fcdName !== "PEN").length;
      if (!(h + a > 0 && goalEvents === 0)) goals.push({ id: String(g.id), date: Date.parse(g.date), value: h + a });
    }
  }
  const list = map => {
    const entries = [...map.values()].sort((x, y) => y.count - x.count);
    if (!entries.length || entries[0].count < 2) return null;
    entries.forEach(e => { e.rank = 1 + entries.filter(o => o.count > e.count).length; });
    const leaders = entries.filter(e => e.rank === 1);
    const latest = Math.max(...leaders.map(e => e.last));
    return { leaders, latestLeaders: leaders.filter(e => e.last === latest).map(e => e.label), top: entries.filter(e => e.rank <= 5) };
  };
  // 3.6 (approved): for Spjaldamesti leikurinn a tie puts the matches where the person was
  // the centre referee first, then the most recent; other records stay most recent first
  const record = (items, centreFirst = false) => {
    if (items.length < 2) return null;
    const best = Math.max(...items.map(i => i.value)); if (best <= 0) return null;
    const rank = i => (centreFirst && i.centre ? 0 : 1);
    const tied = items.filter(i => i.value === best).sort((x, y) => rank(x) - rank(y) || y.date - x.date);
    return { value: best, ids: tied.map(i => i.id), latestDate: tied[0].date, tiedLatest: tied.filter(i => rank(i) === rank(tied[0]) && i.date === tied[0].date).map(i => i.id) };
  };
  const team = list(teams);
  if (team) team.mixed = team.top.some(e => e.women) && team.top.some(e => !e.women);
  return { colleague: list(colleagues), venue: list(venues), team, cards: record(cards, true), goals: record(goals) };
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 300000 });
  const errors = [];

  async function newPage(viewport, { url = "index.html", archives = true } = {}) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: EMPTY_WEEK });
      return r.continue();
    });
    await page.goto(PREVIEW + url, { waitUntil: "networkidle0" });
    if (archives) { await page.evaluate(() => loadArchives()); await sleep(300); }
    return page;
  }
  const openProfile = async (page, name, season) => {
    await page.evaluate((n, s) => renderRefereeProfileV2(n, s), name, season);
    await page.waitForFunction(s => document.querySelector(`.rp-season.is-active[data-profile-season="${s}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 30000 }, season);
    await sleep(150);
  };

  // People by role history (from the archive)
  const roles = new Map();
  for (const g of ARCHIVE) for (const o of g.officials || []) { if (!o.name) continue; const s = roles.get(o.name) || new Set(); s.add(o.role); roles.set(o.name, s); }
  const everyone = [...roles.keys()];
  const observerOnly = everyone.filter(n => [...roles.get(n)].every(r => /observer|eftirlits/i.test(r)));
  // Both data spellings, and only ever an observer (2022 made Gunnar Helgason, the first such name, also an assistant)
  const observerBoth = observerOnly.find(n => roles.get(n).has("Referee Observer") && roles.get(n).has("Dómaraeftirlitsmaður"));
  const delegate = everyone.find(n => [...roles.get(n)].some(r => /delegate/i.test(r)));
  const assistantOnly = everyone.find(n => [...roles.get(n)].every(r => /assistant|aðstoð/i.test(r)) && STAT.filter(g => g.officials.some(o => o.name === n)).length > 20);

  const page = await newPage(DESKTOP);
  const listed = await page.evaluate(() => Object.keys(refereeProfiles));
  const noPhoto = await page.evaluate(() => Object.entries(refereeProfiles).filter(([, p]) => !p.image).map(([n]) => n));

  // ================= 1. availability =================
  const missing = await page.evaluate(names => names.filter(n => !hasRefereeProfile(n) || profilePersonName(n) !== n), everyone);
  check(`every official in the match data has a profile (${everyone.length} people, all roles)`, missing.length === 0 && everyone.length > 300, missing.slice(0, 5).join(", "));
  const unlisted = everyone.filter(n => !listed.includes(n));
  check("people outside the hand-written list are included (photograph list only adds details)", unlisted.length > 200, `${unlisted.length} not in refereeProfiles`);
  const caseName = await page.evaluate(n => profilePersonName(n.toLocaleUpperCase("is")), observerOnly[0]);
  check("a name in other letter case finds the same person", caseName === observerOnly[0], caseName);
  const nobody = await page.evaluate(() => [hasRefereeProfile("Enginn Svona Maður"), hasRefereeProfile("")]);
  check("an unknown name has no profile", nobody.every(v => v === false), short(nobody));

  for (const [label, name] of [["observer", observerOnly[0]], ["match delegate", delegate], ["assistant referee", assistantOnly], ["referee without photograph", noPhoto.find(n => everyone.includes(n))]]) {
    const p = await newPage(DESKTOP, { archives: false });
    await p.evaluate(n => { location.hash = new URLSearchParams({ profill: n, timabil: "all" }).toString(); handleV3DeepLink(); }, name);
    await p.waitForFunction(n => document.querySelector(".rp-hero h1")?.textContent.trim() === n, { timeout: 30000 }, name).catch(() => {});
    const shown = await p.evaluate(() => document.querySelector(".rp-hero h1")?.textContent.trim() || null);
    check(`deep link opens the profile of a ${label}`, shown === name, `${name}: ${shown}`);
    await p.close();
  }

  // Name menu on a match card: "Sjá prófíl" for an observer
  {
    const game = STAT.find(g => g.officials.some(o => o.name === observerOnly[0]));
    const p = await newPage(DESKTOP);
    await p.evaluate(n => runSearchFor(n), observerOnly[0]);
    await p.waitForSelector(".fixture-card", { timeout: 20000 }).catch(() => {});
    await sleep(400);
    const entry = await p.evaluate(() => {
      const b = document.querySelector(".referee-profile-button");
      return b ? { name: b.dataset.refereeProfile, initials: b.querySelector(".referee-profile-button-image.is-initials")?.textContent.trim() || null, img: !!b.querySelector("img") } : null;
    });
    check("search: an observer's exact name shows the profile button with initials", entry && entry.name === observerOnly[0] && entry.initials && !entry.img, short(entry));
    const hasLink = await p.evaluate(n => { const link = [...document.querySelectorAll(".official-link")].find(l => l.dataset.searchTerm === n); if (!link) return false; link.id = "test-observer-link"; link.scrollIntoView({ block: "center" }); return true; }, observerOnly[0]);
    let menu = null;
    if (hasLink) {
      await p.hover("#test-observer-link"); await sleep(600);
      menu = await p.evaluate(() => [...document.querySelectorAll("#official-menu:not([hidden]) .official-menu-label")].map(i => i.textContent.trim()));
    }
    check("match card: the observer's name menu offers Sjá prófíl", Array.isArray(menu) && menu.includes("Sjá prófíl"), short({ menu, game: game?.id }));
    const history = await p.evaluate(n => [...document.querySelectorAll(".fixture-card")].filter(c => c.innerText.includes(n)).length, observerOnly[0]);
    // search lists every match (Reykjavíkurmót included), so ARCHIVE here
    const observed = ARCHIVE.filter(g => g.officials.some(o => o.name === observerOnly[0])).length;
    check("match history (search) lists every match in every role, observer matches included", history === observed, `${history} cards, ${observed} in the archive`);
    await p.close();
  }

  // Hverjir dæma hvar?: Dómaraprófíll on every row and role
  {
    const p = await newPage(DESKTOP, { url: "referee-stats.html", archives: false });
    await p.waitForFunction(() => document.querySelector("#statsRanking .stats-row"), { timeout: 20000 });
    const roleResults = [];
    for (const role of ["referees", "assistants", "fourthOfficials"]) {
      const ok = await p.evaluate(async r => {
        const button = document.querySelector(`[data-role="${r}"]`);
        button?.click();
        await new Promise(res => setTimeout(res, 300));
        const count = Math.min(document.querySelectorAll("#statsRanking .stats-row").length, 12);
        const without = [];
        for (let i = 0; i < count; i++) {
          // rows are re-rendered on open: look them up again each time
          document.querySelectorAll("#statsRanking .stats-row")[i].querySelector(".stats-row-button").click();
          await new Promise(res => setTimeout(res, 60));
          const open = document.querySelector("#statsRanking .stats-row.is-open");
          const link = open?.querySelector("[data-stats-profile]");
          const name = open?.querySelector(".stats-name")?.textContent.trim();
          if (!link || new URLSearchParams(link.getAttribute("href").split("#")[1]).get("profill") !== name) without.push(name || i);
          open?.querySelector(".stats-row-button")?.click();
          await new Promise(res => setTimeout(res, 30));
        }
        return { role: r, rows: count, without };
      }, role);
      roleResults.push(ok);
    }
    check("Hverjir dæma hvar?: every opened official offers Dómaraprófíll (Dómari, AD, Fjórði)", roleResults.every(r => r.rows > 0 && r.without.length === 0), short(roleResults));
    await p.close();
  }

  // ================= 2. header and roles =================
  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const p = await newPage(viewport);
    const header = async name => { await openProfile(p, name, "all"); return p.evaluate(() => ({
      eyebrow: !!document.querySelector(".rp-eyebrow"), img: document.querySelector(".rp-photo-img")?.getAttribute("src") || null,
      initials: document.querySelector(".rp-photo-initials")?.textContent.trim() || null,
      chips: [...document.querySelectorAll(".rp-chip")].map(c => c.textContent.replace(/\s+/g, " ").trim()),
      roleCards: [...document.querySelectorAll(".rp-stat:not(.is-total)")].map(s => [s.querySelector(".rp-stat-label").textContent.trim(), Number(s.querySelector(".rp-stat-value").textContent)]),
      fullNames: [...document.querySelectorAll(".rp-stat:not(.is-total)")].map(s => s.getAttribute("title") || s.querySelector(".rp-stat-label").textContent.trim()),
      compRoles: [...document.querySelectorAll(".rp-comp-roles")].map(r => r.textContent.trim()),
      total: Number(document.querySelector(".rp-stat.is-total .rp-stat-value")?.textContent),
      compTotal: [...document.querySelectorAll(".rp-comp-count")].reduce((n, c) => n + Number(c.textContent), 0),
      events: !!document.querySelector(".rp-events"), facts: !!document.querySelector(".rp-facts"),
      overflow: document.querySelector(".rp-card").scrollWidth - document.querySelector(".rp-card").clientWidth })); };

    const withPhoto = listed.find(n => everyone.includes(n) && !noPhoto.includes(n));
    const a = await header(withPhoto);
    const listedInfo = await p.evaluate(n => refereeProfiles[n], withPhoto);
    check(`${label}: photograph kept, no DÓMARI label, classification shown`, a.img === listedInfo.image && !a.initials && !a.eyebrow && (!listedInfo.category || a.chips.includes(listedInfo.category)), short(a));

    const obs = await header(observerBoth || observerOnly[0]);
    const words = (observerBoth || observerOnly[0]).split(/\s+/);
    check(`${label}: no photograph → initials avatar (as on Hverjir dæma hvar?)`, !obs.img && obs.initials === (words[0][0] + words[1][0]).toUpperCase(), short(obs));
    check(`${label}: unknown classification → no badges`, obs.chips.length === 0, short(obs.chips));
    const observed = STAT.filter(g => g.officials.some(o => o.name === (observerBoth || observerOnly[0])));
    check(`${label}: observer – one card (Eftirlitsmaður, full name Dómaraeftirlitsmaður) for both data spellings, all matches counted`,
      obs.roleCards.length === 1 && obs.roleCards[0][0] === "Eftirlitsmaður" && obs.roleCards[0][1] === observed.length && obs.total === observed.length && obs.compTotal === observed.length,
      short({ who: observerBoth || observerOnly[0], cards: obs.roleCards, total: obs.total, comps: obs.compTotal, data: observed.length }));
    check(`${label}: observer – full role name Dómaraeftirlitsmaður kept, Keppnir rows use Eftirlitsmaður`, obs.fullNames[0] === "Dómaraeftirlitsmaður" && obs.compRoles.every(r => /^Eftirlitsmaður \d+$/.test(r)), short({ full: obs.fullNames, rows: obs.compRoles }));
    check(`${label}: observer – Spjöld og víti and Fróðleikur hidden`, !obs.events && !obs.facts, short(obs));

    const del = await header(delegate);
    const delegated = STAT.filter(g => g.officials.some(o => o.name === delegate)).length;
    check(`${label}: match delegate shown as Dómaraeftirlitsmaður (card: Eftirlitsmaður), sections that do not apply hidden`, del.roleCards.length === 1 && del.roleCards[0][0] === "Eftirlitsmaður" && del.roleCards[0][1] === delegated && del.total === delegated && !del.events && !del.facts, short(del));
    const source = await p.evaluate(n => allGames.filter(g => (g.officials || []).some(o => o.name === n)).flatMap(g => g.officials.filter(o => o.name === n).map(o => o.role)), delegate);
    check(`${label}: source data keeps "Match Delegate"`, source.length === delegated && source.every(r => r === "Match Delegate"), short(source));

    // Observer and delegate in the same match (both roles listed): one match, one card
    const both = await p.evaluate(RM => {
      const name = "Prófun Eftirlit";
      // a counted match (not Reykjavíkurmót, tests/policy.js) as the template
      const counts = g => !(new RegExp(RM.type, "i").test(g.competitionType || "") || new RegExp(RM.name, "i").test(g.competition || ""));
      const base = allGames.find(g => g.status === "PLAYED" && (g.officials || []).length && counts(g));
      const fake = (id, roles) => ({ ...base, id, officials: [...base.officials, ...roles.map(role => ({ name, role }))] });
      allGames.push(fake("test-both-1", ["Referee Observer", "Match Delegate"]), fake("test-both-2", ["Match Delegate"]), fake("test-both-3", ["Dómaraeftirlitsmaður"]));
      return name;
    }, RM);
    await openProfile(p, both, "all");
    const twice = await p.evaluate(() => ({
      total: Number(document.querySelector(".rp-stat.is-total .rp-stat-value")?.textContent),
      cards: [...document.querySelectorAll(".rp-stat:not(.is-total)")].map(s => [s.querySelector(".rp-stat-label").textContent.trim(), Number(s.querySelector(".rp-stat-value").textContent)]),
      comps: [...document.querySelectorAll(".rp-comp-count")].reduce((n, c) => n + Number(c.textContent), 0)
    }));
    await p.evaluate(() => { allGames = allGames.filter(g => !String(g.id).startsWith("test-both-")); });
    check(`${label}: observer + delegate roles: each match counted once`, twice.total === 3 && twice.cards.length === 1 && twice.cards[0][0] === "Eftirlitsmaður" && twice.cards[0][1] === 3 && twice.comps === 3, short(twice));

    const ar = await header(assistantOnly);
    const arGames = STAT.filter(g => g.officials.some(o => o.name === assistantOnly)).length;
    check(`${label}: assistant – role cards add up, no Spjöld og víti`, ar.total === arGames && ar.roleCards.reduce((n, [, c]) => n + c, 0) === arGames && !ar.events, short(ar));
    const arFacts = await p.evaluate(() => [...document.querySelectorAll(".rp-facts .rp-fact")].map(f => f.dataset.fact));
    const arWant = Object.entries(expected(assistantOnly, "all")).filter(([, v]) => v).map(([k]) => k);
    check(`${label}: assistant – Fróðleikur shows team, cards and goals facts from assistant matches (Spjöld og víti still hidden)`,
      ["team", "cards", "goals"].every(k => arFacts.includes(k)) && short(arFacts) === short(arWant) && !ar.events, short({ who: assistantOnly, shown: arFacts, expected: arWant }));
    check(`${label}: no sideways overflow on these profiles`, [a, obs, del, ar].every(x => x.overflow <= 0), short([a, obs, del, ar].map(x => x.overflow)));
    await p.close();
  }

  // A referee in a season without matches as referee keeps the note
  {
    const p = await newPage(DESKTOP);
    let found = null;
    for (const name of everyone) {
      const asRef = new Set(STAT.filter(g => g.officials.some(o => o.name === name && REFEREE.has(lc(o.role)))).map(g => g.date.slice(0, 4)));
      const any = new Set(STAT.filter(g => g.officials.some(o => o.name === name)).map(g => g.date.slice(0, 4)));
      const year = [...any].find(y => !asRef.has(y));
      if (asRef.size && year) { found = { name, year }; break; }
    }
    if (found) {
      await openProfile(p, found.name, found.year);
      const note = await p.evaluate(() => document.querySelector(".rp-events .rp-note")?.textContent.trim() || null);
      check("main referee in other seasons: Spjöld og víti kept with its note", note === "Engir leikir sem aðaldómari á tímabilinu.", short({ ...found, note }));
    } else check("main referee in other seasons: Spjöld og víti kept with its note", false, "no case found");
    await p.close();
  }

  // ================= 3. Fróðleikur values (independent recount) =================
  const refCount = n => STAT.filter(g => g.officials.some(o => o.name === n && REFEREE.has(lc(o.role)))).length;
  const shootoutRef = STAT.filter(g => { const r = report(g.id); return r && (r.events || []).some(e => e.matchPhase?.fcdName === "PEN"); }).map(g => g.officials.find(o => REFEREE.has(lc(o.role)))?.name).find(Boolean);
  const awardedRef = STAT.filter(g => { const r = report(g.id); if (!r) return false; const t = r.homeTeamResult?.current + r.awayTeamResult?.current; return t > 0 && !(r.events || []).some(e => GOALS.has(e.eventType?.fcdName) && e.matchPhase?.fcdName !== "PEN"); }).map(g => g.officials.find(o => REFEREE.has(lc(o.role)))?.name).find(Boolean);
  const people = [...new Set([
    ...everyone.filter(n => refCount(n) > 0).sort((x, y) => refCount(y) - refCount(x)).slice(0, 4),
    assistantOnly, shootoutRef, awardedRef,
    everyone.find(n => { const g = STAT.filter(x => x.officials.some(o => o.name === n && REFEREE.has(lc(o.role)))); return g.some(x => x.gender === "Female") && g.some(x => x.gender === "Male") && g.length > 30; })
  ].filter(Boolean))];

  const readFacts = () => page.evaluate(() => {
    const out = {};
    document.querySelectorAll(".rp-fact").forEach(f => {
      const kind = f.dataset.fact;
      const value = f.querySelector(".rp-fact-value");
      const head = value ? value.cloneNode(true) : null;
      head?.querySelectorAll(".rp-fact-tie, .rp-fact-tag, .rp-fact-date").forEach(x => x.remove());
      const item = li => {
        const nameEl = li.querySelector(".rp-fact-name");
        const tag = nameEl?.querySelector(".rp-fact-tag")?.textContent.trim() || null;
        const clone = nameEl?.cloneNode(true); clone?.querySelector(".rp-fact-tag")?.remove();
        return { rank: Number(li.querySelector(".rp-fact-rank")?.textContent), name: clone?.textContent.trim(), tag, count: Number(li.querySelector(".rp-fact-item-count")?.textContent) };
      };
      out[kind] = {
        head: head?.textContent.replace(/\s+/g, " ").trim(),
        headTag: value?.querySelector(".rp-fact-tag")?.textContent.trim() || null,
        tie: f.querySelector(".rp-fact-main .rp-fact-tie")?.textContent.trim() || null,
        count: f.querySelector(".rp-fact-main .rp-fact-count")?.textContent.trim(),
        items: [...f.querySelectorAll("ol.rp-fact-list .rp-fact-item")].map(item),
        reports: [...f.querySelectorAll("[data-fact-report]")].map(b => b.dataset.factReport),
        more: f.querySelector(".rp-fact-more")?.textContent.replace(/\s+/g, " ").trim() || null
      };
    });
    return out;
  });

  const bad = [];
  let views = 0, tiedLists = 0, tiedRecords = 0, longLists = 0;
  for (const name of people) {
    for (const season of [...SEASONS, "all"]) {
      if (season !== "all" && !STAT.some(g => g.date.startsWith(season) && g.officials.some(o => o.name === name))) continue;
      await openProfile(page, name, season);
      const got = await readFacts();
      const want = expected(name, season);
      views++;
      const where = `${name} ${season}`;
      for (const kind of ["colleague", "venue", "team"]) {
        const w = want[kind], g = got[kind];
        if (!w || !g) { if (Boolean(w) !== Boolean(g)) bad.push(`${where} ${kind}: shown ${Boolean(g)}, expected ${Boolean(w)}`); continue; }
        const lead = w.leaders[0].count;
        if (g.count !== `${lead} ${lead % 10 === 1 && lead % 100 !== 11 ? "leikur" : "leikir"}`) bad.push(`${where} ${kind} count ${g.count} ≠ ${lead}`);
        if (!w.latestLeaders.includes(g.head)) bad.push(`${where} ${kind} headline ${g.head} ∉ ${w.latestLeaders}`);
        const others = w.leaders.length - 1;
        if ((g.tie || null) !== (others ? `+${others} jafnt` : null)) bad.push(`${where} ${kind} tie ${g.tie} ≠ ${others}`);
        if (others) tiedLists++;
        if (w.top.length > 1) {
          const key = e => `${e.rank}|${e.label}${kind === "team" && w.mixed ? (e.women ? "|kvk" : "|kk") : ""}|${e.count}`;
          const shown = g.items.map(i => `${i.rank}|${i.name}${i.tag ? "|" + i.tag : ""}|${i.count}`).sort();
          const exp = w.top.map(key).sort();
          if (shown.join(";") !== exp.join(";")) bad.push(`${where} ${kind} TOPP: ${shown.slice(0, 6).join(";")} ≠ ${exp.slice(0, 6).join(";")}`);
          if (w.top.length > 5) longLists++;
        } else if (g.items.length) bad.push(`${where} ${kind}: list for a single entry`);
      }
      for (const kind of ["cards", "goals"]) {
        const w = want[kind], g = got[kind];
        if (!w || !g) { if (Boolean(w) !== Boolean(g)) bad.push(`${where} ${kind}: shown ${Boolean(g)}, expected ${Boolean(w)}`); continue; }
        const unit = kind === "cards" ? ["spjald", "spjöld"] : ["mark", "mörk"];
        if (g.count !== `${w.value} ${w.value % 10 === 1 && w.value % 100 !== 11 ? unit[0] : unit[1]}`) bad.push(`${where} ${kind} value ${g.count} ≠ ${w.value}`);
        if (!w.tiedLatest.includes(g.reports[0])) bad.push(`${where} ${kind} headline ${g.reports[0]} ∉ ${w.tiedLatest}`);
        if ([...g.reports].sort().join() !== [...w.ids].sort().join()) bad.push(`${where} ${kind} tied ${g.reports} ≠ ${w.ids}`);
        if (w.ids.length > 1) { tiedRecords++; if (g.more !== `Jafnt í ${w.ids.length} leikjum`) bad.push(`${where} ${kind} more ${g.more}`); }
      }
    }
  }
  check("Fróðleikur equals an independent recount (every fact, every season and Öll)", bad.length === 0 && views >= 20, bad.slice(0, 4).join(" | ") || `${people.length} people, ${views} views`);
  check("ties kept: shared leaders marked, every tied match listed", tiedLists > 0 && tiedRecords > 0 && bad.filter(b => /tie|tied|more/.test(b)).length === 0, `${tiedLists} tied lists, ${tiedRecords} tied records`);

  // Shoot-out and awarded result from real data
  {
    const so = ARCHIVE.find(g => { const r = report(g.id); return r && (r.events || []).some(e => e.matchPhase?.fcdName === "PEN" && /GOAL/.test(e.eventType?.fcdName)); });
    const r = report(so.id);
    const penGoals = r.events.filter(e => e.matchPhase?.fcdName === "PEN" && /GOAL/.test(e.eventType?.fcdName)).length;
    const computed = await page.evaluate((game, rep) => {
      const ref = game.officials.find(o => /^(dómari|referee)$/i.test(o.role)).name;
      const others = [{ ...game, id: "x1", date: "2020-01-01" }];
      const facts = ProfileFacts.compute(ref, [game, ...others], new Map([[String(game.id), rep], ["x1", { ...rep, events: [{ eventType: { fcdName: "GOAL" } }], homeTeamResult: { current: 1 }, awayTeamResult: { current: 0 } }]]));
      return facts.goals;
    }, so, r);
    const resultGoals = r.homeTeamResult.current + r.awayTeamResult.current;
    check("highest-scoring match: shoot-out goals not counted (real shoot-out match)", computed && computed.value === resultGoals && penGoals > 0, short({ match: `${so.home}–${so.away}`, result: resultGoals, penGoals, value: computed?.value }));
  }

  // ================= 4. synthetic cases =================
  const unit = await page.evaluate(() => {
    const off = (name, role) => ({ name, role });
    let n = 0;
    const game = (extra, officials) => ({ id: `t${++n}`, date: `2025-0${1 + (n % 8)}-1${n % 9}T12:00:00Z`, status: "PLAYED", home: "A", away: "B", gender: "Male", facility: "Völlur X", officials, ...extra });
    const me = "Prófun Dómari";
    const out = {};

    // Competition ranking 5,4,3,3,3,3,2 → TOPP holds ranks 1–3 and the 4 tied at 3 (6 names)
    const counts = { Aa: 5, Bb: 4, Cc: 3, Dd: 3, Ee: 3, Ff: 3, Gg: 2 };
    const games = [];
    Object.entries(counts).forEach(([name, c]) => { for (let i = 0; i < c; i++) games.push(game({}, [off(me, "Dómari"), off(name, "Aðstoðardómari 1")])); });
    const f1 = ProfileFacts.compute(me, games, new Map());
    out.ranking = f1.colleague.top.map(e => `${e.label}${e.rank}`);

    // Observers and delegates: never colleagues, and the person's own observer matches count for nothing
    const g2 = [
      game({ facility: "Völlur A" }, [off(me, "Referee"), off("Félagi", "Assistant Referee 1"), off("Eftirlit", "Referee Observer"), off("Fulltrúi", "Match Delegate")]),
      game({ facility: "Völlur A" }, [off(me, "Dómari"), off("Félagi", "Aðstoðardómari 2"), off("Eftirlit", "Dómaraeftirlitsmaður")]),
      game({ facility: "Völlur B" }, [off(me, "Dómaraeftirlitsmaður"), off("Annar", "Dómari")]),
      game({ facility: "Völlur B" }, [off(me, "Referee Observer"), off("Annar", "Dómari")]),
      game({ facility: "Völlur B" }, [off(me, "Referee Observer"), off("Annar", "Dómari")])
    ];
    const f2 = ProfileFacts.compute(me, g2, new Map());
    out.observer = { colleagues: f2.colleague?.top.map(e => e.label), venue: f2.venue?.top.map(e => `${e.label}:${e.count}`), teams: f2.team?.top.map(e => e.count) };

    // Unplayed and duplicate matches do not count
    const played = game({}, [off(me, "Dómari"), off("Z", "Fjórði dómari")]);
    const g3 = [played, { ...played }, game({ status: "POSTPONED" }, [off(me, "Dómari"), off("Z", "Fjórði dómari")]), game({}, [off(me, "Dómari"), off("Z", "Fourth Official")])];
    out.dedupe = ProfileFacts.compute(me, g3, new Map()).colleague?.leaders[0].count;

    // Teams: "Fullorðnir" suffix is the same team; men's and women's apart
    const g4 = [
      game({ home: "KFA Fullorðnir Karlar", away: "Höttur" }, [off(me, "Dómari")]),
      game({ home: "KFA", away: "Höttur" }, [off(me, "Referee")]),
      game({ home: "Valur", away: "KR", gender: "Female" }, [off(me, "Dómari")]),
      game({ home: "Valur", away: "KR", gender: "Male" }, [off(me, "Dómari")]),
      game({ home: "Valur", away: "Fram", gender: "Female" }, [off(me, "Dómari")])
    ];
    const f4 = ProfileFacts.compute(me, g4, new Map());
    out.teams = f4.team.top.map(e => `${e.label}${e.women ? "(kvk)" : ""}:${e.count}:${e.rank}`).sort();
    out.mixed = f4.team.mixed;

    // Cards: yellow, second yellow, red, expulsion, team officials
    const rep = (events, h, a) => ({ events, homeTeamResult: { current: h }, awayTeamResult: { current: a } });
    const ev = (type, phase = "SECOND_HALF", extra = {}) => ({ eventType: { fcdName: type }, matchPhase: { fcdName: phase }, ...extra });
    const c1 = game({}, [off(me, "Dómari")]), c2 = game({}, [off(me, "Dómari")]), c3 = game({}, [off(me, "Dómari")]);
    const reports5 = new Map([
      [c1.id, rep([ev("YELLOW"), ev("YELLOW", "FIRST_HALF", { teamOfficial: { name: "Þjálfari" } }), ev("SECOND_YELLOW"), ev("RED"), ev("EXPULSION", "SECOND_HALF", { teamOfficial: { name: "Aðstoðarþjálfari" } }), ev("GOAL"), ev("PENALTY_FAILED"), ev("SUBSTITUTION")], 1, 0)],
      [c2.id, rep([ev("YELLOW"), ev("GOAL"), ev("GOAL"), ev("OWN_GOAL"), ev("PENALTY")], 2, 2)],
      // awarded 3–0: a score without goals – not a goal record
      [c3.id, rep([ev("YELLOW")], 3, 0)]
    ]);
    const f5 = ProfileFacts.compute(me, [c1, c2, c3], reports5);
    out.cards = { value: f5.cards?.value, ids: f5.cards?.matches.map(m => m.game.id) };
    out.goals = { value: f5.goals?.value, ids: f5.goals?.matches.map(m => m.game.id) };

    // Shoot-out goals are not part of the result; the record uses the result
    const s1 = game({}, [off(me, "Dómari")]), s2 = game({}, [off(me, "Dómari")]);
    const f6 = ProfileFacts.compute(me, [s1, s2], new Map([
      [s1.id, rep([ev("GOAL"), ev("GOAL"), ev("PENALTY_GOAL", "PEN"), ev("PENALTY_GOAL", "PEN"), ev("PENALTY_SAVED", "PEN"), ev("PENALTY_GOAL", "PEN")], 1, 1)],
      [s2.id, rep([ev("GOAL")], 1, 0)]
    ]));
    out.shootout = f6.goals?.value;

    // Thresholds: a single match or a leader with one match says nothing
    const t1 = game({}, [off(me, "Dómari"), off("Eitt", "Aðstoðardómari 1")]);
    const f7 = ProfileFacts.compute(me, [t1], new Map([[t1.id, rep([ev("YELLOW"), ev("GOAL")], 1, 0)]]));
    out.thresholds = Object.values(f7).every(v => v === null);
    out.emptyHtml = ProfileFacts.render(f7);

    // Ties in a record: every tied match, most recent first
    const r1 = game({ date: "2024-05-01T12:00:00Z" }, [off(me, "Dómari")]), r2 = game({ date: "2025-05-01T12:00:00Z" }, [off(me, "Dómari")]), r3 = game({ date: "2023-05-01T12:00:00Z" }, [off(me, "Dómari")]);
    const f8 = ProfileFacts.compute(me, [r1, r2, r3], new Map([[r1.id, rep([ev("YELLOW"), ev("RED")], 0, 0)], [r2.id, rep([ev("YELLOW"), ev("YELLOW")], 0, 0)], [r3.id, rep([ev("YELLOW")], 0, 0)]]));
    out.recordTie = f8.cards.matches.map(m => m.game.id);
    out.ids = { r1: r1.id, r2: r2.id, c1: c1.id, c2: c2.id };

    // Every on-field role counts for all five facts (team, cards and goals
    // included); the person's observer and delegate matches count for none
    const roleGames = [
      game({ home: "Þróttur", away: "Grótta" }, [off("Annar", "Dómari"), off(me, "Aðstoðardómari 1")]),
      game({ home: "Þróttur", away: "Grótta" }, [off("Annar", "Referee"), off(me, "Assistant Referee 2")]),
      game({ home: "Þróttur", away: "Grótta" }, [off("Annar", "Dómari"), off(me, "Fjórði dómari")]),
      game({ home: "Þróttur", away: "Grótta" }, [off("Annar", "Dómari"), off(me, "Vara aðstoðardómari")]),
      game({ home: "Þróttur", away: "Grótta" }, [off("Annar", "Dómari"), off(me, "Dómaraeftirlitsmaður")]),
      game({ home: "Þróttur", away: "Grótta" }, [off("Annar", "Dómari"), off(me, "Referee Observer")]),
      game({ home: "Þróttur", away: "Grótta" }, [off("Annar", "Dómari"), off(me, "Match Delegate")])
    ];
    const roleReports = new Map(roleGames.map((g, i) => [g.id, rep(i < 4 ? Array.from({ length: i + 1 }, () => ev("YELLOW")).concat(Array.from({ length: i + 1 }, () => ev("GOAL"))) : Array.from({ length: 9 }, () => ev("RED")).concat(Array.from({ length: 9 }, () => ev("GOAL"))), i < 4 ? i + 1 : 9, 0)]));
    const f9 = ProfileFacts.compute(me, roleGames, roleReports);
    out.roles = {
      colleague: f9.colleague?.leaders.map(e => `${e.label}:${e.count}`),
      venue: f9.venue?.leaders.map(e => e.count),
      team: f9.team?.leaders.map(e => `${e.label}:${e.count}`).sort(),
      cards: f9.cards && { value: f9.cards.value, id: f9.cards.matches[0].game.id },
      goals: f9.goals && { value: f9.goals.value, id: f9.goals.matches[0].game.id },
      fourAD: roleGames[3].id
    };
    return out;
  });
  check("TOPP 5: competition ranking keeps every entry tied within the top five", [...unit.ranking].sort().join(",") === "Aa1,Bb2,Cc3,Dd3,Ee3,Ff3", unit.ranking.join(","));
  check("observers and delegates excluded from the team and venue facts (both role spellings)", short(unit.observer.colleagues) === '["Félagi"]' && short(unit.observer.venue) === '["Völlur A:2"]', short(unit.observer));
  check("only played matches count, each match once", unit.dedupe === 2, String(unit.dedupe));
  check("teams: Fullorðnir suffix merged, men's and women's teams apart", unit.teams.join(",") === ["Höttur:2:1", "KFA:2:1", "KR(kvk):1:4", "KR:1:4", "Valur(kvk):2:1", "Valur:1:4", "Fram(kvk):1:4"].sort().join(",") && unit.mixed === true, unit.teams.join(","));
  check("cards: yellow, second yellow, red, expulsion and team officials' cards", unit.cards.value === 5 && unit.cards.ids.join() === unit.ids.c1, short(unit.cards));
  check("goals: official result; an awarded 3–0 without goals is left out", unit.goals.value === 4 && unit.goals.ids.join() === unit.ids.c2, short(unit.goals));
  check("goals: penalty shoot-out not counted", unit.shootout === 2, String(unit.shootout));
  check("too little data → facts hidden, no section", unit.thresholds && unit.emptyHtml === "", short(unit));
  {
    const r = unit.roles;
    check("all five facts count Dómari, AD1, AD2, Fjórði dómari and Vara aðstoðardómari matches; observer and delegate matches count for none",
      short(r.colleague) === '["Annar:4"]' && short(r.venue) === "[4]" && short(r.team) === '["Grótta:4","Þróttur:4"]' &&
      r.cards?.value === 4 && r.cards.id === r.fourAD && r.goals?.value === 4 && r.goals.id === r.fourAD, short(r));
  }
  check("record ties: every tied match kept, most recent first", unit.recordTie.join() === [unit.ids.r2, unit.ids.r1].join(), short(unit.recordTie));

  // ================= 5. interface =================
  const rich = people.find(n => { const e = expected(n, "all"); return e.colleague?.top.length > 1 && (e.cards?.ids.length > 1 || e.goals?.ids.length > 1); }) || people[0];
  // Stacking tests need both records and at least one tied record
  const stackPerson = [...people, ...everyone].find(n => { const e = expected(n, "all"); return e.cards && e.goals && (e.cards.ids.length > 1 || e.goals.ids.length > 1); }) || rich;
  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const p = await newPage(viewport);
    await openProfile(p, rich, "all");
    const layout = await p.evaluate(() => {
      const r = s => document.querySelector(s)?.getBoundingClientRect();
      const facts = r(".rp-facts"), comps = r(".rp-competitions"), events = r(".rp-events"), summary = r(".rp-summary"), grid = r(".rp-grid"), recent = r(".rp-recent");
      const cols = getComputedStyle(document.querySelector(".rp-facts-grid")).gridTemplateColumns.split(" ").length;
      return { facts: facts && { top: facts.top, left: facts.left, width: facts.width }, comps: comps && { bottom: comps.bottom, left: comps.left, right: comps.right }, recent: recent && { bottom: recent.bottom, right: recent.right }, events: events && { bottom: events.bottom }, summary: summary && { left: summary.left }, cols,
        title: document.querySelector(".rp-facts .rp-section-title")?.textContent.trim(), labels: [...document.querySelectorAll(".rp-fact-label")].map(l => l.textContent.trim()),
        overflow: document.querySelector(".rp-card").scrollWidth - document.querySelector(".rp-card").clientWidth };
    });
    // 3.6: "Spjaldamesti leikurinn sem dómari" follows the overall card record when it is lower (tests/v36.test.js)
    const allowed = ["Oftast í teymi með", "Dæmt flesta leiki á þessum velli", "Dæmt flesta leiki hjá þessu liði", "Spjaldamesti leikurinn", "Spjaldamesti leikurinn sem dómari", "Flest mörk í dæmdum leik"];
    check(`${label}: Fróðleikur with the agreed labels, in order`, layout.title === "Fróðleikur" && layout.labels.length >= 3 && layout.labels.every((l, i, a) => allowed.includes(l) && (i === 0 || allowed.indexOf(a[i - 1]) < allowed.indexOf(l))), short(layout.labels));
    if (label === "desktop") {
      // 3.3: three columns at 1440px – Fróðleikur under all of them
      check("desktop: full width under every column, two columns of facts", layout.facts.top >= Math.max(layout.comps.bottom, layout.events.bottom, layout.recent.bottom) && Math.abs(layout.facts.left - layout.summary.left) <= 1 && Math.abs(layout.facts.left + layout.facts.width - Math.max(layout.comps.right, layout.recent.right)) <= 1 && layout.cols === 2, short(layout));
    } else {
      check("mobile: after Keppnir, one column", layout.facts.top >= layout.comps.bottom && layout.cols === 1, short(layout));
    }
    check(`${label}: no sideways overflow`, layout.overflow <= 0, `${layout.overflow}px`);

    // TOPP 5 toggle
    const toggle = await p.evaluate(() => {
      const b = document.querySelector('.rp-fact[data-fact="colleague"] .rp-fact-toggle');
      const list = document.getElementById(b.getAttribute("aria-controls"));
      const before = { expanded: b.getAttribute("aria-expanded"), hidden: list.hidden };
      b.click();
      const after = { expanded: b.getAttribute("aria-expanded"), hidden: list.hidden, visible: list.getClientRects().length > 0, items: list.querySelectorAll("li").length, chevronUp: b.querySelector(".v3-chevron").classList.contains("is-up") };
      b.click();
      return { before, after, closed: list.hidden };
    });
    check(`${label}: TOPP 5 list opens and closes (aria-expanded, chevron)`, toggle.before.expanded === "false" && toggle.before.hidden && toggle.after.expanded === "true" && toggle.after.visible && toggle.after.items >= 2 && toggle.after.chevronUp && toggle.closed, short(toggle));

    // Record → Leikskýrsla; Escape closes the report first, then the profile
    const target = await p.evaluate(() => { const b = document.querySelector('.rp-fact[data-fact="cards"] .rp-fact-main[data-fact-report], .rp-fact[data-fact="goals"] .rp-fact-main[data-fact-report]'); b.scrollIntoView({ block: "center" }); b.id = "test-fact-report"; return b.dataset.factReport; });
    await p.click("#test-fact-report");
    await p.waitForFunction(() => { const o = document.getElementById("match-report-overlay"); return o && !o.hidden && document.getElementById("match-report-content").children.length; }, { timeout: 20000 }).catch(() => {});
    const opened = await p.evaluate(() => ({ id: document.getElementById("match-report-overlay")?.dataset.matchId, visible: !document.getElementById("match-report-overlay")?.hidden }));
    check(`${label}: a match record opens Leikskýrsla for that match`, opened.visible && opened.id === target, short({ opened, target }));
    await p.keyboard.press("Escape"); await sleep(400);
    const afterEsc = await p.evaluate(() => ({ report: !document.getElementById("match-report-overlay").hidden, profile: !!document.querySelector(".referee-profile-overlay-v2 .rp-card") }));
    check(`${label}: Escape closes Leikskýrsla and keeps the profile`, !afterEsc.report && afterEsc.profile, short(afterEsc));

    // Tied matches list
    const tied = await p.evaluate(() => {
      const more = document.querySelector(".rp-fact-more");
      if (!more) return null;
      more.click();
      const list = document.getElementById(more.getAttribute("aria-controls"));
      return { open: more.getAttribute("aria-expanded") === "true" && !list.hidden, buttons: list.querySelectorAll("[data-fact-report]").length, text: more.textContent.replace(/\s+/g, " ").trim() };
    });
    check(`${label}: tied records expand to every other tied match, each opening Leikskýrsla`, tied && tied.open && tied.buttons === Number(tied.text.match(/\d+/)[0]) - 1, short(tied));

    // Season selector: facts follow it
    const season = SEASONS.find(s => STAT.some(g => g.date.startsWith(s) && g.officials.some(o => o.name === rich && REFEREE.has(lc(o.role)))));
    await p.evaluate(s => document.querySelector(`.rp-season[data-profile-season="${s}"]`).click(), season);
    await p.waitForFunction(s => document.querySelector(`.rp-season.is-active[data-profile-season="${s}"]`) && !document.querySelector(".rp-card.is-loading"), { timeout: 30000 }, season); await sleep(200);
    const seasonCount = await p.evaluate(() => document.querySelector('.rp-fact[data-fact="colleague"] .rp-fact-count')?.textContent.trim() || null);
    const exp = expected(rich, season).colleague;
    check(`${label}: facts follow the season selector`, exp ? seasonCount?.startsWith(`${exp.leaders[0].count} `) : seasonCount === null, short({ season, seasonCount, expected: exp?.leaders[0].count }));

    // ---- Stacking: every Fróðleikur match link (records and tied matches)
    // opens Leikskýrsla in front of the profile – checked by hit-testing,
    // not by the hidden attribute. Closing it (Escape or ×) leaves the
    // profile's scroll position and expanded lists exactly as they were;
    // Escape closes only the topmost panel.
    await openProfile(p, stackPerson, "all");
    await p.evaluate(() => {
      document.querySelectorAll(".rp-facts .rp-fact-toggle, .rp-facts .rp-fact-more").forEach(b => { if (b.getAttribute("aria-expanded") !== "true") b.click(); });
    });
    const links = await p.evaluate(() => {
      const all = [...document.querySelectorAll(".rp-facts [data-fact-report]")].map((b, i) => { b.dataset.testLink = String(i); return { i, id: b.dataset.factReport, tied: !!b.closest(".rp-fact-list") }; });
      // every record headline, and up to three tied matches per list
      const tied = new Map();
      return all.filter(l => { if (!l.tied) return true; const list = document.querySelector(`[data-test-link="${l.i}"]`).closest(".rp-fact-list"); const n = tied.get(list) || 0; tied.set(list, n + 1); return n < 3; });
    });
    const profileState = () => p.evaluate(() => {
      const ov = document.querySelector(".referee-profile-overlay-v2");
      if (!ov) return null;
      const scrollers = [ov, ...ov.querySelectorAll("*")].filter(e => e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      return {
        scroll: scrollers.map(e => Math.round(e.scrollTop)).join(","), win: Math.round(scrollY),
        expanded: [...ov.querySelectorAll(".rp-facts [aria-expanded]")].map(b => b.getAttribute("aria-expanded")).join(""),
        openLists: [...ov.querySelectorAll(".rp-facts .rp-fact-list")].filter(l => !l.hidden).length
      };
    });
    const stackAt = n => p.evaluate(n => {
      const rep = document.getElementById("match-report-overlay"), prof = document.querySelector(".referee-profile-overlay-v2");
      const link = document.querySelector(`[data-test-link="${n}"]`).getBoundingClientRect();
      const modal = rep.querySelector(".match-report-modal").getBoundingClientRect();
      const hit = (x, y) => { const e = document.elementFromPoint(x, y); return rep.contains(e) ? "report" : prof?.contains(e) ? "profile" : e?.tagName || null; };
      const z = e => Number(getComputedStyle(e).zIndex) || 0;
      return {
        modal: hit(modal.left + modal.width / 2, modal.top + Math.min(modal.height / 2, 60)),
        overLink: hit(link.left + link.width / 2, link.top + link.height / 2),
        backdrop: hit(3, innerHeight - 3),
        zReport: z(rep), zProfile: z(prof), profileOpen: !!prof?.querySelector(".rp-card")
      };
    }, n);
    const waitReport = id => p.waitForFunction(id => { const o = document.getElementById("match-report-overlay"); return o && !o.hidden && o.dataset.matchId === id; }, { timeout: 20000 }, id).catch(() => {});
    const waitClosed = () => p.waitForFunction(() => document.getElementById("match-report-overlay")?.hidden, { timeout: 5000 }).catch(() => {});

    const stackBad = [], keepBad = [];
    let k = 0;
    for (const l of links) {
      await p.evaluate(n => document.querySelector(`[data-test-link="${n}"]`).scrollIntoView({ block: "center" }), l.i);
      await sleep(100);
      const before = await profileState();
      await p.click(`[data-test-link="${l.i}"]`);
      await waitReport(l.id);
      const st = await stackAt(l.i);
      if (!(st.modal === "report" && st.overLink === "report" && st.backdrop === "report" && st.profileOpen && st.zReport > st.zProfile)) stackBad.push(`${l.tied ? "tied " : ""}${l.id} ${short(st)}`);
      // alternate the two ways of closing
      if (k++ % 2) await p.click("#match-report-close"); else await p.keyboard.press("Escape");
      await waitClosed(); await sleep(150);
      const after = await profileState();
      const back = await p.evaluate(n => { const b = document.querySelector(`[data-test-link="${n}"]`); const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && document.getElementById("match-report-overlay").hidden; }, l.i);
      if (short(before) !== short(after) || !back) keepBad.push(`${l.id} ${short({ before, after, back })}`);
    }
    check(`${label}: Leikskýrsla opens in front of Dómaraprófíll from every Fróðleikur match link (records and tied matches; hit-tested)`, links.length >= 2 && links.some(l => l.tied) && stackBad.length === 0, stackBad.slice(0, 2).join(" | ") || `${links.length} links, ${links.filter(l => l.tied).length} tied`);
    check(`${label}: closing Leikskýrsla (Escape or ×) keeps the profile's scroll position and expanded lists, profile usable again`, links.length >= 2 && keepBad.length === 0, keepBad.slice(0, 2).join(" | ") || `${links.length} closes`);

    // Keyboard: Enter opens the report with focus in it; Escape closes only
    // the report and focus returns to the link; the next Escape closes the profile
    const kb = links[0];
    await p.evaluate(n => { const b = document.querySelector(`[data-test-link="${n}"]`); b.scrollIntoView({ block: "center" }); b.focus(); }, kb.i);
    await p.keyboard.press("Enter");
    await waitReport(kb.id);
    const kbOpen = await p.evaluate(() => document.activeElement?.id);
    const kbStack = await stackAt(kb.i);
    await p.keyboard.press("Escape"); await waitClosed(); await sleep(200);
    const kbBack = await p.evaluate(n => ({ focus: document.activeElement === document.querySelector(`[data-test-link="${n}"]`), report: !document.getElementById("match-report-overlay").hidden, profile: !!document.querySelector(".referee-profile-overlay-v2 .rp-card") }), kb.i);
    check(`${label}: keyboard – Enter opens Leikskýrsla on top with focus inside, Escape closes only the report and returns focus to the link`, kbOpen === "match-report-close" && kbStack.modal === "report" && kbBack.focus && !kbBack.report && kbBack.profile, short({ kbOpen, kbStack, kbBack }));
    await p.keyboard.press("Escape"); await sleep(500);
    const lastEsc = await p.evaluate(() => ({ profile: !!document.querySelector(".referee-profile-overlay-v2 .rp-card"), report: !document.getElementById("match-report-overlay").hidden }));
    check(`${label}: with only the profile open, Escape closes the profile`, !lastEsc.profile && !lastEsc.report, short(lastEsc));
    await p.close();
  }

  await page.close();
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
