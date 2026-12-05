import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deal, testFiles, shardWeights, DEFAULT_WEIGHT } from '../scripts/test-shard.mjs';

const files = testFiles();
const weights = shardWeights();
const shards = deal(files, weights, 4);
const w = (f) => weights[f.split('/').pop()] ?? DEFAULT_WEIGHT;

test('every test file runs in exactly one CI shard', () => {
  const all = shards.flat();
  assert.equal(all.length, files.length);
  assert.deepEqual([...all].sort(), files);
});

test('the deal is the same every time', () => {
  assert.deepEqual(deal([...files].reverse(), weights, 4), shards);
});

test('no shard carries much more than its share of the measured time', () => {
  const loads = shards.map((s) => s.reduce((t, f) => t + w(f), 0));
  const heaviest = Math.max(...files.map(w));
  assert.ok(Math.max(...loads) - Math.min(...loads) <= heaviest, `loads ${loads}`);
});

test('every weighted file still exists', () => {
  const names = new Set(files.map((f) => f.split('/').pop()));
  for (const f of Object.keys(weights)) assert.ok(names.has(f), `${f} is weighted but gone`);
});
