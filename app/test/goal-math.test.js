import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { goalFor, goalStatus, readIn } from '../public/goal-math.js';

// The reading goal's arithmetic (UX audit Nov 28 row 5). stoareads.com's My Shelf has the same file word for word.
const BOOKS = [
  { shelf: 'read', finishedOn: '2026-03-02' },
  { shelf: 'read', finishedOn: '2026-11-20' },
  { shelf: 'read', finishedOn: '2026-01-01' }, // year only
  { shelf: 'read', finishedOn: '2025-12-31' },
  { shelf: 'reading', finishedOn: null },
  { shelf: 'read', finishedOn: null },
];

test('counts Read books finished in the year, newest first', () => {
  assert.deepEqual(
    readIn(BOOKS, 2026).map((b) => b.finishedOn),
    ['2026-11-20', '2026-03-02', '2026-01-01'],
  );
  assert.equal(readIn(BOOKS, 2025).length, 1);
  assert.equal(readIn(null, 2026).length, 0);
});

test('finds the goal for a year', () => {
  assert.deepEqual(
    goalFor(
      [
        { year: 2027, target: 5 },
        { year: 2026, target: 24 },
      ],
      2026,
    ),
    { year: 2026, target: 24 },
  );
  assert.equal(goalFor([], 2026), null);
  assert.equal(goalFor(undefined, 2026), null);
});

test('one plain line: what is left, never pace (Juno, #735)', () => {
  const july = new Date(2026, 6, 2, 12);
  const nov = new Date(2026, 10, 29, 12);
  assert.equal(goalStatus({ target: 24, done: 16, year: 2026, now: nov }).line, '8 to go by December 31.');
  assert.equal(goalStatus({ target: 24, done: 2, year: 2026, now: july }).line, '22 to go by December 31.');
  assert.equal(goalStatus({ target: 18, done: 18, year: 2026, now: nov }).line, 'Goal met. 18 read in 2026.');
  assert.equal(goalStatus({ target: 12, done: 18, year: 2026, now: nov }).line, 'Goal met. 18 read in 2026.');
  assert.equal(goalStatus({ target: 24, done: 20, year: 2025, now: july }).state, 'over');
  assert.equal(goalStatus({ target: 10, done: 0, year: 2027, now: july }).line, 'Starts January 1. 10 to go.');
  for (const done of [0, 5, 12, 23])
    assert.doesNotMatch(goalStatus({ target: 24, done, year: 2026, now: nov }).line, /pace|ahead|behind/i);
});

test('the site keeps the same file', { skip: !process.env.SITE_REPO }, () => {
  const ours = readFileSync(new URL('../public/goal-math.js', import.meta.url), 'utf8');
  assert.equal(readFileSync(`${process.env.SITE_REPO}/shared/library/goal-math.js`, 'utf8'), ours);
});
