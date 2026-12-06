import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setup, newClub } from './helpers.js';
import { parseCatalog } from '../scripts/catalog.js';
import { catalogBook } from '../src/catalog.js';
import { savableBook, savablePick } from '../src/picks.js';
import { appSource } from './app-source.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;
// A public book that isn't one of the app's picks.
const BOOK = 'achieving-our-country-rorty';

test('src/catalog-data.js is built from data/CATALOG.json', () => {
  execFileSync(process.execPath, ['scripts/catalog.js', '--check'], { cwd: new URL('..', import.meta.url) });
});

test('the catalog file is checked: a bad row stops the build', () => {
  const ok = parseCatalog(readFileSync(new URL('../data/CATALOG.json', import.meta.url), 'utf8'));
  assert.ok(ok.rows.length > 1000);
  const good = { v: 1, built: '2026-11-04', count: 1, rows: [['a-b', 'A', ['B'], 2001]] };
  assert.doesNotThrow(() => parseCatalog(JSON.stringify(good)));
  for (const rows of [
    [['A B', 'A', ['B'], 2001]],
    [['a-b', '', ['B'], 2001]],
    [['a-b', 'A', 'B', 2001]],
    [['a-b', 'A', ['B'], '2001']],
    [
      ['b', 'A', [], null],
      ['a', 'A', [], null],
    ],
  ])
    assert.throws(() => parseCatalog(JSON.stringify({ ...good, count: rows.length, rows })), JSON.stringify(rows));
  assert.throws(() => parseCatalog(JSON.stringify({ ...good, count: 2 })));
});

test('GET /api/catalog/:id names a public book from the catalog only; anything else is a 404', async () => {
  const { person } = setup({ env: HOSTED, now });
  const anon = person();
  const res = await anon('GET', `/api/catalog/${BOOK}`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.book, catalogBook(BOOK));
  assert.equal(res.body.book.title, 'Achieving Our Country');
  assert.equal(res.body.book.catalog, true);
  const raw = await anon.raw('GET', `/api/catalog/${BOOK}`);
  assert.equal(raw.headers.get('cache-control'), 'public, max-age=300', 'public data, cacheable');
  for (const id of ['no-such-book', 'UPPER', 'a'.repeat(81)])
    assert.equal((await anon('GET', `/api/catalog/${id}`)).status, 404, id);
  assert.equal((await anon('POST', `/api/catalog/${BOOK}`)).status, 405);
});

test('save carries any public book through sign-up; read with a club stays picks only', async () => {
  assert.equal(savableBook(BOOK), BOOK);
  assert.equal(savablePick(BOOK), null);
  assert.equal(savableBook('no-such-book'), null);
  const { person } = setup({ env: HOSTED, now });
  const site = () => person({ origin: SITE });
  const res = await site()('POST', '/api/accounts', { name: 'Ana', email: 'ana@x.org', save: BOOK });
  assert.equal(res.status, 201, res.text);
  assert.match(res.body.signInUrl, new RegExp(`^https://stoareads\\.app/login\\?save=${BOOK}#`));
  const again = await site()('POST', '/api/accounts', { name: 'Ana', email: 'ana@x.org', save: BOOK });
  assert.equal(again.status, 409);
  assert.equal(again.body.signIn, `https://stoareads.app/save/${BOOK}`);
  const read = await site()('POST', '/api/accounts', { name: 'Bo', email: 'bo@x.org', read: BOOK });
  assert.match(read.body.signInUrl, /^https:\/\/stoareads\.app\/login#/, 'not a pick: no club from it');
});

test('a site save is recorded as a saved signal on the catalog key', async () => {
  const { person } = setup({ now });
  // Same calls the app's /save/:id page makes once signed in.
  const { org: ana } = await newClub(person);
  const { book } = (await ana('GET', `/api/catalog/${BOOK}`)).body;
  assert.equal((await ana('POST', '/api/me/books', { title: book.title, authors: book.authors, year: book.year })).status, 201);
  assert.equal(
    (await ana('POST', '/api/me/books', { title: book.title, authors: book.authors })).status,
    200,
    'saved twice: one row',
  );
  assert.equal((await ana('GET', '/api/me/books')).body.books.length, 1);
  const sig = await ana('POST', '/api/me/signals', { events: [{ kind: 'saved', book: `w:${BOOK}`, surface: 'site' }] });
  assert.ok(sig.status < 300, sig.text);
});

test('GET /api/catalog?ids= returns the listed books for a kept list, at most 50', async () => {
  const { person } = setup({ now });
  const anon = person();
  const res = await anon('GET', `/api/catalog?ids=${BOOK},spqr,no-such-book,${BOOK}`);
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.books.map((b) => b.id),
    [BOOK, 'spqr'],
  );
  assert.equal(res.body.books[0].pick, undefined, 'not a pick');
  assert.equal(res.body.books[1].pick, true, 'spqr is a pick: its save is recorded as p:spqr');
  assert.deepEqual((await anon('GET', '/api/catalog')).body, { books: [] });
  const many = Array.from({ length: 51 }, (_, i) => `b${i}`).join(',');
  assert.equal((await anon('GET', `/api/catalog?ids=${many}`)).status, 400);
});

test('opening a save page signed out remembers nothing; only pressing sign-in or create account does (Forge, #176)', () => {
  const app = appSource();
  const puts = [...app.matchAll(/pendingSave(?:List)?\.put\([^)]*\)/g)].map((m) => {
    const line = app.slice(app.lastIndexOf('\n', m.index) + 1, app.indexOf('\n', m.index));
    return line.trim();
  });
  // Rendering the signed-out page never puts; a press does (rememberOnChoice), and so do the two
  // resume paths that already had one, and a real one-time sign-in that carried save=.
  for (const line of puts)
    assert.match(
      line,
      /rememberOnChoice|pendingSave\.put\(pending\)|pendingSaveList\.put\(keptList\)|if \(save\) pendingSave\.put\(save\)/,
      line,
    );
  assert.equal(puts.filter((l) => l.startsWith('rememberOnChoice')).length, 2, 'one book and a kept list');
  assert.match(app, /ttl: 30 \* 60e3/, 'a remembered save lasts 30 minutes, not a day');
});
