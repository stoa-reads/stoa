// Compare books (Nov 29): the page's pure parts, and the built page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { idsFrom, queryFor, rowsFor, recLine, ROWS } from '../site/compare.js';
import { compareMain, compareHref, COMPARE_EXTRA } from '../scripts/compare.mjs';

test('ids: only valid ids, never the same book twice', () => {
  assert.deepEqual(idsFrom('?a=sapiens-harari&b=deep-work'), { a: 'sapiens-harari', b: 'deep-work' });
  assert.deepEqual(idsFrom('?a=sapiens-harari&b=sapiens-harari'), { a: 'sapiens-harari', b: null });
  assert.deepEqual(idsFrom('?a=../etc/passwd&b=<x>'), { a: null, b: null });
  assert.deepEqual(idsFrom(''), { a: null, b: null });
});

test('query string round-trips, with either side missing', () => {
  assert.equal(queryFor({ a: 'x', b: 'y' }), '?a=x&b=y');
  assert.equal(queryFor({ a: null, b: 'y' }), '?b=y');
  assert.equal(queryFor({ a: null, b: null }), '');
  assert.deepEqual(idsFrom(queryFor({ a: 'one', b: 'two' })), { a: 'one', b: 'two' });
});

test('a row shows when either book has it, in the fixed order', () => {
  const x = { grade: {}, recs: [{ name: 'A' }], why: '', length: 'about 300 pages', year: '' };
  const y = { grade: null, recs: [], why: 'A line.', length: '', year: '' };
  assert.deepEqual(rowsFor(x, y).map(([k]) => k), ['grade', 'recs', 'why', 'length']);
  assert.deepEqual(ROWS.map(([k]) => k), ['grade', 'rank', 'recs', 'why', 'length', 'year']);
});

test('recommender line names three, then counts the rest', () => {
  assert.equal(recLine([]), '');
  assert.equal(recLine(['A']), 'A');
  assert.equal(recLine(['A', 'B']), 'A and B');
  assert.equal(recLine(['A', 'B', 'C']), 'A, B and C');
  assert.equal(recLine(['A', 'B', 'C', 'D', 'E']), 'A, B, C and 2 more');
});

test('the page: one main with the mount point, its own css and script, no inline styles', () => {
  const main = compareMain();
  assert.match(main, /<main id="main">/);
  assert.match(main, /id="cmp"/);
  assert.doesNotMatch(main, /style=/);
  assert.match(COMPARE_EXTRA, /\/css\/compare\.css/);
  assert.match(COMPARE_EXTRA, /\/compare\.js/);
  assert.equal(compareHref('deep-work'), '/compare?a=deep-work');
  const built = new URL('../site/compare/index.html', import.meta.url);
  if (existsSync(built)) {
    const html = readFileSync(built, 'utf8');
    assert.match(html, /<title>Compare books/);
    assert.match(html, /src="\/compare\.js"/);
  }
});
