// One site, signed out: Sign in is the site's light /login page, a full page load with ?to=, never the shell's own
// sign-in drawn in place (the owner’s slow sign-in on /clubs, Nov 12). stoareads.app, cltbb.com and ONE_SITE off: unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safePath } from '../public/safe-path.js';
import { appSource } from './app-source.js';

const app = appSource();
const body = (name) => {
  const at = app.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} exists`);
  return app.slice(at, app.indexOf('\n}\n', at));
};

test('toDoor is a full load of /login, with ?to= only for a safe page that is not the door or "/"', () => {
  const door = body('toDoor');
  assert.match(door, /safePath\(here\) && here !== '\/' && !here\.startsWith\(DOOR\)/);
  assert.match(door, /encodeURIComponent\(here\)/);
  assert.match(door, /location\.assign\(DOOR \+ to\)/);
  // The same rule, run: what goes in ?to=.
  const to = (here) => (safePath(here) && here !== '/' && !here.startsWith('/login') ? here : null);
  assert.equal(to('/clubs'), '/clubs');
  assert.equal(to('/me/books?view=covers'), '/me/books?view=covers');
  assert.equal(to('/'), null);
  assert.equal(to('/login?to=/clubs'), null);
  assert.equal(to('//evil.com'), null);
});

test('every way to toDoor is behind BASE, so the shell elsewhere signs in as before', () => {
  const calls = [...app.matchAll(/^.*toDoor\(.*$/gm)].map((m) => m[0]).filter((l) => !l.includes('function toDoor'));
  assert.equal(calls.length, 3, calls.join('\n'));
  for (const line of calls) assert.match(line, /BASE/, line);
});

test('signed out on a shell page: the Sign in link, Sign in again and the fallback all go to /login', () => {
  assert.match(
    app,
    /if \(BASE && !currentMember && \[DOOR, '\/'\]\.includes\(a\.getAttribute\('href'\)\) && toDoor\(\)\) return;/,
  );
  assert.match(app, /onclick: \(\) => \(BASE && toDoor\(here\)\) \|\| \(pendingPath\.put\(here\), navigate\('\/'\)\)/);
  const route = body('routeTo');
  const fall = route.indexOf('if (BASE && path !== DOOR && toDoor()) return;');
  assert.ok(fall > 0, 'the fallback leaves for /login');
  assert.ok(fall < route.indexOf('return (await outMod()).welcome();', fall), 'before welcome() would draw sign-in in place');
  // Off one site, the old way stays: the page kept, "/" in the address bar, welcome() drawn.
  assert.match(route, /if \(!replayed\) pendingPath\.put\(path \+ location\.search\);/);
});

test('/login?to= never loops: on /login or /login/link the shell never leaves for the door (Forge)', () => {
  // The function itself, run against a stand-in location.
  const src = body('toDoor').replace(/^function toDoor/, 'return function toDoor') + '\n}';
  const run = (pathname, search = '') => {
    const assigned = [];
    const location = { pathname, search, assign: (u) => assigned.push(u) };
    const left = new Function('location', 'safePath', 'DOOR', src)(location, safePath, '/login')();
    return { left, assigned };
  };
  for (const [p, q] of [
    ['/login', ''],
    ['/login', '?to=/clubs'],
    ['/login/link', ''],
    ['/login/', ''],
  ])
    assert.deepEqual(run(p, q), { left: false, assigned: [] }, p + q);
  assert.deepEqual(run('/clubs'), { left: true, assigned: ['/login?to=%2Fclubs'] });
  assert.deepEqual(run('/me/books', '?view=covers'), { left: true, assigned: ['/login?to=%2Fme%2Fbooks%3Fview%3Dcovers'] });
  assert.deepEqual(run('/'), { left: true, assigned: ['/login'] });
  // Each caller falls back to the shell's own way in when toDoor stays (false), so nothing goes blank.
  assert.match(app, /if \(BASE && path !== DOOR && toDoor\(\)\) return;[\s\S]*?return welcome\(\);/);
});

test('first-five F5: on stoareads.com with no stoa_state hint, readMe does not ask /api/me (no 401 in a new reader console)', () => {
  const read = body('readMe');
  const guard = read.indexOf(
    'if (STATE_HINTED && !/(?:^|;\\s*)stoa_state=in(?:;|$)/.test(document.cookie)) return (setPageClub(null), null);',
  );
  assert.ok(guard >= 0, 'the guard is there, behind STATE_HINTED (stoareads.com, and a club address since U13)');
  assert.ok(guard < read.indexOf("api('GET', '/api/me')"), 'and it comes before the probe');
  // The same hint every .com sign-in sets (src/api.js withSiteState), read the same way.
  const hint = /(?:^|;\s*)stoa_state=in(?:;|$)/;
  assert.ok(hint.test('stoa_one_on=1; stoa_state=in'));
  assert.ok(hint.test('stoa_state=in'));
  assert.ok(!hint.test('stoa_one_on=1'));
  assert.ok(!hint.test('stoa_state='));
  assert.ok(!hint.test('xstoa_state=in'));
});
