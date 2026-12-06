import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { oneRescue, siteTarget } from '../src/one-rescue.js';

const APP = { APP_URL: 'https://stoareads.app', SITE_URL: 'https://stoareads.com', ONE_SITE: 'canary' };
const IN = { cookie: 'stoa_one=1' };
const run = (path, { env = APP, headers = {}, method = 'GET', member } = {}) => {
  const req = new Request(new URL(path, 'https://stoareads.app'), { method, headers });
  return oneRescue(req, env, new URL(req.url), member ? { member } : undefined);
};
const at = (res) => res && res.headers.get('location');

test('/_one?in=1 sets a host-only stoa_one for a week and goes back to stoareads.com, never elsewhere', async () => {
  const res = await run('/_one?in=1');
  assert.equal(res.status, 302);
  assert.equal(at(res), 'https://stoareads.com/');
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const c = res.headers.get('set-cookie');
  assert.equal(c, 'stoa_one=1; Path=/; Max-Age=604800; Secure; HttpOnly; SameSite=Lax');
  assert.doesNotMatch(c, /Domain=/i);
  assert.equal(at(await run('/_one?in=1&back=/me/books')), 'https://stoareads.com/me/books');
  for (const back of ['//evil.com', 'https://evil.com', '/%2F%2Fevil.com', '/\\evil.com', 'evil.com', '/javascript:x'])
    assert.equal(at(await run(`/_one?in=1&back=${encodeURIComponent(back)}`)), 'https://stoareads.com/', back);
});

test('/_one?out=1 clears it; with ONE_SITE off, ?in=1 sets nothing', async () => {
  const out = await run('/_one?out=1', { headers: IN });
  assert.equal(at(out), 'https://stoareads.com/');
  assert.equal(out.headers.get('set-cookie'), 'stoa_one=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax');
  const off = await run('/_one?in=1', { env: { ...APP, ONE_SITE: 'off' } });
  assert.equal(at(off), 'https://stoareads.com/');
  assert.equal(off.headers.get('set-cookie'), null);
});

test('with the cookie, a page GET goes to its page on stoareads.com, or the home where .com has none (Forge)', async () => {
  for (const [from, to] of [
    // stoareads.com's own pages (class A) keep their path and query.
    ['/', '/'],
    ['/discover', '/discover'],
    ['/society', '/society'],
    ['/browse', '/browse'],
    ['/start', '/start'],
    ['/me/books?view=covers', '/me/books?view=covers'],
    ['/book/the-scout-mindset', '/book/the-scout-mindset'],
    // App pages .com shows from the shell (oneSitePage) keep theirs.
    ['/settings', '/settings'],
    ['/login/link?to=%2Fme', '/login/link?to=%2Fme'],
    ['/me/books/AbC123', '/me/books/AbC123'],
    ['/me/edit', '/me/edit'],
    ['/join/AbC123', '/join/AbC123'],
    ['/@ana', '/@ana'],
    ['/for-you', '/for-you'],
    ['/settings/', '/settings'],
    // App-only addresses .com has no page for go home, without their query.
    ['/me', '/'],
    ['/taste', '/'],
    ['/home', '/'],
    ['/nope?x=1', '/'],
    ['/book/Not_A_Slug', '/'],
  ]) {
    assert.equal(await siteTarget(new URL(from, 'https://stoareads.app')), to, from);
    const res = await run(from, { headers: IN });
    assert.equal(res.status, 302, from);
    assert.equal(at(res), `https://stoareads.com${to}`, from);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('set-cookie'), null);
  }
  assert.equal((await run('/me', { headers: IN, method: 'HEAD' })).status, 302);
});

test("a club page goes to its /clubs/<id> address, from this address's session, or to /clubs", async () => {
  const member = async () => ({ club_id: 'gkqfrNGyAB' });
  assert.equal(at(await run('/club', { headers: IN, member })), 'https://stoareads.com/clubs/gkqfrNGyAB');
  assert.equal(
    at(await run('/gatherings/abc', { headers: IN, member })),
    'https://stoareads.com/clubs/gkqfrNGyAB/gatherings/abc',
  );
  assert.equal(at(await run('/rankings', { headers: IN, member })), 'https://stoareads.com/clubs/gkqfrNGyAB/ranking');
  assert.equal(at(await run('/shelf', { headers: IN })), 'https://stoareads.com/clubs');
  const broken = async () => {
    throw new Error('no db');
  };
  assert.equal(at(await run('/club', { headers: IN, member: broken })), 'https://stoareads.com/clubs');
});

test('nothing changes without the cookie, with ONE_SITE off, for /api, for writes, or on any other address', async () => {
  assert.equal(await run('/me'), null);
  assert.equal(await run('/me', { headers: { cookie: 'stoa_one=0' } }), null);
  assert.equal(await run('/me', { headers: IN, env: { ...APP, ONE_SITE: 'off' } }), null);
  assert.equal(await run('/me', { headers: IN, env: { ...APP, ONE_SITE: 'bogus' } }), null);
  for (const p of ['/api/me', '/api/auth/google/callback?code=x', '/api/_one'])
    assert.equal(await run(p, { headers: IN }), null, p);
  assert.equal(await run('/me', { headers: IN, method: 'POST' }), null);
  // The off-mode sign-in handoff from .com always finishes here (Vera, #360).
  for (const p of ['/site-sign-in', '/site-sign-in/', '/site-sign-in?to=%2Fme'])
    assert.equal(await run(p, { headers: IN }), null, p);
  for (const origin of ['https://cltbb.com', 'https://stoa.example.workers.dev', 'https://stoareads.com']) {
    for (const p of ['/club', '/_one?in=1']) {
      const req = new Request(`${origin}${p}`, { headers: IN });
      assert.equal(await oneRescue(req, APP, new URL(req.url)), null, `${origin}${p}`);
    }
  }
  // A self-hosted Stoa (no SITE_URL) never sends anyone anywhere.
  assert.equal(await run('/me', { headers: IN, env: { APP_URL: 'https://stoareads.app', ONE_SITE: 'on' } }), null);
});

test('the Worker answers the rescue before the shell; cltbb.com still gets its own page', async () => {
  const shell = '<!doctype html><html><head><!-- share --><!-- /share --></head><body></body></html>';
  const env = {
    ...APP,
    ASSETS: { fetch: async () => new Response(shell, { headers: { 'content-type': 'text/html' } }) },
    DB: {
      prepare() {
        throw new Error('no database here');
      },
    },
  };
  const log = console.error;
  console.error = () => {};
  try {
    const res = await worker.fetch(new Request('https://stoareads.app/me/books', { headers: IN }), env, { waitUntil() {} });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), 'https://stoareads.com/me/books');
    const club = await worker.fetch(new Request('https://stoareads.app/club', { headers: IN }), env, { waitUntil() {} });
    assert.equal(club.headers.get('location'), 'https://stoareads.com/clubs');
    const hop = await worker.fetch(new Request('https://stoareads.app/_one?in=1'), env, { waitUntil() {} });
    assert.equal(hop.status, 302);
    const plain = await worker.fetch(new Request('https://stoareads.app/me/shelf'), env, { waitUntil() {} });
    assert.equal(plain.status, 200);
    // My books is now My Shelf: off the rescue, an old address answers 301 to its new one, query kept.
    const old = await worker.fetch(new Request('https://stoareads.app/me/books/AbC123?from=home'), env, { waitUntil() {} });
    assert.equal(old.status, 301);
    assert.equal(old.headers.get('location'), '/me/shelf/AbC123?from=home');
    const cltbb = await worker.fetch(new Request('https://cltbb.com/club', { headers: IN }), env, { waitUntil() {} });
    assert.notEqual(cltbb.status, 302);
  } finally {
    console.error = log;
  }
});

test('app.js: in one-site mode every link to a stoareads.com page is relative (Forge, Nov 13)', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /const onSite = \(path\) => \(BASE \? path : `\$\{config\.site\}\$\{path\}`\);/);
  assert.equal(src.match(/\$\{config\.site\}/g).length, 1, 'only onSite builds a stoareads.com address from config.site');
  assert.doesNotMatch(src, /href: config\.site\b/);
});

test('ONE_SITE "on": every browser goes to stoareads.com, cookie or not, with the same exemptions (Forge)', async () => {
  const ON = { ...APP, ONE_SITE: 'on' };
  for (const [from, to] of [
    ['/', '/'],
    ['/discover?x=1', '/discover?x=1'],
    ['/me', '/'],
    ['/club', '/clubs'],
  ]) {
    const res = await run(from, { env: ON });
    assert.equal(res.status, 302, from);
    assert.equal(at(res), `https://stoareads.com${to}`, from);
  }
  for (const p of ['/api/me', '/api/logout', '/api/auth/google/callback?code=x', '/site-sign-in', '/site-sign-in?to=%2F'])
    assert.equal(await run(p, { env: ON }), null, p);
  assert.equal(await run('/me', { env: ON, method: 'POST' }), null);
  for (const origin of ['https://cltbb.com', 'https://stoareads.com']) {
    const req = new Request(`${origin}/club`);
    assert.equal(await oneRescue(req, ON, new URL(req.url)), null, origin);
  }
  // canary still needs the cookie.
  assert.equal(await run('/discover'), null);
});
