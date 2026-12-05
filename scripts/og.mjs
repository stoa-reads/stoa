// Draws the link-preview images (1200x630 JPEG) for each book topic, so a shared shelf link shows
// its own name instead of the generic Stoa card. Same look as site/img/og.png: night-blue sky,
// Literata headline, the colonnade along the bottom. Words come from site/books.json only.
//
//   node scripts/og.mjs            writes site/img/og/<topic>.jpg
//
// Needs Playwright with Chromium (dev only; nothing here runs on the site). Run it after a topic is
// added or renamed; test/og.test.mjs fails when a card is missing, stale or over 200 KB.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const file = (p) => fileURLToPath(new URL(p, root));
const data = JSON.parse(readFileSync(file('site/books.json'), 'utf8'));

const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const font = (p) => `data:font/woff2;base64,${readFileSync(file(p)).toString('base64')}`;
const colonnade = `data:image/svg+xml;base64,${readFileSync(file('site/img/colonnade.svg'))
  .toString('base64')}`;
// The mark's own <style> paints it dark blue for light pages; here it sits on night blue, so drop it.
const mark = readFileSync(file('brand/stoa-mark.svg'), 'utf8').replace(/<style>.*?<\/style>/s, '');

/**
 * What each topic's card says: the shelf's own label as the headline, under "A shelf on Stoa", so
 * any label reads as English ("Lives", "The Stoics"). No book count: it would go stale.
 */
export function cards(topics = data.topics) {
  return topics.map((t) => ({
    id: t.id,
    path: `site/img/og/${t.id}.jpg`,
    headline: t.label,
    line: 'Good books, picked by hand, with questions to talk about.',
  }));
}

/** What the cards on disk say, so a test can tell when a label changed and they need redrawing. */
export const MANIFEST = 'site/img/og/cards.json';
export const manifest = (list = cards()) => `${JSON.stringify(Object.fromEntries(list.map((c) => [c.id, c.headline])), null, 2)}\n`;

export function html({ headline, line }) {
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Literata;src:url(${font('site/fonts/literata.woff2')}) format('woff2-variations');font-weight:200 900}
@font-face{font-family:Literata;font-style:italic;src:url(${font('site/fonts/literata-italic.woff2')}) format('woff2-variations');font-weight:200 900}
@font-face{font-family:Inter;src:url(${font('site/fonts/inter.woff2')}) format('woff2-variations');font-weight:100 900}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;color:#fff;font-family:Inter,sans-serif;
  background:repeating-linear-gradient(115deg,rgba(255,255,255,.035) 0 90px,transparent 90px 200px),
  linear-gradient(160deg,#25335e 0%,#141c3a 45%,#0e1430 100%)}
.top{position:absolute;left:82px;right:82px;top:68px;display:flex;align-items:center;justify-content:space-between}
.brand{display:flex;align-items:center;gap:22px;font:600 52px/1 Literata,serif}
.brand svg{width:54px;height:54px;color:#9fb3ff}
.site{font-size:21px;color:#aab5d6}
.main{position:absolute;left:82px;right:82px;top:176px;display:flex;flex-direction:column;gap:18px}
.kicker{font-size:24px;letter-spacing:.01em;color:#9fb3ff}
h1{margin-left:-2px;font:600 ${headline.length > 22 ? 68 : 84}px/1.05 Literata,serif;letter-spacing:-.01em}
h1 em{font-style:italic;font-weight:400;color:#b8c6ff}
p{font-size:28px;color:#c9d2ee}
.cols{position:absolute;left:0;right:0;bottom:0;height:210px;background:#1d2a55;
  -webkit-mask:url(${colonnade}) repeat-x 0 0/360px 210px;mask:url(${colonnade}) repeat-x 0 0/360px 210px}
</style><body>
<div class="top"><div class="brand">${mark.replace('<svg', '<svg aria-hidden="true"')}Stoa</div><div class="site">stoareads.com/books</div></div>
<div class="main"><div class="kicker">A shelf on Stoa</div>
<h1>${esc(headline)}<em>.</em></h1>
<p>${esc(line)}</p></div>
<div class="cols"></div></body>`;
}

/** The site's own card (site/img/og.png): the wordmark and the tagline, over the colonnade. */
export const HOME_LINE = 'Where great minds meet';
export function homeHtml() {
  return html({ headline: HOME_LINE, line: '' })
    .replace('<div class="kicker">A shelf on Stoa</div>', '')
    .replace('<p></p>', '')
    .replace(/>\s*Stoa<\/div><div class="site">stoareads\.com\/books<\/div>/, '>StoaReads</div><div class="site">stoareads.com</div>')
    .replace(/font:600 \d+px\/1\.05 Literata/, 'font:600 88px/1.05 Literata')
    .replace('top:176px', 'top:190px');
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--home')) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(homeHtml(), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(file('site/img/og.png'), await page.screenshot({ type: 'png' }));
  console.log('wrote site/img/og.png');
  await browser.close();
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  mkdirSync(file('site/img/og'), { recursive: true });
  for (const card of cards()) {
    await page.setContent(html(card), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    // Everything that reads has to clear the colonnade (it starts 210px from the bottom).
    const bottom = await page.evaluate(() => document.querySelector('.main').getBoundingClientRect().bottom);
    if (bottom > 630 - 210 - 12) throw new Error(`${card.id}: text runs into the colonnade (${bottom}px)`);
    writeFileSync(file(card.path), await page.screenshot({ type: 'jpeg', quality: 86 }));
    console.log('wrote', card.path);
  }
  writeFileSync(file(MANIFEST), manifest());
  await browser.close();
}
