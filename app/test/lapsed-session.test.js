import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { createDb, sqliteAdapter } from '../src/db.js';
import { markFromSite } from '../src/site-session.js';
import { ONE_SITE_HEADER, markOneSite } from '../src/one-site.js';

// the owner’s P1 (16:00 UTC Nov 15): signed in on stoareads.com, the header's Clubs menu said "We couldn't load your clubs"
// and My Shelf wouldn't open. Two guards: every signed-in GET under /api/me answers on stoareads.com in the one-site
// mode with no club header (in a club and in none), and a browser whose session is gone is told so, with its session
// cookie and the stoa_state hint cleared, so it draws signed out instead of failing in place.

const SITE = 'https://stoareads.com';
const APP = 'https://stoareads.app';
const env = { SITE_URL: SITE, APP_URL: APP, ONE_SITE: 'on' };
const NOW = 1_800_000_000_000;

/** The account's own reads that stoareads.com's pages and menus make (site/*.js, public/*.js). */
export const ME_READS = [
  '/api/me',
  '/api/me/books',
  '/api/me/clubs',
  '/api/me/clubs-reading',
  '/api/me/today',
  '/api/me/taste',
  '/api/me/reader',
  '/api/me/sessions',
  '/api/me/identities',
  '/api/me/delete-preview',
];

function world() {
  const db = createDb(sqliteAdapter(new DatabaseSync(':memory:')));
  const jar = new Map();
  const call = async (method, path, { body, via = 'one', cookies } = {}) => {
    const h = { 'cf-connecting-ip': '198.51.100.7', origin: via === 'one' ? SITE : APP };
    if (via === 'one') h[ONE_SITE_HEADER] = '1';
    const all = cookies ?? jar;
    if (all.size) h.cookie = [...all.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body !== undefined) h['content-type'] = 'application/json';
    const request = new Request(`${via === 'one' ? SITE : APP}${path}`, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (via === 'one') {
      markFromSite(request);
      markOneSite(request, env);
    }
    const res = await handleApi(request, db, { env, now: () => NOW });
    const set = res.headers.getSetCookie();
    if (!cookies)
      for (const c of set) {
        const [pair] = c.split('; ');
        const name = pair.slice(0, pair.indexOf('='));
        const value = pair.slice(name.length + 1);
        if (!value || /Max-Age=0/.test(c)) jar.delete(name);
        else jar.set(name, value);
      }
    const text = await res.text();
    let parsed = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, body: parsed, set };
  };
  return { db, jar, call };
}

async function signedIn(w, { club = true } = {}) {
  const made = await w.call('POST', '/api/accounts', {
    body: { name: 'Ana', email: 'ana@x.org', password: 'correct horse battery' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const login = await w.call('POST', '/api/login', { body: { token: new URL(made.body.signInUrl).hash.slice(1) } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal(w.jar.get('stoa_state'), 'in', 'signing in on stoareads.com sets the hint');
  if (club) {
    const res = await w.call('POST', '/api/me/clubs', { body: { clubName: 'Night Owls', timezone: 'UTC' } });
    assert.ok(res.status < 300, JSON.stringify(res.body));
  }
}

for (const club of [true, false]) {
  test(`one site, signed in ${club ? 'in a club' : 'in no club'}: every account read answers with no club header`, async () => {
    const w = world();
    await signedIn(w, { club });
    for (const path of ME_READS) {
      const res = await w.call('GET', path);
      assert.ok(res.status === 200, `${path}: ${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(
        res.set.some((c) => c.startsWith('stoa_session=;')),
        false,
        `${path} keeps the session`,
      );
    }
    const { clubs } = (await w.call('GET', '/api/me/clubs')).body;
    assert.equal(clubs.length, club ? 1 : 0);
  });
}

test('a lapsed session: the 401 clears the session cookie and stoa_state, so the next page draws signed out', async () => {
  const w = world();
  await signedIn(w);
  // The session ends somewhere else (another device signed out everywhere, a sweep): the browser still has its cookie.
  await w.db.run('DELETE FROM sessions');
  for (const path of ['/api/me', '/api/me/clubs', '/api/me/books']) {
    const cookies = new Map(w.jar);
    const res = await w.call('GET', path, { cookies });
    assert.equal(res.status, 401, path);
    assert.ok(
      res.set.some((c) => /^stoa_session=;.*Max-Age=0/.test(c) && /HttpOnly/.test(c) && /Path=\//.test(c)),
      `${path}: ${res.set}`,
    );
    assert.ok(
      res.set.some((c) => /^stoa_state=;.*Max-Age=0/.test(c)),
      `${path} clears the hint: ${res.set}`,
    );
  }
  // The app's own address clears the session cookie the same way.
  const app = await w.call('GET', '/api/me/clubs', {
    via: 'app',
    cookies: new Map([['stoa_session', w.jar.get('stoa_session')]]),
  });
  assert.equal(app.status, 401);
  assert.ok(app.set.some((c) => c.startsWith('stoa_session=;')));
  assert.equal(
    app.set.some((c) => c.startsWith('stoa_state=')),
    false,
    'no hint to clear when none was sent',
  );
});

test('a 401 while the session is fine clears nothing (a wrong password, say)', async () => {
  const w = world();
  await signedIn(w);
  const wrong = await w.call('POST', '/api/me/reauth', { body: { password: 'not it at all' } });
  assert.ok(wrong.status >= 400, JSON.stringify(wrong.body));
  assert.equal(
    wrong.set.some((c) => c.startsWith('stoa_session=;') || c.startsWith('stoa_state=;')),
    false,
    String(wrong.set),
  );
  assert.equal((await w.call('GET', '/api/me')).status, 200, 'still signed in');
});

test('signed out with no cookie: a plain 401, nothing to clear', async () => {
  const w = world();
  const res = await w.call('GET', '/api/me/clubs');
  assert.equal(res.status, 401);
  assert.deepEqual(
    res.set.filter((c) => /^stoa_(session|state)=/.test(c)),
    [],
  );
});

test('a lapsed-session check that errors clears nothing (fails closed)', async () => {
  const w = world();
  await signedIn(w);
  await w.db.run('DELETE FROM sessions');
  const first = w.db.first.bind(w.db);
  w.db.first = async (sql, params) => {
    if (/SELECT 1 AS ok FROM sessions/.test(sql)) throw new Error('D1 down');
    return first(sql, params);
  };
  const res = await w.call('GET', '/api/me/clubs', { cookies: new Map(w.jar) });
  assert.equal(res.status, 401);
  assert.deepEqual(
    res.set.filter((c) => /^stoa_(session|state)=;/.test(c)),
    [],
  );
});

test('only the hint left (no session cookie): the 401 clears stoa_state, so the page stops drawing signed in (P0, Nov 15)', async () => {
  const w = world();
  for (const path of ['/api/me', '/api/me/clubs']) {
    const res = await w.call('GET', path, { cookies: new Map([['stoa_state', 'in']]) });
    assert.equal(res.status, 401, path);
    assert.ok(
      res.set.some((c) => /^stoa_state=;.*Max-Age=0/.test(c) && /Path=\//.test(c)),
      `${path}: ${res.set}`,
    );
    assert.equal(
      res.set.some((c) => c.startsWith('stoa_session=')),
      false,
      'no session cookie to clear',
    );
  }
});
