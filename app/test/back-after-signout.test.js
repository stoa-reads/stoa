import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

// SP-08f: Back after signing out replays the last page. Signed out, that page must not be saved
// for whoever signs in next on the same device.
test('a page reached by Back or Forward while signed out is not kept for the next sign-in', () => {
  assert.match(
    app,
    /addEventListener\('popstate', \(\) => \{\s*(\/\/[^\n]*\n\s*)?(if \(doors\(\)\??\.popped\(\)\) return;\s*)?moved = true;\s*fromHistory = true;/,
  );
  assert.match(app, /const replayed = fromHistory;\s*fromHistory = false;/);
  assert.match(app, /if \(!replayed\) pendingPath\.put\(path \+ location\.search\);/);
});
