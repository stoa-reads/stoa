// My books as a learning space (SPEC-LIBRARY, L2 + L3): the shared module's pure parts, its boundaries, the app's
// adapter, and the server's started_at.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { setup } from './helpers.js';
import { MIGRATIONS } from '../src/db.js';
import {
  shortTitle,
  finishedLabel,
  readGroups,
  countText,
  tileName,
  moved,
  actionsFor,
  UNDO_MS,
} from '../public/library/library.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const lib = pub('library/library.js');
const css = pub('library/library.css');

async function signUp(person, email = 'ana@x.org') {
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana Lima', email });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('the short title, the finish label and a tile’s accessible name (§5, §7.2a)', () => {
  assert.equal(shortTitle('Sapiens: A Brief History of Humankind'), 'Sapiens');
  assert.equal(shortTitle('SPQR'), 'SPQR');
  assert.equal(finishedLabel({ finishedOn: '2025-03-14' }), 'March 2025');
  assert.equal(finishedLabel({ finishedOn: '2025-01-01', finishedYearOnly: true }), '2025');
  assert.equal(finishedLabel({ finishedOn: null }), '');
  assert.equal(
    tileName({ title: 'SPQR', authors: ['Mary Beard'], finishedOn: '2024-08-02', rating: 4 }),
    'SPQR by Mary Beard, read August 2024, your rating: Really liked it',
  );
  assert.equal(tileName({ title: 'SPQR', authors: [], finishedOn: null, rating: null }), 'SPQR');
  assert.equal(countText(1), '1 book');
  assert.equal(countText(12), '12 books');
});

test('the Read wall groups by finish year, newest first, with "Undated" last', () => {
  const g = readGroups([
    { id: 'a', finishedOn: '2023-05-01' },
    { id: 'b', finishedOn: null },
    { id: 'c', finishedOn: '2025-02-01' },
    { id: 'd', finishedOn: '2025-09-01' },
  ]);
  assert.deepEqual(
    g.map((x) => [x.label, x.books.map((b) => b.id)]),
    [
      ['2025', ['d', 'c']],
      ['2023', ['a']],
      ['Undated', ['b']],
    ],
  );
});

test('a move puts the book where it was dropped, clamped to the list', () => {
  assert.deepEqual(moved(['a', 'b', 'c', 'd'], 'd', 1), ['a', 'd', 'b', 'c']);
  assert.deepEqual(moved(['a', 'b', 'c'], 'a', 99), ['b', 'c', 'a']);
  assert.deepEqual(moved(['a', 'b', 'c'], 'c', -3), ['c', 'a', 'b']);
});

test('the quick sheet offers only what fits the shelf, in the spec’s order (§4, §10.3)', () => {
  const labels = (s) => actionsFor(s).map(([, l]) => l);
  // Three state words since UX audit F3 (.com #730): Want to read, Reading now, Read. Next up and its copy are gone.
  assert.deepEqual(labels('reading'), ['Finished', 'Move back to Want to read', 'Remove from Reading now']);
  assert.deepEqual(labels('want'), [
    'Start reading',
    'Mark as read',
    'Move to top',
    'Move up',
    'Move down',
    'Remove from Want to read',
  ]);
  assert.deepEqual(labels('read'), ['Read it again', 'Change date', 'Favorite', 'Remove from Read']);
  assert.deepEqual(labels('dnf'), ['Start again', 'Mark as read', 'Remove']);
  assert.equal(UNDO_MS, 6000);
});

test('no path gets longer (WS-57, SPEC-LIBRARY §11): Finished is one tap on each cover, and Undo puts a book back in its Next up place', () => {
  const src = readFileSync(new URL('../public/library/library.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/library/library.css', import.meta.url), 'utf8');
  assert.match(src, /class: 'lib-done', 'aria-label': `Mark \$\{b\.title\} as finished`, onclick: \(\) => act\('finished', b\)/);
  // Only on books: the Add a book tile has none.
  assert.equal(src.match(/lib-done'/g).length, 1);
  assert.match(css, /\.lib-done-c \{[^}]*width: 2rem;[^}]*border-radius: 50%/);
  assert.match(css, /\.lib-done \{[^}]*width: 2\.75rem;[^}]*height: 2\.75rem/);
  // Leaving Next up remembers the order, and the Undo sends it again.
  assert.match(src, /queueBefore = before\.shelf === 'want'/);
  assert.match(src, /if \(queueBefore\) await site\.order\(queueBefore\)/);
  // The first paint already holds a screen, so the footer doesn't jump (CLS).
  assert.match(css, /\.lib \{[^}]*min-height: 100svh/);
});

test('the module imports nothing from either site, and its stylesheet only reads --lib-* properties', () => {
  const dir = new URL('../public/library/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const [, from] of src.matchAll(/from\s+'([^']+)'/g))
      assert.match(from, /^\.\.\/onboarding\/(dom|stars)\.js$|^\.\/[a-z-]+\.js$|^\.\/shelf\/shelf\.js$/, `${f} imports ${from}`);
  }
  // Comments may name a PR ("#361"); the rules themselves hold no colour.
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,6}\b/i, 'no colour literals');
  const props = new Set([...css.matchAll(/var\((--[a-z-]+)/g)].map((m) => m[1]));
  // --read-pin-h (Read's pin, R3-44), --p (a bar's fill) and --n (the goal's months) are the module's own: library.js
  // sets each on its element, so none is a site token.
  for (const p of props) assert.match(p, /^--lib-|^--read-pin-h$|^--p$|^--n$/, `${p} is a site token`);
  for (const own of ['--read-pin-h', '--p', '--n'])
    assert.ok(readFileSync(new URL('library.js', dir), 'utf8').includes(`setProperty('${own}'`), own);
  // The app maps every one of them.
  const app = pub('styles.css');
  for (const p of props)
    if (!/^--lib-pop-|^--read-pin-h$|^--p$|^--n$/.test(p)) assert.ok(app.includes(`${p}:`), `styles.css maps ${p}`);
});

test('the page is the spec’s, with none of the old controls (§1, §2, Atlas 20:18)', () => {
  // "No progress feature" (Atlas 20:18) was replaced on .com by the reading goal (#735) and the club reading room's
  // progress line (row 7), which the shared library.js now draws, so this test no longer forbids the word.
  for (const s of [
    'Reading now',
    'Next up',
    "'Read'",
    'Didn’t finish',
    'Add a book',
    'Nothing on the go.',
    'Your public page',
    'Import from Goodreads',
    "'For you'",
    'See all',
  ])
    assert.ok(lib.includes(s), s);
  for (const gone of ['How was it?', '≡', 'Reorder', 'Move to bottom', 'queue-n']) assert.ok(!lib.includes(gone), gone);
  // One hint, two wordings, gone after a drag or swipe or three visits (§3.3).
  // The hint draws the grip (M1, .com #375); swiping is touch only.
  assert.match(
    lib,
    /const hintText = \(\) => \['Drag ', GRIP\(\), ' to reorder\.', touchy\(\) \? ' Swipe a book for more\.' : ''\];/,
  );
  assert.match(lib, /const HINT_VISITS = 3;/);
});

test('gestures: 300 ms long-press, 4 px mouse drag, 10 px swipe, 40% or a fling commits, and every one has a key (§3)', () => {
  assert.match(lib, /const LONG_PRESS_MS = 300;/);
  assert.match(lib, /const DRAG_START_PX = 4;/);
  assert.match(lib, /const SWIPE_START_PX = 10;/);
  assert.match(lib, /const SWIPE_COMMIT = 0\.4;/);
  assert.match(lib, /const FLING = 0\.5;/);
  for (const k of ["'ArrowUp'", "'ArrowDown'", "'Home'", "'End'", "'Escape'", "e.key === ' '", "'ContextMenu'", "'F10'"])
    assert.ok(lib.includes(k), k);
  // Scrolling always wins: the list pans vertically, and a swipe needs more sideways than up-and-down.
  assert.match(css, /\.lib-next \{[^}]*touch-action: pan-y/);
  assert.match(lib, /Math\.abs\(dx\) > SWIPE_START_PX && Math\.abs\(dx\) > Math\.abs\(dy\)/);
  // The live region says where a lifted book is, and where it went.
  assert.ok(lib.includes('position ${to + 1} of ${ids.length}'));
  assert.ok(lib.includes('Moved ${b.title} to position'));
  // Motion: none under reduced motion.
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test('removing is a deferred delete: hidden at once, sent when Undo runs out, or once on page leave (§10.6, Forge)', () => {
  const flush = lib.slice(lib.indexOf('const flush = () =>'), lib.indexOf("addEventListener('pagehide', flush);"));
  assert.match(flush, /for \(const id of hidden\)/);
  assert.match(flush, /if \(sent\.has\(id\)\) continue;\s*sent\.add\(id\);\s*site\.removeOnLeave\?\.\(id\);/);
  // Undo takes the id out before anything else, so a late page leave can't delete a book that came back.
  assert.match(lib, /async \(\) => \{\s*hidden\.delete\(b\.id\);\s*transition\(draw\);/);
  assert.match(lib, /if \(!hidden\.has\(b\.id\) \|\| sent\.has\(b\.id\)\) return;/);
  // The app's leave delete is the same request api() makes, kept alive.
  const reading = pub('reading.js');
  assert.match(
    reading,
    /fetch\(`\/api\/me\/books\/\$\{encodeURIComponent\(id\)\}`, \{\s*method: 'DELETE',\s*keepalive: true,\s*credentials: 'same-origin',\s*\}\)/,
  );
});

test('the delete the page leave sends works on the real handler, and a second one is a 404, not a 500 (Forge)', async () => {
  const { person } = setup({ env: HOSTED });
  const ana = await signUp(person);
  const { body } = await ana('POST', '/api/me/books', { title: 'SPQR', authors: ['Mary Beard'], shelf: 'read', rating: 4 });
  // No content-type and no body, as the keepalive fetch sends it.
  assert.equal((await ana('DELETE', `/api/me/books/${body.book.id}`)).status, 200);
  assert.equal((await ana('DELETE', `/api/me/books/${body.book.id}`)).status, 404);
  // Someone else's book is a 404 too.
  const bo = await signUp(person, 'bo@x.org');
  const { body: hers } = await bo('POST', '/api/me/books', { title: 'Iron Kingdom', authors: ['Christopher Clark'] });
  assert.equal((await ana('DELETE', `/api/me/books/${hers.book.id}`)).status, 404);
  assert.equal((await bo('GET', '/api/me/books')).body.books.length, 1);
});

test('Reading now holds several books, each with when it was started; the date is yours alone (L2)', async () => {
  let t = 1_800_000_000_000;
  const { person } = setup({ env: HOSTED, now: () => t });
  const ana = await signUp(person);
  const a = (await ana('POST', '/api/me/books', { title: 'SPQR', authors: ['Mary Beard'], shelf: 'reading' })).body.book;
  assert.equal(a.startedAt, t);
  t += 1000;
  const b = (await ana('POST', '/api/me/books', { title: 'Iron Kingdom', authors: ['Christopher Clark'] })).body.book;
  assert.equal(b.startedAt, null, 'Next up has no start');
  t += 1000;
  const moved = (await ana('PATCH', `/api/me/books/${b.id}`, { shelf: 'reading' })).body.book;
  assert.equal(moved.startedAt, t);
  const reading = (await ana('GET', '/api/me/books')).body.books.filter((x) => x.shelf === 'reading');
  assert.equal(reading.length, 2, 'no one-book rule');
  // Leaving Reading now clears it.
  const done = (await ana('PATCH', `/api/me/books/${a.id}`, { shelf: 'read' })).body.book;
  assert.equal(done.startedAt, null);
  // A public page never shows it.
  const handle = (await ana('PATCH', '/api/me/reader', { public: true })).body.reader.handle;
  const page = await person()('GET', `/api/readers/${handle}`);
  assert.equal(page.status, 200);
  for (const x of page.body.books) assert.equal(x.startedAt, null);
});

test('started_at is one additive, nullable column, appended to the migrations, with no backfill (Forge)', () => {
  // Appended: later migrations (L6's tune) come after it, never before.
  const at = MIGRATIONS.indexOf('ALTER TABLE reader_books ADD COLUMN started_at INTEGER');
  assert.ok(at > -1 && at < MIGRATIONS.indexOf('ALTER TABLE reader_taste ADD COLUMN tune TEXT'));
  assert.ok(!MIGRATIONS.some((m) => /UPDATE reader_books SET started_at/i.test(m)));
});

test('the app hands My books to the module, keeps every old path, and moves the reading page card to Settings (§10)', () => {
  const reading = pub('reading.js');
  assert.match(
    reading,
    /const lib = library\(appLibrary\(me, \{ navigate, config, place, shelf \}\)\);\n\s+render\(savedNote\(config\), lib\);/,
  );
  assert.match(reading, /importHref: '\/me\/import'/);
  assert.match(reading, /publicHref: '\/settings#your-page'/);
  // For you is the engine's order only (M0): no opt-in, no model call, one line saying how it's ranked.
  assert.match(reading, /forYou: \(\) => forYouPicks\(config\)/);
  assert.match(reading, /api\('GET', '\/api\/me\/for-you'\)/);
  assert.ok(lib.includes("'Ranked by Stoa from books you’ve read and subjects you chose.'"));
  assert.match(reading, /forYouHref: config\.forYou \? '\/for-you' : null/);
  assert.doesNotMatch(reading + lib, /Show me picks|books\/next|to Claude/);
  const app = pub('app.js');
  assert.match(app, /readingPageSection\(me, reader\),\s*sl\.tasteSection\(\),\s*accountSection/);
  assert.match(pub('index.html'), /<link rel="stylesheet" href="\/library\/library\.css" \/>/);
  const sw = pub('sw.js');
  for (const f of ['/library/library.js', '/library/library.css']) assert.ok(sw.includes(`'${f}'`), f);
});

test('a Covers tile link carries no underline onto its typeset cover (Vera, #268)', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\n\.lib-tile-a \{\n {2}text-decoration: none;\n\}/);
});
