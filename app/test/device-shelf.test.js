// "Keep my shelf" (SPEC-FIRST-FIVE §3.5, §6): the device shelf written to an account once (src/device-shelf.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';
import { DEVICE_BATCH } from '../src/device-shelf.js';
import { ONE_SITE_HEADER, markOneSite, oneSiteAllowed } from '../src/one-site.js';
import { markFromSite, siteAllowed } from '../src/site-session.js';
import { titleRef } from '../src/signals.js';
import { appSource } from './app-source.js';

const noFetch = async () => {
  throw new Error('Keep my shelf must not fetch');
};

// The route answers only on stoareads.com in the one-site mode: its requests are marked as worker.js siteGateway marks
// them (`one`); everything else (setting up the club) goes to the API as it is.
const env = { ONE_SITE: 'on' };
let one = true;
const mark = (request) => {
  if (!one || new URL(request.url).pathname !== '/api/me/device-shelf') return;
  request.headers.set(ONE_SITE_HEADER, '1');
  markFromSite(request);
  markOneSite(request, env);
};

async function reader() {
  const t = setup({ env, fetchImpl: noFetch, mark });
  const { org } = await newClub(t.person);
  return { ...t, nora: org };
}

const shelfOf = async (who) =>
  Object.fromEntries(
    (await who('GET', '/api/me/books')).body.books.map((b) => [b.title, { shelf: b.shelf, rating: b.rating ?? null }]),
  );

test('loved books go on Read with a like and no date; saved ones on Want to read, in the order sent', async () => {
  const { nora } = await reader();
  const res = await nora('POST', '/api/me/device-shelf', {
    books: [{ id: '1491', loved: true }, { id: '13-bankers-johnson' }, { id: '12-million-stuffed-shark-thompson', loved: false }],
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    added: 3,
    already: 0,
    unknown: 0,
    full: 0,
    taken: ['1491', '13-bankers-johnson', '12-million-stuffed-shark-thompson'],
    adds: ['1491', '13-bankers-johnson', '12-million-stuffed-shark-thompson'],
  });
  const books = (await nora('GET', '/api/me/books')).body.books;
  const by = Object.fromEntries(books.map((b) => [b.title, b]));
  assert.equal(by['1491'].shelf, 'read');
  assert.equal(by['1491'].finishedOn ?? null, null);
  assert.equal(by['1491'].rating ?? null, null, 'a loved tap is never turned into stars');
  assert.equal(by['13 Bankers'].shelf, 'want');
  assert.equal(by['The $12 Million Stuffed Shark'].shelf, 'want');
  const want = books.filter((b) => b.shelf === 'want').map((b) => b.title);
  assert.deepEqual(want, ['13 Bankers', 'The $12 Million Stuffed Shark']);
  const taste = (await nora('GET', '/api/me/taste')).body;
  assert.deepEqual(
    taste.opinions.map((o) => [o.book, o.opinion]),
    [[titleRef('1491', ['Charles C. Mann']), 'like']],
  );
});

test('it merges and never changes what is there, so sending it twice adds nothing', async () => {
  const { nora } = await reader();
  // Already on the account: 1491 on Want to read, and a dislike on it.
  await nora('POST', '/api/me/books', { title: '1491', authors: ['Charles C. Mann'] });
  const ref = encodeURIComponent(titleRef('1491', ['Charles C. Mann']));
  assert.equal((await nora('PUT', `/api/me/opinions/${ref}`, { opinion: 'dislike' })).status, 200);
  const before = await shelfOf(nora);
  const send = {
    books: [
      { id: '1491', loved: true },
      { id: '13-bankers-johnson', loved: true },
    ],
  };
  assert.deepEqual((await nora('POST', '/api/me/device-shelf', send)).body, {
    added: 1,
    already: 1,
    unknown: 0,
    full: 0,
    taken: ['1491', '13-bankers-johnson'],
    adds: ['13-bankers-johnson'],
  });
  const after = await shelfOf(nora);
  assert.deepEqual(after['1491'], before['1491'], 'shelf and rating unchanged');
  assert.equal(after['13 Bankers'].shelf, 'read');
  const opinions = (await nora('GET', '/api/me/taste')).body.opinions;
  assert.equal(opinions.find((o) => o.book === titleRef('1491', ['Charles C. Mann'])).opinion, 'dislike');
  // Safe to repeat (§6 rule 6).
  assert.deepEqual((await nora('POST', '/api/me/device-shelf', send)).body, {
    added: 0,
    already: 2,
    unknown: 0,
    full: 0,
    taken: ['1491', '13-bankers-johnson'],
    adds: [],
  });
  assert.equal((await nora('GET', '/api/me/books')).body.books.length, 2);
});

test('only Stoa’s own books by id: unknown, malformed and repeated ids are left out and counted', async () => {
  const { nora } = await reader();
  const res = await nora('POST', '/api/me/device-shelf', {
    books: [
      { id: 'no-such-book-anywhere' },
      { id: '../etc' },
      { id: 42 },
      null,
      { id: '1491', title: 'Something else', authors: ['Someone'] },
      { id: '1491' },
    ],
  });
  assert.deepEqual(res.body, { added: 1, already: 0, unknown: 5, full: 0, taken: ['1491'], adds: ['1491'] });
  assert.deepEqual(Object.keys(await shelfOf(nora)), ['1491'], 'the title and authors come from the catalog, never the page');
});

test('dry: says what it would add and writes nothing', async () => {
  const { nora } = await reader();
  await nora('POST', '/api/me/books', { title: '1491', authors: ['Charles C. Mann'] });
  const res = await nora('POST', '/api/me/device-shelf', {
    books: [{ id: '1491', loved: true }, { id: '13-bankers-johnson', loved: true }, { id: 'no-such-book-anywhere' }],
    dry: true,
  });
  assert.deepEqual(res.body, {
    added: 1,
    already: 1,
    unknown: 1,
    full: 0,
    taken: ['1491', '13-bankers-johnson'],
    adds: ['13-bankers-johnson'],
  });
  assert.deepEqual(Object.keys(await shelfOf(nora)), ['1491']);
  assert.deepEqual((await nora('GET', '/api/me/taste')).body.opinions, []);
});

test('only on stoareads.com in the one-site mode: elsewhere the route isn’t there (Forge on #400)', async () => {
  const { nora } = await reader();
  one = false;
  try {
    assert.equal((await nora('POST', '/api/me/device-shelf', { books: [{ id: '1491' }] })).status, 404);
  } finally {
    one = true;
  }
  assert.equal((await nora('POST', '/api/me/device-shelf', { books: [{ id: '1491' }] })).status, 200);
});

test('two writes at once add a book once: the insert skips what is already there (Forge on #400)', async () => {
  const { nora, db } = await reader();
  // Two tabs: both read the account before either writes, as can happen on a real database.
  const all = db.all.bind(db);
  let reads = 0;
  let release;
  const bothRead = new Promise((r) => (release = r));
  db.all = async (sql, args) => {
    const rows = await all(sql, args);
    if (/^SELECT title, authors FROM reader_books/.test(sql)) {
      if (++reads === 2) release();
      await bothRead;
    }
    return rows;
  };
  const send = { books: [{ id: '1491' }, { id: '13-bankers-johnson', loved: true }] };
  await Promise.all([nora('POST', '/api/me/device-shelf', send), nora('POST', '/api/me/device-shelf', send)]);
  db.all = all;
  assert.equal(reads, 2);
  const titles = (await nora('GET', '/api/me/books')).body.books.map((b) => b.title).sort();
  assert.deepEqual(titles, ['13 Bankers', '1491']);
});

test('signed in, POST only, and batches of at most DEVICE_BATCH', async () => {
  const { nora, person } = await reader();
  assert.equal((await person()('POST', '/api/me/device-shelf', { books: [] })).status, 401);
  assert.equal((await nora('GET', '/api/me/device-shelf')).status, 405);
  assert.equal((await nora('POST', '/api/me/device-shelf', { books: 'all' })).status, 400);
  const many = Array.from({ length: DEVICE_BATCH + 1 }, () => ({ id: '1491' }));
  assert.equal((await nora('POST', '/api/me/device-shelf', { books: many })).status, 400);
  const res = await nora.raw('POST', '/api/me/device-shelf', { books: [] }, { cookie: nora.cookie() });
  assert.match(res.headers.get('cache-control'), /no-store/);
});

test('reachable from stoareads.com in the one-site mode only, and nothing here calls a model or a third party', () => {
  assert.equal(oneSiteAllowed('/api/me/device-shelf', 'POST'), true);
  assert.equal(siteAllowed('POST', '/api/me/device-shelf'), false);
  const src = readFileSync(new URL('../src/device-shelf.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /fetch\(|ai\.js|jev|grok|rerank|anthropic|signals?'\)|analytics\(/i);
});

// ---- The page's side (public/device-shelf.js) ----------------------------------------------------------------------

const { readDeviceShelf, shownDeviceShelf, keepDeviceShelf, deviceShelfStep, KEY, CHOSE, LEFT } =
  await import('../public/device-shelf.js');

function memory(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    map: m,
  };
}
const kept = (books) => memory({ [KEY]: JSON.stringify({ v: 1, books }) });
// The server stand-in: `unknown` ids aren't Stoa's, `already` ids are on the account. `calls` logs the writes only.
const fakeApi = (has = 0, fail = false, unknown = [], already = []) => {
  const calls = [];
  const dry = [];
  const api = async (method, path, body) => {
    if (method === 'GET') return { books: Array.from({ length: has }, () => ({})) };
    (body.dry ? dry : calls).push([method, path, body]);
    if (fail && !body.dry) throw new Error('offline');
    const taken = body.books.map((b) => b.id).filter((id) => !unknown.includes(id));
    const adds = taken.filter((id) => !already.includes(id));
    return {
      added: adds.length,
      already: taken.length - adds.length,
      unknown: body.books.length - taken.length,
      full: 0,
      taken,
      adds,
    };
  };
  return { api, calls, dry };
};
// The page's ask, answering Add (running the write) or Not now, and noting what it was shown.
const asker =
  (answer, log = []) =>
  async ({ n, books, keep, asked }) => (log.push({ n, titles: books.map((b) => b.title), asked }), answer ? keep() : null);

test('the device shelf is read again here: ids checked, each once, loved only when exactly true', () => {
  const store = kept([
    { id: 'spqr', loved: true },
    { id: 'spqr' },
    { id: 'Bad Id' },
    { id: 'nudge', loved: 'yes' },
    null,
    { id: 'meditations', title: 'x', path: '/book/meditations' },
  ]);
  assert.deepEqual(readDeviceShelf(store), [
    { id: 'spqr', loved: true },
    { id: 'nudge', loved: false },
    { id: 'meditations', loved: false },
  ]);
  assert.deepEqual(readDeviceShelf(memory({ [KEY]: '{not json' })), []);
  assert.deepEqual(readDeviceShelf(null), []);
});

test('the question shows the books as the device has them, and only ids and loved flags are sent', async () => {
  const store = kept([
    { id: 'spqr', title: ' SPQR ', author: 'Mary Beard', loved: true },
    { id: 'spqr', title: 'dupe' },
    { id: 'nudge', title: 7, author: { x: 1 } },
    { id: 'Bad Id', title: 'Left out' },
    { id: 'long', title: 'T'.repeat(400) },
  ]);
  assert.deepEqual(shownDeviceShelf(store).slice(0, 2), [
    { id: 'spqr', loved: true, title: 'SPQR', author: 'Mary Beard' },
    { id: 'nudge', loved: false, title: 'nudge', author: '' },
  ]);
  assert.equal(shownDeviceShelf(store)[2].title.length, 300);
  assert.deepEqual(shownDeviceShelf(null), []);
  const seen = [];
  const { api, calls } = fakeApi(0);
  await deviceShelfStep({ api, ask: asker(true, seen), store, tab: memory() });
  assert.deepEqual(seen, [{ n: 3, titles: ['SPQR', 'nudge', 'T'.repeat(300)], asked: true }]);
  assert.deepEqual(calls[0][2].books, [
    { id: 'spqr', loved: true },
    { id: 'nudge', loved: false },
    { id: 'long', loved: false },
  ]);
});

test('the device copy is cleared only after every batch succeeds, and only the books sent', async () => {
  const books = Array.from({ length: 150 }, (_, i) => ({ id: `b${i}` }));
  const store = kept(books);
  const { api, calls } = fakeApi();
  assert.equal((await keepDeviceShelf(api, store)).added, 150);
  assert.deepEqual(
    calls.map((c) => c[2].books.length),
    [100, 50],
  );
  assert.deepEqual(JSON.parse(store.getItem(KEY)).books, []);
  const failing = kept(books);
  await assert.rejects(keepDeviceShelf(fakeApi(0, true).api, failing));
  assert.equal(JSON.parse(failing.getItem(KEY)).books.length, 150, 'nothing lost when the write fails');
});

test('a book Stoa doesn’t list stays on the device, and isn’t offered again (Vera, #400)', async () => {
  const store = kept([{ id: 'zero-to-one', loved: true }, { id: '100-hart' }, { id: 'high-output-management' }]);
  const got = await keepDeviceShelf(fakeApi(0, false, ['100-hart']).api, store);
  assert.deepEqual([got.added, got.unknown], [2, 1]);
  assert.deepEqual(
    JSON.parse(store.getItem(KEY)).books.map((b) => b.id),
    ['100-hart'],
    'still on the device for the site’s own pages',
  );
  assert.deepEqual(JSON.parse(store.getItem(LEFT)), ['100-hart']);
  assert.deepEqual(readDeviceShelf(store), [], 'not asked about again');
  assert.equal(await deviceShelfStep({ api: fakeApi(1).api, ask: asker(true), store, tab: memory() }), null);
  // A reply without `taken` clears nothing and sets nothing aside.
  const old = kept([{ id: 'spqr' }]);
  await keepDeviceShelf(async () => ({ added: 1 }), old);
  assert.equal(JSON.parse(old.getItem(KEY)).books.length, 1);
  assert.equal(old.getItem(LEFT), null);
});

test('only the books the account would add are counted and shown; none, and nothing is asked (Juno, #400)', async () => {
  const store = kept([
    { id: 'zero-to-one', title: 'Zero to One', loved: true },
    { id: '100-hart', title: 'The 100' },
    { id: 'high-output-management', title: 'High Output Management' },
  ]);
  const seen = [];
  const { api, calls, dry } = fakeApi(1, false, ['100-hart'], ['high-output-management']);
  const r = await deviceShelfStep({ api, ask: asker(true, seen), store, tab: memory() });
  assert.deepEqual(seen, [{ n: 1, titles: ['Zero to One'], asked: true }]);
  assert.equal(dry.length, 1, 'asked of the server first, without writing');
  assert.equal(calls.length, 1);
  assert.deepEqual([r.added, r.already, r.unknown], [1, 1, 1]);
  assert.deepEqual(
    JSON.parse(store.getItem(KEY)).books.map((b) => b.id),
    ['100-hart'],
  );
  // Everything already there, or not Stoa's: no question at all.
  const none = kept([{ id: 'high-output-management' }, { id: '100-hart' }]);
  const quiet = [];
  const f = fakeApi(1, false, ['100-hart'], ['high-output-management']);
  assert.equal(await deviceShelfStep({ api: f.api, ask: asker(true, quiet), store: none, tab: memory() }), null);
  assert.deepEqual([quiet.length, f.calls.length], [0, 0]);
  // …and the device is settled, so the next page load asks the server nothing (Forge, #400).
  assert.deepEqual(JSON.parse(none.getItem(KEY)).books, [{ id: '100-hart' }]);
  assert.deepEqual(JSON.parse(none.getItem(LEFT)), ['100-hart']);
  assert.deepEqual(readDeviceShelf(none), []);
  const again = fakeApi(1, false, ['100-hart'], ['high-output-management']);
  assert.equal(await deviceShelfStep({ api: again.api, ask: asker(true), store: none, tab: memory() }), null);
  assert.equal(again.dry.length, 0);
});

test('a failed write keeps every book on the device, and Try again runs the same write', async () => {
  const store = kept([{ id: 'spqr' }, { id: 'nudge' }]);
  let fail = true;
  const api = async (method, path, body) => {
    if (fail && !body.dry) throw new Error('offline');
    const ids = body.books.map((b) => b.id);
    return { added: ids.length, already: 0, unknown: 0, full: 0, taken: ids, adds: ids };
  };
  const r = await deviceShelfStep({
    api,
    store,
    tab: memory(),
    ask: async ({ keep }) => {
      await assert.rejects(keep());
      assert.equal(readDeviceShelf(store).length, 2, 'nothing cleared');
      fail = false;
      return keep();
    },
  });
  assert.deepEqual([r.kept, r.added], [true, 2]);
  assert.deepEqual(JSON.parse(store.getItem(KEY)).books, []);
});

test('a sign-in asks before taking the shelf, unless the reader chose Keep my shelf on an empty account', async () => {
  const log = [];
  // Chose "Keep my shelf" in this tab, new account: kept without a question (the page still says how it went).
  let tab = memory({ [CHOSE]: '1' });
  let r = await deviceShelfStep({ api: fakeApi(0).api, ask: asker(true, log), store: kept([{ id: 'spqr', loved: true }]), tab });
  assert.equal(r.kept, true);
  assert.deepEqual(
    log.map((x) => x.asked),
    [false],
  );
  assert.equal(tab.getItem(CHOSE), null, 'the choice is used once');
  // Chose it, but the account already has books: asked (§6 rule 4).
  r = await deviceShelfStep({
    api: fakeApi(3).api,
    ask: asker(true, log),
    store: kept([{ id: 'spqr' }, { id: 'nudge' }]),
    tab: memory({ [CHOSE]: '1' }),
  });
  assert.deepEqual([r.kept, log[1].n, log[1].asked], [true, 2, true]);
  // Didn't choose it (a shared device, a later sign-in): always asked (§6 rule 5); Not now isn't asked again here.
  tab = memory();
  const store = kept([{ id: 'spqr' }]);
  const { api, calls } = fakeApi(0);
  assert.equal((await deviceShelfStep({ api, ask: asker(false), store, tab })).kept, false);
  assert.equal(await deviceShelfStep({ api, ask: asker(true), store, tab }), null);
  assert.equal(calls.length, 0, 'nothing is written without a yes');
  assert.equal(readDeviceShelf(store).length, 1, 'Not now leaves the device shelf as it is');
  // Nothing on the device: nothing to do, and the flag is still cleared.
  tab = memory({ [CHOSE]: '1' });
  assert.equal(await deviceShelfStep({ api, ask: asker(true), store: memory(), tab }), null);
  assert.equal(tab.getItem(CHOSE), null);
});

test('the app runs the step once a page load, on the one site only, and a kept shelf skips the first run', () => {
  const app = appSource();
  // Only when this browser holds a shelf (or the site's flag) is device-shelf.js asked for (first-load budget).
  assert.match(app, /if \(BASE && me && !shelfAsked && deviceShelfHere\(\)\) \{/);
  // The books under the lede: six compact rows at most, then "and {n − 6} more" (Juno, #400).
  const ask = app.slice(app.indexOf('function askDeviceShelf('), app.indexOf('let restoring = null;'));
  assert.match(app, /const SHELF_SHOWN = 6;/);
  assert.match(ask, /const shown = books\.length <= SHELF_SHOWN \+ 1 \? books : books\.slice\(0, SHELF_SHOWN\);/);
  assert.match(ask, /cover\(\{ title: b\.title, authors: b\.author \? \[b\.author\] : \[\] \}, 'S'\)/);
  assert.match(ask, /`and \$\{rest\} more`/);
  assert.match(ask, /' Loved'/);
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.device-shelf-ask h1 \{\s*font-size: var\(--t-title-card\);\s*text-wrap: balance;/);
  // After Add the page stays: one status line with the server's count, See My books, then Continue; a failure keeps
  // the books and offers Try again; Not now says nothing (Juno, #400).
  assert.match(ask, /h\('p', \{ class: 'device-shelf-actions', role: 'status' \}\)/);
  assert.match(ask, /const k = got\.added \+ got\.already;/);
  assert.match(ask, /k === 1 \? ' Added the book to your account\.' : ` Added \$\{k\} books to your account\.`/);
  assert.match(ask, /h\('a', \{ class: 'button secondary', href: shelfPath\(\) \}, `See \$\{myShelf\(\)\}`\)/);
  assert.match(ask, /button\('Continue', 'button', \(\) => resolve\(got\)\)/);
  assert.match(ask, /head\.textContent = 'Added to your account';\n\s+lede\.remove\(\);/);
  // The buttons (then how it went) come straight under the lede, above the list.
  assert.match(ask, /head,\n\s+lede,\n(?:\s+\/\/[^\n]*\n)*\s+actions,\n\s+books\.length/);
  assert.match(ask, /`Couldn’t add them\. They’re still on this \$\{where\}\.`/);
  assert.match(ask, /button\('Try again', 'button', run\)/);
  assert.match(ask, /button\('Not now', 'button secondary', \(\) => resolve\(null\)\)/);
  assert.match(
    app,
    /if \(shelf\?\.kept && path\.startsWith\('\/welcome'\)\) return \(history\.replaceState\(null, '', '\/'\), route\(\)\);/,
  );
  assert.match(app, /fresh && to === '\/' && !\(BASE && readDeviceShelf\(\)\.length\) \? '\/welcome\/subjects' : to/);
  // One site: the onward page loads fresh, so the server draws the signed-in header (Juno, #400).
  assert.match(app, /if \(BASE\) return location\.replace\(clubHref\(next === '\/' \? DOOR : next\)\);/);
  const page = readFileSync(new URL('../public/device-shelf.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /sendBeacon|navigator\.|\bfetch\(|\/api\/me\/signals/);
});
