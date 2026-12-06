// VA13 (roster rows at 320) and VA14 (a field's select in WebKit): grid tracks that may shrink below their content's
// min-content, so nothing runs past the screen. Held on a club's own address (DOOR_AUDIT2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('VA13/VA14: roster and field columns may shrink, names wrap, selects fit, all behind the audit-2 hold', () => {
  assert.match(css, /:root:not\(\.door-held-a2\) \.roster \{\s*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /:root:not\(\.door-held-a2\) \.roster \.member strong \{\s*overflow-wrap: anywhere;/);
  assert.match(css, /:root:not\(\.door-held-a2\) \.field \{\s*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /:root:not\(\.door-held-a2\) \.field > select \{\s*min-width: 0;/);
});
