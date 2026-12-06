import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { findCover, googleCover, sourceFor } from '../src/covers.js';
import { setup, newClub } from './helpers.js';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

/** A pretend internet: Open Library and Google Books answer from the given tables. */
function web({ olSearch = {}, google = {} } = {}) {
  const calls = [];
  const fetchImpl = async (input) => {
    const url = new URL(String(input));
    calls.push(String(input));
    if (url.host === 'openlibrary.org') {
      const q = url.searchParams.get('q');
      return json({ docs: olSearch[q] ? [{ cover_i: olSearch[q] }] : [] });
    }
    if (url.host === 'www.googleapis.com') {
      const q = url.searchParams.get('q');
      if (google === 'busy') return json({ error: 'rate' }, 429);
      // An isbn: search answers with a volume that carries that ISBN, as Google's does when it matches.
      const ids = q.startsWith('isbn:') ? [{ type: 'ISBN_13', identifier: q.slice(5) }] : [];
      return json({
        items: google[q] ? [{ volumeInfo: { imageLinks: { thumbnail: google[q] }, industryIdentifiers: ids } }] : [],
      });
    }
    // The image hosts are never asked: Stoa keeps and serves no cover image.
    throw new Error(`unexpected fetch ${input}`);
  };
  return { fetchImpl, calls };
}

test('findCover tries the ISBN at Open Library, then Google, then the title', async () => {
  let w = web({ olSearch: { 'isbn:9780385534260': 12345 } });
  assert.equal(
    await findCover({ isbn: '978-0-385-53426-0', title: 'The Wager' }, w),
    'https://covers.openlibrary.org/b/id/12345-M.jpg',
  );

  w = web({
    google: {
      'isbn:9780385534260':
        'http://books.google.com/books/content?id=AbCdEf12345&printsec=frontcover&img=1&zoom=1&edge=curl&source=gbs_api',
    },
  });
  assert.equal(
    await findCover({ isbn: '9780385534260', title: 'The Wager' }, w),
    'https://books.google.com/books/content?id=AbCdEf12345&printsec=frontcover&img=1&zoom=1',
  );

  w = web({ olSearch: { 'title:"The Wager" author:"David Grann"': 999 } });
  assert.equal(
    await findCover({ title: 'The Wager', authors: ['David Grann'] }, w),
    'https://covers.openlibrary.org/b/id/999-M.jpg',
  );

  w = web({ google: 'busy' });
  assert.equal(await findCover({ isbn: '9780385534260', title: 'Nothing' }, w), null);
});

test('only Open Library and Google Books covers are pointed at, at the right size, and never by ISBN', () => {
  assert.equal(
    sourceFor('https://covers.openlibrary.org/b/id/1-M.jpg', 'S'),
    'https://covers.openlibrary.org/b/id/1-M.jpg?default=false',
  );
  assert.equal(
    sourceFor('https://covers.openlibrary.org/b/id/1-M.jpg', 'L'),
    'https://covers.openlibrary.org/b/id/1-L.jpg?default=false',
  );
  assert.equal(
    sourceFor('https://covers.openlibrary.org/b/olid/OL7353617M-M.jpg', 'M'),
    'https://covers.openlibrary.org/b/olid/OL7353617M-M.jpg?default=false',
  );
  const google = 'https://books.google.com/books/content?id=abcDEF123&printsec=frontcover&img=1&zoom=1';
  assert.equal(sourceFor(google, 'L'), google);
  // Open Library limits covers by ISBN per visitor, so a browser is never sent to one.
  assert.equal(sourceFor('https://covers.openlibrary.org/b/isbn/9780385534260-M.jpg', 'M'), null);
  assert.equal(sourceFor('https://evil.example/x.jpg', 'M'), null);
  assert.equal(googleCover('javascript:alert(1)'), null);
  assert.equal(googleCover('https://books.google.com/books/content?id=bad/../id'), null);
});

test('a book typed in by hand gets its cover looked up once, saved, and loaded from the source', async () => {
  const w = web({ olSearch: { 'isbn:9780385534260': 4242 } });
  const { person } = setup({ fetchImpl: w.fetchImpl });
  const { org } = await newClub(person);
  const book = (await org('POST', '/api/books', { title: 'The Wager', authors: ['David Grann'], isbn: '9780385534260' })).body
    .book;
  assert.equal(book.coverUrl, null);
  assert.match(book.cover, new RegExp(`^/api/covers/book/${book.id}\\?v=`));

  // Signed out: covers are public pictures.
  const visitor = person();
  const res = await visitor.raw('GET', `${book.cover}&s=L`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://covers.openlibrary.org/b/id/4242-L.jpg?default=false');
  // A short life and never immutable, so a cover found or corrected later shows the same day.
  assert.equal(res.headers.get('cache-control'), 'public, max-age=3600');
  assert.equal((await res.arrayBuffer()).byteLength, 0, 'no image bytes come from Stoa');
  assert.ok(!w.calls.some((u) => /covers\.openlibrary\.org|books\.google\.com/.test(u)), 'Stoa never fetches the image');

  const saved = (await org('GET', `/api/books/${book.id}`)).body.book;
  assert.equal(saved.coverUrl, 'https://covers.openlibrary.org/b/id/4242-M.jpg');
  assert.notEqual(saved.cover, book.cover, 'the address changes with the cover');

  // The second time is answered from the saved address, without asking anyone.
  const before = w.calls.length;
  const again = await visitor.raw('GET', `${saved.cover}&s=S`);
  assert.equal(again.status, 302);
  assert.equal(again.headers.get('location'), 'https://covers.openlibrary.org/b/id/4242-M.jpg?default=false');
  assert.equal(w.calls.length, before);
  assert.equal((await visitor.raw('HEAD', saved.cover)).status, 302);
});

test('a book with no cover anywhere is a 404, and is not looked up again for a week', async () => {
  let now = 1_800_000_000_000;
  const w = web();
  const { person } = setup({ fetchImpl: w.fetchImpl, now: () => now });
  const { org } = await newClub(person);
  const book = (await org('POST', '/api/books', { title: 'Our Own Zine', authors: ['The Club'] })).body.book;

  const res = await org.raw('GET', book.cover);
  assert.equal(res.status, 404);
  const asked = w.calls.length;
  assert.ok(asked > 0);
  assert.equal((await org.raw('GET', book.cover)).status, 404);
  assert.equal(w.calls.length, asked, 'the miss is remembered');

  now += 8 * 24 * 60 * 60 * 1000;
  await org.raw('GET', book.cover);
  assert.ok(w.calls.length > asked, 'a week later it looks again');

  // Changing the title is worth a fresh look straight away.
  const n = w.calls.length;
  await org('PATCH', `/api/books/${book.id}`, { title: 'Our Own Zine, Vol. 2' });
  await org.raw('GET', book.cover);
  assert.ok(w.calls.length > n);
  assert.equal((await org.raw('GET', '/api/covers/book/nope')).status, 404);
});

test('a cover from Google Books can be saved when nominating', async () => {
  const { person } = setup({ fetchImpl: web().fetchImpl });
  const { org } = await newClub(person);
  const ok = await org('POST', '/api/books', {
    title: 'The Wager',
    coverUrl: 'https://books.google.com/books/content?id=AbCdEf12345&printsec=frontcover&img=1&zoom=1',
  });
  assert.equal(ok.status, 201);
  const bad = await org('POST', '/api/books', { title: 'X', coverUrl: 'https://evil.example/x.jpg' });
  assert.equal(bad.status, 400);
});

test('your own books get covers too', async () => {
  const w = web({ olSearch: { 'title:"Say Nothing" author:"Patrick Radden Keefe"': 77 } });
  const { person } = setup({ fetchImpl: w.fetchImpl });
  const { org } = await newClub(person);
  const added = await org('POST', '/api/me/books', { title: 'Say Nothing', authors: ['Patrick Radden Keefe'], shelf: 'want' });
  const mine = added.body.book;
  assert.match(mine.cover, /^\/api\/covers\/mine\//);
  const res = await org.raw('GET', `${mine.cover}&s=S`, undefined, { cookie: org.cookie() });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://covers.openlibrary.org/b/id/77-M.jpg?default=false');
});

test('search falls back to Google Books when Open Library is down', async () => {
  const fetchImpl = async (input) => {
    const url = new URL(String(input));
    if (url.host === 'openlibrary.org') return new Response('down', { status: 503 });
    return json({
      items: [
        {
          volumeInfo: {
            title: 'The Wager',
            subtitle: 'A Tale of Shipwreck, Mutiny and Murder',
            authors: ['David Grann'],
            publishedDate: '2023-04-18',
            pageCount: 352,
            industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780385534260' }],
            imageLinks: { thumbnail: 'http://books.google.com/books/content?id=AbCdEf12345&printsec=frontcover&img=1&zoom=1' },
          },
        },
      ],
    });
  };
  const { person } = setup({ fetchImpl });
  const { org } = await newClub(person);
  const res = await org('GET', '/api/books/search?q=wager%20google-fallback');
  assert.equal(res.status, 200);
  assert.equal(res.body.results[0].isbn, '9780385534260');
  assert.equal(res.body.results[0].year, 2023);
  assert.equal(
    res.body.results[0].coverUrl,
    'https://books.google.com/books/content?id=AbCdEf12345&printsec=frontcover&img=1&zoom=1',
  );
});

test('a Google volume found by ISBN counts only when it carries that exact ISBN', async () => {
  const fetchImpl = async (input) => {
    const url = new URL(String(input));
    if (url.host === 'openlibrary.org') return json({ docs: [] });
    // Google's isbn: search answers with some other edition.
    return json({
      items: [
        {
          volumeInfo: {
            imageLinks: { thumbnail: 'https://books.google.com/books/content?id=OTHER12345' },
            industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780000000001' }],
          },
        },
      ],
    });
  };
  assert.equal(await findCover({ isbn: '9780385534260' }, { fetchImpl }), null);
});

test('a shelf book with an ISBN takes an exact-ISBN cover or none: no title search', async () => {
  const w = web({ olSearch: { 'title:"The Wager"': 999 } });
  assert.equal(await findCover({ isbn: '9780385534260', title: 'The Wager' }, { ...w, exact: true }), null);
  assert.ok(w.calls.every((c) => !/title/.test(decodeURIComponent(c))));
  assert.equal(
    await findCover({ isbn: '9780385534260', title: 'The Wager' }, w),
    'https://covers.openlibrary.org/b/id/999-M.jpg',
  );
});

test('Google Books gets the key in a header, never in the URL', async () => {
  const seen = [];
  const fetchImpl = async (input, init = {}) => {
    seen.push({ url: String(input), headers: init.headers || {} });
    return json({ docs: [], items: [] });
  };
  await findCover({ isbn: '9780385534260', title: 'The Wager' }, { fetchImpl, env: { GOOGLE_BOOKS_API_KEY: 'k-SECRET-1' } });
  const google = seen.filter((s) => s.url.includes('googleapis.com'));
  assert.ok(google.length > 0);
  assert.ok(seen.every((s) => !s.url.includes('k-SECRET-1')));
  assert.ok(google.every((s) => s.headers['x-goog-api-key'] === 'k-SECRET-1'));
});

test('a stored Open Library cover by ISBN counts as no cover: a reader is never sent to a rate-limited address', async () => {
  const w = web();
  const { person } = setup({ fetchImpl: w.fetchImpl });
  const { org } = await newClub(person);
  const book = (
    await org('POST', '/api/books', { title: 'The Wager', coverUrl: 'https://covers.openlibrary.org/b/isbn/9780385534260-M.jpg' })
  ).body.book;
  assert.doesNotMatch(book.cover, /[?&]f=/);
  const res = await org.raw('GET', book.cover);
  // 404, so the page keeps its typeset cover; and nobody outside Stoa is asked anything.
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('location'), null);
  assert.deepEqual(w.calls, [], 'no outbound fetch on this path');
});

test('a cover address says which site it loads from, for the credit line', async () => {
  const { person } = setup({ fetchImpl: web().fetchImpl });
  const { org } = await newClub(person);
  const add = async (coverUrl) => (await org('POST', '/api/books', { title: `T ${coverUrl.length}`, coverUrl })).body.book;
  const ol = await add('https://covers.openlibrary.org/b/id/12345-M.jpg');
  assert.match(ol.cover, /&f=o$/);
  const g = await add('https://books.google.com/books/content?id=AbCdEf12345&printsec=frontcover&img=1&zoom=1');
  assert.match(g.cover, /&f=g$/);
  const res = await org.raw('GET', g.cover);
  assert.equal(res.status, 302);
  assert.equal(
    res.headers.get('location'),
    'https://books.google.com/books/content?id=AbCdEf12345&printsec=frontcover&img=1&zoom=1',
  );
});

test('nothing keeps cover images: not the route, not the service worker', async () => {
  const route = await readFile(new URL('../src/covers.js', import.meta.url), 'utf8');
  assert.doesNotMatch(route, /caches|arrayBuffer|\.put\(/, 'the route holds no image bytes and no edge cache');
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(sw, /covers/i, 'the service worker has no cover cache, so the old one is deleted on activate');
  assert.match(sw, /keys\.filter\(\(k\) => k !== CACHE\)/, 'every cache but the current one goes on activate');
});

test('Help says covers load from Open Library and Google Books', async () => {
  const help = await readFile(new URL('../public/help.js', import.meta.url), 'utf8');
  assert.match(help, /Book covers load from Open Library or Google Books, and Google may set its own cookie when it sends one\./);
  assert.match(
    help,
    /Book covers come from Open Library, which the Internet Archive runs, and from Google Books, so your browser asks them for each image\./,
  );
  assert.match(help, /Google may set a cookie of its own\./);
});

test('the redirect goes only to Open Library or Google Books, decided from the stored book, never from the address', async () => {
  const w = web({ olSearch: { 'title:"Say Nothing" author:"Patrick Radden Keefe"': 77 } });
  const { person, db } = setup({ fetchImpl: w.fetchImpl });
  const { org } = await newClub(person);
  const club = (
    await org('POST', '/api/books', { title: 'T', coverUrl: 'https://covers.openlibrary.org/b/olid/OL7353617M-M.jpg' })
  ).body.book;
  const mine = (await org('POST', '/api/me/books', { title: 'Say Nothing', authors: ['Patrick Radden Keefe'], shelf: 'want' }))
    .body.book;
  await db.run('INSERT INTO pick_covers (id, cover_url, cover_checked_at) VALUES (?, ?, ?)', [
    'stoner',
    'https://books.google.com/books/content?id=AbCdEf12345&printsec=frontcover&img=1&zoom=1',
    1,
  ]);
  const visitor = person();
  // A book on someone's own shelf is asked for by its reader; the others by anyone.
  const ask = (path) => (path === mine.cover || path.startsWith(`${mine.cover}&`) ? { cookie: org.cookie() } : {});
  for (const path of [club.cover, mine.cover, '/api/covers/pick/stoner?v=1']) {
    const clean = (await visitor.raw('GET', path, undefined, ask(path))).headers.get('location');
    for (const extra of [
      '',
      '&s=L',
      '&f=g',
      '&f=https://evil.example/',
      '&location=https://evil.example/x.jpg&url=//evil.example',
    ]) {
      const res = await visitor.raw('GET', `${path}${extra}`, undefined, ask(path));
      assert.equal(res.status, 302, `${path}${extra}`);
      const to = new URL(res.headers.get('location'));
      assert.equal(to.protocol, 'https:');
      assert.ok(['covers.openlibrary.org', 'books.google.com'].includes(to.host), to.href);
      // A tampered address changes nothing: the same target as the clean one (only s= picks a size).
      if (extra !== '&s=L') assert.equal(to.href, clean);
    }
  }
  // A cover address in the database that is not one of ours is never a target.
  await db.run('UPDATE pick_covers SET cover_url = ? WHERE id = ?', ['https://evil.example/x.jpg', 'stoner']);
  assert.equal((await visitor.raw('GET', '/api/covers/pick/stoner?v=1')).headers.get('location'), null);
});

test('a picked book says which site its cover loads from once that is known', async () => {
  const env = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app' };
  const { person, db } = setup({ env, fetchImpl: web().fetchImpl });
  const visitor = person();
  const coverOf = async () => (await visitor('GET', '/api/picks/stoner')).body.book.cover;
  assert.equal(await coverOf(), '/api/covers/pick/stoner?v=1');
  await db.run('INSERT INTO pick_covers (id, cover_url, cover_checked_at) VALUES (?, ?, ?)', [
    'stoner',
    'https://covers.openlibrary.org/b/id/77-M.jpg',
    1,
  ]);
  assert.equal(await coverOf(), '/api/covers/pick/stoner?v=1&f=o');
});

test('a cover on someone’s own shelf answers only for them, or for anyone once their reader page is public', async () => {
  const w = web({ olSearch: { 'title:"Say Nothing" author:"Patrick Radden Keefe"': 77 } });
  const { person, db } = setup({ fetchImpl: w.fetchImpl });
  const { org, club } = await newClub(person);
  const mine = (await org('POST', '/api/me/books', { title: 'Say Nothing', authors: ['Patrick Radden Keefe'], shelf: 'want' }))
    .body.book;
  const own = await org.raw('GET', mine.cover, undefined, { cookie: org.cookie() });
  assert.equal(own.status, 302);
  assert.equal(own.headers.get('cache-control'), 'private, max-age=3600', 'kept by their own browser only');

  // Signed out, or signed in as someone else: the plain "no cover" answer, which says nothing about the shelf.
  const visitor = person();
  const other = person();
  await other('POST', '/api/join', { code: club.inviteCode, name: 'Bea', email: 'bea@example.com' });
  assert.ok(other.cookie(), 'Bea is signed in');
  for (const [who, headers] of [
    ['signed out', {}],
    ['someone else', { cookie: other.cookie() }],
  ]) {
    const res = await visitor.raw('GET', mine.cover, undefined, headers);
    assert.equal(res.status, 404, who);
    assert.equal(res.headers.get('location'), null, who);
    assert.equal(res.headers.get('cache-control'), 'private, no-store', `${who}: not kept, so a later sign-in sees the cover`);
  }
  // An id that doesn't exist gets the very same answer, so a hidden book can't be told from a missing one.
  const missing = await visitor.raw('GET', '/api/covers/mine/nosuchbook1?v=1');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'private, no-store');

  // A public reader page shows its shelf, covers too.
  const reader = await db.first('SELECT reader_id FROM reader_books WHERE id = ?', [mine.id]);
  await db.run('INSERT OR IGNORE INTO readers (id, handle, public, updated_at) VALUES (?, ?, 0, 1)', [
    reader.reader_id,
    'ana-lima',
  ]);
  await db.run('UPDATE readers SET public = 1 WHERE id = ?', [reader.reader_id]);
  const open = await visitor.raw('GET', mine.cover);
  assert.equal(open.status, 302);
  assert.equal(open.headers.get('cache-control'), 'public, max-age=3600');

  // On a private Stoa, a public page is for signed-in people only.
  const priv = setup({ env: { PRIVATE: 'true' }, fetchImpl: w.fetchImpl });
  const club2 = await newClub(priv.person);
  const book2 = (
    await club2.org('POST', '/api/me/books', { title: 'Say Nothing', authors: ['Patrick Radden Keefe'], shelf: 'want' })
  ).body.book;
  const r2 = await priv.db.first('SELECT reader_id FROM reader_books WHERE id = ?', [book2.id]);
  await priv.db.run('INSERT OR IGNORE INTO readers (id, handle, public, updated_at) VALUES (?, ?, 1, 1)', [
    r2.reader_id,
    'ana-two',
  ]);
  await priv.db.run('UPDATE readers SET public = 1 WHERE id = ?', [r2.reader_id]);
  assert.equal((await priv.person().raw('GET', book2.cover)).status, 404);
});

test('a pinned pick shows the checked edition, whatever the lookup or the cache holds (SPQR, Theo’s audit)', async () => {
  const { PINNED_PICK_COVERS } = await import('../src/covers.js');
  assert.equal(PINNED_PICK_COVERS.spqr, 10382021);
  const { pickById } = await import('../src/picks.js');
  for (const [id, cover] of Object.entries(PINNED_PICK_COVERS)) {
    assert.ok(pickById.has(id), `${id} is a pick`);
    assert.ok(Number.isInteger(cover) && cover > 0, id);
  }
  const fetched = [];
  const { person, db } = setup({
    fetchImpl: async (url) => {
      fetched.push(String(url));
      throw new Error('no network');
    },
  });
  // The wrong edition already in the cache, as on production.
  await db.run('INSERT INTO pick_covers (id, cover_url, cover_checked_at) VALUES (?, ?, ?)', [
    'spqr',
    'https://covers.openlibrary.org/b/id/7418788-M.jpg',
    1,
  ]);
  const visitor = person();
  for (const [s, size] of [
    ['', 'M'],
    ['&s=L', 'L'],
    ['&s=S', 'M'],
  ]) {
    const res = await visitor.raw('GET', `/api/covers/pick/spqr?v=1${s}`);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), `https://covers.openlibrary.org/b/id/10382021-${size}.jpg?default=false`);
  }
  assert.deepEqual(fetched, [], 'no lookup for a pinned pick');
  assert.equal((await visitor('GET', '/api/picks/spqr')).body.book.cover, '/api/covers/pick/spqr?v=1&f=o');
  // An unpinned pick still uses its cache.
  await db.run('INSERT INTO pick_covers (id, cover_url, cover_checked_at) VALUES (?, ?, ?)', [
    'stoner',
    'https://covers.openlibrary.org/b/id/77-M.jpg',
    1,
  ]);
  assert.equal(
    (await visitor.raw('GET', '/api/covers/pick/stoner?v=1')).headers.get('location'),
    'https://covers.openlibrary.org/b/id/77-M.jpg?default=false',
  );
});
