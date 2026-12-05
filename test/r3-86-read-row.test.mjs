// R3-86 (Vera B VB-41/42): on a book page, a book already read draws "Read / Rate it" in the room Save and
// "I've read it" had, on Buy's line, so nothing below the row moves when the member's list arrives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../site/read-it.js', import.meta.url), 'utf8');
const wide = css.slice(css.indexOf('R3-86'), css.indexOf('R3-86') + 3000);

test('from 600 px the pair stays on Buy’s line unless the prompt or an error is open', () => {
  assert.match(wide, /\.bk \.bk-acts \.pair:not\(:has\(\.ri-prompt, \.ri-error\)\) \{\s*display: contents;/);
  assert.match(wide, /\.bk \.bk-acts \.pair:has\(\.ri-prompt, \.ri-error\) > \.ri-wrap \{\s*flex: 1 1 100%;/);
  assert.doesNotMatch(css, /pair:has\(\.ri-wrap:not\(:empty\)\) > \.ri-wrap/);
});

test('the read row keeps the room Save and the link took (--ri-w), measured before they hide', () => {
  assert.match(wide, /\.bk \.bk-acts \.ri-wrap \{\s*min-width: var\(--ri-w, 0\);/);
  const row = js.slice(js.indexOf('const row = ('), js.indexOf('link.hidden = true;', js.indexOf('const row = (')));
  assert.match(row, /setProperty\('--ri-w'/);
});

test('a rating folds inline on the book page: dot, five laurels, the words and Change, stacked only when the room is short', () => {
  const row = js.slice(js.indexOf('const row = ('), js.indexOf('const save = async'));
  assert.match(row, /laurelGlyphs\(r, \{ cls: 'ob-glyphs ri-glyphs' \}\)/);
  assert.match(row, /`\$\{ratingWords\(r\)\} \(only you\)`/);
  assert.match(row, /'aria-label': 'Change your rating'/);
  assert.match(row, /classList\.add\('ri-stack'\)/);
  assert.match(css, /\.bk \.ri-rated \.ob-glyph svg \{\s*display: block;\s*width: 18px;\s*height: 18px;/);
  assert.match(css, /\.bk \.ri-rated\.ri-stack \{\s*display: inline-grid;/);
});
