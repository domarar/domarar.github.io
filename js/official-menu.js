// =====================================
// OFFICIAL NAME ACTION MENU
//
// Every official's name in a game card (.official-link) keeps its
// direct action: a mouse click or Enter opens all of the official's
// matches (the existing [data-search-term] handler in app.js).
//
// On top of that a small menu offers two actions:
//   Sýna alla leiki  – the existing referee search
//   Sjá prófíl       – the existing referee profile + statistics
//                      (only listed when the official has a profile)
//
//   Mouse:    hover the name (short delay)
//   Keyboard: focus the name; ↓/↑ moves into the menu, Esc closes
//   Touch:    tap the name (there is no hover)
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

  let menu = null;
  let anchor = null;
  let openTimer = null;
  let closeTimer = null;
  let lastPointerType = "mouse";
  let suppressFocusOpen = false;
  let repositionFrame = 0;

  const isLink = element => element?.closest?.(".official-link") || null;

  // Every official has a profile (Dómarar 3.1, js/referee-profile.js)
  const hasProfile = name =>
    typeof hasRefereeProfile === "function"
      ? hasRefereeProfile(name)
      : typeof refereeProfiles !== "undefined" && Object.prototype.hasOwnProperty.call(refereeProfiles, name);

  const ICONS = {
    games: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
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
      if (event.pointerType === "mouse") scheduleClose();
    });
    menu.addEventListener("click", onMenuClick);
    menu.addEventListener("keydown", onMenuKeydown);

    return menu;
  }

  function render(name) {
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
    render(link.dataset.searchTerm || link.textContent.trim());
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

    close();
    renderRefereeProfileV2(name);
  }

  function onMenuClick(event) {
    const item = event.target.closest(".official-menu-item");
    if (!item || !anchor) return;

    const name = anchor.dataset.searchTerm;

    if (item.dataset.action === "games") {
      close();
      runSearchFor(name);
    } else if (item.dataset.action === "profile") {
      openProfile(name, item);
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

    // A mouse-opened menu stays while the pointer is on it.
    if (menu.dataset.via === "mouse" && !menu.contains(from)) return;

    close();
  });

  // ---------- mouse hover ----------

  document.addEventListener("pointerover", event => {
    if (event.pointerType !== "mouse") return;

    const link = isLink(event.target);
    if (!link) return;

    if (link === anchor) {
      cancelClose();
      return;
    }

    scheduleOpen(link, "mouse");
  });

  document.addEventListener("pointerout", event => {
    if (event.pointerType !== "mouse") return;

    const link = isLink(event.target);
    if (!link || link.contains(event.relatedTarget)) return;

    if (link !== anchor) {
      cancelOpen();
      return;
    }

    if (!menu.contains(event.relatedTarget)) scheduleClose();
  });

  // ---------- clicks and taps ----------

  document.addEventListener("pointerdown", event => {
    lastPointerType = event.pointerType || "mouse";
  }, true);

  // Capture phase, so a tap can open the menu before app.js runs the
  // search. Mouse clicks and Enter keep the direct search.
  document.addEventListener("click", event => {
    const link = isLink(event.target);

    if (link) {
      const pointerType = event.pointerType || lastPointerType;
      const isKeyboard = event.detail === 0;
      const isTap = !isKeyboard && (pointerType === "touch" || pointerType === "pen");

      if (isTap) {
        event.preventDefault();
        event.stopPropagation();

        if (anchor === link && menu && !menu.hidden) {
          close();
        } else {
          open(link, "touch");
        }
        return;
      }

      close();
      return;
    }

    if (menu && !menu.hidden && !menu.contains(event.target)) {
      close();
    }
  }, true);

  // ---------- keep it attached to the name ----------

  addEventListener("scroll", requestReposition, { passive: true, capture: true });
  addEventListener("resize", requestReposition, { passive: true });
})();
