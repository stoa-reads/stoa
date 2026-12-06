// W3-1: a club's first book. The Shelf's note for one nomination, and Stoa's picks on the pick page.
import { test } from 'node:test';
import assert from 'node:assert/strict';

class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.className = '';
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  addEventListener() {}
  append(...c) {
    this.children.push(...c);
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }
  all(pred, out = []) {
    for (const c of this.children)
      if (c instanceof FakeEl) {
        if (pred(c)) out.push(c);
        c.all(pred, out);
      }
    return out;
  }
}
globalThis.Node = FakeNode;
globalThis.document = { createElement: (t) => new FakeEl(t), addEventListener() {}, documentElement: new FakeEl('html') };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { nominationNote, firstPicks } = await import('../public/shelf.js');
const { publicShelves, pickQuestions } = await import('../src/picks.js');

const book = (status, i = 0) => ({ id: `b${status}${i}`, status, title: `Book ${i}` });

test('W3-1: no nominations, no note', () => {
  assert.equal(nominationNote({ organizer: true, picks: false, books: [] }), null);
});

test('W3-1: one nomination and nothing read or up next: an organizer can make it the first book', () => {
  assert.equal(nominationNote({ organizer: true, picks: false, books: [book('nominated')] }), 'first-book');
  // Members can't pick, so they get no button (and, as before, no vote note).
  assert.equal(nominationNote({ organizer: false, picks: false, books: [book('nominated')] }), null);
});

test('W3-1: one nomination in a club that already has a book keeps the vote note', () => {
  for (const other of ['read', 'up_next'])
    assert.equal(nominationNote({ organizer: true, picks: false, books: [book('nominated'), book(other)] }), 'one-more');
});

test('W3-1: two nominations: no note, Start a vote takes over', () => {
  assert.equal(nominationNote({ organizer: true, picks: false, books: [book('nominated', 1), book('nominated', 2)] }), null);
});

test('W3-1: a club where the organizer picks never shows the vote note', () => {
  assert.equal(nominationNote({ organizer: true, picks: true, books: [book('nominated')] }), null);
});

test('W3-1: the first-book row has up to six start-here picks, all nonfiction (MISSION)', () => {
  const row = firstPicks(publicShelves());
  assert.ok(row.length > 0 && row.length <= 6);
  assert.ok(
    row.every((b) => b.start),
    'only start-here picks',
  );
  assert.equal(new Set(row.map((b) => b.shelf)).size, row.length, 'one per topic');
  assert.ok(
    row.every((b) => b.kind === 'nonfiction'),
    'nonfiction only',
  );
  // Even handed shelves with fiction in them, the row leaves the fiction out.
  const withFiction = [{ books: [{ id: 'a-novel', start: true, kind: 'fiction', pages: 100 }] }, ...publicShelves()];
  assert.ok(firstPicks(withFiction).every((b) => b.kind === 'nonfiction'));
  assert.ok(
    row.every((b) => b.cover),
    'each has a cover address',
  );
  // Shorter books first, by sourced page counts only: a known long book never beats an unknown one.
  assert.ok(!row.some((b) => b.pages > 400), row.map((b) => `${b.title} ${b.pages}`).join(', '));
});

test('W3-1: the row never shows length words', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
  const row = src.slice(src.indexOf('const startersRow'), src.indexOf('render(', src.indexOf('const startersRow')));
  assert.doesNotMatch(row, /lengthLabel|pages/);
  assert.match(row, /See all of Stoa’s picks/);
});

test('W3-1: every pick in the row has its three questions, as the row promises', () => {
  for (const b of firstPicks(publicShelves())) assert.equal(pickQuestions(b.id).length, 3, b.id);
});

test('a book that starts two shelves is listed once, even as another edition (lifecycle #15)', () => {
  const twice = [
    { books: [{ id: 'msfm-1', title: "Man's Search for Meaning", authors: ['Viktor E. Frankl'], start: true, pages: 200 }] },
    { books: [{ id: 'msfm-2', title: "Man's Search for Meaning", authors: ['Viktor E. Frankl'], start: true, pages: 200 }] },
    { books: [{ id: 'med', title: 'Meditations', authors: ['Marcus Aurelius'], start: true, pages: 250 }] },
  ];
  assert.deepEqual(
    firstPicks(twice).map((b) => b.id),
    ['msfm-1', 'med'],
  );
});
