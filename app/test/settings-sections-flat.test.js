// Round 5 (Juno): Settings' sections are a document, ruled and on the page. .card's lift stayed on them, a faint
// panel with no edge under the reading-page card; the section rule now drops it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('a Settings section drops the card lift along with its border and background', () => {
  const rule = css.match(/\.account > \.card,\s*\.settings-section \{([^}]*)\}/);
  assert.ok(rule);
  assert.match(rule[1], /background: none;/);
  assert.match(rule[1], /border-radius: 0;/);
  assert.match(rule[1], /box-shadow: none;/);
});
