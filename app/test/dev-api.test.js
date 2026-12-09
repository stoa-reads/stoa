import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { handleApi } from '../src/api.js';
import { MAX_KEYS, PER_MINUTE, SCOPES } from '../src/dev-api.js';
import { ONE_SITE_ROUTES, oneSiteAllowed } from '../src/one-site.js';

// The developer API (docs/DEVELOPER-API.md): personal keys, hashed at rest, revocable, scoped and rate-limited; a
// read-only v1 that sees only the key's own reader and public catalog data, never ratings, notes or ranking data.
const SITE = 'https://stoareads.com';
const ON = {
  SITE_URL: SITE,
  APP_URL: 'https://stoareads.app',
  PUBLIC_SHELVES: 'on',
  DEV_API: 'on',
  AMAZON_AFFILIATE_TAG: 'stoareads-20',
};
const T0 = 1_800_000_000_000; // 2027-01-15

async function signUp(person, body) {
  const res = await person({ origin: SITE })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

function world(env = ON) {
  let clock = T0;
  const ctx = setup({ env, now: () => clock });
  const api = async (path, secret, { method = 'GET', headers = {} } = {}) => {
    const h = { ...headers };
    if (secret) h.authorization = `Bearer ${secret}`;
    const res = await handleApi(new Request(`https://stoa.test${path}`, { method, headers: h }), ctx.db, {
      env,
      now: () => clock,
    });
    const raw = await res.text();
    return { status: res.status, body: raw ? JSON.parse(raw) : null, headers: res.headers, text: raw };
  };
  return { ...ctx, api, tick: (ms) => (clock += ms), now: () => clock };
}

test('off unless DEV_API is on: keys and v1 are 404', async () => {
  const { person, api } = world({ ...ON, DEV_API: undefined });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  assert.equal((await ana('GET', '/api/me/keys')).status, 404);
  assert.equal((await ana('POST', '/api/me/keys', { name: 'x' })).status, 404);
  assert.equal((await api('/api/v1/me', 'stoa_sk_' + 'a'.repeat(32))).status, 404);
});

test('a member makes a key once, sees it listed without the secret, and only its hash is stored', async () => {
  const { person, db } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const made = await ana('POST', '/api/me/keys', { name: 'My blog' });
  assert.equal(made.status, 201, made.text);
  assert.match(made.body.secret, /^stoa_sk_[A-Za-z0-9]{32}$/);
  assert.deepEqual(made.body.key.scopes, SCOPES);
  assert.equal(made.body.key.prefix, made.body.secret.slice(0, 12));

  const list = await ana('GET', '/api/me/keys');
  assert.equal(list.body.keys.length, 1);
  assert.ok(!list.text.includes(made.body.secret), 'the list never carries the secret');
  const rows = await db.all('SELECT * FROM api_keys');
  assert.ok(!JSON.stringify(rows).includes(made.body.secret), 'the secret is not stored');
  assert.equal(rows[0].key_hash.length, 64);

  assert.equal((await person()('GET', '/api/me/keys')).status, 401, 'signed in only');
  assert.equal((await ana('POST', '/api/me/keys', { name: 'x', scopes: ['admin'] })).status, 400, 'known scopes only');
  assert.equal((await ana('POST', '/api/me/keys', { name: 'x', scopes: [] })).status, 400);
});

test('making a key needs a sign-in in the last 10 minutes', async () => {
  const { person, tick } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  tick(11 * 60 * 1000);
  const late = await ana('POST', '/api/me/keys', { name: 'late' });
  assert.equal(late.status, 403);
  assert.equal(late.body.reauth, true);
  assert.equal(late.body.secret, undefined);
});

test('at most five live keys; revoking one frees a place and stops it at once', async () => {
  const { person, api } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const made = [];
  for (let i = 0; i < MAX_KEYS; i++) made.push((await ana('POST', '/api/me/keys', { name: `k${i}` })).body);
  assert.equal((await ana('POST', '/api/me/keys', { name: 'one too many' })).status, 409);

  assert.equal((await api('/api/v1/me', made[0].secret)).status, 200);
  assert.equal((await ana('DELETE', `/api/me/keys/${made[0].key.id}`)).status, 200);
  assert.equal((await api('/api/v1/me', made[0].secret)).status, 401, 'revoked is refused');
  assert.equal((await ana('DELETE', `/api/me/keys/${made[0].key.id}`)).status, 404, 'once');
  assert.equal((await ana('POST', '/api/me/keys', { name: 'again' })).status, 201);
});

test('a key reads only its own reader: shelf without ratings or notes, goal with progress', async () => {
  const { person, api } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const bo = await signUp(person, { name: 'Bo', email: 'bo@x.org' });
  await ana('GET', '/api/me/books?page=1');
  const read = await ana('POST', '/api/me/books', {
    title: 'Deep Work',
    authors: ['Cal Newport'],
    isbn: '9781455586691',
    shelf: 'read',
    rating: 4.5,
    note: 'PRIVATE-NOTE-77',
    finishedOn: '2027-01-10',
  });
  assert.equal(read.status, 201, read.text);
  await ana('POST', '/api/me/books', { title: 'The Beginning of Infinity', authors: ['David Deutsch'], shelf: 'want' });
  await bo('POST', '/api/me/books', { title: 'BO-ONLY-BOOK', shelf: 'want' });
  await ana('POST', '/api/me/books', { title: 'DNF-BOOK-55', shelf: 'dnf' });
  await ana('PUT', '/api/me/goal', { year: 2027, target: 24 });
  const secret = (await ana('POST', '/api/me/keys', { name: 'site' })).body.secret;

  const me = await api('/api/v1/me', secret);
  assert.equal(me.status, 200, me.text);
  assert.equal(me.body.reader.handle, 'ana');
  assert.equal(me.body.reader.url, `${SITE}/@ana`);

  const shelf = await api('/api/v1/me/shelf', secret);
  assert.equal(shelf.status, 200);
  assert.deepEqual(
    shelf.body.books.map((b) => b.title),
    ['The Beginning of Infinity', 'Deep Work'],
  );
  assert.ok(!shelf.text.includes('PRIVATE-NOTE-77'), 'notes never leave through a key');
  assert.ok(!shelf.text.includes('BO-ONLY-BOOK'), 'never another reader');
  assert.ok(!shelf.text.includes('DNF-BOOK-55'), 'Did not finish stays off, as on the public page');
  for (const b of shelf.body.books) {
    assert.equal('rating' in b, false, 'ratings never leave through a key');
    assert.equal('note' in b, false);
    assert.match(b.amazonUrl, /tag=stoareads-20/, 'buy links keep the Amazon tag');
  }
  assert.deepEqual(
    (await api('/api/v1/me/shelf?shelf=read', secret)).body.books.map((b) => b.title),
    ['Deep Work'],
  );
  assert.equal((await api('/api/v1/me/shelf?shelf=secret', secret)).status, 400);
  assert.equal((await api('/api/v1/me/shelf?shelf=dnf', secret)).status, 400);

  const goal = await api('/api/v1/me/goal', secret);
  assert.deepEqual(goal.body.goal, { year: 2027, target: 24, read: 1 });
  assert.deepEqual((await api('/api/v1/me/goal?year=2026', secret)).body.goal, { year: 2026, target: null, read: 0 });
  assert.equal((await api('/api/v1/me/goal?year=2020', secret)).status, 400);
});

test('scopes are enforced', async () => {
  const { person, api } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const secret = (await ana('POST', '/api/me/keys', { name: 'catalog only', scopes: ['catalog:read'] })).body.secret;
  assert.equal((await api('/api/v1/me/shelf', secret)).status, 403);
  assert.equal((await api('/api/v1/me/goal', secret)).status, 403);
  assert.equal((await api('/api/v1/me', secret)).status, 200);
});

test('catalog books: public fields only, with their stoareads.com page', async () => {
  const { person, api } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const secret = (await ana('POST', '/api/me/keys', { name: 'k' })).body.secret;
  const { CATALOG_ROWS } = await import('../src/catalog-data.js');
  const [id, title] = CATALOG_ROWS[0];
  const one = await api(`/api/v1/books/${id}`, secret);
  assert.equal(one.status, 200, one.text);
  assert.deepEqual(Object.keys(one.body.book).sort(), ['authors', 'id', 'title', 'url', 'year']);
  assert.equal(one.body.book.title, title);
  assert.equal(one.body.book.url, `${SITE}/book/${id}`);
  assert.equal((await api('/api/v1/books/not-a-book', secret)).status, 404);
  const many = await api(`/api/v1/books?ids=${id},nope,${CATALOG_ROWS[1][0]}`, secret);
  assert.equal(many.body.books.length, 2);
  assert.equal((await api('/api/v1/books', secret)).status, 400);
});

test('v1 needs a Bearer key and ignores the session cookie', async () => {
  const { person, db } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const res = await handleApi(new Request('https://stoa.test/api/v1/me', { headers: { cookie: ana.cookie() } }), db, {
    env: ON,
    now: () => T0,
  });
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('www-authenticate'), 'Bearer');
});

test('read-only: anything but GET is refused', async () => {
  const { person, api } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const secret = (await ana('POST', '/api/me/keys', { name: 'k' })).body.secret;
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH'])
    assert.equal((await api('/api/v1/me', secret, { method })).status, 405);
});

test('each key is limited per minute, and wrong keys are limited by address', async () => {
  const { person, api, tick } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const secret = (await ana('POST', '/api/me/keys', { name: 'k' })).body.secret;
  for (let i = 0; i < PER_MINUTE; i++) assert.equal((await api('/api/v1/me', secret)).status, 200);
  const slow = await api('/api/v1/me', secret);
  assert.equal(slow.status, 429);
  // It says when to come back, in seconds (Vera, Dec 9), and names the reason in code.
  const after = Number(slow.headers.get('retry-after'));
  assert.ok(after >= 1 && after <= 60, `retry-after ${after}`);
  assert.equal(slow.body.code, 'rate_limited');
  tick(61 * 1000);
  assert.equal((await api('/api/v1/me', secret)).status, 200);

  const ip = { 'cf-connecting-ip': '203.0.113.9' };
  for (let i = 0; i < 20; i++) assert.equal((await api('/api/v1/me', `stoa_sk_${'x'.repeat(32)}`, { headers: ip })).status, 401);
  const guessed = await api('/api/v1/me', `stoa_sk_${'x'.repeat(32)}`, { headers: ip });
  assert.equal(guessed.status, 429);
  const wait = Number(guessed.headers.get('retry-after'));
  assert.ok(wait >= 1 && wait <= 600, `retry-after ${wait}`);
});

test('keys stop while the account waits to be erased', async () => {
  const { person, api, db } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const secret = (await ana('POST', '/api/me/keys', { name: 'k' })).body.secret;
  const { reader_id } = await db.first('SELECT reader_id FROM api_keys');
  await db.run('INSERT INTO account_deletions (reader_id, requested_at, due_at) VALUES (?, ?, ?)', [reader_id, T0, T0 + 1]);
  assert.equal((await api('/api/v1/me', secret)).status, 401);
});

test('not on a club’s own address, and stoareads.com’s binding can’t reach v1', async () => {
  const { person, api } = world({ ...ON, HOME_CLUB: 'abc123' });
  assert.equal((await api('/api/v1/me', `stoa_sk_${'x'.repeat(32)}`)).status, 404);
  assert.equal((await person()('GET', '/api/me/keys')).status, 404);
  assert.equal(oneSiteAllowed('/api/v1/me', 'GET'), false);
  assert.equal(ONE_SITE_ROUTES['/api/v1'], false);
});

test('every path that erases a reader erases their keys too (Vera on #724)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  // account deletion, the last membership leaving (forgetReaderIfAlone) and a club deleted under a lone reader
  assert.match(src('account-delete.js'), /DELETE FROM api_keys WHERE reader_id = \?/);
  assert.match(src('reading.js'), /DELETE FROM api_keys WHERE reader_id = \?/);
  assert.match(src('club.js'), /DELETE FROM api_keys WHERE reader_id = \? AND \$\{gone\}/);
});

test('the day limit counts the same rows as the minute limit: one write per request', async () => {
  const { person, api, db, tick } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const secret = (await ana('POST', '/api/me/keys', { name: 'k' })).body.secret;
  const before = (await db.first('SELECT COUNT(*) AS n FROM rate_limits')).n;
  assert.equal((await api('/api/v1/me', secret)).status, 200);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM rate_limits')).n, before + 1);
  tick(61 * 1000);
  const { PER_DAY } = await import('../src/dev-api.js');
  for (let i = 0; i < PER_DAY - 1; i += PER_MINUTE) {
    for (let j = 0; j < PER_MINUTE && i + j < PER_DAY - 1; j++) await api('/api/v1/me', secret);
    tick(61 * 1000);
  }
  const spent = await api('/api/v1/me', secret);
  assert.equal(spent.status, 429);
  assert.match(spent.body.error, /today/);
  const day = Number(spent.headers.get('retry-after'));
  assert.ok(day > 60 && day <= 24 * 60 * 60, `retry-after ${day}`);
});

test('shelf covers are full addresses a developer can load, never Stoa’s relative cover path (Vera, Dec 9)', async () => {
  const { person, api, db } = world();
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  await ana('POST', '/api/me/books', { title: 'With Cover', authors: ['A'], shelf: 'want' });
  await ana('POST', '/api/me/books', { title: 'No Cover', authors: ['B'], shelf: 'want' });
  await db.run("UPDATE reader_books SET cover_url = ? WHERE title = 'With Cover'", [
    'https://covers.openlibrary.org/b/id/12345-L.jpg',
  ]);
  const secret = (await ana('POST', '/api/me/keys', { name: 'k' })).body.secret;
  const books = (await api('/api/v1/me/shelf', secret)).body.books;
  const cover = books.find((b) => b.title === 'With Cover').cover;
  assert.match(cover, /^https:\/\/covers\.openlibrary\.org\/b\/id\/12345-M\.jpg/);
  assert.equal(books.find((b) => b.title === 'No Cover').cover, null);
  for (const b of books) assert.ok(b.cover === null || /^https:\/\//.test(b.cover), b.cover);
});
