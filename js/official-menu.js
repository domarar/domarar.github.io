// =====================================
// OFFICIAL NAME ACTION MENU
//
// Every official's name in a game card (.official-link), and each name
// in Dómarar dagsins (.sb-referee), opens a small menu of actions:
//   Sýna alla leiki  – the existing referee search
//   Sjá prófíl       – the existing referee profile + statistics
//                      (only listed when the official has a profile)
//   Sjá leikspjald   – Dómarar dagsins only: scrolls to that row's
//                      match card (by match id), js/home-nav.js
// Nothing happens from the name itself: an action runs only when it is
// chosen in the menu (Dómarar 3.2.1). Leaving and returning through
// either action keeps the page as it was (js/home-nav.js).
//
//   Click / tap: opens the menu; on the name again, closes it. A click or
//                tap outside a menu opened this way only closes it.
//   Mouse hover: opens it too, as a shortcut (short delay); it closes
//                when the pointer leaves, unless the name was clicked.
//   Keyboard:    focus the name; Enter or ↓/↑ moves into the menu, Esc
//                closes
//
// Touch is recognised from the pointerdown that starts the tap, not from
// the click: Safari on iOS reports a tap's click as pointerType "mouse"
// (WebKit bug 282988) and also sends emulated mouse hover events after
// a touch, so hover is ignored for a moment after any touch.
//
// The menu lives in <body> with position: fixed, so no card or
// container can clip it. It is anchored to the name, opens above it
// (a mouse pointer extends below/right of its tip, so it never covers
// the menu) and flips below / shifts sideways near viewport edges.
// =====================================

(() => {
  const OPEN_DELAY = 160;   // ms of hover before the menu opens
  const CLOSE_GRACE = 300;  // ms to travel from the name into the menu
  const GAP = 14;           // px between the name and the menu
  const EDGE = 8;           // px kept clear of the viewport edges
  const TOUCH_MEMORY = 1000; // ms a touch keeps emulated mouse events out
  const TAP_SLOP = 10;      // px a finger may move and still be a tap

  let menu = null;
  let anchor = null;
  let openTimer = null;
  let closeTimer = null;
  let lastPointer = { type: "mouse", time: -Infinity };
  let lastTouchTime = -Infinity;
  let outsideTap = null;
  let swallowUntil = 0;     // a click that only closes a menu does nothing else

  // Opened by hover only: follows the pointer. Opened by click, tap or
  // keyboard: stays until closed on purpose.
  const hoverOnly = () => menu?.dataset.via === "mouse";
  let suppressFocusOpen = false;
  let repositionFrame = 0;

  const isLink = element => element?.closest?.(".official-link, .sb-referee") || null;

  const isTouchType = type => type === "touch" || type === "pen";
  const touchedRecently = () => performance.now() - lastTouchTime < TOUCH_MEMORY;

  // How a click was made: the pointerdown that started it decides (see top)
  function clickPointerType(event) {
    if (performance.now() - lastPointer.time < 1500) return lastPointer.type;
    if (matchMedia("(hover: none)").matches) return "touch";
    return event.pointerType || "mouse";
  }

  // Every official has a profile (Dómarar 3.1, js/referee-profile.js)
  const hasProfile = name =>
    typeof hasRefereeProfile === "function"
      ? hasRefereeProfile(name)
      : typeof refereeProfiles !== "undefined" && Object.prototype.hasOwnProperty.call(refereeProfiles, name);

  const ICONS = {
    games: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    card: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 5v14M3.5 12h5M15.5 12h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    profile: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  };

  function ensureMenu() {
    if (menu) return menu;

    menu = document.createElement("div");
    menu.id = "official-menu";
    menu.className = "official-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    document.body.append(menu);

    menu.addEventListener("pointerenter", cancelClose);
    menu.addEventListener("pointerleave", event => {
      if (event.pointerType === "mouse" && !touchedRecently() && hoverOnly()) scheduleClose();
    });
    menu.addEventListener("click", onMenuClick);
    menu.addEventListener("keydown", onMenuKeydown);

    return menu;
  }

  // Dómarar dagsins rows name one match (data-game-id): their menu also
  // offers Sjá leikspjald, which goes to that match's card on the page.
  function render(name, link) {
    const gameId = link?.matches?.(".sb-referee") ? link.dataset.gameId : "";
    menu.setAttribute("aria-label", name);
    menu.innerHTML = `
      <button type="button" role="menuitem" tabindex="-1" class="official-menu-item" data-action="games">
        ${ICONS.games}
        <span class="official-menu-label">Sýna alla leiki</span>
      </button>
      ${
        hasProfile(name)
          ? `<button type="button" role="menuitem" tabindex="-1" class="official-menu-item" data-action="profile">
              ${ICONS.profile}
              <span class="official-menu-label">Sjá prófíl</span>
            </button>`
          : ""
      }
      ${
        gameId
          ? `<button type="button" role="menuitem" tabindex="-1" class="official-menu-item" data-action="card">
              ${ICONS.card}
              <span class="official-menu-label">Sjá leikspjald</span>
            </button>`
          : ""
      }
    `;
  }

  const items = () => [...menu.querySelectorAll(".official-menu-item")];

  function focusItem(index) {
    const list = items();
    if (!list.length) return;
    list[(index + list.length) % list.length].focus();
  }

  // ---------- open / close ----------

  function open(link, via) {
    cancelOpen();
    cancelClose();

    if (anchor === link && !menu?.hidden) return;

    close();
    ensureMenu();

    anchor = link;
    render(link.dataset.searchTerm || link.textContent.trim(), link);
    menu.dataset.via = via;
    menu.classList.remove("is-open");
    menu.hidden = false;
    position();

    link.setAttribute("aria-expanded", "true");
    link.setAttribute("aria-controls", menu.id);

    requestAnimationFrame(() => menu?.classList.add("is-open"));
  }

  function close({ returnFocus = false } = {}) {
    cancelOpen();
    cancelClose();

    if (!menu || menu.hidden) {
      anchor = null;
      return;
    }

    const previous = anchor;

    menu.hidden = true;
    menu.classList.remove("is-open");
    anchor = null;

    if (previous) {
      previous.setAttribute("aria-expanded", "false");
      previous.removeAttribute("aria-controls");

      if (returnFocus && previous.isConnected) {
        suppressFocusOpen = true;
        previous.focus();
        suppressFocusOpen = false;
      }
    }
  }

  function scheduleOpen(link, via) {
    cancelOpen();
    // Moving from one open menu's name to another: switch at once.
    const delay = menu && !menu.hidden ? 0 : OPEN_DELAY;
    openTimer = setTimeout(() => open(link, via), delay);
  }

  function cancelOpen() {
    clearTimeout(openTimer);
    openTimer = null;
  }

  function scheduleClose() {
    cancelClose();
    closeTimer = setTimeout(() => close(), CLOSE_GRACE);
  }

  function cancelClose() {
    clearTimeout(closeTimer);
    closeTimer = null;
  }

  // ---------- positioning ----------

  function visibleDockTop() {
    const dock = document.querySelector(".date-tabs");
    if (!dock) return innerHeight;
    const style = getComputedStyle(dock);
    if (style.position !== "fixed" || style.visibility === "hidden" || style.display === "none") {
      return innerHeight;
    }
    return dock.getBoundingClientRect().top;
  }

  function position() {
    if (!menu || menu.hidden || !anchor) return;

    if (!anchor.isConnected) {
      close();
      return;
    }

    const name = anchor.getBoundingClientRect();
    const header = document.querySelector(".site-header");
    const topLimit = (header ? Math.max(0, header.getBoundingClientRect().bottom) : 0) + EDGE;
    const bottomLimit = visibleDockTop() - EDGE;

    // The name has scrolled out of reach (under the header / dock).
    if (name.bottom < topLimit || name.top > bottomLimit) {
      close();
      return;
    }

    const box = menu.getBoundingClientRect();
    let placement = "top";
    let top = name.top - GAP - box.height;

    if (top < topLimit) {
      const below = name.bottom + GAP;

      if (below + box.height <= bottomLimit || name.top - topLimit < bottomLimit - name.bottom) {
        placement = "bottom";
        top = below;
      }
    }

    top = Math.max(topLimit, Math.min(top, bottomLimit - box.height));

    let left = name.left;
    left = Math.min(left, innerWidth - EDGE - box.width);
    left = Math.max(EDGE, left);

    menu.style.top = `${Math.round(top)}px`;
    menu.style.left = `${Math.round(left)}px`;
    menu.dataset.placement = placement;
    // The invisible bridge spans the gap between the name and the menu.
    menu.style.setProperty("--official-menu-bridge", `${Math.max(GAP, placement === "top" ? name.top - (top + box.height) : top - name.bottom) + 2}px`);
  }

  function requestReposition() {
    if (!menu || menu.hidden) return;
    cancelAnimationFrame(repositionFrame);
    repositionFrame = requestAnimationFrame(position);
  }

  // ---------- actions ----------

  async function openProfile(name, item) {
    item.classList.add("is-loading");
    item.setAttribute("aria-busy", "true");

    try {
      // The profile counts every season, so make sure the archive is in.
      if (typeof loadArchives === "function") {
        await loadArchives();
      }
    } catch (error) {
      console.error("Villa við að sækja skjalasafn:", error);
    }

    const from = anchor;
    close();
    HomeNav.profile(name, from);
  }

  function onMenuClick(event) {
    const item = event.target.closest(".official-menu-item");
    if (!item || !anchor) return;

    const name = anchor.dataset.searchTerm;

    if (item.dataset.action === "games") {
      const from = anchor;
      close();
      HomeNav.search(name, from);
    } else if (item.dataset.action === "profile") {
      openProfile(name, item);
    } else if (item.dataset.action === "card") {
      const gameId = anchor.dataset.gameId;
      close();
      HomeNav.showCard(gameId);
    }
  }

  // ---------- keyboard ----------

  function onMenuKeydown(event) {
    const list = items();
    const index = list.indexOf(document.activeElement);

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusItem(index + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusItem(index - 1);
        break;
      case "Home":
        event.preventDefault();
        focusItem(0);
        break;
      case "End":
        event.preventDefault();
        focusItem(list.length - 1);
        break;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        close({ returnFocus: true });
        break;
      case "Tab":
        // Leave the menu where it belongs in the page: back on the
        // name, from where the browser continues the Tab order.
        close({ returnFocus: true });
        break;
    }
  }

  document.addEventListener("keydown", event => {
    if (!menu || menu.hidden) return;

    const link = isLink(event.target);

    if (link && link === anchor) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        focusItem(event.key === "ArrowDown" ? 0 : -1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
      return;
    }

    // Hover-opened menu, focus elsewhere: Esc still dismisses it.
    if (event.key === "Escape" && !menu.contains(event.target)) {
      close();
    }
  }, true);

  // Keyboard focus on a name shows the menu, like hover does.
  document.addEventListener("focusin", event => {
    const link = isLink(event.target);
    if (!link || suppressFocusOpen) return;

    let keyboardFocus = false;
    try {
      keyboardFocus = link.matches(":focus-visible");
    } catch {
      keyboardFocus = false;
    }

    if (keyboardFocus) open(link, "keyboard");
  });

  document.addEventListener("focusout", event => {
    if (!menu || menu.hidden || !anchor) return;

    const from = event.target;
    const to = event.relatedTarget;

    if (from !== anchor && !menu.contains(from)) return;
    if (to && (to === anchor || menu.contains(to))) return;

    // A pointer-opened menu stays until it is closed on purpose (or, for
    // hover, until the pointer leaves).
    if (menu.dataset.via !== "keyboard" && !menu.contains(from)) return;

    close();
  });

  // ---------- mouse hover ----------

  document.addEventListener("pointerover", event => {
    if (event.pointerType !== "mouse" || touchedRecently()) return;

    const link = isLink(event.target);
    if (!link) return;

    if (link === anchor) {
      cancelClose();
      return;
    }

    // A clicked-open menu doesn't move just because the pointer passes
    // over another name.
    if (menu && !menu.hidden && !hoverOnly()) return;

    scheduleOpen(link, "mouse");
  });

  document.addEventListener("pointerout", event => {
    if (event.pointerType !== "mouse" || touchedRecently()) return;

    const link = isLink(event.target);
    if (!link || link.contains(event.relatedTarget)) return;

    if (link !== anchor) {
      cancelOpen();
      return;
    }

    if (hoverOnly() && !menu.contains(event.relatedTarget)) scheduleClose();
  });

  // ---------- clicks and taps ----------

  document.addEventListener("pointerdown", event => {
    const type = event.pointerType || "mouse";
    lastPointer = { type, time: performance.now() };
    if (isTouchType(type)) lastTouchTime = performance.now();

    // Outside the menu and its name, with the menu open on purpose:
    //   mouse – close now; the click that follows does nothing else
    //   touch – close when the finger lifts as a tap (a scroll is
    //           cancelled, not a tap). Safari on iOS sends no click for
    //           taps on plain content, so this can't wait for one.
    outsideTap = null;
    if (!menu || menu.hidden || menu.contains(event.target)) return;
    const onName = isLink(event.target);
    if (onName === anchor || hoverOnly()) return;

    if (isTouchType(type)) {
      outsideTap = { id: event.pointerId, x: event.clientX, y: event.clientY, onName: Boolean(onName) };
    } else {
      close();
      if (!onName) swallowUntil = performance.now() + 1000;
    }
  }, true);

  document.addEventListener("pointerup", event => {
    if (isTouchType(event.pointerType)) lastTouchTime = performance.now();

    const tap = outsideTap;
    outsideTap = null;
    if (!tap || tap.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_SLOP) return;
    close();
    if (!tap.onName) swallowUntil = performance.now() + 1000;
  }, true);

  document.addEventListener("pointercancel", () => {
    outsideTap = null;
  }, true);

  // Capture phase: the name's own click never reaches app.js, so a name
  // never searches or opens a profile by itself.
  document.addEventListener("click", event => {
    const link = isLink(event.target);
    const swallow = performance.now() < swallowUntil;
    swallowUntil = 0;

    if (link) {
      event.preventDefault();
      event.stopPropagation();

      const isKeyboard = event.detail === 0;
      const via = isKeyboard ? "keyboard" : isTouchType(clickPointerType(event)) ? "touch" : "click";

      if (anchor === link && menu && !menu.hidden) {
        if (isKeyboard) {
          menu.dataset.via = "keyboard";
          focusItem(0);
        } else if (hoverOnly()) {
          // Hover got there first: the click keeps it open
          cancelClose();
          menu.dataset.via = via;
        } else {
          close();
        }
        return;
      }

      open(link, via);
      if (isKeyboard) focusItem(0);
      return;
    }

    if (menu && !menu.hidden && !menu.contains(event.target)) {
      const onPurpose = !hoverOnly();
      close();
      if (onPurpose) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    // The click after a pointerdown that closed a menu: nothing else
    if (swallow && !(menu && menu.contains(event.target))) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  // ---------- keep it attached to the name ----------

  addEventListener("scroll", requestReposition, { passive: true, capture: true });
  addEventListener("resize", requestReposition, { passive: true });
})();
