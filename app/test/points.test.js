import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// UX-033: results that show points say how points are counted.
test('vote results and the club ranking explain points in one line', () => {
  assert.match(
    read('shelf.js'),
    /Higher on a ballot earns more points\. Books someone left unranked share their leftover points\./,
  );
  const rankings = read('rankings.js');
  assert.match(rankings, /Higher on someone’s list earns more points\. Books they left off share their leftover points\./);
  assert.equal((rankings.match(/pointsNote\(\)/g) || []).length, 1, 'after the podium, in the reveal');
  // The live standing says it once, under its heading, with how many lists it comes from (Juno, #632).
  assert.match(rankings, /`From \$\{lists\}\. Higher on someone’s list earns more points\. Books they left off share/);
});
