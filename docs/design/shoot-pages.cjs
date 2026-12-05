// Serves a preview dir (docs/design/preview.mjs) and shoots pages at 390 and 1366, light and dark.
// SITE=<dir> OUT=<dir> PAGES=/books/history/x,/book/y node docs/design/shoot-pages.cjs
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const site = process.env.SITE;
const server = http.createServer((req, res) => {
  let f = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
server.listen(8812, async () => {
  const b = await chromium.launch();
  const out = process.env.OUT;
  fs.mkdirSync(out, { recursive: true });
  for (const page of process.env.PAGES.split(','))
    for (const w of [390, 1366])
      for (const scheme of ['light', 'dark']) {
        const p = await b.newPage({ viewport: { width: w, height: w === 390 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: scheme });
        // COVERS=<dir> holds <cover id>.jpg files: Open Library covers are served from it, and any cover
        // not in it fails as it would if Open Library had none, so the shot shows the empty sunk block.
        await p.route('https://covers.openlibrary.org/**', (r) => {
          const id = (r.request().url().match(/b\/id\/(\d+)/) || [])[1];
          const f = id && process.env.COVERS && path.join(process.env.COVERS, `${id}.jpg`);
          return f && fs.existsSync(f) ? r.fulfill({ path: f, contentType: 'image/jpeg' }) : r.fulfill({ status: 404, body: '' });
        });
        // Google Books jackets come from COVERS/g-<volume id>.jpg the same way (the sandbox can't reach Google).
        await p.route('https://books.google.com/books/content**', (r) => {
          const id = new URL(r.request().url()).searchParams.get('id');
          const f = id && process.env.COVERS && path.join(process.env.COVERS, `g-${id}.jpg`);
          return f && fs.existsSync(f) ? r.fulfill({ path: f, contentType: 'image/jpeg' }) : r.fulfill({ status: 404, body: '' });
        });
        // The app's query reading (search.js) is never called from a shot: it fails as if the app were down.
        await p.route('https://stoareads.app/**', (r) => r.fulfill({ status: 503, body: '' }));
        await p.goto(`http://localhost:8812${page}`, { waitUntil: 'networkidle' });
        await p.evaluate(() => document.querySelectorAll('img[loading=lazy]').forEach((i) => (i.loading = 'eager')));
        await p.waitForLoadState('networkidle');
        await p.evaluate(() => document.fonts.ready);
        if (process.env.WAIT) await p.waitForTimeout(Number(process.env.WAIT));
        const name = page.replace(/^\/|\/$/g, '').replace(/[/?=&+]+/g, '-').replace(/-$/, '');
        await p.screenshot({ path: `${out}/${name}-${w}-${scheme}-fold.png` });
        await p.screenshot({ path: `${out}/${name}-${w}-${scheme}.png`, fullPage: true });
        await p.close();
      }
  await b.close();
  server.close();
});
