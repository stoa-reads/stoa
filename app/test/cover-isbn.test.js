import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { isIsbn13, imageLinks, DAILY_CAP } from '../src/cover-isbn.js';

const KEY = 'test-key-SECRET-123';
const ISBN = '9780385534260';
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

/** A pretend Google Books: `volumes` maps an ISBN to the items its isbn: search returns. */
function google(volumes = {}, { full = {}, fail = false } = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push(url);
    calls.headers = [...(calls.headers || []), init.headers || {}];
    if (url.host !== 'www.googleapis.com') throw new Error(`unexpected fetch ${input}`);
    if (fail) return json({ error: 'rate' }, 429);
    const id = url.pathname.split('/')[4];
    if (id) return full[id] ? json(full[id]) : json({}, 404);
    return json({ items: volumes[url.searchParams.get('q').replace('isbn:', '')] || [] });
  };
  return { fetchImpl, calls };
}

const vol = (id, isbn, extra = {}) => ({
  id,
  volumeInfo: {
    title: 'The Wager',
    language: 'en',
    industryIdentifiers: [{ type: 'ISBN_13', identifier: isbn }],
    imageLinks: { thumbnail: `http://books.google.com/books/content?id=${id}&zoom=1&edge=curl&key=LEAK` },
    ...extra,
  },
});

test('only a 13-digit ISBN with a right check digit is looked up', async () => {
  assert.equal(isIsbn13(ISBN), true);
  assert.equal(isIsbn13('9780385534261'), false);
  assert.equal(isIsbn13('0385534264'), false);
  const g = google();
  const { person } = setup({ env: { GOOGLE_BOOKS_API_KEY: KEY }, fetchImpl: g.fetchImpl });
  const p = person();
  for (const bad of ['123', '9780385534261', 'abc', '%27%3B'])
    assert.equal((await p('GET', `/api/cover/isbn/${bad}`)).status, 400);
  assert.equal(g.calls.length, 0);
});

test('answers the volume carrying exactly that ISBN, never another, and never shows the key', async () => {
  const g = google(
    { [ISBN]: [vol('OTHERxx1', '9780000000002'), vol('WAGERvol1', ISBN)] },
    { full: { WAGERvol1: { volumeInfo: { imageLinks: { thumbnail: 'x', medium: 'y', large: 'z' } } } } },
  );
  const { person } = setup({ env: { GOOGLE_BOOKS_API_KEY: KEY }, fetchImpl: g.fetchImpl });
  const r = await person()('GET', `/api/cover/isbn/${ISBN}`);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['image_links', 'isbn13', 'language', 'title', 'volume_id']);
  assert.equal(r.body.volume_id, 'WAGERvol1');
  assert.equal(r.body.language, 'en');
  assert.equal(r.body.image_links.large, 'https://books.google.com/books/content?id=WAGERvol1&printsec=frontcover&img=1&zoom=4');
  assert.ok(!r.text.includes(KEY) && !r.text.includes('LEAK'));
  // The key goes to Google, server-side, and the search is by ISBN only.
  // The key goes in the x-goog-api-key header, never in an outbound URL (Vera, #198).
  assert.ok(g.calls.every((u) => !String(u).includes(KEY)));
  assert.ok(g.calls.headers.every((h) => h['x-goog-api-key'] === KEY));
  assert.equal(g.calls[0].searchParams.get('q'), `isbn:${ISBN}`);
});

test('a search with no exact match is a miss: 404, and no title search or other provider', async () => {
  const g = google({ [ISBN]: [vol('OTHERxx1', '9780000000002')] });
  const { person } = setup({ env: { GOOGLE_BOOKS_API_KEY: KEY }, fetchImpl: g.fetchImpl });
  const r = await person()('GET', `/api/cover/isbn/${ISBN}`);
  assert.equal(r.status, 404);
  assert.deepEqual(r.body, { isbn13: ISBN, found: false });
  assert.equal(g.calls.length, 1);
});

test('hits and misses are kept for 30 days; a failure is not kept', async () => {
  let t = 1_800_000_000_000;
  const g = google({ [ISBN]: [vol('WAGERvol1', ISBN)] });
  const { person } = setup({ fetchImpl: g.fetchImpl, now: () => t });
  const p = person();
  await p('GET', `/api/cover/isbn/${ISBN}`);
  const n = g.calls.length;
  t += 29 * 86_400_000;
  assert.equal((await p('GET', `/api/cover/isbn/${ISBN}`)).status, 200);
  assert.equal(g.calls.length, n);
  t += 2 * 86_400_000;
  await p('GET', `/api/cover/isbn/${ISBN}`);
  assert.ok(g.calls.length > n);

  const down = google({}, { fail: true });
  const s = setup({ fetchImpl: down.fetchImpl });
  const q = s.person();
  assert.equal((await q('GET', `/api/cover/isbn/${ISBN}`)).status, 503);
  assert.equal((await q('GET', `/api/cover/isbn/${ISBN}`)).status, 503);
  assert.equal(down.calls.length, 2, 'a failure is tried again next time');
});

test('Google is called at most DAILY_CAP times a UTC day', async () => {
  const g = google();
  const { person, db } = setup({ fetchImpl: g.fetchImpl });
  const day = new Date(1_800_000_000_000).toISOString().slice(0, 10);
  await person()('GET', `/api/cover/isbn/${ISBN}`); // creates tables and spends 2... a miss spends the search
  await db.run('UPDATE gbooks_calls SET n = ? WHERE day = ?', [DAILY_CAP - 1, day]);
  const before = g.calls.length;
  const r = await person()('GET', '/api/cover/isbn/9780141036144');
  assert.equal(r.status, 503);
  assert.equal(g.calls.length, before);
});

test('image links are rebuilt from the volume id, never passed through', () => {
  assert.deepEqual(imageLinks('bad id!', { thumbnail: 'x' }), {});
  assert.deepEqual(imageLinks('WAGERvol1', { thumbnail: 'http://evil.example/?key=1' }), {
    thumbnail: 'https://books.google.com/books/content?id=WAGERvol1&printsec=frontcover&img=1&zoom=1',
  });
});

test('the daily cap holds when requests arrive together', async () => {
  const g = google();
  const { person, db } = setup({ fetchImpl: g.fetchImpl });
  const day = new Date(1_800_000_000_000).toISOString().slice(0, 10);
  await person()('GET', '/api/health');
  await db.run('INSERT OR REPLACE INTO gbooks_calls (day, n) VALUES (?, ?)', [day, DAILY_CAP - 2]);
  const isbns = ['9780141036144', '9780385534260', '9780307387899'];
  const rs = await Promise.all(isbns.map((i) => person()('GET', `/api/cover/isbn/${i}`)));
  assert.equal(rs.filter((r) => r.status === 503).length, 2);
  assert.equal((await db.first('SELECT n FROM gbooks_calls WHERE day = ?', [day])).n, DAILY_CAP);
});

test('one address gets 30 fresh lookups an hour; cached answers and other addresses still work', async () => {
  const isbn = (n) => {
    const s = `978${String(n).padStart(9, '0')}`;
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 ? 3 : 1);
    return s + ((10 - (sum % 10)) % 10);
  };
  const g = google();
  const { person } = setup({ fetchImpl: g.fetchImpl });
  const a = person({ 'cf-connecting-ip': '203.0.113.7' });
  for (let n = 1; n <= 30; n++) assert.equal((await a('GET', `/api/cover/isbn/${isbn(n)}`)).status, 404);
  const calls = g.calls.length;
  assert.equal((await a('GET', `/api/cover/isbn/${isbn(31)}`)).status, 429);
  assert.equal(g.calls.length, calls, 'a refused lookup never reaches Google');
  assert.equal((await a('GET', `/api/cover/isbn/${isbn(1)}`)).status, 404, 'a kept answer is still served');
  const b = person({ 'cf-connecting-ip': '198.51.100.9' });
  assert.equal((await b('GET', `/api/cover/isbn/${isbn(31)}`)).status, 404);
});

test('a kept answer holds only { found, volume_id, sizes }: no title, language or links from Google (Forge, Theo, Vera)', async () => {
  let t = 1_800_000_000_000;
  const g = google(
    { [ISBN]: [vol('WAGERvol1', ISBN)] },
    { full: { WAGERvol1: { volumeInfo: { imageLinks: { thumbnail: 'x', large: 'z' } } } } },
  );
  const { person, db } = setup({ fetchImpl: g.fetchImpl, now: () => t });
  const p = person();
  const fresh = await p('GET', `/api/cover/isbn/${ISBN}`);
  assert.equal(fresh.body.title, 'The Wager', 'a fresh lookup still answers in full');
  const row = await db.first('SELECT result FROM gbooks_isbn WHERE isbn13 = ?', [ISBN]);
  assert.deepEqual(JSON.parse(row.result), { found: true, volume_id: 'WAGERvol1', sizes: ['thumbnail', 'large'] });
  // Read back from the cache: the id, thumbnails rebuilt from it, and no title or language.
  t += 86_400_000;
  const kept = await p('GET', `/api/cover/isbn/${ISBN}`);
  assert.deepEqual(kept.body, {
    isbn13: ISBN,
    volume_id: 'WAGERvol1',
    title: null,
    language: null,
    image_links: {
      thumbnail: 'https://books.google.com/books/content?id=WAGERvol1&printsec=frontcover&img=1&zoom=1',
      large: 'https://books.google.com/books/content?id=WAGERvol1&printsec=frontcover&img=1&zoom=4',
    },
  });
  // A volume with no cover keeps no sizes, so it never serves Google's placeholder (Vera).
  const bare = google(
    {
      [ISBN]: [{ id: 'BAREvol01', volumeInfo: { title: 'Bare', industryIdentifiers: [{ type: 'ISBN_13', identifier: ISBN }] } }],
    },
    { full: { BAREvol01: { volumeInfo: {} } } },
  );
  const b = setup({ fetchImpl: bare.fetchImpl, now: () => t });
  await b.person()('GET', `/api/cover/isbn/${ISBN}`);
  assert.deepEqual(JSON.parse((await b.db.first('SELECT result FROM gbooks_isbn')).result), {
    found: true,
    volume_id: 'BAREvol01',
    sizes: [],
  });
  t += 86_400_000;
  assert.deepEqual((await b.person()('GET', `/api/cover/isbn/${ISBN}`)).body.image_links, {});
  const miss = google({});
  const s = setup({ fetchImpl: miss.fetchImpl });
  await s.person()('GET', '/api/cover/isbn/9780141036144');
  assert.deepEqual(JSON.parse((await s.db.first('SELECT result FROM gbooks_isbn')).result), { found: false });
});

test('older kept rows are rewritten to { found, volume_id, sizes } by the schema migration', async () => {
  const { MIGRATIONS } = await import('../src/db.js');
  const { person, db } = setup({ fetchImpl: google({}).fetchImpl });
  await person()('GET', `/api/cover/isbn/9780141036144`); // the schema is in place
  const old = {
    found: true,
    volume_id: 'WAGERvol1',
    title: 'The Wager',
    language: 'en',
    image_links: { thumbnail: 'x', large: 'y' },
  };
  const coverless = { found: true, volume_id: 'BAREvol01', title: 'Bare', language: 'en' };
  await db.run('INSERT OR REPLACE INTO gbooks_isbn (isbn13, result, checked_at) VALUES (?, ?, ?)', [
    ISBN,
    JSON.stringify(old),
    1,
  ]);
  await db.run('INSERT OR REPLACE INTO gbooks_isbn (isbn13, result, checked_at) VALUES (?, ?, ?)', [
    '9780000000002',
    JSON.stringify({ found: false }),
    1,
  ]);
  await db.run('INSERT OR REPLACE INTO gbooks_isbn (isbn13, result, checked_at) VALUES (?, ?, ?)', [
    '9780000000003',
    JSON.stringify(coverless),
    1,
  ]);
  const rewrite = MIGRATIONS.find((m) => m.startsWith('UPDATE gbooks_isbn'));
  await db.run(rewrite, []);
  await db.run(rewrite, []); // safe to run again
  const rows = await db.all('SELECT isbn13, result FROM gbooks_isbn ORDER BY isbn13', []);
  const by = Object.fromEntries(rows.map((r) => [r.isbn13, JSON.parse(r.result)]));
  assert.deepEqual(by[ISBN], { found: true, volume_id: 'WAGERvol1', sizes: ['thumbnail', 'large'] });
  assert.deepEqual(by['9780000000003'], { found: true, volume_id: 'BAREvol01', sizes: [] });
  assert.deepEqual(by['9780000000002'], { found: false });
});
