import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource } from './app-source.js';

// C-1 (the owner’s card, 20:09 UTC Nov 13, "Yes, add it"): a club's own sign-in page reads exactly
// "One account for this club and stoareads.com: sign in with the same email, password or Google account."
const app = appSource();
const fn = app.slice(app.indexOf('function oneAccount()'), app.indexOf('function notInThisClub('));

test('the club door names stoareads.com (the site), with the approved words around it', () => {
  assert.match(fn, /const site = config\.site \|\| config\.home\.app;/);
  assert.match(
    fn,
    /'One account for this club and ',\s*h\('a', \{ href: site \}, new URL\(site\)\.host\),\s*': sign in with the same email, password or Google account\.',/,
  );
  // Only on a club's own address, after the club's own sign-in.
  assert.match(app, /config\.home\?\.app \? oneAccount\(\) : null,/);
});
