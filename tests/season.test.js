// Seasons that start in December (Reykjavíkurmót 2027 from 15 Dec 2026) and
// the competitions followed by KSÍ competition type (Reykjavíkurmót, Lengjubikar).
//
// 1. Pipeline (season_sim.py): the real Python scripts on copies of this
//    tree's data/ plus synthetic Reykjavíkurmót and Lengjubikar 2027 matches –
//    production statistics/standings unchanged, the December match in season
//    2027 (standings) but never in the statistics (Reykjavíkurmót is shown, not
//    counted), newly completed Lengjubikar matches and corrections flow
//    through, 2026 stays the default season until a 2027 league exists.
// 2. Frontend, on the data the pipeline produced (scenario B, clock at
//    10 Jan 2027 21:00): Leikir card name, Stöðutöflur, profile, Tölfræði,
//    search, and JS/Python parity of the season and name rules.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, REPO_ROOT } = require("./config");

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  — " + detail : ""}`); };
const short = v => { const s = typeof v === "string" ? v : JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };

function python() {
  const candidates = [process.env.PYTHON, "python3", "python", "py"].filter(Boolean);
  for (const exe of candidates) {
    try { execFileSync(exe, ["-c", "import sys; assert sys.version_info >= (3, 8)"], { stdio: "ignore" }); return exe; } catch (e) { /* next */ }
  }
  throw new Error("Python 3 not found. Set PYTHON to the interpreter.");
}

(async () => {
  // ---------------------------------------------------------------
  // 1. Pipeline simulation
  // ---------------------------------------------------------------
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "domarar-season-"));
  let sim;
  try {
    const out = execFileSync(python(), [path.join(__dirname, "season_sim.py"), REPO_ROOT, work], { maxBuffer: 64 << 20, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    sim = JSON.parse(out.toString("utf8"));
  } catch (error) {
    check("pipeline simulation runs", false, String(error.stderr || error.message).slice(-600));
    finish(work); return;
  }
  sim.checks.forEach(c => check(`pipeline – ${c.name}`, c.ok, c.detail));

  // ---------------------------------------------------------------
  // 2. Frontend on the simulated data
  // ---------------------------------------------------------------
  const SIM = sim.simData;
  const NOW = Date.parse("2027-01-10T21:00:00Z");
  const archive = JSON.parse(fs.readFileSync(path.join(SIM, "archive.json"), "utf8"));
  const G2 = archive.games.find(g => g.id === 990002);
  const GAMES_JSON = JSON.stringify({ updatedAt: new Date(NOW).toISOString(), games: [G2] });
  const SIM_FILE = /\/data\/(archive\.json|referee-stats\.json|standings(?:-index|-\d{4})?\.json|match-reports\/9900\d\d\.json)(\?|$)/;

  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];

  async function open(file, width = 1440) {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 1000 });
    await page.emulateTimezone("Atlantic/Reykjavik");
    page.on("pageerror", e => errors.push(e.message));
    await page.evaluateOnNewDocument(start => {
      const RealDate = Date;
      const shift = start - RealDate.now();
      class FakeDate extends RealDate {
        constructor(...args) { if (args.length === 0) super(RealDate.now() + shift); else super(...args); }
        static now() { return RealDate.now() + shift; }
      }
      window.Date = FakeDate;
    }, NOW);
    await page.setRequestInterception(true);
    page.on("request", r => {
      const url = r.url();
      if (url.includes("cloudflareinsights")) return r.abort();
      if (url.includes("/data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: GAMES_JSON });
      const m = url.match(SIM_FILE);
      if (m) {
        const file = path.join(SIM, m[1]);
        if (!fs.existsSync(file)) return r.respond({ status: 404, body: "" });
        return r.respond({ status: 200, contentType: "application/json", body: r.method() === "HEAD" ? "" : fs.readFileSync(file) });
      }
      r.continue();
    });
    await page.goto(PREVIEW + file, { waitUntil: "networkidle0" });
    await sleep(600);
    return page;
  }

  try {
    // --- Leikir: the B-group match on 10 Jan 2027 ---
    const home = await open("index.html");
    const card = await home.evaluate(() => [...document.querySelectorAll("#games-container .fixture-card")].map(c => ({
      competition: c.querySelector(".standings-trigger-text")?.textContent.trim(),
      group: c.closest(".competition-group")?.dataset.competition,
    })));
    check("Leikir: the misnamed B-group match shows as 'Reykjavíkurmót karla – B riðill'",
      card.length === 1 && card[0].competition === "Reykjavíkurmót karla – B riðill", short(card));
    check("Leikir: no year in the competition name", card.every(c => !/20\d\d/.test(c.competition || "") && !/20\d\d/.test(c.group || "")), short(card));

    // Card → its standings table, in season 2027
    await home.evaluate(() => document.querySelector("#games-container .standings-trigger").click());
    await sleep(1200);
    const st = await home.evaluate(() => ({
      title: document.querySelector("#st-title")?.textContent.trim(),
      season: document.querySelector(".st-season.is-active")?.dataset.stSeason,
      seasons: [...document.querySelectorAll(".st-season")].map(b => b.dataset.stSeason),
      groups: [...document.querySelectorAll(".st-competition-select optgroup, select optgroup")].map(g => [g.label, [...g.querySelectorAll("option")].map(o => o.textContent.trim())]),
      teams: [...document.querySelectorAll(".st-table tbody tr, .st-row")].map(r => r.textContent.replace(/\s+/g, " ").trim()).slice(0, 4),
    }));
    check("Stöðutöflur from the card: 'Reykjavíkurmót karla – B riðill' in season 2027",
      st.title === "Reykjavíkurmót karla – B riðill" && st.season === "2027", short(st));
    check("Stöðutöflur: 2027 and 2026 selectable", st.seasons.includes("2027") && st.seasons.includes("2026"), short(st.seasons));
    const karlar = (st.groups.find(([label]) => label === "Karlar") || [null, []])[1];
    check("Stöðutöflur 2027: both men's groups listed under Karlar",
      karlar.includes("Reykjavíkurmót karla – A riðill") && karlar.includes("Reykjavíkurmót karla – B riðill"), short(st.groups));
    const konur = (st.groups.find(([label]) => label === "Konur") || [null, []])[1];
    check("Stöðutöflur 2027: women's group under Konur", konur.includes("Reykjavíkurmót kvenna – A riðill"), short(st.groups));
    const grouping = await home.evaluate(() => ({
      lengjubikarMen: getStandingsGroupId("Lengjubikar karla - A deild Riðill 1"),
      lengjubikarWomen: getStandingsGroupId("Lengjubikar kvenna - A deild"),
      mjolkurbikar: getStandingsGroupId("Bikarkeppni KSÍ - Mjólkurbikar karla | Aðalkeppni"),
      rvk: splitStandingsKey("Reykjavíkurmót karla – A riðill", []),
      lengjubikar: splitStandingsKey("Lengjubikar karla - A deild Riðill 1", []),
      besta: splitStandingsKey("Besta deild karla - Efri hluti", ["Besta deild karla"]),
    }));
    check("Stöðutöflur: Lengjubikar groups under Karlar / Konur, Mjólkurbikar under Bikarkeppnir",
      grouping.lengjubikarMen === "men" && grouping.lengjubikarWomen === "women" && grouping.mjolkurbikar === "cups", short(grouping));
    check("Stöðutöflur: stages listed under their competition (Reykjavíkurmót karla › A riðill), Besta split unchanged",
      JSON.stringify([grouping.rvk, grouping.lengjubikar, grouping.besta]) === JSON.stringify([["Reykjavíkurmót karla", "A riðill"], ["Lengjubikar karla", "A deild Riðill 1"], ["Besta deild karla", "Efri hluti"]]), short(grouping));
    await home.close();

    const view = await open("index.html#stodutoflur");
    await sleep(800);
    const stView = await view.evaluate(() => ({
      season: document.querySelector(".st-season.is-active")?.dataset.stSeason,
      title: document.querySelector("#st-title")?.textContent.trim(),
    }));
    check("Stöðutöflur menu opens on 2026 (current season), Besta deild karla", stView.season === "2026" && stView.title === "Besta deild karla", short(stView));
    await view.close();

    // --- Profile ---
    const profile = await open("index.html#profill=" + encodeURIComponent("Hreinn Magnússon"));
    await sleep(800);
    const comps = () => [...document.querySelectorAll(".rp-comp-name")].map(e => [e.textContent.trim(), e.closest("*:has(.rp-comp-count)")?.querySelector(".rp-comp-count")?.textContent.trim()]);
    const p1 = await profile.evaluate(new Function(`return {
      seasons: [...document.querySelectorAll(".rp-season[data-profile-season]")].map(b => b.dataset.profileSeason),
      active: document.querySelector(".rp-season.is-active")?.dataset.profileSeason,
      comps: (${comps.toString()})(),
    };`));
    check("profile: 2027 selectable, 2026 selected by default", p1.seasons.includes("2027") && p1.active === "2026", short(p1));
    check("profile 2026: no Reykjavíkurmót (the December match is not in 2026)", !p1.comps.some(([n]) => /Reykjavíkurmót/.test(n)), short(p1.comps));
    await profile.evaluate(() => document.querySelector('.rp-season[data-profile-season="2027"]').click());
    await sleep(800);
    const p2 = await profile.evaluate(new Function(`return { active: document.querySelector(".rp-season.is-active")?.dataset.profileSeason, comps: (${comps.toString()})() };`));
    // Reykjavíkurmót is listed but not counted (policy 2026-12-19): no Keppnir row
    check("profile 2027: Lengjubikar A and B deild combined as 'Lengjubikar karla' (2), 'Lengjubikar kvenna' (1), no Reykjavíkurmót row",
      p2.active === "2027" && JSON.stringify(p2.comps) === JSON.stringify([["Lengjubikar karla", "2"], ["Lengjubikar kvenna", "1"]]), short(p2));
    check("profile 2027: no group or year in the competition names", p2.comps.every(([n]) => !/riðil|20\d\d/.test(n)), short(p2.comps));
    await profile.close();

    // --- Tölfræði ---
    const stats = await open("referee-stats.html");
    const s1 = await stats.evaluate(() => ({
      year: document.querySelector("#statsYearSelect")?.value,
      years: [...document.querySelectorAll("#statsYearSelect option")].map(o => o.value),
      rail: [...document.querySelectorAll(".stats-rail-item[data-v3-league]")].map(b => b.dataset.v3League),
    }));
    check("Tölfræði: default season 2026, 2027 selectable", s1.year === "2026" && s1.years.includes("2027"), short(s1));
    check("Tölfræði 2026: no Reykjavíkurmót in the rail", !s1.rail.some(n => /Reykjavíkurmót/.test(n)), short(s1.rail));
    await stats.evaluate(() => { const s = document.querySelector("#statsYearSelect"); s.value = "2027"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await sleep(1000);
    const s2 = await stats.evaluate(() => [...document.querySelectorAll(".stats-rail-group")].map(g => [
      g.querySelector(".stats-rail-group-title")?.textContent.trim(),
      [...g.querySelectorAll(".stats-rail-item")].map(b => `${b.dataset.v3League}:${b.querySelector(".stats-rail-count")?.textContent.trim() || ""}`),
    ]));
    check("Tölfræði 2027: 'Lengjubikar karla' (2 matches) under Karlar, 'Lengjubikar kvenna' (1) under Konur, no Reykjavíkurmót",
      JSON.stringify(s2) === JSON.stringify([["Karlar", ["Lengjubikar karla:2"]], ["Konur", ["Lengjubikar kvenna:1"]]]), short(s2));
    await stats.evaluate(() => document.querySelector('.stats-rail-item[data-v3-league="Lengjubikar karla"]').click());
    await sleep(800);
    const table = await stats.evaluate(() => [...document.querySelectorAll(".stats-row")].map(r => r.textContent.replace(/\s+/g, " ").trim()).slice(0, 3));
    check("Tölfræði 2027 Lengjubikar karla: Hreinn Magnússon listed", table.some(t => t.includes("Hreinn Magnússon")), short(table));

    // Parity: js/competitions.js and ksi_competitions.py give the same answers
    const js = await stats.evaluate(parity => ({
      names: parity.names.map(({ name, gender }) => ({ display: reykjavikurmotDisplayName(name, gender) ?? name, family: competitionFamilyName(name, gender) ?? null })),
      seasons: parity.seasons.map(({ game }) => gameSeason(game)),
    }), sim.parity);
    const pyNames = sim.parity.names.map(({ display, family }) => ({ display, family }));
    check("parity: competition display names and families, JS = Python", JSON.stringify(js.names) === JSON.stringify(pyNames), short({ js: js.names, py: pyNames }));
    check("parity: season of a record, JS = Python", JSON.stringify(js.seasons) === JSON.stringify(sim.parity.seasons.map(s => s.season)), short({ js: js.seasons, py: sim.parity.seasons }));
    await stats.close();

    // --- Search: the 2027 season section ---
    const search = await open("index.html");
    await search.click("#search-input");
    await search.type("#search-input", "Hreinn Magnússon", { delay: 5 });
    await sleep(1800);
    const years = await search.evaluate(() => [...document.querySelectorAll("[data-search-year-toggle]")].map(e => ({
      year: e.dataset.searchYearToggle, count: e.querySelector(".search-year-count")?.textContent.trim(), open: e.getAttribute("aria-expanded"),
    })));
    check("search: Hreinn's matches start with a 2027 section of 6 – every match listed, Reykjavíkurmót included (4 as referee, 2 as assistant), open",
      years[0] && years[0].year === "2027" && years[0].count === "6" && years[0].open === "true", short(years));
    check("search: 2026 section follows", years[1] && years[1].year === "2026", short(years));
    await search.close();

    check("no page errors", errors.length === 0, errors.join(" | "));
  } finally {
    await browser.close();
    finish(work);
  }
})().catch(error => { console.error(error); process.exit(1); });

function finish(work) {
  fs.rmSync(work, { recursive: true, force: true });
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
