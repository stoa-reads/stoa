// The light sign-in page's routing (Forge's five checks on the follow-up to #464): in the mode exactly /login and
// /start (and /sign-in) answer with it; every other shell page stays on the shell; without the mode /sign-in goes to
// the site's own sign-in hand-off with only a safe ?to= (or /start for new=1); the page keeps its own public caching.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { offSignIn, LIGHT_SIGN_IN } from '../worker/site.js';
import { ONE_SITE_HEADER } from '../worker/one-site.js';

const SITE = 'https://stoareads.com';
const LIGHT = '<!doctype html><html><head><link rel="preload" href="/fonts/newsreader-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin /><link rel="preload" href="/fonts/public-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin /></head><body>light</body></html>';

function env(flag) {
  const calls = [];
  return {
    calls,
    ONE_SITE: flag,
    ASSETS: {
      fetch: async (req) => {
        const u = new URL(req.url ?? req);
        calls.push(['assets', u.pathname]);
        if (u.pathname === '/sign-in') return new Response(LIGHT, { status: 200, headers: { 'content-type': 'text/html', etag: '"x"' } });
        return new Response('<p>404</p>', { status: 404, headers: { 'content-type': 'text/html' } });
      },
    },
    APP: {
      fetch: async (req) => {
        calls.push(['app', new URL(req.url).pathname, req.headers.get(ONE_SITE_HEADER)]);
        return new Response('<p>shell</p>', { status: 200, headers: { 'content-type': 'text/html', 'cache-control': 'private, no-store' } });
      },
    },
  };
}
const IN = { cookie: 'stoa_one=1' };
const get = (p, headers = {}, method = 'GET') => new Request(`${SITE}${p}`, { headers, method });

test('in the mode, exactly /login, /start and /sign-in answer with the light page, the same bytes for everyone', async () => {
  assert.deepEqual([...LIGHT_SIGN_IN], ['/login', '/start', '/sign-in']);
  for (const [flag, headers] of [['on', {}], ['on', { cookie: 'stoa_state=in; stoa_one=1' }], ['canary', IN]])
    for (const p of ['/login', '/start', '/sign-in', '/login?to=%2Fbrowse']) {
      const e = env(flag);
      const res = await worker.fetch(get(p, headers), e);
      assert.equal(res.status, 200, p);
      assert.equal(await res.text(), LIGHT, p);
      assert.ok(!e.calls.some((c) => c[0] === 'app'), `${p} never reaches the app`);
    }
});

test("R3-13: /login/ 301s to /login for good, the query kept; a credential in it is still scrubbed first", async () => {
  for (const [flag, headers] of [['on', {}], ['canary', IN], ['off', {}]]) {
    for (const [p, to] of [['/login/', '/login'], ['/login/?to=%2Fbrowse', '/login?to=%2Fbrowse'], ['/start/', '/start'], ['/sign-in/', '/sign-in']]) {
      const e = env(flag);
      const res = await worker.fetch(get(p, headers), e);
      assert.equal(res.status, 301, `${flag} ${p}`);
      assert.equal(res.headers.get('location'), to, `${flag} ${p}`);
      assert.equal(e.calls.length, 0, `${p} fetches nothing`);
    }
    const scrub = await worker.fetch(get('/login/?email=a%40b.c&to=%2Fx', headers), env(flag));
    assert.equal(scrub.status, 303);
    assert.equal(scrub.headers.get('location'), '/login?to=%2Fx');
  }
});

test('its caching is its own and public, never private or varied by cookie; the font hints go out for Early Hints', async () => {
  const res = await worker.fetch(get('/login', IN), env('canary'));
  assert.equal(res.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.doesNotMatch(res.headers.get('vary') || '', /cookie/i);
  assert.equal(res.headers.get('link'), '</fonts/newsreader-latin-500-normal.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin, </fonts/public-sans-latin-400-normal.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin');
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  const head = await worker.fetch(get('/start', IN, 'HEAD'), env('canary'));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('/login/link and every other shell page stay on the shell in the mode', async () => {
  // Signed in, every one; signed out, the email and Google landings still (the rest go to the light page: one-site).
  const signedIn = { ...IN, cookie: `${IN.cookie}; stoa_session=s` };
  for (const [p, h] of [['/login/link', IN], ['/auth', IN], ['/recover', IN], ['/signup', signedIn], ['/settings', signedIn]]) {
    const e = env('canary');
    const res = await worker.fetch(get(p, h), e);
    assert.equal(await res.text(), '<p>shell</p>', p);
    assert.deepEqual(e.calls.find((c) => c[0] === 'app'), ['app', p, '1'], p);
  }
  // A POST to /login is never the light page.
  const e = env('on');
  await worker.fetch(new Request(`${SITE}/login`, { method: 'POST', body: '{}' }), e);
  assert.ok(e.calls.some((c) => c[0] === 'app'));
});

test('without the mode, /sign-in goes to the site’s own sign-in hand-off with only a safe ?to=, or /start for new=1 (never the app’s /login, Vera); /login and /start are as before', async () => {
  for (const [flag, headers] of [['off', {}], ['canary', {}], ['off', IN]]) {
    const res = await worker.fetch(get('/sign-in?to=%2Fbrowse&evil=1', headers), env(flag));
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/api/session/start?to=%2Fbrowse');
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
  }
  assert.equal(offSignIn(new URL(`${SITE}/sign-in`)), '/api/session/start?to=%2F');
  assert.equal(offSignIn(new URL(`${SITE}/sign-in?to=%2F%2Fevil.example`)), '/api/session/start?to=%2F');
  assert.equal(offSignIn(new URL(`${SITE}/sign-in?to=https%3A%2F%2Fevil.example`)), '/api/session/start?to=%2F');
  assert.equal(offSignIn(new URL(`${SITE}/sign-in?next=%2Fsociety`)), '/api/session/start?to=%2Fsociety');
  assert.equal(offSignIn(new URL(`${SITE}/sign-in?keep=1&new=2`)), '/api/session/start?to=%2F');
  assert.equal(offSignIn(new URL(`${SITE}/sign-in?to=%2Fbrowse&new=1`)), '/start');
  assert.doesNotMatch((await import('node:fs')).readFileSync(new URL('../worker/site.js', import.meta.url), 'utf8'), /stoareads\.app\/login/);
  // Off: /login is the site's 404 page, as before; /start the static site's.
  const e = env('off');
  const login = await worker.fetch(get('/login'), e);
  assert.equal(login.status, 404);
  assert.ok(!e.calls.some((c) => c[0] === 'app'));
  const start = await worker.fetch(get('/start'), env('off'));
  assert.equal(start.status, 404);
});

test('the mirror never rides on a public page either: the light sign-in keeps its public caching and sets no cookie', async () => {
  const r = await worker.fetch(get('/login', IN), env('canary'));
  assert.match(r.headers.get('cache-control') || '', /public/);
  assert.ok(!r.headers.getSetCookie().some((c) => c.startsWith('stoa_one_on=')));
});
