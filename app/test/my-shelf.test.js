// "My books" is now "My Shelf": the name, the address, and the
// hold on a club's own address (cltbb.com) where the whole rename waits for the owner’s yes (Juno, 04:05).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { knownPath, oneSitePage, shelfMove } from '../public/routes.js';
import { SHELF_ON_CLUB_SITES, goToShelf, holdShelfName, myShelf, shelfPath } from '../public/shelf-name.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('the old addresses move to /me/shelf, the book page with them; nothing else moves', () => {
  for (const [from, to] of [
    ['/me/books', '/me/shelf'],
    ['/me/books/', '/me/shelf'],
    ['/me/books/AbC123', '/me/shelf/AbC123'],
    ['/me/books/AbC123/', '/me/shelf/AbC123'],
  ])
    assert.equal(shelfMove(from), to, from);
  for (const p of [
    '/me/shelf',
    '/me/shelf/AbC123',
    '/me',
    '/me/import',
    '/api/me/books',
    '/me/books/a/b',
    '/me/booksx',
    '/me/books/a-b',
  ])
    assert.equal(shelfMove(p), null, p);
  for (const p of ['/me/shelf', '/me/shelf/', '/me/shelf/AbC123']) assert.ok(knownPath(p), p);
  assert.ok(oneSitePage('/me/shelf/AbC123'));
});

test('the name is "My Shelf" everywhere, a club’s own address included, since the owner’s yes', () => {
  assert.equal(SHELF_ON_CLUB_SITES, true);
  holdShelfName({});
  assert.equal(myShelf(), 'My Shelf');
  assert.equal(goToShelf(), 'Go to your shelf');
  holdShelfName({ site: 'https://stoareads.com' });
  assert.equal(myShelf(), 'My Shelf');
  assert.equal(shelfPath(), '/me/shelf');
  holdShelfName({ home: { club: 'gkqfrNGynQ' } });
  assert.equal(myShelf(), 'My Shelf');
  assert.equal(goToShelf(), 'Go to your shelf');
  assert.equal(shelfPath(), '/me/shelf', 'a club’s own address moves too');
  holdShelfName({});
});

test('every place the reader sees the name takes it from one place, and the app links only the new address', () => {
  const app = read('app.js');
  assert.match(app, /holdShelfName\(config\)/);
  assert.match(app, /'\/me\/shelf': myShelf\(\),/, 'the page title');
  assert.match(app, /link\(shelfPath\(\), myShelf\(\)/, 'the desktop header');
  assert.match(read('mobile.js'), /tab\(shelfPath\(\), 'book', myShelf\(\)/, 'the tab bar');
  for (const f of ['app.js', 'mobile.js', 'help.js', 'import.js', 'lobby.js', 'me.js', 'reading.js', 'shelf.js', 'discover.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /'My books'|"My books"|`My books/, `${f} names the shelf itself`);
    assert.doesNotMatch(src.replace(/\/api\/me\/books/g, ''), /['"`]\/me\/books/, `${f} links the old address`);
  }
  // The old address is moved before the page reads it, so Back never lands on it.
  const route = app.slice(app.indexOf('async function route('));
  assert.ok(route.indexOf('shelfMove(location.pathname)') < route.indexOf('const address = location.pathname;'));
});

test('through stoareads.com, an old book address answers 301 to its new one, query kept', async () => {
  const { siteGateway } = await import('../src/worker.js');
  const { ONE_SITE_HEADER } = await import('../src/one-site.js');
  const DB = { prepare: () => ({ bind: () => ({ first: async () => null }) }), batch: async () => [] };
  const ASSETS = { fetch: async () => new Response('<!doctype html><html><head></head><body></body></html>') };
  const env = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app', ONE_SITE: 'on', ASSETS, DB };
  const res = await siteGateway(
    new Request('https://stoareads.com/me/books/AbC123?from=home', { headers: { [ONE_SITE_HEADER]: '1' } }),
    env,
    { waitUntil() {} },
  );
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/me/shelf/AbC123?from=home');
});

test('the shared shelf page takes its name from the app, so a held club address keeps its h1', () => {
  assert.match(read('reading.js'), /shelfName: myShelf\(\),/);
  const lib = read('library/library.js');
  assert.match(lib, /site\.shelfName/);
  assert.doesNotMatch(lib, /h\('h1', \{ class: 'lib-h1' \}, 'My books'\)/);
});

test('a club’s own address moves /me/books to /me/shelf too: a 301 and a rewrite, and both addresses draw the shelf', async () => {
  const app = read('app.js');
  assert.match(app, /const shelfMoved = \(SHELF_ON_CLUB_SITES \|\| !config\.home\) && shelfMove\(location\.pathname\);/);
  assert.match(app, /const path = shelfMove\(innerPath\(address\)\) \|\| innerPath\(address\);/);
  for (const f of ['app.js', 'mobile.js', 'reading.js', 'lobby.js', 'me.js', 'import.js', 'help.js', 'discover.js', 'shelf.js'])
    assert.doesNotMatch(
      read(f),
      /(href: |navigate\(|link\(|tab\(|next\()['"`]\/me\/shelf/,
      `${f} links the shelf by its own address`,
    );
  const { default: worker } = await import('../src/worker.js');
  const shell = '<!doctype html><html><head><!-- share --><!-- /share --></head><body></body></html>';
  const env = {
    SITE_URL: 'https://stoareads.com',
    CLUB_SITES: JSON.stringify({ 'cltbb.example': { club: 'gkqfrNGynQ' } }),
    ASSETS: { fetch: async () => new Response(shell, { headers: { 'content-type': 'text/html' } }) },
    DB: {
      prepare: () => ({ bind: () => ({ first: async () => null, all: async () => ({ results: [] }) }), first: async () => null }),
      batch: async () => [],
    },
  };
  const log = console.error;
  console.error = () => {};
  try {
    for (const path of ['/me/books', '/me/books/AbC123']) {
      const res = await worker.fetch(new Request(`https://cltbb.example${path}?x=1`), env, { waitUntil() {} });
      assert.equal(res.status, 301, path);
      assert.equal(res.headers.get('location'), `${path.replace('/me/books', '/me/shelf')}?x=1`);
    }
    assert.equal((await worker.fetch(new Request('https://stoareads.app/me/books'), env, { waitUntil() {} })).status, 301);
  } finally {
    console.error = log;
  }
});
