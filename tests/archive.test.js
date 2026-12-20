// The nightly archive run (.github/workflows/update-archive.yml + archive_merge.py),
// simulated by archive_sim.py: the workflow's own steps on copies of this
// tree's data/, against a simulated KSÍ API built from the archived data.
//
// Checks that a nightly run keeps every archived match (also backfilled
// competitions it does not follow), never replaces a recorded score with a
// missing one but applies KSÍ's score changes, never adds an excluded match
// again, keeps the KSÍ corrections intact, still refuses to write anything on
// an incomplete or faulty API response, and in January updates both years.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { REPO_ROOT } = require("./config");

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  — " + detail : ""}`); };

function python() {
  const candidates = [process.env.PYTHON, "python3", "python", "py"].filter(Boolean);
  for (const exe of candidates) {
    try { execFileSync(exe, ["-c", "import sys; assert sys.version_info >= (3, 8)"], { stdio: "ignore" }); return exe; } catch (e) { /* next */ }
  }
  throw new Error("Python 3 not found. Set PYTHON to the interpreter.");
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), "domarar-archive-"));
try {
  const out = execFileSync(python(), [path.join(__dirname, "archive_sim.py"), REPO_ROOT, work], { maxBuffer: 64 << 20, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  const sim = JSON.parse(out.toString("utf8"));
  sim.checks.forEach(c => check(c.name, c.ok, c.detail));
  check("enough scenarios ran", sim.checks.length >= 30, `${sim.checks.length} checks`);
} catch (error) {
  check("archive simulation runs", false, String(error.stderr || error.message).slice(-600));
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
