// Minimal static server for the tests.
// usage: node serve.js <root> <port> [dataRoot]
// When dataRoot is given, /data/* is served from it (so the production
// baseline and the preview are compared on identical data).
const http = require("http"), fs = require("fs"), path = require("path");

function startServer(root, port, dataRoot = null) {
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".ico": "image/x-icon" };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    let base = root;
    if (dataRoot && p.startsWith("/data/")) { base = dataRoot; p = p.slice("/data".length); }
    const file = path.join(base, p);
    if (!path.resolve(file).startsWith(path.resolve(base))) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end("not found"); }
      res.writeHead(200, { "Content-Type": types[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(port, "127.0.0.1", () => resolve(server)));
}

module.exports = { startServer };

if (require.main === module) {
  const [root, port = "8765", dataRoot] = process.argv.slice(2);
  if (!root) { console.error("usage: node serve.js <root> <port> [dataRoot]"); process.exit(1); }
  startServer(path.resolve(root), Number(port), dataRoot ? path.resolve(dataRoot) : null)
    .then(() => console.log(`serving ${root} on http://127.0.0.1:${port}`));
}
