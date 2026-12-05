// VB-57 (Vera B): a signed-in search row's actions are one line at 320, so the shelf state arriving moves nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');

test('under 360 a result row’s Want to read and I’ve read it span the row under the cover, one 32 px line', () => {
  const at = css.indexOf('@media (max-width:359.98px){\n  .rs-cv{grid-row:1/3}');
  assert.ok(at > css.indexOf('@media (max-width:599.98px){\n  .rs-row{'), 'after the under-600 row rule, so it wins');
  assert.match(css.slice(at, at + 120), /\.rs-sv\.sv-ri\{grid-column:1\/-1;grid-row:3\}/);
});
