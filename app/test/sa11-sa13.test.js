import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

test('S-A11: add-by-email copy covers people who already have an account on a hosted Stoa', () => {
  assert.match(app, /If they already have an account, we email them your invite link\./);
  assert.match(app, /config\.site\s*\?\s*'If they’re new to Stoa/);
});

test('S-A13: Home names the current read the same way twice', () => {
  assert.match(app, /upNext\.length === 1 \? 'Reading' : 'Next book'/);
  assert.match(app, /'Reading now'/);
});

test('S-A13: no page-to-page view transition that Chrome only ever aborts', async () => {
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /@view-transition\s*\{/);
});
