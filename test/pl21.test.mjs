// PL21 (UX-AUDIT-2): the Grid/List toggle is the house segmented control, not a filled near-black button.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
const rule = (sel) => css.slice(css.indexOf(`\n${sel} {`)).split('}')[0];

test('PL21: a grey track, the current option raised on the page colour, never filled with ink', () => {
  assert.match(rule('.view'), /background: var\(--sunk\)/);
  assert.doesNotMatch(rule('.view'), /border: 1px/);
  const on = rule(".view button[aria-pressed='true']");
  assert.match(on, /background: var\(--page\)/);
  assert.match(on, /color: var\(--ink\)/);
  assert.match(on, /box-shadow: inset 0 0 0 3px var\(--sunk\), inset 0 0 0 4px var\(--line-strong\)/);
  assert.doesNotMatch(on, /background: var\(--ink\)/);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\n  \.view button\[aria-pressed='true'\] \{\n    background: var\(--line\);/, 'dark: raised is lighter than the track');
});
