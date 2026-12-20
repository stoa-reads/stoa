import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { createDb, sqliteAdapter } from '../src/db.js';
import { markFromSite } from '../src/site-session.js';
import { CLUB_NOT_FOUND_HEADER, ONE_SITE_HEADER, ONE_SITE_ROUTES, markOneSite } from '../src/one-site.js';
import { ACCOUNT_FAMILIES, ACCOUNT_ROUTES, CLUB_HEADER } from '../src/club-guard.js';
import { clearAskCache } from '../src/ask.js';
import { CLUB_MISSING, clubMissing, fromClubAddress, knownPath, oneSitePage, sameSite, toClubAddress } from '../public/routes.js';
import { siteGateway } from '../src/worker.js';
import { appSource } from './app-source.js';

// One site, step 1, PR C: club pages at stoareads.com/clubs/<id>/… (sprint-4/SPEC-CLUBS.md §A7) and the club guard
// (src/club-guard.js; Forge's terms). Ships with ONE_SITE "off".

const APP = 'https://stoareads.app';
const SITE = 'https://stoareads.com';
const baseEnv = { SITE_URL: SITE, APP_URL: APP };
const pub = (f) => readFileSync(new URL(`../public${f}`, import.meta.url), 'utf8');

/** One browser against one database: `via` 'one' is stoareads.com in the mode, 'app' is stoareads.app. */
function world({ flag = 'on', extraEnv = {}, fetchImpl } = {}) {
  const db = createDb(sqliteAdapter(new DatabaseSync(':memory:')));
  const env = { ...baseEnv, ONE_SITE: flag, ...extraEnv };
  const jar = new Map();
  const call = async (method, path, { body, club, via = 'one' } = {}) => {
    const base = via === 'one' ? SITE : APP;
    const h = { 'cf-connecting-ip': '198.51.100.7', origin: via === 'one' ? SITE : APP };
    if (via === 'one') h[ONE_SITE_HEADER] = '1';
    if (club !== undefined) h[CLUB_HEADER] = club;
    if (jar.size) h.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body !== undefined) h['content-type'] = 'application/json';
    const request = new Request(`${base}${path}`, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (via === 'one') {
      markFromSite(request);
      markOneSite(request, env);
    }
    const res = await handleApi(request, db, { env, fetchImpl, now: () => 1_800_000_000_000 });
    for (const c of res.headers.getSetCookie()) {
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
    return { status: res.status, body: parsed };
  };
  return { db, call };
}

/** Ana, signed in on stoareads.com in the mode, in two clubs. Returns their ids; the second is the open one. */
async function anaInTwoClubs(w) {
  const made = await w.call('POST', '/api/accounts', {
    body: { name: 'Ana', email: 'ana@x.org', password: 'correct horse battery' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const login = await w.call('POST', '/api/login', { body: { token: new URL(made.body.signInUrl).hash.slice(1) } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  for (const clubName of ['Night Owls', 'Atlas Readers']) {
    const res = await w.call('POST', '/api/me/clubs', { body: { clubName, timezone: 'UTC' } });
    assert.ok(res.status < 300, JSON.stringify(res.body));
  }
  const { clubs } = (await w.call('GET', '/api/me/clubs')).body;
  const open = clubs.find((c) => c.current);
  const other = clubs.find((c) => !c.current);
  assert.ok(open && other, JSON.stringify(clubs));
  return { open, other };
}

test('club addresses: each of the app’s club pages has one address under /clubs/<id>, and back', () => {
  const id = 'AbCdEfGh12';
  const pairs = {
    '/club': `/clubs/${id}`,
    '/club/about': `/clubs/${id}/about`,
    '/club/settings': `/clubs/${id}/settings`,
    '/gatherings': `/clubs/${id}/gatherings`,
    '/gatherings/new': `/clubs/${id}/gatherings/new`,
    '/gatherings/g1': `/clubs/${id}/gatherings/g1`,
    '/shelf': `/clubs/${id}/shelf`,
    '/shelf/nominate': `/clubs/${id}/shelf/nominate`,
    '/shelf/pick': `/clubs/${id}/shelf/pick`,
    '/rankings': `/clubs/${id}/ranking`,
    '/members': `/clubs/${id}/members`,
    '/members/m1': `/clubs/${id}/members/m1`,
    '/books/b1': `/clubs/${id}/books/b1`,
    '/votes/v1': `/clubs/${id}/votes/v1`,
  };
  for (const [inner, address] of Object.entries(pairs)) {
    assert.equal(knownPath(inner), true, inner);
    assert.equal(toClubAddress(inner, id), address);
    assert.deepEqual(fromClubAddress(address), { clubId: id, path: inner });
    assert.equal(oneSitePage(address), true, address);
    assert.equal(oneSitePage(`${address}/`), true, 'a trailing slash is the same page');
  }
  // "votes" keeps its name; "rankings" is "ranking" there.
  assert.equal(fromClubAddress(`/clubs/${id}/rankings`), null);
  assert.equal(fromClubAddress(`/clubs/${id}/next-book`), null);
  // Pages that are not a club's keep their own address.
  for (const p of ['/', '/me', '/me/books', '/settings', '/discover', '/clubs/new', '/explore', '/help'])
    assert.equal(toClubAddress(p, id), null, p);
  // No id, or something that isn't one: nothing is rewritten.
  for (const bad of [null, '', 'short', 'AbCdEfGh123', 'AbCdEfGh1/', 'new']) assert.equal(toClubAddress('/shelf', bad), null);
});

test('the fixed words new, join and open, and /clubs alone; anything else under /clubs is no page', () => {
  assert.deepEqual(fromClubAddress('/clubs'), { clubId: null, path: '/clubs' });
  assert.deepEqual(fromClubAddress('/clubs/new'), { clubId: null, path: '/clubs/new' });
  assert.deepEqual(fromClubAddress('/clubs/join'), { clubId: null, path: '/clubs/join' });
  assert.deepEqual(fromClubAddress('/clubs/open'), { clubId: null, path: '/explore' });
  for (const p of ['/clubs', '/clubs/new', '/clubs/join', '/clubs/open']) assert.equal(oneSitePage(p), true, p);
  // An id is exactly 10 letters and digits, so a fixed word can never be one.
  for (const word of ['new', 'join', 'open']) assert.notEqual(word.length, 10);
  for (const p of ['/clubs/short', '/clubs/AbCdEfGh123', '/clubs/AbCdEfGh1_', '/clubs/new/shelf', '/clubs/open/x']) {
    assert.equal(fromClubAddress(p), null, p);
    assert.equal(clubMissing(p), null, p);
    assert.equal(oneSitePage(p), false, p);
  }
});

test('an unknown address under a club is that club’s own "Page not found", never the site’s Home (UX-AUDIT-2 VA2)', () => {
  for (const p of [
    '/clubs/AbCdEfGh12/nope',
    '/clubs/AbCdEfGh12/nope/',
    '/clubs/AbCdEfGh12/rankings',
    '/clubs/AbCdEfGh12/club/settings',
    '/clubs/AbCdEfGh12/books',
    '/clubs/AbCdEfGh12/shelf/other',
    '/clubs/AbCdEfGh12/gatherings/a/b',
  ]) {
    assert.equal(fromClubAddress(p), null, p);
    assert.equal(clubMissing(p), 'AbCdEfGh12', p);
    assert.equal(oneSitePage(p), true, p);
  }
  // A real page is never "missing", and the not-found path is no page of its own, so the shell draws "Page not found".
  for (const p of ['/clubs/AbCdEfGh12', '/clubs/AbCdEfGh12/', '/clubs/AbCdEfGh12/shelf', '/clubs', '/clubs/new'])
    assert.equal(clubMissing(p), null, p);
  assert.equal(knownPath(CLUB_MISSING), false);
  assert.equal(toClubAddress(CLUB_MISSING, 'AbCdEfGh12'), null);
  // The shell routes it to its not-found page in the club's context (app.js routeTo), with the club first.
  const app = appSource();
  assert.match(app, /if \(!knownPath\(path\)\) return notFoundPage\(me, path === CLUB_MISSING\);/);
  assert.match(app, /`Open \$\{club\.name\}`/);
  // Juno on #493: the club's own words, and "Stoa home", since "Home" on a club page could be the club's.
  assert.match(app, /`That page isn’t in \$\{club\.name\}\. The link may be mistyped, or the page may have moved\.`/);
  assert.match(app, /'Stoa home'/);
});

test('the shell for a club address is the same whether or not the club exists, and is never cached', async () => {
  const shell = pub('/index.html');
  const ASSETS = { fetch: async () => new Response(shell, { headers: { 'content-type': 'text/html' } }) };
  const sqlite = new DatabaseSync(':memory:');
  const w = world();
  const { open } = await anaInTwoClubs(w);
  void sqlite;
  const ask = (path, flag = 'on', header = true) =>
    siteGateway(
      new Request(`${SITE}${path}`, { headers: header ? { [ONE_SITE_HEADER]: '1' } : {} }),
      { ...baseEnv, ONE_SITE: flag, ASSETS, DB: null },
      { waitUntil() {} },
    );
  const real = await ask(`/clubs/${open.clubId}/shelf`);
  const unknown = await ask('/clubs/Zz99Zz99Zz/shelf');
  assert.equal(real.status, 200);
  assert.equal(unknown.status, 200);
  assert.equal(real.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual([...real.headers].sort(), [...unknown.headers].sort());
  const [a, b] = [await real.text(), await unknown.text()];
  // Only the address in the share tags differs; nothing about the club is in the page.
  assert.equal(a.replaceAll(open.clubId, 'X'), b.replaceAll('Zz99Zz99Zz', 'X'));
  assert.match(a, /<main id="main" class="club-space"/);
  assert.match(a, /href="\/api\/brand\.css\?scope=club" data-club-brand/);
  // Off, or without the header, the binding has no such page; and a bad shape is the site's 404 even in the mode.
  assert.equal((await ask(`/clubs/${open.clubId}/shelf`, 'off')).status, 404);
  assert.equal((await ask(`/clubs/${open.clubId}/shelf`, 'on', false)).status, 404);
  // An unknown page under a club (UX-AUDIT-2 VA2): the shell in the club's look, as a 404, the same for a real club
  // and one that doesn't exist. A bad shape is still the site's own 404.
  const [nope, nopeUnknown] = [await ask(`/clubs/${open.clubId}/nope`), await ask('/clubs/Zz99Zz99Zz/rankings')];
  assert.equal(nope.status, 404);
  assert.equal(nopeUnknown.status, 404);
  assert.equal(nope.headers.get('cache-control'), 'private, no-store');
  // The marker that tells the site Worker this 404 is the app's own page, not the site's address; a real page has none.
  assert.equal(nope.headers.get(CLUB_NOT_FOUND_HEADER), '1');
  assert.equal(real.headers.get(CLUB_NOT_FOUND_HEADER), null);
  assert.equal((await ask('/clubs/short/nope')).headers.get(CLUB_NOT_FOUND_HEADER), null);
  assert.deepEqual([...nope.headers].sort(), [...nopeUnknown.headers].sort());
  const missingPage = await nope.text();
  assert.match(missingPage, /<main id="main" class="club-space"/);
  assert.match(missingPage, /href="\/api\/brand\.css\?scope=club" data-club-brand/);
  assert.equal((await ask('/clubs/short/nope')).status, 404);
  assert.equal(await (await ask('/clubs/short/nope')).text(), 'Not found');
  assert.equal((await ask(`/clubs/${open.clubId}/nope`, 'off')).status, 404);
  assert.equal(await (await ask(`/clubs/${open.clubId}/nope`, 'off')).text(), 'Not found');
});

test('Your clubs gives each club’s id, and switching needs no club id', async () => {
  const w = world();
  const { open, other } = await anaInTwoClubs(w);
  assert.match(open.clubId, /^[A-Za-z0-9]{10}$/);
  assert.match(other.clubId, /^[A-Za-z0-9]{10}$/);
  assert.notEqual(open.clubId, other.clubId);
  assert.equal((await w.call('GET', '/api/me')).body.club.id, open.clubId);
  // The switch is the account's own route: no header needed, and it moves the session.
  const sw = await w.call('POST', '/api/me/switch', { body: { memberId: other.memberId } });
  assert.equal(sw.status, 200, JSON.stringify(sw.body));
  assert.equal((await w.call('GET', '/api/me')).body.club.id, other.clubId);
});

// The families the guard covers: everything stoareads.com may change that is not the account's own. A 'get' line
// (GET /api/setup) can change nothing, so it is not one of them.
const GUARDED = Object.entries(ONE_SITE_ROUTES)
  .filter(([family, allowed]) => allowed === true && !ACCOUNT_FAMILIES.has(family))
  .map(([family]) => family);

test('every allowed family is the account’s or a club’s; the list of account families is deliberate', () => {
  for (const family of ACCOUNT_FAMILIES) assert.equal(ONE_SITE_ROUTES[family], true, `${family} is a real, allowed family`);
  assert.deepEqual(
    GUARDED.sort(),
    [
      '/api/blocks',
      '/api/books',
      '/api/brand',
      '/api/calendar',
      '/api/catalog',
      '/api/club',
      '/api/config',
      '/api/cover',
      '/api/covers',
      '/api/gatherings',
      '/api/invite',
      '/api/members',
      '/api/notes',
      '/api/picks',
      '/api/posts',
      '/api/room',
      '/api/rankings',
      '/api/reviews',
      '/api/stoa-invite',
      '/api/venn',
      '/api/votes',
      '/api/wall',
      '/api/wrap',
    ].sort(),
  );
});

test('a change in the mode needs the page’s club id, on every route of every club family, before the route runs', async () => {
  const w = world();
  const { open, other } = await anaInTwoClubs(w);
  const before = w.db;
  void before;
  for (const family of GUARDED)
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      for (const path of [family, `${family}/x1`, `${family}/x1/y2`, `${family}/x1/y2/z3`]) {
        const body = method === 'DELETE' ? undefined : {};
        const none = await w.call(method, path, { body });
        assert.equal(none.status, 400, `${method} ${path} with no club id`);
        assert.equal(none.body.code, 'club_needed', `${method} ${path}`);
        const wrong = await w.call(method, path, { body, club: other.clubId });
        assert.equal(wrong.status, 409, `${method} ${path} with another club's id`);
        assert.equal(wrong.body.code, 'club_mismatch', `${method} ${path}`);
        const unknown = await w.call(method, path, { body, club: 'Zz99Zz99Zz' });
        assert.deepEqual([unknown.status, unknown.body.code], [409, 'club_mismatch'], `${method} ${path} with an unknown id`);
        // With the right id the guard steps aside: whatever the route says, it isn't the guard's answer.
        const right = await w.call(method, path, { body, club: open.clubId });
        assert.ok(!['club_needed', 'club_mismatch'].includes(right.body?.code), `${method} ${path} with its own club`);
      }
  // Nothing was written anywhere by the refused calls: the club still has no books, posts or gatherings.
  for (const table of ['books', 'posts', 'gatherings'])
    assert.equal((await w.db.first(`SELECT COUNT(*) AS n FROM ${table}`)).n, 0, table);
});

test('a real change lands only in the open club, and only with its id', async () => {
  const w = world();
  const { open, other } = await anaInTwoClubs(w);
  const post = { kind: 'comment', on: 'club', body: 'Shall we meet at the library?' };
  assert.equal((await w.call('POST', '/api/posts', { body: post, club: other.clubId })).status, 409);
  assert.equal((await w.call('POST', '/api/posts', { body: post })).status, 400);
  const ok = await w.call('POST', '/api/posts', { body: post, club: open.clubId });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const rows = await w.db.all('SELECT club_id FROM posts');
  assert.deepEqual(
    rows.map((r) => r.club_id),
    [open.clubId],
  );
});

test('a read with another club’s id is refused too; with none it is as before; signed out is the route’s 401', async () => {
  const w = world();
  const { open, other } = await anaInTwoClubs(w);
  assert.deepEqual(
    [
      (await w.call('GET', '/api/club', { club: other.clubId })).status,
      (await w.call('GET', '/api/club', { club: other.clubId })).body.code,
    ],
    [409, 'club_mismatch'],
  );
  assert.equal((await w.call('GET', '/api/club', { club: open.clubId })).status, 200);
  assert.equal((await w.call('GET', '/api/club')).status, 200);
  // The id never selects: with another club's id the answer is a refusal, never that club's data.
  const signedOut = world();
  const res = await signedOut.call('POST', '/api/posts', { body: {}, club: open.clubId });
  assert.equal(res.status, 401);
});

test('the account’s own routes need no club id in the mode', async () => {
  const w = world();
  await anaInTwoClubs(w);
  const res = await w.call('POST', '/api/me/sessions/sign-out-others', { body: {} });
  assert.ok(res.status < 300, JSON.stringify(res.body));
  assert.equal((await w.call('POST', '/api/logout', { body: {} })).status < 300, true);
});

test('a route under the account’s family that acts on the open club is guarded like a club’s (Forge, app #297)', async () => {
  const w = world();
  const { open, other } = await anaInTwoClubs(w);
  const share = { share: true };
  assert.equal((await w.call('PATCH', '/api/me/club-taste', { body: share })).status, 400);
  assert.equal((await w.call('PATCH', '/api/me/club-taste', { body: share, club: other.clubId })).status, 409);
  assert.equal((await w.db.first('SELECT COUNT(*) AS n FROM members WHERE share_taste = 1')).n, 0);
  const ok = await w.call('PATCH', '/api/me/club-taste', { body: share, club: open.clubId });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const rows = await w.db.all('SELECT club_id FROM members WHERE share_taste = 1');
  assert.deepEqual(
    rows.map((r) => r.club_id),
    [open.clubId],
  );
});

test('Ask Stoa is the one exact path under a club family that needs no club id (VB-34)', async () => {
  assert.deepEqual([...ACCOUNT_ROUTES], ['/api/picks/ask']);
  const w = world();
  const { open, other } = await anaInTwoClubs(w);
  const q = { q: 'a short book on grief' };
  // No AI here, so the route itself answers 404: the point is that the guard did not answer first.
  const ask = await w.call('POST', '/api/picks/ask', { body: q });
  assert.ok(!['club_needed', 'club_mismatch'].includes(ask.body?.code), JSON.stringify(ask.body));
  assert.ok(!['club_needed', 'club_mismatch'].includes((await w.call('POST', '/api/picks/ask/', { body: q })).body?.code));
  // A club id that is sent is still checked.
  const wrong = await w.call('POST', '/api/picks/ask', { body: q, club: other.clubId });
  assert.deepEqual([wrong.status, wrong.body.code], [409, 'club_mismatch']);
  assert.notEqual((await w.call('POST', '/api/picks/ask', { body: q, club: open.clubId })).body?.code, 'club_mismatch');
  // Every neighbour under /api/picks, and anything below ask, still needs the open club's id.
  for (const path of [
    '/api/picks',
    '/api/picks/x1',
    '/api/picks/asks',
    '/api/picks/ask/x1',
    '/api/picks/ask/x1/y2',
    '/api/picks/as',
  ])
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const none = await w.call(method, path, { body: method === 'DELETE' ? undefined : {} });
      assert.deepEqual([none.status, none.body.code], [400, 'club_needed'], `${method} ${path}`);
    }
  // And so does every other club family's change, as before.
  for (const path of ['/api/posts', '/api/books', '/api/votes', '/api/gatherings'])
    assert.equal((await w.call('POST', path, { body: {} })).body.code, 'club_needed', path);
});

test('typed Ask Stoa answers a signed-in member on stoareads.com with no club id sent (VB-34)', async () => {
  clearAskCache();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return new Response(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'test-model',
        content: [{ type: 'text', text: JSON.stringify({ picks: [{ id: 'meditations', reason: 'A calm start.' }] }) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const w = world({ extraEnv: { ANTHROPIC_API_KEY: 'test-key-not-real' }, fetchImpl });
  await anaInTwoClubs(w);
  const res = await w.call('POST', '/api/picks/ask', { body: { q: 'something calm on how to live' } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    res.body.picks.map((p) => p.id),
    ['meditations'],
  );
  assert.equal(calls.length, 1);
  clearAskCache();
});

test('your own member row: changing or erasing it needs the open club’s id; an account in no club needs none', async () => {
  const w = world();
  const { open, other } = await anaInTwoClubs(w);
  const bio = { bio: 'Reads slowly.' };
  assert.equal((await w.call('PATCH', '/api/me', { body: bio })).body.code, 'club_needed');
  assert.equal((await w.call('PATCH', '/api/me', { body: bio, club: other.clubId })).status, 409);
  assert.equal((await w.call('DELETE', '/api/me', { body: { confirm: 'delete' } })).status, 400);
  assert.equal((await w.call('DELETE', '/api/me', { body: { confirm: 'delete' }, club: other.clubId })).status, 409);
  assert.equal((await w.db.first('SELECT COUNT(*) AS n FROM members WHERE bio = ?', [bio.bio])).n, 0);
  const ok = await w.call('PATCH', '/api/me', { body: bio, club: open.clubId });
  assert.ok(ok.status < 300, JSON.stringify(ok.body));
  // An account that is in no club has no club to name.
  const solo = world();
  const made = await solo.call('POST', '/api/accounts', {
    body: { name: 'Bo', email: 'bo@x.org', password: 'correct horse battery' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await solo.call('POST', '/api/login', { body: { token: new URL(made.body.signInUrl).hash.slice(1) } });
  const alone = await solo.call('PATCH', '/api/me', { body: bio });
  assert.ok(alone.status < 300, JSON.stringify(alone.body));
});

test('stoareads.app and a club’s own address: no id is asked for, and a wrong one is still refused', async () => {
  const w = world({ flag: 'off' });
  // Sign up and start clubs on stoareads.app itself, flag off: today's behaviour.
  const made = await w.call('POST', '/api/accounts', {
    body: { name: 'Ana', email: 'ana@x.org', password: 'correct horse battery' },
    via: 'app',
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await w.call('POST', '/api/login', { body: { token: new URL(made.body.signInUrl).hash.slice(1) }, via: 'app' });
  await w.call('POST', '/api/me/clubs', { body: { clubName: 'Night Owls', timezone: 'UTC' }, via: 'app' });
  const post = { kind: 'comment', on: 'club', body: 'Hello' };
  assert.equal((await w.call('POST', '/api/posts', { body: post, via: 'app' })).status, 201);
  assert.equal((await w.call('POST', '/api/posts', { body: post, via: 'app', club: 'Zz99Zz99Zz' })).status, 409);
});

test('the guard is a guard, never a selector: no route reads the header', () => {
  const src = readFileSync(new URL('../src/api.js', import.meta.url), 'utf8');
  assert.match(src, /const refused = await clubGuard\(request, db, path\);\s*if \(refused\) return error\(/);
  // Before the first route.
  assert.ok(src.indexOf('await clubGuard(') < src.indexOf('handleSiteSession(request, db, ctx)'));
  for (const f of ['club.js', 'books.js', 'gatherings.js', 'talk.js', 'rankings.js', 'accounts.js', 'account.js', 'brand.js'])
    assert.doesNotMatch(readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8'), /x-stoa-club|CLUB_HEADER/, f);
});

test('the shell: links, history and calls carry the club; a refused change is never sent twice', () => {
  const ui = pub('/ui.js');
  const base = pub('/base.js');
  const app = appSource();
  assert.match(ui, /else if \(k === 'href' && tag === 'a'\) el\.setAttribute\(k, clubHref\(v\)\);/);
  // Switching and signing out carry no club id: a tab left on another club can still do both (Forge, app #297).
  assert.match(
    ui,
    /if \(BASE && pageClub\(\) && path !== '\/api\/me\/switch' && path !== '\/api\/logout' && !\(method === 'GET' && ACCOUNT_READS\.has\(path\)\)\)\s*headers\[CLUB_HEADER\] = pageClub\(\);/,
  );
  assert.match(ui, /export const CLUB_HEADER = 'x-stoa-club';/);
  // A read reloads the page (which opens the page's own club); a change only says what to do.
  assert.match(
    ui,
    /data\.code === 'club_mismatch'\) \{[^}]*if \(method === 'GET'\) location\.reload\(\);\s*throw new ApiError\(409, CLUB_MOVED, 'club_mismatch'\);/,
  );
  assert.match(base, /for \(const fn of \['pushState', 'replaceState'\]\)/);
  assert.match(base, /if \(!BASE \|\| typeof href !== 'string'/, 'nothing is rewritten off stoareads.com');
  // Switching is the existing POST from the page's own script, then a reload: never a GET or a redirect.
  assert.match(app, /await api\('POST', '\/api\/me\/switch', \{ memberId: mine\.memberId \}\);\s*return location\.reload\(\);/);
  // The members-only page: Juno's words, the same for any id, and it asks the server nothing about the id.
  const door = app.slice(app.indexOf('function clubDoor('), app.indexOf('// ---- Signed out'));
  assert.match(door, /'This club is for members'/);
  assert.match(door, /'If you were invited, open your invite link to join\.'/);
  assert.match(door, /'Your clubs'/);
  assert.match(door, /'Sign in'/);
  assert.doesNotMatch(door, /api\(|fetch\(|class: 'card/);
  // Its one link is a 44 px target (Juno, app #297).
  assert.match(pub('/styles.css'), /\.club-door a \{[^}]*min-height: 44px;/);
});

test('the shell never follows an address on another origin (Forge, app #296)', () => {
  const here = 'https://stoareads.com/settings';
  for (const bad of [
    '//example.com/x',
    'https://example.com/x',
    'http://stoareads.com/x',
    'https://stoareads.com.example.com/',
    'javascript:alert(1)',
    'https://stoareads.com:8443/x',
  ])
    assert.equal(sameSite(bad, here), null, bad);
  for (const [ok, path] of [
    ['/me/books', '/me/books'],
    ['help', '/help'],
    ['https://stoareads.com/discover?q=1#a', '/discover'],
    ['/clubs/AbCdEfGh12/shelf', '/clubs/AbCdEfGh12/shelf'],
  ])
    assert.equal(sameSite(ok, here)?.pathname, path, ok);
  const app = appSource();
  const fn = app.slice(app.indexOf('function leavesShell('), app.indexOf('const DOOR'));
  assert.match(fn, /const to = sameSite\(clubHref\(path\), location\.href\);\s*if \(!to\) return true;/);
  assert.match(fn, /location\.assign\(to\.pathname \+ to\.search \+ to\.hash\);/);
  assert.doesNotMatch(fn, /location\.assign\(path\)/);
  // route() leaves only with the page's own path, query and hash.
  assert.match(
    app,
    /if \(BASE && !oneSitePage\(address\)\) return location\.replace\(address \+ location\.search \+ location\.hash\);/,
  );
});

// UX-01 (sprint-6/UX-AUDIT.md): "Start the club" in the mode landed on /club, which stoareads.com has no page for.
// The new club's id comes back from the create call; the shell writes /club at that club's address.
test('UX-01: starting a club in the mode lands on the new club’s own address, /clubs/<its id>', async () => {
  const w = world();
  const { open } = await anaInTwoClubs(w);
  const res = await w.call('POST', '/api/me/clubs', { body: { clubName: 'Third Shelf', timezone: 'UTC' } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const id = res.body.club.id;
  assert.match(id, /^[A-Za-z0-9]{10}$/);
  assert.notEqual(id, open.clubId, 'a new club, not the one open before');
  // It is the open club now, so the shell's next /api/me names it and the page's club matches the address.
  assert.equal((await w.call('GET', '/api/me')).body.club.id, id);
  assert.equal(toClubAddress('/club', id), `/clubs/${id}`);
  assert.equal(oneSitePage(`/clubs/${id}`), true);
  assert.equal(toClubAddress('/shelf', id), `/clubs/${id}/shelf`, 'started from a book: its Shelf');
  assert.equal(oneSitePage('/club'), false, 'the bare /club is not a page there');
  // The form takes the id from the answer and sets it as the page's club before it moves.
  const lobby = pub('/lobby.js');
  const start = lobby.slice(lobby.indexOf('function startClubForm'), lobby.indexOf('export function inviteCode'));
  assert.match(start, /const \{ club \} = await api\('POST', '\/api\/me\/clubs'/);
  assert.match(
    start,
    /if \(BASE && club\?\.id\) setPageClub\(club\.id\);[\s\S]*navigate\(`\/shelf[\s\S]*navigate\(site \? '\/club' : '\/'\)/,
  );
  assert.match(lobby, /import \{ BASE, setPageClub \} from '\.\/base\.js';/);
});

// VB-34 (Nov 15): the site's Ask box is no club's page and sends no club id. The ask acts on no club, so the guard
// lets it through signed in; every other route of the picks family stays guarded.
test('a signed-in ask on stoareads.com needs no club id; the rest of /api/picks still does', async () => {
  const w = world();
  const { other } = await anaInTwoClubs(w);
  const ask = await w.call('POST', '/api/picks/ask', { body: { q: 'stoic leadership' } });
  assert.notEqual(ask.body?.code, 'club_needed', JSON.stringify(ask.body));
  assert.notEqual(ask.status, 400, JSON.stringify(ask.body));
  // A stale club id still fails closed, as on every route.
  const stale = await w.call('POST', '/api/picks/ask', { body: { q: 'stoic leadership' }, club: other.clubId });
  assert.equal(stale.status, 409, JSON.stringify(stale.body));
  for (const path of ['/api/picks', '/api/picks/x1', '/api/picks/ask/x1']) {
    const r = await w.call('POST', path, { body: {} });
    assert.equal(r.status, 400, `${path} ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, 'club_needed', path);
  }
});
