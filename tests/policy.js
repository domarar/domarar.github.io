// The approved statistics policy (decided 2026-12-19), written for the tests
// independently of js/competitions.js: Reykjavíkurmót matches stay visible
// (match lists, standings, search) but never count in referee statistics,
// rankings, profiles or Fróðleikur. Lengjubikar and the cups do count.
//
// RM.type / RM.name are plain strings so they can be passed into page.evaluate;
// there: const counts = g => !(new RegExp(RM.type, "i").test(g.competitionType || "") || new RegExp(RM.name, "i").test(g.competition || ""));
const RM = { type: "^Reykjavíkurmót", name: "^(Reykjavíkurmót|RM)\\b" };
const isReykjavikurmot = g => new RegExp(RM.type, "i").test(g.competitionType || "") || new RegExp(RM.name, "i").test(g.competition || "");
const countsInStatistics = g => !isReykjavikurmot(g);
module.exports = { RM, isReykjavikurmot, countsInStatistics };
