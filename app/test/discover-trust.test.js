import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trustAt } from '../public/discover/search.js';

test('the sheet reads a proof line from either core format (site #694 drops trust lines that repeat basis)', () => {
  const basis = { 0: 'Recommended by A', 2: 'First published 2008, in 9 editions' };
  const deduped = { tb: 1, trust: { 1: 'Won the X Prize, 2004', 2: 0 }, basis };
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => trustAt(deduped, i)),
    ['Recommended by A', 'Won the X Prize, 2004', '', ''],
  );
  const old = { trust: { 0: 'Recommended by A', 1: 'Won the X Prize, 2004' }, basis };
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => trustAt(old, i)),
    ['Recommended by A', 'Won the X Prize, 2004', '', ''],
  );
  // The vendored core, whichever format it is in, gives the same lines it holds.
  const { core } = JSON.parse(readFileSync(new URL('../public/search/books.json', import.meta.url), 'utf8'));
  for (const [i, t] of Object.entries(core.trust || {})) if (t) assert.equal(trustAt(core, Number(i)), t);
  assert.doesNotMatch(readFileSync(new URL('../public/discover/search.js', import.meta.url), 'utf8'), /core\.trust\?\.\[/);
});
