import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoverRows } from '../scripts/reading-room.mjs';

// v8 lifted Thinking, Fast and Slow and Team of Rivals into Stoa's best, so their stages lost their book and the
// home dropped the whole Stoic path. A stage whose first book an earlier section shows takes its next book.
test('the Stoic path steps past a book Stoa’s best already shows, aligned by stage', () => {
  const r = (id) => ({ id });
  const path = { href: '/collection/modern-stoic-path', steps: [
    { stage: 'A', row: r('a1'), alts: [r('a1'), r('a2')] },
    { stage: 'B', row: r('b1'), alts: [r('b1')] },
  ] };
  const d = discoverRows({ lead: r('x'), ranked: [r('a1'), r('y')], path, start: [r('a2'), r('z')] });
  assert.deepEqual(d.pathRows.map((x) => x?.id), ['a2', 'b1']);
  assert.deepEqual(d.startRows.map((x) => x.id), ['z'], 'a book the path took is not shown again');
  const gone = discoverRows({ lead: null, ranked: [r('b1')], path });
  assert.deepEqual(gone.pathRows.map((x) => x?.id), ['a1', undefined], 'a stage with no free book is empty, so the path hides');
});
