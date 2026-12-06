import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Settings › Developer keys (public/dev-keys.js): the secret is shown once and kept nowhere in the browser.
const keys = readFileSync(new URL('../public/dev-keys.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('../public/reading-page.js', import.meta.url), 'utf8');

test('the new key and the password never go into a kept draft or browser storage', () => {
  assert.doesNotMatch(keys, /localStorage|sessionStorage|indexedDB/);
  // Every form here opts out of the app's draft keeping (ui.js), so nothing typed or shown is saved.
  const forms = keys.match(/'form',\s*\{[^}]*\}/g) || [];
  assert.ok(forms.length >= 2, 'the new-key form and the confirm form');
  for (const f of forms) assert.match(f, /'data-no-draft': true/, f);
});

test('the card reads its keys with the reading-page card and draws nothing when the API is off', () => {
  assert.match(keys, /export const devKeysRead = \(\) => api\('GET', '\/api\/me\/keys'\)\.catch\(\(\) => null\);/);
  assert.match(keys, /if \(!data\) return null;/);
  assert.match(page, /devKeysRead\(\),/);
  assert.match(page, /const keys = devKeysSection\(me, reader\.devKeys\);/);
});

test('revoking takes two taps; a fresh sign-in is asked for when the server says so', () => {
  assert.match(keys, /'Revoke now'/);
  assert.match(keys, /'Cancel'/);
  assert.match(keys, /export const ARMED_MS = 6000;/);
  assert.match(keys, /e\.key === 'Escape'/);
  assert.match(keys, /'focusout'/);
  assert.match(keys, /err\.code === 'reauth'/);
  assert.match(keys, /api\('POST', '\/api\/me\/reauth', \{ password: pw\.value \}\)/);
});

test('the confirm step takes focus, and Cancel gives it back to the name field (Vera on #725)', () => {
  assert.match(
    keys,
    /draw\(\);\s*\/\/[^\n]*\n\s*return \(document\.getElementById\('key-password'\) \|\| document\.getElementById\('key-again'\)\)\?\.focus\(\);/,
  );
  assert.match(keys, /id: 'key-again'/);
  assert.match(
    keys,
    /state\.confirm = false;\s*state\.pending = name\.value;\s*draw\(\);\s*document\.getElementById\('key-name'\)\?\.focus\(\);/,
  );
});
