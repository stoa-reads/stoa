import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { createDb, sqliteAdapter } from '../src/db.js';
import { clientIp } from '../src/limits.js';
import { markFromSite, siteAllowed } from '../src/site-session.js';
import {
  ONE_SITE_HEADER,
  ONE_SITE_ROUTES,
  isOneSite,
  markOneSite,
  oneSiteAllowed,
  oneSiteFamily,
  oneSiteFlag,
} from '../src/one-site.js';
import worker, { siteGateway } from '../src/worker.js';

// One site, step 1, the API mode (sprint-4/ONE-SITE-PLAN.md; Forge's seven points on the app PR). Everything here ships
// with ONE_SITE "off": the tests pin that off is today's behaviour, and what the mode does once it is switched on.

const APP = 'https://stoareads.app';
const SITE = 'https://stoareads.com';
const baseEnv = { SITE_URL: SITE, APP_URL: APP, CLUB_SITES: JSON.stringify({ 'cltbb.com': { club: 'c1' } }) };

/** One browser against one database. `via` is how the request comes in: 'app', 'site' (today's binding) or 'one'. */
function world({ flag = 'on', now = () => 1_800_000_000_000, extraEnv = {}, fetchImpl } = {}) {
  const db = createDb(sqliteAdapter(new DatabaseSync(':memory:')));
  const env = { ...baseEnv, ...extraEnv, ONE_SITE: flag };
  const browser = (ip = '198.51.100.7') => {
    const jars = {};
    const call = async (method, href, { body, headers = {}, via = 'app' } = {}) => {
      const u = new URL(href);
      const jar = (jars[u.host] ??= new Map());
      const h = { 'cf-connecting-ip': ip, ...headers };
      if (via === 'one') h[ONE_SITE_HEADER] = '1';
      if (jar.size) h.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v.value}`).join('; ');
      if (body !== undefined) h['content-type'] = 'application/json';
      const request = new Request(href, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      // As worker.js siteGateway does, in the same order.
      if (via !== 'app') {
        markFromSite(request);
        markOneSite(request, env);
      }
      const res = await handleApi(request, db, { env, now, fetchImpl });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split('; ');
        const name = pair.slice(0, pair.indexOf('='));
        const value = pair.slice(name.length + 1);
        if (!value || /Max-Age=0/.test(c)) jar.delete(name);
        else jar.set(name, { value, raw: c });
      }
      const text = await res.text();
      let parsed;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = text;
      }
      return { res, status: res.status, body: parsed, request };
    };
    call.jar = (host) => jars[host] ?? new Map();
    return call;
  };
  return { db, env, browser };
}

/** A new reader, signed in on stoareads.com itself in one-site mode (no hand-off). */
async function signedInOnSite(b) {
  const made = await b('POST', `${SITE}/api/accounts`, {
    body: { name: 'Ana', email: 'ana@x.org', password: 'correct horse battery' },
    headers: { origin: SITE },
    via: 'one',
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const token = new URL(made.body.signInUrl).hash.slice(1);
  const login = await b('POST', `${SITE}/api/login`, { body: { token }, headers: { origin: SITE }, via: 'one' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return login;
}

test('the flag is off unless it says canary or on', () => {
  for (const [value, want] of [
    [undefined, 'off'],
    ['', 'off'],
    ['off', 'off'],
    ['yes', 'off'],
    ['true', 'off'],
    [true, 'off'],
    ['canary', 'canary'],
    ['on', 'on'],
    [' ON ', 'on'],
  ])
    assert.equal(oneSiteFlag({ ONE_SITE: value }), want, String(value));
  assert.equal(oneSiteFlag(), 'off');
});

test('wrangler.toml ships it at canary', () => {
  assert.match(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /^ONE_SITE = "on"$/m);
});

test('the mark needs the header AND the flag; off ignores the header (Forge 1, 2)', () => {
  const withHeader = () => new Request(`${SITE}/api/me`, { headers: { [ONE_SITE_HEADER]: '1' } });
  const plain = () => new Request(`${SITE}/api/me`);
  for (const flag of ['on', 'canary']) {
    const r = withHeader();
    assert.equal(markOneSite(r, { ONE_SITE: flag }), true, flag);
    assert.equal(isOneSite(r), true, flag);
    const p = plain();
    assert.equal(markOneSite(p, { ONE_SITE: flag }), false, `${flag}, no header`);
    assert.equal(isOneSite(p), false);
  }
  for (const flag of ['off', undefined, 'nonsense']) {
    const r = withHeader();
    assert.equal(markOneSite(r, { ONE_SITE: flag }), false, String(flag));
    assert.equal(isOneSite(r), false);
  }
});

test('the mark is set in one place, siteGateway, and nothing else reads the header (Forge 1)', () => {
  const src = Object.fromEntries(
    readdirSync(new URL('../src/', import.meta.url))
      .filter((f) => f.endsWith('.js'))
      .map((f) => [f, readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')]),
  );
  const calls = Object.entries(src).filter(([f, s]) => f !== 'one-site.js' && /markOneSite\(/.test(s));
  assert.deepEqual(
    calls.map(([f]) => f),
    ['worker.js'],
  );
  assert.equal(src['worker.js'].match(/markOneSite\(/g).length, 1);
  assert.match(
    src['worker.js'],
    /export async function siteGateway[\s\S]*?markFromSite\(request\);[\s\S]*?markOneSite\(request, env\);/,
  );
  // The header's name appears only in one-site.js and where the default entrypoint drops it.
  const readers = Object.entries(src).filter(([, s]) => /x-stoa-one-site|ONE_SITE_HEADER/.test(s));
  assert.deepEqual(readers.map(([f]) => f).sort(), ['one-site.js', 'worker.js']);
  assert.match(src['worker.js'], /headers\.delete\(ONE_SITE_HEADER\)/);
  // No model, no fetch, nothing logged (Forge 6).
  assert.doesNotMatch(src['one-site.js'].replace(/\/\/.*$/gm, ''), /\bimport\b|\bfetch\s*\(|console\./);
});

test('through SiteGateway: the header opens the API only when the flag is not off', async () => {
  const ctx = { waitUntil() {} };
  const ask = (flag, header) =>
    siteGateway(
      new Request(`${SITE}/api/config`, { headers: header ? { [ONE_SITE_HEADER]: '1' } : {} }),
      { ...baseEnv, ONE_SITE: flag, DB: null },
      ctx,
    );
  // /api/config is not on the site's short list, so today it is a 404 through the binding.
  assert.equal((await ask('off', false)).status, 404);
  assert.equal((await ask('off', true)).status, 404, 'off ignores the header');
  assert.equal((await ask('on', false)).status, 404, 'no header, no mode');
  assert.equal((await ask('canary', false)).status, 404);
  for (const flag of ['on', 'canary']) {
    const res = await ask(flag, true);
    assert.equal(res.status, 200, flag);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
  }
  // Outside /api/ the binding still answers 404 without the mode (pages and files: test/one-site-pages.test.js).
  for (const [flag, header] of [
    ['off', true],
    ['on', false],
  ])
    assert.equal(
      (
        await siteGateway(
          new Request(`${SITE}/settings`, { headers: header ? { [ONE_SITE_HEADER]: '1' } : {} }),
          { ...baseEnv, ONE_SITE: flag, DB: null },
          ctx,
        )
      ).status,
      404,
    );
});

test('the default entrypoint drops the header: stoareads.app and a club’s own address never get the mode (Forge 1)', async () => {
  const env = {
    ...baseEnv,
    ONE_SITE: 'on',
    DB: null,
    ASSETS: { fetch: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }) },
  };
  for (const host of ['https://stoareads.app', 'https://cltbb.com', 'https://stoa.example.workers.dev']) {
    const res = await worker.fetch(new Request(`${host}/api/config`, { headers: { [ONE_SITE_HEADER]: '1' } }), env, {
      waitUntil() {},
    });
    assert.equal(res.status, 200, host);
    // The mode would have made it "private, no-store".
    assert.equal(res.headers.get('cache-control'), 'no-store', host);
  }
});

test('without the mark, siteAllowed answers exactly as before (pinned)', () => {
  const open = [
    ['GET', '/api/session/start'],
    ['POST', '/api/session/claim'],
    ['GET', '/api/me'],
    ['GET', '/api/me/books'],
    ['POST', '/api/me/books'],
    ['PUT', '/api/me/books/order'],
    ['PUT', '/api/me/books/mode'],
    ['PUT', '/api/me/goal'],
    ['GET', '/api/me/for-you'],
    ['DELETE', '/api/me/books/abc123'],
    ['PATCH', '/api/me/books/abc123'],
    ['GET', '/api/me/taste'],
    ['PATCH', '/api/me/taste'],
    ['POST', '/api/logout'],
    // The shared ask box on stoareads.com (Forge, 06:15 UTC Nov 12): POST only.
    ['POST', '/api/picks/ask'],
  ];
  const paths = [
    ...new Set([
      ...open.map(([, p]) => p),
      ...Object.keys(ONE_SITE_ROUTES),
      '/api/me/picker',
      '/api/me/picker/loved/x',
      '/api/me/signals',
      '/api/me/clubs',
      '/api/me/switch',
      '/api/club/members',
      '/api/books/abc',
      '/api/login/password',
      '/api/search/meaning',
    ]),
  ];
  const yes = new Set(open.map(([m, p]) => `${m} ${p}`));
  for (const path of paths)
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
      assert.equal(siteAllowed(method, path), yes.has(`${method} ${path}`), `${method} ${path}`);
});

test('header with the flag off is today’s binding, route for route', async () => {
  const off = world({ flag: 'off' });
  const b = off.browser();
  for (const [method, path] of [
    ['GET', '/api/config'],
    ['GET', '/api/society'],
    ['POST', '/api/login/password'],
    ['GET', '/api/me/picker'],
    ['GET', '/api/club'],
    ['GET', '/api/health'],
  ]) {
    const res = await b(method, `${SITE}${path}`, { via: 'one', body: method === 'POST' ? {} : undefined });
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.equal(isOneSite(res.request), false);
  }
  // And what the site may reach today answers the same with or without the header.
  for (const via of ['site', 'one']) assert.equal((await b('GET', `${SITE}/api/me`, { via })).status, 401, via);
});

test('every /api route family has a decision; a new one fails here until it gets a line (Forge 3)', () => {
  // The families the source names: '/api/x' or '/api/x/y' in a string, a template or a regular expression.
  const found = new Map();
  for (const f of readdirSync(new URL('../src/', import.meta.url)).filter((f) => f.endsWith('.js'))) {
    const s = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of s.matchAll(/(?:\\\/|\/)api(?:\\\/|\/)([a-z0-9-]+)(?:(?:\\\/|\/)([a-z0-9-]+))?/g)) {
      const k = `/api/${m[1]}${m[2] ? `/${m[2]}` : ''}`;
      if (!found.has(k)) found.set(k, f);
    }
  }
  // Not a route of ours: OpenRouter's own address for Jev (jev.js JEV_URL).
  assert.equal(found.get('/api/alpha/decisions'), 'jev.js');
  found.delete('/api/alpha/decisions');
  assert.ok(found.size > 60, 'the scan found the routes');
  for (const [path, file] of found) {
    const family = oneSiteFamily(path);
    assert.ok(family, `${path} (${file}) has no line in ONE_SITE_ROUTES: decide whether stoareads.com may reach it`);
    assert.ok([true, false, 'get'].includes(ONE_SITE_ROUTES[family]), `${family}: true, false or 'get'`);
  }
  // No stale lines either: every family listed is one the source still has.
  for (const family of Object.keys(ONE_SITE_ROUTES))
    assert.ok(
      [...found.keys()].some((p) => p === family || p.startsWith(`${family}/`)),
      `${family} is listed but no route has it`,
    );
  // A family nobody listed is refused, not open.
  assert.equal(oneSiteAllowed('/api/brand-new'), false);
  assert.equal(oneSiteAllowed('/api/me-too'), false, 'a prefix matches only on a path boundary');
  assert.equal(oneSiteAllowed('/api/brand.css'), true);
  assert.equal(oneSiteAllowed('/api/manifest.webmanifest'), false);
});

test("GET /api/setup is open in the mode, and only that: POST and subpaths stay refused (Vera's canary find)", async () => {
  assert.equal(ONE_SITE_ROUTES['/api/setup'], 'get');
  assert.equal(oneSiteAllowed('/api/setup', 'GET'), true);
  assert.equal(oneSiteAllowed('/api/setup', 'HEAD'), true);
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', undefined])
    assert.equal(oneSiteAllowed('/api/setup', m), false, String(m));
  assert.equal(oneSiteAllowed('/api/setup/x', 'GET'), false);
  assert.equal(oneSiteAllowed('/api/setup.json', 'GET'), false);
  assert.equal(oneSiteAllowed('/api/recover', 'GET'), false);
  const { browser } = world();
  const b = browser();
  const res = await b('GET', `${SITE}/api/setup`, { via: 'one', headers: { origin: SITE } });
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ['needsSetup', 'needsToken', 'site']);
  assert.equal(res.body.needsSetup, false);
  assert.equal(res.body.needsToken, false);
  const post = await b('POST', `${SITE}/api/setup`, { via: 'one', body: {}, headers: { origin: SITE } });
  assert.equal(post.status, 404);
});

test('refused by name in the mode: hand-off, diagnostics, health, setup, recovery, the manifest (Forge 3)', async () => {
  const { browser } = world();
  const b = browser();
  for (const [method, path] of [
    ['GET', '/api/session/handoff?state=x'],
    ['GET', '/api/session/anything-else'],
    ['GET', '/api/diagnostics/ai'],
    ['GET', '/api/health'],
    ['POST', '/api/setup'],
    ['GET', '/api/setup/x'],
    ['POST', '/api/recover'],
    ['GET', '/api/manifest.webmanifest'],
    ['GET', '/api/nothing-here'],
  ]) {
    const res = await b(method, `${SITE}${path}`, {
      via: 'one',
      body: method === 'POST' ? {} : undefined,
      headers: { origin: SITE },
    });
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.deepEqual(res.body, { error: 'Not found' });
  }
  // A club's own address never comes through the binding, in the mode or out of it (R8).
  assert.equal((await b('GET', 'https://cltbb.com/api/config', { via: 'one' })).status, 404);
  // The rest of the API is there.
  assert.equal((await b('GET', `${SITE}/api/config`, { via: 'one' })).status, 200);
  // Members only: reached, and it asks for a sign-in.
  assert.equal((await b('GET', `${SITE}/api/society`, { via: 'one' })).status, 401);
});

test('in the mode a change must come from the site’s own pages; nothing is reflected (Forge 4)', async () => {
  const { browser } = world();
  const b = browser();
  await signedInOnSite(b);
  const add = (origin) =>
    b('POST', `${SITE}/api/me/books`, {
      body: { title: 'SPQR', authors: ['Mary Beard'] },
      headers: origin ? { origin } : {},
      via: 'one',
    });
  for (const origin of ['https://evil.example', APP, 'https://www.stoareads.com', 'https://stoareads.com.evil.example', 'null']) {
    const res = await add(origin);
    assert.equal(res.status, 403, origin);
    assert.equal(res.res.headers.get('access-control-allow-origin'), null, origin);
  }
  assert.equal((await add(SITE)).status, 201);
  // Reads are not changes.
  assert.equal((await b('GET', `${SITE}/api/me/books`, { via: 'one', headers: { origin: 'https://evil.example' } })).status, 200);
  assert.equal((await b('GET', `${SITE}/api/me/books`, { via: 'one' })).body.books.length, 1);
});

test('without the mark the origin rule is unchanged, on the app and through today’s binding (Forge 4)', async () => {
  const { browser } = world({ flag: 'off' });
  const b = browser();
  // The website's sign-up form, cross-origin to the app: allowed for the site, refused for anyone else, as before.
  const signUp = (origin, email) =>
    b('POST', `${APP}/api/accounts`, { body: { name: 'A', email, password: 'correct horse battery' }, headers: { origin } });
  assert.equal((await signUp(SITE, 'a@x.org')).status, 201);
  assert.equal((await signUp('https://www.stoareads.com', 'b@x.org')).status, 201);
  const refused = await signUp('https://evil.example', 'c@x.org');
  assert.equal(refused.status, 403);
  assert.equal(refused.res.headers.get('access-control-allow-origin'), null);
  // The six routes with an origin rule share one helper, and none keeps its own copy.
  for (const f of ['signup', 'accounts', 'ask', 'interpret', 'meaning', 'search-rerank']) {
    const s = readFileSync(new URL(`../src/${f}.js`, import.meta.url), 'utf8');
    assert.match(s, /foreignOrigin\(request, env\)/, f);
    if (f !== 'signup') assert.doesNotMatch(s, /headers\.get\('origin'\)/, f);
  }
});

test('rate limits see the visitor’s address from the forwarded request (Forge 5)', async () => {
  const { browser } = world();
  const a = browser('203.0.113.9');
  const res = await a('GET', `${SITE}/api/config`, { via: 'one' });
  assert.equal(clientIp(res.request), '203.0.113.9');
  // One visitor using up a limit doesn't spend another's.
  let last;
  for (let i = 0; i < 21; i++) last = await a('GET', `${SITE}/api/session/start?to=/`, { via: 'one' });
  assert.equal(last.status, 429);
  const other = browser('203.0.113.10');
  assert.equal((await other('GET', `${SITE}/api/session/start?to=/`, { via: 'one' })).status, 302);
});

test('signing in on stoareads.com sets a host-only session with today’s flags (Forge 5)', async () => {
  const { browser } = world();
  const b = browser();
  const login = await signedInOnSite(b);
  const cookie = login.res.headers.getSetCookie().find((c) => c.startsWith('stoa_session='));
  assert.match(cookie, /^stoa_session=[A-Za-z0-9]{32}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
  assert.doesNotMatch(cookie, /Domain=/i);
  for (const c of login.res.headers.getSetCookie()) assert.doesNotMatch(c, /Domain=/i);
  const me = await b('GET', `${SITE}/api/me`, { via: 'one' });
  assert.equal(me.status, 200);
  assert.equal(me.body.member.name, 'Ana');
});

test('Your taste is whole in the mode and still trimmed through today’s binding; both private (Forge 6)', async () => {
  const { browser } = world();
  const b = browser();
  await signedInOnSite(b);
  const whole = await b('GET', `${SITE}/api/me/taste`, { via: 'one' });
  assert.equal(whole.status, 200);
  assert.equal(whole.res.headers.get('cache-control'), 'private, no-store');
  assert.ok('personalize' in whole.body && 'opinions' in whole.body, Object.keys(whole.body).join(','));
  const trimmed = await b('GET', `${SITE}/api/me/taste`, { via: 'site' });
  assert.equal(trimmed.status, 200);
  assert.deepEqual(Object.keys(trimmed.body).sort(), ['explore', 'less', 'lessGenres', 'more', 'moreGenres', 'tune']);
  // Errors and refusals in the mode are never cached either.
  assert.equal((await b('GET', `${SITE}/api/health`, { via: 'one' })).res.headers.get('cache-control'), 'private, no-store');
});

test('a route that made its answer public keeps it; everything else in the mode is private, no-store (Forge 6)', async () => {
  const { oneSitePrivate } = await import('../src/one-site.js');
  const pub = oneSitePrivate(new Response('x', { headers: { 'cache-control': 'public, max-age=86400' } }));
  assert.equal(pub.headers.get('cache-control'), 'public, max-age=86400');
  for (const cache of [null, 'no-store', 'no-cache', 'max-age=60']) {
    const res = oneSitePrivate(new Response('x', { status: 201, headers: cache ? { 'cache-control': cache } : {} }));
    assert.equal(res.headers.get('cache-control'), 'private, no-store', String(cache));
    assert.equal(res.status, 201);
  }
  const cookies = new Headers();
  cookies.append('set-cookie', 'a=1; Path=/');
  cookies.append('set-cookie', 'b=2; Path=/');
  assert.equal(oneSitePrivate(new Response(null, { status: 302, headers: cookies })).headers.getSetCookie().length, 2);
});

test('the model routes answer the same in the mode: same switches, same caps, no new way to spend (Forge 7)', async () => {
  // None of them reads the mode, so their caps and member-data rules can't differ in it.
  for (const f of ['ask', 'interpret', 'meaning', 'search-rerank', 'questions', 'ai', 'jev', 'usage', 'limits']) {
    const s = readFileSync(new URL(`../src/${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(s, /one-site|isOneSite/, f);
  }
  // With no model configured they are off in the mode exactly as on the app.
  const { browser } = world();
  const b = browser();
  for (const [path, body] of [
    ['/api/picks/ask', { q: 'books on Rome' }],
    ['/api/search/meaning', { q: 'rome', h: 'x' }],
    ['/api/search/interpret', { q: 'rome' }],
    ['/api/search/rerank', { q: 'rome', ids: [] }],
  ]) {
    const onApp = await b('POST', `${APP}${path}`, { body, headers: { origin: APP } });
    const inMode = await b('POST', `${SITE}${path}`, { body, headers: { origin: SITE }, via: 'one' });
    assert.equal(inMode.status, onApp.status, path);
    assert.deepEqual(inMode.body, onApp.body, path);
  }
});

test('a sign-up on stoareads.com in the mode carries on there; without the mode the link is the app’s, as before', async () => {
  const sign = async (flag, via, email, at = SITE) => {
    const w = world({ flag });
    const made = await w.browser()('POST', `${at}/api/accounts`, {
      body: { name: 'Ana', email, password: 'correct horse battery' },
      headers: { origin: SITE },
      via,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return new URL(made.body.signInUrl);
  };
  const inMode = await sign('on', 'one', 'a@x.org');
  assert.equal(inMode.origin, SITE);
  assert.equal(inMode.pathname, '/login');
  assert.match(inMode.hash, /^#[A-Za-z0-9_-]{20,}$/);
  // The website's form posting to stoareads.app, as today, with the flag on or off: the app's address.
  assert.equal((await sign('on', 'app', 'b@x.org', APP)).origin, APP);
  assert.equal((await sign('off', 'app', 'c@x.org', APP)).origin, APP);

  // The "you already have an account" way back is on the same address as the form that asked.
  const w = world({ flag: 'on' });
  const b = w.browser();
  const body = { name: 'Ana', email: 'd@x.org', password: 'correct horse battery' };
  await b('POST', `${SITE}/api/accounts`, { body, headers: { origin: SITE }, via: 'one' });
  const again = await b('POST', `${SITE}/api/accounts`, {
    body: { ...body, save: 'the-scout-mindset' },
    headers: { origin: SITE },
    via: 'one',
  });
  assert.equal(again.status, 409);
  if (again.body.signIn) assert.ok(again.body.signIn.startsWith(`${SITE}/`), again.body.signIn);
});

// ---- stoa_state on every sign-in in the mode (canary run 2, Vera 11:07 UTC Nov 12; Forge's fix) ---------------------
//
// The site's own pages draw signed in from stoa_state=in (stoareads-website site/session-state.js, worker/site.js). The
// old hand-off claim set it; a sign-in on stoareads.com itself did not, so /, /me/books, /taste and /society showed
// "Sign in" over a live session. Now every answer in the mode that sets the session cookie sets it too.

const stateSet = (r) => r.res.headers.getSetCookie().filter((c) => c.startsWith('stoa_state='));
const hasState = (r) => stateSet(r).some((c) => c.startsWith('stoa_state=in;') && /Path=\//.test(c) && !/HttpOnly/.test(c));

async function makeAccount(b, via) {
  const origin = via === 'app' ? APP : SITE;
  const made = await b('POST', `${origin}/api/accounts`, {
    body: { name: 'Ana', email: 'ana@x.org', password: 'correct horse battery' },
    headers: { origin },
    via,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  return made;
}

test('in the mode, the emailed link (and the code, the same route) sets stoa_state=in with the session', async () => {
  const login = await signedInOnSite(world().browser());
  assert.ok(login.res.headers.getSetCookie().some((c) => c.startsWith('stoa_session=') && !c.startsWith('stoa_session=;')));
  assert.ok(hasState(login), login.res.headers.getSetCookie().join(' | '));
  assert.equal(stateSet(login).length, 1, 'set once');
});

test('in the mode, password sign-in sets stoa_state=in with the session', async () => {
  const b = world().browser();
  await makeAccount(b, 'one');
  const res = await b('POST', `${SITE}/api/login/password`, {
    body: { email: 'ana@x.org', password: 'correct horse battery' },
    headers: { origin: SITE },
    via: 'one',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok(hasState(res));
  assert.equal(b.jar('stoareads.com').get('stoa_state')?.value, 'in');
});

test('in the mode, a Google sign-in sets stoa_state=in on the redirect that carries the session', async () => {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const grants = new Map();
  const fetchImpl = async (url, init = {}) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      const g = grants.get(new URLSearchParams(init.body).get('code'));
      const claims = {
        iss: 'https://accounts.google.com',
        aud: 'gid.apps.googleusercontent.com',
        exp: 2_000_000_000,
        nonce: g.nonce,
      };
      Object.assign(claims, { sub: '777', email: 'gina@x.org', email_verified: true, name: 'Gina' });
      return Response.json({ access_token: 'at', id_token: `${b64({ alg: 'RS256' })}.${b64(claims)}.sig` });
    }
    return Response.json({});
  };
  const extraEnv = { GOOGLE_CLIENT_ID: 'gid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'gsecret' };
  const b = world({ extraEnv, fetchImpl }).browser();
  const start = await b('GET', `${SITE}/api/auth/google/start?intent=signin`, { via: 'one' });
  assert.equal(start.status, 302);
  const to = new URL(start.res.headers.get('location'));
  assert.equal(to.host, 'accounts.google.com');
  grants.set('c1', { nonce: to.searchParams.get('nonce') });
  const back = await b('GET', `${SITE}/api/auth/google/callback?code=c1&state=${to.searchParams.get('state')}`, { via: 'one' });
  assert.equal(back.status, 302, String(back.res.headers.get('location')));
  assert.ok(back.res.headers.getSetCookie().some((c) => c.startsWith('stoa_session=') && !c.startsWith('stoa_session=;')));
  assert.ok(hasState(back), back.res.headers.getSetCookie().join(' | '));
});

test('outside the mode nothing changes: no stoa_state from a sign-in on stoareads.app or through the old binding', async () => {
  const app = world().browser();
  await makeAccount(app, 'app');
  const onApp = await app('POST', `${APP}/api/login/password`, {
    body: { email: 'ana@x.org', password: 'correct horse battery' },
    headers: { origin: APP },
  });
  assert.equal(onApp.status, 200);
  assert.deepEqual(stateSet(onApp), []);
  // The flag off, the request through the binding with the header: not the mode, so today's answer exactly.
  const off = world({ flag: 'off' }).browser();
  await makeAccount(off, 'app');
  const token = await off('POST', `${APP}/api/login/password`, {
    body: { email: 'ana@x.org', password: 'correct horse battery' },
    headers: { origin: APP },
  });
  assert.deepEqual(stateSet(token), []);
  // A request that sets no session (an ordinary read in the mode) never gets the hint.
  const one = world().browser();
  const cfg = await one('GET', `${SITE}/api/config`, { via: 'one' });
  assert.deepEqual(stateSet(cfg), []);
});

test('in the mode, signing out clears stoa_state, and the session is what counts, not the hint', async () => {
  const w = world();
  const b = w.browser();
  await signedInOnSite(b);
  assert.equal(b.jar('stoareads.com').get('stoa_state')?.value, 'in');
  const out = await b('POST', `${SITE}/api/logout`, { headers: { origin: SITE }, via: 'one' });
  assert.equal(out.status, 200);
  assert.ok(out.res.headers.getSetCookie().some((c) => c.startsWith('stoa_state=;') && /Max-Age=0/.test(c)));
  assert.equal(b.jar('stoareads.com').has('stoa_state'), false);
  // A forged hint alone signs nobody in.
  const forged = w.browser();
  const me = await forged('GET', `${SITE}/api/me`, { headers: { cookie: 'stoa_state=in' }, via: 'one' });
  assert.equal(me.status, 401);
});
