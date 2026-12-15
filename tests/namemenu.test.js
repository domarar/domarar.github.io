// Leikir – official name menu on touch devices, and returning to the page
//
//   A tap on an official's name opens the name menu (Sýna alla leiki /
//   Sjá prófíl) instead of searching – with Chrome's touch events and with
//   Safari on iOS's own event order (the click reports pointerType "mouse",
//   WebKit bug 282988, and emulated mouse hover follows the touch). Every
//   role, one menu at a time, tap the name again or outside to close, a
//   scroll does not close it, never outside the screen (320–430px).
//   Desktop: a click opens the same menu (3.2.1), hover stays as a
//   shortcut, Enter opens it from the keyboard; nothing runs until a
//   choice is made, and a click outside only closes it (accidental clicks).
//
//   Returning from a name search or a profile (browser back, Til baka,
//   Escape, the search's ×, forward and back again, a Leikskýrsla on the
//   way) gives back the same day, filters, search, open year sections and
//   the same match card at the same place on screen.
//
//   The match cards are unchanged from production (the baseline server).
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const { PREVIEW, BASELINE, CHROME_PATH, DATA_DIR } = require("./config");
const { sampleWeek } = require("./sample-week");

const SAMPLE = JSON.stringify(sampleWeek(path.join(DATA_DIR, "archive.json")));

// The sample week fills the five day tabs. Real matches the archive holds
// for those days (e.g. Reykjavíkurmót fixtures in December) would join it
// once the archive loads and change the day's cards mid-check, so the
// archive files are served without anything from yesterday on.
const ARCHIVE_CUTOFF = (() => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.getTime() - 864e5; })();
const archiveCache = new Map();
const archiveBody = file => {
  if (!archiveCache.has(file)) {
    const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8"));
    data.games = (data.games || []).filter(g => Date.parse(g.date) < ARCHIVE_CUTOFF);
    archiveCache.set(file, JSON.stringify(data));
  }
  return archiveCache.get(file);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const short = v => { const s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 297) + "…" : s; };

const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP = { width: 1440, height: 900 };

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: "new", protocolTimeout: 120000 });
  const errors = [];

  async function open(viewport, base = PREVIEW) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    page.on("pageerror", e => errors.push(`${base === PREVIEW ? "" : "baseline: "}${e.message}`));
    await page.setRequestInterception(true);
    page.on("request", r => {
      if (r.url().includes("cloudflareinsights")) return r.abort();
      if (r.url().includes("data/games.json")) return r.respond({ status: 200, contentType: "application/json", body: SAMPLE });
      const archive = r.url().match(/data\/(archive(?:-\d{4})?\.json)/);
      if (archive && fs.existsSync(path.join(DATA_DIR, archive[1]))) return r.respond({ status: 200, contentType: "application/json", body: archiveBody(archive[1]) });
      r.continue();
    });
    await page.goto(base + "index.html", { waitUntil: "networkidle0" });
    await sleep(400);
    return page;
  }

  // The sample-week day with the most match cards
  async function busiestDay(page) {
    const counts = [];
    for (let i = 0; i < 5; i++) {
      await page.evaluate(n => document.querySelectorAll(".date-tab")[n].click(), i);
      await sleep(250);
      counts.push(await page.$$eval("#games-container .fixture-card .official-link", l => l.length));
    }
    const best = counts.indexOf(Math.max(...counts));
    await page.evaluate(n => document.querySelectorAll(".date-tab")[n].click(), best);
    await sleep(300);
    return best;
  }

  // Safari on iOS: touch pointerdown/up, emulated mouse hover, then a click
  // that says pointerType "mouse" (WebKit bug 282988)
  const iosTap = (page, selectorOrHandle, index = 0) => page.evaluate((el, sel, i) => {
    const target = el || document.querySelectorAll(sel)[i];
    const r = target.getBoundingClientRect();
    const at = { clientX: r.left + Math.min(r.width / 2, 20), clientY: r.top + r.height / 2, bubbles: true, cancelable: true, composed: true };
    const touch = { ...at, pointerId: 7, pointerType: "touch", isPrimary: true };
    target.dispatchEvent(new PointerEvent("pointerdown", touch));
    target.dispatchEvent(new PointerEvent("pointerup", touch));
    target.dispatchEvent(new PointerEvent("pointerover", { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true }));
    target.dispatchEvent(new PointerEvent("click", { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true, detail: 1, button: 0 }));
  }, typeof selectorOrHandle === "string" ? null : selectorOrHandle, typeof selectorOrHandle === "string" ? selectorOrHandle : null, index);

  const menuState = page => page.evaluate(() => {
    const menu = document.getElementById("official-menu");
    const open = !!menu && !menu.hidden;
    const r = open ? menu.getBoundingClientRect() : null;
    return {
      open,
      items: open ? [...menu.querySelectorAll(".official-menu-item")].map(i => i.textContent.trim()) : [],
      label: open ? menu.getAttribute("aria-label") : null,
      expanded: [...document.querySelectorAll('.official-link[aria-expanded="true"]')].map(l => l.dataset.searchTerm),
      menus: document.querySelectorAll(".official-menu:not([hidden])").length,
      rect: r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      vw: innerWidth, vh: innerHeight,
      search: document.getElementById("search-input").value,
      searching: document.body.classList.contains("is-searching"),
    };
  });

  // The page as it stands: what a return must give back
  const pageState = (page, key) => page.evaluate(k => {
    const card = k && document.querySelector(`.fixture-card[data-game-key="${CSS.escape(k)}"]`);
    return {
      tab: [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")),
      day: selectedDayOffset, gender: selectedGender, competition: selectedCompetition,
      search: document.getElementById("search-input").value,
      cards: [...document.querySelectorAll("#games-container .fixture-card")].map(c => c.dataset.gameKey).join(","),
      years: [...document.querySelectorAll("[data-search-year-toggle]")].map(t => `${t.dataset.searchYearToggle}:${t.classList.contains("is-open")}`).join(","),
      cardTop: card ? Math.round(card.getBoundingClientRect().top) : null,
      profile: !!document.querySelector(".referee-profile-overlay-v2"),
      modal: document.body.classList.contains("modal-open"),
      url: location.href,
    };
  }, key);

  // Scroll a card with officials to the middle of the screen; returns its key
  async function centreCard(page, nth) {
    return page.evaluate(n => {
      const cards = [...document.querySelectorAll("#games-container .fixture-card")].filter(c => c.querySelector(".official-link") && c.getClientRects().length);
      const card = cards[Math.min(n, cards.length - 1)];
      window.scrollTo({ top: scrollY + card.getBoundingClientRect().top - innerHeight * 0.4, behavior: "instant" });
      return card.dataset.gameKey;
    }, nth);
  }

  const nameIn = (page, key, role = 0) => page.evaluateHandle((k, i) => document.querySelectorAll(`.fixture-card[data-game-key="${CSS.escape(k)}"] .official-link`)[i], key, role);

  const waitProfile = page => page.waitForSelector(".referee-profile-overlay-v2 .rp-hero h1", { timeout: 30000 }).then(() => sleep(300));
  const waitHome = page => page.waitForFunction(() => !document.querySelector(".referee-profile-overlay-v2") && document.querySelector("#games-container .fixture-card"), { timeout: 30000 }).then(() => sleep(400));
  const sameState = (a, b) => ["tab", "day", "gender", "competition", "search", "cards", "years", "url"].every(k => a[k] === b[k]) && a.cardTop !== null && Math.abs(a.cardTop - b.cardTop) <= 2 && !b.profile && !b.modal;
  const diff = (a, b) => short(Object.fromEntries(Object.keys(a).filter(k => a[k] !== b[k]).map(k => [k, [a[k], b[k]]])));

  // ---------------------------------------------------------------
  // 1. Tapping names opens the menu (mobile)
  // ---------------------------------------------------------------
  const m = await open(MOBILE);
  await busiestDay(m);
  const roles = await m.evaluate(() => {
    const seen = new Map();
    document.querySelectorAll("#games-container .official-link").forEach((l, i) => {
      const role = l.dataset.officialRole;
      if (!seen.has(role)) seen.set(role, i);
    });
    return [...seen].map(([role, index]) => ({ role, index, name: document.querySelectorAll("#games-container .official-link")[index].dataset.searchTerm, profile: hasRefereeProfile(document.querySelectorAll("#games-container .official-link")[index].dataset.searchTerm) }));
  });

  const touchResults = [];
  const iosResults = [];
  for (const r of roles) {
    const link = (await m.$$("#games-container .official-link"))[r.index];
    await link.evaluate(e => e.scrollIntoView({ block: "center" }));
    await sleep(150);
    const box = await link.boundingBox();
    await m.touchscreen.tap(box.x + Math.min(box.width / 2, 20), box.y + box.height / 2);
    await sleep(350);
    const t = await menuState(m);
    touchResults.push({ role: r.role, ok: t.open && t.label === r.name && !t.search && !t.searching && t.items[0] === "Sýna alla leiki" && (t.items[1] === "Sjá prófíl") === r.profile && t.items.length === (r.profile ? 2 : 1) });
    await m.touchscreen.tap(box.x + Math.min(box.width / 2, 20), box.y + box.height / 2); // the name again closes it
    await sleep(250);
    const closed = await menuState(m);
    touchResults.at(-1).ok &&= !closed.open && !closed.search;

    await iosTap(m, link);
    await sleep(700); // longer than the hover delays: emulated hover must not close or re-open it
    const s = await menuState(m);
    iosResults.push({ role: r.role, ok: s.open && s.label === r.name && !s.search && !s.searching && s.items.length === (r.profile ? 2 : 1) });
    await iosTap(m, link);
    await sleep(250);
    iosResults.at(-1).ok &&= !(await menuState(m)).open;
  }
  check("a tap on a name opens its menu, no search (Chrome touch), for every role on the day; the name again closes it", touchResults.length >= 4 && touchResults.every(r => r.ok), short(touchResults));
  check("the same on Safari for iOS's event order (click says \"mouse\", emulated hover follows)", iosResults.length >= 4 && iosResults.every(r => r.ok), short(iosResults));
  check("roles covered include Dómari, both assistants, fourth official and observer", ["Dómari", "Aðstoðardómari 1", "Aðstoðardómari 2"].every(role => roles.some(r => r.role.startsWith(role.slice(0, 6)) || r.role === role)) && roles.some(r => /eftirlit|observer/i.test(r.role)) && roles.some(r => /fjórði|fourth/i.test(r.role)), short(roles.map(r => r.role)));

  // One menu at a time; outside tap closes; a scroll does not
  const links = await m.$$("#games-container .official-link");
  await links[0].evaluate(e => e.scrollIntoView({ block: "center" }));
  await iosTap(m, links[0]); await sleep(300);
  await iosTap(m, links[1]); await sleep(300);
  const two = await menuState(m);
  const secondName = await links[1].evaluate(e => e.dataset.searchTerm);
  check("one menu at a time: tapping another name moves the menu to it", two.open && two.menus === 1 && two.label === secondName && two.expanded.length === 1 && two.expanded[0] === secondName, short(two));

  const venue = await m.evaluateHandle(() => {
    const v = [...document.querySelectorAll("#games-container .fixture-venue span")].find(e => { const r = e.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 140; });
    return v || document.querySelector("#games-container .fixture-venue span");
  });
  // A scroll gesture outside (finger moves, browser cancels the pointer) keeps it
  await m.evaluate(v => {
    const r = v.getBoundingClientRect();
    const o = { clientX: r.left + 5, clientY: r.top + 5, pointerId: 9, pointerType: "touch", isPrimary: true, bubbles: true };
    v.dispatchEvent(new PointerEvent("pointerdown", o));
    v.dispatchEvent(new PointerEvent("pointercancel", o));
  }, venue);
  await sleep(200);
  const afterScroll = (await menuState(m)).open;
  // A tap on plain content (iOS sends no click there): closes it
  await m.evaluate(v => {
    const r = v.getBoundingClientRect();
    const o = { clientX: r.left + 5, clientY: r.top + 5, pointerId: 9, pointerType: "touch", isPrimary: true, bubbles: true };
    v.dispatchEvent(new PointerEvent("pointerdown", o));
    v.dispatchEvent(new PointerEvent("pointerup", o));
  }, venue);
  await sleep(200);
  const afterOutside = await menuState(m);
  // And a real touchscreen tap outside, after opening again
  await iosTap(m, links[1]); await sleep(300);
  const vb = await venue.boundingBox();
  await m.touchscreen.tap(vb.x + 4, vb.y + vb.height / 2); await sleep(300);
  const afterRealTap = await menuState(m);
  check("tapping outside closes it (also where iOS sends no click); a scroll gesture does not", afterScroll && !afterOutside.open && !afterRealTap.open && !afterOutside.search, short({ afterScroll, outside: afterOutside.open, real: afterRealTap.open }));
  // An accidental tap on a day tab while the menu is open: closes, nothing else
  const tabBefore = await m.evaluate(() => [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")));
  await iosTap(m, links[1]); await sleep(300);
  const otherTab = await m.evaluateHandle(() => document.querySelector(".date-tab:not(.active)"));
  const tb = await otherTab.boundingBox();
  await m.touchscreen.tap(tb.x + tb.width / 2, tb.y + tb.height / 2); await sleep(400);
  const tabAfter = await m.evaluate(() => [...document.querySelectorAll(".date-tab")].findIndex(t => t.classList.contains("active")));
  const tabMenu = await menuState(m);
  check("mobile: an accidental tap on a day tab with the menu open only closes the menu", !tabMenu.open && tabAfter === tabBefore && !tabMenu.search, short({ tabBefore, tabAfter, open: tabMenu.open }));

  // ---------------------------------------------------------------
  // 2. Never outside the screen
  // ---------------------------------------------------------------
  const fit = [];
  for (const width of [320, 360, 390, 430]) {
    const p = await open({ ...MOBILE, width, height: 700 });
    await busiestDay(p);
    const n = await p.$$eval("#games-container .official-link", l => l.length);
    let worst = null;
    for (let i = 0; i < n; i += 1) {
      // The name just under the header, in the middle, or just above the
      // floating day bar (the visible part of the page)
      const band = await p.evaluate(k => {
        const link = document.querySelectorAll("#games-container .official-link")[k];
        const top = document.querySelector(".site-header").getBoundingClientRect().bottom;
        const dock = document.querySelector(".date-tabs");
        const bottom = dock && getComputedStyle(dock).position === "fixed" && getComputedStyle(dock).visibility !== "hidden" ? dock.getBoundingClientRect().top : innerHeight;
        const r = link.getBoundingClientRect();
        const want = [top + 6, (top + bottom - r.height) / 2, bottom - r.height - 6][k % 3];
        window.scrollTo({ top: scrollY + r.top - want, behavior: "instant" });
        const now = link.getBoundingClientRect();
        return { inside: now.top >= top && now.bottom <= bottom };
      }, i);
      await sleep(60);
      await iosTap(p, "#games-container .official-link", i);
      await sleep(180);
      const s = await menuState(p);
      const bad = (band.inside && !s.open) || (s.open && (s.rect.left < 0 || s.rect.right > s.vw || s.rect.top < 0 || s.rect.bottom > s.vh));
      if (bad && !worst) worst = { i, ...s.rect, vw: s.vw, open: s.open, inside: band.inside };
      if (s.open) await iosTap(p, "#games-container .official-link", i);
      await sleep(80);
    }
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    fit.push({ width, names: n, worst, overflow });
    await p.close();
  }
  check("the menu stays inside the screen for every name, at the top, middle and bottom (320–430px)", fit.every(f => f.names > 0 && !f.worst && f.overflow <= 0), short(fit));

  // ---------------------------------------------------------------
  // 3. Returning to the page (mobile)
  // ---------------------------------------------------------------
  // Day view with a filter, scrolled to a card further down
  await m.evaluate(() => { selectedGender = "all"; selectedCompetition = "all"; });
  const day = await busiestDay(m);
  const comp = await m.evaluate(() => {
    const counts = {};
    document.querySelectorAll("#games-container .fixture-card").forEach(c => { const n = c.querySelector(".fixture-competition")?.textContent.trim(); counts[n] = (counts[n] || 0) + 1; });
    return Object.keys(counts).length;
  });
  const key = await centreCard(m, 3);
  await sleep(200);
  const before = await pageState(m, key);
  const histBefore = await m.evaluate(() => history.length);

  // a) Sýna alla leiki, then browser back
  await iosTap(m, await nameIn(m, key, 0)); await sleep(300);
  const nameA = (await menuState(m)).label;
  await m.evaluate(() => document.querySelector('.official-menu-item[data-action="games"]').click());
  await m.waitForFunction(n => document.getElementById("search-input").value === n && document.querySelector("#games-container .fixture-card"), { timeout: 30000 }, nameA);
  await sleep(500);
  const during = await m.evaluate(() => ({ len: history.length, url: location.href }));
  await m.goBack({ waitUntil: "domcontentloaded" }).catch(() => {});
  await m.evaluate(() => history.state).catch(() => {});
  await waitHome(m);
  const afterBack = await pageState(m, key);
  check("name search → browser back: same day, filters and match card at the same place", during.len === histBefore + 1 && during.url === before.url && sameState(before, afterBack), `day ${day}, ${comp} competitions; ${diff(before, afterBack)}`);

  // b) the search's × after a name search
  await iosTap(m, await nameIn(m, key, 1)); await sleep(300);
  await m.evaluate(() => document.querySelector('.official-menu-item[data-action="games"]').click());
  await m.waitForFunction(() => document.body.classList.contains("is-searching"), { timeout: 30000 });
  await sleep(400);
  await m.evaluate(() => document.getElementById("search-clear").click());
  await waitHome(m);
  const afterClear = await pageState(m, key);
  check("name search → the search's ×: back on the same match card", sameState(before, afterClear), diff(before, afterClear));

  // c) Sjá prófíl, then Til baka / browser back / swipe-style close, and forward
  const viaProfile = async close => {
    await iosTap(m, await nameIn(m, key, 0)); await sleep(300);
    await m.evaluate(() => document.querySelector('.official-menu-item[data-action="profile"]').click());
    await waitProfile(m);
    await close();
    await waitHome(m);
    return pageState(m, key);
  };
  const tilBaka = await viaProfile(() => m.evaluate(() => document.querySelector(".referee-profile-overlay-v2 .referee-profile-back").click()));
  check("Sjá prófíl → Til baka: same page, same match card", sameState(before, tilBaka), diff(before, tilBaka));
  const browserBack = await viaProfile(() => m.goBack().catch(() => {}));
  check("Sjá prófíl → browser back: same page, same match card", sameState(before, browserBack), diff(before, browserBack));

  await m.goForward().catch(() => {});
  await waitProfile(m);
  const fwd = await m.evaluate(() => document.querySelector(".rp-hero h1")?.textContent.trim());
  await m.goBack().catch(() => {});
  await waitHome(m);
  const afterFwd = await pageState(m, key);
  check("forward reopens the profile, back returns to the same match card again", fwd === nameA && sameState(before, afterFwd), `${fwd}; ${diff(before, afterFwd)}`);

  // d) A Leikskýrsla opened from the profile on the way
  const viaReport = await viaProfile(async () => {
    const hasList = await m.evaluate(() => { const b = document.querySelector("button.rp-event[data-rp-event-list]"); if (!b) return false; b.click(); return true; });
    if (hasList) {
      await sleep(300);
      await m.evaluate(() => document.querySelector(".rp-event-list:not([hidden]) .rp-event-match").click());
      await m.waitForFunction(() => window.MatchReport?.isOpen?.(), { timeout: 20000 });
      await sleep(400);
      await m.goBack().catch(() => {});   // closes the report only
      await sleep(500);
    }
    const stillProfile = await m.evaluate(() => !!document.querySelector(".referee-profile-overlay-v2") && !window.MatchReport?.isOpen?.());
    if (!stillProfile) throw new Error("report back left the profile");
    await m.evaluate(() => document.querySelector(".referee-profile-overlay-v2 .referee-profile-back").click());
  });
  check("profile → Leikskýrsla → back closes only the report → Til baka: same match card", sameState(before, viaReport), diff(before, viaReport));

  // e) From search results: text, open year sections and card kept
  await m.evaluate(n => { const i = document.getElementById("search-input"); i.value = n; i.dispatchEvent(new Event("input", { bubbles: true })); }, nameA);
  await m.waitForFunction(() => document.querySelectorAll("[data-search-year-toggle]").length > 1, { timeout: 30000 });
  await sleep(500);
  await m.evaluate(() => { const t = [...document.querySelectorAll("[data-search-year-toggle]")]; t[1].click(); });
  await sleep(200);
  const sKey = await centreCard(m, 6);
  await sleep(200);
  const sBefore = await pageState(m, sKey);
  const other = await m.evaluate(k => [...document.querySelectorAll(`.fixture-card[data-game-key="${CSS.escape(k)}"] .official-link`)].findIndex(l => l.dataset.searchTerm !== document.getElementById("search-input").value), sKey);
  await iosTap(m, await nameIn(m, sKey, Math.max(0, other))); await sleep(300);
  await m.evaluate(() => document.querySelector('.official-menu-item[data-action="profile"]').click());
  await waitProfile(m);
  await m.goBack().catch(() => {});
  await waitHome(m);
  const sAfter = await pageState(m, sKey);
  check("from search results → profile → back: same search, open year sections and match card", sBefore.search === nameA && sBefore.years.includes("true") && sameState(sBefore, sAfter), diff(sBefore, sAfter));
  await m.close();

  // ---------------------------------------------------------------
  // 4. Desktop: clicks open the menu, hover is a shortcut, nothing runs
  //    without a choice, accidental clicks only close
  // ---------------------------------------------------------------
  const d = await open(DESKTOP);
  await busiestDay(d);
  const dKey = await centreCard(d, 4);
  await sleep(200);
  const dBefore = await pageState(d, dKey);
  const dLink = await nameIn(d, dKey, 0);
  const dName = await dLink.evaluate(e => e.dataset.searchTerm);
  const lb = await dLink.boundingBox();
  const away = { x: lb.x + 5, y: Math.min(lb.y + 320, 880) };

  // Hover shortcut
  await d.mouse.move(lb.x + 5, lb.y + lb.height / 2);
  await sleep(450);
  const hover = await menuState(d);
  await d.mouse.move(away.x, away.y);
  await sleep(600);
  const unhover = await menuState(d);
  check("desktop hover: opens the menu as a shortcut, leaving closes it; nothing runs", hover.open && hover.label === dName && !unhover.open && !unhover.search && (await pageState(d, dKey)).cards === dBefore.cards, short({ hover: hover.open, unhover: unhover.open }));

  // Click: menu only; stays when the pointer leaves; the name again closes it
  await d.mouse.click(lb.x + 5, lb.y + lb.height / 2);
  await sleep(300);
  const clicked = await menuState(d);
  await d.mouse.move(away.x, away.y);
  await sleep(700);
  const stays = await menuState(d);
  await d.mouse.click(lb.x + 5, lb.y + lb.height / 2);
  await sleep(300);
  const again = await menuState(d);
  const stateAfterClicks = await pageState(d, dKey);
  check("desktop click: opens the menu, never searches or opens a profile; stays open when the pointer leaves; the name again closes it", clicked.open && clicked.label === dName && clicked.items.includes("Sýna alla leiki") && stays.open && !again.open && !clicked.search && !clicked.searching && sameState(dBefore, stateAfterClicks), short({ clicked: clicked.open, stays: stays.open, again: again.open, search: clicked.search }));

  // Accidental clicks: outside closes and does nothing else
  const accidental = [];
  for (const target of [".date-tab:not(.active)", "#games-container .fixture-card .fixture-competition", "#games-container .fixture-venue span"]) {
    await d.mouse.click(lb.x + 5, lb.y + lb.height / 2);
    await sleep(250);
    const wasOpen = (await menuState(d)).open;
    const el = await d.evaluateHandle(sel => [...document.querySelectorAll(sel)].find(e => { const r = e.getBoundingClientRect(); return r.width && r.top > 80 && r.bottom < innerHeight - 10; }) || document.querySelector(sel), target);
    const eb = await el.boundingBox();
    await d.mouse.click(eb.x + Math.min(eb.width / 2, 12), eb.y + eb.height / 2);
    await sleep(400);
    const after = await pageState(d, dKey);
    const m2 = await menuState(d);
    const standings = await d.evaluate(() => !!document.querySelector(".st-overlay:not(.is-closing)"));
    accidental.push({ target, ok: wasOpen && !m2.open && !standings && sameState(dBefore, after) });
  }
  check("desktop accidental clicks outside the menu (day tab, competition button, plain content) only close it", accidental.every(a => a.ok), short(accidental));

  // Another name: the menu moves there; hovering a third name doesn't move a clicked menu
  const names = await d.$$(`.fixture-card[data-game-key="${dKey}"] .official-link`);
  await names[0].click(); await sleep(250);
  await names[1].click(); await sleep(250);
  const moved = await menuState(d);
  const nb = await names[2].boundingBox();
  await d.mouse.move(nb.x + 5, nb.y + nb.height / 2); await sleep(500);
  const notMoved = await menuState(d);
  const n1 = await names[1].evaluate(e => e.dataset.searchTerm);
  check("desktop: clicking another name moves the menu (one at a time); hovering a third doesn't", moved.label === n1 && moved.menus === 1 && notMoved.label === n1 && notMoved.expanded.length === 1, short({ moved: moved.label, notMoved: notMoved.label }));
  await d.keyboard.press("Escape"); await sleep(200);
  await d.mouse.move(away.x, away.y); await sleep(500);

  // Hover, then click the same name: the menu stays (pinned)
  await d.mouse.move(lb.x + 5, lb.y + lb.height / 2); await sleep(450);
  await d.mouse.click(lb.x + 5, lb.y + lb.height / 2); await sleep(250);
  await d.mouse.move(away.x, away.y); await sleep(700);
  const pinned = await menuState(d);
  check("desktop: hover then click keeps the menu open (no search)", pinned.open && pinned.label === dName && !pinned.search, short(pinned));
  await d.keyboard.press("Escape"); await sleep(200);

  // Keyboard: Enter opens the menu and moves into it; no search
  await d.evaluate(() => document.activeElement?.blur());
  await d.keyboard.press("Tab"); // keyboard modality for :focus-visible
  await dLink.focus(); await sleep(150);
  await d.keyboard.press("Enter"); await sleep(300);
  const kb = await d.evaluate(() => ({ menu: !document.getElementById("official-menu").hidden, focus: document.activeElement?.classList.contains("official-menu-item"), search: document.getElementById("search-input").value }));
  check("keyboard: Enter on a name opens the menu with focus on the first choice, no search", kb.menu && kb.focus && kb.search === "", short(kb));
  await d.keyboard.press("Escape"); await sleep(200);
  await d.evaluate(() => document.activeElement?.blur());

  // Choosing an action, then back to the same match card
  await d.mouse.click(lb.x + 5, lb.y + lb.height / 2); await sleep(300);
  await d.evaluate(() => document.querySelector('.official-menu-item[data-action="games"]').click());
  await d.waitForFunction(() => document.body.classList.contains("is-searching"), { timeout: 30000 });
  await sleep(400);
  const dSearch = await menuState(d);
  await d.goBack().catch(() => {});
  await waitHome(d);
  const dAfter = await pageState(d, dKey);
  check("desktop: Sýna alla leiki searches; browser back returns to the same match card", dSearch.search === dName && sameState(dBefore, dAfter), diff(dBefore, dAfter));

  await d.mouse.click(lb.x + 5, lb.y + lb.height / 2); await sleep(300);
  await d.evaluate(() => document.querySelector('.official-menu-item[data-action="profile"]').click());
  await waitProfile(d);
  await d.keyboard.press("Escape");
  await waitHome(d);
  const dEsc = await pageState(d, dKey);
  check("desktop: Sjá prófíl → Escape: same match card", sameState(dBefore, dEsc), diff(dBefore, dEsc));

  // Dómarar dagsins (left column on wide screens): same menu
  const wide = await open({ width: 1600, height: 1000 });
  const sb = await wide.$("#sidebar-left .sb-referee");
  let sbOk = null;
  if (sb) {
    await sb.click(); await sleep(300);
    const s1 = await menuState(wide);
    sbOk = s1.open && !s1.search && s1.items[0] === "Sýna alla leiki";
  }
  check("Dómarar dagsins names open the same menu instead of searching", sbOk === true, String(sbOk));
  await wide.close();
  await d.close();

  // ---------------------------------------------------------------
  // 5. Match cards unchanged from production
  // ---------------------------------------------------------------
  const layout = async (viewport, base) => {
    const p = await open(viewport, base);
    const out = [];
    for (let i = 0; i < 5; i++) {
      await p.evaluate(n => document.querySelectorAll(".date-tab")[n].click(), i);
      await sleep(250);
      out.push(await p.evaluate(() => [...document.querySelectorAll("#games-container .fixture-card")].map(c => {
        const r = c.getBoundingClientRect();
        // 3.2.5 restyled Dómarateymi on purpose (larger main referee name,
        // no box), which changes card heights and name sizes – checked in
        // v325.test.js. Width, classes, text and every name link still
        // match production.
        return [Math.round(r.width), c.className, c.textContent.replace(/\s+/g, " ").trim(),
          [...c.querySelectorAll(".official-link")].map(l => l.dataset.searchTerm).join(",")].join("|");
      })));
    }
    await p.close();
    return JSON.stringify(out);
  };
  const cardSame = [];
  for (const [label, vp] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    cardSame.push([label, (await layout(vp, PREVIEW)) === (await layout(vp, BASELINE))]);
  }
  check("match cards identical to production (width, text, name links), desktop + mobile, every day", cardSame.every(([, ok]) => ok), short(cardSame));

  check("no page errors", errors.length === 0, short(errors));

  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
