import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { createDb, sqliteAdapter } from '../src/db.js';
import { markFromSite, siteAllowed } from '../src/site-session.js';
import { sha256 } from '../src/auth.js';
import { siteGateway } from '../src/worker.js';

// WS-25 (the owner’s yes): one sign-in across stoareads.app and stoareads.com, to Forge's R1-R9
// (com-sprint-2/SECURITY-AUTH-forge.md). Two browsers' worth of cookies, one per site, like a real one.

const APP = 'https://stoareads.app';
const SITE = 'https://stoareads.com';
const env = { SITE_URL: SITE, APP_URL: APP, CLUB_SITES: JSON.stringify({ 'cltbb.com': { club: 'c1' } }) };

function world({ now = () => 1_800_000_000_000, extraEnv = {}, fetchImpl } = {}) {
  const db = createDb(sqliteAdapter(new DatabaseSync(':memory:')));
  // One browser: a cookie jar per host.
  const browser = (ip = '198.51.100.7') => {
    const jars = {};
    const call = async (method, href, { body, headers = {}, gateway = false } = {}) => {
      const u = new URL(href);
      const jar = (jars[u.host] ??= new Map());
      const h = { 'cf-connecting-ip': ip, ...headers };
      // A cookie with a Path is sent only under it.
      const cookie = [...jar.entries()].filter(([, c]) => u.pathname.startsWith(c.path)).map(([k, c]) => `${k}=${c.value}`);
      if (cookie.length) h.cookie = cookie.join('; ');
      if (body !== undefined) h['content-type'] = 'application/json';
      const request = new Request(href, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      if (gateway) markFromSite(request);
      const res = await handleApi(request, db, { env: { ...env, ...extraEnv }, now, fetchImpl });
      for (const c of res.headers.getSetCookie()) {
        const [pair, ...attrs] = c.split('; ');
        const name = pair.slice(0, pair.indexOf('='));
        const value = pair.slice(name.length + 1);
        const path = (attrs.find((a) => a.startsWith('Path=')) || 'Path=/').slice(5);
        if (!value || /Max-Age=0/.test(c)) jar.delete(name);
        else jar.set(name, { value, path, raw: c });
      }
      const text = await res.text();
      return { res, status: res.status, location: res.headers.get('location'), body: text ? JSON.parse(text) : null };
    };
    call.jar = (host) => jars[host] ?? new Map();
    return call;
  };
  return { db, browser };
}

async function signedUp(db, b) {
  // A member and a session on stoareads.app, as a sign-in leaves them.
  const res = await b('POST', `${APP}/api/accounts`, {
    body: { name: 'Ana', email: 'ana@x.org', password: 'correct horse battery' },
    headers: { origin: SITE },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const token = new URL(res.body.signInUrl).hash.slice(1);
  assert.equal((await b('POST', `${APP}/api/login`, { body: { token } })).status, 200);
  assert.ok(b.jar('stoareads.app').has('stoa_session'));
}

/** Runs start → hand-off → claim the way the browser would, and returns each step. */
async function flow(b, to = '/book/spqr') {
  const start = await b('GET', `${SITE}/api/session/start?to=${encodeURIComponent(to)}`, { gateway: true });
  const handoff = start.location && (await b('GET', start.location));
  const code = handoff?.location?.startsWith(`${SITE}/session#code=`) ? handoff.location.split('#code=')[1] : null;
  const claim =
    code && (await b('POST', `${SITE}/api/session/claim`, { body: { code }, headers: { origin: SITE }, gateway: true }));
  return { start, handoff, code, claim };
}

test('R1: start sets a browser nonce and sends it to the app; the hand-off puts the code only in a fragment', async () => {
  const { db, browser } = world();
  const b = browser();
  await signedUp(db, b);
  const { start, handoff, code, claim } = await flow(b);
  assert.equal(start.status, 302);
  assert.match(start.location, /^https:\/\/stoareads\.app\/api\/session\/handoff\?state=[A-Za-z0-9]{32}&to=%2Fbook%2Fspqr$/);
  const nonce = start.res.headers.getSetCookie()[0];
  assert.match(nonce, /^stoa_handoff=[A-Za-z0-9]{32}; Path=\/api\/session; HttpOnly; SameSite=Lax; Max-Age=300; Secure$/);
  assert.equal(handoff.status, 302);
  assert.match(handoff.location, /^https:\/\/stoareads\.com\/session#code=[A-Za-z0-9]{32}$/);
  // Only hashes are stored.
  const row = await db.first('SELECT * FROM site_handoffs');
  assert.equal(row, null, 'used up by the claim');
  assert.equal(claim.status, 200);
  assert.deepEqual(claim.body, { to: '/book/spqr' });
  // stoareads.com now has its own host-only, HttpOnly, Lax session, and the header hint; the nonce is gone.
  const site = b.jar('stoareads.com');
  assert.match(
    site.get('stoa_session').raw,
    /^stoa_session=[A-Za-z0-9]{32}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/,
  );
  assert.doesNotMatch(site.get('stoa_session').raw, /Domain=/i);
  assert.match(site.get('stoa_state').raw, /^stoa_state=in; Path=\/; SameSite=Lax; Max-Age=\d+; Secure$/);
  assert.ok(!site.has('stoa_handoff'));
  assert.ok(code);
  // Same member on both sites, and their list is the same list.
  const me = await b('GET', `${SITE}/api/me`, { gateway: true });
  assert.equal(me.body.member.name, 'Ana');
  assert.equal(
    (
      await b('POST', `${SITE}/api/me/books`, {
        body: { title: 'SPQR', authors: ['Mary Beard'] },
        headers: { origin: SITE },
        gateway: true,
      })
    ).status,
    201,
  );
  const appList = await b('GET', `${APP}/api/me/books`);
  assert.deepEqual(
    appList.body.books.map((x) => x.title),
    ['SPQR'],
  );
});

test('R3: Next up reordered on stoareads.com is the same order on stoareads.app, and For you reads through (L4)', async () => {
  // A model key that is never used: GET never calls a model, and no POST is made here.
  const { db, browser } = world({ extraEnv: { ANTHROPIC_API_KEY: 'test-key-never-sent' } });
  const b = browser();
  await signedUp(db, b);
  await flow(b);
  const add = async (title) =>
    (
      await b('POST', `${SITE}/api/me/books`, {
        body: { title, authors: ['A. Writer'], shelf: 'want' },
        headers: { origin: SITE },
        gateway: true,
      })
    ).body.book.id;
  const ids = [await add('One'), await add('Two'), await add('Three')];
  const put = await b('PUT', `${SITE}/api/me/books/order`, {
    body: { ids: [ids[2], ids[0], ids[1]] },
    headers: { origin: SITE },
    gateway: true,
  });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const want = (await b('GET', `${APP}/api/me/books`)).body.books.filter((x) => x.shelf === 'want');
  assert.deepEqual(
    want.map((x) => x.title),
    ['Three', 'One', 'Two'],
  );
  // The For you rail's read goes through too (the engine's order, no model), with the same answer the app page gets.
  const viaSite = await b('GET', `${SITE}/api/me/for-you`, { gateway: true });
  const viaApp = await b('GET', `${APP}/api/me/for-you`);
  assert.equal(viaSite.status, 200, JSON.stringify(viaSite.body));
  assert.deepEqual(viaSite.body, viaApp.body);
});

test('R3: Your taste on stoareads.com reads and sets only the subjects, dials and explore (website #390, #395)', async () => {
  const { db, browser } = world();
  const b = browser();
  await signedUp(db, b);
  await flow(b);
  // On stoareads.app the reader has an opinion, a shown event and a switch set: none of it may cross the binding.
  const app = (method, path, body) => b(method, `${APP}${path}`, { body, headers: { origin: APP } });
  assert.equal((await app('PUT', '/api/me/opinions/w:1491', { opinion: 'like', reasons: ['research'] })).status, 200);
  assert.equal((await app('POST', '/api/me/signals', { events: [{ kind: 'shown', book: 'w:1491' }] })).status, 200);
  assert.equal((await app('PATCH', '/api/me/taste', { more: ['history'], explore: true })).status, 200);
  const site = (method, path, body) => b(method, `${SITE}${path}`, { body, headers: { origin: SITE }, gateway: true });

  const read = await site('GET', '/api/me/taste');
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.deepEqual(Object.keys(read.body).sort(), ['explore', 'less', 'lessGenres', 'more', 'moreGenres', 'tune']);
  assert.deepEqual(read.body.more, ['history']);
  assert.equal(read.body.explore, true);

  const set = await site('PATCH', '/api/me/taste', { less: ['science'], tune: { depth: 1 } });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.deepEqual(Object.keys(set.body).sort(), ['explore', 'less', 'lessGenres', 'more', 'moreGenres', 'tune']);
  assert.deepEqual(set.body.less, ['science']);
  assert.equal(set.body.tune.depth, 1);

  // "Beyond your usual" is .com's to change too; it must be a boolean.
  const off = await site('PATCH', '/api/me/taste', { explore: false });
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.deepEqual(Object.keys(off.body).sort(), ['explore', 'less', 'lessGenres', 'more', 'moreGenres', 'tune']);
  assert.equal(off.body.explore, false);
  assert.equal((await site('PATCH', '/api/me/taste', { explore: 'yes' })).status, 400);

  // Genres (G4) cross too: exactly moreGenres and lessGenres, and nothing else new.
  const g = await site('PATCH', '/api/me/taste', { moreGenres: ['startups'], lessGenres: ['science'] });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.deepEqual([g.body.moreGenres, g.body.lessGenres, g.body.more], [['startups'], ['science'], ['business']]);
  for (const body of [
    { moreGenres: ['startups'], genres: ['history'] },
    { moreGenres: ['history'], subGenres: [] },
  ])
    assert.equal((await site('PATCH', '/api/me/taste', body)).status, 400, JSON.stringify(body));

  // Learning (personalize) and anything else are refused from .com, and nothing is written.
  for (const body of [{ personalize: false }, { explore: true, personalize: false }, { more: ['history'], shareWithClub: true }])
    assert.equal((await site('PATCH', '/api/me/taste', body)).status, 400, JSON.stringify(body));
  // Reset, club sharing and signals don't exist through the binding.
  assert.equal((await site('POST', '/api/me/taste/reset', {})).status, 404);
  assert.equal((await site('PATCH', '/api/me/club-taste', { share: true })).status, 404);
  assert.equal((await site('POST', '/api/me/signals', { events: [{ kind: 'shown', book: 'w:1491' }] })).status, 404);

  // The app still sees everything, with .com's change in it.
  const full = (await app('GET', '/api/me/taste')).body;
  assert.equal(full.explore, false);
  assert.equal(full.personalize, true);
  assert.deepEqual([full.lessGenres, full.less], [['science'], ['science', 'nature']]);
  assert.equal(full.tune.depth, 1);
  assert.equal(full.opinions.length, 1);
  assert.equal(full.events.shown, 1);
});

test('R1: a code from someone else’s hand-off signs nobody in (login CSRF), and a code works once', async () => {
  const { db, browser } = world();
  const attacker = browser('203.0.113.66');
  await signedUp(db, attacker);
  const start = await attacker('GET', `${SITE}/api/session/start?to=/`, { gateway: true });
  const handoff = await attacker('GET', start.location);
  const code = handoff.location.split('#code=')[1];
  // The victim's browser never started a hand-off: no nonce, so no session.
  const victim = browser('198.51.100.9');
  const claim = await victim('POST', `${SITE}/api/session/claim`, { body: { code }, headers: { origin: SITE }, gateway: true });
  assert.equal(claim.status, 400);
  assert.ok(!victim.jar('stoareads.com').has('stoa_session'));
  // The victim with a nonce of their own: still no, it isn't the one the code was made with.
  await victim('GET', `${SITE}/api/session/start?to=/`, { gateway: true });
  assert.equal(
    (await victim('POST', `${SITE}/api/session/claim`, { body: { code }, headers: { origin: SITE }, gateway: true })).status,
    400,
  );
  // And the attacker's own code is gone now: tried once, used up.
  assert.equal(
    (await attacker('POST', `${SITE}/api/session/claim`, { body: { code }, headers: { origin: SITE }, gateway: true })).status,
    400,
  );
});

test('a second claim with the same code fails, and so does one after 60 seconds', async () => {
  let t = 1_800_000_000_000;
  const { db, browser } = world({ now: () => t });
  const b = browser();
  await signedUp(db, b);
  const { code, claim } = await flow(b);
  assert.equal(claim.status, 200);
  await b('GET', `${SITE}/api/session/start?to=/`, { gateway: true });
  assert.equal(
    (await b('POST', `${SITE}/api/session/claim`, { body: { code }, headers: { origin: SITE }, gateway: true })).status,
    400,
  );
  const late = await b('GET', `${SITE}/api/session/start?to=/`, { gateway: true });
  const handoff = await b('GET', late.location);
  t += 61_000;
  const old = handoff.location.split('#code=')[1];
  assert.equal(
    (await b('POST', `${SITE}/api/session/claim`, { body: { code: old }, headers: { origin: SITE }, gateway: true })).status,
    400,
  );
});

test('claim takes only a same-origin JSON body with a code of the right shape', async () => {
  const { db, browser } = world();
  const b = browser();
  await signedUp(db, b);
  const start = await b('GET', `${SITE}/api/session/start?to=/`, { gateway: true });
  const code = (await b('GET', start.location)).location.split('#code=')[1];
  const post = (body, origin = SITE) =>
    b('POST', `${SITE}/api/session/claim`, { body, headers: origin ? { origin } : {}, gateway: true });
  assert.equal((await post({ code }, 'https://evil.example')).status, 403);
  assert.equal((await post({ code }, null)).status, 403);
  for (const bad of [{}, { code: 1 }, { code: `${code}x` }, { code: code.slice(1) }, { code: code.replace(/.$/, '0') }])
    assert.equal((await post(bad)).status, 400);
  // None of that used the code up, but a failed claim drops this browser's nonce, so the flow has to start again.
  assert.ok(await db.first('SELECT 1 FROM site_handoffs WHERE code_hash = ?', [await sha256(code)]));
  assert.ok(!b.jar('stoareads.com').has('stoa_handoff'));
  assert.equal((await post({ code })).status, 400);
});

test('R2: start and claim exist only through the binding; the hand-off only on stoareads.app', async () => {
  const { db, browser } = world();
  const b = browser();
  await signedUp(db, b);
  assert.equal((await b('GET', `${APP}/api/session/start?to=/`)).status, 404);
  assert.equal((await b('POST', `${APP}/api/session/claim`, { body: { code: 'x' }, headers: { origin: APP } })).status, 404);
  assert.equal((await b('GET', `${SITE}/api/session/handoff?state=x&to=/`, { gateway: true })).status, 404);
  // R8: never on a club's own address, and the binding never enters club-site mode.
  assert.equal((await b('GET', `https://cltbb.com/api/session/handoff?state=${'a'.repeat(32)}&to=/`)).status, 404);
  assert.equal((await b('GET', 'https://cltbb.com/api/me', { gateway: true })).status, 404);
});

test('R3: stoareads.com reaches only its short list of routes', async () => {
  for (const [m, p] of [
    ['GET', '/api/me'],
    ['GET', '/api/me/books'],
    ['POST', '/api/me/books'],
    ['DELETE', '/api/me/books/abc123'],
    ['PATCH', '/api/me/books/abc123'],
    ['PUT', '/api/me/books/order'],
    ['PUT', '/api/me/books/mode'],
    ['PUT', '/api/me/goal'],
    ['GET', '/api/me/for-you'],
    ['GET', '/api/me/taste'],
    ['PATCH', '/api/me/taste'],
    ['POST', '/api/logout'],
    ['GET', '/api/session/start'],
    ['POST', '/api/session/claim'],
  ])
    assert.ok(siteAllowed(m, p), `${m} ${p}`);
  for (const [m, p] of [
    ['PATCH', '/api/me'],
    ['DELETE', '/api/me'],
    ['POST', '/api/clubs'],
    ['POST', '/api/accounts'],
    ['POST', '/api/login'],
    ['GET', '/api/session/handoff'],
    ['PATCH', '/api/me/books/order'],
    ['DELETE', '/api/me/books/order'],
    ['GET', '/api/me/books/mode'],
    ['GET', '/api/me/goal'],
    ['DELETE', '/api/me/goal'],
    ['PATCH', '/api/me/books/mode'],
    ['DELETE', '/api/me/books/mode'],
    ['GET', '/api/me/books/next'],
    ['POST', '/api/me/books/next'],
    ['POST', '/api/me/for-you'],
    ['POST', '/api/me/taste'],
    ['PUT', '/api/me/taste'],
    ['DELETE', '/api/me/taste'],
    ['POST', '/api/me/taste/reset'],
    ['PATCH', '/api/me/club-taste'],
    ['POST', '/api/me/signals'],
    ['PUT', '/api/me/opinions/w:1491'],
    ['PUT', '/api/me/dismissals/w:1491'],
    ['GET', '/api/me/books/order'],
    ['PATCH', '/api/me/books'],
    ['PATCH', '/api/me/books/abc123/notes'],
    ['POST', '/api/me/books/import'],
    ['GET', '/api/health'],
    ['POST', '/api/ask'],
    ['GET', '/api/config'],
  ])
    assert.ok(!siteAllowed(m, p), `${m} ${p}`);
  const { browser } = world();
  const b = browser();
  for (const p of ['/api/clubs', '/api/accounts', '/api/health', '/api/config', '/api/recover'])
    assert.equal((await b('GET', `${SITE}${p}`, { gateway: true })).status, 404, p);
  // Anything but /api/ through the gateway is a 404 too: the site serves its own pages.
  assert.equal(
    (await siteGateway(new Request(`${SITE}/`), { DB: null }, { waitUntil() {} }).catch(() => null))?.status ?? 404,
    404,
  );
});

test('R5: every step answers no-store and no-referrer; `to` is checked at both ends and the stored one is used', async () => {
  const { db, browser } = world();
  const b = browser();
  await signedUp(db, b);
  const { start, handoff, claim } = await flow(b);
  for (const r of [start, handoff, claim]) {
    assert.equal(r.res.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.res.headers.get('referrer-policy'), 'no-referrer');
  }
  for (const bad of [
    '//evil.com',
    '/\\evil.com',
    '%2F%2Fevil.com',
    '/%2F%2Fevil.com',
    'https://stoareads.com.evil.com',
    'javascript:alert(1)',
    '',
  ]) {
    const s = await b('GET', `${SITE}/api/session/start?to=${encodeURIComponent(bad)}`, { gateway: true });
    assert.match(s.location, /&to=%2F$/, bad);
    // A hand-off asked straight for a bad `to` stores "/" instead.
    const h = await b(
      'GET',
      `${APP}/api/session/handoff?state=${new URL(s.location).searchParams.get('state')}&to=${encodeURIComponent(bad)}`,
    );
    const code = h.location.split('#code=')[1];
    const c = await b('POST', `${SITE}/api/session/claim`, { body: { code }, headers: { origin: SITE }, gateway: true });
    assert.deepEqual(c.body, { to: '/' }, bad);
  }
});

test('the hand-off without an app session sends the visitor to sign in, then straight back', async () => {
  const { browser } = world();
  const b = browser();
  const start = await b('GET', `${SITE}/api/session/start?to=/book/spqr`, { gateway: true });
  const h = await b('GET', start.location);
  assert.equal(h.status, 302);
  assert.match(h.location, /^\/site-sign-in\?state=[A-Za-z0-9]{32}&to=%2Fbook%2Fspqr$/);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(path === '\/site-sign-in'\) \{[\s\S]{0,300}location\.replace\(`\/api\/session\/handoff\?\$\{back\}`\)/);
  // A bad state never makes a code.
  assert.equal((await b('GET', `${APP}/api/session/handoff?state=short&to=/`)).location, `${SITE}/?signin=failed`);
});

test('R7: signing out on either site ends both sessions, and clears the site’s header hint', async () => {
  for (const where of ['site', 'app']) {
    const { db, browser } = world();
    const b = browser();
    await signedUp(db, b);
    assert.equal((await flow(b)).claim.status, 200);
    assert.equal((await db.first('SELECT COUNT(*) AS n FROM sessions')).n, 2);
    const out =
      where === 'site'
        ? await b('POST', `${SITE}/api/logout`, { headers: { origin: SITE }, gateway: true })
        : await b('POST', `${APP}/api/logout`, { headers: { origin: APP } });
    assert.equal(out.status, 200);
    assert.ok(out.res.headers.getSetCookie().some((c) => c.startsWith('stoa_state=;') && /Max-Age=0/.test(c)));
    assert.equal((await db.first('SELECT COUNT(*) AS n FROM sessions')).n, 0, where);
    assert.equal((await b('GET', `${APP}/api/me`)).status, 401);
    assert.equal((await b('GET', `${SITE}/api/me`, { gateway: true })).status, 401);
  }
});

test('R7: the claim links the new session to the app session that made it', async () => {
  const { db, browser } = world();
  const b = browser();
  await signedUp(db, b);
  const appHash = await sha256(b.jar('stoareads.app').get('stoa_session').value);
  await flow(b);
  const siteHash = await sha256(b.jar('stoareads.com').get('stoa_session').value);
  assert.equal((await db.first('SELECT parent FROM sessions WHERE token_hash = ?', [siteHash])).parent, appHash);
  // Signed out of the app since the code was made: the claim makes nothing.
  const start = await b('GET', `${SITE}/api/session/start?to=/`, { gateway: true });
  const code = (await b('GET', start.location)).location.split('#code=')[1];
  await db.run('DELETE FROM sessions WHERE token_hash = ?', [appHash]);
  assert.equal(
    (await b('POST', `${SITE}/api/session/claim`, { body: { code }, headers: { origin: SITE }, gateway: true })).status,
    400,
  );
});

test('R9: start and claim are limited per visitor, by the visitor’s own address through the binding', async () => {
  const { db, browser } = world();
  const b = browser('192.0.2.44');
  await signedUp(db, b);
  for (let i = 0; i < 20; i++) assert.equal((await b('GET', `${SITE}/api/session/start?to=/`, { gateway: true })).status, 302);
  assert.equal((await b('GET', `${SITE}/api/session/start?to=/`, { gateway: true })).status, 429);
  // Someone else, at another address, isn't held up.
  assert.equal((await browser('192.0.2.45')('GET', `${SITE}/api/session/start?to=/`, { gateway: true })).status, 302);
});

test('main.js exposes SiteGateway as a named entrypoint, and the Worker runs from it', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /export class SiteGateway extends WorkerEntrypoint \{/);
  assert.match(main, /return siteGateway\(request, this\.env, this\.ctx\);/);
  assert.match(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /^main = "src\/main\.js"$/m);
});

test('a second sign-in from stoareads.com replaces the first .com session instead of leaving it behind', async () => {
  const { db, browser } = world();
  const b = browser();
  await signedUp(db, b);
  assert.equal((await flow(b)).claim.status, 200);
  assert.equal((await flow(b)).claim.status, 200);
  const rows = await db.all('SELECT parent FROM sessions');
  assert.equal(rows.filter((r) => r.parent).length, 1, 'one .com session');
  assert.equal(rows.filter((r) => !r.parent).length, 1, 'the app session is untouched');
});

test('the default entrypoint answers nothing under /api/ for the stoareads.com address', async () => {
  const { default: worker } = await import('../src/worker.js');
  const res = await worker.fetch(new Request(`${SITE}/api/me`), { SITE_URL: SITE }, { waitUntil() {} });
  assert.equal(res.status, 404);
  const www = await worker.fetch(new Request('https://www.stoareads.com/api/me'), { SITE_URL: SITE }, { waitUntil() {} });
  assert.equal(www.status, 404);
});

test('/site-sign-in passes only state and to back to the hand-off', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /new URLSearchParams\(\{ state: q\.get\('state'\) \|\| '', to: q\.get\('to'\) \|\| '\/' \}\)/);
  assert.doesNotMatch(app, /handoff\$\{location\.search\}/);
});

test('quiet hand-off: the claim leaves a "signed in here before" hint; a quiet try signs in with no prompt, or comes straight back', async () => {
  const { db, browser } = world();
  const b = browser();
  await signedUp(db, b);
  assert.equal((await flow(b)).claim.status, 200);
  assert.match(b.jar('stoareads.com').get('stoa_seen').raw, /^stoa_seen=1; Path=\/; SameSite=Lax; Max-Age=\d+; Secure$/);
  // The .com session is gone (ended elsewhere), the app one is still there: a quiet try signs .com in again.
  b.jar('stoareads.com').delete('stoa_session');
  b.jar('stoareads.com').delete('stoa_state');
  const start = await b('GET', `${SITE}/api/session/start?to=%2Fbook%2Fspqr&quiet=1`, { gateway: true });
  assert.match(
    start.location,
    /^https:\/\/stoareads\.app\/api\/session\/handoff\?state=[A-Za-z0-9]{32}&to=%2Fbook%2Fspqr&quiet=1$/,
  );
  const h = await b('GET', start.location);
  assert.match(h.location, /^https:\/\/stoareads\.com\/session#code=[A-Za-z0-9]{32}$/);
  const code = h.location.split('#code=')[1];
  const c = await b('POST', `${SITE}/api/session/claim`, { body: { code }, headers: { origin: SITE }, gateway: true });
  assert.deepEqual(c.body, { to: '/book/spqr' });
  // Signed out of the app too: the quiet try comes straight back to the page, with no sign-in screen and no code.
  const other = browser('198.51.100.9');
  const s2 = await other('GET', `${SITE}/api/session/start?to=%2Fbook%2Fspqr&quiet=1`, { gateway: true });
  const h2 = await other('GET', s2.location);
  assert.equal(h2.status, 302);
  assert.equal(h2.location, `${SITE}/book/spqr`);
  assert.equal(await db.first('SELECT * FROM site_handoffs'), null);
  // Without quiet, the same visitor still gets the sign-in screen.
  const s3 = await other('GET', `${SITE}/api/session/start?to=/`, { gateway: true });
  assert.match((await other('GET', s3.location)).location, /^\/site-sign-in\?/);
  // A quiet value other than 1 is not quiet.
  const s4 = await other('GET', `${SITE}/api/session/start?to=/&quiet=yes`, { gateway: true });
  assert.doesNotMatch(s4.location, /quiet/);
  // An explicit sign-out on .com clears the hint, so nothing signs it back in quietly.
  const out = await b('POST', `${SITE}/api/logout`, { headers: { origin: SITE }, gateway: true });
  assert.ok(out.res.headers.getSetCookie().some((x) => x.startsWith('stoa_seen=;') && /Max-Age=0/.test(x)));
  assert.ok(!b.jar('stoareads.com').has('stoa_seen'));
});

test('quiet tries have their own limit, never use up Sign in, and over it come straight back to the page (Forge, #217)', async () => {
  const { browser } = world();
  const b = browser('192.0.2.60');
  for (let i = 0; i < 20; i++) {
    const s = await b('GET', `${SITE}/api/session/start?to=%2Fbook%2Fspqr&quiet=1`, { gateway: true });
    assert.match(s.location, /^https:\/\/stoareads\.app\/api\/session\/handoff\?.*&quiet=1$/);
  }
  const over = await b('GET', `${SITE}/api/session/start?to=%2Fbook%2Fspqr&quiet=1`, { gateway: true });
  assert.equal(over.status, 302);
  assert.equal(over.location, `${SITE}/book/spqr`);
  // The visitor's own Sign in still works: quiet tries didn't count against it.
  const own = await b('GET', `${SITE}/api/session/start?to=/`, { gateway: true });
  assert.equal(own.status, 302);
  assert.match(own.location, /^https:\/\/stoareads\.app\/api\/session\/handoff\?state=/);
});

test('R3: the ask box on stoareads.com asks through the gateway, counted by the visitor and their account', async () => {
  // A stand-in for the model: never a real call. It answers with no picks.
  const fetchImpl = async () =>
    new Response(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: JSON.stringify({ picks: [] }) }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  const { db, browser } = world({ extraEnv: { ANTHROPIC_API_KEY: 'test-key-never-sent' }, fetchImpl });
  const b = browser('203.0.113.9');
  await signedUp(db, b);
  await flow(b);
  const keys = async () => (await db.all('SELECT key FROM rate_limits')).map((r) => r.key);
  const hashOf = (key) => sha256(`limit:${key}`);
  const before = await keys();
  const ask = (q, headers = {}) =>
    b('POST', `${SITE}/api/picks/ask`, { body: { q }, headers: { origin: SITE, ...headers }, gateway: true });

  const res = await ask('a history of the printing press');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.res.headers.get('access-control-allow-origin'), SITE);
  const added = (await keys()).filter((k) => !before.includes(k));
  // The same keys a direct ask from that visitor, signed in as that reader, would count under.
  assert.ok(added.includes(await hashOf('ask:ip:203.0.113.9')), 'the visitor’s own address');
  assert.ok(added.includes(await hashOf('ask:account:ana@x.org')), 'the reader’s account');
  assert.ok(!added.includes(await hashOf('ask:ip:unknown')));

  // Without the visitor's address, the gateway ask is refused, never counted in a shared "unknown" bucket.
  const bare = browser('');
  const noIp = await bare('POST', `${SITE}/api/picks/ask`, {
    body: { q: 'a history of the printing press, again' },
    headers: { origin: SITE, 'cf-connecting-ip': '' },
    gateway: true,
  });
  assert.equal(noIp.status, 403);
  assert.ok(!(await keys()).includes(await hashOf('ask:ip:unknown')));

  // Only POST: other methods through the gateway are still a 404 there.
  assert.equal((await b('GET', `${SITE}/api/picks/ask`, { gateway: true })).status, 404);
});
