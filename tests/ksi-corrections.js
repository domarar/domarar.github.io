// The documented statistical corrections (data/ksi-corrections.json) for
// the test suites – the same rules as ksi_corrections.py and
// js/ksi-corrections.js, so a check can count what the website counts.
// A correction whose events are missing or changed throws: a test never
// passes because a correction silently hid something.
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./config");

const FILE = path.join(DATA_DIR, "ksi-corrections.json");
const DATA = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : { corrections: [] };
const BY_MATCH = new Map();
for (const c of DATA.corrections || []) BY_MATCH.set(String(c.matchId), [...(BY_MATCH.get(String(c.matchId)) || []), c]);

const type = e => String(e?.eventType?.fcdName || "").toUpperCase();

function verify(report, corrections) {
  const events = new Map((report.events || []).map(e => [e.eventId, e]));
  for (const c of corrections) for (const listed of c.events) {
    const e = events.get(listed.eventId);
    if (!e || type(e) !== listed.type.toUpperCase()) throw new Error(`correction ${c.id}: event ${listed.eventId} missing or changed in report ${report.id}`);
  }
}

// The report's events as counted: shoot-out → phase PEN, excluded → left out
function statisticalEvents(report) {
  const corrections = BY_MATCH.get(String(report.id)) || [];
  if (!corrections.length) return report.events || [];
  verify(report, corrections);
  const ids = action => new Set(corrections.filter(c => c.action === action).flatMap(c => c.events.map(e => e.eventId)));
  const shootout = ids("shootout"), excluded = ids("excludeFromStatistics");
  return (report.events || []).filter(e => !excluded.has(e.eventId))
    .map(e => (shootout.has(e.eventId) ? { ...e, matchPhase: { fcdName: "PEN" } } : e));
}

module.exports = { CORRECTIONS: DATA.corrections || [], BY_MATCH, statisticalEvents, verify };
