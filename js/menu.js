// =====================================================
// Header information button → Um Dómarar
//
// The (i) button in the header opens the Um Dómarar panel directly
// (the former slide-out menu is gone: Leikir, Hverjir dæma hvar? and
// Stöðutöflur live in the header / the phone's Staðan button).
// Close: ×, a click on the backdrop or Escape.
// =====================================================

(() => {

    const aboutButton = document.getElementById("aboutButton");
    const aboutOverlay = document.getElementById("aboutOverlay");
    const aboutClose = document.getElementById("aboutClose");

    function isOpen() {
        return Boolean(aboutOverlay && aboutOverlay.classList.contains("open"));
    }

    // keyboard: focus moves to × (and back to (i) on close)
    function openAbout(event) {
        if (!aboutOverlay) return;

        aboutOverlay.classList.add("open");
        document.body.style.overflow = "hidden";
        aboutButton?.setAttribute("aria-expanded", "true");
        // (after the fade-in starts: the panel is visibility: hidden until then)
        if (event?.detail === 0) {
            requestAnimationFrame(() => requestAnimationFrame(() => {
                if (isOpen()) aboutClose?.focus({ preventScroll: true });
            }));
        }
    }

    function closeAbout() {
        if (!isOpen()) return;

        aboutOverlay.classList.remove("open");
        document.body.style.overflow = "";
        aboutButton?.setAttribute("aria-expanded", "false");
        aboutButton?.focus({ preventScroll: true });
    }

    aboutButton?.addEventListener("click", openAbout);
    aboutClose?.addEventListener("click", closeAbout);

    aboutOverlay?.addEventListener("click", event => {
        if (event.target === aboutOverlay) closeAbout();
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && isOpen()) closeAbout();
    });


    /* =========================================
       SAME-ORIGIN LINKS IN PWA
    ========================================== */

    const isStandalone =
        window.matchMedia(
            "(display-mode: standalone)"
        ).matches ||
        window.navigator.standalone === true;


    if (isStandalone) {

        document.addEventListener(
            "click",
            function (event) {

                const link =
                    event.target.closest(
                        "a[href]"
                    );


                if (!link) {
                    return;
                }


                const href =
                    link.getAttribute("href");


                if (
                    !href ||
                    href.startsWith("#") ||
                    href.startsWith("mailto:") ||
                    href.startsWith("tel:")
                ) {
                    return;
                }


                const targetUrl =
                    new URL(
                        link.href,
                        window.location.href
                    );


                if (
                    targetUrl.origin !==
                    window.location.origin
                ) {
                    return;
                }


                event.preventDefault();

                window.location.href =
                    targetUrl.href;

            }
        );
    }

})();