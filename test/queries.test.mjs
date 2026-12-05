// The recorded query set (test/queries.js) on today's search index: ≥90% of the applicable queries
// pass (PLAN.md §5), and every "must" query (fiction, junk and excluded kinds stay out) passes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allBooks, makeIndex, search, withIsbns } from '../site/search.js';
import { QUERIES, runQueries } from './queries.js';

// The page folds in the details file after the first results, and an ISBN's shard for an ISBN query; the
// query set runs with all of them in.
const site = (p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'));
const isbn = { isbn: Object.assign({}, ...[...'0123456789'].map((d) => site(`isbn/${d}.json`).isbn)) };
const books = withIsbns(allBooks(site), isbn);
const ix = makeIndex(books);
const results = runQueries((q) => search(ix, q), books);
const line = (r) => `${r.result === null ? 'n/a ' : r.result ? 'pass' : 'FAIL'}  ${r.q}  (${r.intent})  → ${r.top.join(' | ') || 'nothing'}`;

test('the query set has at least 30 queries', () => assert.ok(QUERIES.length >= 30));

test('every must-pass query passes (fiction, junk and excluded kinds stay out)', () => {
  const bad = results.filter((r) => r.must && r.result === false);
  assert.deepEqual(bad.map(line), []);
});

test('at least 90% of the applicable queries pass', () => {
  const live = results.filter((r) => r.result !== null);
  const pass = live.filter((r) => r.result).length;
  const rate = pass / live.length;
  assert.ok(rate >= 0.9, `${pass}/${live.length} pass (${Math.round(rate * 100)}%):\n${results.map(line).join('\n')}`);
});
