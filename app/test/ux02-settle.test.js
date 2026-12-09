import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { createDb, sqliteAdapter } from '../src/db.js';
import { SESSION_COOKIE } from '../src/auth.js';
import { MEMBER_CLUB_FALLBACK } from '../src/share.js';
import { ONE_SITE_HEADER } from '../src/one-site.js';
import { siteGateway } from '../src/worker.js';

// UX-02 (sprint-6/UX-AUDIT.md): pages that moved after they were drawn. Settings' Account dropped 405 px when the
// reading-page card came in, and /clubs drew the page at the top, then put the club's masthead and tabs above it.

const pub = (f) => readFileSync(new URL(`../public${f}`, import.meta.url), 'utf8');
const app = pub('/app.js');
const reading = pub('/reading-page.js');

function world() {
  const db = createDb(sqliteAdapter(new DatabaseSync(':memory:')));
  const env = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app' };
  let cookie = '';
  const call = async (method, path, body) => {
    const headers = { 'cf-connecting-ip': '198.51.100.7', origin: 'https://stoareads.app' };
    if (cookie) headers.cookie = cookie;
    if (body) headers['content-type'] = 'application/json';
    const res = await handleApi(
      new Request(`https://stoareads.app${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }),
      db,
      { env, now: () => 1_800_000_000_000 },
    );
    for (const c of res.headers.getSetCookie()) if (c.startsWith(`${SESSION_COOKIE}=`)) cookie = c.split(';')[0];
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
  };
  return { call };
}

test('GET /api/me/reader: the caller’s own reading page, the same as My books gives, never stored', async () => {
  const w = world();
  assert.equal((await w.call('GET', '/api/me/reader')).status, 401);
  const made = await w.call('POST', '/api/accounts', { name: 'Ana Lima', email: 'ana@x.org', password: 'correct horse battery' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await w.call('POST', '/api/login', { token: new URL(made.body.signInUrl).hash.slice(1) });
  const res = await w.call('GET', '/api/me/reader');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal(res.headers.get('vary'), 'Cookie');
  assert.deepEqual(Object.keys(res.body), ['reader']);
  assert.deepEqual(res.body.reader, (await w.call('GET', '/api/me/books')).body.reader);
  assert.equal(res.body.reader.handle, 'ana-lima');
  assert.equal(res.body.reader.public, true, 'public by default (Rowan, Nov 23 2026)');
  // After a change, it says what was saved.
  await w.call('PATCH', '/api/me/reader', { public: false });
  assert.equal((await w.call('GET', '/api/me/reader')).body.reader.public, false);
});

test('Settings draws the reading-page card with the page, from a reader read before it, so Account never moves', () => {
  const page = app.slice(app.indexOf('async function settingsPage'), app.indexOf('function emailUpdatesCard'));
  // From its own small module (reading-page.js), not reading.js, so Settings doesn't wait for My Shelf (speed-app).
  assert.match(
    page,
    /const \[club, reader, \{ readingPageSection \}, sl\] = await Promise\.all\(\[[\s\S]*?card\.then\(\(m\) => m\.readingPageReader\(\)\),\s*card,\s*layout,\s*\]\);/,
  );
  assert.doesNotMatch(page, /readingMod\(\)/);
  assert.match(page, /readingPageSection\(me, reader\),\s*sl\.tasteSection\(\),\s*accountSection\(/);
  assert.match(page, /const card = import\('\.\/reading-page\.js'\);/);
  assert.ok(page.indexOf('readingPageReader()') < page.indexOf('render('), 'read before the page is drawn');
  const section = reading.slice(reading.indexOf('export const readingPageReader'), reading.indexOf('/** Your reading page: who'));
  assert.match(section, /api\('GET', '\/api\/me\/reader'\)/);
  assert.doesNotMatch(section, /\/api\/me\/books/, 'not every book just for the card');
  assert.match(section, /if \(!reader\) return null;/);
});

test('/clubs with a club goes on to /club before the header is drawn; with none, it is the way into one', () => {
  const route = app.slice(app.indexOf('async function routeTo'));
  const early = route.indexOf("if (BASE && path === '/clubs' && me?.club) {");
  const header = route.indexOf('setHeader(me?.member, Boolean(me?.club)');
  assert.ok(early > 0 && header > early, 'before setHeader');
  assert.match(
    route,
    /if \(BASE && path === '\/clubs' && me\) return \(await lobbyMod\(\)\)\.noClubPage\(me, \{ render, navigate, config \}\);/,
  );
});

test('in the mode, /clubs holds the club’s room and look from the first paint for a member in a club only', async () => {
  const shell = pub('/index.html');
  const now = Date.now();
  const inClub = { created_at: now - 1000, last_seen_at: now - 1000, club_id: 'c1' };
  // One stub for every call: the gateway keeps the database it was first given for the isolate's life.
  let row = inClub;
  const DB = {
    prepare: (sql) => {
      const b = {
        first: async () => (/sessions?\b/i.test(sql) ? row : null),
        all: async () => ({ results: [] }),
        run: async () => ({ results: [] }),
      };
      return { ...b, bind: () => b };
    },
    batch: async () => [],
    exec: async () => {},
  };
  const ASSETS = {
    fetch: async (u) =>
      new URL(typeof u === 'string' || u instanceof URL ? u : u.url).pathname === '/'
        ? new Response(shell, { headers: { 'content-type': 'text/html' } })
        : new Response('nf', { status: 404 }),
  };
  const page = async (path, { cookie = true, as = inClub } = {}) => {
    row = as;
    const res = await siteGateway(
      new Request(`https://stoareads.com${path}`, {
        headers: { [ONE_SITE_HEADER]: '1', ...(cookie ? { cookie: `${SESSION_COOKIE}=abc` } : {}) },
      }),
      { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app', ONE_SITE: 'on', ASSETS, DB },
      { waitUntil() {} },
    );
    return res.text();
  };
  // C9: /clubs alone is Your clubs, no one club's page; a just-joined arrival (?joined) goes on to the club.
  assert.doesNotMatch(await page('/clubs'), /class="club-space"|data-club-brand/, '/clubs alone');
  for (const p of ['/clubs?joined', '/clubs/?joined']) {
    const html = await page(p);
    assert.ok(html.includes(MEMBER_CLUB_FALLBACK), p);
    assert.match(html, /<main id="main" class="club-space"/);
    assert.match(html, /href="\/api\/brand\.css\?scope=club" data-club-brand/);
  }
  // In no club: the plain member paint and Stoa's look, as before. Signed out: neither.
  const none = await page('/clubs', { as: { ...inClub, club_id: '' } });
  // Its first paint says where you are (R3-107 follow-up): the way into a club, or Your clubs for a member in one.
  assert.ok(
    none.includes('<div class="hosted-first"><section class="porch-head lobby-head"><h1>Clubs</h1>'),
    none.slice(none.indexOf('<main'), none.indexOf('<main') + 400),
  );
  assert.ok(
    (await page('/clubs')).includes(
      '<div class="hosted-first"><section class="narrow your-clubs-page"><h1>Your clubs</h1></section></div>',
    ),
  );
  assert.ok(!none.includes('club-first'));
  assert.doesNotMatch(none, /class="club-space"|data-club-brand/);
  const out = await page('/clubs', { cookie: false });
  assert.doesNotMatch(out, /club-first|class="club-space"|data-club-brand/);
  // The other /clubs pages that belong to no one club are unchanged.
  for (const p of ['/clubs/new', '/clubs/join']) assert.doesNotMatch(await page(p), /club-first|class="club-space"/, p);
});
