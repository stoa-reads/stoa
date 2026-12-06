import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setup, newClub } from './helpers.js';

const GOOGLE = { GOOGLE_CLIENT_ID: 'gid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'gsecret' };
const GITHUB = { GITHUB_CLIENT_ID: 'ghid', GITHUB_CLIENT_SECRET: 'ghsecret' };
const SITE = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoa.test' };

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/** Fake Google and GitHub. `accounts` maps an authorization code to the person signing in. */
function providers() {
  const codes = new Map();
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push(String(url));
    if (url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(init.body);
      const grant = codes.get(form.get('code'));
      if (!grant) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      codes.delete(form.get('code'));
      assert.equal(form.get('client_secret'), 'gsecret');
      assert.equal(form.get('redirect_uri'), 'https://stoa.test/api/auth/google/callback');
      assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), grant.challenge, 'PKCE');
      const claims = {
        iss: 'https://accounts.google.com',
        aud: GOOGLE.GOOGLE_CLIENT_ID,
        exp: 2_000_000_000,
        nonce: grant.nonce,
        ...grant.claims,
      };
      return Response.json({ access_token: 'at', id_token: `${b64url({ alg: 'RS256' })}.${b64url(claims)}.sig` });
    }
    if (url === 'https://github.com/login/oauth/access_token') {
      const form = new URLSearchParams(init.body);
      const grant = codes.get(form.get('code'));
      return grant
        ? Response.json({ access_token: `gh:${form.get('code')}` })
        : Response.json({ error: 'bad_verification_code' });
    }
    if (url === 'https://api.github.com/user') return Response.json({ id: 4242, login: 'reader', name: 'Gita Hub' });
    if (url === 'https://api.github.com/user/emails')
      return Response.json([
        { email: 'old@example.com', verified: false, primary: false },
        { email: 'Gita@Example.com', verified: true, primary: true },
      ]);
    return new Response('{}', { status: 200 });
  };

  /** Goes through a whole sign-in: the start redirect, then Google sending the person back. */
  async function signIn(person, startPath, claims, { provider = 'google' } = {}) {
    const res = await person('GET', startPath);
    assert.equal(res.status, 302, res.text);
    const to = new URL(res.location);
    if (!to.host.endsWith('google.com') && !to.host.endsWith('github.com')) return res; // a problem page
    const code = `code-${codes.size}-${Math.random()}`;
    codes.set(code, { claims, nonce: to.searchParams.get('nonce'), challenge: to.searchParams.get('code_challenge') });
    return person('GET', `/api/auth/${provider}/callback?code=${code}&state=${to.searchParams.get('state')}`);
  }
  return { fetchImpl, signIn, calls };
}

const alice = { sub: '111', email: 'Rowan@example.com', email_verified: true, name: 'Rowan Google' };

test('providers are off until their keys are set, and config lists the ones that are on', async () => {
  const off = setup();
  assert.deepEqual((await off.person()('GET', '/api/config')).body.providers, []);
  const res = await off.person()('GET', '/api/auth/google/start');
  assert.equal(res.status, 302);
  assert.equal(res.location, '/auth#error=off');

  const on = setup({ env: { ...GOOGLE, GITHUB_CLIENT_ID: 'only-an-id' } });
  assert.deepEqual((await on.person()('GET', '/api/config')).body.providers, ['google']);
  assert.equal((await on.person()('GET', '/api/auth/nope/start')).status, 404);
});

test('the start redirect asks Google for the right things and sets a state cookie', async () => {
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' } });
  const res = await person()('GET', '/api/auth/google/start?intent=signin');
  const to = new URL(res.location);
  assert.equal(to.origin + to.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(to.searchParams.get('client_id'), GOOGLE.GOOGLE_CLIENT_ID);
  assert.equal(to.searchParams.get('redirect_uri'), 'https://stoa.test/api/auth/google/callback');
  assert.equal(to.searchParams.get('scope'), 'openid email profile');
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(to.searchParams.get('nonce'));
  const state = to.searchParams.get('state');
  assert.match(res.setCookie, new RegExp(`^stoa_oauth=${state}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=600; Secure$`));
});

test('an existing member signs in with Google by their verified email, and stays linked', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  const { me } = await newClub(person);

  const laptop = person();
  const res = await google.signIn(laptop, '/api/auth/google/start', alice);
  assert.equal(res.status, 302);
  assert.equal(res.location, '/');
  assert.match(laptop.cookie(), /stoa_session=/);
  assert.doesNotMatch(laptop.cookie(), /stoa_oauth=/, 'the state cookie is cleared');
  assert.equal((await laptop('GET', '/api/me')).body.member.id, me.id);
  const { identities } = (await laptop('GET', '/api/me/identities')).body;
  assert.deepEqual(
    identities.map((i) => [i.provider, i.email]),
    [['google', 'rowan@example.com']],
  );

  // Linked now, so a new Google address still finds them.
  const phone = person();
  await google.signIn(phone, '/api/auth/google/start', { ...alice, email: 'new@gmail.com' });
  assert.equal((await phone('GET', '/api/me')).body.member.id, me.id);

  // Disconnecting stops the account link (the email match still works, as with emailed links).
  assert.equal((await laptop('DELETE', '/api/me/identities/google')).status, 200);
  assert.deepEqual((await laptop('GET', '/api/me/identities')).body.identities, []);
  const tablet = person();
  const nope = await google.signIn(tablet, '/api/auth/google/start', { ...alice, email: 'new@gmail.com' });
  assert.equal(nope.location, '/auth#error=no-member');
});

test('an unverified Google email never matches a member', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  await newClub(person);
  const res = await google.signIn(person(), '/api/auth/google/start', { ...alice, email_verified: false });
  assert.equal(res.location, '/auth#error=no-email');
});

test('callbacks only work in the browser that started them, once', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  await newClub(person);
  const victim = person();
  const start = new URL((await victim('GET', '/api/auth/google/start')).location);
  const state = start.searchParams.get('state');

  // An attacker's browser (no cookie) can't finish someone else's sign-in, nor a forged one.
  const attacker = person();
  assert.equal((await attacker('GET', `/api/auth/google/callback?code=x&state=${state}`)).location, '/auth#error=state');
  assert.equal((await victim('GET', `/api/auth/google/callback?code=x&state=wrong`)).location, '/auth#error=state');
  // Cancelling on Google's screen.
  assert.equal(
    (await victim('GET', `/api/auth/google/callback?error=access_denied&state=${state}`)).location,
    '/auth#error=cancelled',
  );
  // The state is used up.
  assert.equal((await victim('GET', `/api/auth/google/callback?code=x&state=${state}`)).location, '/auth#error=state');
});

test('ID tokens for another app are refused', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  await newClub(person);
  const res = await google.signIn(person(), '/api/auth/google/start', { ...alice, aud: 'someone-else' });
  assert.equal(res.location, '/auth#error=provider&why=wrong-audience');
});

test('a rejected client secret says invalid_client on the problem page, and nothing more', async () => {
  const google = providers();
  const fetchImpl = async (url, init) =>
    url === 'https://oauth2.googleapis.com/token'
      ? Response.json({ error: 'invalid_client', error_description: 'The OAuth client was <b>not</b> found.' }, { status: 401 })
      : google.fetchImpl(url, init);
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl });
  await newClub(person);
  const res = await google.signIn(person(), '/api/auth/google/start', alice);
  assert.equal(res.location, '/auth#error=provider&why=invalid_client');
});

test('a token endpoint that is down gives its status, and odd error codes are not echoed', async () => {
  const google = providers();
  let answer = () => new Response('<html>busy</html>', { status: 503 });
  const fetchImpl = async (url, init) => (url === 'https://oauth2.googleapis.com/token' ? answer() : google.fetchImpl(url, init));
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl });
  await newClub(person);
  let res = await google.signIn(person(), '/api/auth/google/start', alice);
  assert.equal(res.location, '/auth#error=provider&why=token-503');
  answer = () => Response.json({ error: 'Bad <script>' }, { status: 400 });
  res = await google.signIn(person(), '/api/auth/google/start', alice);
  assert.equal(res.location, '/auth#error=provider&why=other');
});

test('joining with an invite and Google makes a member with the Google name and email', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  const { org } = await newClub(person);
  const code = (await org('GET', '/api/club')).body.club.inviteCode;

  const sam = person();
  const res = await google.signIn(sam, `/api/auth/google/start?intent=join&invite=${code}`, {
    sub: '222',
    email: 'sam@gmail.com',
    email_verified: true,
    name: 'Sam Reader',
  });
  assert.equal(res.location, '/me?welcome');
  const me = (await sam('GET', '/api/me')).body.member;
  assert.equal(me.name, 'Sam Reader');
  assert.equal(me.email, 'sam@gmail.com');
  assert.equal(me.role, 'member');

  // Joining again is just signing in, and so is the organizer using the invite.
  const again = await google.signIn(person(), `/api/auth/google/start?intent=join&invite=${code}`, {
    sub: '222',
    email_verified: false,
  });
  assert.equal(again.location, '/');
  const rowan = person();
  await google.signIn(rowan, `/api/auth/google/start?intent=join&invite=${code}`, alice);
  assert.equal((await rowan('GET', '/api/me')).body.member.role, 'organizer');
  assert.equal((await org('GET', '/api/club')).body.members.length, 2);

  // A stale invite.
  const stale = await google.signIn(person(), '/api/auth/google/start?intent=join&invite=nope', alice);
  assert.equal(stale.location, '/auth#error=invite');
});

test('someone in two clubs chooses which one to open', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const site = { origin: 'https://stoareads.com' };
  for (const clubName of ['Porch', 'Attic']) {
    const res = await person(site)('POST', '/api/clubs', {
      clubName,
      timezone: 'UTC',
      name: 'Rowan',
      email: 'rowan@example.com',
    });
    assert.equal(res.status, 201);
  }
  const browser = person();
  const res = await google.signIn(browser, '/api/auth/google/start', alice);
  const token = res.location.match(/^\/auth#choose=(\w+)$/)[1];
  const { choices } = (await browser('POST', '/api/auth/choose', { token })).body;
  assert.deepEqual(choices.map((c) => c.club).sort(), ['Attic', 'Porch']);
  const attic = choices.find((c) => c.club === 'Attic');
  assert.equal((await browser('POST', '/api/auth/choose', { token, memberId: 'someone-else' })).status, 400);
  assert.equal((await browser('POST', '/api/auth/choose', { token, memberId: attic.id })).status, 200);
  assert.equal((await browser('GET', '/api/me')).body.club.name, 'Attic');
  assert.equal((await browser('POST', '/api/auth/choose', { token, memberId: attic.id })).status, 400, 'used up');
});

test('on a hosted Stoa, Google makes an account for someone new, with no club yet', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const browser = person();
  const res = await google.signIn(browser, '/api/auth/google/start?intent=signup', alice);
  assert.equal(res.location, '/welcome/subjects', 'a new account starts with its first run (SPEC-PRE-SPRINT §I)');
  const me = (await browser('GET', '/api/me')).body;
  assert.equal(me.club, null);
  assert.equal(me.member.name, 'Rowan Google');
  assert.equal(me.member.email, 'rowan@example.com');
  assert.equal((await browser('GET', '/api/club')).status, 409, 'club pages wait for a club');

  // Signing in with Google again opens the same account, not a second one.
  const phone = person();
  assert.equal((await google.signIn(phone, '/api/auth/google/start', alice)).location, '/');
  assert.equal((await phone('GET', '/api/me')).body.member.id, me.member.id);

  // Starting a club moves the account in, Google sign-in and all.
  const made = await browser('POST', '/api/me/clubs', { clubName: 'Attic', timezone: 'UTC' });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.member.id, me.member.id);
  assert.equal(made.body.member.role, 'organizer');
  assert.equal((await phone('GET', '/api/me')).body.club.name, 'Attic', 'other devices follow');
  const later = person();
  await google.signIn(later, '/api/auth/google/start', alice);
  assert.equal((await later('GET', '/api/me')).body.club.name, 'Attic');
});

test('an account with no club joins with Google and moves into the club', async () => {
  const google = providers();
  const { person, db } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const site = person({ origin: 'https://stoareads.com' });
  const started = await site('POST', '/api/clubs', { clubName: 'Porch', timezone: 'UTC', name: 'Org', email: 'org@x.org' });
  const org = person();
  await org('POST', '/api/login', { token: new URL(started.body.signInUrl).hash.slice(1) });
  const code = (await org('GET', '/api/club')).body.club.inviteCode;

  const browser = person();
  await google.signIn(browser, '/api/auth/google/start', alice);
  const account = (await browser('GET', '/api/me')).body.member;
  const res = await google.signIn(person(), `/api/auth/google/start?intent=join&invite=${code}`, alice);
  assert.equal(res.location, '/me?welcome');
  const rows = await db.all('SELECT id, club_id FROM members WHERE email = ?', ['rowan@example.com']);
  assert.equal(rows.length, 1, 'no account left behind');
  assert.equal(rows[0].id, account.id);
  assert.equal((await browser('GET', '/api/me')).body.club.name, 'Porch');
});

test('a self-hosted Stoa signs nobody in when no member has their Google account', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  const browser = person();
  const res = await google.signIn(browser, '/api/auth/google/start', alice);
  assert.equal(res.location, '/auth#error=no-member');
  assert.equal((await browser('GET', '/api/me')).status, 401);
});

test('the website starts a club with Google, made once the organizer is back', async () => {
  const google = providers();
  const { person, db } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const site = person({ origin: 'https://stoareads.com' });
  const opts = await site('GET', '/api/clubs');
  assert.deepEqual(opts.body.providers, ['google']);

  const res = await site('POST', '/api/clubs', {
    clubName: 'Night Owls',
    tagline: 'Late books',
    timezone: 'UTC',
    provider: 'google',
  });
  assert.equal(res.status, 201, res.text);
  const auth = new URL(res.body.authUrl);
  assert.equal(auth.origin, 'https://stoa.test');
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM clubs')).n, 0, 'no club until they sign in');
  assert.equal((await site('POST', '/api/clubs', { clubName: 'X', timezone: 'UTC', provider: 'github' })).status, 400);

  const browser = person();
  const done = await google.signIn(browser, auth.pathname + auth.search, {
    sub: '333',
    email: 'owl@gmail.com',
    email_verified: true,
    name: 'Owl',
  });
  assert.equal(done.location, '/');
  const me = (await browser('GET', '/api/me')).body;
  assert.equal(me.club.name, 'Night Owls');
  assert.equal(me.club.tagline, 'Late books');
  assert.equal(me.member.role, 'organizer');
  assert.equal(me.member.email, 'owl@gmail.com');

  // The ticket works once.
  const again = await person()('GET', auth.pathname + auth.search);
  assert.equal(again.location, '/auth#error=ticket');
});

test('members connect Google from their account, but not one another member here already uses', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  const { org } = await newClub(person);
  assert.equal((await person()('GET', '/api/auth/google/start?intent=link')).location, '/auth#error=signed-out');

  // The organizer links a Google account whose address differs from their Stoa email.
  const res = await google.signIn(org, '/api/auth/google/start?intent=link', {
    sub: '999',
    email: 'other@gmail.com',
    email_verified: true,
  });
  assert.equal(res.location, '/auth#linked=google');
  const fresh = person();
  await google.signIn(fresh, '/api/auth/google/start', { sub: '999', email: 'other@gmail.com', email_verified: true });
  assert.equal((await fresh('GET', '/api/me')).body.member.name, 'Rowan');

  // A second member can't link the same Google account in this club.
  const code = (await org('GET', '/api/club')).body.club.inviteCode;
  const sam = person();
  await sam('POST', '/api/join', { code, name: 'Sam' });
  const taken = await google.signIn(sam, '/api/auth/google/start?intent=link', { sub: '999', email_verified: false });
  assert.equal(taken.location, '/auth#error=taken');
});

test('GitHub sign-in uses the primary verified email', async () => {
  const gh = providers();
  const { person } = setup({ env: { ...GITHUB, APP_URL: 'https://stoa.test' }, fetchImpl: gh.fetchImpl });
  const { org } = await newClub(person);
  const code = (await org('GET', '/api/club')).body.club.inviteCode;
  const browser = person();
  const res = await gh.signIn(browser, `/api/auth/github/start?intent=join&invite=${code}`, {}, { provider: 'github' });
  assert.equal(res.location, '/me?welcome');
  const me = (await browser('GET', '/api/me')).body.member;
  assert.equal(me.name, 'Gita Hub');
  assert.equal(me.email, 'gita@example.com');
});

// UX-009: "Start a club" on the website, then Google, goes straight to naming the club.
test('signing up with Google from "Start a club" lands on the start-a-club form', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const res = await google.signIn(person(), '/api/auth/google/start?intent=signup&next=start', alice);
  assert.equal(res.location, '/clubs/new?welcome');
  const again = await google.signIn(person(), '/api/auth/google/start?intent=signin&next=start', alice);
  assert.equal(again.location, '/clubs/new', 'an account with no club yet still goes to the form');
});

// V-002: "Save" on a book at stoareads.com, then Google: back to the app to save it.
test('signing in with Google to save a book comes back to save it; an unknown book is ignored', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const res = await google.signIn(person(), '/api/auth/google/start?intent=signup&save=meditations', alice);
  assert.equal(res.location, '/save/meditations');
  const again = await google.signIn(person(), '/api/auth/google/start?intent=signin&save=meditations', alice);
  assert.equal(again.location, '/save/meditations', 'an existing account too');
  const bad = await google.signIn(person(), '/api/auth/google/start?intent=signin&save=https%3A%2F%2Fevil.example', alice);
  assert.equal(bad.location, '/');
});

// WS-36: "I've read it" on a book at stoareads.com, then Google: back to /finished/<id>, where a tap marks it read.
test('signing in with Google from "I\u2019ve read it" comes back to mark the book; an unknown book is ignored', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const res = await google.signIn(person(), '/api/auth/google/start?intent=signup&finished=meditations', alice);
  assert.equal(res.location, '/finished/meditations');
  const bad = await google.signIn(person(), '/api/auth/google/start?intent=signin&finished=..%2Fevil', alice);
  assert.equal(bad.location, '/');
});

// One site: Sign in on a stoareads.com page goes to /login?to=<page>; Google brings an existing reader back there.
test('signing in with Google from a page comes back to that page; anything but a path on this site is ignored', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const first = await google.signIn(person(), '/api/auth/google/start?intent=signin&to=%2Fgenre%2Fhistory', alice);
  assert.equal(first.location, '/genre/history', 'a brand-new account goes back to the page too (SPEC-LIGHT-SIGN-IN §3.5)');
  const plain = await google.signIn(person(), '/api/auth/google/start?intent=signin', {
    ...alice,
    sub: 'new-2',
    email: 'new2@gmail.com',
  });
  assert.equal(plain.location, '/welcome/subjects', 'with no page to go back to, a new account starts with its first run');
  // Keep my shelf: the light page sends Google back to itself, which then offers to keep the device shelf.
  const keep = await google.signIn(
    person(),
    '/api/auth/google/start?intent=signin&to=%2Flogin%3Fkeep%3D1%26to%3D%252Fgenre%252Fhistory',
    { ...alice, sub: 'new-3', email: 'new3@gmail.com' },
  );
  assert.equal(keep.location, '/login?keep=1&to=%2Fgenre%2Fhistory');
  // A new account's page passes the same rule as sign-in (Forge): anything that decodes to another origin is refused.
  let deep = '/genre/history';
  for (let i = 0; i < 5; i++) deep = `/login?keep=1&to=${encodeURIComponent(deep)}`;
  let n = 10;
  for (const to of ['%2F%252F%252Fevil.example', '%2F%5Cevil.example', '%2F%255Cevil.example', encodeURIComponent(deep)]) {
    const res = await google.signIn(person(), `/api/auth/google/start?intent=signin&to=${to}`, {
      ...alice,
      sub: `new-${n}`,
      email: `new${n++}@gmail.com`,
    });
    assert.equal(res.location, '/welcome/subjects', `refused for a new account: ${decodeURIComponent(to)}`);
  }
  const back = await google.signIn(person(), '/api/auth/google/start?intent=signin&to=%2Fgenre%2Fhistory', alice);
  assert.equal(back.location, '/genre/history');
  const query = await google.signIn(person(), '/api/auth/google/start?intent=signin&to=%2Fsearch%3Fq%3Dstoic', alice);
  assert.equal(query.location, '/search?q=stoic');
  for (const to of [
    'https%3A%2F%2Fevil.example',
    '%2F%2Fevil.example',
    '%2F%252F%252Fevil.example',
    '%2Fjavascript%3Aalert(1)',
    '%2F',
  ]) {
    const bad = await google.signIn(person(), `/api/auth/google/start?intent=signin&to=${to}`, alice);
    assert.equal(bad.location, '/', `refused: ${decodeURIComponent(to)}`);
  }
  const saving = await google.signIn(
    person(),
    '/api/auth/google/start?intent=signin&save=meditations&to=%2Fgenre%2Fhistory',
    alice,
  );
  assert.equal(saving.location, '/save/meditations', 'saving a book comes first');
});

test('someone an organizer added by email signs in with Google using that address', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  const { org } = await newClub(person);
  const added = await org('POST', '/api/club/members', { email: 'ann@gmail.com', name: 'Ann' });
  assert.equal(added.status, 201);

  const phone = person();
  const res = await google.signIn(phone, '/api/auth/google/start', { sub: '222', email: 'Ann@gmail.com', email_verified: true });
  assert.equal(res.location, '/');
  assert.equal((await phone('GET', '/api/me')).body.member.id, added.body.member.id);
  const ann = (await org('GET', '/api/club')).body.members.find((m) => m.name === 'Ann');
  assert.equal(ann.invited, undefined, 'signed in now, so no longer waiting');
});

test('joining another club with Google, while in one already, joins as the same person', async () => {
  const google = providers();
  const { person, db } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  const { org } = await newClub(person);
  await org('PATCH', '/api/me', { bio: 'Reads history.' });
  await db.run('INSERT INTO clubs (id, name, timezone, invite_code, created_at) VALUES (?, ?, ?, ?, ?)', [
    'club2xxxxx',
    'Night Owls',
    'UTC',
    'owlsinvite12',
    1,
  ]);
  // On a new phone, signed out, the owner opens the second club's invite and continues with Google.
  const phone = person();
  const res = await google.signIn(phone, '/api/auth/google/start?intent=join&invite=owlsinvite12', alice);
  assert.equal(res.status, 302, res.text);
  const me = (await phone('GET', '/api/me')).body;
  assert.equal(me.club.name, 'Night Owls');
  assert.equal(me.member.name, 'Rowan', 'the profile comes along, not the Google name');
  assert.equal(me.member.bio, 'Reads history.');
  assert.deepEqual(
    (await phone('GET', '/api/me/clubs')).body.clubs.map((c) => c.club),
    ['Night Owls', 'Porch Readers'],
  );
});

// S-005: "Read with a club" on a book at stoareads.com, then Google: back to start a club with it.
test('signing in with Google to read a book with a club comes back to /read; an unknown book is ignored', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const res = await google.signIn(person(), '/api/auth/google/start?intent=signup&read=spqr', alice);
  assert.equal(res.location, '/read/spqr');
  const again = await google.signIn(person(), '/api/auth/google/start?intent=signin&read=spqr', alice);
  assert.equal(again.location, '/read/spqr', 'an existing account too');
  const bad = await google.signIn(person(), '/api/auth/google/start?intent=signin&read=nope', alice);
  assert.equal(bad.location, '/');
});

test('signing in with a Google email it has verified proves that address on Stoa', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, APP_URL: 'https://stoa.test' }, fetchImpl: google.fetchImpl });
  const { club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' });
  assert.equal((await ana('GET', '/api/me')).body.member.emailConfirmed, false);
  // An unverified Google address proves nothing.
  await google.signIn(person(), '/api/auth/google/start', { sub: '9', email: 'ana@example.com', email_verified: false });
  assert.equal((await ana('GET', '/api/me')).body.member.emailConfirmed, false);
  const phone = person();
  await google.signIn(phone, '/api/auth/google/start', { sub: '9', email: 'ana@example.com', email_verified: true });
  assert.equal((await phone('GET', '/api/me')).body.member.emailConfirmed, true);
});

test('SP-08: when the owner signs in with Google, a password and session someone set on their unconfirmed email stop working', async () => {
  const google = providers();
  const { person } = setup({ env: { ...GOOGLE, ...SITE }, fetchImpl: google.fetchImpl });
  const signup = await person({ origin: 'https://stoareads.com', 'cf-connecting-ip': '203.0.113.7' })('POST', '/api/accounts', {
    name: 'Squatter',
    email: 'vic@example.com',
    password: 'a long squatter password',
  });
  assert.equal(signup.status, 201, signup.text);
  const squatter = person();
  await squatter('POST', '/api/login', { token: new URL(signup.body.signInUrl).hash.slice(1) });
  assert.equal((await squatter('GET', '/api/me')).status, 200);

  const owner = person();
  await google.signIn(owner, '/api/auth/google/start', {
    sub: '77',
    email: 'vic@example.com',
    email_verified: true,
    name: 'Vic',
  });
  assert.equal((await owner('GET', '/api/me')).status, 200, 'the owner is in');
  assert.equal((await squatter('GET', '/api/me')).status, 401, 'the squatter is signed out');
  const again = await person()('POST', '/api/login/password', { email: 'vic@example.com', password: 'a long squatter password' });
  assert.equal(again.status, 401, 'the squatter’s password no longer works');
});

test('invite-only: Google makes an account only with a working Stoa invite; existing members sign in as before', async () => {
  const google = providers();
  const env = { ...GOOGLE, ...SITE, INVITE_ONLY: 'on' };
  const { db, person } = setup({ env, fetchImpl: google.fetchImpl });
  // Someone new with no invite gets the honest problem page and no account.
  const stranger = person();
  const refused = await google.signIn(stranger, '/api/auth/google/start?intent=signup', alice);
  assert.equal(refused.location, '/auth#error=invite-only');
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM members')).n, 0);

  // A member's invite lets them in, once.
  await db.run(
    "INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES ('INVITER001', '', 'Ana', 'ana@x.org', 'member', 1)",
  );
  await db.run("INSERT INTO invites (code, reader_id, created_at) VALUES ('AbCdEfGh1234', 'INVITER001', 1)");
  const res = await google.signIn(person(), '/api/auth/google/start?intent=signup&invite=AbCdEfGh1234', alice);
  assert.equal(res.location, '/welcome/subjects');
  assert.ok((await db.first('SELECT used_by FROM invites')).used_by);
  const bob = { sub: '222', email: 'bob@example.com', email_verified: true, name: 'Bob' };
  const used = await google.signIn(person(), '/api/auth/google/start?intent=signup&invite=AbCdEfGh1234', bob);
  assert.equal(used.location, '/auth#error=invite-used');

  // Alice, a member now, signs in with no invite.
  assert.equal((await google.signIn(person(), '/api/auth/google/start', alice)).location, '/');
});
