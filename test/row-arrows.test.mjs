// UX-AUDIT-2 PL15: Previous and Next on every sideways row at desktop with a hovering pointer, none on touch.
// The behaviour was checked in Chromium and WebKit on the built site (PR stills); this keeps the contract in place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROW_ARROWS_MEDIA, rowOf, addArrows } from '../shared/discover/row-arrows.js';
import { SERVED } from '../scripts/shared.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('PL15: the arrows are for 900 px and up with a pointer that hovers', () => {
  assert.equal(ROW_ARROWS_MEDIA, '(min-width: 900px) and (hover: hover)');
  const css = read('shared/discover/menu.css');
  assert.match(css, /\.row-arrows\{display:none\}\n@media \(min-width:900px\) and \(hover:hover\)\{/);
  // 44 px round icon buttons, disabled at each end.
  assert.match(css, /\.row-arrow\{[^}]*width:44px;height:44px;[^}]*border-radius:50%/);
  assert.match(css, /\.row-arrow:disabled\{opacity:\.35;cursor:default\}/);
});

test('PL15: served on stoareads.com and wired from site.js', () => {
  assert.ok(SERVED.some(([a, b]) => a === 'shared/discover/row-arrows.js' && b === 'site/row-arrows.js'));
  assert.equal(read('site/row-arrows.js'), read('shared/discover/row-arrows.js'));
  const site = read('site/site.js');
  assert.match(site, /import \{ wireRowArrows \} from '\.\/row-arrows\.js';/);
  assert.match(site, /wireRowArrows\(document\);/);
});

test('PL15: a row head without a section, or a Gallery rail with its own arrows, gets none', () => {
  assert.equal(rowOf({ closest: () => null }), null);
  const gallery = { querySelector: (s) => (s === '.rail-arrows' ? {} : null), querySelectorAll: () => [] };
  assert.equal(rowOf({ closest: () => gallery }), null);
});

// A small stand-in for the DOM: enough for addArrows to draw, step and update.
function fakeRow({ scrollWidth, clientWidth, pitch = 0 }) {
  const listeners = {};
  const move = (row, left) => {
    row.scrollLeft = Math.max(0, Math.min(row.scrollWidth - row.clientWidth, left));
    listeners.scroll?.();
  };
  return {
    scrollWidth,
    clientWidth,
    scrollLeft: 0,
    calls: [],
    children: pitch ? [{ offsetLeft: 20 }, { offsetLeft: 20 + pitch }] : [],
    addEventListener: (t, f) => (listeners[t] = f),
    removeEventListener: (t) => delete listeners[t],
    scrollBy(o) {
      this.calls.push({ by: o.left, behavior: o.behavior });
      move(this, this.scrollLeft + o.left);
    },
    scrollTo(o) {
      this.calls.push({ to: o.left, behavior: o.behavior });
      move(this, o.left);
    },
  };
}
function fakeHead(title) {
  const kids = [];
  const button = (dir) => {
    const b = { dataset: { dir }, attrs: {}, disabled: false, on: {} };
    b.setAttribute = (k, v) => (b.attrs[k] = v);
    b.addEventListener = (t, f) => (b.on[t] = f);
    b.click = () => b.on.click({ currentTarget: b });
    return b;
  };
  const doc = {
    createElement: () => {
      const box = { hidden: false, className: '', set innerHTML(h) { this.html = h; this.buttons = [button('-1'), button('1')]; }, querySelectorAll: () => box.buttons, remove: () => kids.splice(kids.indexOf(box), 1) };
      return box;
    },
  };
  return {
    kids,
    ownerDocument: doc,
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); } },
    querySelector: (s) => (s === 'h2, h3' ? { textContent: ` ${title} ` } : null),
    append: (el) => kids.push(el),
  };
}
const win = { matchMedia: (q) => ({ matches: q.includes('reduce') ? false : true }) };

test('PL15: named for their row, a press lands on a tile start, disabled at each end', () => {
  const head = fakeHead('Stoa’s best');
  // 168 px tiles and a 24 px gap: a 192 px pitch, so 4 whole tiles fit in 800 px.
  const row = fakeRow({ scrollWidth: 2000, clientWidth: 800, pitch: 192 });
  const undo = addArrows(head, row, win);
  const box = head.kids[0];
  const [prev, next] = box.buttons;
  assert.equal(box.className, 'row-arrows');
  assert.equal(box.hidden, false);
  assert.ok(head.classList.set.has('has-arrows'));
  assert.equal(prev.attrs['aria-label'], 'Previous: Stoa’s best');
  assert.equal(next.attrs['aria-label'], 'Next: Stoa’s best');
  assert.equal(prev.disabled, true);
  assert.equal(next.disabled, false);
  next.click();
  assert.deepEqual(row.calls[0], { to: 768, behavior: 'smooth' });
  assert.equal(prev.disabled, false);
  next.click(); // 1536 is past the end (1200): the last press stops at the end
  assert.equal(row.scrollLeft, 1200);
  assert.equal(next.disabled, true);
  prev.click(); // from the end, back to whole tiles: 7 tiles in, minus 4
  assert.deepEqual(row.calls[2], { to: 576, behavior: 'smooth' });
  prev.click();
  assert.equal(row.scrollLeft, 0);
  assert.equal(prev.disabled, true);
  undo();
  assert.equal(head.kids.length, 0);
  assert.ok(!head.classList.set.has('has-arrows'));
});

test('PL15: a row with one tile or no measure scrolls by its visible width', () => {
  const head = fakeHead('Ways in');
  const row = fakeRow({ scrollWidth: 2000, clientWidth: 800 });
  addArrows(head, row, win);
  head.kids[0].buttons[1].click();
  assert.deepEqual(row.calls[0], { by: 800, behavior: 'smooth' });
});

test('PL15: hidden while the row fits; no smooth scroll when the reader asks for less motion', () => {
  const head = fakeHead('Start here');
  addArrows(head, fakeRow({ scrollWidth: 800, clientWidth: 800 }), win);
  assert.equal(head.kids[0].hidden, true);
  const still = { matchMedia: () => ({ matches: true }) };
  const h2 = fakeHead('Recently published');
  const row = fakeRow({ scrollWidth: 1600, clientWidth: 800, pitch: 200 });
  addArrows(h2, row, still);
  h2.kids[0].buttons[1].click();
  assert.equal(row.calls[0].behavior, 'auto');
});
