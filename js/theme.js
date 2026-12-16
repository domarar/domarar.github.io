// =====================================================
// Dómarar 3.3 – light and dark for the whole website
//
// The device's preference at first; the sun / moon button in the site
// header (.theme-toggle) overrides it and is remembered. The theme is
// set on <html> (data-theme) by a small script in each page's <head>
// before the first paint, so nothing flashes; this file keeps it in
// step afterwards: the toggle, the browser's theme colour and a change
// of the device's preference (followed until the person chooses).
// Every surface – pages, referee profiles, Leikskýrsla, Samanburður,
// menus and panels – reads the same variables (css/v3.css).
// =====================================================

const SiteTheme = (() => {
    const KEY = "domarar.theme";
    const BAR = { dark: "#0b0e11", light: "#ffffff" };
    const media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

    const stored = () => {
        try {
            const value = localStorage.getItem(KEY);
            return value === "light" || value === "dark" ? value : null;
        } catch (error) {
            return null;
        }
    };
    const system = () => (media?.matches ? "light" : "dark");
    const current = () => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

    function label(button) {
        const light = current() === "light";
        button.setAttribute("aria-pressed", String(light));
        button.title = light ? "Skipta yfir í dökkt útlit" : "Skipta yfir í ljóst útlit";
    }

    function apply(theme) {
        document.documentElement.dataset.theme = theme;
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[theme]);
        document.querySelectorAll(".theme-toggle").forEach(label);
    }

    function toggle() {
        const next = current() === "light" ? "dark" : "light";
        try { localStorage.setItem(KEY, next); } catch (error) { /* private mode: this visit only */ }
        apply(next);
    }

    // Follow the device until the person chooses
    media?.addEventListener?.("change", () => { if (!stored()) apply(system()); });

    document.addEventListener("click", event => {
        if (event.target.closest(".theme-toggle")) toggle();
    });

    apply(stored() || system());

    return { current, toggle };
})();
