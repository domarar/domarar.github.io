// Local network preview for reviewing the redesign on desktop and phone.
// usage: node preview.js            (from the tests folder)
//
//   :8780  real data – exactly what the site would show today
//   :8781  sample week – real archived matches moved onto the five day
//          tabs: played and upcoming cards, complete, partial and
//          unassigned referee teams (see sample-week.js). Built in memory
//          for the preview only; no data file is changed.
//
// Both listen on all interfaces so a phone on the same Wi-Fi can open them.
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const { sampleWeek } = require("./sample-week");

const ROOT = path.resolve(__dirname, "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2" };


function serve(port, sample) {
  http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    if (sample && p === "/data/games.json") {
      res.writeHead(200, { "Content-Type": TYPES[".json"], "Cache-Control": "no-store" });
      return res.end(JSON.stringify(sampleWeek()));
    }
    const file = path.join(ROOT, p);
    if (!path.resolve(file).startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end("not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  }).listen(port, "0.0.0.0");
}

serve(8780, false);
serve(8781, true);

const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === "IPv4" && !i.internal).map(i => i.address);
for (const ip of ips) {
  console.log(`real data:   http://${ip}:8780/`);
  console.log(`sample week: http://${ip}:8781/`);
}
