// Vera A on #657: a long one-word title in the club's Next book card ("Neoconservatism") pushed a 320 px page 84 px
// sideways. The title now breaks inside its card. Juno's nit on #657: wall text starts level with a card's laurels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('a long one-word title breaks inside the book page hero and the Next book card', () => {
  assert.match(css, /\.book-hero-text \{\s*min-width: 0;/);
  assert.match(css, /\.book-hero-text h1 \{[^}]*overflow-wrap: anywhere;\s*hyphens: auto;/);
  assert.match(css, /\.mini-books span \{\s*display: grid;\s*gap: var\(--s1\);\s*min-width: 0;/);
  assert.match(css, /\.mini-books strong \{[^}]*overflow-wrap: anywhere;\s*hyphens: auto;/);
});

test('a wall card\'s "Sealed" or "Not rated yet" starts level with its neighbours\' laurels', () => {
  assert.match(css, /\.wall-rating \{\s*display: flex;\s*align-items: flex-start;/);
});
