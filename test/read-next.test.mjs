import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readNextShards } from '../scripts/read-next.mjs';
import { pickNext, shardOf, candidatesFor, SHARDS } from '../site/read-next.js';

test('shardOf is stable and in range', () => {
  for (const id of ['deep-work', 'a', 'zero-to-one-peter-thiel']) {
    const k = shardOf(id);
    assert.ok(k >= 0 && k < SHARDS);
    assert.equal(k, shardOf(id));
  }
});

test('shards keep the engine order, drop rows with no why, cap at five', () => {
  const rows = { a: [{ id: 'b', why: 'Also by X', coverSrc: 'c' }, { id: 'j', why: '' }, { id: 'a', why: 'self' }, ...'cdefg'.split('').map((id) => ({ id, why: `Also in ${id}` }))] };
  const files = readNextShards(['a', 'none'], { rowsOf: (id) => rows[id] || [], gradeOf: (id) => (id === 'd' ? 4 : 2) });
  const got = files.get(shardOf('a')).books.a;
  assert.deepEqual(got.map((c) => c[0]), ['b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(got[0], ['b', 'Also by X', 2, 'c']);
  assert.equal([...files.values()].some((f) => 'none' in f.books), false);
});

test('pickNext: first grade 3+ not on the shelf, else the first open one', () => {
  const c = [['a', 'w', 2], ['b', 'w', 4], ['c', 'w', 5]];
  assert.equal(pickNext(c)[0], 'b');
  assert.equal(pickNext(c, { onShelf: (id) => id === 'b' })[0], 'c');
  assert.equal(pickNext([['a', 'w', 1], ['x', 'w', 2]], { self: 'a' })[0], 'x');
  assert.equal(pickNext([['a', 'w', 4]], { onShelf: () => true }), null);
  assert.equal(pickNext(null), null);
});

test('candidatesFor reads the book from its shard and tolerates a missing file', async () => {
  const k = shardOf('q1');
  const read = async (u) => (u === `/read-next/${k}.json` ? { books: { q1: [['z', 'w', 3, null]] } } : null);
  assert.deepEqual(await candidatesFor('q1', read), [['z', 'w', 3, null]]);
  assert.deepEqual(await candidatesFor('nope-not-here', async () => { throw new Error('offline'); }), []);
});
