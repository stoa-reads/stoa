// /clubs speed, step 1 (Atlas, Nov 13): the first /api/me goes out with config and the brand, a page that moves on to
// another reuses its answer, and Home and the masthead share one /api/club.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('the first /api/me is asked for alongside config and the brand, never on a sign-in landing', () => {
  assert.match(
    app,
    /if \(!SIGNS_IN\.test\(location\.pathname\)\) \(meAhead = readMe\(\)\)\.catch\(\(\) => \{\}\);\s*\[config\] = await Promise\.all\(\[api\('GET', '\/api\/config'\), loadBrand\(\)\]\);/,
  );
  const signsIn = new RegExp(app.match(/const SIGNS_IN = \/(.+)\/;/)[1]);
  for (const p of [
    '/login',
    '/login/link',
    '/auth',
    '/confirm-email',
    '/recover',
    '/reset-password',
    '/unsubscribe/abc',
    '/join/x',
  ])
    assert.ok(signsIn.test(p), p);
  for (const p of ['/', '/clubs', '/club', '/clubs/abcdefghij', '/settings', '/me/books']) assert.ok(!signsIn.test(p), p);
  // Taken once, and only for the first page.
  assert.match(app, /function loadMe\(\) \{\s*const ahead = meAhead;\s*meAhead = null;\s*return ahead \|\| readMe\(\);\s*\}/);
  assert.match(app, /await route\(\);\s*\} finally \{\s*firstDrawn\(\);\s*\}\s*meAhead = null;/);
});

test('/clubs moving to /club hands on the answer it has, so /api/me is asked once', () => {
  assert.match(
    app,
    /history\.replaceState\(null, '', `\/club\$\{location\.search\}`\);\s*meAhead = Promise\.resolve\(me\);[^\n]*\n\s*return route\(\);/,
  );
});

test('Home and the masthead count share one /api/club per page, forgotten on each route', () => {
  assert.match(
    app,
    /function readClub\(\) \{\s*if \(!clubRead\) \(clubRead = api\('GET', '\/api\/club'\)\)\.catch\(\(\) => \(clubRead = null\)\);\s*return clubRead;/,
  );
  assert.match(app, /: readClub\(\)\.then\(\s*\(r\) => r\.members\.length,/);
  assert.match(app, /await Promise\.all\(\[\s*readClub\(\),\s*shelf,/);
  assert.match(app, /async function route\(\) \{\s*const token = \(routeToken \+= 1\);\s*clubRead = null;/);
});
