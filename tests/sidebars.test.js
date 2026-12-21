// Desktop sidebars and the Hverjir dæma hvar? competition rail
//
//   Næstu leikir: always the next five matches after the actual current
//   time – all competitions and genders, later today included, sorted by
//   kickoff – independent of the day tab, gender, competition and search;
//   a match leaves once its kickoff passes (by the timer and when the tab
//   is shown again); midnight moves the day links; new match data shows
//   at once; fewer than five when fewer are left; the link still opens
//   the match's day.
//
//   Dómarar dagsins → Sjá leikspjald: a third choice only in this list;
//   goes to the row's match card by match id (a referee with two matches
//   the same day gets the right one each time), smooth scroll, brief
//   green outline, no reload, no search, no history entry; every day tab;
//   a competition filter or search that hides the card is cleared; the
//   name menu elsewhere is unchanged.
//
//   Competition rail: clearer Karlar / Konur / Bikarkeppnir groups
//   (heading larger and brighter, more room, faint divider, indented
//   competitions), active green unchanged; phones unchanged.
//
// A fake clock (in the page only) and a games.json built in memory from
// real archived matches make the times exact. No data file is written.
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, BASELINE, CHROME_PATH, DATA_DIR } = require("./config");

const HOUR = 36e5, DAY = 864e5;
const today = new Date(); today.setUTCHours(0, 0, 0, 0);
const T0 = today.getTime();                 // today 00:00 (Iceland = UTC)
const NOON = T0 + 12 * HOUR;                // the fake "now"
const at = (day, h, m = 0) => new Date(T0 + day * DAY + h * HOUR + m * 6e4).toISOString().replace(".000Z", "Z");

// Real matches with a full referee team as templates (logos, names, competitions)
const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
const full = ARCHIVE.filter(g => (g.officials || []).length >= 3 && g.officials[0].name && g.officials[0].role === "Dómari");  // as games.json lists them
const men = full.filter(g => g.gender === "Male"), women = full.filter(g => g.gender === "Female");
const pickFrom = (list, n, used) => { const out = []; for (const g of list) { if (out.length === n) break; const c = g.competition; if (!used.has(g.id)) { used.add(g.id); out.push(g); } } return out; };
const used = new Set();
const T = [...pickFrom(men.filter(g => /Besta/.test(g.competition)), 6, used), ...pickFrom(women, 6, used), ...pickFrom(men.filter(g => !/Besta/.test(g.competition)), 8, used)];
let n = 0;
const fixture = (tpl, when, extra = {}) => ({ ...tpl, id: `t${++n}`, date: when, status: "FIXTURE", liveStatus: null, homeScore: null, awayScore: null, ...extra });
const played = (tpl, when) => ({ ...tpl, id: `t${++n}`, date: when });

const TWICE = T[0].officials[0].name;      // a referee with two matches today
const withReferee = (g, name) => ({ ...g, officials: [{ ...g.officials[0], name }, ...g.officials.slice(1)] });

const GAMES = [
  played(T[1], at(-1, 18)), played(T[7], at(-1, 19, 15)),
  fixture(T[2], at(0, 10)),                          // today, kickoff passed
  withReferee(fixture(T[0], at(0, 12, 30)), TWICE),  // today, next up (men)
  fixture(T[8], at(0, 14)),                          // women
  fixture(T[12], at(0, 16)),                         // men, other competition
  withReferee(fixture(T[3], at(0, 18)), TWICE),      // same referee again
  fixture(T[9], at(0, 19, 15)),
  fixture(T[13], at(1, 0, 30)),                      // just after midnight
  fixture(T[10], at(1, 13)), fixture(T[14], at(2, 19, 15)), fixture(T[4], at(3, 15)),
  fixture(T[11], at(4, 18)),                         // beyond the day tabs
];
const ID = Object.fromEntries(GAMES.map(g => [g.id, g]));
const GAMES_JSON = JSON.stringify({ updatedAt: new Date(NOON).toISOString(), games: GAMES });

// The real archive holds KSÍ's whole schedule, including real matches in
// the days around today (e.g. Reykjavíkurmót fixtures in December). They
// would mix with the synthetic week, so the archive files are served
// without anything from yesterday on: the checks see only GAMES there.
const archiveCache = new Map();
const archiveBody = file => {
  if (!archiveCache.has(file)) {
    const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8"));
    data.games = (data.games || []).filter(g => Date.parse(g.date) < T0 - DAY);
    archiveCache.set(file, JSON.stringify(data));
  }
  return archiveCache.get(file);
};
const upcomingAt = now => GAMES.filter(g => Date.parse(g.date) > now).sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).slice(0, 5).map(g => g.id);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];

  async function open(width, { base = PREVIEW, file = "index.html", height = 1000, mobile = false } = {}) {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
    await page.emulateTimezone("Atlantic/Reykjavik");
    page.on("pageerror", e => errors.push(`${base === PREVIEW ? "" : "baseline: "}${e.message}`));
    await page.evaluateOnNewDocument(start => {
      const RealDate = Date;
      let shift = start - RealDate.now();
      class FakeDate extends RealDate {
        constructor(...args) { if (args.length === 0) super(RealDate.now() + shift); else super(...args); }
        static now() { return RealDate.now() + shift; }
      }
      window.Date = FakeDate;
      window.__setNow = t => { shift = t - RealDate.now(); };
      window.__loadMarker = Math.random();
    }, NOON);
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: GAMES_JSON });
      const archive = r.url().match(/data\/(archive(?:-\d{4})?\.json)/);
      if (archive && fs.existsSync(path.join(DATA_DIR, archive[1]))) return r.respond({ status: 200, contentType: "application/json", body: archiveBody(archive[1]) });
      r.continue();
    });
    await page.goto(base + file, { waitUntil: "networkidle0" });
    await sleep(500);
    return page;
  }

  const upcoming = page => page.evaluate(() => [...document.querySelectorAll(".sb-panel-upcoming .sb-upcoming")].map(e => e.dataset.upcomingId));
  // Click a Næstu leikir row (3.2.5: goes to the match's card by id): the
  // selected tab afterwards (-1 = a day outside the five tabs) and whether
  // that match's card is on the page.
  const clickUpcoming = async (page, id) => {
    // from another day (Í gær), so the card is not already on the page
    await page.evaluate(() => { document.querySelectorAll(".date-tab")[1].click(); scrollTo(0, 0); }); await sleep(300);
    await page.evaluate(id => document.querySelector(`.sb-panel-upcoming .sb-upcoming[data-upcoming-id="${id}"]`).click(), id);
    await sleep(500);
    return page.evaluate(id => ({
      tab: [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")),
      card: Boolean(document.querySelector(`.fixture-card[data-game-key="${id}"]`)),
    }), id);
  };
  const setNow = async (page, t) => { await page.evaluate(v => { window.__setNow(v); document.dispatchEvent(new Event("visibilitychange")); }, t); await sleep(300); };

  // ---------------------------------------------------------------
  // 1. Næstu leikir
  // ---------------------------------------------------------------
  const d = await open(1440);
  const expected = upcomingAt(NOON);
  const first = await upcoming(d);
  check("Næstu leikir: the next five after now, later today included, by kickoff, all competitions and genders", same(first, expected) && new Set(expected.map(id => ID[id].gender)).size === 2 && new Set(expected.map(id => ID[id].competition)).size >= 3, short({ first, expected }));
  check("a match whose kickoff has passed today is not listed", !first.includes("t3") && first.includes("t4"), short(first));

  // Independent of day tab, gender, competition, search
  const views = [];
  for (let tab = 0; tab < 5; tab++) {
    await d.evaluate(i => document.querySelectorAll(".date-tab")[i].click(), tab);
    await sleep(350);
    views.push([`tab ${tab}`, await upcoming(d)]);
  }
  await d.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(300);
  for (const g of ["Male", "Female"]) {
    await d.evaluate(v => { selectedGender = v; renderGamesForSelectedDay(); }, g); await sleep(350);
    views.push([`gender ${g}`, await upcoming(d)]);
  }
  await d.evaluate(() => { selectedGender = "all"; });
  const comp = await d.evaluate(() => [...document.querySelectorAll("#games-container .fixture-card")].map(c => c.dataset.gameKey)[0]);
  await d.evaluate(c => { selectedCompetition = cleanCompetitionName(allGames.find(g => String(g.id) === c).competition); renderGamesForSelectedDay(); }, comp); await sleep(350);
  views.push(["competition", await upcoming(d)]);
  await d.evaluate(() => { selectedCompetition = "all"; renderGamesForSelectedDay(); }); await sleep(300);
  await d.evaluate(() => { const i = document.getElementById("search-input"); i.value = "Valur"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await sleep(900);
  views.push(["search", await upcoming(d)]);
  await d.evaluate(() => document.getElementById("search-clear").click()); await sleep(400);
  check("unchanged by every day tab, gender, competition filter and search", views.every(([, list]) => same(list, expected)), short(views.filter(([, list]) => !same(list, expected))));

  // The link still opens the match's day
  await d.evaluate(() => document.querySelectorAll(".date-tab")[0].click()); await sleep(300);
  const firstId = expected[0];
  const firstTab = await d.evaluate(id => { const g = upcomingGames.find(x => String(x.id) === id); return [-2, -1, 0, 1, 2].findIndex(o => getDateKey(getDateForOffset(o)) === getGameDateKey(g.date)); }, firstId);
  const opened = await clickUpcoming(d, firstId);
  check("a Næstu leikir match still opens its day", firstTab >= 0 && opened.tab === firstTab && opened.card && same(await upcoming(d), expected), short({ firstTab, opened }));

  // Kickoff passes: the timer removes it (now 2 s before the 12:30 kickoff)
  await setNow(d, Date.parse(ID.t4.date) - 2000);
  const beforeKick = await upcoming(d);
  await sleep(3200);
  const afterKick = await upcoming(d);
  check("when a kickoff passes the match leaves the list on its own (timer)", beforeKick[0] === "t4" && !afterKick.includes("t4") && same(afterKick, upcomingAt(Date.parse(ID.t4.date) + 1500)), short({ beforeKick, afterKick }));

  // A menu open in Dómarar dagsins is not disturbed by the refresh
  await setNow(d, Date.parse(ID.t5.date) - 2000);
  // back to the top: the Næstu leikir click above scrolled to a match card
  await d.evaluate(() => { document.querySelectorAll(".date-tab")[2].click(); scrollTo(0, 0); }); await sleep(300);
  await d.evaluate(() => document.querySelector("#sidebar-left .sb-referee").click()); await sleep(300);
  await sleep(3000);
  const menuKept = await d.evaluate(() => !document.getElementById("official-menu").hidden);
  check("the refresh replaces only Næstu leikir (an open name menu in Dómarar dagsins stays)", menuKept && !(await upcoming(d)).includes("t5"));
  await d.keyboard.press("Escape");

  // Midnight: links follow the new day; showing the tab again refreshes
  await setNow(d, T0 + DAY - 10000);
  const lateList = await upcoming(d), lateT9 = await clickUpcoming(d, "t9");
  await setNow(d, T0 + DAY + 5000);
  const nextList = await upcoming(d), nextT9 = await clickUpcoming(d, "t9");
  const lastId = nextList.at(-1), lastOpened = await clickUpcoming(d, lastId);
  check("date change at midnight: the list and its day links move to the new day (the last match beyond the five tabs still opens its card)",
    same(lateList, upcomingAt(T0 + DAY - 10000)) && same(nextList, upcomingAt(T0 + DAY + 5000)) && lateT9.tab === 3 && nextT9.tab === 2 && lateT9.card && nextT9.card && lastOpened.tab === -1 && lastOpened.card,
    short({ lateList, lateT9, nextList, nextT9, lastId, lastOpened }));
  await d.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(300);

  // New match data: shows at once
  await setNow(d, NOON);
  await d.evaluate(when => {
    const g = { ...upcomingGames[3], id: "t-new", date: when, home: "Nýtt lið", away: "Annað lið" };
    upcomingGames.push(g); allGames.push(g);
    renderGamesForSelectedDay();
  }, at(0, 12, 10));
  await sleep(400);
  const withNew = await upcoming(d);
  check("new match data appears at once, in kickoff order", withNew[0] === "t-new" && withNew.length === 5, short(withNew));

  // Fewer than five, then none
  await setNow(d, Date.parse(ID.t13.date) - HOUR);
  const fewer = await upcoming(d);
  await setNow(d, Date.parse(ID.t13.date) + HOUR);
  const none = await d.evaluate(() => ({ items: document.querySelectorAll(".sb-panel-upcoming .sb-upcoming").length, empty: document.querySelector(".sb-panel-upcoming .sb-empty")?.textContent.trim() }));
  check("fewer than five left: those shown; none left: the empty note", same(fewer, ["t13"]) && none.items === 0 && !!none.empty, short({ fewer, none }));
  await d.close();

  // Same list when both panels share the right column (1100–1439px)
  const mid = await open(1200);
  const midList = await upcoming(mid);
  const midPanels = await mid.evaluate(() => [...document.querySelectorAll("#sidebar .sb-panel")].map(p => p.className));
  check("1200px: both panels in the right column, the same five", same(midList, expected) && midPanels.length === 2, short({ midList, midPanels }));
  await mid.close();

  // ---------------------------------------------------------------
  // 2. Dómarar dagsins → Sjá leikspjald
  // ---------------------------------------------------------------
  const w = await open(1440, { height: 900 });
  await w.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(400);
  const histLen = await w.evaluate(() => history.length);

  async function showCard(page, rowIndex) {
    const row = await page.evaluate(i => {
      const rows = [...document.querySelectorAll(".sb-panel-day .sb-referee")];
      const r = rows[i];
      if (!r) return null;
      if (!r.getClientRects().length) document.querySelector("[data-sb-toggle-referees]")?.click();
      return { id: r.dataset.gameId, name: r.dataset.searchTerm };
    }, rowIndex);
    if (!row) return null;
    await page.evaluate(i => { window.scrollTo({ top: 0, behavior: "instant" }); [...document.querySelectorAll(".sb-panel-day .sb-referee")][i].click(); }, rowIndex);
    await sleep(300);
    const menu = await page.evaluate(() => [...document.querySelectorAll("#official-menu:not([hidden]) .official-menu-item")].map(i => i.dataset.action));
    await page.evaluate(() => document.querySelector('#official-menu [data-action="card"]')?.click());
    await sleep(1600);
    return { ...row, menu, ...(await page.evaluate(id => {
      const card = document.querySelector(`.fixture-card[data-game-key="${CSS.escape(id)}"]`);
      const r = card?.getBoundingClientRect();
      const header = document.querySelector(".site-header").getBoundingClientRect().bottom;
      const maxScroll = document.documentElement.scrollHeight - innerHeight;
      return {
        found: !!card, located: card?.classList.contains("is-located"), others: document.querySelectorAll(".fixture-card.is-located").length,
        inView: !!r && r.top >= header - 1 && r.top < innerHeight - 40 && (r.top <= header + 40 || scrollY >= maxScroll - 2),
        ring: card ? getComputedStyle(card).boxShadow : "", accent: getComputedStyle(document.body).getPropertyValue("--v3-accent-rgb").trim().split(/\s+/).join(", "),
        menuOpen: !document.getElementById("official-menu").hidden,
        search: document.getElementById("search-input").value, profile: !!document.querySelector(".referee-profile-overlay-v2"),
        marker: window.__loadMarker, histLen: history.length,
      };
    }, row.id)) };
  }

  const marker = await w.evaluate(() => window.__loadMarker);
  const twiceRows = await w.evaluate(n => [...document.querySelectorAll(".sb-panel-day .sb-referee")].map((r, i) => r.dataset.searchTerm === n ? i : -1).filter(i => i >= 0), TWICE);
  const twice = [];
  for (const i of twiceRows) twice.push(await showCard(w, i));
  const okCard = (r, id) => r && r.found && r.id === id && r.located && r.others === 1 && r.inView && /^\d+, \d+, \d+$/.test(r.accent) && r.ring.includes(r.accent) && !r.menuOpen && r.search === "" && !r.profile && r.marker === marker && r.histLen === histLen;
  check("a referee with two matches today: each row's Sjá leikspjald goes to its own match card (by id)", twiceRows.length === 2 && okCard(twice[0], "t4") && okCard(twice[1], "t7"), short(twice.map(t => t && { id: t.id, located: t.located, inView: t.inView, menu: t.menu })));
  check("the menu in Dómarar dagsins: the two existing choices, then Sjá leikspjald", twice.every(t => same(t.menu, ["games", "profile", "card"])), short(twice.map(t => t.menu)));
  check("no reload, no name search, no profile, no history entry; the menu closes; a subtle green outline that fades", twice.every(t => t.marker === marker && t.search === "" && !t.profile && t.histLen === histLen && !t.menuOpen), short(twice.map(t => ({ hist: t.histLen, search: t.search }))));
  await sleep(2600);
  const faded = await w.evaluate(() => document.querySelectorAll(".fixture-card.is-located").length);
  check("the outline goes after a moment", faded === 0, String(faded));

  // Every day tab, past and future
  const perDay = [];
  for (let tab = 0; tab < 5; tab++) {
    await w.evaluate(i => document.querySelectorAll(".date-tab")[i].click(), tab); await sleep(400);
    const rows = await w.$$eval(".sb-panel-day .sb-referee", l => l.length);
    if (!rows) { perDay.push({ tab, rows: 0 }); continue; }
    const r = await showCard(w, rows - 1);
    perDay.push({ tab, rows, ok: !!r && r.found && r.located && r.inView && r.others === 1 });
  }
  check("works on every day tab with referees, past and future", perDay.filter(p => p.rows).length >= 3 && perDay.every(p => !p.rows || p.ok), short(perDay));

  // A competition filter that hides the match: cleared so the card can be shown
  await w.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(400);
  await w.evaluate(id => { const other = allGames.find(g => String(g.id) !== id && getGameDateKey(g.date) === getGameDateKey(allGames.find(x => String(x.id) === id).date) && cleanCompetitionName(g.competition) !== cleanCompetitionName(allGames.find(x => String(x.id) === id).competition)); selectedCompetition = cleanCompetitionName(other.competition); renderGamesForSelectedDay(); }, "t7");
  await sleep(400);
  const hiddenBefore = await w.evaluate(() => !document.querySelector('.fixture-card[data-game-key="t7"]'));
  const filtered = await showCard(w, twiceRows[1]);
  const compAfter = await w.evaluate(() => selectedCompetition);
  check("a competition filter hiding the match is cleared and the card shown", hiddenBefore && okCard(filtered, "t7") && compAfter === "all", short({ hiddenBefore, compAfter, located: filtered?.located }));

  // During a search: back to the day, card shown
  await w.evaluate(() => { const i = document.getElementById("search-input"); i.value = "Valur"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await sleep(900);
  const searching = await w.evaluate(() => document.body.classList.contains("is-searching"));
  const fromSearch = await showCard(w, twiceRows[0]);
  const after = await w.evaluate(() => ({ tab: [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")), searching: document.body.classList.contains("is-searching") }));
  check("during a search: back to the match's day with the card shown (no name search)", searching && fromSearch && fromSearch.found && fromSearch.located && fromSearch.inView && after.tab === 2 && !after.searching && fromSearch.search === "", short({ searching, after, located: fromSearch?.located }));

  // Elsewhere the name menu is unchanged (two choices)
  await w.evaluate(() => { window.scrollTo({ top: 0, behavior: "instant" }); document.querySelector("#games-container .official-link").click(); });
  await sleep(300);
  const cardMenu = await w.evaluate(() => [...document.querySelectorAll("#official-menu:not([hidden]) .official-menu-item")].map(i => i.dataset.action));
  check("the name menu on match cards is unchanged (Sýna alla leiki, Sjá prófíl)", same(cardMenu, ["games", "profile"]), short(cardMenu));
  await w.keyboard.press("Escape");
  await w.close();

  // 1200px: the list sits in the right column; same behaviour
  const m2 = await open(1200, { height: 900 });
  await m2.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(400);
  const r1200 = await showCard(m2, 0);
  check("1200px (both panels on the right): Sjá leikspjald works the same", r1200 && r1200.found && r1200.located && r1200.inView && same(r1200.menu, ["games", "profile", "card"]), short(r1200 && { located: r1200.located, inView: r1200.inView }));
  await m2.close();

  // ---------------------------------------------------------------
  // 3. Competition rail (Hverjir dæma hvar?)
  // ---------------------------------------------------------------
  const rail = async base => {
    const p = await open(1440, { base, file: "referee-stats.html" });
    await p.waitForSelector(".stats-rail-group-title");
    const out = await p.evaluate(() => {
      const lum = c => { const [r, g, b] = c.match(/\d+(\.\d+)?/g).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const groups = [...document.querySelectorAll(".stats-rail-group")];
      const title = groups[0].querySelector(".stats-rail-group-title");
      const ts = getComputedStyle(title);
      // a row that is not the selected one (the first row may be selected)
      const item = groups[0].querySelector(".stats-rail-item:not(.is-active)");
      const all = document.querySelector(".stats-rail-all");
      const active = document.querySelector(".stats-rail-item.is-active");
      const gap = groups[1].getBoundingClientRect().top - groups[0].getBoundingClientRect().bottom + parseFloat(getComputedStyle(groups[1]).paddingTop);
      return {
        titles: groups.map(g => g.querySelector(".stats-rail-group-title").textContent.trim()),
        size: parseFloat(ts.fontSize), lum: lum(ts.color), gap: Math.round(gap),
        divider: groups.map(g => getComputedStyle(g).borderTopWidth),
        indent: Math.round(item.getBoundingClientRect().left - all.getBoundingClientRect().left),
        titleLeft: Math.round(title.getBoundingClientRect().left - all.getBoundingClientRect().left),
        activeBg: active ? getComputedStyle(active).backgroundImage : null, activeColor: active ? getComputedStyle(active).color : null,
        activeFill: active ? getComputedStyle(active).backgroundColor : null, accentSolid: (() => { const i = document.createElement("i"); i.style.background = "var(--v3-accent-solid)"; document.body.append(i); const c = getComputedStyle(i).backgroundColor; i.remove(); return c; })(),
        itemColor: getComputedStyle(item).color, borders: getComputedStyle(item).borderTopWidth,
      };
    });
    await p.close();
    return out;
  };
  const now = await rail(PREVIEW), was = await rail(BASELINE);
  // Pinned to the 3.2.2 values (3.2.1 had 11.5px --v3-text-3 headings,
  // no divider and no indent); the baseline is 3.2.2 itself from 3.2.3 on
  check("rail: Karlar / Konur headings larger and brighter (3.2.2: 12px, --v3-text-2)", same(now.titles.slice(0, 2), ["Karlar", "Konur"]) && now.size >= 12 && now.lum >= 195 && now.size >= was.size && now.lum >= was.lum, short({ size: [was.size, now.size], lum: [Math.round(was.lum), Math.round(now.lum)] }));
  check("rail: more space between the groups, no divider line (3.6: thin outlines removed); competitions indented under their heading", now.gap >= 34 && now.gap >= was.gap && now.divider.every(b => b === "0px") && now.indent >= 8 && now.indent > now.titleLeft - 1, short({ gap: [was.gap, now.gap], divider: now.divider, indent: [was.indent, now.indent], titleLeft: now.titleLeft }));
  // 3.3: the active competition is solid KSÍ blue (was a green gradient)
  check("rail: active competition solid KSÍ blue with white text (3.3), the rows' colours unchanged, no borders added", now.activeBg === "none" && now.activeFill === now.accentSolid && now.activeColor === "rgb(255, 255, 255)" && now.itemColor === was.itemColor && now.borders === "0px", short({ now: [now.activeBg, now.activeFill, now.accentSolid, now.activeColor, now.itemColor], was: [was.activeBg, was.itemColor] }));

  // Phones and tablets: unchanged (the rail is not shown there)
  const phone = async base => {
    const p = await open(390, { base, file: "referee-stats.html", height: 844, mobile: true });
    await p.waitForSelector(".stats-rank");
    const out = await p.evaluate(() => ({
      rail: getComputedStyle(document.querySelector(".stats-rail")).display,
      // 3.2.3 regrouped the heading / season / filter wrappers (DOM order
      // changed); every visible element must still be exactly where it was
      boxes: [...document.querySelectorAll(".stats-app *")].filter(e => e.getClientRects().length && !e.matches("#statsRoleTabs > button") && !e.matches(".stats-heading h2, .stats-heading-text, .stats-heading-text *") && !/^(stats-heading|stats-heading-text|stats-layout|stats-main|stats-filters|sr-only)$/.test(String(e.className))).map(e => { const r = e.getBoundingClientRect(); return `${e.className}:${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}`; }).sort(),
      // 3.6: the role buttons size to their labels ("Aðstoðardómarar" in full) – checked as a bar below
      tabs: [...document.querySelectorAll("#statsRoleTabs > button")].map(e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), h: Math.round(r.height), text: e.textContent.trim() }; }),
    }));
    await p.close();
    return out;
  };
  const pNow = await phone(PREVIEW), pWas = await phone(BASELINE);
  const tabsOk = pNow.tabs.length === 4 && pNow.tabs.every(t => t.t === pWas.tabs[0].t && t.h === pWas.tabs[0].h) && Math.abs(pNow.tabs[0].l - pWas.tabs[0].l) <= 1 && Math.abs(pNow.tabs[3].r - pWas.tabs[3].r) <= 1 && pNow.tabs.every((t, i) => !i || t.l >= pNow.tabs[i - 1].r - 1);
  check("phones: Hverjir dæma hvar? layout identical to production, rail hidden; the role bar's buttons fill the same bar in one row (3.6 labels)", pNow.rail === "none" && same(pNow.boxes, pWas.boxes) && tabsOk, same(pNow.boxes, pWas.boxes) ? `${pNow.boxes.length} boxes compared; tabs ${short(pNow.tabs)}` : short({ count: [pWas.boxes.length, pNow.boxes.length], first: pNow.boxes.map((b, i) => [b, pWas.boxes[i]]).filter(([a, b]) => !same(a, b)).slice(0, 3) }));

  check("no page errors", errors.length === 0, short(errors));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
