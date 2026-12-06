// One site: stoareads.com sends Sign in to /login?to=<page>. Every way in on that door goes back to the page:
// password and code (navigate), the emailed link (its own ?to=) and Google (the start's ?to=, src/oauth.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource } from './app-source.js';

const app = appSource();
const body = (name) => {
  const at = app.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} exists`);
  return app.slice(at, app.indexOf('\n}\n', at));
};

test('the door reads ?to only on the one-site door, through safePath, and never "/"', () => {
  const door = body('doorTo');
  assert.match(door, /!BASE \|\| location\.pathname !== DOOR/);
  assert.match(door, /safePath\(to\) && to !== '\/'/);
});

test('the sign-in forms send every way in back to the door’s page', () => {
  const forms = body('signInForms');
  assert.match(forms, /const to = after \? null : doorTo\(\);/, 'a caller that knows where it goes wins');
  assert.match(forms, /after = after \|\| to \|\| '\/';/, 'password and code go there');
  assert.match(forms, /\? \{ intent: 'signin', to \}/, 'Google and the other providers carry it');
});

test('someone already signed in who opens the door with ?to goes straight back', () => {
  assert.match(app, /if \(BASE\) return location\.replace\(doorTo\(\) \|\| '\/'\);/);
});

test('/login with no emailed token is the way in, never "That link didn’t work" (Vera, Nov 12)', () => {
  const route = body('routeTo');
  assert.match(route, /const noToken = !location\.hash\.slice\(1\);/);
  const noLink = route.slice(route.indexOf("if (path === '/login' && noToken && !BASE)"), route.indexOf('route());') + 9);
  assert.ok(noLink.length > 40, 'the no-token branch exists');
  assert.match(
    noLink,
    /pendingPath\.put\(new URLSearchParams\(location\.search\)\.get\('to'\) \|\| ''\)/,
    '?to= kept for after sign-in',
  );
  assert.match(noLink, /history\.replaceState\(null, '', '\/'\)/);
  assert.match(route, /if \(path === '\/login' && !noToken\) return await \(await outMod\(\)\)\.loginPage\(\);/);
});
