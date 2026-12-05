// The rate pool (scripts/rate-books.mjs): shelf books first, ranked search-only books only as marked fill for a lead
// genre under LEAD_MIN, and no genre over GENRE_CAP. Runs on the built site/onboarding/rate-books.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { build, check, LEAD, LEAD_MIN, GENRE_CAP } from '../scripts/rate-books.mjs';

const data = build();
const analysis = JSON.parse(readFileSync(new URL('../data/rank/analysis.json', import.meta.url), 'utf8')).works;
const of = (g) => data.books.filter((b) => b.genre === g);

test('the built pool passes check and matches the file the build wrote', () => {
  check(data);
  assert.deepEqual(JSON.parse(readFileSync(new URL('../site/onboarding/rate-books.json', import.meta.url), 'utf8')), data);
});

test('no genre holds more than GENRE_CAP books', () => {
  for (const g of new Set(data.books.map((b) => b.genre))) assert.ok(of(g).length <= GENRE_CAP, `${g}: ${of(g).length}`);
});

test('fill rows are ranked, covered, search-only, in a lead genre, and come after every shelf book', () => {
  const first = data.books.findIndex((b) => b.fill);
  for (const [i, b] of data.books.entries()) {
    if (!b.fill) {
      assert.ok(first < 0 || i < first, `${b.id}: shelf book after fill`);
      assert.ok(analysis[b.id].subject?.id, `${b.id}: shelf row without a shelf subject`);
      continue;
    }
    assert.equal(b.fill, true);
    assert.ok(['top', 'ranked'].includes(analysis[b.id].tier), `${b.id}: not ranked`);
    assert.ok(!analysis[b.id].subject?.id, `${b.id}: on a shelf but marked fill`);
    assert.ok(b.cover, `${b.id}: fill without a cover`);
    assert.ok(LEAD.includes(b.genre), `${b.id}: fill outside the lead eight`);
  }
});

test('fill stops once a lead genre has LEAD_MIN covered books', () => {
  for (const g of LEAD) {
    const mine = of(g);
    const shelf = mine.filter((b) => !b.fill && b.cover).length;
    const fill = mine.filter((b) => b.fill).length;
    if (shelf >= LEAD_MIN) assert.equal(fill, 0, `${g}: fill though the shelf has ${shelf}`);
    else assert.ok(shelf + fill <= LEAD_MIN, `${g}: ${shelf} shelf + ${fill} fill passes ${LEAD_MIN}`);
  }
});

test('every first-five grid book the shelf has stays in the pool, cap or not', async () => {
  const { GRID } = await import('../scripts/rate-books.mjs');
  const grid = readFileSync(new URL(`../${GRID}`, import.meta.url), 'utf8').split('\n').filter((l) => /^\d/.test(l)).map((l) => l.split('\t')[1]);
  assert.ok(grid.length >= 60);
  const pool = new Set(data.books.map((b) => b.id));
  // A grid book the build can use (ranked, on a shelf, with a book page in this build) is never capped out.
  const usable = (id) => analysis[id]?.subject?.id && ['top', 'ranked'].includes(analysis[id].tier) && existsSync(new URL(`../site/book/${id}/index.html`, import.meta.url));
  for (const id of grid) if (usable(id)) assert.ok(pool.has(id), `${id} is on the grid but left the pool`);
});
