// Referee qualification badges (Dómaraprófíll)
//
//   Bríet Bragadóttir: KSÍ – Milliríkjadómari and FIFA dómari, the same
//   two badges, logos, styling and position as Jóhann Ingi Jónsson's,
//   shown without a photograph (initials avatar). Every other person's
//   qualifications and profile information are unchanged from production
//   (the baseline server). Desktop and mobile.
//   Dómarar 3.3: Þórður Þorsteinsson Þórðarson on the Icelandic FIFA
//   referee list (approved status update, December 2026) – the same two
//   badges as Jóhann Ingi Jónsson, his photograph kept, the Landsdómari
//   badge gone; his entry is the only one that differs from production.
const puppeteer = require("puppeteer-core");
const { PREVIEW, BASELINE, CHROME_PATH } = require("./config");

const BRIET = "Bríet Bragadóttir";
const JOHANN = "Jóhann Ingi Jónsson";
const THORDUR = "Þórður Þorsteinsson Þórðarson";
const THORDUR_PHOTO = "images/referees/Þórður_Þorsteinsson_Þórðarson-logo.jpg";
const EMPTY_WEEK = JSON.stringify({ updatedAt: new Date().toISOString(), games: [] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new" });
  const errors = [];

  async function profile(name, viewport, base = PREVIEW) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: EMPTY_WEEK });
      r.continue();
    });
    await page.goto(base + "index.html#" + new URLSearchParams({ profill: name }), { waitUntil: "networkidle0" });
    await page.waitForFunction(n => document.querySelector(".rp-hero h1")?.textContent.trim() === n, { timeout: 45000 }, name);
    await sleep(300);
    const out = await page.evaluate(() => {
      const hero = document.querySelector(".rp-hero");
      const badges = document.querySelector(".rp-badges");
      const h1 = hero.querySelector("h1").getBoundingClientRect();
      return {
        chips: [...hero.querySelectorAll(".rp-chip")].map(c => ({
          text: c.textContent.replace(/\s+/g, " ").trim(),
          img: c.querySelector("img")?.getAttribute("src"),
          alt: c.querySelector("img")?.getAttribute("alt"),
          imgLoaded: !!c.querySelector("img")?.naturalWidth,
          style: (() => { const s = getComputedStyle(c); return [s.fontSize, s.fontWeight, s.color, s.backgroundColor, s.borderRadius, s.height, s.padding].join("|"); })(),
        })),
        parent: badges?.parentElement.className,
        belowName: badges ? Math.round(badges.getBoundingClientRect().top - h1.bottom) : null,
        photo: !!hero.querySelector(".rp-photo-img"),
        initials: hero.querySelector(".rp-photo-initials")?.textContent.trim() || null,
      };
    });
    await page.close();
    return out;
  }

  const DESKTOP = { width: 1440, height: 900 };
  const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

  for (const [label, vp] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    const b = await profile(BRIET, vp), j = await profile(JOHANN, vp);
    check(`${label}: ${BRIET} shows KSÍ – Milliríkjadómari and FIFA dómari`, same(b.chips.map(c => c.text), ["Milliríkjadómari", "FIFA dómari"]) && same(b.chips.map(c => c.img), ["images/badges/ksi.png", "images/badges/fifa.png"]) && b.chips.every(c => c.imgLoaded), short(b.chips.map(c => [c.text, c.img, c.imgLoaded])));
    check(`${label}: the same badges, logos, styling and position as ${JOHANN}'s`, same(b.chips, j.chips) && b.parent === j.parent && b.belowName === j.belowName, short({ b: b.belowName, j: j.belowName }));
    check(`${label}: shown without a photograph (initials avatar)`, !b.photo && b.initials === "BB" && j.photo, short({ photo: b.photo, initials: b.initials }));
    const t = await profile(THORDUR, vp);
    check(`${label}: ${THORDUR} shows KSÍ – Milliríkjadómari and FIFA dómari (no Landsdómari), logos loaded`, same(t.chips.map(c => c.text), ["Milliríkjadómari", "FIFA dómari"]) && same(t.chips.map(c => c.img), ["images/badges/ksi.png", "images/badges/fifa.png"]) && t.chips.every(c => c.imgLoaded), short(t.chips.map(c => [c.text, c.img, c.imgLoaded])));
    check(`${label}: ${THORDUR}'s badges identical to ${JOHANN}'s in logos, styling and position; his photograph kept`, same(t.chips, j.chips) && t.parent === j.parent && t.belowName === j.belowName && t.photo, short({ t: t.belowName, j: j.belowName, photo: t.photo }));
  }

  // Everyone else's qualifications and profile information unchanged
  const listOf = async base => {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", r => r.url().includes("cloudflareinsights") ? r.abort() : r.continue());
    await page.goto(base + "index.html", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => typeof refereeProfiles !== "undefined");
    const list = await page.evaluate(() => JSON.parse(JSON.stringify(refereeProfiles)));
    await page.close();
    return list;
  };
  const now = await listOf(PREVIEW), was = await listOf(BASELINE);
  const added = Object.keys(now).filter(k => !(k in was));
  // the one approved change from production: Þórður's FIFA status
  const changed = Object.keys(was).filter(k => k !== THORDUR && !same(now[k], was[k]));
  check("only Bríet Bragadóttir is added; every other entry (photo, classification, FIFA status) unchanged", (same(added, [BRIET]) || same(added, [])) /* [] once the baseline is 3.2.2 or later */ && changed.length === 0 && same(now[BRIET], { category: "Milliríkjadómari", fifaRole: "referee" }), short({ added, changed, briet: now[BRIET] }));
  check(`${THORDUR}: Landsdómari → Milliríkjadómari with FIFA dómari, the same photograph – nothing else in his entry`,
    same(was[THORDUR], { category: "Landsdómari", image: THORDUR_PHOTO }) && same(now[THORDUR], { image: THORDUR_PHOTO, category: "Milliríkjadómari", fifaRole: "referee" }), short({ was: was[THORDUR], now: now[THORDUR] }));
  // no other new FIFA or international status
  const fifa = l => Object.keys(l).filter(k => l[k].fifaRole || /Milliríkja/.test(l[k].category || "")).sort();
  check("no other referee gains a FIFA / milliríkja status", same(fifa(now), [...new Set([...fifa(was), THORDUR])].sort()), short({ now: fifa(now).length, was: fifa(was).length }));

  check("no page errors", errors.length === 0, short(errors));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
