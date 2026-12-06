import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.js';
import { setup, newClub } from './helpers.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };

const now = () => 1_800_000_000_000;

function hosted(env = HOSTED) {
  const { db, person } = setup({ env, now });
  const startClub = async (body, { origin = SITE, ip = '203.0.113.7', method = 'POST' } = {}) => {
    const headers = { 'content-type': 'application/json', 'cf-connecting-ip': ip };
    if (origin) headers.origin = origin;
    const res = await handleApi(
      new Request('https://stoa.test/api/clubs', { method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined }),
      db,
      { env, now },
    );
    const raw = await res.text();
    return { status: res.status, headers: res.headers, body: raw ? JSON.parse(raw) : null };
  };
  // Starts a club from the website and signs its organizer in on the app, as the browser would.
  const organizer = async (clubName, email) => {
    const res = await startClub({ clubName, timezone: 'America/New_York', name: 'Org', email });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const org = person();
    const token = new URL(res.body.signInUrl).hash.slice(1);
    assert.equal((await org('POST', '/api/login', { token })).status, 200);
    return org;
  };
  return { db, person, startClub, organizer };
}

test('the website starts a club and gets a one-time sign-in link on the app', async () => {
  const { startClub, person } = hosted();
  const res = await startClub({
    clubName: 'Night Owls',
    tagline: 'Sci-fi monthly',
    timezone: 'UTC',
    name: 'Ana',
    email: 'Ana@x.org',
  });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('access-control-allow-origin'), SITE);
  assert.match(
    res.body.signInUrl,
    /^https:\/\/stoareads\.app\/login\?to=%2Fclub#[A-Za-z0-9]{32}$/,
    "F1: the new club's Home first",
  );

  const ana = person();
  const token = new URL(res.body.signInUrl).hash.slice(1);
  const me = (await ana('POST', '/api/login', { token })).body;
  assert.equal(me.club.name, 'Night Owls');
  assert.equal(me.member.role, 'organizer');
  assert.equal(me.member.email, 'ana@x.org');
  assert.equal((await person()('POST', '/api/login', { token })).status, 400, 'the link works once');
});

test('only the website may start clubs from a browser, and preflight says so', async () => {
  const { startClub } = hosted();
  const body = { clubName: 'C', timezone: 'UTC', name: 'A', email: 'a@x.org' };
  assert.equal((await startClub(body, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await startClub(body, { origin: 'https://www.stoareads.com' })).status, 201);
  const ok = await startClub(null, { method: 'OPTIONS' });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
  assert.equal((await startClub(null, { method: 'OPTIONS', origin: 'https://evil.example' })).status, 403);
});

test('starting a club checks its input, and errors carry CORS headers', async () => {
  const { startClub } = hosted();
  const noEmail = await startClub({ clubName: 'C', timezone: 'UTC', name: 'A' });
  assert.equal(noEmail.status, 400);
  assert.match(noEmail.body.error, /email is required/);
  assert.equal(noEmail.headers.get('access-control-allow-origin'), SITE);
  assert.equal(
    (await startClub({ clubName: '', timezone: 'UTC', name: 'A', email: 'a@x.org' })).body.error,
    'Club name is required',
  );
});

test('bots that fill the hidden field get nothing, and each address can start 5 clubs an hour', async () => {
  const { startClub, db } = hosted();
  const body = { clubName: 'C', timezone: 'UTC', name: 'A', email: 'a@x.org' };
  const bot = await startClub({ ...body, website: 'http://spam' });
  assert.equal(bot.status, 201);
  assert.equal(bot.body.signInUrl, null);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM clubs')).n, 0);
  for (let i = 0; i < 5; i++) assert.equal((await startClub({ ...body, email: `a${i}@x.org` })).status, 201);
  assert.equal((await startClub(body)).status, 429);
  assert.equal((await startClub(body, { ip: '198.51.100.1' })).status, 201, 'another address is fine');
});

test('a hosted Stoa has no setup page, and a self-hosted one has no /api/clubs', async () => {
  const { person } = hosted();
  const anon = person();
  assert.deepEqual((await anon('GET', '/api/setup')).body, { needsSetup: false, needsToken: false, site: SITE });
  assert.equal((await anon('POST', '/api/setup', { clubName: 'C', timezone: 'UTC', name: 'A' })).status, 409);
  assert.equal((await anon('GET', '/api/config')).body.site, SITE);

  const single = setup();
  await newClub(single.person);
  const res = await single.person()('POST', '/api/clubs', { clubName: 'C', timezone: 'UTC', name: 'A', email: 'a@x.org' });
  assert.equal(res.status, 404);
});

test('clubs on one Stoa never see each other', async () => {
  const { organizer, person } = hosted();
  const a = await organizer('Club A', 'a@x.org');
  const b = await organizer('Club B', 'b@x.org');

  const book = (await a('POST', '/api/books', { title: 'Sapiens' })).body.book;
  const post = (await a('POST', '/api/posts', { on: 'club', body: 'Hello A' })).body.post;
  assert.ok(book?.id && post?.id);

  assert.equal((await b('GET', '/api/me')).body.club.name, 'Club B');
  assert.equal((await b('GET', '/api/club')).body.members.length, 1);
  assert.equal((await b('GET', `/api/books/${book.id}`)).status, 404);
  assert.equal((await b('GET', '/api/books')).body.nominated?.length ?? 0, 0);
  assert.equal((await b('DELETE', `/api/books/${book.id}`)).status, 404);
  assert.equal((await b('DELETE', `/api/posts/${post.id}`)).status, 404);
  assert.equal((await b('POST', '/api/posts', { on: `book:${book.id}`, body: 'Sneaky' })).status, 404);
  assert.equal((await b('GET', '/api/posts?on=club')).body.posts.length, 0);

  // Each club's invite link joins that club.
  const codeA = (await a('GET', '/api/club')).body.club.inviteCode;
  const codeB = (await b('GET', '/api/club')).body.club.inviteCode;
  assert.notEqual(codeA, codeB);
  const cy = person();
  assert.equal((await cy('GET', `/api/invite/${codeB}`)).body.club.name, 'Club B');
  assert.equal((await cy('POST', '/api/join', { code: codeB, name: 'Cy' })).body.club.name, 'Club B');
  assert.equal((await a('GET', '/api/club')).body.members.length, 1);
  assert.equal((await b('GET', '/api/club')).body.members.length, 2);
});

test('each club keeps its own brand, asked for with scope=club; the app itself is always Stoa', async () => {
  const { organizer, person } = hosted();
  const a = await organizer('Club A', 'a@x.org');
  const b = await organizer('Club B', 'b@x.org');
  assert.equal((await a('PUT', '/api/brand', { overrides: { name: 'Owl Hall' } })).status, 200);
  assert.equal((await a('GET', '/api/brand?scope=club')).body.brand.name, 'Owl Hall');
  assert.equal((await b('GET', '/api/brand?scope=club')).body.brand.name, 'Stoa');
  // stoareads.app: your own pages wear Stoa's look, whichever club you are in (SPEC-APP-IDENTITY.md).
  assert.equal((await a('GET', '/api/brand')).body.brand.name, 'Stoa');
  assert.equal((await person()('GET', '/api/brand')).body.brand.name, 'Stoa');
});

test('stoareads.app: the club look is a stylesheet for the club space only, and each answer is private', async () => {
  const { organizer } = hosted();
  const a = await organizer('Club A', 'a@x.org');
  const brown = '#6b3f1d';
  assert.equal((await a('PUT', '/api/brand', { overrides: { colors: { light: { primary: brown } } } })).status, 200);
  const shell = await a('GET', '/api/brand.css');
  assert.doesNotMatch(shell.text, new RegExp(brown, 'i'), "the app keeps Stoa's accent");
  assert.match(shell.text, /^:root \{/m);
  const club = await a('GET', '/api/brand.css?scope=club');
  assert.match(club.text, new RegExp(brown, 'i'));
  // Only the club's space: nothing on :root, and nothing for the shell (ornament, header logo).
  assert.doesNotMatch(club.text, /:root|\.ornament|\.auth-mark/);
  assert.match(club.text, /^\.club-space \{/m);
  // Stoa's own stylesheet is the same for everyone, so the browser keeps it; the club's look stays this browser's own.
  const raw = await a.raw('GET', '/api/brand.css', undefined, { cookie: a.cookie() });
  assert.equal(raw.headers.get('cache-control'), 'public, max-age=3600');
  assert.equal(raw.headers.get('vary'), null);
  assert.equal(raw.headers.get('set-cookie'), null);
  assert.equal(await raw.text(), shell.text, 'the member’s own club look is not in it');
  const own = await a.raw('GET', '/api/brand.css?scope=club', undefined, { cookie: a.cookie() });
  assert.equal(own.headers.get('cache-control'), 'private, no-cache');
  assert.equal(own.headers.get('vary'), 'cookie');
});

test('someone in two clubs gets a sign-in link for each', async () => {
  const sent = [];
  const env = { ...HOSTED, EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 'k' };
  const fetchImpl = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  const { db, person } = setup({ env, now, fetchImpl });
  const start = async (clubName) =>
    handleApi(
      new Request('https://stoa.test/api/clubs', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SITE },
        body: JSON.stringify({ clubName, timezone: 'UTC', name: 'Pat', email: 'pat@x.org' }),
      }),
      db,
      { env, now, fetchImpl },
    );
  assert.equal((await start('Club A')).status, 201);
  assert.equal((await start('Club B')).status, 201);
  assert.deepEqual(
    sent.map((m) => m.subject),
    ['Club A is ready', 'Club B is ready'],
  );
  sent.length = 0;
  assert.equal((await person()('POST', '/api/login/email', { email: 'pat@x.org' })).status, 200);
  assert.deepEqual(sent.map((m) => m.subject).sort(), ['Sign in to Club A', 'Sign in to Club B']);
});
