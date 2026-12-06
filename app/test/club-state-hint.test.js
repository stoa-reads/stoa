// U13 (cltbb card 3): a club's own address skips /api/me with no one signed in, as
// stoareads.com does. Its shell keeps the stoa_state hint in step with the session cookie, so a member who signed in
// before this is never drawn signed out, and its sign-ins set the hint as .com's do. stoareads.app still always asks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SESSION_COOKIE } from '../src/auth.js';
import { STATE_COOKIE, stateHintFor } from '../src/site-session.js';
import { setup } from './helpers.js';
import { createLoginLink } from '../src/auth.js';

const req = (cookie, host = 'https://cltbb.example') => new Request(`${host}/`, { headers: cookie ? { cookie } : {} });

test('stateHintFor: a session with no hint sets it; a hint with no session is cleared; otherwise nothing', () => {
  assert.match(stateHintFor(req(`${SESSION_COOKIE}=abc`)), new RegExp(`^${STATE_COOKIE}=in; Path=/; SameSite=Lax; Max-Age=`));
  assert.match(stateHintFor(req(`${SESSION_COOKIE}=abc`)), /; Secure$/);
  assert.equal(stateHintFor(req(`${SESSION_COOKIE}=abc; ${STATE_COOKIE}=in`)), null);
  assert.equal(stateHintFor(req('')), null);
  assert.equal(stateHintFor(req('other=1')), null);
  assert.match(stateHintFor(req(`${STATE_COOKIE}=in`)), new RegExp(`^${STATE_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`));
});

async function shellAt(url, cookie) {
  const { default: worker } = await import('../src/worker.js');
  const shell = '<!doctype html><html><head><!-- share --><!-- /share -->\n  </head><body></body></html>';
  const env = {
    SITE_URL: 'https://stoareads.com',
    APP_URL: 'https://stoareads.app',
    CLUB_SITES: JSON.stringify({ 'cltbb.example': { club: 'gkqfrNGynQ' } }),
    ASSETS: { fetch: async () => new Response(shell, { headers: { 'content-type': 'text/html' } }) },
    DB: {
      prepare: () => {
        const b = { first: async () => null, all: async () => ({ results: [] }), run: async () => ({ results: [] }) };
        return { ...b, bind: () => b };
      },
      batch: async () => [],
      exec: async () => {},
    },
  };
  const res = await worker.fetch(new Request(url, { headers: cookie ? { cookie } : {} }), env, { waitUntil() {} });
  return { res, html: await res.text(), cookies: res.headers.getSetCookie() };
}

test("the club address's shell says it keeps the hint, and sets it for a member signed in before U13", async () => {
  const member = await shellAt('https://cltbb.example/club', `${SESSION_COOKIE}=abc`);
  assert.match(member.html, /<meta name="stoa-hint" content="state" \/>\n {2}<\/head>/);
  assert.equal(member.cookies.filter((c) => c.startsWith(`${STATE_COOKIE}=in;`)).length, 1);
  // Already hinted: no cookie to set. Signed out with a stale hint: it goes. Signed out, no hint: nothing.
  assert.equal((await shellAt('https://cltbb.example/club', `${SESSION_COOKIE}=abc; ${STATE_COOKIE}=in`)).cookies.length, 0);
  const stale = await shellAt('https://cltbb.example/', `${STATE_COOKIE}=in`);
  assert.ok(stale.cookies.some((c) => c.startsWith(`${STATE_COOKIE}=;`) && /Max-Age=0/.test(c)));
  const visitor = await shellAt('https://cltbb.example/');
  assert.match(visitor.html, /name="stoa-hint"/);
  assert.equal(visitor.cookies.filter((c) => c.startsWith(`${STATE_COOKIE}=`)).length, 0);
});

test('stoareads.app keeps no hint and says none, so it still always asks', async () => {
  const app = await shellAt('https://stoareads.app/club', `${SESSION_COOKIE}=abc`);
  assert.doesNotMatch(app.html, /stoa-hint/);
  assert.equal(app.cookies.filter((c) => c.startsWith(`${STATE_COOKIE}=`)).length, 0);
});

test("a sign-in on the club address sets the hint, as one on stoareads.com does; stoareads.app's doesn't", async () => {
  const env = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app' };
  const now = () => 1_800_000_000_000;
  const { db, person } = setup({ env, now });
  const res = await person({ origin: 'https://stoareads.com', 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name: 'Ana',
    email: 'ana@x.org',
  });
  assert.equal(res.status, 201, res.text);
  const ana = person();
  assert.equal((await ana('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  const club = (await ana('POST', '/api/me/clubs', { clubName: 'Books & Bourbon', timezone: 'UTC' })).body.club;
  env.CLUB_SITES = JSON.stringify({ 'club.test': { club: club.id } });
  const memberId = (await ana('GET', '/api/me')).body.member.id;
  const { handleApi } = await import('../src/api.js');
  const signIn = async (host) => {
    const token = await createLoginLink(db, memberId, now());
    const r = await handleApi(
      new Request(`${host}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: host },
        body: JSON.stringify({ token }),
      }),
      db,
      { env, now },
    );
    assert.equal(r.status, 200, host);
    return r.headers.getSetCookie();
  };
  assert.equal((await signIn('https://club.test')).filter((c) => c.startsWith(`${STATE_COOKIE}=in;`)).length, 1);
  assert.equal((await signIn('https://stoareads.app')).filter((c) => c.startsWith(`${STATE_COOKIE}=`)).length, 0);
});

test('readMe skips /api/me with no hint wherever the address keeps one (base.js STATE_HINTED)', () => {
  const base = readFileSync(new URL('../public/base.js', import.meta.url), 'utf8');
  assert.match(base, /export const STATE_HINTED =\n {2}Boolean\(BASE\) \|\|/);
  assert.match(base, /document\.querySelector\?\.\('meta\[name="stoa-hint"\]'\)\?\.content === 'state'/);
});
