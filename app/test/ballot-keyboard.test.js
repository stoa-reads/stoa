import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// S-J01: ranking a ballot by keyboard keeps your place and says what moved.
// The browser check (focus after Enter) lives in the PR's Playwright run; these pin the code it relies on.
const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
const vote = shelf.slice(shelf.indexOf('// Open: rank the books'), shelf.indexOf('const closes = vote.closesAt'));

test('every move puts focus back on a control for the same book', () => {
  assert.match(vote, /draw\(\{ bid: ranked\[j\], act \}\)/);
  assert.match(vote, /draw\(\{ bid, act: 'rank' \}\)/);
  assert.match(vote, /\.focus\(\)/);
  // The ends of the list stay focusable, marked aria-disabled rather than disabled.
  assert.match(vote, /'aria-disabled': 'true'/);
  assert.doesNotMatch(vote, /disabled: i ===/);
});

test('moves are announced, and Rank buttons name their book', () => {
  assert.match(vote, /moved to \$\{j \+ 1\} of \$\{ranked\.length\}/);
  assert.match(vote, /unranked`/);
  assert.match(vote, /ranked \$\{ranked\.length\} of \$\{ranked\.length\}/);
  assert.match(vote, /'aria-label': `Rank \$\{b\.title\}`/);
  assert.match(vote, /class: 'sr-only', role: 'status', 'aria-live': 'polite'/);
});
