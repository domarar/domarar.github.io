// Hverjir dæma hvar? – comparison bars and expandable referee rows
//
//   ranks – standard competition ranking (1, 1, 3, 4, 4, 6) in every
//           season, competition and role, desktop and mobile: equal match
//           counts share a rank, the next rank skips the tied places, the
//           list keeps its order within a tie; every joint leader has the
//           accent (3.3: KSÍ blue) number 1 and the accent bar
//   bars  – every season, competition and role (Allar keppnir included):
//           8px with rounded ends; each bar's length is its match count
//           over the highest count in the list; every referee tied for
//           the highest count carries the full accent, the others a
//           lighter tint of it (3.3) on a neutral grey track; the counts
//           shown equal referee-stats.json
//   rows  – desktop and mobile: several rows open at once, each opens and
//           closes on its own, the open rows survive a reload (URL), and
//           changing role, competition or season closes them all
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, CHROME_PATH, DATA_DIR } = require("./config");

const STATS = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "referee-stats.json"), "utf8"));
const DESKTOP = { width: 1440, height: 1000 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const ROLES = ["referees", "assistants", "fourthOfficials", "topTen"];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 300000 });
  const errors = [];
  async function open(viewport, query = "") {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(PREVIEW + "referee-stats.html" + query, { waitUntil: "networkidle0" });
    await page.waitForSelector("#statsRanking .stats-row", { timeout: 30000 });
    return page;
  }

  // ================= 1. ranks and bars, every view =================
  for (const [vpLabel, vp] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const desktop = vpLabel === "desktop";
    const page = await open(vp);
    const probe = v => page.evaluate(v => {
      const probe = document.createElement("i"); probe.style.background = v.startsWith("--") ? `var(${v})` : v; document.body.append(probe);
      const c = getComputedStyle(probe).backgroundColor; probe.remove(); return c;
    }, v);
    const accent = await probe("--v3-accent");
    // 3.3: the number 1 badge is the solid accent (white text on it)
    const accentSolid = await probe("--v3-accent-solid");
    const readView = () => page.evaluate(() => [...document.querySelectorAll("#statsRanking .stats-row")].map(row => {
      const track = row.querySelector(".stats-appearance-bar"), fill = track.querySelector("i");
      const t = track.getBoundingClientRect(), f = fill.getBoundingClientRect();
      const ts = getComputedStyle(track), fs = getComputedStyle(fill);
      return {
        name: row.querySelector(".stats-name").textContent.trim(), count: Number(row.querySelector(".stats-games strong").textContent),
        rank: Number(row.querySelector(".stats-rank").textContent), rowLeader: row.classList.contains("is-leader"),
        rankBg: getComputedStyle(row.querySelector(".stats-rank")).backgroundColor,
        leader: track.classList.contains("is-leader"), color: fs.backgroundColor,
        trackW: t.width, fillW: f.width, trackH: t.height, fillH: f.height,
        trackR: parseFloat(ts.borderTopLeftRadius), fillR: parseFloat(fs.borderTopLeftRadius)
      };
    }));
    const views = [], bad = { leader: [], scale: [], shape: [], data: [], rank: [], order: [] };
    let tiedViews = 0, midTies = 0, greys = new Set();
    for (const year of Object.keys(STATS.seasons)) {
      const leagues = [...STATS.seasons[year].map(l => l.name), "__all_competitions__"];
      for (const league of leagues) {
        for (const role of ROLES) {
          await page.evaluate((y, l, r) => {
            const years = document.getElementById("statsYearSelect");
            if (years.value !== y) { years.value = y; years.dispatchEvent(new Event("change")); }
            const sel = document.getElementById("statsLeagueSelect");
            if (sel.value !== l) { sel.value = l; sel.dispatchEvent(new Event("change")); }
            document.querySelector(`#statsRoleTabs [data-role="${r}"]`)?.click();
          }, year, league, role);
          if (league === "__all_competitions__") await page.waitForFunction(() => !document.querySelector("#statsRanking .stats-empty") || /Engar/.test(document.querySelector("#statsRanking .stats-empty").textContent), { timeout: 30000 });
          const rows = await readView();
          if (!rows.length) continue;
          const where = `${year} ${league === "__all_competitions__" ? "Allar keppnir" : league} ${role}`;
          views.push(where);
          const max = Math.max(...rows.map(r => r.count));
          const leaders = rows.filter(r => r.count === max);
          if (leaders.length > 1) tiedViews++;
          // Competition ranking from the counts shown (independent of the page)
          const want = rows.map(r => 1 + rows.filter(o => o.count > r.count).length);
          if (rows.map(r => r.rank).join() !== want.join()) bad.rank.push(`${where}: ${rows.map(r => r.rank).join(",")} ≠ ${want.join(",")}`);
          if (rows.some((r, i) => i && r.count > rows[i - 1].count)) bad.order.push(where);
          if (new Set(want.slice(1)).size < want.length - 1 - (leaders.length - 1)) midTies++;
          for (const r of rows) {
            const isTop = r.count === max;
            if (r.rowLeader !== isTop || (isTop ? r.rankBg !== accentSolid : r.rankBg === accentSolid)) bad.leader.push(`${where} ${r.name} rank ${r.rank} number ${r.rankBg}`);
            if (!desktop) continue;
            if (r.leader !== isTop || (isTop ? r.color !== accent : r.color === accent)) bad.leader.push(`${where} ${r.name} ${r.count}/${max} leader=${r.leader} ${r.color}`);
            if (!isTop) greys.add(r.color);
            if (Math.abs(r.fillW - r.trackW * r.count / max) > 1) bad.scale.push(`${where} ${r.name} ${r.fillW.toFixed(1)} ≠ ${(r.trackW * r.count / max).toFixed(1)}`);
            if (r.trackH !== 8 || r.fillH !== 8 || r.trackR < 4 || r.fillR < 4) bad.shape.push(`${where} ${short({ h: [r.trackH, r.fillH], r: [r.trackR, r.fillR] })}`);
          }
          // Counts shown = the statistics file (one competition, a single role)
          if (league !== "__all_competitions__" && role !== "topTen") {
            const want = STATS.seasons[year].find(l => l.name === league)[role].map(p => `${p.name}:${p.appearances}`);
            const got = rows.map(r => `${r.name}:${r.count}`);
            if (got.join("|") !== want.join("|")) bad.data.push(`${where}`);
          }
        }
      }
    }
    check(`${vpLabel}: ranks follow standard competition ranking (1, 1, 3 …) in every season, competition and role`, bad.rank.length === 0 && tiedViews > 0 && midTies > 0, bad.rank.slice(0, 3).join(" | ") || `${views.length} views, ${tiedViews} tied at first place, ${midTies} with ties further down`);
    check(`${vpLabel}: list order kept (most matches first; the existing order within a tie)`, bad.order.length === 0 && bad.data.length === 0, bad.order.concat(bad.data).slice(0, 3).join(" | ") || "all views");
    check(`${vpLabel}: every joint leader has the accent (KSÍ blue) number 1${desktop ? " and the accent bar" : ""}, nobody else`, bad.leader.length === 0, bad.leader.slice(0, 3).join(" | ") || `${views.length} views`);
    if (desktop) {
      check("bars: length = matches / highest count in the list (proportional scaling kept)", bad.scale.length === 0, bad.scale.slice(0, 3).join(" | ") || `${views.length} views`);
      check("bars: 8px high with rounded ends", bad.shape.length === 0, bad.shape.slice(0, 3).join(" | "));
      // 3.3 polish: the other bars a lighter tint of the same blue (were a
      // 0.42 white grey), on the neutral grey track
      const tint = await probe("rgb(var(--v3-accent-rgb) / 0.55)");
      check("bars: the other bars use one lighter tint of the accent blue (55 %), distinct from the leaders' full accent", greys.size === 1 && [...greys][0] === tint && tint !== accent && /0\.55\)$/.test(tint), short([...greys, tint]));
      check("statistics unchanged: names and match counts equal referee-stats.json in every competition and role", bad.data.length === 0, bad.data.slice(0, 3).join(" | ") || "all views");
    }

    // Synthetic table: counts 9, 9, 7, 6, 6, 4 → ranks 1, 1, 3, 4, 4, 6
    const synthetic = await page.evaluate(() => {
      const years = document.getElementById("statsYearSelect");
      const lg = state.data.seasons[years.value].find(l => l.referees.length >= 6);
      const backup = lg.referees.map(r => r.appearances);
      [9, 9, 7, 6, 6, 4].forEach((n, i) => { lg.referees[i].appearances = n; });
      lg.referees.slice(6).forEach(r => { r.appearances = Math.min(r.appearances, 3); });
      const sel = document.getElementById("statsLeagueSelect"); sel.value = lg.name; sel.dispatchEvent(new Event("change"));
      document.querySelector('#statsRoleTabs [data-role="referees"]').click();
      const rows = [...document.querySelectorAll("#statsRanking .stats-row")].slice(0, 6).map(r => ({ rank: Number(r.querySelector(".stats-rank").textContent), leader: r.classList.contains("is-leader"), bar: r.querySelector(".stats-appearance-bar").classList.contains("is-leader"), name: r.querySelector(".stats-name").textContent.trim() }));
      const order = lg.referees.slice(0, 6).map(r => r.name);
      lg.referees.forEach((r, i) => { r.appearances = backup[i]; });
      return { rows, order };
    });
    check(`${vpLabel}: synthetic table 9, 9, 7, 6, 6, 4 → ranks 1, 1, 3, 4, 4, 6; both leaders green; order within ties kept`,
      synthetic.rows.map(r => r.rank).join() === "1,1,3,4,4,6" && synthetic.rows.map(r => r.leader && r.bar).join() === "true,true,false,false,false,false" && synthetic.rows.map(r => r.name).join() === synthetic.order.join(),
      short(synthetic.rows.map(r => `${r.rank}${r.leader ? "*" : ""}`)));
    await page.close();
  }

  // ================= 2. expandable rows =================
  for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    let page = await open(viewport);
    const openRows = () => page.evaluate(() => [...document.querySelectorAll("#statsRanking .stats-row")].map((r, i) => ({ i, open: r.classList.contains("is-open"), expanded: r.querySelector(".stats-row-button").getAttribute("aria-expanded") === "true", detail: !!r.querySelector(".stats-detail"), name: r.querySelector(".stats-name").textContent.trim() })).filter(r => r.open || r.expanded || r.detail));
    const tapRow = async i => { await page.evaluate(i => document.querySelectorAll("#statsRanking .stats-row-button")[i].scrollIntoView({ block: "center" }), i); await page.evaluate(i => document.querySelectorAll("#statsRanking .stats-row-button")[i].click(), i); await sleep(120); };
    const consistent = rows => rows.every(r => r.open && r.expanded && r.detail);

    await tapRow(0); await tapRow(2); await tapRow(1);
    const three = await openRows();
    check(`${label}: three rows open at once (opening one keeps the others open)`, three.map(r => r.i).join() === "0,1,2" && consistent(three), short(three.map(r => r.i)));

    await tapRow(2);
    const two = await openRows();
    check(`${label}: closing one row leaves the others open`, two.map(r => r.i).join() === "0,1" && consistent(two), short(two.map(r => r.i)));
    await tapRow(0); await tapRow(0);
    const again = await openRows();
    check(`${label}: each row opens and closes on its own`, again.map(r => r.i).join() === "0,1" && consistent(again), short(again.map(r => r.i)));

    const url = await page.evaluate(() => new URLSearchParams(location.search).getAll("opinn"));
    check(`${label}: the open rows are kept in the URL`, url.length === 2 && url.includes(two[0].name) && url.includes(two[1].name), short(url));
    await page.reload({ waitUntil: "networkidle0" }); await page.waitForSelector("#statsRanking .stats-row.is-open");
    const restored = await openRows();
    check(`${label}: a reload (or back from a profile) reopens the same rows`, restored.map(r => r.name).sort().join() === url.slice().sort().join() && consistent(restored), short(restored.map(r => r.name)));

    // Role, competition and season changes close every row
    await page.evaluate(() => document.querySelector('#statsRoleTabs [data-role="assistants"]').click()); await sleep(150);
    const afterRole = await openRows();
    await tapRow(0); await tapRow(1);
    await page.evaluate(() => { const s = document.getElementById("statsLeagueSelect"); s.value = [...s.options].map(o => o.value).find(v => v !== s.value && v !== "__all_competitions__"); s.dispatchEvent(new Event("change")); }); await sleep(150);
    const afterLeague = await openRows();
    await tapRow(0); await tapRow(1);
    await page.evaluate(() => { const s = document.getElementById("statsYearSelect"); s.value = [...s.options].map(o => o.value).find(v => v !== s.value); s.dispatchEvent(new Event("change")); }); await sleep(150);
    const afterSeason = await openRows();
    const urlAfter = await page.evaluate(() => new URLSearchParams(location.search).getAll("opinn"));
    check(`${label}: changing role, competition or season closes every open row`, afterRole.length === 0 && afterLeague.length === 0 && afterSeason.length === 0 && urlAfter.length === 0, short({ afterRole: afterRole.length, afterLeague: afterLeague.length, afterSeason: afterSeason.length, urlAfter }));

    // Open rows keep their own content: actions and figures per referee
    await page.evaluate(() => document.querySelector('#statsRoleTabs [data-role="referees"]').click()); await sleep(150);
    await tapRow(0); await tapRow(1);
    const content = await page.evaluate(() => [...document.querySelectorAll("#statsRanking .stats-row.is-open")].map(r => ({ name: r.querySelector(".stats-name").textContent.trim(), profile: r.querySelector("[data-stats-profile]")?.getAttribute("href") || "", history: !!r.querySelector("[data-stats-history]") })));
    check(`${label}: each open row shows its own referee's Dómaraprófíll and Leikjasaga`, content.length === 2 && content.every(c => c.history && decodeURIComponent(c.profile.replace(/\+/g, " ")).includes(c.name)), short(content));
    await page.close();
  }

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
