// Shared settings for the browser test suites. No machine-specific paths:
// everything is resolved relative to this folder or taken from env vars.
const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(REPO_ROOT, "data");

const PREVIEW_PORT = Number(process.env.PREVIEW_PORT || 8765);
const BASELINE_PORT = Number(process.env.BASELINE_PORT || 8766);

// Chrome/Chromium used by puppeteer-core. Set CHROME_PATH to override.
function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = {
    win32: [
      path.join(process.env.PROGRAMFILES || "", "Google/Chrome/Application/chrome.exe"),
      path.join(process.env["PROGRAMFILES(X86)"] || "", "Google/Chrome/Application/chrome.exe"),
      path.join(process.env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"),
    ],
    darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
    linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
  }[process.platform] || [];
  const found = candidates.find(p => p && fs.existsSync(p));
  if (!found) throw new Error("Chrome not found. Set CHROME_PATH to your Chrome/Chromium executable.");
  return found;
}

module.exports = {
  REPO_ROOT,
  DATA_DIR,
  PREVIEW: `http://127.0.0.1:${PREVIEW_PORT}/`,
  BASELINE: `http://127.0.0.1:${BASELINE_PORT}/`,
  PREVIEW_PORT,
  BASELINE_PORT,
  CHROME_PATH: findChrome(),
  readData: file => JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")),
};
