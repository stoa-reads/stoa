import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pastByYear } from '../public/times.js';

const at = (iso) => ({ id: iso, startsAt: Date.parse(iso) });

test('past gatherings group by year in the club time zone, newest first', () => {
  const past = [at('2026-10-08T23:00:00Z'), at('2026-04-16T23:00:00Z'), at('2025-11-06T23:00:00Z'), at('2024-04-24T23:00:00Z')];
  const groups = pastByYear(past, 'America/New_York');
  assert.deepEqual(
    groups.map(([y, list]) => [y, list.length]),
    [
      ['2026', 2],
      ['2025', 1],
      ['2024', 1],
    ],
  );
});

test('a gathering just after midnight UTC on New Year belongs to the club’s year', () => {
  const groups = pastByYear([at('2026-01-01T02:00:00Z')], 'America/New_York');
  assert.equal(groups[0][0], '2025');
});

test('one year of gatherings is one group', () => {
  assert.equal(pastByYear([at('2026-10-08T23:00:00Z'), at('2026-04-16T23:00:00Z')], 'UTC').length, 1);
});
