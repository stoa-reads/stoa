// W3-3: the one-time line for a new member before their first gathering. Rendered against a small
// stand-in DOM with an in-memory localStorage, so "shows once, per member" is checked for real.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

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
  addEventListener(type, fn) {
    this[`on_${type}`] = fn;
  }
  remove() {
    this.removed = true;
  }
  focus() {
    globalThis.focused = this;
  }
  append(...c) {
    this.children.push(...c);
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }
  find(pred) {
    for (const c of this.children)
      if (c instanceof FakeEl) {
        if (pred(c)) return c;
        const hit = c.find(pred);
        if (hit) return hit;
      }
    return null;
  }
}
globalThis.Node = FakeNode;
globalThis.document = { createElement: (t) => new FakeEl(t), addEventListener() {}, documentElement: new FakeEl('html') };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { firstGatheringLine } = await import('../public/first-gathering.js');
const { holdDoor } = await import('../public/door-hold.js');

const NOW = 1_800_000_000_000;
const DAY = 864e5;
let n = 0;
// Each test gets its own member id, since the module remembers who it's showing on this page load.
const member = (extra = {}) => ({ id: `m${++n}`, role: 'member', joinedAt: NOW - DAY, ...extra });
const gathering = { id: 'g1', status: 'set', book: { title: 'The Overstory', stoaQuestions: [] } };

beforeEach(() => store.clear());

test('a new member sees one line; the gathering card below is the one way into Before we meet (V1)', () => {
  const line = firstGatheringLine(member(), [gathering], NOW);
  assert.ok(line);
  assert.match(line.textContent, /^Your first gathering: come even if you haven’t finished\. ×$/);
  assert.equal(line.find((e) => e.tagName === 'A') ?? null, null);
  assert.equal(line.find((e) => e.tagName === 'BUTTON').getAttribute('aria-label'), 'Dismiss this note');
});

test('a club’s own address drops the line’s Before we meet link too, since the owner’s yes on card 4 (V1)', () => {
  holdDoor({ home: true });
  try {
    const line = firstGatheringLine(member(), [gathering], NOW);
    assert.equal(line.find((e) => e.tagName === 'A') ?? null, null);
  } finally {
    holdDoor({});
  }
});

test('it shows once per member: saved on first sight, and gone on the next visit', () => {
  const m = member();
  assert.ok(firstGatheringLine(m, [gathering], NOW));
  assert.ok(store.has(`stoa-first-gathering:${m.id}`));
  // Another member on the same device still gets theirs.
  assert.ok(firstGatheringLine(member(), [gathering], NOW));
  // A fresh page load (simulated by a new member object with a seen key) shows nothing.
  const later = member();
  store.set(`stoa-first-gathering:${later.id}`, '1');
  assert.equal(firstGatheringLine(later, [gathering], NOW), null);
});

test('it only says the questions avoid the ending when they are Stoa’s own', () => {
  const plain = firstGatheringLine(member(), [gathering], NOW);
  assert.doesNotMatch(plain.textContent, /questions/);
  const picked = { ...gathering, book: { title: 'Meditations', stoaQuestions: ['a?', 'b?', 'c?'] } };
  assert.match(
    firstGatheringLine(member(), [picked], NOW).textContent,
    /Stoa’s questions for this book don’t give away the ending\./,
  );
});

test('not for organizers, long-standing members, or a club with nothing planned', () => {
  assert.equal(firstGatheringLine(member({ role: 'organizer' }), [gathering], NOW), null);
  assert.equal(firstGatheringLine(member({ joinedAt: NOW - 31 * DAY }), [gathering], NOW), null);
  assert.equal(firstGatheringLine(member(), [], NOW), null);
  assert.equal(firstGatheringLine(member(), [{ ...gathering, status: 'cancelled' }], NOW), null);
});

test('nothing waits for a gathering: with none planned, it is not marked seen', () => {
  const m = member();
  assert.equal(firstGatheringLine(m, [], NOW), null);
  assert.ok(firstGatheringLine(m, [gathering], NOW), 'shows once something is planned');
});

test('the Porch shows it after the welcome note, with no server change and no new page', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(
    app,
    /welcomeNote\(club, me, members, \{ settingUp \}\),\n\s+\/\/ W3-3[^\n]*\n\s+firstGatheringLine\(me, upcoming\),/,
  );
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /'\/first-gathering\.js'/);
});

test('dismissing it moves focus on to the next gathering, not back to the top of the page', () => {
  const heading = new FakeEl('p');
  globalThis.document.querySelector = (sel) => (sel === '#next-gathering' ? heading : null);
  const line = firstGatheringLine(member(), [gathering], NOW);
  line.find((e) => e.tagName === 'BUTTON').on_click();
  assert.ok(line.removed);
  assert.equal(globalThis.focused, heading);
  assert.equal(heading.getAttribute('tabindex'), '-1');
});
