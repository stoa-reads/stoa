import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allBooks, makeIndex, search } from '../site/search.js';
import { HOME_TRIES } from '../scripts/home.mjs';

const site = (p) => fileURLToPath(new URL(`../site/${p}`, import.meta.url));

test('every home try finds at least 10 books in the built search index', () => {
  const ix = makeIndex(allBooks((p) => JSON.parse(readFileSync(site(p), 'utf8'))));
  for (const q of HOME_TRIES) assert.ok(search(ix, q).length >= 10, `${q}: ${search(ix, q).length}`);
});
