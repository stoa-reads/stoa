// My books is My Shelf (SPEC-MY-SHELF-AND-CLUBS draft 2 §1, Juno): every string, the page's new address, the old
// addresses' 301s (kept forever, the query kept), the book links and "my books" in search. The API stays /api/me/books.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../worker/site.js';
import { pathClass } from '../worker/one-site.js';
import { siteHeader } from '../shared/discover/site-header.mjs';
import { goTo, shelfAsked } from '../site/search-sheet.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const exists = (p) => fs.existsSync(new URL(`../${p}`, import.meta.url));

test('header, phone header and phone menu say My Shelf, capital S, and link /me/shelf', () => {
  const h = siteHeader({ current: 'mybooks', app: '' });
  assert.match(h, /<a class="hd-a" href="\/me\/shelf" data-signed-in-only aria-current="page">My Shelf<\/a>/);
  assert.match(h, /<a class="pm-a" href="\/me\/shelf" data-signed-in-only aria-current="page">My Shelf<\/a>/);
  assert.doesNotMatch(h, /My books|\/me\/books/);
  assert.doesNotMatch(read('shared/discover/site-header.fixture.html'), /My books|\/me\/books/);
});

test('the page: h1 My Shelf, title "My Shelf, StoaReads", More for My Shelf, signed-out sign-in back to /me/shelf', () => {
  const lib = read('shared/library/library.js');
  // The host may name it (site.shelfName: the app keeps "My books" on a club's own domain); else My Shelf.
  assert.ok(lib.includes("site.shelfName.trim() : 'My Shelf';"));
  assert.equal((lib.match(/h\('h1', \{ class: 'lib-h1' \}, name\)/g) || []).length, 2);
  assert.ok(lib.includes("'aria-label': `More for ${name}`"));
  assert.doesNotMatch(lib.replace(/^\s*(\/\/|\*|\/\*).*$/gm, ''), /'My books'|More for My books|your books/);
  assert.ok(lib.includes('Opening your shelf…') && lib.includes('Couldn’t open your shelf.'));
  const rr = read('scripts/reading-room.mjs');
  assert.ok(rr.includes('<h1 class="lib-h1">My Shelf</h1>'));
  assert.ok(rr.includes('/api/session/start?to=%2Fme%2Fshelf'));
  if (exists('site/me/shelf/index.html')) {
    const page = read('site/me/shelf/index.html');
    assert.match(page, /<title>My Shelf, StoaReads<\/title>/);
    assert.doesNotMatch(page, /My books|href="\/me\/books/);
    assert.ok(!exists('site/me/books/index.html'), 'no page left at the old address');
  }
});

test('links point at /me/shelf: a saved book, a book not on Stoa’s shelf, the old Gallery header', () => {
  assert.ok(read('site/status.js').includes("a.setAttribute('href', '/me/shelf');"));
  assert.ok(read('site/my-books.js').includes('`${APP}/me/shelf/${encodeURIComponent(b.id)}`'));
  const g = read('scripts/gallery.mjs');
  assert.ok(g.includes('href="${APP}/me/shelf" data-signed-in-only>My Shelf</a>') && g.includes('href="${APP}/me/shelf">My Shelf</a>'));
  for (const f of ['site/site.js', 'site/status.js', 'site/my-books.js', 'scripts/gallery.mjs', 'shared/discover/site-header.mjs']) assert.doesNotMatch(read(f).replace(/api\/me\/books/g, ''), /\/me\/books/, f);
});

const go = (path) => worker.fetch(new Request(`https://stoareads.com${path}`), { ASSETS: { fetch: async () => new Response('asset') } });

test('/me/books and everything under it 301 to /me/shelf, query kept; a book keeps its id', async () => {
  for (const [from, to] of [
    ['/me/books', '/me/shelf'],
    ['/me/books/', '/me/shelf'],
    ['/me/books?view=covers', '/me/shelf?view=covers'],
    ['/me/books/abc123', '/me/shelf/abc123'],
    ['/me/books/abc123?x=1', '/me/shelf/abc123?x=1'],
    ['/me/books/a/b', '/me/shelf'],
    ['/me/books/%2F%2Fevil.example', '/me/shelf'],
    ['/me', '/me/shelf'],
    ['/me/', '/me/shelf'],
    ['/me?from=email', '/me/shelf?from=email'],
  ]) {
    const r = await go(from);
    assert.equal(r.status, 301, from);
    assert.equal(r.headers.get('location'), to, from);
  }
  // The API is unchanged, and the shelf itself is the site's page.
  assert.notEqual((await go('/me/shelf')).status, 301);
  assert.equal(pathClass('/me/shelf'), null);
  assert.equal(pathClass('/me/shelf/abc123'), 'B');
  assert.equal(pathClass('/api/me/books'), 'E');
  const toml = read('wrangler.toml');
  for (const p of ['"/me/books"', '"/me/books/*"', '"/me/shelf/*"']) assert.ok(toml.includes(p), `run_worker_first ${p}`);
});

test('signed in, "my books" (or my shelf, my library, my list) offers My Shelf first in Go to; signed out, never', () => {
  for (const q of ['my books', 'My Books', 'my shelf', 'my library', 'my list', 'my reading list', 'mybooks', 'shelf', 'my sh', 'my boo']) assert.ok(shelfAsked(q), q);
  for (const q of ['my', 'books', 'stoic', 'my life', 'my brilliant friend', 'bookshop']) assert.ok(!shelfAsked(q), q);
  const lists = [{ href: '/list/x', label: 'My favorite books', n: 4, words: [] }];
  const signed = goTo('my books', { lists, mine: true });
  assert.equal(signed.first, true);
  assert.deepEqual(signed.rows[0], { kind: 'page', href: '/me/shelf', label: 'My Shelf', meta: 'Your books' });
  assert.ok(!goTo('my books', { lists, mine: false }).rows.some((r) => r.href === '/me/shelf'));
  assert.ok(!goTo('stoic', { mine: true }).rows.some((r) => r.href === '/me/shelf'));
  assert.ok(read('site/search.js').includes("sheetSources(document.querySelector('#ss')), document.documentElement.hasAttribute('data-signed-in'))"), 'the results page too');
});
