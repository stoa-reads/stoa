import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Speed follow-ups (Vera, #387): with pages loading on first open, a module can arrive after the reader has moved on.
// Only the latest route draws, a page being left shows no error, and the pages most opened next load while idle.
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('a loader that resolves after another route began throws STALE, and routeTo drops it quietly', () => {
  assert.match(app, /async function route\(\) \{\s*const token = \(routeToken \+= 1\);/);
  const once = app.slice(app.indexOf('const once = (load) =>'), app.indexOf("window.addEventListener('unhandledrejection'"));
  assert.match(once, /const token = routeToken;/);
  assert.match(once, /if \(token !== routeToken\) throw STALE;/);
  assert.match(app, /window\.addEventListener\('unhandledrejection', \(e\) => e\.reason === STALE && e\.preventDefault\(\)\);/);
  assert.match(app, /\} catch \(e\) \{\s*if \(e === STALE \|\| leaving\) return;/);
});

test('the same logic, run: a double tap or a second tab while the first loads draws only the last', async () => {
  // The loader and route counter, lifted as written in app.js and run here with a slow module.
  const src = app.slice(app.indexOf('const STALE = '), app.indexOf("window.addEventListener('unhandledrejection'"));
  const make = new Function(`${src}; return { once, STALE, bump: () => (routeToken += 1) };`);
  const { once, STALE, bump } = make();
  let release;
  const slow = once(() => new Promise((r) => (release = r)));
  bump(); // first tap
  const first = slow();
  bump(); // second tap, same page, while the module is still on its way
  const second = slow();
  release({ page: 'settings' });
  await assert.rejects(first, (e) => e === STALE);
  assert.deepEqual(await second, { page: 'settings' });
  // Not moved on: it resolves, and the module is kept for next time.
  assert.deepEqual(await slow(), { page: 'settings' });
});

test('a second tap on the page on its way is not started again; an older page drawn last hands back to the newer', () => {
  assert.match(app, /if \(routingTo && path\.split\('#'\)\[0\] === routingTo\) return;/);
  assert.match(app, /routingTo = address \+ location\.search;/);
  assert.match(app, /function render\(\.\.\.children\) \{\s*renders \+= 1;/);
  const route = app.slice(app.indexOf('async function route()'), app.indexOf('let routedAs = null;'));
  assert.match(
    route,
    /if \(token === routeToken\) \{\s*setTitle\(path, routedAs\);\s*(?:\/\/[^\n]*\n\s*)*if \(routedAs\?\.club\) warmClub\(\);\s*routingTo = null;\s*settledRenders = renders;\s*settledToken = token;\s*\} else if \(renders > settledRenders && routeToken === settledToken\) \{\s*(\/\/[^\n]*\n\s*)?moved = true;\s*window\.scrollTo\(0, 0\);\s*route\(\);/,
  );
});

test('leaving the shell marks the page as leaving: full-page links, the shell sending you on, signing out', () => {
  assert.match(app, /window\.addEventListener\('pagehide', \(\) => \(leaving = true\)\);/);
  assert.match(app, /window\.addEventListener\('pageshow', \(\) => \(leaving = false\)\);/);
  assert.match(app, /if \(!a \|\| a\.hasAttribute\('data-link'\) \|\| a\.target \|\| a\.hasAttribute\('download'\)\) return;/);
  assert.match(app, /leave\(\);\s*location\.assign\(to\.pathname \+ to\.search \+ to\.hash\);/);
  assert.match(app, /leave\(\);\s*f\.submit\(\);/);
});

test('Discover and My books load while the browser is idle after the first page, except on Save-Data', () => {
  const start = app.slice(app.indexOf('async function start()'));
  assert.ok(start.indexOf('await route();') < start.indexOf('requestIdleCallback'), 'after the first page');
  assert.match(start, /if \(!navigator\.connection\?\.saveData\) \{/);
  assert.match(
    start,
    /idle\(\(\) => Promise\.all\(\[discoverMod\(\), readingMod\(\)\]\)\.catch\(\(\) => \{\}\), \{ timeout: 4000 \}\);/,
  );
});

test('the error view waits 300 ms and is dropped if the page is going away (WebKit reload, typed address)', () => {
  assert.match(
    app,
    /console\.error\(e\);\s*(\/\/[^\n]*\n\s*)*await new Promise\(\(r\) => setTimeout\(r, 300\)\);\s*if \(leaving \|\| token !== routeToken\) return;\s*(\/\/[^\n]*\n\s*)*document\.querySelector\('\.club-nav-hold'\)\?\.remove\(\);\s*(\/\/[^\n]*\n\s*)*const why = [^\n]*\n\s*render\(\s*h\(\s*'section',\s*\{ class: 'narrow' \},\s*h\('h1', \{\}, 'Something went wrong'\)/,
  );
});

test('routeTo keeps the token it started with, so a late error never lands on a newer page (Forge, #394)', () => {
  assert.match(app, /async function routeTo\(path, replayed = false, wantClub = null\) \{\s*const token = routeToken;/);
});

test('dev:auth prints the sign-in link on the site, where the shell signs in, and no session/start line', () => {
  const dev = readFileSync(new URL('../scripts/dev-auth.js', import.meta.url), 'utf8');
  assert.match(dev, /Sign in {9}\$\{SITE_URL\}\/login#\$\{loginToken\}/);
  assert.doesNotMatch(dev, /session\/start/);
});

test('a page that fails says what happened once and offers one next step (Juno, #735)', () => {
  assert.match(app, /const why = e\.message === 'Something went wrong' \? 'This page didn’t load\.' : e\.message;/);
  assert.match(
    app,
    /h\('p', \{ class: 'lede' \}, why\),\s*h\('button', \{ type: 'button', onclick: \(\) => location\.reload\(\) \}, 'Try again'\)/,
  );
});
