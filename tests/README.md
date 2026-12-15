# Browser tests

Automated checks for the domarar.is frontend redesign: 1107 checks in twenty-three suites.
They are development tooling only. The site never loads anything from this folder.

| Suite | File | Checks | Covers |
|---|---|---|---|
| core | `core.test.js` | 97 | Search and day-view parity with production, desktop "Allir leikir" day filter, interactions, mobile date bar, no horizontal overflow, cards/sidebar/contrast (no statistics panel), mobile filter sheet, stats page |
| round3 | `round3.test.js` | 89 | Scoreboard cards and their states, search field, standings (Stöðutöflur opens straight on the table – Besta deild karla, current season – remembers the last competition and season during the visit, falls back to Besta deild karla when a season lacks the competition, no back arrow; knockout cups excluded from the dropdown), referee profile, "Hverjir dæma hvar?", deep links, shared design tokens |
| vs | `vs.test.js` | 44 | Production parity on the sample week (desktop + mobile): played/upcoming card states, VS button and "Samanburður", team form, previous meetings, previous-match card, closing; complete/partial/unassigned referee teams |
| seasons | `seasons.test.js` | 18 | No hard-coded seasons: every generated standings season is offered (also without the index file); a simulated 2027 season (fake clock + synthetic games in the browser only) reaches search, competition names, Leikskýrsla, standings, referee profiles and the statistics page |
| layout | `layout.test.js` | 41 | Desktop homepage layout on the sample week: three columns from 1440px (Dómarar dagsins · matches · Næstu leikir, equal 300px sidebars, 1720px page/header), two columns at 1100–1439px, no sidebars below; wide match cards kept; live resize transitions; left-column day/search/"Sýna alla"; no referee statistics and no referee-stats.json request; no page footer since 3.2.3 – the KSÍ attribution is in Um Dómarar and the page ends with the layout's 48px padding |
| stats | `stats.test.js` | 84 | Hverjir dæma hvar?: header width equal to the homepage (no shift between pages), content 1180px and centred, compact season dropdown filled from the data, rows not stretched, opened referee as a compact Tölfræði | Dómari | Meðaltal deildar table (values from the data, neutral colours, actions underneath, coverage note when reports are missing; desktop + mobile), solid green competition/role, four figures (Leikir, Gul / leik, Rauð / leik, Víti / leik) equal to referee-stats.json for every season and competition, coverage note only when reports are missing; Allar keppnir opens on TOPP 20 with the role selector shown (Dómari / AD / Fjórði across all competitions), leaving it restores the previous role; mobile season dropdown at the top (heading kept for screen readers), 2 × 2 figures, floating role bar matching the homepage day bar |
| statsnav | `statsnav.test.js` | 45 | Dómaraprófíll and Leikjasaga in an opened row (desktop + mobile): the URL holds season/competition/role/opened referee; Leikjasaga lists exactly the matches behind the count (every role; Allar keppnir TOPP 20 and Dómari / AD / Fjórði, each ranking equal to the archive counts); "Til baka", Escape, browser back/forward and reload all return to the same view and scroll; profile round trip via the match page; shared links; fallbacks; homepage profile unchanged |
| nav | `nav.test.js` | 92 | Navigation header on both main pages, 320px–1920px: from 1440px logo on the page's left edge, "Leikir" at the left edge of the match cards, menu on the right edge; one-row header with no overlap at 768–1439px; identical positions on both pages; phones: brand row plus a compact Leikir / Hverjir dæma hvar? tab row with the active section in solid green, stats heading hidden on screen, floating day/role bars kept, Stöðutöflur through its own button, tabs navigate, Leikjasaga covers the header; the (i) button replaces the hamburger menu on both pages – a 24px outlined SVG in the same header position, opening Um Dómarar directly (×, backdrop and Escape close it, keyboard focus handled), no menu panel left, Stöðutöflur in the desktop navigation and the phone's Staðan button |
| report | `report.test.js` | 38 | Leikskýrsla (js/match-report.js) on desktop + mobile: no LEIKJASAGA heading above the name; every score in Leikjasaga opens that match's report above the list; ×, Escape, browser back and swipe close it back to Leikjasaga at the same scroll position, with no stray history entries; keyboard focus; a played match without a report shows the teams and a note; homepage report unchanged (no history entry, ×, Escape, swipe); tighter space around Tímabil |
| icons | `icons.test.js` | 32 | One shared SVG chevron (css/v3.css) on desktop + mobile: 18px, neutral grey, no text glyphs or decoration; down/up for dropdowns, the Allir leikir filter, search year sections, Sýna alla and ranking rows (turning up when open); right for competition links, Samanburður, Leikskýrsla, Dómaraprófíll, Leikjasaga; left for Til baka (Leikjasaga, referee profile); native selects still work |
| profile | `profile.test.js` | 44 | Dómaraprófíll (desktop + mobile): competition stages merged for the profile only (Besta deild + Efri/Neðri hluti, Lengjudeild + Umspil, 2. deild kvenna + A/B/C úrslit, Mjólkurbikar + Undankeppni/Forkeppni/Aðalkeppni), no organiser prefixes, "Gatorade bikarinn" shortened, men's and women's kept apart – checked against a hand-written table for every name in the data; for several referees, every season and Öll tímabil: total = sum of rows = matches in the data, each role once per row, roles add up to the role cards; green active season, no Hlutverk heading or "Tímabilið" labels, the "Byggt á" note only when reports are missing, Deila hidden but kept; Spjöld og víti: Gul / Rauð / Víti per leik as three stacked full-width rows of equal size, values recomputed from the reports with the Hverjir dæma hvar? rules (two decimals), card icons without glow, the four totals kept underneath; statistical consistency: no double-counted dismissals (SECOND_YELLOW is one event, EXPULSION only for team officials), missed/saved penalties are separate PENALTY_FAILED events counted on both pages, profile values equal Hverjir dæma hvar? |
| facts | `facts.test.js` | 75 | Dómarar 3.1: every official in the match data has a profile (all roles incl. observers and delegates – observer and Match Delegate: full role name Dómaraeftirlitsmaður, card label Eftirlitsmaður, the data unchanged, a match counted once per person; deep link, name menu, search, Hverjir dæma hvar?); initials without a photograph, no DÓMARI label, classification only when known; one role card per role (English/Icelandic merged), Spjöld og víti only for people who have been main referee; Fróðleikur checked against an independent recount from the archive and match reports for several people, every season and Öll (TOPP 5 with ties, tied records); all five facts count every on-field role (Dómari, AD1, AD2, Fjórði dómari, Vara aðstoðardómari), observer and delegate matches count for none; synthetic cases: competition ranking, roles, played/duplicate matches, Fullorðnir suffix and men's/women's teams, cards incl. team officials, awarded results and shoot-outs left out, thresholds; TOPP 5 toggle, every Fróðleikur match link (records and tied matches) opens Leikskýrsla in front of the profile (hit-tested), closing it keeps the profile's scroll and expanded lists, Escape closes only the topmost panel, desktop + mobile layout |
| redcards | `redcards.test.js` | 19 | Red-card rules (Gul spjöld = YELLOW, Seinna gula = SECOND_YELLOW, Rauð spjöld = RED + EXPULSION, Rauð / leik = (RED + EXPULSION + SECOND_YELLOW) / match reports) against every match report: event counts, no duplicate events, one dismissal event per person and match; referee-stats.json (Hverjir dæma hvar?) equals an independent recount for every season, league and referee (appearances, reports = denominator, totals, averages); every main referee's profile in every season and Öll tímabil: totals and rates equal the recount, EXPULSION counted once, Rauð / leik reconciles with Rauð spjöld + Seinna gula, the "Byggt á X af Y" note; profile and Hverjir dæma hvar? agree on the same matches; a match in games.json and the archive counts once; Leikskýrsla labels team officials' second yellows and red cards Liðsstjórn |
| statsrows | `statsrows.test.js` | 27 | Hverjir dæma hvar?: standard competition ranking (1, 1, 3, 4, 4, 6) in every season, competition and role, desktop + mobile, order within ties kept; every joint leader has the green number 1 and the green bar; bars 8px, rounded, proportional to the highest count, others darker grey; counts equal referee-stats.json; several referee rows open at once, each on its own, kept in the URL and after a reload, reset by role, competition or season |
| profilenav | `profilenav.test.js` | 19 | Dómaraprófíll links (from Hverjir dæma hvar? and direct): no homepage frame on a throttled connection (every animation frame), loading frame at once, archive download starts with games.json and once, no standings download; browser back restores season, competition, role, every expanded referee and scroll; forward and reload reopen the profile; Til baka; a direct link's Til baka shows the homepage; an unknown name shows the homepage |
| eventlists | `eventlists.test.js` | 22 | Spjöld og víti on Dómaraprófíll: Seinna gula, Rauð spjöld and Víti open a compact match list (Gul spjöld and cards with 0 do not), one list at a time, desktop + mobile; for every main referee, every season and Öll tímabil: main-referee matches only, one row per match, newest first, date, competition, teams and event count, list sum = card value, same definitions as the totals; no extra report downloads; a row opens Leikskýrsla in front of the profile (hit-tested), closing it keeps the season, the open list and the scroll |
| seasonbar | `seasonbar.test.js` | 7 | Season selector on Dómaraprófíll at 280–1440px: "Öll tímabil" for all seasons in the pills and the dropdown; the horizontal pills wherever they fit at their natural size, a compact dropdown (16px text) otherwise; no wrapping, sideways overflow or small text; a season and Öll tímabil give the same matches with either control; resizing switches modes and keeps the season |
| namemenu | `namemenu.test.js` | 25 | Dómarar 3.2.1, official names on Leikir: a click or tap on any name (every role, also Dómarar dagsins) opens the name menu and never searches or opens a profile by itself – with Chrome's touch events and with Safari on iOS's event order (the click reports pointerType "mouse", WebKit bug 282988, emulated hover follows); desktop hover still opens it as a shortcut, a click pins it, Enter opens it from the keyboard; one menu at a time, the name again or a tap/click outside closes it, an accidental click outside does nothing else, a scroll does not close it; inside the screen for every name at 320–430px; returning from Sýna alla leiki or Sjá prófíl (browser back, Til baka, Escape, the search's ×, forward and back, a Leikskýrsla on the way) restores the day, filters, search, open year sections and the same match card at the same place; match cards identical to production |
| sidebars | `sidebars.test.js` | 24 | Dómarar 3.2.2, with a fake clock and a games.json built in memory from archived matches. Næstu leikir: always the next five matches after the current time (later today included, by kickoff, all competitions and genders), unchanged by every day tab, gender, competition filter and search; a passed kickoff leaves by the timer, midnight moves the day links, new match data shows at once, fewer than five / none, the link still opens the match's day, the refresh replaces only that panel; 1440px and 1200px. Dómarar dagsins: Sjá leikspjald as the third choice (match cards keep two), goes to the row's match card by match id – a referee with two matches the same day gets each – smooth scroll, brief green outline that fades, no reload / search / profile / history entry, every day tab, a competition filter or search that hides the card is cleared. Hverjir dæma hvar? rail: Karlar / Konur headings larger and brighter, more space and a faint divider, competitions indented, active green and colours unchanged; phones identical to production |
| badges | `badges.test.js` | 8 | Bríet Bragadóttir: KSÍ Milliríkjadómari and FIFA dómari badges, the same logos, styling and position as Jóhann Ingi Jónsson's, without a photograph (initials), desktop + mobile; every other entry in the profile list unchanged from production |
| branding | `branding.test.js` | 104 | Dómarar 3.2.3. The wordmark SVG: one solid white path, no gradients / filters / strokes / images, transparent background, no surrounding whitespace, Version B proportions, under 20 kB. Header on Leikir, Hverjir dæma hvar? and with Stöðutöflur open (768–1920px): the wordmark replaces the app icon, DÓMARAR and the subtitle, no glow or shadow; from 1100px the wordmark starts at the match-card column, the three links sit together at its right end (Stöðutöflur ends with the match cards), spacing between the links as before, (i) on the right edge; one centre line, header ≤ 66px, identical on every view, no sideways scrolling. Phones 320–430px: wordmark readable on the (i) row, tabs under it, header ≤ 104px, nothing clipped. Hverjir dæma hvar?: large heading gone but kept for screen readers, Tímabil right-aligned on the Dómari / AD / Fjórði / TOPP 10 row, rail level with the content, tablet and phone order, the season still switches. App icon, home-screen icon, favicon and manifest unchanged from production |
| season | `season.test.js` + `season_sim.py` | 78 | Dómarar 3.2.4: seasons that start in December and competitions followed by KSÍ competition type (Reykjavíkurmót, Lengjubikar). Pipeline (needs Python 3; set PYTHON if it is not on the path): the real build_referee_stats.py / generate_standings.py / ksi_competitions.py on copies of data/ – production statistics and standings unchanged; a December 2026 match of KSÍ season 2027 counted once, in 2027 only, with cards (second yellow as red), penalties (shoot-out excluded), averages, roles and career totals; a newly completed match and corrections to referee, score and report flow through; records without a season field mean the year of their date; 2026 stays the default season until a 2027 league exists, then 2027 with Reykjavíkurmót after the leagues; standings tables per group with clean names; official team lists (`fetch_competition_teams.py`, KSÍ replaced by a fake): teams that have not played listed at zero, lists kept per group, knockout stages never asked, lists not matching the fixtures left out, stored lists not fetched again, a 2026 list changes nothing; which competitions are followed (adult only, backfill gate for 2026 and older). Frontend on the simulated data: Leikir card name, Stöðutöflur (season, Karlar / Konur grouping, Lengjubikar with the leagues), profile (2027 selectable, 2026 default, groups combined), Tölfræði rail and table, search year sections, and JS / Python parity of the season and name rules |
| v325 | `v325.test.js` | 75 | Dómarar 3.2.5, with a fake clock (2031, browser in another time zone) and the archive served without real matches from that date on. Dómarar dagsins: always today in Icelandic time, unchanged by day tabs, the competition filter and search, both empty states, midnight rollover. Næstu leikir: the next five by kickoff, no played or called-off matches, independent of the day tab; the whole row is a button (hover as before) that goes to the match's card by match id – its day selected (also beyond the five day tabs, with no tab selected), search and hiding filters cleared, smooth scroll, a brief green outline that fades, no overlay or history entry. Stöðutöflur: Reykjavíkurmót / Lengjubikar groups kept apart, Úrslit stages shown as knockout (no table), Lengjubikar league divisions kept as tables; a page left open fetches newer tables and a new season when the panel is opened again. Dómarateymi (1440 / 1280 / 1024px, phones 390 / 360): no box behind the main referee, one green for every role in the same capitals, the main referee's name 15–20% larger and bolder, labels and names in aligned columns, every name a profile link. Profile cards (officials, observers, delegates): solid dark surfaces, separation and text contrast. Search placeholder fits at 320–1920px. Search-result filter: the Allir leikir dropdown (desktop) and filter sheet (phones) list Karlar / Konur and the competitions in the results for every season, counts and year sections follow, the query is kept, the sidebars are untouched. Dómaraprófíll Keppnir (real data; a referee, an assistant, an observer and a delegate in 2026, 2024 and Öll tímabil): every row opens its matches in the Leikjasaga design – as many as its count, grouped as the profile groups them, newest first, every role in Icelandic, adding up to an independent recount; a score opens Leikskýrsla on top, Escape / back return to the same list (competition, season, scroll), then close the list only; desktop and phone; the card otherwise identical to production |

## Testing strategy

Run the tests that match the change, not the whole suite after every adjustment.

| Change | Tests |
|---|---|
| Colours, fonts, spacing | Visual review (screenshots, `node preview.js` on desktop and phone) and smoke checks; the suite that owns the component if it measures colours or sizes |
| Layout | Targeted desktop and mobile checks for the affected views (e.g. `layout`, `core`, `branding`, the release suite) |
| Functionality | The suites that cover the feature (e.g. `sidebars` for Næstu leikir / Dómarar dagsins, `namemenu` for names, `round3` for standings, `nav` for navigation) |
| Statistics | Calculation and data validation: `profile`, `facts`, `redcards`, `stats`, `statsrows`, `eventlists`, `season` |
| Data and database pipeline | Comprehensive validation: `season` (pipeline simulation), `redcards`, `facts`, plus checks against KSÍ for anything new |
| Production release | The full suite (`npm test`) once, on the exact final release candidate commit |

- During preview work, add or update checks in the release's own suite (e.g. `v325.test.js`) and run that plus the affected suites.
- Never remove a test or weaken a check without the owner's approval. When a check fails because the real data has moved on (a new season, new matches), make the test hermetic (fake clock, filtered fixtures) instead of loosening it, and confirm the same failure on unmodified production code first.
- Tests must not depend on today's real data: pin "now" with a fake clock and serve fixtures through request interception.
- `node run.js <suite>` runs one suite. Two runners can run side by side with different `PREVIEW_PORT` / `BASELINE_PORT`.

## Requirements

- Node.js 18 or newer
- Google Chrome or Chromium. It is found automatically on Windows, macOS and Linux; otherwise set `CHROME_PATH`.
- git, with an `origin/main` ref available (or set `BASELINE_REF`)
- `tar` on the PATH (included in Windows 10+, macOS and Linux)

## Run

```sh
cd tests
npm install          # first time only (installs puppeteer-core)
npm test             # all suites
npm run test:core    # 97 checks
npm run test:round3  # 89 checks
npm run test:vs      # 44 checks
npm run test:seasons # 18 checks
npm run test:layout  # 41 checks
npm run test:stats   # 84 checks
npm run test:statsnav # 45 checks
npm run test:nav     # 92 checks
npm run test:report  # 38 checks
npm run test:icons   # 32 checks
npm run test:profile # 44 checks
npm run test:facts # 75 checks
npm run test:redcards # 19 checks
npm run test:statsrows # 27 checks
npm run test:profilenav # 19 checks
npm run test:eventlists # 22 checks
npm run test:seasonbar # 7 checks
npm run test:namemenu # 25 checks
npm run test:sidebars # 24 checks
npm run test:badges  # 8 checks
npm run test:branding # 104 checks
npm run test:season  # 78 checks (needs Python 3)
npm run test:v325    # 75 checks
```

## Phone preview

`node preview.js` serves this working tree on the local network for review in a desktop browser and on a phone (same Wi-Fi):

- port 8780: real data, as the site would show it today
- port 8781: the sample week from `sample-week.js`. Real archived matches are moved onto the five day tabs, covering played and upcoming cards and complete, partial and unassigned referee teams. It's built in memory only, and `vs.test.js` uses the same data.

The runner (`run.js`):

1. Exports the production baseline from git into a temporary folder. By default this is the merge-base of `HEAD` and `origin/main`, i.e. the code before the redesign.
2. Serves this working tree on port 8765 and the baseline on port 8766. Both serve the same `data/` folder, so only the frontend code differs.
3. Runs the suites, then stops the servers and deletes the temporary folder.

It exits with code 0 only when every check passes.

### Notes

- The tests never write to `data/` or any site file. Simulated fixtures (real archive games re-dated around today) exist only inside the test browser, via request interception.
- Some parity checks compare against the baseline, so ports 8765 and 8766 must be free.
- Optional environment variables: `CHROME_PATH`, `BASELINE_REF`, `PREVIEW_PORT`, `BASELINE_PORT`.
- `sidebars`, `namemenu`, `seasons` and `v325` serve the archive without real matches after their fake "today", and `season_sim.py` sets aside real records of season 2027 or later, so new real data does not change their results.
- To browse the site manually: `npm run serve`, then open http://127.0.0.1:8765/.
