import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { handleApi } from '../src/api.js';
import { EMBED_PER_MINUTE_IP } from '../src/embed.js';
import { ONE_SITE_ROUTES, oneSiteAllowed } from '../src/one-site.js';

// Embeds (embed.js, docs/DEVELOPER-API.md): public data only, no key and no cookie. Exactly what a signed-out visitor
// sees on /@handle, never ratings, notes, Did not finish or touch times, and nothing for a private page.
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

function world(env = ON, { edgeCache = null } = {}) {
  let clock = T0;
  const ctx = setup({ env, now: () => clock });
  const embed = async (path, { method = 'GET', headers = {}, ip = '198.51.100.9' } = {}) => {
    const res = await handleApi(
      new Request(`https://stoareads.app${path}`, { method, headers: { 'cf-connecting-ip': ip, ...headers } }),
      ctx.db,
      { env, now: () => clock, edgeCache },
    );
    const raw = await res.text();
    return { status: res.status, body: raw ? JSON.parse(raw) : null, headers: res.headers, text: raw };
  };
  return { ...ctx, embed, tick: (ms) => (clock += ms) };
}

async function ana(person) {
  const a = await signUp(person, { name: 'Ana Lima', email: 'ana@x.org' });
  await a('GET', '/api/me/books?page=1');
  await a('POST', '/api/me/books', {
    title: 'Deep Work',
    authors: ['Cal Newport'],
    isbn: '9781455586691',
    shelf: 'read',
    rating: 4.5,
    note: 'PRIVATE-NOTE-77',
    finishedOn: '2027-01-10',
  });
  await a('POST', '/api/me/books', { title: 'The Beginning of Infinity', authors: ['David Deutsch'], shelf: 'want' });
  await a('POST', '/api/me/books', { title: 'Seeing Like a State', authors: ['James C. Scott'], shelf: 'reading' });
  await a('POST', '/api/me/books', { title: 'DNF-BOOK-55', shelf: 'dnf' });
  await a('PUT', '/api/me/goal', { year: 2027, target: 24 });
  return a;
}

test('off unless DEV_API is on', async () => {
  const { person, embed } = world({ ...ON, DEV_API: undefined });
  await ana(person);
  assert.equal((await embed('/api/embed/readers/ana-lima')).status, 404);
  assert.equal((await embed('/api/embed/books/deep-work-newport')).status, 404);
});

test('a public page: name, goal and books, without ratings, notes, Did not finish or touch times', async () => {
  const { person, embed } = world();
  await ana(person);
  const res = await embed('/api/embed/readers/ana-lima');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(res.headers.get('set-cookie'), null);
  assert.deepEqual(res.body.reader, { handle: 'ana-lima', name: 'Ana Lima', url: `${SITE}/@ana-lima` });
  assert.deepEqual(res.body.goal, { year: 2027, target: 24, read: 1 });
  assert.deepEqual(res.body.counts, { reading: 1, want: 1, read: 1 });
  assert.deepEqual(
    res.body.books.map((b) => [b.shelf, b.title]),
    [
      ['reading', 'Seeing Like a State'],
      ['want', 'The Beginning of Infinity'],
      ['read', 'Deep Work'],
    ],
  );
  for (const word of [
    'PRIVATE-NOTE-77',
    'DNF-BOOK-55',
    'dnf',
    'rating',
    'note',
    'addedAt',
    'updatedAt',
    'startedAt',
    'ana@x.org',
  ])
    assert.ok(!res.text.includes(word), word);
  for (const b of res.body.books) {
    assert.equal(b.cover, null, 'no stored cover: the widget sets the title in type');
    assert.match(b.amazonUrl, /tag=stoareads-20/, 'buy links keep the Amazon tag');
  }
  assert.deepEqual(Object.keys(res.body.books[2]).sort(), [
    'amazonUrl',
    'authors',
    'cover',
    'favourite',
    'finishedOn',
    'id',
    'isbn',
    'shelf',
    'title',
    'year',
  ]);
  // One shelf at a time, and only the three public ones.
  const want = await embed('/api/embed/readers/ana-lima?shelf=want');
  assert.deepEqual(
    want.body.books.map((b) => b.title),
    ['The Beginning of Infinity'],
  );
  assert.equal((await embed('/api/embed/readers/ana-lima?shelf=dnf')).status, 400);
});

test('a stored cover comes straight from its source, since Stoa’s own cover address is same-origin only', async () => {
  const { person, embed, db } = world();
  await ana(person);
  await db.run("UPDATE reader_books SET cover_url = ? WHERE title = 'Deep Work'", [
    'https://covers.openlibrary.org/b/id/8231856-M.jpg',
  ]);
  await db.run("UPDATE reader_books SET cover_url = ? WHERE title = 'Seeing Like a State'", ['javascript:alert(1)']);
  const { books } = (await embed('/api/embed/readers/ana-lima')).body;
  const by = Object.fromEntries(books.map((b) => [b.title, b.cover]));
  assert.equal(by['Deep Work'], 'https://covers.openlibrary.org/b/id/8231856-M.jpg?default=false');
  assert.equal(by['Seeing Like a State'], null, 'only real cover addresses');
});

test('never reads the cookie: the reader themself gets what anyone gets', async () => {
  const { person, embed } = world();
  const a = await ana(person);
  const out = await embed('/api/embed/readers/ana-lima');
  // Ana's own session, asking the same route: no rating, note or Did not finish for her either.
  const own = await a('GET', '/api/embed/readers/ana-lima');
  assert.equal(own.status, 200);
  assert.deepEqual(own.body, out.body);
  assert.ok(!own.text.includes('PRIVATE-NOTE-77') && !own.text.includes('DNF-BOOK-55'));
});

test('a private page, a page waiting to be erased, a private Stoa and an unknown handle all answer 404', async () => {
  const { person, embed, db } = world();
  const a = await ana(person);
  assert.equal((await embed('/api/embed/readers/nobody-here')).status, 404);
  await a('PATCH', '/api/me/reader', { public: false });
  const priv = await embed('/api/embed/readers/ana-lima');
  assert.equal(priv.status, 404);
  assert.equal(priv.headers.get('access-control-allow-origin'), '*', 'a widget can say why');
  // Even to Ana herself: an embed is the public view.
  assert.equal((await a('GET', '/api/embed/readers/ana-lima')).status, 404);
  await a('PATCH', '/api/me/reader', { public: true });
  assert.equal((await embed('/api/embed/readers/ana-lima')).status, 200);
  const { reader_id } = await db.first("SELECT id AS reader_id FROM readers WHERE handle = 'ana-lima'");
  await db.run('INSERT INTO account_deletions (reader_id, requested_at, due_at) VALUES (?, ?, ?)', [reader_id, T0, T0 + 1]);
  assert.equal((await embed('/api/embed/readers/ana-lima')).status, 404);

  const closed = world({ ...ON, PRIVATE: 'true' });
  await ana(closed.person);
  assert.equal((await closed.embed('/api/embed/readers/ana-lima')).status, 404);
});

test('a public book: title, authors, year and its page', async () => {
  const { embed } = world();
  const { catalogBook } = await import('../src/catalog.js');
  const { CATALOG_ROWS } = await import('../src/catalog-data.js').catch(() => ({}));
  const id = CATALOG_ROWS?.[0]?.[0] ?? 'deep-work-newport';
  const b = catalogBook(id);
  const res = await embed(`/api/embed/books/${id}`);
  if (!b) return assert.equal(res.status, 404);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(res.body.book, { id, title: b.title, authors: b.authors, year: b.year ?? null, url: `${SITE}/book/${id}` });
  assert.equal((await embed('/api/embed/books/no-such-book-zz')).status, 404);
});

test('read-only, answers a preflight, and is limited by address with CORS on the 429', async () => {
  const { person, embed } = world();
  await ana(person);
  assert.equal((await embed('/api/embed/readers/ana-lima', { method: 'POST' })).status, 405);
  const pre = await embed('/api/embed/readers/ana-lima', { method: 'OPTIONS' });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  for (let i = 0; i < EMBED_PER_MINUTE_IP; i++) await embed('/api/embed/readers/ana-lima', { ip: '203.0.113.1' });
  const over = await embed('/api/embed/readers/ana-lima', { ip: '203.0.113.1' });
  assert.equal(over.status, 429);
  assert.equal(over.headers.get('access-control-allow-origin'), '*');
  assert.equal(over.headers.get('cache-control'), 'no-store');
  assert.equal((await embed('/api/embed/readers/ana-lima', { ip: '203.0.113.2' })).status, 200, 'another address');
});

test('not on a club’s own address, and never through stoareads.com', async () => {
  const { embed } = world({ ...ON, HOME_CLUB: 'abc123' });
  assert.equal((await embed('/api/embed/books/x')).status, 404);
  assert.equal(oneSiteAllowed('/api/embed/readers/ana', 'GET'), false);
  assert.equal(ONE_SITE_ROUTES['/api/embed'], false);
});

test('the edge cache answers repeat views with no database work or limit row; only 200s are kept (Forge on #726)', async () => {
  const kept = new Map();
  const edgeCache = {
    match: async (req) => kept.get(req.url)?.clone(),
    put: async (req, res) => void kept.set(req.url, res),
  };
  const { person, embed, db } = world(ON, { edgeCache });
  await ana(person);
  const rows = async () => (await db.first('SELECT COUNT(*) AS n FROM rate_limits')).n;
  const first = await embed('/api/embed/readers/ana-lima');
  assert.equal(first.status, 200);
  const after = await rows();
  const again = await embed('/api/embed/readers/ana-lima', { ip: '203.0.113.50' });
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, first.body);
  assert.equal(await rows(), after, 'a cached view writes no limit row');
  assert.equal(kept.size, 1);
  // A 404 and a 400 are never kept, so a page made public shows at once.
  await embed('/api/embed/readers/nobody-here');
  await embed('/api/embed/readers/ana-lima?shelf=dnf');
  assert.equal(kept.size, 1);
});
