import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { createDb, sqliteAdapter } from '../src/db.js';
import { clearedCookie, sessionCookie } from '../src/auth.js';
import { clearedSeen, clearedState, markFromSite, seenCookie, stateCookie } from '../src/site-session.js';
import { logoutBack } from '../src/club.js';

// The Safari sign-out fix (Atlas, 02:21 UTC Nov 13; Forge and Vera): a delete clears a cookie only when it names the
// same cookie its set did, and .com can sign out by sending the browser to stoareads.app's own sign-out address.

const APP = 'https://stoareads.app';
const SITE = 'https://stoareads.com';
const env = { SITE_URL: SITE, APP_URL: APP, CLUB_SITES: JSON.stringify({ 'cltbb.com': { club: 'c1' } }) };

/** A cookie line as { name, value, attrs } with each attribute keyed by its lower-cased name. */
function parse(line) {
  const [pair, ...rest] = line.split(/;\s*/);
  const i = pair.indexOf('=');
  const attrs = {};
  for (const a of rest) {
    const j = a.indexOf('=');
    attrs[(j < 0 ? a : a.slice(0, j)).toLowerCase()] = j < 0 ? true : a.slice(j + 1);
  }
  return { name: pair.slice(0, i), value: pair.slice(i + 1), attrs };
}

test('each cookie delete mirrors its set: same Path, SameSite, HttpOnly and Secure, Max-Age=0 and a past Expires', () => {
  for (const scheme of ['https', 'http']) {
    const request = new Request(`${scheme}://stoareads.app/api/logout`);
    for (const [set, del] of [
      [sessionCookie('tok', request), clearedCookie(request)],
      [stateCookie(request), clearedState(request)],
      [seenCookie(request), clearedSeen(request)],
    ]) {
      const s = parse(set);
      const d = parse(del);
      assert.equal(d.name, s.name);
      assert.equal(d.value, '');
      for (const a of ['path', 'samesite', 'httponly', 'secure', 'domain'])
        assert.equal(d.attrs[a], s.attrs[a], `${s.name} ${a} on ${scheme}`);
      assert.equal(d.attrs['max-age'], '0', s.name);
      assert.ok(Date.parse(d.attrs.expires) < Date.now(), `${s.name} Expires is in the past`);
      assert.equal(Boolean(s.attrs.secure), scheme === 'https', `${s.name} Secure only on https`);
    }
  }
});

function world() {
  const db = createDb(sqliteAdapter(new DatabaseSync(':memory:')));
  const jars = {};
  const b = async (method, href, { body, headers = {}, gateway = false } = {}) => {
    const u = new URL(href);
    const jar = (jars[u.host] ??= new Map());
    const h = { 'cf-connecting-ip': '198.51.100.7', ...headers };
    if (jar.size) h.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body !== undefined) h['content-type'] = 'application/json';
    const request = new Request(href, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    if (gateway) markFromSite(request);
    const res = await handleApi(request, db, { env, now: () => 1_800_000_000_000 });
    for (const c of res.headers.getSetCookie()) {
      const { name, value, attrs } = parse(c);
      if (!value || attrs['max-age'] === '0') jar.delete(name);
      else jar.set(name, value);
    }
    return { res, status: res.status, location: res.headers.get('location') };
  };
  b.jar = (host) => jars[host] ?? new Map();
  return { db, b };
}

async function signedIn(b) {
  const res = await b('POST', `${APP}/api/accounts`, {
    body: { name: 'Ana', email: 'ana@x.org', password: 'correct horse battery' },
    headers: { origin: SITE },
  });
  assert.equal(res.status, 201);
  const token = new URL((await res.res.json()).signInUrl).hash.slice(1);
  assert.equal((await b('POST', `${APP}/api/login`, { body: { token } })).status, 200);
  assert.ok(b.jar('stoareads.app').has('stoa_session'));
}

test('GET stoareads.app/api/logout?to= ends the session, clears the cookies and goes back to the .com address', async () => {
  const { db, b } = world();
  await signedIn(b);
  const to = `${SITE}/me/books?view=covers`;
  const out = await b('GET', `${APP}/api/logout?to=${encodeURIComponent(to)}`);
  assert.equal(out.status, 302);
  assert.equal(out.location, to);
  assert.equal(out.res.headers.get('cache-control'), 'private, no-store');
  const cleared = out.res.headers.getSetCookie().map(parse);
  assert.deepEqual(
    cleared.map((c) => c.name),
    ['stoa_session', 'stoa_state', 'stoa_seen'],
  );
  assert.ok(cleared.some((c) => c.name === 'stoa_session' && c.attrs.secure && c.attrs['max-age'] === '0'));
  assert.equal(b.jar('stoareads.app').has('stoa_session'), false);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM sessions')).n, 0);
  assert.equal((await b('GET', `${APP}/api/me`)).status, 401);
});

test('the way back only ever goes to stoareads.com; anything else lands on its home', () => {
  for (const [to, back] of [
    [`${SITE}/`, `${SITE}/`],
    [`${SITE}/clubs/abc?x=1#y`, `${SITE}/clubs/abc?x=1#y`],
    [null, `${SITE}/`],
    ['', `${SITE}/`],
    ['/me', `${SITE}/`],
    ['//evil.com/', `${SITE}/`],
    ['https://evil.com/', `${SITE}/`],
    ['https://stoareads.com.evil.com/', `${SITE}/`],
    ['https://user:pw@stoareads.com/', `${SITE}/`],
    ['http://stoareads.com/', `${SITE}/`],
    ['javascript:alert(1)', `${SITE}/`],
    [`${APP}/me`, `${SITE}/`],
    ['https://www.stoareads.com/', `${SITE}/`],
  ])
    assert.equal(logoutBack(to, SITE), back, String(to));
});

test('the navigation sign-out answers only on stoareads.app itself: not through the site, not on cltbb.com', async () => {
  const { b } = world();
  await signedIn(b);
  assert.equal((await b('GET', `${SITE}/api/logout?to=${SITE}/`, { gateway: true })).status, 404);
  assert.equal((await b('GET', 'https://cltbb.com/api/logout')).status, 404);
  assert.ok(b.jar('stoareads.app').has('stoa_session'), 'still signed in on .app');
});

test('a prefetch or prerender of the sign-out link changes nothing: 503, no cookies, still signed in (Forge)', async () => {
  const { db, b } = world();
  await signedIn(b);
  for (const headers of [{ 'sec-purpose': 'prefetch' }, { 'sec-purpose': 'prefetch;prerender' }, { purpose: 'prefetch' }]) {
    const res = await b('GET', `${APP}/api/logout?to=${encodeURIComponent(`${SITE}/`)}`, { headers });
    assert.equal(res.status, 503, JSON.stringify(headers));
    assert.equal(res.res.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(res.res.headers.getSetCookie(), []);
    assert.equal(res.location, null);
  }
  assert.ok(b.jar('stoareads.app').has('stoa_session'));
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM sessions')).n, 1);
  assert.equal((await b('GET', `${APP}/api/me`)).status, 200);
});
