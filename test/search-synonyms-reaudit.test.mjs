// Rhea's search re-audit (00:50 UTC Nov 15 2026) and Juno's R3-14/R3-15 subs: words a reader types reach the books
// they mean, over this build's own index.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allBooks, shardIndex } from '../site/search-core.js';
import { orderedSearch } from '../site/search-order.js';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const json = (f) => JSON.parse(readFileSync(join(site, f), 'utf8'));
const core = json('search-index.json');
const ix = shardIndex(core, readdirSync(join(site, 'search/w')).map((f) => json(`search/w/${f}`)));
const rows = allBooks(json);
const top = (q, n = 5) => orderedSearch(core, ix, q).slice(0, n).map((b) => rows[b.i].title);

test('fundraising and raising money find venture capital books', () => {
  for (const q of ['fundraising', 'startup fundraising', 'raising money']) assert.ok(top(q).includes('Venture Deals'), `${q}: ${top(q)}`);
});

test('sleep science leads with a sleep book', () => {
  assert.equal(top('sleep science', 1)[0], 'Why We Sleep');
});

test('sales finds sales books, and negotiation stays its own subject', () => {
  for (const q of ['sales', 'sales books', 'selling']) assert.ok(top(q).some((t) => /SPIN Selling|Challenger Sale|To Sell Is Human/.test(t)), `${q}: ${top(q)}`);
  assert.ok(!top('negotiation').some((t) => /SPIN Selling|Challenger Sale|Pitch Anything/.test(t)), 'no sales book leads negotiation');
});

test('parenting, fatherhood and kids find books for parents', () => {
  for (const q of ['parenting', 'fatherhood', 'kids']) assert.ok(top(q).length >= 3, `${q}: ${top(q)}`);
});
