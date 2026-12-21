// =====================================================
// Fróðleikur – personal records on Dómaraprófíll (Dómarar 3.1)
//
// Five facts for the selected season (or Öll), computed in the browser
// from the match data the profile already uses. Nothing is written back:
// the source data is read as it is.
//
// All five count every match in which the person was part of the
// refereeing team: Dómari, Aðstoðardómari 1/2, Fjórði dómari or Vara
// aðstoðardómari (Varadómari). Fróðleikur is about career experiences
// as a team member, not responsibility for decisions – the Spjöld og
// víti section stays main-referee only.
//
//   Oftast í teymi með           – the colleague's on-field roles too
//   Dæmt flesta leiki á þessum velli
//   Dæmt flesta leiki hjá þessu liði – home and away; men's and women's
//                                  teams apart
//   Spjaldamesti leikurinn       – matches with a report:
//                                  YELLOW + SECOND_YELLOW + RED + EXPULSION,
//                                  team officials included. 3.6: each match
//                                  shows the person's role in it; a second
//                                  record, Spjaldamesti leikurinn sem
//                                  dómari, counts main-referee matches only
//                                  and is shown only when it is lower than
//                                  the overall record (never a duplicate).
//                                  Tied matches: main referee first, then
//                                  newest first
//   Flest mörk í dæmdum leik     – matches with a report: the official
//                                  result (shoot-outs are not part of it);
//                                  awarded results left out
//
// Observers and match delegates (Dómaraeftirlitsmaður) are not part of
// the refereeing team and count in none of the five facts. Only played matches count.
//
// Ties: every entry that shares a rank is kept. A TOPP 5 list holds all
// entries ranked 1–5 (competition ranking: 9, 9, 9, 7 → 1, 1, 1, 4), so
// it may hold more than five names. A record keeps every tied match.
// A fact with too little data (see MIN_*) is left out; with no facts at
// all the section is not shown.
// =====================================================

const ProfileFacts = (() => {
    const ON_FIELD_ROLES = new Set([
        "dómari", "referee",
        "aðstoðardómari 1", "assistant referee 1",
        "aðstoðardómari 2", "assistant referee 2",
        "fjórði dómari", "fourth official",
        "vara aðstoðardómari", "reserve assistant referee"
    ]);

    // Venue names that are the same ground under another (sponsor) name.
    // Only confirmed pairs belong here: { "old or alternative name":
    // "name shown" }. Uncertain pairs are never merged automatically –
    // the proposed list is kept for review (see the 3.1 notes).
    const VENUE_ALIASES = {};

    // A list fact needs a leader with at least this many matches; a record
    // needs at least this many eligible matches. Fewer says nothing.
    const MIN_LIST_COUNT = 2;
    const MIN_RECORD_MATCHES = 2;
    const TOP_RANK = 5;

    const CARD_EVENTS = new Set(["YELLOW", "SECOND_YELLOW", "RED", "EXPULSION"]);
    const GOAL_EVENTS = new Set(["GOAL", "OWN_GOAL", "PENALTY"]);

    const MONTHS = ["jan.", "feb.", "mar.", "apr.", "maí", "jún.", "júl.", "ágú.", "sep.", "okt.", "nóv.", "des."];

    const esc = value =>
        String(value ?? "").replace(/[&<>'"]/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
        }[char]));

    const roleKey = role => String(role || "").replace(/\s+/g, " ").trim().toLowerCase();
    const CENTRE_ROLES = new Set(["dómari", "referee"]);
    const clean = text => String(text || "").replace(/\s+/g, " ").trim();

    const isPlayed = game =>
        game.status ? game.status === "PLAYED" : new Date(game.date) < new Date();

    function venueName(facility) {
        const name = clean(facility);
        return VENUE_ALIASES[name] || name;
    }

    // "KFA Fullorðnir Karlar" is KSÍ's longer name for KFA: the suffix is
    // a category label, not another team. Men's and women's teams of one
    // club are different teams.
    function teamKey(name, gender) {
        const base = clean(name).replace(/\s+Fullorðnir\s+(Karlar|Konur)$/i, "");
        return { key: `${base}|${gender || ""}`, name: base, women: gender === "Female" };
    }

    const dateMs = game => new Date(game.date).getTime() || 0;

    function formatDate(game) {
        const date = new Date(game.date);
        if (Number.isNaN(date.getTime())) return "";
        const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Atlantic/Reykjavik", day: "numeric", month: "numeric", year: "numeric"
        }).formatToParts(date);
        const get = type => Number(parts.find(part => part.type === type)?.value);
        return `${get("day")}. ${MONTHS[get("month") - 1]} ${get("year")}`;
    }

    // Icelandic agreement: 1, 21, 31 … (not 11) take the singular
    function countWord(count, one, many) {
        return count % 10 === 1 && count % 100 !== 11 ? one : many;
    }
    const games = count => `${count} ${countWord(count, "leikur", "leikir")}`;

    // Count map → ranked entries (count desc, most recent first, name)
    function rank(map) {
        const entries = [...map.values()].sort((a, b) =>
            b.count - a.count ||
            b.last - a.last ||
            a.label.localeCompare(b.label, "is")
        );
        let previous = null;
        entries.forEach((entry, index) => {
            entry.rank = previous && previous.count === entry.count ? previous.rank : index + 1;
            previous = entry;
        });
        return entries;
    }

    function listFact(map) {
        const ranked = rank(map);
        if (!ranked.length || ranked[0].count < MIN_LIST_COUNT) return null;
        return {
            leaders: ranked.filter(entry => entry.rank === 1),
            top: ranked.filter(entry => entry.rank <= TOP_RANK)
        };
    }

    function add(map, key, label, game, extra = {}) {
        const entry = map.get(key) || { key, label, count: 0, last: 0, ...extra };
        entry.count += 1;
        entry.last = Math.max(entry.last, dateMs(game));
        map.set(key, entry);
    }

    // Tied matches: newest first; with { centreFirst } (Spjaldamesti
    // leikurinn, 3.6) matches as main referee come before the others, each
    // group newest first – the lead match is then a centre-referee match
    // whenever one shares the record
    function recordFact(candidates, { centreFirst = false } = {}) {
        if (candidates.length < MIN_RECORD_MATCHES) return null;
        const best = Math.max(...candidates.map(item => item.value));
        if (best <= 0) return null;
        const matches = candidates
            .filter(item => item.value === best)
            .sort((a, b) => (centreFirst ? Number(Boolean(b.centre)) - Number(Boolean(a.centre)) : 0) || dateMs(b.game) - dateMs(a.game));
        return { value: best, matches };
    }

    function goalTotal(report) {
        const home = report?.homeTeamResult?.current;
        const away = report?.awayTeamResult?.current;
        if (!Number.isInteger(home) || !Number.isInteger(away)) return null;
        const total = home + away;
        // An awarded result (e.g. a 3–0 forfeit) has a score but no goals
        const goalEvents = (report.events || []).filter(event =>
            GOAL_EVENTS.has(event.eventType?.fcdName) && event.matchPhase?.fcdName !== "PEN"
        ).length;
        if (total > 0 && goalEvents === 0) return null;
        return { total, home, away };
    }

    function cardTotal(report) {
        return (report.events || []).filter(event => CARD_EVENTS.has(event.eventType?.fcdName)).length;
    }

    // games: the person's matches for the selected season (all roles);
    // reportsById: Map id → match report for their main-referee matches
    function compute(personName, personGames, reportsById) {
        const colleagues = new Map();
        const venues = new Map();
        const teams = new Map();
        const cardRecords = [];
        const goalRecords = [];
        const seen = new Set();

        personGames.forEach(game => {
            const id = String(game.id);
            if (seen.has(id) || !isPlayed(game)) return;
            seen.add(id);

            const officials = game.officials || [];
            const mine = officials.filter(official => official.name === personName);
            const onField = mine.some(official => ON_FIELD_ROLES.has(roleKey(official.role)));
            if (!onField) return;
            const centre = mine.some(official => CENTRE_ROLES.has(roleKey(official.role)));

            const names = new Set(
                officials
                    .filter(official => official.name && official.name !== personName && ON_FIELD_ROLES.has(roleKey(official.role)))
                    .map(official => clean(official.name))
            );
            names.forEach(name => add(colleagues, name, name, game));

            const venue = venueName(game.facility);
            if (venue) add(venues, venue, venue, game);

            [[game.home], [game.away]].forEach(([team]) => {
                if (!clean(team)) return;
                const info = teamKey(team, game.gender);
                add(teams, info.key, info.name, game, { women: info.women });
            });

            const report = reportsById.get(id);
            if (!report) return;
            cardRecords.push({ game, value: cardTotal(report), centre });
            const goals = goalTotal(report);
            if (goals) goalRecords.push({ game, value: goals.total, score: goals });
        });

        // Gender labels only when the list mixes men's and women's teams
        const teamFact = listFact(teams);
        if (teamFact) {
            const mixed = teamFact.top.some(entry => entry.women) && teamFact.top.some(entry => !entry.women);
            teamFact.mixed = mixed;
        }

        return {
            colleague: listFact(colleagues),
            venue: listFact(venues),
            team: teamFact,
            cards: recordFact(cardRecords, { centreFirst: true }),
            // Main-referee matches only (null when never main referee or
            // too few such matches with a report)
            cardsCentre: recordFact(cardRecords.filter(item => item.centre)),
            goals: recordFact(goalRecords)
        };
    }

    // ---------- rendering ----------
    let uid = 0;

    // Team logos from the match data (3.3)
    const logo = src => (src ? `<img class="rp-fact-logo" src="${esc(src)}" alt="" loading="lazy" decoding="async">` : "");

    function teamLabel(entry, fact) {
        if (!fact.mixed) return esc(entry.label);
        return `${esc(entry.label)} <span class="rp-fact-tag">${entry.women ? "kvk" : "kk"}</span>`;
    }

    function listHtml(kind, title, fact, label = entry => esc(entry.label)) {
        if (!fact) return "";
        const id = `rp-fact-${kind}-${++uid}`;
        const lead = fact.leaders[0];
        const others = fact.leaders.length - 1;
        const tie = others > 0 ? `<span class="rp-fact-tie">+${others} ${"jafnt"}</span>` : "";
        const expandable = fact.top.length > 1;

        const head = `
            <span class="rp-fact-value">${label(lead, fact)}${tie}</span>
            <span class="rp-fact-count">${games(lead.count)}</span>`;

        return `
            <div class="rp-fact" data-fact="${kind}">
                <span class="rp-fact-label">${title}</span>
                ${expandable ? `
                <button type="button" class="rp-fact-main rp-fact-toggle" aria-expanded="false" aria-controls="${id}">
                    ${head}
                    <span class="v3-chevron" aria-hidden="true"></span>
                </button>
                <ol class="rp-fact-list" id="${id}" hidden aria-label="${title} – TOPP ${TOP_RANK}">
                    ${fact.top.map(entry => `
                        <li class="rp-fact-item${entry.rank === 1 ? " is-leader" : ""}">
                            <span class="rp-fact-rank">${entry.rank}</span>
                            <span class="rp-fact-name">${label(entry, fact)}</span>
                            <span class="rp-fact-item-count">${entry.count}</span>
                        </li>`).join("")}
                </ol>` : `
                <div class="rp-fact-main">${head}</div>`}
            </div>`;
    }

    function matchButton(item, kind, value, roleOf) {
        const game = item.game;
        const role = roleOf ? clean(roleOf(game)) : "";
        const middle = kind === "goals" ? `${item.score.home}–${item.score.away}` : "–";
        const text = `${logo(game.homeLogo)}${esc(teamDisplayName(game.home))} ${middle} ${esc(teamDisplayName(game.away))}${logo(game.awayLogo)}`;
        const fallback = {
            home: game.home, away: game.away, homeLogo: game.homeLogo, awayLogo: game.awayLogo,
            score: game.homeScore != null && game.awayScore != null ? `${game.homeScore} - ${game.awayScore}` : ""
        };
        const roleHtml = role ? `<span class="rp-fact-role">${esc(role)}</span>` : "";
        return { text, attrs: `data-fact-report="${esc(game.id)}" data-fact-fallback="${esc(JSON.stringify(fallback))}" aria-label="Leikskýrsla: ${esc(teamDisplayName(game.home))} – ${esc(teamDisplayName(game.away))}, ${esc(formatDate(game))}${role ? `, ${esc(role)}` : ""}"`, date: formatDate(game), role: roleHtml, value };
    }

    function recordHtml(kind, title, fact, unit, roleOf = null) {
        if (!fact) return "";
        const id = `rp-fact-${kind}-${++uid}`;
        const [lead, ...rest] = fact.matches;
        const valueText = unit(fact.value);
        const main = matchButton(lead, kind, valueText, roleOf);

        return `
            <div class="rp-fact" data-fact="${kind}">
                <span class="rp-fact-label">${title}</span>
                <button type="button" class="rp-fact-main rp-fact-match" ${main.attrs}>
                    <span class="rp-fact-value">${main.text}<span class="rp-fact-date">${main.date}${main.role}</span></span>
                    <span class="rp-fact-count">${valueText}</span>
                    <span class="v3-chevron is-right" aria-hidden="true"></span>
                </button>
                ${rest.length ? `
                <button type="button" class="rp-fact-more rp-fact-toggle" aria-expanded="false" aria-controls="${id}">
                    Jafnt í ${fact.matches.length} leikjum
                    <span class="v3-chevron" aria-hidden="true"></span>
                </button>
                <ul class="rp-fact-list is-matches" id="${id}" hidden>
                    ${rest.map(item => {
                        const button = matchButton(item, kind, valueText, roleOf);
                        return `
                        <li>
                            <button type="button" class="rp-fact-item rp-fact-match" ${button.attrs}>
                                <span class="rp-fact-name">${button.text}</span>
                                <span class="rp-fact-date">${button.date}${button.role}</span>
                                <span class="v3-chevron is-right" aria-hidden="true"></span>
                            </button>
                        </li>`;
                    }).join("")}
                </ul>` : ""}
            </div>`;
    }

    // options.venueLogo(venue) → { src, club } when the data names one home
    // club for the venue (js/referee-profile.js); otherwise no logo.
    // options.roleOf(game) → the person's role(s) in a match ("Dómari", "AD1", …)
    function render(facts, { venueLogo = () => null, roleOf = null } = {}) {
        const venueLabel = entry => {
            const club = venueLogo(entry.label);
            return club ? `${logo(club.src)}${esc(entry.label)}` : esc(entry.label);
        };
        const cardUnit = n => `${n} ${countWord(n, "spjald", "spjöld")}`;
        // The main-referee record only when it differs from the overall one
        // (lower); equal or missing → the overall record alone
        const centre = facts.cards && facts.cardsCentre && facts.cardsCentre.value < facts.cards.value
            ? facts.cardsCentre
            : null;
        const parts = [
            listHtml("colleague", "Oftast í teymi með", facts.colleague),
            listHtml("venue", "Dæmt flesta leiki á þessum velli", facts.venue, venueLabel),
            listHtml("team", "Dæmt flesta leiki hjá þessu liði", facts.team, teamLabel),
            recordHtml("cards", "Spjaldamesti leikurinn", facts.cards, cardUnit, roleOf),
            recordHtml("cards-centre", "Spjaldamesti leikurinn sem dómari", centre, cardUnit, roleOf),
            recordHtml("goals", "Flest mörk í dæmdum leik", facts.goals, n => `${n} ${countWord(n, "mark", "mörk")}`)
        ].filter(Boolean);

        if (!parts.length) return "";

        return `
            <section class="rp-section rp-facts" aria-labelledby="rp-facts-title">
                <h2 class="rp-section-title" id="rp-facts-title">Fróðleikur</h2>
                <div class="rp-facts-grid">${parts.join("")}</div>
            </section>`;
    }

    // Toggles and match reports inside the section
    function bind(root) {
        root.querySelectorAll(".rp-fact-toggle").forEach(button => {
            button.addEventListener("click", () => {
                const list = document.getElementById(button.getAttribute("aria-controls"));
                const open = button.getAttribute("aria-expanded") !== "true";
                button.setAttribute("aria-expanded", String(open));
                button.classList.toggle("is-open", open);
                button.querySelector(".v3-chevron")?.classList.toggle("is-up", open);
                if (list) list.hidden = !open;
            });
        });
        root.querySelectorAll("[data-fact-report]").forEach(button => {
            button.addEventListener("click", event => {
                if (typeof MatchReport === "undefined") return;
                let fallback = null;
                try { fallback = JSON.parse(button.dataset.factFallback || "null"); } catch (error) { fallback = null; }
                MatchReport.open(button.dataset.factReport, fallback, { keyboard: event.detail === 0 });
            });
        });
    }

    return { compute, render, bind, formatDate, venueName, VENUE_ALIASES, ON_FIELD_ROLES };
})();
