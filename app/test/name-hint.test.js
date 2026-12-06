import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rankings = readFileSync(new URL('../public/rankings.js', import.meta.url), 'utf8');

// UX-038: unticking "Show my name" can't promise anonymity in a small club, so say so.
test('the Show my name checkbox has an honest hint for each choice', () => {
  assert.match(rankings, /In a small club, people may still guess it’s you\./);
  assert.match(rankings, /Everyone will see your name next to your list\./);
  assert.match(rankings, /'aria-describedby': 'name-hint'/);
});
