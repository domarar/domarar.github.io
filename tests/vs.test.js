// Upcoming-match suite: production parity for match-card states and the
// VS card (team form, previous meetings, previous-match card), on the
// sample week from sample-week.js – played and upcoming matches with
// complete, partial and unassigned referee teams.
//
// Production (baseline) and the preview get the same games.json and the
// same archive, so everything the VS card computes must be identical.
// Run via `npm test` (see README.md); needs the preview + baseline servers.
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, BASELINE, CHROME_PATH, DATA_DIR } = require("./config");
const { sampleWeek } = require("./sample-week");

const SAMPLE = JSON.stringify(sampleWeek(path.join(DATA_DIR, "archive.json")));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const short = v => { const s = JSON.stringify(v); return s.length > 160 ? s.slice(0, 157) + "…" : s; };

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];

  async function open(base, viewport) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(`${base}: ${e.message}`));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: SAMPLE });
      r.continue();
    });
    await page.goto(base + "index.html", { waitUntil: "networkidle0" });
    await sleep(400);
    return page;
  }

  const selectDay = async (page, tab) => {
    await page.bringToFront();
    await page.evaluate(i => document.querySelectorAll(".date-tab")[i].click(), tab);
    await sleep(300);
  };

  // What a day's cards show (placeholder wording differs by design, see core suite)
  const cardStates = page => page.evaluate(() => [...document.querySelectorAll("#games-container .fixture-card")].map(c => ({
    teams: [...c.querySelectorAll(".team-name")].map(e => e.textContent.trim()).join(" – "),
    score: c.querySelector(".versus.score")?.textContent.replace(/\s+/g, " ").trim().replace(/Leikskýrsla.*/, "").trim() || null,
    vs: !!c.querySelector(".vs-button"),
    report: !!c.querySelector(".match-report-button"),
    officials: [...c.querySelectorAll(".official-name")].map(e => e.textContent.trim())
      .filter(t => !/^(Nöfn dómara eru birt|Engar upplýsingar um dómara)/.test(t)),
  })));

  // Everything the VS card shows, in order
  const vsContent = page => page.evaluate(() => {
    const o = document.querySelector(".vs-card-overlay");
    if (!o) return null;
    const text = e => e?.textContent.replace(/\s+/g, " ").trim() || "";
    return {
      header: [...o.querySelectorAll(".vs-card-team strong")].map(text),
      form: [...o.querySelectorAll(".vs-card-form-team")].map(t => ({
        team: text(t.querySelector(".vs-card-form-name")),
        dots: [...t.querySelectorAll(".vs-form-point")].map(p => ({
          result: [...p.querySelector(".vs-form-dot").classList].filter(c => c !== "vs-form-dot").join(" "),
          id: p.querySelector(".vs-form-dot").dataset.matchId,
          date: text(p.querySelector(".vs-form-date")),
          tip: p.dataset.tooltip,
        })),
      })),
      h2h: [...o.querySelectorAll(".vs-card-h2h-match")].map(m => ({ id: m.dataset.matchId, text: text(m) })),
      note: text(o.querySelector(".vs-card-h2h-note")),
    };
  });

  const previousContent = async page => {
    // wait for the match events to load (or fail) – both sides fetch the same report
    for (let i = 0; i < 30; i++) {
      const loading = await page.evaluate(() => /Sæki atvik/.test(document.querySelector(".previous-match-events-list")?.textContent || ""));
      if (!loading) break;
      await sleep(150);
    }
    return page.evaluate(() => {
      const o = document.querySelector(".previous-match-overlay");
      if (!o) return null;
      const text = s => o.querySelector(s)?.textContent.replace(/\s+/g, " ").trim() || "";
      return {
        competition: text(".previous-match-competition"),
        date: text(".previous-match-date"),
        teams: [...o.querySelectorAll(".previous-match-team strong")].map(e => e.textContent.trim()),
        score: text(".previous-match-score"),
        venue: text(".previous-match-venue"),
        officials: o.querySelectorAll(".previous-match-official-row").length,
        events: text(".previous-match-events-list").slice(0, 400),
      };
    });
  };

  for (const [label, viewport] of Object.entries(VIEWPORTS)) {
    const base = await open(BASELINE, viewport);
    const prev = await open(PREVIEW, viewport);

    // ---------- card states, every day: played vs upcoming, referee teams ----------
    for (const tab of [0, 1, 2, 3, 4]) {
      await selectDay(base, tab); await selectDay(prev, tab);
      const a = await cardStates(base), b = await cardStates(prev);
      const played = b.filter(c => c.score).length, upcoming = b.filter(c => c.vs).length;
      check(`${label} day ${tab - 2}: cards, scores, VS buttons, reports and officials match production`,
        a.length > 0 && same(a, b), `${b.length} cards: ${played} played, ${upcoming} upcoming`);
    }

    // the sample covers every state
    await selectDay(prev, 2);
    const today = await cardStates(prev);
    check(`${label}: today mixes played and upcoming matches`, today.some(c => c.score) && today.some(c => c.vs));
    check(`${label}: played cards have a score and no VS button; upcoming cards a VS button and no score`,
      today.every(c => (c.score && !c.vs) || (!c.score && c.vs)));

    await selectDay(prev, 3);
    const teams = await prev.evaluate(() => [...document.querySelectorAll("#games-container .fixture-card")].map(c => ({
      n: Number(c.dataset.officials),
      rows: c.querySelectorAll(".official-row:not(.official-row-pending)").length,
      pending: c.querySelector(".official-pending-title")?.textContent.trim() || "",
    })));
    check(`${label}: complete, partial and unassigned referee teams on the sample day`,
      teams.some(t => t.n >= 4) && teams.some(t => t.n > 0 && t.n < 3) && teams.some(t => t.n === 0), short(teams.map(t => t.n)));
    check(`${label}: partial teams list exactly the published officials`, teams.filter(t => t.n > 0).every(t => t.rows === t.n));
    check(`${label}: unassigned upcoming team says it is not published yet`, teams.filter(t => t.n === 0).every(t => t.pending === "Dómarateymi ekki birt"), short(teams.filter(t => t.n === 0)));
    await selectDay(prev, 1);
    const pastPending = await prev.evaluate(() => [...document.querySelectorAll("#games-container .official-pending-title")].map(e => e.textContent.trim()));
    check(`${label}: past match without a team says none was recorded`, pastPending.length > 0 && pastPending.every(t => t === "Dómarateymi ekki skráð"), pastPending.join(", "));

    // ---------- VS card on every upcoming match (today + tomorrow) ----------
    let withMeetings = null, withForm = null, compared = 0, mismatches = [];
    for (const tab of [2, 3]) {
      await selectDay(base, tab); await selectDay(prev, tab);
      const count = await prev.$$eval("#games-container .vs-button", e => e.length);
      for (let i = 0; i < count; i++) {
        const contents = [];
        for (const page of [base, prev]) {
          await page.bringToFront();
          await page.evaluate(n => { const b = document.querySelectorAll("#games-container .vs-button")[n]; b.scrollIntoView({ block: "center" }); b.click(); }, i);
          for (let t = 0; t < 40 && !(await page.$(".vs-card-overlay")); t++) await sleep(100);
          contents.push(await vsContent(page));
          await page.evaluate(() => document.querySelector(".vs-card-close")?.click());
          await sleep(150);
        }
        compared++;
        const [a, b] = contents;
        if (!b || !same(a, b)) mismatches.push(`${tab - 2}/${i}: ${short(b?.header)}`);
        if (b?.h2h.length && withMeetings === null) withMeetings = { tab, i };
        if (b?.form.some(f => f.dots.some(d => d.id)) && withForm === null) withForm = { tab, i };
      }
    }
    check(`${label}: VS card – team form and previous meetings match production for every upcoming match`,
      compared > 0 && mismatches.length === 0, `${compared} matches${mismatches.length ? "; differ: " + mismatches.join(", ") : ""}`);
    check(`${label}: sample includes matches with previous meetings and recent form`, withMeetings !== null && withForm !== null);

    // ---------- previous meeting → previous-match card, then back ----------
    if (withMeetings) {
      const prevCards = [];
      for (const page of [base, prev]) {
        await selectDay(page, withMeetings.tab);
        await page.evaluate(n => document.querySelectorAll("#games-container .vs-button")[n].click(), withMeetings.i);
        for (let t = 0; t < 40 && !(await page.$(".vs-card-h2h-match")); t++) await sleep(100);
        await page.evaluate(() => document.querySelector(".vs-card-h2h-match").click());
        for (let t = 0; t < 40 && !(await page.$(".previous-match-overlay")); t++) await sleep(100);
        const content = await previousContent(page);
        await page.evaluate(() => document.querySelector(".previous-match-close")?.click());
        await sleep(300);
        const after = await page.evaluate(() => ({ previous: !!document.querySelector(".previous-match-overlay"), vs: !!document.querySelector(".vs-card-overlay") }));
        prevCards.push({ content, after });
      }
      const [a, b] = prevCards;
      check(`${label}: previous meeting opens the previous-match card (teams, score, officials, events) as in production`,
        b.content && b.content.teams.length === 2 && same(a.content, b.content), short(b.content));
      check(`${label}: closing the previous-match card returns to the VS card as in production`, same(a.after, b.after), short(b.after));
    }

    // ---------- recent form dot → previous-match card ----------
    if (withForm) {
      const formCards = [];
      for (const page of [base, prev]) {
        await page.bringToFront();
        await page.evaluate(() => typeof closeVsCard === "function" && closeVsCard());
        await page.evaluate(() => document.querySelectorAll(".previous-match-overlay").forEach(e => e.remove()));
        await selectDay(page, withForm.tab);
        await page.evaluate(n => document.querySelectorAll("#games-container .vs-button")[n].click(), withForm.i);
        for (let t = 0; t < 40 && !(await page.$(".vs-form-dot[data-match-id]:not([data-match-id=''])")); t++) await sleep(100);
        await page.evaluate(() => document.querySelector(".vs-form-dot[data-match-id]:not([data-match-id=''])").click());
        for (let t = 0; t < 40 && !(await page.$(".previous-match-overlay")); t++) await sleep(100);
        formCards.push(await previousContent(page));
        await page.evaluate(() => document.querySelector(".previous-match-close")?.click());
        await sleep(200);
      }
      check(`${label}: recent-form result opens that match's card as in production`, formCards[1] && same(formCards[0], formCards[1]), short(formCards[1]));
    }

    // ---------- "Samanburður →" replaces VS (centred between the teams) ----------
    // It is the .vs-button itself, so every VS-card parity check above
    // already opens the comparison through it.
    {
      await prev.evaluate(() => typeof closeVsCard === "function" && closeVsCard());
      const placement = [];
      for (const tab of [0, 1, 2, 3, 4]) {
        await selectDay(prev, tab);
        placement.push(...await prev.evaluate(() => [...document.querySelectorAll("#games-container .fixture-card")].map(c => {
          const buttons = c.querySelectorAll(".vs-button"), versus = c.querySelector(".versus");
          if (versus.classList.contains("score")) return { played: true, ok: buttons.length === 0 && !c.querySelector(".vs-compare-button") };
          const b = buttons[0];
          if (buttons.length !== 1 || !b.classList.contains("vs-compare-button")) return { played: false, ok: false, why: `${buttons.length} buttons` };
          const r = e => e.getBoundingClientRect();
          const rb = r(b), rh = r(c.querySelector(".team-home")), ra = r(c.querySelector(".team-away"));
          const hCentred = Math.abs((rb.left + rb.right) / 2 - (rh.right + ra.left) / 2) <= 1;
          const vCentred = Math.abs((rb.top + rb.bottom) / 2 - (rh.top + rh.bottom) / 2) <= 1;
          const text = versus.textContent.replace(/\s+/g, " ").trim();
          const named = text === "Samanburður" && (b.getAttribute("aria-label") || "").includes(" gegn ");
          return { played: false, ok: hCentred && vCentred && named, why: `h ${hCentred}, v ${vCentred}, text "${text}"` };
        })));
      }
      const upcoming = placement.filter(p => !p.played), played = placement.filter(p => p.played);
      check(`${label}: upcoming matches show only "Samanburður →" (no VS), centred between the teams`,
        upcoming.length > 0 && upcoming.every(p => p.ok), `${upcoming.length} upcoming; ${upcoming.filter(p => !p.ok).map(p => p.why).join("; ")}`);
      check(`${label}: played matches have no comparison button`, played.length > 0 && played.every(p => p.ok), `${played.length} played`);

      // kickoff time is white on every card, upcoming or played
      const timeColours = await prev.evaluate(() => [...new Set([...document.querySelectorAll("#games-container .fixture-time")].map(e => getComputedStyle(e).color))]);
      check(`${label}: kickoff time is white for upcoming and played matches`, timeColours.length === 1 && timeColours[0] === "rgb(243, 245, 246)", timeColours.join(", "));

      // same pill as Leikskýrsla
      await selectDay(prev, 2);
      const style = await prev.evaluate(() => {
        const props = ["backgroundColor", "color", "fontSize", "fontWeight", "height", "borderRadius", "paddingLeft", "paddingRight", "borderTopWidth"];
        const a = document.querySelector("#games-container .vs-compare-button"), b = document.querySelector("#games-container .match-report-button");
        if (!a || !b) return ["missing"];
        return props.filter(k => getComputedStyle(a)[k] !== getComputedStyle(b)[k]).map(k => `${k} ${getComputedStyle(a)[k]}≠${getComputedStyle(b)[k]}`);
      });
      check(`${label}: "Samanburður" uses exactly the Leikskýrsla style`, style.length === 0, style.join(", "));
    }

    // ---------- closing the VS card: × button, backdrop, Escape ----------
    const closing = [];
    for (const page of [base, prev]) {
      await page.bringToFront();
      await page.evaluate(() => typeof closeVsCard === "function" && closeVsCard());
      await selectDay(page, 3);
      const openVs = async () => { await page.evaluate(() => document.querySelector("#games-container .vs-button").click()); for (let t = 0; t < 40 && !(await page.$(".vs-card-overlay")); t++) await sleep(100); };
      const state = () => page.evaluate(() => ({ open: !!document.querySelector(".vs-card-overlay"), bodyClass: document.body.classList.contains("vs-card-open") }));
      await openVs(); const opened = await state();
      await page.evaluate(() => document.querySelector(".vs-card-close").click()); await sleep(200); const byButton = await state();
      await openVs(); await page.evaluate(() => document.querySelector(".vs-card-overlay").dispatchEvent(new MouseEvent("click", { bubbles: true }))); await sleep(200); const byBackdrop = await state();
      await openVs(); await page.keyboard.press("Escape"); await sleep(200); const byEscape = await state();
      await page.evaluate(() => typeof closeVsCard === "function" && closeVsCard());
      closing.push({ opened, byButton, byBackdrop, byEscape });
    }
    check(`${label}: VS card opens and closes (×, backdrop, Escape) as in production`,
      closing[1].opened.open && !closing[1].byButton.open && !closing[1].byBackdrop.open && same(closing[0], closing[1]), short(closing[1]));

    // ---------- phone: the VS card fits and the day bar steps aside ----------
    if (label === "mobile") {
      await selectDay(prev, 3);
      await prev.tap("#games-container .vs-button");
      for (let t = 0; t < 40 && !(await prev.$(".vs-card-overlay")); t++) await sleep(100);
      const fit = await prev.evaluate(() => {
        const card = document.querySelector(".vs-card").getBoundingClientRect();
        return { left: Math.round(card.left), right: Math.round(card.right), vw: innerWidth,
          overflow: document.documentElement.scrollWidth - innerWidth,
          dock: getComputedStyle(document.querySelector(".date-tabs")).visibility };
      });
      check("mobile: VS card fits the screen and the day bar steps aside", fit.left >= 0 && fit.right <= fit.vw && fit.overflow <= 0 && fit.dock === "hidden", short(fit));
      await prev.evaluate(() => closeVsCard());
    }

    await base.close(); await prev.close();
  }

  check("no page errors", errors.length === 0, errors.join("; "));
  await browser.close();

  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
