// One site, step 1, the .com half (sprint-4/ONE-SITE-PLAN.md): the path table, the canary cookie, forwarding for
// classes B to E, and "off" answering exactly as the static site did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { allowed, TASTE_FIELDS } from '../worker/site.js';
import { GALLERY_SITE } from './mode.mjs';
import { pathClass, oneSiteFlag, inOneSite, ONE_SITE_HEADER, ONE_SITE_MARK, APP_CLUBS, CLUB_NOT_FOUND_HEADER } from '../worker/one-site.js';
import { APP_CLUBS as BUILD_APP_CLUBS } from '../scripts/catalog-redirects.mjs';

const SITE = 'https://stoareads.com';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function env(flag, { appStatus = 200, assets = 404, appHeaders = {} } = {}) {
  const calls = [];
  return {
    calls,
    ...(flag !== undefined && { ONE_SITE: flag }),
    ASSETS: {
      fetch: async (req) => {
        const u = new URL(req.url ?? req);
        calls.push(['assets', u.pathname]);
        return new Response(`<p>${u.pathname}</p>`, { status: u.pathname === '/404' ? 404 : assets, headers: { 'content-type': 'text/html' } });
      },
    },
    APP: {
      fetch: async (req) => {
        const u = new URL(req.url);
        calls.push(['app', req.method, u.pathname, req.headers.get(ONE_SITE_HEADER), req.headers.get('cf-connecting-ip'), req.headers.get('cookie')]);
        const body = u.pathname === '/api/me/taste' ? JSON.stringify({ more: ['history'], learned: ['x'] }) : '<!doctype html><p>shell</p>';
        return new Response(body, {
          status: appStatus,
          headers: { 'content-type': u.pathname.startsWith('/api/') ? 'application/json' : 'text/html', 'content-security-policy': "default-src 'self'", 'cache-control': 'private, no-store', ...appHeaders },
        });
      },
    },
  };
}
const get = (p, headers = {}, init = {}) => new Request(`${SITE}${p}`, { headers, ...init });
const B = ['/login', '/login/link', '/signup', '/join', '/join/abc', '/recover', '/reset-password', '/confirm-email', '/auth', '/help', '/save', '/save/x', '/read/x', '/finished/x', '/unsubscribe/t', '/unsubscribe', '/settings', '/settings/club', '/welcome', '/welcome/2', '/me/edit', '/me/import', '/me/shelf/abc123', '/@seph', '/explore', '/explore/x', '/for-you'];
const A = ['/', '/me', '/me/books', '/me/shelf', '/me/books/abc123', '/me/shelf/x/y', '/taste', '/start', '/discover', '/society', '/book/x', '/books/history', '/subject/history', '/search', '/about', '/read-it.js', '/session', '/clubsx', '/_apps', '/@/x', '/login/x', '/me/edit/x', '/me/books/x/y', '/for-you/x', '/for-youx', '/clubx'];

test('the path table: every address has one owner', () => {
  for (const p of B) assert.equal(pathClass(p), 'B', p);
  for (const p of ['/clubs', '/clubs/', '/clubs/abcdefghij', '/clubs/abcdefghij/shelf', '/clubs/new', '/club', '/club/', '/club/shelf']) assert.equal(pathClass(p), 'C', p); // /club: UX-01
  for (const p of ['/_app/app.js', '/_app/x/y.css']) assert.equal(pathClass(p), 'D', p);
  for (const p of ['/api/me', '/api/clubs/x']) assert.equal(pathClass(p), 'E', p);
  for (const p of A) assert.equal(pathClass(p), null, p);
});

test('every class B to D address the Worker claims is in wrangler.toml run_worker_first, and nothing of the site’s own', () => {
  const toml = read('wrangler.toml');
  const list = JSON.parse(/^run_worker_first = (\[.*\])$/m.exec(toml)[1]);
  const covered = (p) => list.some((x) => (x.endsWith('*') ? p.startsWith(x.slice(0, -1)) : p === x));
  for (const p of [...B, '/clubs', '/clubs/abcdefghij', '/club', '/club/shelf', '/_app/app.js', '/_one']) assert.ok(covered(p), p);
  // /start and /sign-in: the light sign-in page's own addresses (light-sign-in.test.mjs).
  for (const p of ['/start', '/sign-in']) assert.ok(covered(p), p);
  // /me/books is only its 301 to /me/shelf now (my-shelf.test.mjs), so the Worker takes it.
  // A bare /me is its 301 to /me/shelf too (dead-ends walk, Nov 14).
  assert.ok(covered('/me'));
  // /me/shelf is the site's own page, but the Worker marks its slot while SHELF3 is on (shelf v3); off, it passes it as is.
  assert.ok(covered('/me/shelf'));
  // /discover is the site's own page; the Worker only swaps in the UTC day's Today's book fan (Juno, Nov 15).
  assert.ok(covered('/discover'));
  // /book/* runs the Worker for the catalog's redirects only (worker/book-rules.js, Forge 20:18 UTC Nov 22): pages pass as is.
  assert.ok(covered('/book/x'));
  for (const p of ['/taste', '/read-it.js']) assert.ok(!covered(p), p);
  assert.match(toml, /^\[vars\]\nONE_SITE = "on"$/m);
});

test('the flag: off unless canary or on; canary only with stoa_one=1', () => {
  for (const v of [undefined, '', 'off', 'yes', 'ON '.repeat(2)]) assert.equal(oneSiteFlag({ ONE_SITE: v }), 'off', String(v));
  assert.equal(oneSiteFlag({ ONE_SITE: ' Canary ' }), 'canary');
  assert.equal(inOneSite(get('/login'), { ONE_SITE: 'off' }), false);
  assert.equal(inOneSite(get('/login', { cookie: 'stoa_one=1' }), { ONE_SITE: 'off' }), false);
  assert.equal(inOneSite(get('/login'), { ONE_SITE: 'canary' }), false);
  assert.equal(inOneSite(get('/login', { cookie: 'a=b; stoa_one=1' }), { ONE_SITE: 'canary' }), true);
  assert.equal(inOneSite(get('/login', { cookie: 'stoa_one=0' }), { ONE_SITE: 'canary' }), false);
  assert.equal(inOneSite(get('/login'), { ONE_SITE: 'on' }), true);
});

test('off (the default): the app’s pages and files answer the site’s 404, club pages their 302, nothing reaches the app', async () => {
  for (const flag of [undefined, 'off']) {
    for (const cookie of ['', 'stoa_one=1']) {
      const e = env(flag);
      for (const p of [...B, '/_app/app.js']) {
        const r = await worker.fetch(get(p, cookie ? { cookie } : {}), e);
        assert.equal(r.status, 404, p);
        assert.equal(r.headers.get('x-frame-options'), 'DENY', `${p} carries the site's headers`);
      }
      for (const p of ['/clubs', '/clubs/abcdefghij/shelf', '/club']) {
        const r = await worker.fetch(get(p, cookie ? { cookie } : {}), e);
        assert.equal(r.status, 302, p); // never a 301: browsers keep those for good
        assert.equal(r.headers.get('location'), APP_CLUBS, p);
      }
      assert.ok(!e.calls.some((c) => c[0] === 'app'), 'nothing went to the app');
      // /_one is a plain 404 while the flag isn't canary.
      const one = await worker.fetch(get('/_one?in=1'), e);
      assert.equal(one.status, 404);
      assert.equal(one.headers.get('set-cookie'), null);
    }
  }
  assert.equal(APP_CLUBS, BUILD_APP_CLUBS, 'the same address as site/_redirects');
  // The Gallery build's own rule says the same (the old site, built with the gallery off, has none for /clubs/*).
  const rules = read('site/_redirects');
  if (/^\/clubs\/\* /m.test(rules)) assert.match(rules, new RegExp(`^/clubs/\\* ${APP_CLUBS.replace(/[/.]/g, '\\$&')} 302$`, 'm'));
  if (/^\/clubs https:/m.test(rules)) assert.match(rules, new RegExp(`^/clubs ${APP_CLUBS.replace(/[/.]/g, '\\$&')} 302$`, 'm'));
  assert.doesNotMatch(rules, /^\/clubs\S* https:\/\/stoareads\.app\S* 301$/m, 'no club page has a 301 to the app');
});

test('off: the API keeps its short list and the taste trimming, and a visitor’s one-site header never reaches the app', async () => {
  const e = env('off');
  const no = await worker.fetch(get('/api/clubs', { [ONE_SITE_HEADER]: '1' }), e);
  assert.equal(no.status, 404);
  const r = await worker.fetch(get('/api/me/taste', { [ONE_SITE_HEADER]: '1', cookie: 'stoa_session=s', 'cf-connecting-ip': '203.0.113.9' }), e);
  assert.deepEqual(Object.keys(await r.json()), ['more']);
  assert.ok(TASTE_FIELDS.includes('more'));
  assert.deepEqual(e.calls, [['app', 'GET', '/api/me/taste', null, '203.0.113.9', 'stoa_session=s']]);
  assert.ok(!allowed('GET', '/api/clubs'));
});

test('canary: /_one?in=1 sets a host-only, Secure, HttpOnly, Lax cookie and ?out=1 clears it', async () => {
  const e = env('canary');
  const r = await worker.fetch(get('/_one?in=1'), e);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'https://stoareads.app/_one?in=1', 'on stoareads.com, through the app’s /_one');
  // The HttpOnly routing cookie, then its readable mirror for the page (session-state.js), the same week (Forge).
  assert.equal(r.headers.get('set-cookie'), 'stoa_one=1; Path=/; Max-Age=604800; Secure; HttpOnly; SameSite=Lax, stoa_one_on=1; Path=/; Max-Age=604800; Secure; SameSite=Lax');
  assert.doesNotMatch(r.headers.get('set-cookie'), /Domain=/i);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  const out = await worker.fetch(get('/_one?out=1'), e);
  assert.equal(out.headers.get('set-cookie'), 'stoa_one=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax, stoa_one_off=1; Path=/; Max-Age=60; Secure; SameSite=Lax, stoa_one_on=; Path=/; Max-Age=0; Secure; SameSite=Lax');
  assert.equal(r.headers.getSetCookie().length, 2);
  assert.equal((await worker.fetch(get('/_one'), e)).status, 404);
  assert.equal((await worker.fetch(get('/_one?in=1', {}, { method: 'POST' }), e)).status, 404);
});

test('in the mode: classes B to D go to the app with our header, the visitor’s address and cookies; its CSP and caching pass through', async () => {
  for (const [flag, cookie] of [['canary', 'stoa_one=1; stoa_session=s'], ['on', 'stoa_session=s']]) {
    const e = env(flag);
    for (const p of ['/signup', '/clubs/abcdefghij/shelf', '/_app/app.js']) {
      const r = await worker.fetch(get(p, { cookie, 'cf-connecting-ip': '203.0.113.9', [ONE_SITE_HEADER]: 'forged' }), e);
      assert.equal(r.status, 200, p);
      assert.equal(r.headers.get('content-security-policy'), "default-src 'self'", p);
      assert.equal(r.headers.get('cache-control'), 'private, no-store', p);
    }
    assert.deepEqual(e.calls.map((c) => c.slice(0, 6)), ['/signup', '/clubs/abcdefghij/shelf', '/_app/app.js'].map((p) => ['app', 'GET', p, '1', '203.0.113.9', cookie]));
  }
  // Canary without the cookie: as off.
  const e = env('canary');
  assert.equal((await worker.fetch(get('/signup'), e)).status, 404);
  assert.ok(!e.calls.some((c) => c[0] === 'app'));
});

test('in the mode: the app’s 404 is the site’s address, so the site answers it (and club pages keep their 302 to the app)', async () => {
  const e = env('on', { appStatus: 404 });
  // Signed in (signed out, the light sign-in comes first: see the signed-out door below).
  const r = await worker.fetch(get('/settings/nothing', { cookie: 'stoa_session=s' }), e);
  assert.equal(r.status, 404);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  const c = await worker.fetch(get('/clubs/zzz', { cookie: 'stoa_session=s' }), e);
  assert.equal(c.status, 302);
  assert.equal(c.headers.get('location'), APP_CLUBS);
});

test('in the mode: a club’s own "Page not found" is the app’s marked 404, passed on as a 404, never the move to the app (VA2)', async () => {
  const e = env('on', { appStatus: 404, appHeaders: { [CLUB_NOT_FOUND_HEADER]: '1' } });
  const signedIn = { cookie: 'stoa_session=s' };
  for (const p of ['/clubs/AbCdEfGh12/nope', '/clubs/AbCdEfGh12/rankings', '/clubs/AbCdEfGh12/club/settings']) {
    const r = await worker.fetch(get(p, signedIn), e);
    assert.equal(r.status, 404, p);
    assert.equal(r.headers.get('location'), null, p);
    assert.equal(await r.text(), '<!doctype html><p>shell</p>', p);
    assert.equal(r.headers.get(CLUB_NOT_FOUND_HEADER), null, 'the marker goes no further');
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
  }
  assert.equal(e.calls.filter(([w]) => w === 'assets').length, 0, 'the site never answers it');
  const head = await worker.fetch(get('/clubs/AbCdEfGh12/nope', signedIn, { method: 'HEAD' }), e);
  assert.equal(head.status, 404);
  assert.equal(await head.text(), '');
  // Only a club page, and only with the marker: an app 404 anywhere else, or unmarked, is still the site's.
  const page = await worker.fetch(get('/settings/nothing', signedIn), e);
  assert.equal(page.status, 404);
  assert.notEqual(await page.text(), '<!doctype html><p>shell</p>');
  const wrong = env('on', { appStatus: 404, appHeaders: { [CLUB_NOT_FOUND_HEADER]: 'yes' } });
  assert.equal((await worker.fetch(get('/clubs/AbCdEfGh12/nope', signedIn), wrong)).status, 302);
});

test('in the mode: the whole API goes to the app (it refuses by name), untrimmed, and every answer is private, no-store', async () => {
  const e = env('on');
  const club = await worker.fetch(get('/api/clubs/x', { cookie: 'stoa_session=s' }, { method: 'POST', body: '{}' }), e);
  assert.equal(club.status, 200);
  const taste = await worker.fetch(get('/api/me/taste'), e);
  assert.deepEqual(Object.keys(await taste.json()), ['more', 'learned'], 'no trimming: the site is the member’s own app');
  for (const r of [club, taste]) {
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  }
  assert.deepEqual(e.calls.map((c) => [c[1], c[2], c[3]]), [['POST', '/api/clubs/x', '1'], ['GET', '/api/me/taste', '1']]);
});

test('in the mode, nothing that goes to the app is fetched ahead of a tap (prefetch gets 503); off, the site answers as before', async () => {
  const pre = { 'sec-purpose': 'prefetch' };
  const on = env('on');
  for (const p of ['/login', '/clubs', '/_app/app.js', '/api/me']) assert.equal((await worker.fetch(get(p, pre), on)).status, 503, p);
  assert.ok(!on.calls.some((c) => c[0] === 'app'));
  const off = env('off');
  assert.equal((await worker.fetch(get('/login', pre), off)).status, 404);
  assert.equal((await worker.fetch(get('/api/me', pre), off)).status, 503);
});

test('in the mode: a throw or a 5xx from the app is answered by the site, never passed on (Forge on #449)', async () => {
  for (const appStatus of [500, 503]) {
    const e = env('on', { appStatus });
    const r = await worker.fetch(get('/help'), e);
    assert.equal(r.status, 404, String(appStatus));
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal((await worker.fetch(get('/clubs/x'), e)).status, 302);
  }
  const e = env('on');
  e.APP.fetch = async () => {
    throw new Error('binding down');
  };
  assert.equal((await worker.fetch(get('/login'), e)).status, 404);
});

test('off: typed asks reach only the app’s existing /api/picks/ask, POST, with the visitor’s address, cookies, Origin and words', async () => {
  assert.ok(allowed('POST', '/api/picks/ask'));
  for (const m of ['GET', 'PUT', 'DELETE', 'OPTIONS']) assert.ok(!allowed(m, '/api/picks/ask'), m);
  assert.ok(!allowed('POST', '/api/picks'));
  assert.ok(!allowed('POST', '/api/picks/ask/x'));
  const seen = [];
  const e = env('off');
  e.APP.fetch = async (req) => {
    seen.push([req.method, new URL(req.url).pathname, req.headers.get('cf-connecting-ip'), req.headers.get('cookie'), req.headers.get('origin'), req.headers.get(ONE_SITE_HEADER), await req.text()]);
    return new Response('{"picks":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const r = await worker.fetch(
    get('/api/picks/ask', { 'content-type': 'application/json', cookie: 'stoa_session=s', origin: SITE, 'cf-connecting-ip': '203.0.113.9', [ONE_SITE_HEADER]: '1' }, { method: 'POST', body: '{"q":"rome for a long winter"}' }),
    e,
  );
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(seen, [['POST', '/api/picks/ask', '203.0.113.9', 'stoa_session=s', SITE, null, '{"q":"rome for a long winter"}']]);
  assert.equal((await worker.fetch(get('/api/picks/ask'), env('off'))).status, 404);
});

// Sign out on .com once did nothing. Atlas: in the mode the site's Sign in goes to /login here,
// and Sign out reaches the app's logout and clears stoa_state and the session; without the mode, both as today.
const logoutApp = (e, seen) => {
  e.APP.fetch = async (req) => {
    const u = new URL(req.url);
    seen.push([req.method, u.pathname + u.search, req.headers.get(ONE_SITE_HEADER), req.headers.get('cookie')]);
    const headers = new Headers({ 'content-type': 'application/json' });
    if (u.pathname === '/api/logout') for (const c of ['stoa_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0', 'stoa_state=; Path=/; SameSite=Lax; Max-Age=0', 'stoa_seen=; Path=/; SameSite=Lax; Max-Age=0']) headers.append('set-cookie', c);
    if (u.pathname === '/api/session/start') headers.set('location', 'https://stoareads.app/api/session/handoff?state=x');
    return new Response(u.pathname === '/api/logout' ? '{"ok":true}' : null, { status: u.pathname === '/api/logout' ? 200 : 302, headers });
  };
  return e;
};

test('sign out, both modes: POST /api/logout reaches the app with the session cookie and its clearing cookies come back', async () => {
  for (const [flag, cookie, header] of [['off', 'stoa_session=s; stoa_state=in', null], ['canary', 'stoa_one=1; stoa_session=s; stoa_state=in', '1'], ['on', 'stoa_session=s; stoa_state=in', '1']]) {
    const seen = [];
    const r = await worker.fetch(get('/api/logout', { cookie, origin: SITE }, { method: 'POST' }), logoutApp(env(flag), seen));
    assert.equal(r.status, 200, flag);
    assert.deepEqual(seen, [['POST', '/api/logout', header, cookie]], flag);
    const set = r.headers.getSetCookie();
    for (const c of ['stoa_session', 'stoa_state', 'stoa_seen']) assert.ok(set.some((x) => x.startsWith(`${c}=;`) && /Max-Age=0/.test(x)), `${flag} ${c}`);
    assert.equal(r.headers.get('cache-control'), 'private, no-store', flag);
  }
});

test('sign in, in the mode: the site’s Sign in link goes to /login here, back to the page; off, the app’s hand-off as before', async () => {
  const mode = async (flag, p, cookie = flag === 'canary' ? 'stoa_one=1' : '') => {
    const seen = [];
    const r = await worker.fetch(get(p, cookie ? { cookie } : {}), logoutApp(env(flag), seen));
    return { status: r.status, location: r.headers.get('location'), seen, cache: r.headers.get('cache-control') };
  };
  for (const flag of ['canary', 'on']) {
    assert.deepEqual(await mode(flag, '/api/session/start?to=%2Fbook%2Fspqr'), { status: 302, location: '/login?to=%2Fbook%2Fspqr', seen: [], cache: 'private, no-store' }, flag);
    assert.equal((await mode(flag, '/api/session/start?to=%2F')).location, '/login', flag);
    assert.equal((await mode(flag, '/api/session/start')).location, '/login', flag);
    assert.equal((await mode(flag, '/api/session/start?to=%2Fme%2Fbooks%3Fx%3D1')).location, '/login?to=%2Fme%2Fbooks%3Fx%3D1', flag);
    // Never anywhere else.
    for (const bad of ['https://evil.example/', '//evil.example/', '/\\evil.example', 'book', '/a\r\nSet-Cookie:x=1'])
      assert.equal((await mode(flag, `/api/session/start?to=${encodeURIComponent(bad)}`)).location, '/login', `${flag} ${bad}`);
    // A quiet try has nothing to hand off here: straight back to the page, signed out.
    assert.equal((await mode(flag, '/api/session/start?to=%2Fbook%2Fspqr&quiet=1')).location, '/book/spqr', flag);
    assert.equal((await mode(flag, '/api/session/start?to=%2F%2Fevil.example&quiet=1')).location, '/', flag);
  }
  // Canary without the cookie, and off: the app's hand-off answers, exactly as before.
  for (const [flag, cookie] of [['canary', ''], ['off', 'stoa_one=1'], ['off', '']]) {
    const r = await mode(flag, '/api/session/start?to=%2Fbook%2Fspqr', cookie);
    assert.equal(r.location, 'https://stoareads.app/api/session/handoff?state=x', `${flag} ${cookie}`);
    assert.deepEqual(r.seen, [['GET', '/api/session/start?to=%2Fbook%2Fspqr', null, cookie || null]], `${flag} ${cookie}`);
  }
  // A prefetch never starts a sign-in, in the mode or out of it.
  for (const flag of ['canary', 'off']) {
    const r = await worker.fetch(get('/api/session/start?to=%2F', { cookie: 'stoa_one=1', 'sec-purpose': 'prefetch' }), env(flag));
    assert.equal(r.status, 503, flag);
  }
});

test('the Sign out button is bound first, on the document, sends the POST first, signs the page out at once, and reloads the same page within 2.5 s', () => {
  const src = read('site/site.js');
  const bind = src.indexOf("addEventListener('click', async (e) => {");
  assert.ok(bind > 0 && bind < src.indexOf('wireFields(') && bind < src.indexOf('new MutationObserver'), 'before anything that can throw');
  const body = src.slice(bind, src.indexOf('location.reload();', bind));
  assert.match(body, /closest\('\[data-signout\]'\)/);
  assert.match(src, /const LOGOUT_WAIT = 2500;/);
  // "Sign out is slow": the page is signed out before the app is asked, and the call goes on
  // (keepalive) while the page reloads.
  // The POST goes out first, with the session cookie; then the hints go, in the same tick (Forge).
  // Off the mode (the mode's own form is tested below).
  const off = body.slice(body.indexOf('// The app is asked first'));
  const post = off.indexOf("fetch('/api/logout'");
  assert.ok(post > 0 && post < off.indexOf('stoa_seen=; Path=/; SameSite=Lax; Max-Age=0') && post < off.indexOf('signOutHere();'), 'the POST before the hints');
  assert.ok(off.indexOf('signOutHere();') < off.indexOf('await '), 'signed out here before any wait');
  // The same page reloads: never a move to another address (Forge).
  assert.match(src.slice(bind, src.indexOf('});', src.indexOf('location.reload();', bind)) + 3), /location\.reload\(\);\n\}\);$/);
  assert.doesNotMatch(body, /location\.(href|assign|replace)/);
  assert.match(body, /fetch\('\/api\/logout', \{ method: 'POST', credentials: 'same-origin', keepalive: true \}\)/);
  assert.match(body, /Promise\.race\(\[out, new Promise\(\(done\) => setTimeout\(done, LOGOUT_WAIT\)\)\]\)/);
  assert.doesNotMatch(src, /\$\$\('\[data-signout\]'\)/, 'no per-button binding left');
});

// Forge, sprint-4/ONE-SITE-LAG.md: in the mode the app's default theme keeps its own public caching; nothing else does.
test('in the mode: the default /api/brand.css keeps the app’s public caching; a club’s theme and any cookie stay private', async () => {
  const theme = (e, { cache = 'public, max-age=3600', cookie = null, status = 200 } = {}) => {
    e.APP.fetch = async () => {
      const headers = new Headers({ 'content-type': 'text/css', 'cache-control': cache });
      if (cookie) headers.append('set-cookie', cookie);
      return new Response(status === 304 ? null : ':root{}', { status, headers });
    };
    return e;
  };
  const cc = async (p, opts, init) => (await worker.fetch(get(p, { cookie: 'stoa_one=1' }, init), theme(env('canary'), opts))).headers.get('cache-control');
  assert.equal(await cc('/api/brand.css'), 'public, max-age=3600');
  assert.equal(await cc('/api/brand.css', {}, { method: 'HEAD' }), 'public, max-age=3600');
  assert.equal(await cc('/api/brand.css', { status: 304 }), 'public, max-age=3600');
  for (const [p, opts, init] of [
    ['/api/brand.css?scope=club', {}],
    ['/api/brand.css?', {}],
    ['/api/brand.css?x=1', {}],
    ['/api/brand.css', { cookie: 'stoa_session=; Path=/; Max-Age=0' }],
    ['/api/brand.css', { cache: 'private, max-age=60' }],
    ['/api/brand.css', { cache: 'no-store' }],
    ['/api/brand.css', { cache: 'max-age=3600, publicly' }],
    ['/api/brand.css', { status: 500 }],
    ['/api/brand.css', {}, { method: 'POST' }],
    ['/api/brand.cssx', {}],
    ['/api/me', {}],
  ])
    assert.equal(await cc(p, opts, init), 'private, no-store', `${init?.method || 'GET'} ${p} ${JSON.stringify(opts)}`);
  // Off the mode, /api/brand.css is not on the site's short list at all.
  const off = await worker.fetch(get('/api/brand.css'), theme(env('off')));
  assert.equal(off.status, 404);
});

test('signed in and in the mode, Clubs leads the header and the phone menu (after My Shelf or Sign in, Juno Nov 29), as in the app; never outside the mode (Juno); signed out, Clubs is Find a club (/explore, Juno P1 #1)', async () => {
  const home = read('site/index.html');
  // The rollback build (gallery off) keeps the first site's header, which has no Clubs.
  // The wide nav runs in the bottom bar's order, Discover, Browse, Clubs (Juno, Dec 9 audit).
  if (GALLERY_SITE) assert.match(home, /<nav class="hd-nav" aria-label="Main"><span class="hd-dm"><a href="\/discover">Discover<\/a>[\s\S]*?<a href="\/browse">Browse<\/a><a href="\/explore" data-signed-out-only>Clubs<\/a><span class="hd-dm hd-cm" data-signed-in-only><a href="\/clubs">Clubs<\/a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="cm" aria-label="Your clubs" data-one-only>[\s\S]*?<\/button><div class="dm cm" id="cm" hidden><\/div><\/span>/);
  if (GALLERY_SITE) assert.match(home, /<nav class="pm-nav" aria-label="Menu">\n          <a class="pm-a" href="\/me\/shelf" data-signed-in-only>My Shelf<\/a>\n          <a class="pm-a" href="[^"]*" data-session-signin data-signed-out-only>Sign in<\/a>\n          <div class="pm-cl" data-signed-in-only><a class="pm-a" href="\/clubs">Clubs<\/a><button class="pm-cb" type="button" aria-expanded="false" aria-controls="pmc" aria-label="Your clubs" data-one-only><\/button><\/div><div class="pm-cm cm" id="pmc" hidden><\/div>\n          <a class="pm-a" href="\/explore" data-signed-out-only>Clubs<\/a>\n          <a class="pm-a" href="\/discover"(?: aria-current="page")?>Discover<\/a>/);
  for (const css of ['site/css/reading-room.css', 'site/css/shell.css']) assert.match(read(css), /:root:not\(\[data-one\]\) \[data-one-only\]\{display:none !important\}/, css);
  assert.match(read('site/css/menu.css'), /@media \(min-width:900px\)\{\.hd-nav\{display:flex;align-items:center;flex:none;column-gap:28px;white-space:nowrap\}\}/);
  // The mode marks every /api answer; outside it, none.
  const on = await worker.fetch(get('/api/me'), env('on'));
  assert.equal(on.headers.get(ONE_SITE_MARK), '1');
  const off = await worker.fetch(get('/api/me'), env('off'));
  assert.equal(off.headers.get(ONE_SITE_MARK), null);
  // Even if the app's answer carried it, outside the mode the Worker drops it (Forge).
  const marked = env('off');
  const appFetch = marked.APP.fetch;
  marked.APP.fetch = async (req) => { const r = await appFetch(req); const h = new Headers(r.headers); h.set(ONE_SITE_MARK, '1'); return new Response(r.body, { status: r.status, headers: h }); };
  assert.equal((await worker.fetch(get('/api/me'), marked)).headers.get(ONE_SITE_MARK), null);
  // Leaving the canary forgets the page's note of the mode before the home draws, so Clubs doesn't linger a load.
  assert.match(read('site/session-state.js'), /if \(has\('stoa_one_off'\)\) \{\n    try \{\n      localStorage\.removeItem\('stoa\.one'\);/);
  // Drawn only before paint, from what the last answer said: never inserted mid-load, so nothing shifts.
  assert.match(read('site/session-state.js'), /if \(localStorage\.getItem\('stoa\.one'\) === '1' \|\| has\('stoa_one_on', '1'\)\) document\.documentElement\.setAttribute\('data-one', ''\);/);
  const js = read('site/site.js');
  assert.match(js, /const one = res\.headers\.get\('x-stoa-one'\) === '1';\n      try \{\n        if \(one\) localStorage\.setItem\('stoa\.one', '1'\);\n        else localStorage\.removeItem\('stoa\.one'\);/);
  // Mid-load only where the header has no nav (under 900 px, its own breakpoint): Clubs is then only in the closed
  // menu, so nothing shifts, and the first page after signing in has it.
  // Since 02:10 Nov 13 (Atlas): at every width, with Clubs, in one change (see the club test below).
  for (const css of ['site/css/reading-room.css', 'site/css/shell.css']) assert.match(read(css), /@media \(max-width:899px\)\{\n  \.hd-nav,/, css);
  assert.doesNotMatch(js, /setAttribute\('data-one'/);
  assert.equal(pathClass('/clubs'), 'C');
});

test('in the mode, a signed-out visit to an app page goes to the light sign-in, not the app shell (Forge)', async () => {
  for (const [flag, base] of [['canary', 'stoa_one=1'], ['on', '']]) {
    const e = env(flag);
    const go = (p, more = '', init = {}) => worker.fetch(get(p, { cookie: [base, more].filter(Boolean).join('; ') }, init), e);
    // Signed out: a club page and the app's own pages, with the way back.
    for (const [p, to] of [['/clubs/new', '/login?to=%2Fclubs%2Fnew'], ['/clubs/abcdefghij/shelf?x=1', '/login?to=%2Fclubs%2Fabcdefghij%2Fshelf%3Fx%3D1'], ['/settings', '/login?to=%2Fsettings'], ['/for-you', '/login?to=%2Ffor-you'], ['/signup', '/start'], ['/clubs/join', '/login?to=%2Fclubs%2Fjoin']]) {
      const r = await go(p);
      assert.equal(r.status, 302, `${flag} ${p}`);
      assert.equal(r.headers.get('location'), to, `${flag} ${p}`);
      assert.equal(r.headers.get('cache-control'), 'private, no-store');
    }
    assert.equal((await go('/clubs', '', { method: 'HEAD' })).status, 302);
    // Want to read / I've read it from a browser that never signed in here: the sign-up that says what it's for
    // (first-five loop F1); a browser that has (stoa_seen) gets Sign in, as before. ?to= kept either way.
    for (const [p, to] of [['/save/walden?from=%2Fbook%2Fwalden', '/start?to=%2Fsave%2Fwalden%3Ffrom%3D%252Fbook%252Fwalden'], ['/finished/walden', '/start?to=%2Ffinished%2Fwalden']]) {
      assert.equal((await go(p)).headers.get('location'), to, `${flag} ${p}`);
      assert.equal((await go(p, 'stoa_seen=1')).headers.get('location'), to.replace('/start?', '/login?'), `${flag} ${p} seen`);
    }
    assert.equal((await go('/read/walden')).headers.get('location'), '/login?to=%2Fread%2Fwalden', 'read with a club keeps Sign in');
    // The book page's own link has a bare "/" in its query; the way back re-encodes it, so sign-in's safePath keeps it
    // and the book is saved after sign-up or sign-in, not dropped for Home.
    const raw = (await go('/save/walden?from=/book/walden')).headers.get('location');
    assert.equal(raw, '/start?to=%2Fsave%2Fwalden%3Ffrom%3D%252Fbook%252Fwalden', flag);
    const { targetOf } = await import('../scripts/sign-in/client.mjs');
    assert.equal(targetOf(new URL(raw, 'https://x').search), '/save/walden?from=%2Fbook%2Fwalden', 'safePath keeps it');
    assert.equal((await go('/clubs/abcdefghij/shelf?x=1&y=a%20b')).headers.get('location'), '/login?to=%2Fclubs%2Fabcdefghij%2Fshelf%3Fx%3D1%26y%3Da%2520b', 'other queries survive as they were');
    // /clubs alone, signed out, is the public clubs, not sign-in (UX-AUDIT-2 R3-7: Clubs went to sign-in and back).
    for (const p of ['/clubs', '/clubs/', '/clubs?joined']) {
      const r = await go(p);
      assert.equal(r.status, 302, `${flag} ${p}`);
      assert.equal(r.headers.get('location'), '/explore', `${flag} ${p}`);
    }
    assert.equal((await go('/clubs', 'stoa_session=s')).status, 200, 'signed in, /clubs is still the app');
    // /explore/ with a slash is /explore, signed in or out, with its query; /explore itself is the app's public page.
    for (const more of ['stoa_session=s', '']) {
      for (const [p, to] of [['/explore/', '/explore'], ['/explore//', '/explore'], ['/explore/?q=stoic', '/explore?q=stoic']]) {
        const r = await go(p, more);
        assert.equal(r.status, 301, `${flag} ${p} ${more}`);
        assert.equal(r.headers.get('location'), to, `${flag} ${p} ${more}`);
      }
      assert.equal((await go('/explore', more)).status, 200, `${flag} /explore ${more}`);
    }
    // Signed in: the app's shell, as before.
    const inside = await go('/clubs/abcdefghij/shelf', 'stoa_session=s');
    assert.equal(inside.status, 200);
    assert.equal(inside.headers.get('content-security-policy'), "default-src 'self'");
    // The shell's old /club (Start the club landed there) goes to /clubs, signed in or out, never to stoareads.app
    // (UX-01; Vera on #504: the app answers /clubs here, not /club).
    for (const more of ['stoa_session=s', '']) for (const p of ['/club', '/club/', '/club/about']) {
      const r = await go(p, more);
      assert.equal(r.status, 302, `${flag} ${p} ${more}`);
      assert.equal(r.headers.get('location'), '/clubs', `${flag} ${p} ${more}`);
      assert.equal(r.headers.get('cache-control'), 'private, no-store');
    }
    // An address that names a club keeps its id (and the rest of its path and query), so sign-in lands in that club.
    for (const more of ['stoa_session=s', '']) for (const [p, to] of [['/club/abcdefghij', '/clubs/abcdefghij'], ['/club/abcdefghij/', '/clubs/abcdefghij'], ['/club/abcdefghij/shelf?x=1', '/clubs/abcdefghij/shelf?x=1'], ['/club/abcdefghij/gatherings/g1', '/clubs/abcdefghij/gatherings/g1'], ['/club/settings', '/clubs'], ['/club/abcdefghijk', '/clubs'], ['/club/abcdefghij//evil.example', '/clubs']]) {
      const r = await go(p, more);
      assert.equal(r.status, 302, `${flag} ${p} ${more}`);
      assert.equal(r.headers.get('location'), to, `${flag} ${p} ${more}`);
    }
    assert.ok(!e.calls.some((c) => c[0] === 'app' && String(c[2]).startsWith('/club') && !String(c[2]).startsWith('/clubs')), 'the app is never asked for /club');
    // The steps that land from an email or Google, unsubscribe, invites and the public pages still open signed out.
    for (const p of ['/login/link', '/auth', '/confirm-email', '/recover', '/reset-password', '/unsubscribe/t0k', '/unsubscribe', '/join', '/join/abc', '/help', '/@reader', '/explore', '/explore/x']) {
      assert.equal((await go(p)).status, 200, `${flag} ${p}`);
    }
    // The app's files are never redirected.
    assert.equal((await go('/_app/app.js')).status, 200);
  }
  // Off mode: unchanged. Club pages keep their 302 to the app; other app pages are the site's own answer.
  const off = env('off');
  const c = await worker.fetch(get('/clubs'), off);
  assert.equal(c.status, 302);
  assert.equal(c.headers.get('location'), APP_CLUBS);
  assert.equal((await worker.fetch(get('/settings'), off)).headers.get('location'), null);
  assert.ok(!off.calls.some((x) => x[0] === 'app'));
  // Canary flag on but this browser not in it: unchanged too.
  const outside = await worker.fetch(get('/clubs'), env('canary'));
  assert.equal(outside.headers.get('location'), APP_CLUBS);
});

// A phone kept landing on stoareads.app (Forge's plan B, Nov 13): with the readable mirror set, the page keeps the
// app's links on this site; without it, session-state.js touches nothing and adds no listener.
import vm from 'node:vm';
function pageWith(cookie) {
  const listeners = [];
  const meta = { attrs: { content: 'https://stoareads.app' }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } };
  const link = (href) => ({ attrs: { href }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, closest() { return this; } });
  const links = [link('https://stoareads.app/save/meditations?from=/'), link('https://stoareads.app'), link('https://stoareads.app.example/x'), link('mailto:hello@stoareads.app'), link('/book/x/')];
  const document = {
    cookie,
    documentElement: { setAttribute() {} },
    querySelector: (s) => (s === 'meta[name="stoa-app"]' ? meta : null),
    querySelectorAll: (s) => (s === 'a[href^="https://stoareads.app"]' ? links.filter((a) => a.attrs.href.startsWith('https://stoareads.app')) : []),
    addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
  };
  const localStorage = { getItem: () => null, removeItem() {}, setItem() {} };
  vm.runInNewContext(read('site/session-state.js'), { document, localStorage, location: { pathname: '/', search: '', replace() {} } });
  return { listeners, meta, links, link };
}

test('one-site mirror on: the meta empties, a sweep and a tap keep stoareads.app links on this site, other hosts untouched', () => {
  const p = pageWith('stoa_one_on=1');
  assert.equal(p.meta.attrs.content, '');
  const on = (t) => p.listeners.filter((l) => l.type === t);
  assert.equal(on('click').length, 1);
  assert.equal(on('click')[0].capture, true, 'capture phase: before the browser follows the link');
  assert.equal(on('auxclick').length, 1);
  on('DOMContentLoaded')[0].fn();
  assert.deepEqual(p.links.map((a) => a.attrs.href), ['/save/meditations?from=/', '/', 'https://stoareads.app.example/x', 'mailto:hello@stoareads.app', '/book/x/']);
  // A link drawn later is rewritten the moment it is tapped.
  const late = p.link('https://stoareads.app/finished/spqr?from=/browse');
  on('click')[0].fn({ target: late });
  assert.equal(late.attrs.href, '/finished/spqr?from=/browse');
  assert.equal(on('stoa:rows').length, 1, 'again after search draws rows');
});

test('one-site mirror off: session-state.js leaves the meta and every link alone and adds no listener', () => {
  for (const cookie of ['', 'stoa_one=1', 'stoa_one_on=0', 'xstoa_one_on=1']) {
    const p = pageWith(cookie);
    assert.equal(p.meta.attrs.content, 'https://stoareads.app', cookie);
    assert.equal(p.listeners.length, 0, cookie);
    assert.equal(p.links[0].attrs.href, 'https://stoareads.app/save/meditations?from=/', cookie);
  }
});

test('the app address the page modules read: ?? so an empty meta (the mode) means this site, never a fall back to .app', () => {
  for (const f of ['site/my-books.js', 'site/rate-nudge.js']) {
    const js = read(f);
    assert.match(js, /querySelector\('meta\[name="stoa-app"\]'\)\?\.content \?\? 'https:\/\/stoareads\.app'/, f);
    assert.doesNotMatch(js, /const APP = 'https:\/\/stoareads\.app';/, f);
  }
  assert.match(read('site/status.js'), /a\[href\*="stoareads\.app\/save\/"\], a\[href\^="\/save\/"\]/);
  // Want to read, I've read it and Read with a club that JS draws link this site's own paths, whatever the meta says (F7).
  for (const f of ['site/keep.js', 'site/search.js']) {
    const js = read(f);
    assert.doesNotMatch(js, /\$\{(APP|app)\}\/(save|finished|read)\//, f);
    assert.match(js, /`\/save\/\$\{encodeURIComponent\(b\.id\)\}|href="\/save\/\$\{encodeURIComponent\(b\.id\)\}/, f);
  }
  assert.doesNotMatch(read('site/status.js'), /\$\{(APP|app)\}\/(save|finished|read)\//);
  assert.match(read('site/read-it.js'), /const FINISHED = 'a\[href\*="stoareads\.app\/finished\/"\], a\[href\^="\/finished\/"\]';/);
});

test('one-site mirror on: Sign in goes straight to /login?to= (no hop), and no quiet hand-off is tried', () => {
  const site = read('site/site.js');
  assert.match(site, /const oneOn = \/\(\?:\^\|; \)stoa_one_on=1\(\?:;\|\$\)\/\.test\(document\.cookie\);/);
  assert.match(site, /oneOn \? \(to === '\/' \? '\/login' : `\/login\?to=\$\{encodeURIComponent\(to\)\}`\) : `\/api\/session\/start\?to=\$\{encodeURIComponent\(to\)\}`/);
  assert.match(site, /for \(const a of \$\$\('a\[data-session-signin\]'\)\) a\.href = signInHref\(here\(\)\);/);
  assert.match(read('site/search.js'), /stoa_one_on=1\(\?:;\|\$\)\/\.test\(win\.document\.cookie\) \? `\/login\?to=/);
  assert.match(read('site/session-state.js'), /has\('stoa_seen', '1'\) && !has\('stoa_one_on', '1'\) && !has\('stoa_quiet'\)/);
});

test('canary on stoareads.com: /_one hops through the app’s /_one by a fixed URL each way, so .app sets its cookie too', async () => {
  const e = env('canary');
  const at = (host, p) => worker.fetch(new Request(`https://${host}${p}`), e);
  const inn = await at('stoareads.com', '/_one?in=1&back=//evil.example');
  assert.equal(inn.status, 302);
  assert.equal(inn.headers.get('location'), 'https://stoareads.app/_one?in=1');
  assert.equal(inn.headers.getSetCookie().length, 2);
  const out = await at('stoareads.com', '/_one?out=1');
  assert.equal(out.headers.get('location'), 'https://stoareads.app/_one?out=1');
  assert.equal(out.headers.getSetCookie().length, 3);
  // Previews and local copies land on their own home, as before.
  assert.equal((await at('claude-project-thread-mr1zow-stoareads-website.seph-mard.workers.dev', '/_one?in=1')).headers.get('location'), '/');
  assert.equal((await at('www.stoareads.com', '/_one?in=1')).headers.get('location'), '/');
  assert.equal((await at('stoareads.com', '/_one')).status, 404);
  assert.equal((await worker.fetch(new Request('https://stoareads.com/_one?in=1'), env('off'))).status, 404);
});

test('Clubs for every signed-in reader, before paint on the first page too; the chevron from the mode, before paint as well (Juno #484, SPEC-CLUBS-MENU §2)', async () => {
  const home = read('site/index.html');
  if (GALLERY_SITE) {
    assert.match(home, /<span class="hd-dm hd-cm" data-signed-in-only><a href="\/clubs">Clubs<\/a><button class="hd-dm-b" [^>]*aria-label="Your clubs" data-one-only>/);
    assert.match(home, /<div class="pm-cl" data-signed-in-only><a class="pm-a" href="\/clubs">Clubs<\/a><button class="pm-cb" [^>]*data-one-only><\/button>/);
  }
  assert.doesNotMatch(home, /data-club/);
  // Out of the mode /clubs is a 302 to the app's club page, so the one link is right either way.
  const off = await worker.fetch(get('/clubs'), env('off'));
  assert.equal(off.status, 302);
  assert.equal(off.headers.get('location'), APP_CLUBS);
  // The mode before paint: the last answer's mark or the canary's mirror; mid-page only from a good /api/me answer.
  const ss = read('site/session-state.js');
  const signed = ss.slice(ss.indexOf("if (has('stoa_state', 'in'))"));
  assert.match(signed, /if \(localStorage\.getItem\('stoa\.one'\) === '1' \|\| has\('stoa_one_on', '1'\)\) document\.documentElement\.setAttribute\('data-one', ''\);/);
  const js = read('site/site.js');
  assert.match(js, /if \(res\.ok\) root\.toggleAttribute\('data-one', one\);/);
  // Clubs in the header is never gated on a club hint. The one club hint is the book page's room for "Suggest to my
  // club" (R3-42: stoa.club-act / data-club-due), which only keeps space under the actions.
  assert.doesNotMatch(js + ss, /stoa\.club(?!-act')|data-club(?!-due)/);
  assert.doesNotMatch(read('site/css/menu.css') + read('site/css/shell.css'), /data-club-due/);
});

test('canary: a browser already in it (stoa_one, no mirror) gets stoa_one_on set on the next answer, once, never cached shared (Vera, #482)', async () => {
  const e = env('canary');
  const mirror = 'stoa_one_on=1; Path=/; Max-Age=604800; Secure; SameSite=Lax';
  const r = await worker.fetch(get('/', { cookie: 'stoa_one=1' }), e);
  assert.ok(r.headers.getSetCookie().includes(mirror));
  assert.match(r.headers.get('cache-control'), /private|no-store/);
  const api = await worker.fetch(get('/api/me', { cookie: 'stoa_one=1; stoa_state=in' }), e);
  assert.ok(api.headers.getSetCookie().includes(mirror));
  // Already set, not in the canary, another flag, or /_one itself: untouched.
  for (const [cookie, flag, path] of [['stoa_one=1; stoa_one_on=1', 'canary', '/'], ['', 'canary', '/'], ['stoa_one=0', 'canary', '/'], ['stoa_one=1', 'off', '/'], ['stoa_one=1; stoa_one_on=1', 'on', '/'], ['stoa_one_on=1', 'on', '/']]) {
    const x = await worker.fetch(get(path, { cookie }), env(flag));
    assert.ok(!x.headers.getSetCookie().some((c) => c.startsWith('stoa_one_on=')), `${flag} ${cookie}`);
  }
  const one = await worker.fetch(get('/_one?out=1', { cookie: 'stoa_one=1' }), e);
  assert.ok(one.headers.getSetCookie().includes('stoa_one_on=; Path=/; Max-Age=0; Secure; SameSite=Lax'));
  assert.ok(!one.headers.getSetCookie().includes(mirror));
});

test('flag on: every browser is in the mode, so the mirror is set where missing and never cleared (Forge, before "on")', async () => {
  const e = env('on');
  const mirror = 'stoa_one_on=1; Path=/; Max-Age=604800; Secure; SameSite=Lax';
  for (const cookie of ['', 'stoa_one=0', 'stoa_one=1', 'stoa_state=in']) {
    const api = await worker.fetch(get('/api/me', { cookie }), e);
    assert.ok(api.headers.getSetCookie().includes(mirror), `on ${cookie}`);
    assert.match(api.headers.get('cache-control'), /private|no-store/);
  }
  for (const cookie of ['stoa_one_on=1', 'stoa_one_on=1; stoa_one=0', 'stoa_one_on=1; stoa_one=1']) {
    const r = await worker.fetch(get('/', { cookie }), e);
    assert.ok(!r.headers.getSetCookie().some((c) => c.startsWith('stoa_one_on=')), `on ${cookie}`);
  }
});

test('canary mirror backfill never rides on a shared-cacheable non-page answer', async () => {
  const e = env('canary');
  e.APP.fetch = async () => new Response(':root{}', { headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=3600' } });
  const r = await worker.fetch(get('/api/brand.css', { cookie: 'stoa_one=1' }), e);
  assert.equal(r.headers.get('cache-control'), 'public, max-age=3600');
  assert.equal(r.headers.getSetCookie().length, 0);
});

test('a mirror that outlived stoa_one or the canary is cleared on the next answer, private (Forge)', async () => {
  const clear = 'stoa_one_on=; Path=/; Max-Age=0; Secure; SameSite=Lax';
  for (const [cookie, flag] of [['stoa_one_on=1', 'canary'], ['stoa_one_on=1; stoa_one=0', 'canary'], ['stoa_one_on=1; stoa_one=1', 'off'], ['stoa_one_on=1', 'off']]) {
    const r = await worker.fetch(get('/', { cookie }), env(flag));
    assert.ok(r.headers.getSetCookie().includes(clear), `${flag} ${cookie}`);
    assert.match(r.headers.get('cache-control'), /private|no-store/, `${flag} ${cookie}`);
  }
  // In step: nothing either way.
  assert.equal((await worker.fetch(get('/', { cookie: 'stoa_one=1; stoa_one_on=1' }), env('canary'))).headers.getSetCookie().length, 0);
  assert.equal((await worker.fetch(get('/', { cookie: '' }), env('off'))).headers.getSetCookie().length, 0);
  // The public non-page answer is left alone in this direction too.
  const e = env('on');
  e.APP.fetch = async () => new Response(':root{}', { headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=3600' } });
  const css = await worker.fetch(get('/api/brand.css', { cookie: 'stoa_one_on=1' }), e);
  assert.equal(css.headers.getSetCookie().length, 0);
});

test('in the mode, Sign out is a top-level POST to /logout: the app ends the session, every cookie clears with its own attributes, no-store (Atlas, Forge, Vera)', async () => {
  const src = read('site/site.js');
  const bind = src.indexOf("addEventListener('click', async (e) => {");
  const mode = src.slice(bind, src.indexOf('// The app is asked first', bind));
  assert.match(mode, /if \(\/\(\?:\^\|; \)stoa_one_on=1\(\?:;\|\$\)\/\.test\(document\.cookie\) \|\| document\.documentElement\.hasAttribute\('data-one'\)\) \{/);
  assert.match(mode, /method: 'post', action: '\/logout'/);
  assert.match(mode, /f\.submit\(\);\n    return;/);
  assert.doesNotMatch(mode, /fetch\('|keepalive: true/);
  // The route: same-origin only, the app's own POST /api/logout with the visitor's cookies, then 303 with the clears.
  const calls = [];
  const e = env('canary');
  e.APP.fetch = async (req) => { calls.push([req.method, new URL(req.url).pathname, req.headers.get('cookie')]); return new Response('{}', { headers: { 'set-cookie': 'stoa_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' } }); };
  const post = (h) => worker.fetch(new Request('https://stoareads.com/logout', { method: 'POST', headers: { cookie: 'stoa_one=1; stoa_one_on=1; stoa_session=abc; stoa_state=in', 'content-type': 'application/x-www-form-urlencoded', ...h } }), e);
  const r = await post({ origin: 'https://stoareads.com' });
  assert.equal(r.status, 303);
  // Straight to this site's home: never a navigation to stoareads.app (Atlas; form-action 'self', Forge and Vera).
  assert.equal(r.headers.get('location'), '/');
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(calls, [['POST', '/api/logout', 'stoa_one=1; stoa_one_on=1; stoa_session=abc; stoa_state=in']]);
  const sc = r.headers.getSetCookie();
  // Each delete mirrors its set (app auth.js sessionCookie, site-session.js stateCookie, seenCookie): same Path,
  // SameSite, HttpOnly and Secure on https, with Max-Age=0 and an Expires in the past.
  const GONE = 'Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure';
  for (const c of [`stoa_session=; Path=/; HttpOnly; SameSite=Lax; ${GONE}`, `stoa_state=; Path=/; SameSite=Lax; ${GONE}`, `stoa_seen=; Path=/; SameSite=Lax; ${GONE}`])
    assert.ok(sc.includes(c), c);
  // Previews and local copies too.
  assert.equal((await worker.fetch(new Request('https://x.workers.dev/logout', { method: 'POST', headers: { origin: 'https://x.workers.dev' } }), e)).headers.get('location'), '/');
  // Cross-site: refused, nothing cleared, the app never asked.
  calls.length = 0;
  e.APP.fetch = async (req) => { calls.push(req.url); return new Response('{}'); };
  for (const h of [
    { origin: 'https://evil.example' },
    { 'sec-fetch-site': 'cross-site' },
    { origin: 'null', 'sec-fetch-site': 'cross-site' },
    { origin: 'null', 'sec-fetch-site': 'same-site' },
    { origin: 'https://stoareads.com', 'sec-fetch-site': 'cross-site' },
  ]) {
    const x = await post(h);
    assert.equal(x.status, 403, JSON.stringify(h));
    assert.equal(x.headers.getSetCookie().length, 0);
  }
  assert.equal(calls.length, 0);
  // Origin: null from a no-referrer page (Forge, app #367): Sec-Fetch-Site same-origin decides, and the app hears
  // this site's origin, not "null".
  const heard = [];
  e.APP.fetch = async (req) => { heard.push(req.headers.get('origin')); return new Response('{}'); };
  const nul = await post({ origin: 'null', 'sec-fetch-site': 'same-origin' });
  assert.equal(nul.status, 303);
  assert.equal(nul.headers.getSetCookie().length, 3);
  assert.deepEqual(heard, ['https://stoareads.com']);
  // Neither header (an old browser): as before, a sign-out.
  assert.equal((await post({})).status, 303);
  // The app down: this browser is still signed out here.
  e.APP.fetch = async () => { throw new Error('down'); };
  const down = await post({ origin: 'https://stoareads.com' });
  assert.equal(down.status, 303);
  assert.equal(down.headers.getSetCookie().length, 3);
  // GET is not a sign-out.
  assert.notEqual((await worker.fetch(new Request('https://stoareads.com/logout'), e)).status, 303);
});

test('a session cookie the app no longer knows is cleared on /api/me’s 401, so the light sign-in sees a signed-out visitor', async () => {
  const e = env('canary');
  e.APP.fetch = async () => new Response('{}', { status: 401 });
  const r = await worker.fetch(new Request('https://stoareads.com/api/me', { headers: { cookie: 'stoa_one=1; stoa_one_on=1; stoa_session=dead' } }), e);
  assert.equal(r.status, 401);
  assert.ok(r.headers.getSetCookie().some((c) => c.startsWith('stoa_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=')));
  const none = await worker.fetch(new Request('https://stoareads.com/api/me', { headers: { cookie: 'stoa_one=1; stoa_one_on=1' } }), e);
  assert.equal(none.headers.getSetCookie().length, 0);
});

test('the sign-out form never leaves this site: form-action stays self', () => {
  const h = read('site/_headers');
  assert.match(h, /form-action 'self'/);
  assert.doesNotMatch(h, /form-action[^;\n]*stoareads\.app/);
});
