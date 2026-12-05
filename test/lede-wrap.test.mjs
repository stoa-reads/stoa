// R3-104 (Juno): no lede, subline or section gloss ends on a one-word line. One shared rule per stylesheet family.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('reading-room ledes, sublines and glosses share one text-wrap: pretty rule', () => {
  const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.pp-lede,.pp-n,.best-lede,.best-n,.dh-lede,.dh-dek{text-wrap:pretty}'));
  assert.ok(css.includes('.bi-d{text-wrap:balance}'));
  // a later, more specific rule must not put balance back on the Home lede
  assert.doesNotMatch(css, /\.dh-lede \{[^}]*text-wrap: balance/);
});

test('gallery pages wrap the lede and row lines with pretty', () => {
  const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.lede,.row-why{text-wrap:pretty}'));
});
