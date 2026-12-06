import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lobby = readFileSync(new URL('../public/lobby.js', import.meta.url), 'utf8');

// UX-021: the start-a-club page says what a Porch is before using the word.
test('the start-a-club page says what a club gets, with no porch', () => {
  assert.doesNotMatch(lobby, /Open a new porch/);
  assert.match(lobby, /'Start your club'/);
  assert.match(lobby, /Your club gets a home page and a link to invite everyone\./);
});
