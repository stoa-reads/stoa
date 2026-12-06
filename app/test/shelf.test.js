// The Stoa shelf (SPEC-SHELF): the pure parts here; the drawing is checked in the browser (gate shots).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spineWidth, spineTitle, surname, spineName, freshIds, nextIndex, TONES } from '../public/library/shelf/shelf.js';

test('a spine is as wide as the book is long, never under 44 (§3)', () => {
  assert.equal(spineWidth(180), 44);
  assert.equal(spineWidth(249), 44);
  assert.equal(spineWidth(250), 52);
  assert.equal(spineWidth(499), 52);
  assert.equal(spineWidth(500), 60);
  assert.equal(spineWidth(1200), 60);
  for (const unknown of [null, undefined, 0, -3, 'x']) assert.equal(spineWidth(unknown), 48);
});

test('the spine carries the main title and the first author’s surname', () => {
  assert.equal(spineTitle('SPQR: A History of Ancient Rome'), 'SPQR');
  assert.equal(spineTitle('Meditations (Penguin Classics)'), 'Meditations');
  assert.equal(spineTitle('Thinking, Fast and Slow'), 'Thinking, Fast and Slow');
  assert.equal(surname(['Mary Beard', 'Someone Else']), 'Beard');
  assert.equal(surname(['Martin Luther King Jr.']), 'King');
  assert.equal(surname([]), '');
});

test('each spine is named for a screen reader as "{Title} by {Author}", with rating and favorite (§5)', () => {
  assert.equal(spineName({ title: 'SPQR', authors: ['Mary Beard'] }), 'SPQR by Mary Beard');
  assert.equal(
    spineName({ title: 'SPQR', authors: ['Mary Beard'], rating: 4.5, favourite: true }),
    'SPQR by Mary Beard, your rating: 4½ laurels, favorite',
  );
});

test('only books the shelf hasn’t shown before slide in, and never on a first visit or without storage (§6)', () => {
  const box = new Map();
  const storage = { get: (k) => box.get(k) ?? null, set: (k, v) => box.set(k, v) };
  assert.deepEqual([...freshIds(['a', 'b'], storage)], [], 'first visit: nothing slides');
  assert.deepEqual([...freshIds(['a', 'b', 'c'], storage)], ['c']);
  assert.deepEqual([...freshIds(['a', 'b', 'c'], storage)], [], 'once per book');
  assert.deepEqual([...freshIds(['x'], null)], []);
  const broken = {
    get: () => {
      throw new Error('blocked');
    },
    set: () => {
      throw new Error('blocked');
    },
  };
  assert.deepEqual([...freshIds(['a'], broken)], []);
});

test('the arrow keys move along a row and between rows to the nearest spine (§5)', () => {
  // Two rows: three spines, then two.
  const boxes = [
    { top: 0, left: 0 },
    { top: 0, left: 50 },
    { top: 0, left: 100 },
    { top: 220, left: 0 },
    { top: 220, left: 60 },
  ];
  assert.equal(nextIndex(boxes, 0, 'ArrowRight'), 1);
  assert.equal(nextIndex(boxes, 0, 'ArrowLeft'), 0);
  assert.equal(nextIndex(boxes, 4, 'ArrowRight'), 4);
  assert.equal(nextIndex(boxes, 1, 'ArrowDown'), 4);
  assert.equal(nextIndex(boxes, 2, 'ArrowDown'), 4);
  assert.equal(nextIndex(boxes, 3, 'ArrowUp'), 0);
  assert.equal(nextIndex(boxes, 0, 'ArrowUp'), 0);
  assert.equal(nextIndex(boxes, 2, 'Home'), 0);
  assert.equal(nextIndex(boxes, 0, 'End'), 4);
  assert.equal(nextIndex(boxes, 1, 'Enter'), 1);
});

test('the stylesheet: two stone tokens in light and dark, the 13 tones, pilasters only from 1024, motion respected', () => {
  const css = readFileSync(new URL('../public/library/shelf/shelf.css', import.meta.url), 'utf8');
  assert.match(css, /--stone: #dcdfe3;\s*--stone-edge: #c4c8ce;/);
  assert.equal((css.match(/--stone: #2b2e34;\s*--stone-edge: #3d4046;/g) || []).length, 2);
  for (const t of [...TONES, 'none']) assert.match(css, new RegExp(`\\.sh-t-${t} \\{\\s*background: #[0-9a-f]{6};\\s*\\}`), t);
  assert.match(css, /\.sh-pil \{\s*display: none;\s*\}\s*@media \(min-width: 1024px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.sh-sp\.sh-up \{\s*transform: none;/);
  // Every surname is set on the title's axis under the same hairline (Juno's ruling, §3): one rule, no switch.
  assert.match(css, /\.sh-au-t \{[^}]*writing-mode: vertical-rl;/);
  assert.doesNotMatch(css, /sh-au-v/);
  // A fixed foot band, so the hairlines line up along a row: 188/76 on phones, 208 from 1024 (.com #381).
  assert.match(css, /--sh-h: 188px;[^\n]*\n\s*--sh-foot: 76px;/);
  assert.match(css, /--sh-h: 208px;/);
  // No ellipsis, no clamps, no images on a spine.
  assert.doesNotMatch(css, /text-overflow|line-clamp|background-image|url\(/);
  const js = readFileSync(new URL('../public/library/shelf/shelf.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /<img|createElement\('img'\)|h\('img'/);
  assert.doesNotMatch(js, /…|\.\.\.'/);
});
