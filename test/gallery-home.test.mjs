// The Gallery Home (WS-19, DESIGN-C §4.1), now the Reading Room's rollback: STOA_READING_ROOM=0 builds it at /.
// Discover, the live /, is tested in reading-room.test.mjs. And and the search suggestions' engine (site/search.js suggest()).
import { KEPT } from '../scripts/gallery-genre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, galleryHome } from '../scripts/books.mjs';
import { homeMain, spotlightIndex, H1, LEDE, PICKS_MAX } from '../scripts/gallery-home.mjs';

const on = build(undefined, undefined, undefined, { gallery: true });
// Only the pages these tests read are kept from the two other builds, so each whole build can be freed before the
// next one starts: three whole builds held at once ran this file out of heap at 7.9k works (Theo, Forge, wide net W3d).
const off = { files: { 'site/index.html': build(undefined, undefined, undefined, { gallery: false }).files['site/index.html'] } };
const page = build(undefined, undefined, undefined, { gallery: true, readingRoom: false }).files['site/index.html'];
const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'));

test('/ is Discover; the Gallery Home is the rollback, and the old Home is still there without the Gallery', () => {
  assert.ok(on.files['site/index.html'].includes('/css/reading-room.css'));
  assert.ok(page.includes('/css/gallery.css') && !page.includes('core.css'));
  assert.ok(!off.files['site/index.html'].includes('/css/gallery.css'));
  assert.ok(off.files['site/index.html'].includes('<!-- books:home -->'));
});

test('rollback Home: the six sections come in the spec order, each with its copy, and no clubs (WS-23)', () => {
  const order = ['<h1 id="title">', 'id="picks-title"', 'id="subjects-title"', 'id="new-title"', 'id="spot-title"'].map((s) => main.indexOf(s));
  assert.ok(order.every((n) => n > 0), String(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(main.includes(`<h1 id="title">${H1}</h1><p class="lede">${LEDE}</p>`));
  assert.match(main, /<form class="hs" action="\/browse" method="get" role="search">[\s\S]*?placeholder="Search books"/);
  // Clubs left .com in WS-23: no club feature or copy. A book's own words may say "club" (the daily Spotlight's why line
  // for How to Read a Book does), so the Spotlight's book text is left out of the check.
  const copy = main.replace(/<section class="w sec" aria-labelledby="spot-title">[\s\S]*?<\/section>/, '');
  assert.ok(!/club/i.test(copy), 'clubs left .com in WS-23');
  assert.ok(main.includes('<a class="lnk" href="/browse?sort=new">Browse all</a>'));
  // Collections sit between subjects and New, and "All picks" goes to its collection.
  assert.ok(main.indexOf('id="colls-title"') > main.indexOf('id="subjects-title"') && main.indexOf('id="colls-title"') < main.indexOf('id="new-title"'));
  assert.ok(main.includes('<a class="lnk" href="/collection/picks">All picks</a>'));
});

test('rollback Home: never a book without a verified cover, and Picks hold at most 12, each pick once', () => {
  assert.ok(!main.includes('cov-none'));
  const picks = main.slice(main.indexOf('id="picks-title"'), main.indexOf('id="subjects-title"'));
  const hrefs = [...picks.matchAll(/<a class="tile-a" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 6 && hrefs.length <= PICKS_MAX, String(hrefs.length));
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.ok(hrefs.every((h) => h.startsWith('/book/')));
  assert.equal((picks.match(/<p class="why">/g) || []).length, hrefs.length);
  const fresh = main.slice(main.indexOf('id="new-title"'), main.indexOf('id="spot-title"'));
  assert.ok(!fresh.includes('class="why"'));
  assert.ok([...fresh.matchAll(/<a class="tile-a" href="([^"]+)"/g)].every((m) => m[1].startsWith('/book/')));
});

test('rollback Home: subject tiles carry the same counts as their subject pages', () => {
  for (const [path, body] of Object.entries(on.files)) {
    const m = path.match(/^site\/subject\/([a-z-]+)\/index\.html$/);
    // The 13 subjects' pages only: a Genres v2 page joins home with its own block (SPEC-GENRES-SWITCH §2).
    if (!m || !KEPT.has(m[1])) continue;
    const n = body.match(/<p class="count(?:-l)?"[^>]*>([\d,]+) books?/)[1];
    assert.match(main, new RegExp(`<a href="/subject/${m[1]}">[^<]+<span>${n} book`), m[1]);
  }
});

test('the Spotlight changes once a day by the build date, the same all day', () => {
  assert.equal(spotlightIndex('2026-11-07', 10), spotlightIndex('2026-11-07T23:59:00Z', 10));
  assert.notEqual(spotlightIndex('2026-11-07', 10), spotlightIndex('2026-11-08', 10));
  assert.equal(spotlightIndex('2026-11-07', 0), -1);
  const spot = (day) => galleryHome([], { shelved: [], picks: {}, ranking: null, asOf: null, count: 1, counts: {}, day });
  assert.ok(!spot('2026-11-07').includes('spot-title')); // no picks with covers: no Spotlight, no Picks
  assert.ok(!spot('2026-11-07').includes('picks-title'));
});

test('empty sections are hidden; the fan needs three covers', () => {
  const html = homeMain({ count: 5, picks: [{ title: 'A', by: 'B', why: 'C', coverSrc: 'https://covers.openlibrary.org/b/id/1-M.jpg', path: '/books/x/a', subject: 'History' }], subjects: [], day: '2026-11-07' });
  assert.ok(!html.includes('class="fan"') && !html.includes('subjects-title') && !html.includes('new-title'));
  assert.match(html, /<ul class="rail few rail-why"/);
});

test('suggestions: a combobox and listbox wired on the hero and header fields, built on search.js', () => {
  const js = readFileSync(new URL('../site/gallery.js', import.meta.url), 'utf8');
  assert.match(js, /role', 'combobox'|setAttribute\('role', 'combobox'\)/);
  assert.match(js, /listbox/);
  assert.match(js, /import\('\/search\.js'\)/);
  const s = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(s, /export async function suggest\(/);
});

test('suggest() returns the best books and matching authors from the committed index, nothing under 2 characters', async () => {
  const site = new URL('../site', import.meta.url).pathname;
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    try {
      return { ok: true, json: async () => JSON.parse(readFileSync(site + url, 'utf8')) };
    } catch {
      return { ok: false, status: 404 };
    }
  };
  try {
    const { suggest } = await import('../site/search.js');
    const short = await suggest('c');
    assert.equal(short.books.length, 0);
    assert.ok(short.count > 1000);
    const caro = await suggest('caro');
    assert.ok(caro.books.length >= 1 && caro.books.length <= 5);
    assert.ok(caro.authors.some((a) => /Caro/.test(a)), JSON.stringify(caro.authors));
    const spqr = await suggest('spqr');
    assert.match(spqr.books[0].title, /SPQR/);
    const none = await suggest('zzzzqqqq');
    assert.equal(none.books.length, 0);
  } finally {
    globalThis.fetch = real;
  }
});

test('the first Picks cover is the one high-priority image; the fan covers wait (LCP, Vera flip baseline)', () => {
  const high = main.match(/<img[^>]*fetchpriority="high"[^>]*>/g) || [];
  assert.equal(high.length, 1);
  assert.ok(!high[0].includes('loading="lazy"'));
  assert.match(page, /<link rel="preconnect" href="https:\/\/covers.openlibrary.org" \/>/);
});

test('the high-priority cover is preloaded from <head>, ahead of the fonts (Juno, #201)', () => {
  const src = main.match(/<img [^>]*src="([^"]+)"[^>]*fetchpriority="high"/)[1];
  const head = page.slice(0, page.indexOf('</head>'));
  assert.ok(head.includes(`<link rel="preload" as="image" href="${src}" fetchpriority="high" />`));
  assert.ok(head.indexOf('as="image"') < head.indexOf('/fonts/'));
});
