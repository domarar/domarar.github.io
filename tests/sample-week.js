// Sample week for reviewing match cards in the off-season.
//
// Real archived matches (27 Aug – 1 Sep 2026) are moved onto the five day
// tabs so every card state can be reviewed. Built in memory only: no data
// file is read for writing or changed. Used by preview.js (port 8781) and
// vs.test.js.
//
//   day  real date(s)   state
//   -2   27 Aug         played
//   -1   28 Aug         played; one match with no referee team recorded
//    0   29 Aug         14:00–15:00 played, 16:00–17:00 upcoming (VS)
//   +1   30 Aug         upcoming: complete, partial and unassigned teams
//   +2   31 Aug, 1 Sep  upcoming: unassigned and partial teams
//
// "Upcoming" = the result is removed, exactly as games.json lists a fixture
// (status FIXTURE, no score, own id). "Partial" keeps the first officials only (the
// referee, or the referee and first assistant), as when KSÍ has published
// part of a team. Times of day are the real kickoff times.
const fs = require("fs");
const path = require("path");

const DAY_MS = 864e5;

function sampleWeek(archivePath = path.join(__dirname, "..", "data", "archive.json"), now = Date.now()) {
  const archive = JSON.parse(fs.readFileSync(archivePath, "utf8"));
  const byDay = {};
  archive.games.forEach(g => (byDay[g.date.slice(0, 10)] ||= []).push(g));
  Object.values(byDay).forEach(list => list.sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id))));

  const iso = offset => new Date(now + offset * DAY_MS).toISOString().slice(0, 10);
  const moveTo = (g, offset) => ({ ...g, date: iso(offset) + g.date.slice(10) });
  // Upcoming sample matches get their own id: the real result of the same
  // match stays in the archive under the real id, and form / previous
  // meetings must find that one (as they would for a real fixture).
  const asFixture = g => ({ ...g, id: `${g.id}-sample`, status: "FIXTURE", liveStatus: null, homeScore: null, awayScore: null });
  const keep = (g, n) => ({ ...g, officials: (g.officials || []).slice(0, n) });

  const games = [];

  // -2: played
  (byDay["2026-08-27"] || []).forEach(g => games.push(moveTo(g, -2)));

  // -1: played; the last match without a recorded team ("Dómarateymi ekki skráð")
  (byDay["2026-08-28"] || []).forEach((g, i, list) =>
    games.push(moveTo(i === list.length - 1 ? keep(g, 0) : g, -1)));

  // today: early kickoffs played, later ones still to come
  (byDay["2026-08-29"] || []).forEach(g => {
    const upcoming = g.date.slice(11, 13) >= "16";
    games.push(moveTo(upcoming ? asFixture(g) : g, 0));
  });

  // +1: upcoming – complete, partial (referee + AD1), unassigned
  (byDay["2026-08-30"] || []).forEach((g, i) => {
    let fixture = asFixture(g);
    if (i === 1) fixture = keep(fixture, 2);
    if (i === 2) fixture = keep(fixture, 0);
    games.push(moveTo(fixture, 1));
  });

  // +2: upcoming – unassigned, and one with only the referee published
  [...(byDay["2026-08-31"] || []), ...(byDay["2026-09-01"] || [])].forEach((g, i) => {
    const fixture = keep(asFixture(g), i === 0 ? 1 : 0);
    games.push(moveTo(fixture, 2));
  });

  return {
    updatedAt: new Date(now).toISOString(),
    date: iso(0),
    dateFrom: iso(-2),
    dateTo: iso(6),
    games,
  };
}

module.exports = { sampleWeek };
