// Dómarar 3.2.5 – targeted checks for this release's changes:
//   1. Dómarar dagsins: always today in Icelandic time (browser in another
//      time zone), independent of day tab, gender, competition filter and
//      search; empty states; moves on at midnight.
//   2. Næstu leikir: next five by kickoff, no finished matches, independent
//      of the day tab.
//   3. Stöðutöflur: Reykjavíkurmót / Lengjubikar groups are tables, their
//      Úrslit (knockout) stages are not; other competitions unchanged.
//   4. Dómarateymi: no box behind the main referee, every role label in the
//      same green capitals, the main referee's name 15–20% larger, names
//      aligned, links kept – desktop and phone.
//   5. Referee profiles: darker, solid, neutral surfaces; text contrast.
//   6. Search placeholder: full wording where it fits, never cut off.
//   7. Search results: the existing "Allir leikir" filter (desktop dropdown,
//      phone sheet) filters the results; counts, season groups and the query.
//   2b. Næstu leikir: a row goes to its match card (any day, filters reset).
//   3b. Stöðutöflur refresh while the page is open; seasons from the data.
//   8. Dómaraprófíll Keppnir: a competition row opens its matches
//      (Leikjasaga design), as many as the row's count, every role.
//   8c. 3.2.7: changing season in a profile updates it in place – overlay,
//      card, scroll and page lock stay; the pill answers at once; the
//      content is identical to a fresh render; rapid switching ends on the
//      last choice; seasons already seen are not downloaded again.
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, BASELINE, CHROME_PATH, DATA_DIR } = require("./config");
const { countsInStatistics } = require("./policy");

const HOUR = 36e5, DAY = 864e5;
// A day without real matches in the archive (the page loads the real
// archive too): 4 March 2031, 00:00 in Iceland (UTC)
const T0 = Date.UTC(2031, 2, 4);
const at = (day, h, m = 0) => new Date(T0 + day * DAY + h * HOUR + m * 6e4).toISOString().replace(".000Z", "Z");
// 01:30 in Iceland = 20:30 the previous evening in New York: the browser's
// own date is yesterday, Iceland's is today
const NOW = T0 + 1.5 * HOUR;

const ARCHIVE = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "archive.json"), "utf8")).games;
const full = ARCHIVE.filter(g => (g.officials || []).length >= 3 && g.officials[0].role === "Dómari");
const men = full.filter(g => g.gender === "Male"), women = full.filter(g => g.gender === "Female");
let n = 0;
const fixture = (tpl, when, extra = {}) => ({ ...tpl, id: `x${++n}`, date: when, status: "SCHEDULED", liveStatus: null, homeScore: null, awayScore: null, ...extra });
const GAMES = [
  fixture(men[0], at(-1, 19)),                                   // yesterday
  fixture(men[1], at(0, 0, 45), { status: "PLAYED", homeScore: 1, awayScore: 0 }),  // today, played
  fixture(women[0], at(0, 14)),                                  // today, women
  fixture(men[2], at(0, 19, 15)),                                // today, men
  fixture(men[3], at(0, 20), { officials: [] }),                 // today, no referees yet
  fixture(men[4], at(1, 18)),                                    // tomorrow
  fixture(women[1], at(1, 19, 15)),
  fixture(men[5], at(2, 14), { status: "PLAYED", homeScore: 2, awayScore: 2 }),     // finished (KSÍ kickoff still ahead)
  fixture(men[6], at(2, 16)),
  fixture(men[7], at(3, 13)),
  fixture(women[2], at(4, 18)),
];
const ID = Object.fromEntries(GAMES.map(g => [g.id, g]));
const json = games => JSON.stringify({ updatedAt: new Date(NOW).toISOString(), games });
const TODAY_REFS = [ID.x2, ID.x3, ID.x4].map(g => g.officials[0].name);   // kickoff order

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  — " + detail : ""}`); };
const short = v => { const s = typeof v === "string" ? v : JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];

  async function open(viewport, { games = GAMES, now = NOW, file = "index.html", tz = "America/New_York", real = false, route = null } = {}) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    await page.emulateTimezone(tz);
    page.on("pageerror", e => errors.push(e.message));
    if (!real) {
      await page.evaluateOnNewDocument(start => {
        const RealDate = Date;
        let shift = start - RealDate.now();
        class FakeDate extends RealDate {
          constructor(...args) { if (args.length === 0) super(RealDate.now() + shift); else super(...args); }
          static now() { return RealDate.now() + shift; }
        }
        window.Date = FakeDate;
        window.__setNow = t => { shift = t - RealDate.now(); };
      }, now);
    }
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (route && route(r)) return;
      if (!real && r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: json(games) });
      r.continue();
    });
    await page.goto(PREVIEW + file, { waitUntil: "networkidle0" });
    await sleep(500);
    return page;
  }

  const dayPanel = page => page.evaluate(() => {
    const panel = document.querySelector(".sb-panel-day");
    return panel && {
      title: panel.querySelector(".sb-panel-title")?.textContent.trim(),
      meta: panel.querySelector(".sb-panel-meta")?.textContent.trim(),
      refs: [...panel.querySelectorAll(".sb-referee")].map(b => b.dataset.searchTerm),
      empty: panel.querySelector(".sb-empty")?.textContent.trim() || null,
    };
  });
  const upcoming = page => page.evaluate(() => [...document.querySelectorAll(".sb-panel-upcoming .sb-upcoming")].map(e => e.dataset.upcomingId));

  try {
    // ---------------------------------------------------------------
    // 1–2. Dómarar dagsins and Næstu leikir
    // ---------------------------------------------------------------
    const d = await open({ width: 1440, height: 1000 });
    const browserDate = await d.evaluate(() => new Date().getDate());
    const first = await dayPanel(d);
    check("Dómarar dagsins: today's main referees in kickoff order, played match included (Icelandic date; browser is in New York, still on yesterday)",
      same(first.refs, TODAY_REFS) && first.title === "Dómarar dagsins" && browserDate !== new Date(NOW).getUTCDate(), short({ first, TODAY_REFS, browserDate }));
    check("Dómarar dagsins: date shown is today in Iceland", first.meta === (await d.evaluate(iso => formatIcelandicDate(iso), new Date(NOW).toISOString())), short(first.meta));

    const views = [];
    for (let tab = 0; tab < 5; tab++) {
      await d.evaluate(i => document.querySelectorAll(".date-tab")[i].click(), tab); await sleep(300);
      views.push([`tab ${tab}`, await dayPanel(d), await upcoming(d)]);
    }
    await d.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(300);
    for (const g of ["Male", "Female"]) {
      await d.evaluate(v => { selectedGender = v; renderGamesForSelectedDay(); }, g); await sleep(300);
      views.push([`gender ${g}`, await dayPanel(d), await upcoming(d)]);
    }
    await d.evaluate(c => { selectedGender = "all"; selectedCompetition = cleanCompetitionName(c); renderGamesForSelectedDay(); }, ID.x3.competition); await sleep(300);
    views.push(["competition", await dayPanel(d), await upcoming(d)]);
    await d.evaluate(() => { selectedCompetition = "all"; renderGamesForSelectedDay(); });
    await d.evaluate(() => { const i = document.getElementById("search-input"); i.value = "Valur"; i.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(900);
    views.push(["search", await dayPanel(d), await upcoming(d)]);
    await d.evaluate(() => document.getElementById("search-clear").click()); await sleep(400);
    const firstUpcoming = await upcoming(d);
    check("Dómarar dagsins: unchanged by every day tab (incl. future days), gender, competition filter and search",
      views.every(([, panel]) => same(panel, first)), short(views.filter(([, p]) => !same(p, first)).map(([v, p]) => [v, p])));
    const expectedNext = GAMES.filter(g => Date.parse(g.date) > NOW && g.status !== "PLAYED").sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).slice(0, 5).map(g => g.id);
    check("Næstu leikir: the next five not yet started, by kickoff", same(firstUpcoming, expectedNext) && firstUpcoming.length === 5, short({ firstUpcoming, expectedNext }));
    check("Næstu leikir: a finished match is never listed, even with a later KSÍ kickoff", !firstUpcoming.includes("x8"), short(firstUpcoming));
    check("Næstu leikir: unchanged by every day tab, filter and search", views.every(([, , list]) => same(list, firstUpcoming)), short(views.map(([v, , l]) => [v, l])));

    // Midnight in Iceland: the panel moves on to the new day by itself
    await d.evaluate(t => { window.__setNow(t); document.dispatchEvent(new Event("visibilitychange")); }, T0 + DAY + 60e3);
    await sleep(500);
    const nextDay = await dayPanel(d);
    check("Dómarar dagsins: after midnight it shows the new day's referees",
      same(nextDay.refs, [ID.x6, ID.x7].map(g => g.officials[0].name)) && nextDay.meta !== first.meta, short(nextDay));
    await d.close();

    // Empty states
    const none = await open({ width: 1440, height: 1000 }, { games: GAMES.filter(g => !g.date.startsWith(at(0, 0).slice(0, 10))) });
    check("Dómarar dagsins: no matches today → 'Engir leikir eru á dagskrá í dag.'", (await dayPanel(none)).empty === "Engir leikir eru á dagskrá í dag.", short(await dayPanel(none)));
    await none.close();
    const unpublished = await open({ width: 1440, height: 1000 }, { games: [ID.x5, ID.x6] });
    check("Dómarar dagsins: matches today without referees → 'Dómarar hafa ekki verið birtir …'", /^Dómarar hafa ekki verið birtir/.test((await dayPanel(unpublished)).empty || ""), short(await dayPanel(unpublished)));
    await unpublished.close();

    // ---------------------------------------------------------------
    // 2b. Næstu leikir → the match card (no overlay)
    // ---------------------------------------------------------------
    {
      const nav = await open({ width: 1440, height: 1000 });
      const rowInfo = await nav.evaluate(() => [...document.querySelectorAll(".sb-panel-upcoming li")].map(li => {
        const b = li.querySelector(".sb-upcoming"), r = b?.getBoundingClientRect(), l = li.getBoundingClientRect();
        return { button: b?.tagName === "BUTTON", full: Boolean(r) && Math.abs(r.width - l.width) <= 1 && Math.abs(r.height - l.height) <= 1, cursor: b && getComputedStyle(b).cursor };
      }));
      const rest = await nav.evaluate(() => getComputedStyle(document.querySelector(".sb-panel-upcoming .sb-upcoming")).backgroundColor);
      const box = await (await nav.$(".sb-panel-upcoming .sb-upcoming")).boundingBox();
      await nav.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await sleep(250);
      const hover = await nav.evaluate(() => getComputedStyle(document.querySelector(".sb-panel-upcoming .sb-upcoming")).backgroundColor);
      await nav.mouse.move(5, 500);
      check("Næstu leikir: every row is one button over the whole row, pointer cursor, hover as before",
        rowInfo.length === 5 && rowInfo.every(r => r.button && r.full && r.cursor === "pointer") && rest === "rgba(0, 0, 0, 0)" && hover === "rgba(255, 255, 255, 0.04)", short({ rowInfo, rest, hover }));

      // A search, men only and another competition hide x7 (women, tomorrow)
      await nav.evaluate(c => { selectedGender = "Male"; selectedCompetition = cleanCompetitionName(c); renderGamesForSelectedDay(); }, ID.x4.competition); await sleep(200);
      await nav.evaluate(() => { const i = document.getElementById("search-input"); i.value = "Valur"; i.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(900);
      const historyBefore = await nav.evaluate(() => history.length);
      await nav.evaluate(() => document.querySelector('.sb-panel-upcoming .sb-upcoming[data-upcoming-id="x7"] .sb-upcoming-comp').click());
      await sleep(1200);
      const went = await nav.evaluate(() => {
        const card = document.querySelector('.fixture-card[data-game-key="x7"]');
        const r = card?.getBoundingClientRect();
        return {
          tab: [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")),
          search: document.getElementById("search-input").value, gender: selectedGender,
          located: card?.classList.contains("is-located"), inView: Boolean(r) && r.top >= document.querySelector(".site-header").getBoundingClientRect().bottom && r.bottom <= innerHeight, scrolled: scrollY > 0,
          overlay: Boolean(document.querySelector(".st-overlay, .rp-card, .match-report-overlay:not([hidden])")), history: history.length,
        };
      });
      check("Næstu leikir: a click (anywhere on the row) opens the match's day, clears the search and the filters hiding it, scrolls to its card",
        went.tab === 3 && went.search === "" && went.gender === "all" && went.inView && went.scrolled, short(went));
      check("Næstu leikir: the card gets the brief green outline; no overlay, no history entry", went.located && !went.overlay && went.history === historyBefore, short(went));
      await sleep(2600);
      check("Næstu leikir: the outline fades and is removed", !(await nav.evaluate(() => document.querySelector('.fixture-card[data-game-key="x7"]')?.classList.contains("is-located"))));
      await nav.close();

      // Beyond the five day tabs: x10 is three days ahead
      const far = await open({ width: 1440, height: 1000 }, { games: [ID.x1, ID.x2, ID.x6, ID.x10, ID.x11] });
      await far.evaluate(() => document.querySelector('.sb-panel-upcoming .sb-upcoming[data-upcoming-id="x10"]').click());
      await sleep(1200);
      const beyond = await far.evaluate(() => {
        const card = document.querySelector('.fixture-card[data-game-key="x10"]');
        return {
          tab: [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")),
          indicator: document.querySelector(".date-tab-active-indicator")?.style.opacity,
          title: document.querySelector(".day-title-date")?.textContent.trim(),
          label: document.querySelector(".day-title-label")?.textContent.trim(),
          located: card?.classList.contains("is-located"), cards: document.querySelectorAll(".fixture-card").length,
        };
      });
      const farDate = await far.evaluate(iso => formatIcelandicDate(iso), ID.x10.date);
      check("Næstu leikir: a match beyond the five day tabs opens its own day (no tab selected), its card marked",
        beyond.tab === -1 && beyond.indicator === "0" && beyond.title === farDate && beyond.label.length > 0 && beyond.located && beyond.cards === 1, short({ beyond, farDate }));
      await far.evaluate(() => document.querySelectorAll(".date-tab")[2].click()); await sleep(400);
      const back = await far.evaluate(() => ({ tab: [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")), indicator: document.querySelector(".date-tab-active-indicator")?.style.opacity }));
      check("Næstu leikir: a day tab returns to the five days as before", back.tab === 2 && back.indicator === "", short(back));
      await far.close();
    }

    // ---------------------------------------------------------------
    // 3. Stöðutöflur: knockout stages of Reykjavíkurmót / Lengjubikar
    // ---------------------------------------------------------------
    const STAND = {
      "Reykjavíkurmót karla – A riðill": [{ team: "Fram", played: 2, won: 2, drawn: 0, lost: 0, goalsFor: 4, goalsAgainst: 1, goalDifference: 3, points: 6, isLive: false, position: 1 }, { team: "Fjölnir", played: 2, won: 0, drawn: 0, lost: 2, goalsFor: 1, goalsAgainst: 4, goalDifference: -3, points: 0, isLive: false, position: 2 }],
      "Reykjavíkurmót karla – B riðill": [{ team: "KR", played: 1, won: 1, drawn: 0, lost: 0, goalsFor: 2, goalsAgainst: 0, goalDifference: 2, points: 3, isLive: false, position: 1 }, { team: "Valur", played: 1, won: 0, drawn: 0, lost: 1, goalsFor: 0, goalsAgainst: 2, goalDifference: -2, points: 0, isLive: false, position: 2 }],
      "Reykjavíkurmót karla – Úrslit": [{ team: "Fram", played: 1, won: 1, drawn: 0, lost: 0, goalsFor: 3, goalsAgainst: 1, goalDifference: 2, points: 3, isLive: false, position: 1 }, { team: "KR", played: 1, won: 0, drawn: 0, lost: 1, goalsFor: 1, goalsAgainst: 3, goalDifference: -2, points: 0, isLive: false, position: 2 }],
    };
    let standBody = STAND, indexBody = null;
    const s = await open({ width: 1440, height: 1000 }, { route: r => {
      if (/data\/standings-2099\.json/.test(r.url())) return r.respond({ status: 200, contentType: "application/json", body: r.method() === "HEAD" ? "" : JSON.stringify(standBody) }), true;
      if (indexBody && /data\/standings-index\.json/.test(r.url())) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify(indexBody) }), true;
      return false;
    } });
    const ko = await s.evaluate(() => {
      const table = (teams, played) => teams.map((team, i) => ({ team, played: played[i] }));
      const final = table(["A", "B"], [1, 1]);                 // one-match final: looks like a round robin
      const semis = table(["A", "B", "C", "D"], [2, 2, 1, 1]);
      const group5 = table(["A", "B", "C", "D", "E"], [4, 4, 4, 4, 4]);
      const midGroup = table(["A", "B", "C", "D"], [2, 1, 2, 1]);
      return {
        rvkFinal: isKnockoutCupTable("Reykjavíkurmót karla – Úrslit", final),
        rvkSemis: isKnockoutCupTable("Reykjavíkurmót kvenna – Úrslit", semis),
        rvkGroup: isKnockoutCupTable("Reykjavíkurmót karla – A riðill", group5),
        rvkGroupMid: isKnockoutCupTable("Reykjavíkurmót kvenna – B riðill", midGroup),
        lbFinals: isKnockoutCupTable("Lengjubikar karla - A deild Úrslit", semis),
        lbGroup: isKnockoutCupTable("Lengjubikar karla - A deild Riðill 1", group5),
        lbDivision: isKnockoutCupTable("Lengjubikar kvenna - B deild", midGroup),
        league2: isKnockoutCupTable("2. deild kvenna - A úrslit", group5),
        besta: isKnockoutCupTable("Besta deild karla", group5),
      };
    });
    check("Stöðutöflur: Reykjavíkurmót Úrslit (one-match final, semi-finals + final) is a knockout – no table",
      ko.rvkFinal && ko.rvkSemis, short(ko));
    check("Stöðutöflur: Reykjavíkurmót groups are tables (complete and mid-way)", !ko.rvkGroup && !ko.rvkGroupMid, short(ko));
    check("Stöðutöflur: Lengjubikar – groups and a whole division are tables, Úrslit is not", ko.lbFinals && !ko.lbGroup && !ko.lbDivision, short(ko));
    check("Stöðutöflur: other competitions unchanged (2. deild kvenna A úrslit, Besta deild)", !ko.league2 && !ko.besta, short(ko));

    // The panel itself, on a season file holding groups and a final
    const panel = await s.evaluate(async () => {
      STANDINGS_SEASONS.push("2099");
      await openStandings("Reykjavíkurmót karla – Úrslit", "Fram", "KR", "2099");
      const empty = document.querySelector(".st-empty")?.textContent.replace(/\s+/g, " ").trim();
      const options = [...document.querySelectorAll("[data-st-competition-select] option")].map(o => o.textContent.trim());
      await openStandings("Reykjavíkurmót karla – A riðill", "Fram", "Fjölnir", "2099");
      const rows = [...document.querySelectorAll(".st-table tbody tr, .st-row")].length;
      return { empty, options, rows, title: document.querySelector("#st-title")?.textContent.trim() };
    });
    check("Stöðutöflur: the final's card link explains 'Útsláttarkeppni … er úrslitakeppni'", /^Útsláttarkeppni .*er úrslitakeppni/.test(panel.empty || ""), short(panel));
    check("Stöðutöflur: the selector lists both groups, not the Úrslit stage",
      panel.options.includes("Reykjavíkurmót karla – A riðill") && panel.options.includes("Reykjavíkurmót karla – B riðill") && !panel.options.some(o => /Úrslit/.test(o)), short(panel.options));
    check("Stöðutöflur: a group opens as a table", panel.title === "Reykjavíkurmót karla – A riðill" && panel.rows === 2, short(panel));

    // Results arriving while the page stays open: a table older than
    // STANDINGS_MAX_AGE is fetched again when the panel opens, and so is
    // the season list (a new season appears without a reload).
    const zero = team => ({ team, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDifference: 0, points: 0, isLive: false });
    standBody = { ...STAND, "Reykjavíkurmót karla – A riðill": [{ ...STAND["Reykjavíkurmót karla – A riðill"][0], played: 3, won: 3, goalsFor: 6, goalDifference: 5, points: 9 }, STAND["Reykjavíkurmót karla – A riðill"][1], { ...zero("Leiknir R."), position: 3 }] };
    const sameWindow = await s.evaluate(async () => {
      await openStandings("Reykjavíkurmót karla – A riðill", "Fram", "Fjölnir", "2099");
      return document.querySelectorAll(".st-table tbody tr").length;
    });
    const seasonsBefore = await s.evaluate(() => STANDINGS_SEASONS.join());
    indexBody = { current: "2026", seasons: ["2100", "2099", ...(await s.evaluate(() => STANDINGS_SEASONS.filter(y => y < "2099")))] };
    const later = await s.evaluate(async () => {
      standingsDataByYear["2099"].loadedAt -= STANDINGS_MAX_AGE + 1000;
      standingsSeasonsLoadedAt -= STANDINGS_MAX_AGE + 1000;
      await openStandings("Reykjavíkurmót karla – A riðill", "Fram", "Fjölnir", "2099");
      const rows = [...document.querySelectorAll(".st-table tbody tr")].map(tr => tr.textContent.replace(/\s+/g, " ").trim());
      return { rows, pills: [...document.querySelectorAll("[data-st-season]")].map(b => b.dataset.stSeason) };
    });
    check("Stöðutöflur: within two minutes the panel reuses the loaded table (no extra download)", sameWindow === 2, short(sameWindow));
    check("Stöðutöflur: reopened later, the panel shows newly arrived results and a team at zero", later.rows.length === 3 && /Fram.*9$/.test(later.rows[0]) && /Leiknir R\. 0 0 0 0/.test(later.rows[2]), short(later.rows));
    check("Stöðutöflur: a season added to the index appears without a reload (seasons from the data, none hard-coded)",
      later.pills[0] === "2100" && !seasonsBefore.includes("2100"), short({ seasonsBefore, pills: later.pills }));
    await s.close();

    // ---------------------------------------------------------------
    // 4. Dómarateymi on the match cards
    // ---------------------------------------------------------------
    const team = async (page, label) => {
      const r = await page.evaluate(() => {
        const cards = [...document.querySelectorAll("#games-container .fixture-card")].filter(c => c.querySelectorAll(".official-row:not(.official-row-pending)").length >= 3);
        const card = cards[0];
        if (!card) return null;
        const rows = [...card.querySelectorAll(".official-row:not(.official-row-pending)")];
        const main = card.querySelector(".official-row.is-referee");
        const others = rows.filter(r => r !== main);
        const cs = e => getComputedStyle(e);
        const roleStyle = e => { const c = cs(e); return [c.color, c.textTransform, c.fontWeight, c.fontSize, c.letterSpacing].join("/"); };
        const accent = getComputedStyle(document.body).getPropertyValue("--v3-accent-text").trim();
        const probe = document.createElement("span"); probe.style.color = accent; document.body.append(probe); const accentRgb = cs(probe).color; probe.remove();
        const title = card.querySelector(".officials-title");
        const tRect = title.getBoundingClientRect(), oRect = card.querySelector(".officials").getBoundingClientRect();
        return {
          mainBg: cs(main).backgroundColor, mainRadius: cs(main).borderTopLeftRadius,
          roleStyles: [...new Set(rows.map(r => roleStyle(r.querySelector(".official-role"))))],
          roleColour: cs(rows[0].querySelector(".official-role")).color, accentRgb,
          ratio: parseFloat(cs(main.querySelector(".official-name")).fontSize) / parseFloat(cs(others[0].querySelector(".official-name")).fontSize),
          mainWeight: Number(cs(main.querySelector(".official-name")).fontWeight), otherWeight: Number(cs(others[0].querySelector(".official-name")).fontWeight),
          nameX: [...new Set(rows.map(r => Math.round(r.querySelector(".official-name").getBoundingClientRect().left)))],
          roleX: [...new Set(rows.map(r => Math.round(r.querySelector(".official-role").getBoundingClientRect().left)))],
          titleCentre: Math.abs((tRect.left + tRect.right) / 2 - (oRect.left + oRect.right) / 2),
          links: card.querySelectorAll(".official-link[data-search-term]").length, rows: rows.length,
          borders: rows.map(r => cs(r).borderTopWidth + cs(r).borderBottomWidth).filter(w => w !== "0px0px").length,
        };
      });
      if (!r) return check(`${label}: a card with a referee team`, false);
      check(`${label}: no box behind the main referee`, r.mainBg === "rgba(0, 0, 0, 0)" && r.mainRadius === "0px" && r.borders === 0, short(r));
      check(`${label}: every role label in the same green capitals`, r.roleStyles.length === 1 && r.roleColour === r.accentRgb && /uppercase/.test(r.roleStyles[0]), short(r.roleStyles));
      check(`${label}: main referee's name 15–20% larger and bolder`, r.ratio >= 1.15 && r.ratio <= 1.2 && r.mainWeight > r.otherWeight, short({ ratio: r.ratio, w: [r.mainWeight, r.otherWeight] }));
      check(`${label}: roles and names each in one column, DÓMARATEYMI centred, every name a link`,
        r.nameX.length === 1 && r.roleX.length === 1 && r.titleCentre <= 1 && r.links === r.rows, short(r));
    };
    // the sample week (real matches with full teams) on today's tab
    const sample = [...men.slice(10, 12), ...women.slice(10, 11)].map((g, i) => fixture(g, at(0, 13 + i)));
    for (const [label, vp] of [["Dómarateymi 1440", { width: 1440, height: 1000 }], ["Dómarateymi 1280", { width: 1280, height: 900 }], ["Dómarateymi 1024", { width: 1024, height: 900 }], ["Dómarateymi phone 390", PHONE], ["Dómarateymi phone 360", { ...PHONE, width: 360 }]]) {
      const page = await open(vp, { games: sample, now: T0 + 9 * HOUR });
      await team(page, label);
      await page.close();
    }

    // ---------------------------------------------------------------
    // 5. Referee profiles
    // ---------------------------------------------------------------
    const neutral = rgb => { const m = rgb.match(/\d+(\.\d+)?/g)?.map(Number) || []; return m.length >= 3 && Math.max(...m.slice(0, 3)) - Math.min(...m.slice(0, 3)) <= 14; };   // the site's cool greys (#252b32: 13)
    const lum = rgb => { const [r, g, b] = rgb.match(/\d+/g).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const refName = ID.x3.officials[0].name;
    const observer = (() => { for (const g of ARCHIVE) for (const o of g.officials || []) if (/eftirlit/i.test(o.role)) return o.name; })();
    for (const [label, name, vp] of [["profile (referee, desktop)", refName, { width: 1440, height: 1000 }], ["profile (referee, phone)", refName, PHONE], ["profile (observer, desktop)", observer, { width: 1440, height: 1000 }]]) {
      const page = await open(vp, { file: "index.html#profill=" + encodeURIComponent(name) });
      await sleep(600);
      const r = await page.evaluate(() => {
        const bg = sel => [...document.querySelectorAll(sel)].map(e => getComputedStyle(e).backgroundColor);
        const card = getComputedStyle(document.querySelector(".rp-card")).backgroundColor;
        const sections = bg(".rp-section"), tiles = bg(".rp-stat:not(.is-total), .rp-fact");
        const labels = [...document.querySelectorAll(".rp-stat:not(.is-total) .rp-stat-label, .rp-fact-label, .rp-comp-name")].map(e => [getComputedStyle(e).color, getComputedStyle(e.closest(".rp-stat, .rp-fact, .rp-section")).backgroundColor]);
        return { card, sections: [...new Set(sections)], tiles: [...new Set(tiles)], labels };
      });
      const darker = (a, b) => lum(a) < lum(b);
      // 3.3: the dark theme's crisper steps (css/v3-profile.css, 3.3 block)
      check(`${label}: solid, neutral, darker surfaces (panel #0d1015 → sections #141920 → tiles #1b2129)`,
        r.card === "rgb(13, 16, 21)" && same(r.sections, ["rgb(20, 25, 32)"]) && r.tiles.every(t => t === "rgb(27, 33, 41)") &&
        [r.card, ...r.sections, ...r.tiles].every(neutral) && darker(r.card, r.sections[0]) && r.tiles.every(t => darker(r.sections[0], t)), short(r));
      check(`${label}: every label and name readable (contrast ≥ 4.5:1)`, r.labels.length > 0 && r.labels.every(([fg, bgc]) => contrast(fg, bgc) >= 4.5), short(r.labels.filter(([fg, bgc]) => contrast(fg, bgc) < 4.5)));
      await page.close();
    }

    // ---------------------------------------------------------------
    // 6. Search placeholder
    // ---------------------------------------------------------------
    const FULL = "Leita að dómara, liði, keppni eða eftirlitsmanni…";
    const ph = [];
    for (const w of [320, 360, 375, 390, 430, 600, 768, 1024, 1100, 1280, 1440, 1920]) {
      const page = await open(w < 768 ? { ...PHONE, width: w } : { width: w, height: 900 });
      // 3.6: from 1100px the field sits in the header at a fixed width (it no longer widens on focus);
      // it shows the longest wording that fits. best = the longest of the site's wordings that fits.
      const measure = () => { const i = document.querySelector("#search-input"); const c = document.createElement("canvas").getContext("2d"); const s = getComputedStyle(i, "::placeholder"); c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; const cs = getComputedStyle(i); const room = i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); const list = typeof SiteSearch !== "undefined" ? SiteSearch.PLACEHOLDERS : []; return { text: i.placeholder, fits: c.measureText(i.placeholder).width <= room, best: list.find(t => c.measureText(t).width <= room) || list[list.length - 1], aria: i.getAttribute("aria-label"), size: s.fontSize, width: Math.round(i.getBoundingClientRect().width) }; };
      const rest = await page.evaluate(measure);
      if (w >= 1100) { await page.focus("#search-input"); await page.keyboard.type("Val"); await sleep(400); rest.focused = await page.evaluate(measure); }
      ph.push([w, rest]);
      await page.close();
    }
    check("placeholder: the full wording on tablets and small desktops (600–1099px); the header field (1100–1920px) shows the longest wording that fits", ph.filter(([w]) => w >= 600).every(([w, p]) => w < 1100 ? p.text === FULL : p.text === p.best && p.best), short(ph.filter(([w]) => w >= 600).map(([w, p]) => [w, p.text, p.best])));
    check("placeholder: the header field keeps its width while typing (no widening on focus)", ph.filter(([w]) => w >= 1100).every(([, p]) => p.focused && p.focused.width === p.width), short(ph.filter(([w]) => w >= 1100).map(([w, p]) => [w, p.width, p.focused?.width])));
    check("placeholder: never cut off (320–1920px), 16px kept everywhere (no iOS zoom)", ph.every(([, p]) => p.fits && p.size === "16px" && (!p.focused || p.focused.size === "16px")), short(ph.filter(([, p]) => !p.fits || p.size !== "16px")));
    check("placeholder: from 375px to 1099px it still mentions eftirlitsmaður; aria-label always the full wording",
      ph.filter(([w]) => w >= 375 && w < 1100).every(([, p]) => /eftirlitsm/.test(p.text)) && ph.every(([, p]) => p.aria === "Leita að dómara, liði, keppni eða eftirlitsmanni"), short(ph.map(([w, p]) => [w, p.text])));

    // ---------------------------------------------------------------
    // 7. Search results filter (real data, all seasons)
    // ---------------------------------------------------------------
    const term = full.slice(-1)[0].officials[0].name;    // a main referee with matches in the archive
    const snapshot = page => page.evaluate(() => ({
      query: document.querySelector("#search-input").value,
      label: document.querySelector("#games-container .day-filter-label")?.textContent.trim() || null,
      count: document.querySelector(".search-results-header .day-subline")?.textContent.trim() || null,
      cards: document.querySelectorAll("#games-container .fixture-card").length,
      yearSum: [...document.querySelectorAll("[data-search-year-toggle] .search-year-count")].reduce((a, e) => a + Number(e.textContent), 0),
      upcomingCards: [...document.querySelectorAll(".search-timeline-section")].filter(s => s.querySelector(".search-section-title")?.textContent.trim() === "Næstu leikir").reduce((a, s) => a + s.querySelectorAll(".fixture-card").length, 0),
      years: [...document.querySelectorAll("[data-search-year-toggle]")].map(e => e.dataset.searchYearToggle),
      genders: [...new Set([...document.querySelectorAll("#games-container .fixture-card")].map(c => allGames.find(g => String(g.id ?? "") === c.dataset.gameKey)?.gender))],
      sidebar: document.querySelector("#sidebar-left")?.innerHTML + document.querySelector("#sidebar")?.innerHTML,
    }));
    const runSearch = async page => { await page.evaluate(t => runSearchFor(t), term); await sleep(1500); };
    const sd = await open({ width: 1440, height: 1000 }, { real: true, tz: "Atlantic/Reykjavik" });
    const sidebarBefore = (await snapshot(sd)).sidebar;
    await runSearch(sd);
    const all = await snapshot(sd);
    check("search (desktop): the 'Allir leikir' dropdown sits in the results header", all.label === "Allir leikir" && /\d+ leik/.test(all.count || ""), short(all));
    check("search (desktop): every match counted once – cards = Næstu leikir + season groups", all.cards === all.upcomingCards + all.yearSum && all.cards > 0, short(all));
    const menu = await sd.evaluate(() => {
      document.querySelector("#games-container .day-filter-button").click();
      const o = [...document.querySelectorAll(".day-filter-menu .day-filter-option")].map(e => ({ attrs: [...e.attributes].map(a => a.name).filter(a => a.startsWith("data-")).join(), label: e.querySelector(".day-filter-option-label").textContent.trim(), count: Number(e.querySelector(".day-filter-option-count").textContent) }));
      return o;
    });
    const comps = menu.filter(o => o.attrs === "data-day-filter-competition");
    const allOpt = menu.find(o => o.attrs === "data-day-filter-reset");
    check("search (desktop): menu – Allir leikir = the results, Karlar + Konur add up, competitions add up, one entry per competition (no stages, no years)",
      allOpt.count === all.cards && menu.filter(o => o.attrs === "data-day-filter-gender").reduce((a, o) => a + o.count, 0) === all.cards &&
      comps.reduce((a, o) => a + o.count, 0) === all.cards && comps.every(o => !/ - | \| |20\d\d/.test(o.label)) && comps.length >= 2, short(menu));
    const pick = comps.find(o => o.count < all.cards) || comps[0];
    await sd.evaluate(l => document.querySelector(`[data-day-filter-competition="${CSS.escape(l)}"]`).click(), pick.label); await sleep(700);
    const one = await snapshot(sd);
    check(`search (desktop): choosing '${pick.label}' shows exactly its ${pick.count} matches, groups and count follow, query kept`,
      one.cards === pick.count && one.cards === one.upcomingCards + one.yearSum && one.label === pick.label && one.query === term && one.count?.startsWith(String(pick.count)), short(one));
    await sd.evaluate(() => { document.querySelector("#games-container .day-filter-button").click(); document.querySelector('[data-day-filter-gender="Female"]').click(); }); await sleep(700);
    const both = await snapshot(sd);
    const nothing = await sd.evaluate(() => document.querySelector("#games-container .loading-message")?.textContent.trim() || null);
    check("search (desktop): a filter that hides every result keeps the header so it can be cleared",
      both.cards > 0 || (/passa við síuna/.test(nothing || "") && !!both.label), short({ both, nothing }));
    await sd.evaluate(() => document.querySelector("#games-container .day-filter-clear").click()); await sleep(700);
    const cleared = await snapshot(sd);
    check("search (desktop): clearing restores every result, query kept", cleared.cards === all.cards && cleared.label === "Allir leikir" && cleared.query === term, short(cleared));
    check("search (desktop): Dómarar dagsins and Næstu leikir untouched by search and filters", cleared.sidebar === sidebarBefore, "sidebar changed");
    await sd.close();

    const sm = await open(PHONE, { real: true, tz: "Atlantic/Reykjavik" });
    await runSearch(sm);
    const mAll = await snapshot(sm);
    await sm.evaluate(() => document.querySelector(".search-filter-button").click()); await sleep(500);
    const sheet = await sm.evaluate(() => ({
      subtitle: document.querySelector(".sheet-section-title span")?.textContent.trim(),
      options: [...document.querySelectorAll("[data-draft-competition]")].map(b => ({ v: b.dataset.draftCompetition, n: Number(b.querySelector(".sheet-option-count").textContent) })),
    }));
    const mPick = sheet.options.find(o => o.v !== "all" && o.n < mAll.cards) || sheet.options[1];
    await sm.evaluate(v => { document.querySelector(`[data-draft-competition="${CSS.escape(v)}"]`).click(); }, mPick.v); await sleep(200);
    await sm.evaluate(() => document.querySelector("[data-sheet-apply]").click()); await sleep(900);
    const mOne = await snapshot(sm);
    check("search (phone): the filter sheet lists the results' competitions with counts", sheet.subtitle === "Leitarniðurstöður" && sheet.options[0].n === mAll.cards && sheet.options.slice(1).reduce((a, o) => a + o.n, 0) === mAll.cards, short(sheet));
    check(`search (phone): applying '${mPick.v}' shows its ${mPick.n} matches, groups follow, query kept`, mOne.cards === mPick.n && mOne.cards === mOne.upcomingCards + mOne.yearSum && mOne.query === term, short(mOne));
    await sm.close();

    // ---------------------------------------------------------------
    // 8. Keppnir → Leikjasaga (real data)
    // ---------------------------------------------------------------
    {
      const ALL = new Map();
      for (const file of ["archive.json", "games.json"]) {
        for (const g of JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")).games || []) ALL.set(String(g.id ?? `${g.date}|${g.home}|${g.away}`), g);
      }
      const seasonOf = g => (/^20\d{2}$/.test(String(g.season || "")) ? String(g.season) : String(g.date).slice(0, 4));
      // Reykjavíkurmót is listed but not counted on the profile (tests/policy.js)
      const recount = (name, season) => [...ALL.values()].filter(g => countsInStatistics(g) && (g.officials || []).some(o => o.name === name) && (season === "all" || seasonOf(g) === season)).length;
      const profileUrl = (name, season) => "index.html#" + new URLSearchParams(season ? { profill: name, timabil: season } : { profill: name });

      // every row of a profile: open, read, close with Escape
      const readRows = page => page.evaluate(async () => {
        const out = [];
        for (const row of [...document.querySelectorAll(".rp-competitions .rp-comp-row")]) {
          const competition = row.dataset.rpCompetition, count = Number(row.querySelector(".rp-comp-count").textContent);
          row.click();
          await new Promise(r => setTimeout(r, 120));
          const panel = document.getElementById("profileHistory");
          const ids = [...panel.querySelectorAll(".sh-match")].map(li => li.dataset.gameId);
          const games = ids.map(id => allGames.find(g => String(g.id) === id));
          out.push({
            competition, count, title: document.getElementById("profileHistoryTitle")?.textContent, context: panel.querySelector(".sh-context")?.textContent,
            shown: Number(panel.querySelector(".sh-count strong")?.textContent), rows: ids.length,
            grouped: games.every(g => g && profileCompetitionName(g.competition) === competition),
            sorted: games.every((g, i) => i === 0 || String(games[i - 1].date) >= String(g.date)),
            roles: [...new Set([...panel.querySelectorAll(".sh-tag.is-role")].map(t => t.textContent))],
            rowsWithRole: [...panel.querySelectorAll(".sh-match")].every(li => li.querySelector(".sh-tag.is-role")),
            chevron: Boolean(row.querySelector(".rp-comp-chevron")), button: row.tagName === "BUTTON",
          });
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          await new Promise(r => setTimeout(r, 120));
        }
        return { out, total: Number(document.querySelector(".rp-stat.is-total strong, .rp-hero-total strong")?.textContent), season: document.querySelector(".rp-season.is-active")?.dataset.profileSeason, profile: Boolean(document.querySelector(".rp-card")) };
      });

      const people = [["Vilhjálmur Alvar Þórarinsson", "Dómari"], ["Antoníus Bjarki Halldórsson", "AD1"], ["Einar Örn Daníelsson", "Eftirlitsmaður"], ["Haraldur V Haraldsson", null]];
      const results8 = [];
      for (const [name, role] of people) {
        for (const season of [null, "2024", "all"]) {
          const page = await open({ width: 1440, height: 1000 }, { real: true, file: profileUrl(name, season) });
          await sleep(900);
          const r = await readRows(page);
          const shownSeason = r.season || season;
          results8.push({ name, role, season: shownSeason, expected: recount(name, shownSeason), ...r });
          await page.close();
        }
      }
      const bad = results8.filter(x => !x.profile || x.out.some(o => !(o.button && o.chevron && o.title === o.competition && o.shown === o.count && o.rows === o.count && o.grouped && o.sorted && o.rowsWithRole)));
      check("Keppnir: every row is a button with a chevron and opens its matches – as many as its count, its competition only (profile grouping), newest first, a role on every match (4 people × 2026 / 2024 / Öll tímabil)",
        results8.length === 12 && bad.length === 0, short(bad.map(x => [x.name, x.season, x.out.filter(o => !(o.shown === o.count && o.rows === o.count && o.grouped && o.sorted && o.rowsWithRole))])));
      const sums = results8.filter(x => x.out.reduce((a, o) => a + o.rows, 0) !== x.expected);
      check("Keppnir: the lists add up to every match of the person in the season (independent recount from the data files)", sums.length === 0,
        short(sums.map(x => [x.name, x.season, x.out.reduce((a, o) => a + o.rows, 0), x.expected])));
      const ctx = results8.filter(x => x.out.length && x.out.some(o => o.context !== `${x.name} · ${x.season === "all" ? "Öll tímabil" : x.season}`));
      check("Keppnir: the list names the competition, the person and the season (or Öll tímabil) with its match count", ctx.length === 0, short(ctx.map(x => [x.season, x.out[0].context])));
      const roleSeen = people.filter(([, role]) => role).every(([name, role]) => results8.some(x => x.name === name && x.out.some(o => o.roles.includes(role))));
      const observer = results8.find(x => x.name === "Einar Örn Daníelsson" && x.season === "all");
      check("Keppnir: roles as on the profile – Dómari, AD1, Eftirlitsmaður, delegate – in Icelandic only",
        roleSeen && observer.out.every(o => o.roles.every(t => !/Referee|Observer|Assistant|Official|Delegate/.test(t))), short(observer.out.map(o => o.roles)));

      // Report and back: the list keeps competition, season and scroll
      for (const [vp, label] of [[{ width: 1440, height: 1000 }, "desktop"], [PHONE, "phone"]]) {
        const page = await open(vp, { real: true, file: profileUrl("Vilhjálmur Alvar Þórarinsson", "all") });
        await sleep(900);
        const before = await page.evaluate(() => { const r = document.querySelector(".rp-comp-row"); return { scroll: (document.querySelector(".rp-card")?.scrollTop || 0) + scrollY, history: history.length, competition: r.dataset.rpCompetition }; });
        await page.evaluate(() => document.querySelector(".rp-comp-row").click()); await sleep(400);
        const covers = await page.evaluate(() => { const r = document.querySelector("#profileHistory .sh-panel").getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + 40)?.closest("#profileHistory") != null && (innerWidth > 767 || (r.width >= innerWidth - 1 && r.height >= innerHeight - 1)); });
        await page.evaluate(() => { document.querySelector("#profileHistory .sh-body").scrollTop = 400; }); await sleep(150);
        await page.evaluate(() => [...document.querySelectorAll("#profileHistory button.sh-score")].find(b => b.getBoundingClientRect().top > 150).click()); await sleep(1500);
        const reportOn = await page.evaluate(() => { const o = document.getElementById("match-report-overlay"); const r = o.getBoundingClientRect(); return MatchReport.isOpen() && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("#match-report-overlay") != null; });
        await page.keyboard.press("Escape"); await sleep(500);
        const afterReport = await page.evaluate(() => ({ panel: !document.getElementById("profileHistory").hidden, scroll: document.querySelector("#profileHistory .sh-body").scrollTop, title: document.getElementById("profileHistoryTitle").textContent, context: document.querySelector("#profileHistory .sh-context").textContent }));
        await page.evaluate(() => [...document.querySelectorAll("#profileHistory button.sh-score")].find(b => b.getBoundingClientRect().top > 150).click()); await sleep(1200);
        await page.goBack(); await sleep(500);
        const afterBack = await page.evaluate(() => ({ panel: !document.getElementById("profileHistory").hidden, report: MatchReport.isOpen(), scroll: document.querySelector("#profileHistory .sh-body")?.scrollTop }));
        await page.keyboard.press("Escape"); await sleep(500);
        const closed = await page.evaluate(() => ({ panel: !document.getElementById("profileHistory").hidden, profile: Boolean(document.querySelector(".rp-card")), season: document.querySelector(".rp-season.is-active")?.dataset.profileSeason, scroll: (document.querySelector(".rp-card")?.scrollTop || 0) + scrollY, history: history.length }));
        await page.evaluate(() => document.querySelector(".rp-comp-row").click()); await sleep(300);
        await page.goBack(); await sleep(500);
        const backClosed = await page.evaluate(() => ({ panel: !document.getElementById("profileHistory").hidden, profile: Boolean(document.querySelector(".rp-card")) }));
        check(`Keppnir (${label}): the list covers the profile; a score opens Leikskýrsla on top`, covers && reportOn, short({ covers, reportOn }));
        check(`Keppnir (${label}): closing the report (Escape or back) returns to the same list – competition, season, scroll`,
          afterReport.panel && afterReport.scroll === 400 && afterReport.title === before.competition && /Öll tímabil$/.test(afterReport.context) && afterBack.panel && !afterBack.report && afterBack.scroll === 400, short({ afterReport, afterBack }));
        check(`Keppnir (${label}): Escape and browser back close the list only – the profile, its season and scroll stay`,
          !closed.panel && closed.profile && closed.season === "all" && closed.scroll === before.scroll && !backClosed.panel && backClosed.profile, short({ before, closed, backClosed }));
        await page.close();
      }

      // The Keppnir card looks as before apart from the chevron – at 1024px,
      // where the profile keeps its two-column layout (3.3: three columns
      // from 1180px). Text sizes and weights, positions, bars and heights as
      // in production; colours follow the 3.3 theme (contrast: v33.test.js).
      const look = async base => {
        const page = await browser.newPage(); await page.setViewport({ width: 1024, height: 900 });
        await page.goto(base + profileUrl("Vilhjálmur Alvar Þórarinsson"), { waitUntil: "networkidle0" }); await sleep(900);
        const r = await page.evaluate(() => [...document.querySelectorAll(".rp-comp-row")].map(row => {
          const st = e => { const c = getComputedStyle(e); return [c.fontSize, c.fontWeight].join(); };
          const name = row.querySelector(".rp-comp-name"), bar = row.querySelector(".rp-comp-bar").getBoundingClientRect(), count = row.querySelector(".rp-comp-count");
          return { text: row.querySelector(".rp-comp-main").textContent.replace(/\s+/g, " ").trim(), name: st(name), roles: st(row.querySelector(".rp-comp-roles")), count: st(count) + count.textContent.trim(), nameX: Math.round(name.getBoundingClientRect().left), barW: Math.round(bar.width), height: Math.round(row.getBoundingClientRect().height), bg: getComputedStyle(row).backgroundColor };
        }));
        await page.close();
        return r;
      };
      // Production's code still lists Reykjavíkurmót in Keppnir; the preview does not count it
      // (tests/policy.js) – the look is compared on the rows both show
      const [mine, prodAll] = [await look(PREVIEW), await look(BASELINE)];
      const prod = prodAll.filter(r => !/^Reykjavíkurmót/.test(r.text));
      const sameLook = mine.length === prod.length && mine.every((m, i) => m.text === prod[i].text && m.name === prod[i].name && m.roles === prod[i].roles && m.count === prod[i].count && m.nameX === prod[i].nameX && m.barW === prod[i].barW && m.height === prod[i].height && m.bg === "rgba(0, 0, 0, 0)");
      check("Keppnir: names, roles, bars, counts and row heights as in production at 1024px (only the chevron added)", sameLook && !mine.some(r => /^Reykjavíkurmót/.test(r.text)), short({ mine: mine[0], prod: prod[0] }));
    }

    // ---------------------------------------------------------------
    // 8b. 3.2.6: leaving a Keppnir list on a phone (taps, as on iPhone).
    // The profile under the list keeps the page locked (modal-open), so
    // the day swipe never moves the profile; back and swipe-back close the
    // list only; the profile keeps its season and scroll and can be left.
    // ---------------------------------------------------------------
    for (const [vp, label, touch] of [[PHONE, "phone", true], [{ width: 1440, height: 1000 }, "desktop", false]]) {
      const page = await open(vp, { real: true });
      const press = async el => { if (!el) return; if (touch) await el.tap(); else await el.click(); };   // missing = the check below fails
      const state = () => page.evaluate(() => {
        const card = document.querySelector(".rp-card");
        return {
          list: Boolean(document.getElementById("profileHistory")) && !document.getElementById("profileHistory").hidden,
          locked: document.body.classList.contains("modal-open"),
          profile: Boolean(card), top: card ? Math.round(card.getBoundingClientRect().top) : null,
          scroll: card ? Math.round(card.scrollTop + scrollY) : null,
          season: document.querySelector(".rp-season.is-active")?.dataset.profileSeason || null,
          transform: document.getElementById("games-container").style.transform,
        };
      });
      // Home -> a name -> Sjá prófíl (the way people arrive). A day without
      // matches (off-season): the names of a search result instead.
      let name = await page.$(".fixture-card [data-search-term]");
      if (!name) {
        await page.evaluate(() => HomeNav.search("Vilhjálmur Alvar Þórarinsson")); await sleep(1500);
        name = await page.$(".fixture-card [data-search-term]");
      }
      await name.evaluate(e => e.scrollIntoView({ block: "center" })); await sleep(200);
      await press(name); await sleep(500);
      for (const item of await page.$$("#official-menu button, #official-menu a")) {
        if (/prófíl/i.test(await item.evaluate(e => e.textContent))) { await press(item); break; }
      }
      await sleep(1500);
      const seasons = await page.$$eval(".rp-season[data-profile-season]", b => b.map(x => x.dataset.profileSeason));
      const season = seasons.find(x => x !== "all" && x !== seasons[0]) || seasons[0];
      await page.evaluate(sv => document.querySelector(`.rp-season[data-profile-season="${sv}"]`)?.click(), season); await sleep(1200);
      const row = await page.$(".rp-comp-row");
      await row.evaluate(e => e.scrollIntoView({ block: "center" })); await sleep(300);
      const before = await state();
      await press(row); await sleep(600);
      const opened = await state();
      await press(await page.$("#profileHistory .sh-back")); await sleep(800);
      const closed = await state();
      // the profile still answers taps: the same row opens again, in place
      await press(await page.$(".rp-comp-row")); await sleep(600);
      const again = await state();
      await page.goBack(); await sleep(800);          // = iPhone swipe-back
      const swiped = await state();
      await press(await page.$(".referee-profile-overlay-v2 .referee-profile-back")); await sleep(1200);
      const left = await state();
      check(`Keppnir list (${label}): Til baka returns to the same profile – season, scroll, page still locked, nothing moved`,
        opened.list && !closed.list && closed.profile && closed.locked && closed.season === season && closed.scroll === before.scroll && closed.top === before.top && !closed.transform,
        short({ before, opened, closed }));
      check(`Keppnir list (${label}): the profile still works afterwards – the row opens its list again`, again.list && again.top === before.top, short(again));
      check(`Keppnir list (${label}): back / swipe-back closes the list only; the profile's Til baka then leaves the profile`,
        !swiped.list && swiped.profile && swiped.season === season && swiped.scroll === before.scroll && swiped.locked && !left.profile && !left.locked, short({ swiped, left }));
      await page.close();
    }

    // ---------------------------------------------------------------
    // 8c. 3.2.7: season switching inside a profile, desktop and phone.
    // ---------------------------------------------------------------
    for (const [vp, label] of [[{ width: 1440, height: 1000 }, "desktop"], [PHONE, "phone"]]) {
      const page = await open(vp, { real: true });
      let reports = 0;
      page.on("request", r => { if (r.url().includes("/data/match-reports/")) reports++; });
      const person = "Vilhjálmur Alvar Þórarinsson";
      await page.goto("about:blank");
      await page.goto(PREVIEW + "index.html#" + new URLSearchParams({ profill: person }), { waitUntil: "networkidle0" });
      await page.waitForSelector(".rp-card .rp-season", { timeout: 15000 }); await sleep(800);
      await page.evaluate(() => {
        window.__p = { overlay: document.querySelector(".referee-profile-overlay-v2"), card: document.querySelector(".rp-card"), replaced: 0, minOpacity: 1, unlocked: 0 };
        new MutationObserver(() => { if (document.querySelector(".referee-profile-overlay-v2") !== __p.overlay) __p.replaced++; })
          .observe(document.getElementById("games-container"), { childList: true });
        new MutationObserver(() => { if (!document.body.classList.contains("modal-open")) __p.unlocked++; })
          .observe(document.body, { attributes: true, attributeFilter: ["class"] });
        const watch = () => { const c = document.querySelector(".rp-card"); if (c) __p.minOpacity = Math.min(__p.minOpacity, +getComputedStyle(c).opacity); requestAnimationFrame(watch); };
        watch();
      });
      const seasons = await page.$$eval(".rp-season[data-profile-season]", b => b.map(x => x.dataset.profileSeason));
      const order = [...seasons.filter(x => x !== "all").slice(1, 3), "all", seasons.filter(x => x !== "all")[0]];
      const steps = [];
      for (const season of order) {
        await page.evaluate(() => { document.querySelector(".rp-card").scrollTop = 120; });
        steps.push(await page.evaluate(async sv => {
          const card = document.querySelector(".rp-card");
          const scroll = card.scrollTop;
          document.querySelector(`.rp-season[data-profile-season="${sv}"]`).click();
          const pillNow = document.querySelector(".rp-season.is-active")?.dataset.profileSeason === sv;
          const t0 = performance.now();
          while (document.querySelector(".rp-card.is-loading") && performance.now() - t0 < 8000) await new Promise(r => requestAnimationFrame(r));
          const after = document.querySelector(".rp-card");
          return { sv, pillNow, sameCard: after === card && after.parentElement === __p.overlay, scrollKept: Math.abs(after.scrollTop - Math.min(scroll, after.scrollHeight - after.clientHeight)) <= 1, select: document.querySelector("#refereeSeasonSelect")?.value === sv };
        }, season));
      }
      const stable = await page.evaluate(() => ({ replaced: __p.replaced, minOpacity: __p.minOpacity, unlocked: __p.unlocked, locked: document.body.classList.contains("modal-open") }));
      check(`Season switch (${label}): the pill answers at once; overlay and card stay mounted, scroll kept – seasons and Öll tímabil`,
        steps.every(x => x.pillNow && x.sameCard && x.scrollKept && x.select) && stable.replaced === 0, short({ steps, stable }));
      check(`Season switch (${label}): the card never fades (the page under it never shows) and the page stays locked`,
        stable.minOpacity === 1 && stable.unlocked === 0 && stable.locked, short(stable));

      // seasons already seen: no downloads
      reports = 0;
      for (const season of order) {
        await page.evaluate(async sv => {
          document.querySelector(`.rp-season[data-profile-season="${sv}"]`).click();
          while (document.querySelector(".rp-card.is-loading")) await new Promise(r => requestAnimationFrame(r));
        }, season);
      }
      check(`Season switch (${label}): seasons already shown load no match reports again`, reports === 0, `${reports} requests`);

      // rapid switching ends on the last choice; content = a fresh render of it
      const last = order[1];
      await page.evaluate(async (list, end) => {
        for (const sv of [...list, "all", end]) { document.querySelector(`.rp-season[data-profile-season="${sv}"]`).click(); await new Promise(r => setTimeout(r, 15)); }
        const t0 = performance.now();
        while (document.querySelector(".rp-card.is-loading") && performance.now() - t0 < 8000) await new Promise(r => requestAnimationFrame(r));
        await new Promise(r => setTimeout(r, 600));
      }, order, last);
      const compare = await page.evaluate(async (name, seasonsToCheck) => {
        // (ids of the fact lists count renders – not content)
        const norm = html => html.replace(/\s+/g, " ").replace(/(rp-fact-[a-z]+)-\d+/g, "$1").trim();
        const out = [];
        const current = document.querySelector(".rp-season.is-active")?.dataset.profileSeason;
        const shown = norm(document.querySelector(".rp-card").innerHTML);
        out.push({ which: "rapid", active: current, replaced: __p.replaced });
        // fresh render of the same season: identical content
        const container = document.getElementById("games-container");
        container.innerHTML = "";
        await renderRefereeProfileV2(name, current);
        out[0].same = norm(document.querySelector(".rp-card").innerHTML) === shown;
        // and every season: in place == fresh
        for (const sv of seasonsToCheck) {
          document.querySelector(`.rp-season[data-profile-season="${sv}"]`).click();
          while (document.querySelector(".rp-card.is-loading")) await new Promise(r => requestAnimationFrame(r));
          const inPlace = norm(document.querySelector(".rp-card").innerHTML);
          container.innerHTML = "";
          await renderRefereeProfileV2(name, sv);
          out.push({ sv, same: norm(document.querySelector(".rp-card").innerHTML) === inPlace });
        }
        return out;
      }, person, order);
      check(`Season switch (${label}): rapid switching (incl. Öll tímabil) ends on the last choice without rebuilding the profile`,
        compare[0].active === last && compare[0].replaced === 0 && compare[0].same, short(compare[0]));
      check(`Season switch (${label}): every season's content (figures, lists, Keppnir) is identical to a fresh render`,
        compare.slice(1).every(x => x.same), short(compare.slice(1)));

      // the profile still closes normally and lifts the lock
      await page.evaluate(() => document.querySelector(".referee-profile-overlay-v2 .referee-profile-back")?.click()); await sleep(1200);
      const closed = await page.evaluate(() => ({ profile: Boolean(document.querySelector(".rp-card")), locked: document.body.classList.contains("modal-open") }));
      check(`Season switch (${label}): Til baka then leaves the profile and unlocks the page`, !closed.profile && !closed.locked, short(closed));
      await page.close();
    }

    check("no page errors", errors.length === 0, errors.join(" | "));
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
