// Slice 7: a club's past reads drawn as shelf v3 (public/club-shelf3.js), behind CLUB_SHELF3, never on a club's own
// address, with today's wall one tap away.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.children = [];
  }
  setAttribute() {}
  addEventListener() {}
  append(...c) {
    this.children.push(...c);
  }
}
globalThis.Node = FakeNode;
globalThis.document = { createElement: (t) => new FakeEl(t), addEventListener() {}, documentElement: new FakeEl('html') };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });

const {
  CLUB_SHELF3,
  clubShelf3On,
  listChosen,
  groupsOf,
  yearOf,
  metText,
  averageText,
  toned,
  canReview,
  upNextOrder,
  TOP_LABELS,
} = await import('../public/club-shelf3.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const store = (v) => ({ getItem: (k) => v[k] ?? null });

test('on for club pages on stoareads.com and on a club’s own address: a code constant, a QA opt-in kept', () => {
  assert.match(read('public/club-shelf3.js'), /^export const CLUB_SHELF3 = true;$/m);
  // No Worker var.
  assert.doesNotMatch(read('wrangler.toml'), /CLUB_SHELF3/);
  // On for club pages on stoareads.com, with or without the QA opt-in.
  assert.equal(CLUB_SHELF3, true);
  assert.equal(clubShelf3On({}, store({})), true);
  assert.equal(clubShelf3On({}, store({ 'stoa:clubshelf3': '1' })), true);
  // cltbb.com and every club's own domain too, since the owner’s yes on cltbb card 2 (20:03 UTC Nov 14).
  assert.equal(clubShelf3On({ home: { app: 'https://stoareads.com' } }, store({})), true);
  const broken = {
    getItem: () => {
      throw new Error('blocked');
    },
  };
  // A browser that throws on storage still gets the shelf: the flag is in code, not on the device.
  assert.equal(clubShelf3On({}, broken), true);
  assert.equal(clubShelf3On({ home: { app: 'https://stoareads.com' } }, broken), true);
  assert.equal(listChosen(broken), false);
  assert.equal(listChosen(store({ 'stoa:clubshelf-list': '1' })), true);
});

test('past reads group by the year the club met, newest first, as the wall orders them', () => {
  const at = (iso) => Date.parse(iso);
  const books = [
    { id: 'a', title: 'A', metAt: at('2026-11-03T19:00:00Z') },
    { id: 'b', title: 'B', metAt: at('2026-02-01T19:00:00Z') },
    { id: 'c', title: 'C', metAt: at('2025-12-01T19:00:00Z') },
    { id: 'd', title: 'D', metAt: null, createdAt: '2024-05-01T00:00:00Z' },
    { id: 'e', title: 'E', metAt: null },
  ];
  assert.deepEqual(
    groupsOf(books).map((g) => [g.label, g.books.map((b) => b.id)]),
    [
      ['2026', ['a', 'b']],
      ['2025', ['c']],
      ['2024', ['d']],
      ['Earlier', ['e']],
    ],
  );
  assert.equal(yearOf({ metAt: at('2023-01-01T00:00:00Z') }), '2023');
  // created_at comes as a number from the API.
  assert.equal(yearOf({ metAt: null, createdAt: at('2022-03-01T00:00:00Z') }), '2022');
  assert.deepEqual(groupsOf([]), []);
});

test('the sheet says when the club met and its average, never a member’s name or rating (WS-36)', () => {
  const met = Date.parse('2026-12-03T19:00:00Z');
  const after = met + 864e5;
  assert.equal(metText({ metAt: met }, 'Europe/London', after), 'Met 3 Dec 2026');
  assert.equal(metText({ metAt: met }, 'Not/AZone', after), 'Met 3 Dec 2026');
  // A gathering still to come (Vera B, #437).
  assert.equal(metText({ metAt: met }, 'Europe/London', met - 864e5), 'Meeting 3 Dec 2026');
  assert.equal(metText({ metAt: null }), null);
  assert.equal(averageText({ average: null }), 'Not rated yet');
  assert.equal(averageText({ average: 4.5, ratings: 6 }), 'Club average 4.5 of 5 (6 ratings)');
  assert.equal(averageText({ average: 4, ratings: 1 }), 'Club average 4 of 5 (1 rating)');
  const js = read('public/club-shelf3.js');
  // The sheet draws only the book's own fields and the club's figures.
  assert.doesNotMatch(js, /nominator|nominatedBy|member\.name|rating_halves|\.reviews\b/);
});

test('wiring: the Shelf uses it only behind the switch, falls back to the wall, and loads the synced shelf', () => {
  const shelf = read('public/shelf.js');
  // Never on the first load (test/first-load.test.js): imported when the Shelf opens, on a club's own address too.
  assert.doesNotMatch(shelf, /^import[^;]*club-shelf3/m);
  assert.doesNotMatch(shelf, /config\.home \? Promise\.resolve\(null\)/);
  assert.match(shelf, /const cs3P = import\('\.\/club-shelf3\.js'\)\.catch\(\(\) => null\)/);
  assert.match(shelf, /cs3\?\.clubShelf3On\(config\)/);
  assert.match(shelf, /\.catch\(\(\) => wallSection\(cover, config\)\)\s*: wallSection\(cover, config\)/);
  const js = read('public/club-shelf3.js');
  assert.match(js, /import\('\.\/library\/shelf3\/shelf3\.js'\)/);
  assert.match(js, /href: '\/library\/shelf3\/shelf3\.css'/);
  // A failed load draws today's wall; "Show as a list" swaps the section in place and is remembered.
  assert.match(js, /if \(!mod\) return wall\(\);/);
  assert.match(js, /section\.replaceWith\(next\);/);
  assert.match(js, /'Show as a list' : 'Show as a shelf'/);
  // Never precached: the service worker registers on cltbb.com too, and the club shelf must make no request there
  // (Vera B, #437). The dynamic import fetches it when a Shelf needs it.
  assert.ok(!read('public/sw.js').includes("'/club-shelf3.js'"));
  // The 44 px tap height on the switch (Juno's rule for text controls).
  assert.match(read('public/styles.css'), /\.cs3-switch button \{\s*min-height: 44px;/);
});

test('the Shelf’s search still finds past reads: the spines step aside and a plain list of matches shows', () => {
  const js = read('public/club-shelf3.js');
  assert.match(js, /'data-club-shelf3': '', 'data-find-section': true/);
  assert.match(js, /\{ class: 'cs3-found', 'data-find-only': '', hidden: true \}/);
  assert.match(js, /\{ 'data-find': findText\(b\) \}/);
  assert.match(js, /h\(\s*'div',\s*\{ 'data-browse-only': '' \},\s*mod\.shelf3\(/);
  const shelf = read('public/shelf.js');
  assert.match(shelf, /for \(const el of page\.querySelectorAll\('\[data-browse-only\]'\)\) el\.hidden = Boolean\(q\);/);
  assert.match(shelf, /for \(const el of page\.querySelectorAll\('\[data-find-only\]'\)\) el\.hidden = !q;/);
});

test('the sheet: the spine’s own colour on its cover, and "Write a review" once the club has met (Juno, P2 #14)', () => {
  const props = {};
  const el = { style: { setProperty: (k, v) => (props[k] = v) } };
  assert.equal(toned(el, { c: '#1f2a33', f: '#f4f4f1' }), el);
  assert.deepEqual(props, { '--cloth': '#1f2a33', color: '#f4f4f1' });
  assert.equal(toned(el, null), el);
  const now = Date.parse('2026-11-14T09:00:00Z');
  assert.equal(canReview({ status: 'read', metAt: now - 1 }, now), true);
  assert.equal(canReview({ status: 'read', metAt: null }, now), true);
  assert.equal(canReview({ status: 'read', metAt: now + 3600e3 }, now), false);
  assert.equal(canReview({ status: 'nominated' }, now), false);
  const js = read('public/club-shelf3.js');
  assert.match(js, /href: `\/books\/\$\{book\.id\}#reviews`/);
  assert.match(js, /colour: mod\.spineColour\(book\)/);
  // While the Shelf is searched, the list switch steps aside with the spines.
  assert.match(js, /\{ class: 'cs3-switch', 'data-browse-only': '' \}/);
});

test('"Remove from our shelf": organizers only, a soft hide, and Undo for a while (and while it has focus)', async () => {
  const { UNDO_MS } = await import('../public/club-shelf3.js');
  assert.ok(UNDO_MS >= 10_000);
  const js = read('public/club-shelf3.js');
  assert.match(js, /me\.member\?\.role === 'organizer'/);
  assert.match(js, /api\('PATCH', `\/api\/books\/\$\{book\.id\}`, \{ hidden: true \}\)/);
  assert.match(js, /api\('PATCH', `\/api\/books\/\$\{book\.id\}`, \{ hidden: false \}\)/);
  assert.match(js, /'Remove from our shelf'/);
  // The note stays while Undo has focus; the shelf's heading takes focus back after Undo.
  assert.match(js, /note\.contains\(document\.activeElement\) \? null : note\.remove\(\)/);
  assert.match(js, /\(await swap\(null\)\)\.querySelector\('h2'\)\?\.focus\(\);/);
  assert.match(js, /h\('h2', \{ tabindex: '-1' \}/);
  assert.match(read('public/styles.css'), /\.cs3-remove button,\s*\.cs3-undo button \{\s*min-height: 44px;/);
});

test('the top shelf: the club\u2019s current read, then the books after it in the porch\u2019s order', () => {
  // GET /api/books is newest added first; the queue reads by when each book was picked (upNextAt), else when it was
  // added, as currentRead() does, with the current read at the front.
  const books = [
    { id: 'c', status: 'up_next', createdAt: 3 },
    { id: 'x', status: 'read', createdAt: 2.5 },
    { id: 'b', status: 'up_next', createdAt: 2 },
    { id: 'n', status: 'nominated', createdAt: 1.5 },
    { id: 'a', status: 'up_next', createdAt: 1 },
  ];
  const ids = ({ reading, next }) => [reading.map((b) => b.id), next.map((b) => b.id)];
  assert.deepEqual(ids(upNextOrder(books, 'a')), [['a'], ['b', 'c']]);
  // A gathering's book is the current read even when it was added later.
  assert.deepEqual(ids(upNextOrder(books, 'c')), [['c'], ['a', 'b']]);
  // No current read: nothing is said to be "Reading now".
  assert.deepEqual(ids(upNextOrder(books, null)), [[], ['a', 'b', 'c']]);
  assert.deepEqual(ids(upNextOrder([{ id: 'x', status: 'read' }], null)), [[], []]);
  // An organizer's order (PUT /api/books/order) and a book picked late both follow upNextAt: nominated early, picked
  // last, it queues last (Vera B on #445).
  const picked = books.map((b) => ({ ...b, upNextAt: { a: 10, b: 30, c: 20 }[b.id] }));
  assert.deepEqual(ids(upNextOrder(picked, 'a')), [['a'], ['c', 'b']]);
  // The Shelf's own words for the queue (shelf.js STATUS_LABEL), never "Next up".
  assert.deepEqual(TOP_LABELS, { reading: 'Reading now', next: 'Next book' });
  assert.match(read('public/shelf.js'), /up_next: 'Next book'/);
});

test('the top shelf\u2019s wiring: behind the same switch, the "Next book" list when off or on failure', () => {
  const shelf = read('public/shelf.js');
  assert.match(
    shelf,
    /cs3\s*\?\s*cs3\s*\.topSection\(me, \{\s*books,\s*currentId,\s*navigate,\s*cover,\s*keep: keepButton,\s*suggest: verbD\([^\n]*\),\s*\}\)\s*\.catch\(\(\) => null\)\s*: null/,
  );
  assert.match(shelf, /top \|\| section\('up_next'\),/);
  const js = read('public/club-shelf3.js');
  const top = js.slice(js.indexOf('export async function topSection'));
  assert.match(top, /if \(!reading\.length && !next\.length\) return null;/);
  assert.match(top, /import\('\.\/library\/shelf3\/top\.js'\)/);
  // Organizers drag the books after the current read into order (PUT /api/books/order, the whole queue); members get
  // no drag, and nobody gets an "Add a book" slot (the porch head has Nominate and Pick). A failed save puts it back.
  const body = top.slice(0, top.indexOf('\n}\n'));
  assert.doesNotMatch(body, /onAdd/);
  assert.match(body, /const onMove =\s*me\.member\?\.role === 'organizer'/);
  assert.match(body, /api\('PUT', '\/api\/books\/order', \{ ids: \[\.\.\.reading, \.\.\.next\]\.map\(\(b\) => b\.id\) \}\)/);
  assert.match(body, /next\.splice\(0, next\.length, \.\.\.was\);/);
  assert.match(body, /said\.textContent = plainError\(err\);/);
  // A saved move is said where the book now stands (Vera B on #448).
  assert.match(
    body,
    /said\.textContent = `Moved \$\{book\.title\} to \$\{next\.indexOf\(moved\) \+ 1\} of \$\{next\.length\} in \$\{TOP_LABELS\.next\}\.`;/,
  );
  // Searching narrows a plain list, as for past reads; the sheet says nothing of ratings or reviews yet.
  assert.match(top, /'data-find-section': true/);
  assert.match(top, /'data-browse-only': ''[,\s}]/);
  assert.match(top, /upcoming: true/);
  assert.match(js, /upcoming \? null : h\('p', \{ class: 'muted' \}, averageText\(book\)\)/);
  assert.match(js, /!upcoming && canReview\(book\)/);
  // Shelf v3 styles its own buttons ("and 2 more" is a plain link, Juno on #445): the app's button rules leave it be.
  const css = read('public/styles.css');
  const rules = css.split(':not(:where(.ss *, .hd-dm *').length - 1;
  assert.equal(rules, 6);
  assert.equal(css.split('.sf *, .s3 *, .hd:not(.site-header) *))').length - 1, rules);
});

test('the club Shelf draws shelf v3 straight after render, so nothing under the top shelf jumps (CLS, D)', async () => {
  const { readFileSync } = await import('node:fs');
  const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
  const at = shelf.indexOf('export async function shelfPage(');
  const page = shelf.slice(at, shelf.indexOf('\n}\n', at));
  assert.match(page, /\n {4}wall,\n {2}\);\n {2}(?:fillOpenRound\(openRound, config\);\n {2})?drawShelvesNow\(\);/);
  assert.match(
    shelf,
    /root\.querySelectorAll\('\.cs3 > \[data-browse-only\] > :first-child'\)\) el\.drawTo\?\.\(screen \+ 1500\)/,
  );
  const cs3 = readFileSync(new URL('../public/club-shelf3.js', import.meta.url), 'utf8');
  assert.match(cs3, /if \(covers\.isConnected\) covers\.firstElementChild\?\.drawTo\?\.\(\);/);
  // The two sections it reaches are the ones club-shelf3.js draws, each with its shelf first in [data-browse-only].
  assert.match(
    cs3,
    /const covers = h\('div', \{\s*'data-browse-only': '',\s*class: \[noNext \? 'cs3-no-next' : '', few\]\.filter\(Boolean\)\.join\(' '\) \|\| null,?\s*\}\);/,
  );
  assert.match(cs3, /class: 'shelf-section shelf-up_next cs3 cs3-top'/);
  assert.match(cs3, /class: 'shelf-section shelf-read cs3'/);
});

test('club Shelf v3 header: Suggest and Rank in one row, search opens under them, Pick the next book on the Next book plank (Juno PA5)', async () => {
  const { readFileSync } = await import('node:fs');
  const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
  // Only with shelf v3 (never on a club's own address, so cltbb.com keeps today's header).
  assert.match(shelf, /const v3 = Boolean\(await cs3P\);/);
  assert.match(shelf, /render\(\n {4}v3\n {6}\? v3Head\(\)/);
  assert.match(shelf, /const pickHere = organizer && v3 && top && !pickVerbOnly;/);
  assert.match(shelf, /h\('p', \{ class: 'cs3-pick', 'data-browse-only': '' \}, pickLink\(\)\)/);
  assert.match(shelf, /if \(v3 && finder\) finder\.hidden = true;/);
  assert.match(shelf, /'aria-controls': 'shelf-find'/);
  // Suggest opens the search (no second magnifier under the header's, Juno #497); Escape closes it.
  assert.match(shelf, /onclick: \(e\) => toggleFinder\(e\.currentTarget\)/);
  assert.match(shelf, /if \(e\.key !== 'Escape'\) return;/);
  assert.doesNotMatch(shelf, /Search the club’s books'\)\s*,?\s*\)\s*: null,\s*h\(\s*'div',\s*\{ class: 'actions' \}/);
  assert.match(shelf, /\{ class: 'shelf-find', id: 'shelf-find', role: 'search' \}/);
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.porch-head-v3 \.actions \{[^}]*flex-wrap: nowrap;/);
});
