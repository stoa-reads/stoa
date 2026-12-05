// UX row 4 (Juno's order, 03:44): /books and the shelf pages. Template only: card rhythm, the pick's
// why line, phone spacing, and counts that are small and muted (counts are for wayfinding).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/books.mjs';
import { OLD_ONLY } from './mode.mjs';

const css = ['core', 'home', 'books', 'pages'].map((n) => readFileSync(new URL(`../site/css/${n}.css`, import.meta.url), 'utf8')).join('\n');
const site = readFileSync(new URL('../site/site.js', import.meta.url), 'utf8');

test('a pick keeps its title block together, so phones can set the cover beside it alone', { skip: OLD_ONLY }, () => {
  const { files } = build();
  const html = files['site/books/history/index.html'];
  const picks = [...html.matchAll(/<li class="pick[^"]*" id="[^"]+">([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  assert.ok(picks.length >= 5);
  for (const p of picks) {
    assert.match(p, /<div class="pick-head">\s*(?:<p class="pick-label">Start here<\/p>\s*)?<h2 class="pick-title">[\s\S]*?<p class="pick-by">[^<]*<\/p>\s*<\/div>\s*<p class="pick-why">/);
  }
  // Ask's rows share the layout.
  assert.match(site, /<div class="pick-head">\s*<p class="pick-fit">[\s\S]*?<h3 class="pick-title">[\s\S]*?<p class="pick-by">[^\n]*\n\s*<\/div>\s*<p class="pick-why">/);
});

test('the why line reads like the book page: sans at 18 px in body ink', () => {
  assert.match(css, /\.pick-why \{\n  margin: var\(--s2\) 0 0;\n  max-width: 60ch;\n  font: 400 1\.125rem \/ 1\.5 var\(--ui\);\n  color: var\(--ink\);/);
});

test('on phones the cover sits beside the title block and the rest of the pick runs full width', () => {
  const block = css.match(/@media \(max-width: 559px\) \{\n  \.pick \{[\s\S]*?\n\}/)?.[0];
  assert.ok(block, 'phone block for picks');
  assert.match(block, /\.pick-body \{\n    display: contents;/);
  assert.match(block, /\.pick-head \{\n    grid-column: 2;\n    grid-row: 1;/);
  assert.match(block, /\.pick-body > :not\(\.pick-head\) \{\n    grid-column: 1 \/ -1;/);
});

test('/books counts are small, muted and out of the name\'s line', () => {
  assert.match(css, /\.topic-count \{\n  align-self: end;[\s\S]*?font: 400 var\(--t-meta\) \/ 1\.3 var\(--ui\);\n  font-variant-numeric: tabular-nums;\n  color: var\(--ink-soft\);/);
  assert.match(css, /grid-template-areas:\n      'spines name'\n      'spines gloss'\n      'spines count';/);
  assert.doesNotMatch(css, /'spines name count'/);
});

test('phones get less air above a shelf', () => {
  assert.match(css, /@media \(max-width: 559px\) \{\n  \.books-head \{\n    padding-block: var\(--s6\) var\(--s5\);/);
});

test('a meta line\'s links are ink-soft and underlined, like the unlinked notes beside them (Juno, #148)', () => {
  assert.match(css, /\.pick-notes a\.book-note \{\n  color: var\(--ink-soft\);\n  text-decoration: underline;/);
  assert.doesNotMatch(css.match(/\.pick-notes \{[^}]*\}/)[0], /malachite/);
});
