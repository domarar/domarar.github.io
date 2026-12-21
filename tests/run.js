// Runs the browser test suites against two local servers:
//   preview  – this working tree                     (PREVIEW_PORT, default 8765)
//   baseline – production code before the redesign   (BASELINE_PORT, default 8766)
//
// The baseline is exported from git into a temporary folder and removed
// afterwards. It serves this tree's data/ folder, so both sides are compared on
// identical data and only the frontend code differs.
//
// usage: node run.js [core|round3|vs|seasons|layout|stats|statsnav|nav|report|icons|profile|facts|redcards|statsrows|profilenav|eventlists|seasonbar|namemenu|sidebars|badges|branding|season|v325|v33|theme33|y2022|archive|v36]  (default: all suites)
// env:   BASELINE_REF  git ref for the baseline
//                      (default: merge-base of HEAD and origin/main)
//        CHROME_PATH, PREVIEW_PORT, BASELINE_PORT – see config.js
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { REPO_ROOT, DATA_DIR, PREVIEW_PORT, BASELINE_PORT } = require("./config");
const { startServer } = require("./serve");

const SUITES = { core: "core.test.js", round3: "round3.test.js", vs: "vs.test.js", seasons: "seasons.test.js", layout: "layout.test.js", stats: "stats.test.js", statsnav: "statsnav.test.js", nav: "nav.test.js", report: "report.test.js", icons: "icons.test.js", profile: "profile.test.js", facts: "facts.test.js", redcards: "redcards.test.js", statsrows: "statsrows.test.js", profilenav: "profilenav.test.js", eventlists: "eventlists.test.js", seasonbar: "seasonbar.test.js", namemenu: "namemenu.test.js", sidebars: "sidebars.test.js", badges: "badges.test.js", branding: "branding.test.js", season: "season.test.js", v325: "v325.test.js", v33: "v33.test.js", theme33: "theme33.test.js", y2022: "y2022.test.js", archive: "archive.test.js", v36: "v36.test.js" };

const git = (...args) => execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();

function exportBaseline(ref) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "domarar-baseline-"));
    const tarFile = path.join(dir, "baseline.tar");
    // data/ is not exported: the baseline server reads this tree's data/ instead.
    execFileSync("git", ["archive", "--format=tar", "-o", tarFile, ref, "--", ".", ":(exclude)data"], { cwd: REPO_ROOT });
    execFileSync("tar", ["-xf", "baseline.tar"], { cwd: dir });
    fs.rmSync(tarFile);
    return dir;
}

function runSuite(file) {
    return new Promise(resolve => {
        const child = spawn(process.execPath, [path.join(__dirname, file)], { stdio: "inherit", cwd: __dirname });
        child.on("exit", code => resolve(code ?? 1));
    });
}

(async () => {
    const requested = process.argv[2];
    const selected = requested ? [requested] : Object.keys(SUITES);
    if (selected.some(name => !SUITES[name])) {
        console.error(`Unknown suite "${requested}". Use one of: ${Object.keys(SUITES).join(", ")}`);
        process.exit(1);
    }

    const ref = process.env.BASELINE_REF || git("merge-base", "HEAD", "origin/main");
    console.log(`Baseline: ${ref}`);

    const baselineDir = exportBaseline(ref);
    const servers = [];
    let failed = false;

    try {
        servers.push(await startServer(REPO_ROOT, PREVIEW_PORT));
        servers.push(await startServer(baselineDir, BASELINE_PORT, DATA_DIR));

        for (const name of selected) {
            console.log(`\n=== ${name} (${SUITES[name]}) ===`);
            const code = await runSuite(SUITES[name]);
            if (code !== 0) failed = true;
        }
    } finally {
        servers.forEach(server => server.close());
        fs.rmSync(baselineDir, { recursive: true, force: true });
    }

    console.log(failed ? "\nSome checks failed." : "\nAll suites passed.");
    process.exit(failed ? 1 : 0);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
