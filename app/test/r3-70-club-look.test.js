// R3-70 (Juno): Club look's colour rows line up, and stoareads.com's Club settings leaves Club look out (the owner, Nov 11:
// the club's look is edited only on its own address).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('a colour row is swatch, name and hex in three columns, so the hex fields line up', () => {
  assert.match(css, /\.color-field \{\s*display: grid;\s*grid-template-columns: auto minmax\(0, 1fr\) 6\.5rem;/);
  assert.match(css, /\.color-field > span \{\s*display: contents;/);
  assert.match(
    css,
    /#club-look \.grid:has\(> \.color-field\) \{\s*grid-template-columns: repeat\(auto-fill, minmax\(16rem, 1fr\)\);/,
  );
});

test('Club settings on stoareads.com leaves Club look out; a club’s own address keeps it', () => {
  assert.match(app, /hosted\(\) \? null : clubLookSection\(navigate\)/);
});
