import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

// UX-045: small link-style controls on Settings, and Sign out wrapping onto two lines.
test('Settings link buttons and folds are 44px tap targets', () => {
  assert.match(css, /\.settings-page button\.link-button \{[^}]*min-height: 2\.75rem;/);
  assert.match(css, /\.settings-page details > summary \{[^}]*min-height: 2\.75rem;/);
});

test('a device’s Sign out button keeps to one line', () => {
  assert.match(css, /\.device-list li > button \{[^}]*white-space: nowrap;/);
});
