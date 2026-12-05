// Serves site/ with docs/design at /design/ and shoots components.html at 390 and 1366, light and dark.
// COVERS=<dir> points at the prototype covers. OUT=<dir> for the PNGs.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '../..');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = u.startsWith('/design/covers/') ? path.join(process.env.COVERS, path.basename(u)) : u.startsWith('/design/') ? path.join(root, 'docs', u) : path.join(root, 'site', u);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
server.listen(8811, async () => {
  const b = await chromium.launch();
  const out = process.env.OUT;
  fs.mkdirSync(out, { recursive: true });
  for (const w of [390, 1366])
    for (const scheme of ['light', 'dark']) {
      const p = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
      await p.goto('http://localhost:8811/design/components.html', { waitUntil: 'networkidle' });
      await p.evaluate(() => document.querySelectorAll('img[loading=lazy]').forEach((i) => (i.loading = 'eager')));
      await p.waitForLoadState('networkidle');
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: `${out}/components-${w}-${scheme}.png`, fullPage: true });
      if (w === 1366) {
        await p.click('[aria-controls=m-subjects]');
        await p.waitForTimeout(200);
        await p.screenshot({ path: `${out}/menu-subjects-${w}-${scheme}.png` });
      } else {
        await p.click('[data-sheet=sheet-menu]');
        await p.waitForTimeout(200);
        await p.screenshot({ path: `${out}/menu-sheet-${w}-${scheme}.png` });
      }
      await p.close();
    }
  await b.close();
  server.close();
});
