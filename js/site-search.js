// =====================================================
// Search – shared by Leikir and Hverjir dæma hvar? (3.6)
//
// TeamNames.display(name): the name as shown. KSÍ's data names some
// teams by their registration ("<club> Fullorðnir Karlar" / "… Konur",
// seasons 2022–2025); the suffix is left out wherever a name is shown.
// Display only: the data, team ids, keys and every comparison keep the
// original name. Men's and women's teams stay apart as everywhere on the
// site (by the match's gender / competition, not by the name).
//
// SiteSearch.suggestions(value, games): the search suggestions (the
// Leikir rules, unchanged: referees, teams, competitions) as
// { label, term } – label as shown, term what the search runs with. A
// team shown without its suffix searches by the short name when the
// search's own matching (substring from 3 letters) still finds the
// original; shorter names keep the original as the term.
//
// SiteSearch.attachLink(...): the header search on pages without the
// match list (Hverjir dæma hvar?) – the same suggestions from the match
// data the page loads on the first letter typed (nothing before); a
// suggestion or Enter opens the results on Leikir (index.html#domari=…).
// =====================================================

const TeamNames = (() => {
    const SUFFIX = /\s+Fullorðnir\s+(Karlar|Konur)\s*$/i;
    function display(name) {
        const text = String(name ?? "");
        const short = text.replace(SUFFIX, "");
        return short.trim() ? short : text;
    }
    // "konur" / "karlar" for a suffixed name, else ""
    function suffixGender(name) {
        const match = String(name ?? "").match(SUFFIX);
        return match ? match[1].toLowerCase() : "";
    }
    return { display, suffixGender };
})();

const SiteSearch = (() => {
    function rawSuggestions(value, games) {
        const searchText = value
            .toLowerCase()
            .trim();

        if (searchText.length < 1) {
            return [];
        }

        const refereeNames = new Set();
        const teams = new Set();
        const competitions = new Set();

        (games || []).forEach(game => {

            // REFEREES
            (game.officials || []).forEach(official => {
                const fullName = (official.name || "").trim();

                if (!fullName) {
                    return;
                }

                const normalizedFullName = fullName.toLowerCase();

                const firstName = normalizedFullName
                    .split(/\s+/)[0];

                const hasMultipleWords =
                    searchText.includes(" ");

                const matches = hasMultipleWords
                    ? normalizedFullName.startsWith(searchText)
                    : firstName.startsWith(searchText);

                if (matches) {
                    refereeNames.add(fullName);
                }
            });


            // TEAMS
            const home = (game.home || "").trim();
            const away = (game.away || "").trim();

            [home, away].forEach(team => {
                if (!team) {
                    return;
                }

                const normalizedTeam = team.toLowerCase();

                if (normalizedTeam.startsWith(searchText)) {
                    teams.add(team);
                }
            });


            // COMPETITIONS
            const competition = (game.competition || "").trim();

            if (competition) {
                const normalizedCompetition =
                    competition.toLowerCase();

                if (normalizedCompetition.includes(searchText)) {
        competitions.add(competition);
    }
            }
        });


        const refereeResults = Array.from(refereeNames)
            .sort((a, b) => a.localeCompare(b, "is"));

        const teamResults = Array.from(teams)
            .sort((a, b) => a.localeCompare(b, "is"));

        const competitionResults = Array.from(competitions)
        .sort((a, b) => {
            const yearA = a.match(/\b20\d{2}\b/);
            const yearB = b.match(/\b20\d{2}\b/);

            const numericYearA = yearA ? Number(yearA[0]) : 9999;
            const numericYearB = yearB ? Number(yearB[0]) : 9999;

            // Current/no-year competition first,
            // then newest seasons first
            if (numericYearA !== numericYearB) {
                return numericYearB - numericYearA;
            }

            return a.localeCompare(b, "is");
        });


        // Keep very short searches mainly referee-focused
        if (searchText.length === 1) {
            return refereeResults.slice(0, 5);
        }


        const exactTeams = teamResults.filter(
        team => team.toLowerCase() === searchText
    );

    const exactCompetitions = competitionResults.filter(
        competition => competition.toLowerCase() === searchText
    );

    const otherTeams = teamResults.filter(
        team => team.toLowerCase() !== searchText
    );

    const otherCompetitions = competitionResults.filter(
        competition => competition.toLowerCase() !== searchText
    );

    return [
        ...exactTeams,
        ...exactCompetitions,
        ...refereeResults,
        ...otherTeams,
        ...otherCompetitions
    ].slice(0, 8);

    }

    // The placeholder: the full wording where it fits, else the longest
    // variant that fits the field, so it is never cut off. The field's
    // aria-label keeps the full wording; the font stays at 16px (iOS zooms
    // into smaller inputs).
    const PLACEHOLDERS = [
        "Leita að dómara, liði, keppni eða eftirlitsmanni…",
        "Dómari, lið, keppni eða eftirlitsmaður…",
        "Dómari, lið, keppni, eftirlitsmaður…",
        "Dómari, lið eða eftirlitsmaður…",
        "Dómari, lið, eftirlitsmaður…",
        "Dómari, lið, keppni…",
        "Dómari, lið…",
        "Leita…"
    ];
    let canvas = null;

    function fitPlaceholder(input) {
        if (!input) return;
        const style = getComputedStyle(input, "::placeholder");
        const field = getComputedStyle(input);
        const room = input.clientWidth -
            parseFloat(field.paddingLeft) - parseFloat(field.paddingRight) - 2;
        if (!(room > 0)) return;
        const context = (canvas ||= document.createElement("canvas")).getContext("2d");
        context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const text = PLACEHOLDERS.find(item => context.measureText(item).width <= room) ||
            PLACEHOLDERS[PLACEHOLDERS.length - 1];
        if (input.placeholder !== text) input.placeholder = text;
    }

    const esc = value => String(value ?? "").replace(/[&<>'"]/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
    }[char]));

    function suggestions(value, games) {
        const items = [];
        const seen = new Set();
        for (const name of rawSuggestions(value, games)) {
            const label = TeamNames.display(name);
            const term = label !== name && label.trim().length >= 3 ? label : name;
            if (seen.has(term)) continue;
            seen.add(term);
            items.push({ label, term, gender: label !== name ? TeamNames.suffixGender(name) : "" });
        }
        // Two different teams shown alike (e.g. KÁ and KÁ Fullorðnir Konur
        // as "KÁ"): the suffixed one names its side
        return items.map(item => item.gender && items.some(other => other !== item && other.label === item.label)
            ? { label: `${item.label} (${item.gender})`, term: item.term }
            : { label: item.label, term: item.term });
    }

    function suggestionsHtml(items) {
        return items.map(item => `
                        <button
                            type="button"
                            class="search-suggestion"
                            data-name="${esc(item.term)}"
                        >
                            ${esc(item.label)}
                        </button>
                    `).join("");
    }

    // Header search on a page without the match list
    function attachLink({ loadGames, target = term => `index.html#domari=${encodeURIComponent(term)}`, beforeLeave = null } = {}) {
        const input = document.getElementById("search-input");
        const clear = document.getElementById("search-clear");
        const list = document.getElementById("search-suggestions");
        const backdrop = document.getElementById("search-backdrop");
        if (!input || !list) return;
        let timer = 0;

        const fit = () => fitPlaceholder(input);
        fit();
        window.addEventListener("resize", fit);
        document.fonts?.ready.then(fit);

        const hide = () => {
            clearTimeout(timer);
            list.hidden = true;
            list.innerHTML = "";
            if (backdrop) backdrop.hidden = true;
        };
        const go = term => {
            term = String(term || "").trim();
            if (!term) return;
            hide();
            beforeLeave?.();
            location.href = target(term);
        };

        input.addEventListener("input", () => {
            clearTimeout(timer);
            if (clear) clear.hidden = input.value === "";
            timer = setTimeout(async () => {
                const value = input.value.trim();
                if (!value) { hide(); return; }
                let games = [];
                try {
                    games = (await loadGames()) || [];
                } catch (error) {
                    console.error("Villa við að sækja leikjagögn:", error);
                }
                if (value !== input.value.trim()) return;
                const items = suggestions(value, games);
                if (!items.length) { hide(); return; }
                list.innerHTML = suggestionsHtml(items);
                list.hidden = false;
                if (backdrop) backdrop.hidden = false;
            }, 220);
        });

        input.addEventListener("keydown", event => {
            if (event.key === "Enter") {
                event.preventDefault();
                go(input.value);
            } else if (event.key === "Escape") {
                if (!list.hidden) hide();
                else { input.value = ""; if (clear) clear.hidden = true; }
            }
        });

        list.addEventListener("click", event => {
            const button = event.target.closest(".search-suggestion");
            if (button) go(button.dataset.name);
        });

        backdrop?.addEventListener("click", hide);

        clear?.addEventListener("click", () => {
            input.value = "";
            clear.hidden = true;
            hide();
            input.focus();
        });
    }

    return { suggestions, suggestionsHtml, attachLink, rawSuggestions, fitPlaceholder, PLACEHOLDERS };
})();

// A team's name as shown (display only – see TeamNames above)
function teamDisplayName(name) {
    return TeamNames.display(name);
}
