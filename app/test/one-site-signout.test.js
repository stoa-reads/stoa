import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

// On stoareads.com (one site) the app signs out as .com's own pages do: a top-level POST to /logout, which lands on /
// (Vera, Atlas, Nov 13). On stoareads.app and a club's own address, the fetch as before.
const app = appSource();
const fn = app.slice(app.indexOf('async function signOut()'), app.indexOf('// Discover’s doors'));

test('in one-site mode, Sign out is a top-level POST to /logout after forgetting what the browser kept', () => {
  assert.match(fn, /if \(BASE\) \{\s*forgetRecent\(\);\s*dropDraft\(\);/);
  assert.match(fn, /h\('form', \{ method: 'post', action: '\/logout', hidden: true \}\)/);
  assert.match(fn, /f\.submit\(\);\s*return new Promise\(\(\) => \{\}\);/);
  assert.match(fn, /await api\('POST', '\/api\/logout'\);\s*navigate\('\/'\);/);
});

test('every Sign out that lands on / goes through signOut; only "sign out and join as someone else" stays on its page', () => {
  assert.equal((app.match(/api\('POST', '\/api\/logout'\)/g) || []).length, 2);
  assert.match(app, /await api\('POST', '\/api\/logout'\);\s*route\(\);/);
});

test('the shell is no-referrer, so the sign-out POST arrives with Origin: null: the site must accept that', () => {
  // Vera and Forge on #367: under no-referrer a form POST carries "Origin: null". stoareads.com's logoutAnswer accepts
  // it only with Sec-Fetch-Site: same-origin (site worker/one-site.js and its tests). Change this policy or that check
  // only together, or Sign out on stoareads.com answers 403 and leaves the reader signed in.
  const headers = readFileSync(new URL('../src/security-headers.js', import.meta.url), 'utf8');
  assert.match(headers, /'referrer-policy': 'no-referrer'/);
  assert.match(fn, /action: '\/logout'/);
});
