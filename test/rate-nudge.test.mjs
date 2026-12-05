// The "Rate books you've read" strip on the signed-in .com home (SPEC-PRE-SPRINT §E; shared/onboarding/): the books
// it offers, where its slot sits, and that it loads only signed in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GALLERY_ONLY } from './mode.mjs';
import { OUT, build, check } from '../scripts/rate-books.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the books to rate are this build’s, ranked, most mentioned first, with real covers only', { skip: GALLERY_ONLY }, () => {
  const data = check(JSON.parse(read(OUT)));
  assert.deepEqual(data, build(), 'rate-books.json is what the build makes from the committed data');
  assert.ok(data.books.length >= 25, 'enough for "Show other books" to reach 25');
  // Breadth order, shelf books first and then the lead-genre fill (test/rate-books.test.mjs).
  for (let i = 1; i < data.books.length; i++) {
    const [a, b] = [data.books[i - 1], data.books[i]];
    assert.ok(!a.fill || b.fill, 'shelf books before fill');
    if (Boolean(a.fill) === Boolean(b.fill)) assert.ok(a.people >= b.people, 'breadth order');
  }
  const ranking = JSON.parse(read('data/rank/analysis.json')).works;
  for (const b of data.books) assert.ok(['top', 'ranked'].includes(ranking[b.id].tier), `${b.id} is ranked`);
});

test('check() refuses a cover from anywhere but Open Library or Google Books', () => {
  const book = { id: 'x', title: 'X', authors: ['A'], subject: 'history', people: 1, cover: 'https://example.com/x.jpg' };
  assert.throws(() => check({ v: 1, books: [book] }), /cover/);
  assert.doesNotThrow(() => check({ v: 1, books: [{ ...book, cover: null }] }));
});

test('home has one empty strip slot, signed-in only, before Ways in', { skip: GALLERY_ONLY }, () => {
  for (const p of ['site/index.html', 'site/_home/00.txt']) {
    const html = read(p);
    const slot = html.indexOf('<div class="w rn" data-rate-nudge data-signed-in-only></div>');
    assert.ok(slot > 0, `${p} has the slot`);
    assert.equal(html.split('data-rate-nudge').length, 2, 'one slot');
    assert.ok(slot > html.indexOf('class="w intro"') && slot < html.indexOf('aria-labelledby="wy"'), 'after the search, before Ways in');
  }
  assert.doesNotMatch(read('site/society/index.html'), /data-rate-nudge/);
});

test('signed out costs nothing: the strip’s code, styles and books load only from site.js, signed in', () => {
  const site = read('site/site.js');
  assert.match(site, /signedIn\(\)\)\s*import\('\.\/rate-nudge\.js'\)/);
  for (const p of GALLERY_ONLY ? ['site/index.html'] : ['site/index.html', 'site/_home/00.txt']) assert.doesNotMatch(read(p), /onboarding\.(css|js)|rate-nudge\.js|rate-books/);
  const nudge = read('site/rate-nudge.js');
  assert.match(nudge, /from '\.\/onboarding\/onboarding\.js'/);
  // Only the member's own list and this site's books: no other host is called.
  const urls = [...nudge.matchAll(/(?:fetch\(|send\('[A-Z]+',\s*|const at = \(id\) => )['"`]([^'"`]+)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 3);
  for (const [, arg] of nudge.matchAll(/send\('[A-Z]+',\s*([^,)]+)/g)) assert.match(arg, /^('\/api\/me\/books'|at\()/, arg);
  for (const url of urls) assert.match(url, /^\/(api\/me\/books|onboarding\/rate-books\.json)/, url);
  assert.match(read('site/session-state.js'), /stoa\.rate-nudge\.done/);
});

// The Worker marks the slot due server-side (Juno on #355: nothing inserted after paint).
import * as main from '../worker/site.js';
import { RATE_SLOT, ratingsDue } from '../worker/rate-due.js';
const worker = main.default;

function homeEnv({ books = null, status = 200, delay = 0 } = {}) {
  const calls = [];
  return {
    calls,
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url ?? req).pathname;
        if (p === '/_home/n.txt') return new Response('1');
        return new Response(`<!doctype html><html><head></head><body><main>${RATE_SLOT}</main></body></html>`, { headers: { 'content-type': 'text/plain' } });
      },
    },
    APP: {
      fetch: async (req) => {
        calls.push([req.method, new URL(req.url).pathname, req.headers.get('cookie')]);
        if (delay) await new Promise((r) => setTimeout(r, delay));
        return new Response(JSON.stringify({ books }), { status, headers: { 'content-type': 'application/json' } });
      },
    },
  };
}
const rated = (n, extra = 0) => [...Array.from({ length: n }, (_, i) => ({ id: `r${i}`, rating: 4 })), ...Array.from({ length: extra }, (_, i) => ({ id: `u${i}`, rating: null }))];
const home = (e, cookie) => worker.fetch(new Request('https://stoareads.com/', { headers: cookie ? { cookie } : {} }), e);

test('home: under five ratings, the slot is due from the first byte; at five it is not; signed out never asks', async () => {
  for (const [books, due] of [[rated(0), true], [rated(4, 3), true], [rated(5), false], [rated(9), false]]) {
    const e = homeEnv({ books });
    const res = await home(e, 'stoa_session=s; stoa_state=in');
    const html = await res.text();
    assert.equal(html.includes('data-rate-nudge data-signed-in-only data-due></div>'), due, `${books.filter((b) => b.rating).length} rated`);
    assert.equal(res.headers.get('cache-control'), 'private, no-store', 'a signed-in home is never cached');
    assert.deepEqual(e.calls, [['GET', '/api/me/books', 'stoa_session=s; stoa_state=in']], 'one read of the member’s own list');
  }
  const e = homeEnv({ books: rated(0) });
  const res = await home(e);
  assert.ok(!(await res.text()).includes('data-due'));
  assert.equal(res.headers.get('cache-control'), 'public, max-age=0, must-revalidate', 'signed out stays the same page for everyone');
  assert.deepEqual(e.calls, [], 'signed out, the app is never asked');
});

test('home: a failed or slow answer means no strip this visit, never a late one', async () => {
  for (const opts of [{ status: 401 }, { status: 500 }, { books: 'nope' }, { books: rated(0), delay: 80 }]) {
    const e = homeEnv(opts);
    assert.equal(await ratingsDue(e, new URL('https://stoareads.com/'), new Request('https://stoareads.com/'), 40), false, JSON.stringify(opts));
  }
  assert.equal(await ratingsDue({}, new URL('https://stoareads.com/'), new Request('https://stoareads.com/')), false, 'no binding (preview)');
  // A slow app is cut off at the deadline and its subrequest aborted (Forge C1, F2).
  let signal;
  const slow = { APP: { fetch: (req) => ((signal = req.signal), new Promise(() => {})) } };
  const t = Date.now();
  assert.equal(await ratingsDue(slow, new URL('https://stoareads.com/'), new Request('https://stoareads.com/')), false);
  assert.ok(Date.now() - t < 300, 'the default deadline is short');
  assert.equal(signal.aborted, true, 'the subrequest is aborted');
});

test('the page mounts the strip only in a slot the Worker marked due, and sign-out clears its flags', () => {
  const site = read('site/site.js');
  assert.match(site, /if \(rateSlot\?\.hasAttribute\('data-due'\) && signedIn\(\)\)/);
  assert.match(site, /stoa\.rate-nudge\.done', 'stoa\.rate-nudge\.snoozed', 'stoa\.rate-nudge\.skipped'\]\) localStorage\.removeItem/);
  assert.match(read('site/css/reading-room.css'), /\[data-signed-in\]\[data-rate-due\] \.rn\[data-due\]:empty\{min-height:var\(--rn-h\)\}/);
});

test('the Worker’s main module exports only functions and objects, as workerd requires (Vera on #355)', () => {
  for (const [name, value] of Object.entries(main)) assert.ok(typeof value === 'function' || (typeof value === 'object' && value !== null), `${name} is ${typeof value}`);
});

// The adapter against a fake /api/me/books: Undo never deletes a book that was on the member's shelves already.
async function adapter(responses) {
  globalThis.document ??= { querySelector: () => null };
  globalThis.location ??= { assign() {} };
  const { comSite } = await import('../site/rate-nudge.js');
  const calls = [];
  globalThis.fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push([init.method, path, body]);
    const out = responses[`${init.method} ${path}`] ?? {};
    return { ok: true, status: 200, json: async () => (typeof out === 'function' ? out(body) : out) };
  };
  return { site: comSite({ myBooks: async () => [] }), calls };
}
const book = { id: 'meditations', title: 'Meditations', authors: ['Marcus Aurelius'], year: 180 };

test('rate strip Undo: a book the strip added is deleted', async () => {
  const { site, calls } = await adapter({ 'POST /api/me/books': { book: { id: 'b1', rating: 4 } } });
  await site.rate(book, 4);
  await site.rate(book, null);
  assert.deepEqual(calls.map((c) => c[0]), ['POST', 'DELETE']);
  assert.equal(calls[1][1], '/api/me/books/b1');
});

test('rate strip Undo: a book already on Want to read goes back there, never deleted', async () => {
  const { site, calls } = await adapter({ 'POST /api/me/books': { book: { id: 'b2', rating: 4, shelf: 'read' }, existing: true, was: 'want' } });
  await site.rate(book, 4);
  await site.rate(book, null);
  assert.ok(!calls.some((c) => c[0] === 'DELETE'));
  assert.deepEqual(calls.at(-1), ['PATCH', '/api/me/books/b2', { shelf: 'want', rating: null }]);
});

test('rate strip Undo: a book already read keeps its own rating (old server and new)', async () => {
  // Today's server drops the rating on a book already there: the strip sets it, and Undo puts the old one back.
  const old = await adapter({ 'POST /api/me/books': { book: { id: 'b3', rating: 2.5, shelf: 'read' }, existing: true } });
  await old.site.rate(book, 4);
  await old.site.rate(book, null);
  assert.deepEqual(old.calls.map((c) => c[0]), ['POST', 'PATCH', 'PATCH']);
  assert.deepEqual(old.calls[1][2], { rating: 4 });
  assert.deepEqual(old.calls[2][2], { rating: 2.5 });
  // A server that keeps the rating and says what it was.
  const now = await adapter({ 'POST /api/me/books': { book: { id: 'b4', rating: 4, shelf: 'read' }, existing: true, was: 'read', wasRating: 3 } });
  await now.site.rate(book, 4);
  await now.site.rate(book, null);
  assert.deepEqual(now.calls.at(-1), ['PATCH', '/api/me/books/b4', { rating: 3 }]);
  // One that keeps it and doesn't say: Undo leaves the read book and its rating alone rather than guess.
  const quiet = await adapter({ 'POST /api/me/books': { book: { id: 'b5', rating: 4, shelf: 'read' }, existing: true, was: 'read' } });
  await quiet.site.rate(book, 4);
  await quiet.site.rate(book, null);
  assert.deepEqual(quiet.calls.map((c) => c[0]), ['POST']);
});

test('"Haven’t read it" keeps its skips on this browser only, and copes without storage (§E.1)', async () => {
  globalThis.document ??= { querySelector: () => null };
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const { skipped } = await import('../shared/onboarding/onboarding.js');
  skipped.set('a', true);
  skipped.set('b', true);
  skipped.set('a', false);
  assert.deepEqual([...skipped.all()], ['b']);
  store.set('stoa.rate-nudge.skipped', 'not json');
  assert.deepEqual([...skipped.all()], []);
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.doesNotThrow(() => skipped.set('c', true));
  assert.equal(skipped.all().size, 0);
  // The skip writes nothing anywhere else: notRead() calls no adapter method.
  const src = read('shared/onboarding/onboarding.js');
  const body = src.slice(src.indexOf('const notRead = '), src.indexOf('const visible = '));
  assert.doesNotMatch(body, /site\.\w+\(/);
});

test('a row byline only drops words from the stored names, down the §7.2a ladder, longest first (Juno on #359)', async () => {
  globalThis.document ??= { querySelector: () => null };
  const { bylineForms } = await import('../shared/onboarding/onboarding.js');
  assert.deepEqual(bylineForms(['Christopher R. Browning']), ['Christopher R. Browning', 'Christopher Browning', 'Browning']);
  assert.deepEqual(bylineForms(['Christopher H. Achen', 'Larry M. Bartels']), [
    'Christopher H. Achen and Larry M. Bartels',
    'Christopher Achen and Larry Bartels',
    'Achen and Bartels',
    'Achen and 1 more',
    'Achen',
  ]);
  assert.deepEqual(bylineForms(['A. B. One', 'Two Two', 'Three'])[0], 'A. B. One, Two Two and Three');
  assert.ok(bylineForms(['Martin Luther King Jr.']).includes('Martin Luther King'));
  assert.equal(bylineForms(['Vincent van Gogh']).at(-1), 'van Gogh');
  assert.deepEqual(bylineForms([]), ['']);
  // Every word of every form is a word of the names as stored (nothing invented).
  const data = JSON.parse(read('site/onboarding/rate-books.json'));
  for (const b of data.books) {
    const stored = new Set(b.authors.join(' ').replace(/,/g, '').split(/\s+/));
    for (const f of bylineForms(b.authors)) for (const w of f.replace(/,/g, '').split(/\s+/)) assert.ok(stored.has(w) || /^(?:and|more|\d+)$/.test(w), `${b.id}: ${f}`);
  }
});

test('sign-out here clears every rating-strip key, Haven’t read it included (Forge on #359)', () => {
  const src = read('site/site.js');
  const body = src.slice(src.indexOf('const signOutHere = '), src.indexOf('const here = '));
  for (const k of ['stoa.rate-nudge.done', 'stoa.rate-nudge.snoozed', 'stoa.rate-nudge.skipped']) assert.ok(body.includes(`'${k}'`), k);
});

test('the skip note steps down to fit its line, never wraps, never an ellipsis (Vera on app #249)', () => {
  const js = readFileSync(new URL('../shared/onboarding/onboarding.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../shared/onboarding/onboarding.css', import.meta.url), 'utf8');
  assert.match(js, /fitted\(\[\.\.\.new Set\(\[`Skipped \$\{book\.title\}\.`, `Skipped \$\{short\}\.`, 'Skipped\.'\]\)\]\)/);
  assert.match(js, /const sel = '\.ob-authors, \.ob-fit'/);
  assert.match(css, /\.ob-fit\s*\{\s*white-space:\s*nowrap;\s*\}/);
  assert.doesNotMatch(js, /Skipped[^`'\n]*(?:\.\.\.|…)/);
});

test('the star row narrows its boxes rather than outgrow a narrow column (Juno on #364)', () => {
  const css = readFileSync(new URL('../shared/onboarding/onboarding.css', import.meta.url), 'utf8');
  assert.match(css, /\.ob-rate\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(css, /\.ob-stars\s*\{[^}]*max-width:\s*calc\(100% \+ 10px\)[^}]*margin-left:\s*-10px/);
  assert.match(css, /\.ob-stars-lg\s*\{[^}]*max-width:\s*calc\(100% \+ 6px\)[^}]*margin-left:\s*-6px/);
  assert.match(css, /\.ob-star\s*\{[^}]*flex:\s*0 1 44px;[^}]*width:\s*44px;[^}]*min-width:\s*0/);
});

test('the strip count is there from first paint in a fixed box, so the head never re-lays (Vera, app /taste at 320)', () => {
  const js = read('shared/onboarding/onboarding.js');
  const css = read('shared/onboarding/onboarding.css');
  assert.match(js, /h\('span', \{ class: 'ob-progress' \}, mode === 'onboarding' \? '' : `0 of \$\{GOAL\}`\)/);
  assert.match(css, /\.ob-progress\s*\{[^}]*flex:\s*none;[^}]*min-width:\s*4\.625em;[^}]*text-align:\s*right/);
  assert.match(css, /\.ob-strip-head\s*\{[^}]*gap:\s*0\.75rem/);
  assert.match(css, /@media \(max-width: 399px\) \{\s*\.ob-strip-head\s*\{\s*flex-direction:\s*column;/);
});

test('Genres v2 on the books to rate: every book has its genre and sub from genre-map.tsv, and topics hold 5+ books that narrow (App builder, app PR 282)', { skip: GALLERY_ONLY }, () => {
  const data = check(JSON.parse(read(OUT)));
  const tax = JSON.parse(read('data/catalog/genres.json'));
  const order = tax.genres.map((g) => g.id);
  assert.deepEqual(data.genres.map((g) => g.id), order.filter((id) => data.books.some((b) => b.genre === id)), 'genres present, in Discover order');
  for (const g of data.genres) assert.equal(g.label, tax.genres.find((x) => x.id === g.id).label, `${g.id} label from genres.json`);
  for (const [g, subs] of Object.entries(data.topics)) {
    const mine = data.books.filter((b) => b.genre === g);
    const known = tax.genres.find((x) => x.id === g).subs;
    for (const t of subs) {
      const n = mine.filter((b) => b.sub === t.id).length;
      assert.ok(n >= 5 && n < mine.length, `${g}/${t.id}: ${n} of ${mine.length}`);
      assert.deepEqual([t.id, t.label], known.find(([id]) => id === t.id), `${g}/${t.id} from genres.json`);
    }
  }
  assert.ok(Object.keys(data.topics).length >= 3, 'some genres have topics');
});

test('check() refuses a topic under 5 books or a book without a genre once topics are present', () => {
  const book = { id: 'x', title: 'X', authors: ['A'], subject: 'history', people: 1, cover: null, genre: 'history', sub: 'ancient' };
  const genres = [{ id: 'history', label: 'History' }];
  assert.throws(() => check({ v: 1, genres, topics: { history: [{ id: 'ancient', label: 'Ancient' }] }, books: [book] }), /under 5/);
  const { genre, ...bare } = book;
  assert.throws(() => check({ v: 1, genres, topics: {}, books: [bare] }), /no genre/);
});
