// Documented statistical corrections to KSÍ match reports
// (data/ksi-corrections.json; Python mirror: ksi_corrections.py, used by
// build_referee_stats.py). KSÍ's report files are never changed:
//
//   KsiCorrections.ready()            – loads the corrections once
//   KsiCorrections.forStatistics(r)   – a corrected copy for counting:
//       shootout              → the events get phase PEN (not penalties
//                               awarded, not goals – the existing rules)
//       excludeFromStatistics → the events are left out
//   KsiCorrections.forDisplay(r)      – a copy for the match report:
//       shootout              → moved out of the timeline to
//                               r.ksiShootout { events, note } (no result inferred)
//       excludeFromStatistics → kept, with event.ksiCorrection { note }
//   KsiCorrections.source(r)          – the KSÍ report behind a corrected copy
//
// A correction only applies while every listed event is still in the report
// with its recorded type, so a changed KSÍ report is never corrected blindly.
const KsiCorrections = (() => {
    const SOURCE = Symbol("ksiSource");
    let byMatch = new Map();
    let loading = null;

    function ready() {
        if (!loading) {
            loading = fetch("data/ksi-corrections.json", { cache: "no-cache" })
                .then(response => (response.ok ? response.json() : { corrections: [] }))
                .catch(() => ({ corrections: [] }))
                .then(data => {
                    byMatch = new Map();
                    (data.corrections || []).forEach(correction => {
                        const key = String(correction.matchId);
                        byMatch.set(key, [...(byMatch.get(key) || []), correction]);
                    });
                    return byMatch;
                });
        }
        return loading;
    }

    const typeOf = event => String(event?.eventType?.fcdName || "").toUpperCase();

    // The corrections that apply to this report (all listed events present, same type)
    function applicable(report) {
        const list = report ? byMatch.get(String(report.id)) : null;
        if (!list) return [];
        const events = new Map((report.events || []).map(event => [event.eventId, event]));
        return list.filter(correction => (correction.events || []).every(listed => {
            const event = events.get(listed.eventId);
            const ok = event && typeOf(event) === String(listed.type).toUpperCase();
            if (!ok) console.warn(`KSÍ correction ${correction.id} not applied: event ${listed.eventId} changed`);
            return ok;
        }));
    }

    function eventIds(corrections, action) {
        return new Set(corrections.filter(c => c.action === action).flatMap(c => c.events.map(e => e.eventId)));
    }

    function withSource(copy, report) {
        Object.defineProperty(copy, SOURCE, { value: source(report), enumerable: false });
        return copy;
    }

    function source(report) {
        return (report && report[SOURCE]) || report;
    }

    function forStatistics(report) {
        const corrections = applicable(source(report));
        if (!corrections.length) return report;
        const shootout = eventIds(corrections, "shootout");
        const excluded = eventIds(corrections, "excludeFromStatistics");
        const events = (source(report).events || [])
            .filter(event => !excluded.has(event.eventId))
            .map(event => (shootout.has(event.eventId) ? { ...event, matchPhase: { fcdName: "PEN" }, ksiCorrection: corrections.find(c => c.action === "shootout") } : event));
        return withSource({ ...source(report), events }, report);
    }

    function forDisplay(report) {
        const original = source(report);
        const corrections = applicable(original);
        if (!corrections.length) return original;
        const shootout = eventIds(corrections, "shootout");
        const excluded = new Map(corrections.filter(c => c.action === "excludeFromStatistics")
            .flatMap(c => c.events.map(e => [e.eventId, c])));
        const kicks = (original.events || []).filter(event => shootout.has(event.eventId));
        const events = (original.events || [])
            .filter(event => !shootout.has(event.eventId))
            .map(event => (excluded.has(event.eventId) ? { ...event, ksiCorrection: excluded.get(event.eventId) } : event));
        const copy = { ...original, events };
        if (kicks.length) copy.ksiShootout = { events: kicks, correction: corrections.find(c => c.action === "shootout") };
        return withSource(copy, original);
    }

    return { ready, forStatistics, forDisplay, source };
})();
