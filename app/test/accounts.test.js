import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;

/** Signs up on the website and follows the one-time link into the app, as the browser would. */
async function signUp(person, body) {
  const site = person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' });
  const res = await site('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const browser = person();
  const signedIn = await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  assert.equal(signedIn.status, 200, signedIn.text);
  return browser;
}

test('signing up makes an account with no club, and club pages wait for one', async () => {
  const { person } = setup({ env: HOSTED, now });
  // A club already exists, so an account with no club must never see it.
  const site = person({ origin: SITE });
  await site('POST', '/api/clubs', { clubName: 'Somebody Else', timezone: 'UTC', name: 'Org', email: 'org@x.org' });

  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana', email: 'Ana@X.org' });
  assert.equal(res.status, 201);
  assert.match(res.body.signInUrl, /^https:\/\/stoareads\.app\/login#[A-Za-z0-9]{32}$/);

  const ana = person();
  const me = (await ana('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).body;
  assert.equal(me.club, null);
  assert.equal(me.member.email, 'ana@x.org');
  assert.equal((await ana('GET', '/api/me')).body.club, null);

  for (const path of ['/api/club', '/api/books', '/api/gatherings', '/api/votes'])
    assert.equal((await ana('GET', path)).status, 409, path);
  // Their own profile and account still work.
  assert.equal((await ana('PATCH', '/api/me', { bio: 'Mostly history' })).status, 200);
  assert.equal((await ana('GET', '/api/me/sessions')).status, 200);
});

test('sign-up checks its input, refuses a used email, and only the website may call it', async () => {
  const { person } = setup({ env: HOSTED, now });
  const site = person({ origin: SITE });
  assert.match((await site('POST', '/api/accounts', { name: 'A' })).body.error, /email is required/);
  assert.equal((await site('POST', '/api/accounts', { email: 'a@x.org' })).body.error, 'Your name is required');
  assert.equal((await site('POST', '/api/accounts', { name: 'A', email: 'a@x.org', password: 'short' })).status, 400);
  assert.equal(
    (await person({ origin: 'https://evil.example' })('POST', '/api/accounts', { name: 'A', email: 'a@x.org' })).status,
    403,
  );

  assert.equal((await site('POST', '/api/accounts', { name: 'A', email: 'a@x.org' })).status, 201);
  const again = await site('POST', '/api/accounts', { name: 'A', email: 'A@x.org' });
  assert.equal(again.status, 409);
  assert.equal(again.body.signIn, 'https://stoareads.app'); // no intent: the app's home (intent-sign-in.test.js)

  // Bots fill in the hidden field and get nothing.
  const bot = await site('POST', '/api/accounts', { name: 'B', email: 'b@x.org', website: 'spam' });
  assert.equal(bot.body.signInUrl, null);
});

test('a self-hosted Stoa has no sign-up and no extra clubs', async () => {
  const { person } = setup({ now });
  const { org } = await newClub(person);
  assert.equal((await person()('POST', '/api/accounts', { name: 'A', email: 'a@x.org' })).status, 404);
  assert.equal((await org('POST', '/api/me/clubs', { clubName: 'Second', timezone: 'UTC' })).status, 404);
});

test('an account starts a club and becomes its organizer, keeping its password', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org', password: 'correct horse' });
  const id = (await ana('GET', '/api/me')).body.member.id;
  assert.equal((await ana('POST', '/api/me/clubs', { timezone: 'UTC' })).body.error, 'Club name is required');
  const res = await ana('POST', '/api/me/clubs', { clubName: 'Night Owls', tagline: 'Sci-fi', timezone: 'UTC' });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.club.name, 'Night Owls');
  assert.ok(res.body.club.inviteCode, 'organizers see the invite code');
  assert.equal(res.body.member.id, id);
  assert.equal((await ana('GET', '/api/club')).body.members.length, 1);

  const laptop = person();
  assert.equal((await laptop('POST', '/api/login/password', { email: 'ana@x.org', password: 'correct horse' })).status, 200);
  assert.equal((await laptop('GET', '/api/me')).body.club.name, 'Night Owls');
});

test('an organizer can start a second club, and signing in then offers both', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org', password: 'correct horse' });
  await ana('POST', '/api/me/clubs', { clubName: 'First', timezone: 'UTC' });
  const second = await ana('POST', '/api/me/clubs', { clubName: 'Second', timezone: 'UTC' });
  assert.equal(second.status, 201);
  assert.equal((await ana('GET', '/api/me')).body.club.name, 'Second', 'this browser moves to the new club');

  const laptop = person();
  const res = await laptop('POST', '/api/login/password', { email: 'ana@x.org', password: 'correct horse' });
  const { choices } = (await laptop('POST', '/api/auth/choose', { token: res.body.choose })).body;
  assert.deepEqual(choices.map((c) => c.club).sort(), ['First', 'Second']);
});

test('someone signed in joins from an invite link as themself', async () => {
  const { person, db } = setup({ env: HOSTED, now });
  const org = await signUp(person, { name: 'Org', email: 'org@x.org' });
  const code = (await org('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC' })).body.club.inviteCode;

  // An account with no club moves in.
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const id = (await ana('GET', '/api/me')).body.member.id;
  const joined = await ana('POST', '/api/join', { code });
  assert.equal(joined.status, 201, joined.text);
  assert.equal(joined.body.member.id, id);
  assert.equal(joined.body.member.role, 'member');
  assert.equal((await ana('POST', '/api/join', { code })).status, 200, 'joining twice is just being there');

  // Someone in another club gets a second membership with the same profile.
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' });
  await ben('PATCH', '/api/me', { bio: 'Poetry' });
  await ben('POST', '/api/me/clubs', { clubName: 'Ben’s club', timezone: 'UTC' });
  const res = await ben('POST', '/api/join', { code });
  assert.equal(res.status, 201);
  assert.equal(res.body.member.bio, 'Poetry');
  assert.equal((await ben('GET', '/api/me')).body.club.name, 'Porch');
  assert.equal((await db.all('SELECT 1 FROM members WHERE email = ?', ['ben@x.org'])).length, 2);
});

test('email sign-in prefers clubs over a leftover account with no club', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    if (String(url).includes('resend')) sent.push(JSON.parse(init.body));
    return Response.json({ id: 'x' });
  };
  const env = { ...HOSTED, EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_test' };
  const { person, db } = setup({ env, now, fetchImpl });
  await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  sent.length = 0;
  await person()('POST', '/api/login/email', { email: 'ana@x.org' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'Your link to sign in');
  assert.equal(sent[0].from, '"StoaReads" <hi@stoareads.app>');

  // Ana also has a membership in a club under the same email, so she has two rows now. (Joining
  // signed out with that email asks her to sign in now; older rows like this can still exist.)
  const org = await signUp(person, { name: 'Org', email: 'org@x.org' });
  const clubId = (await org('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC' })).body.club.id;
  await db.run('INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES (?, ?, ?, ?, ?, ?)', [
    'legacyAna01',
    clubId,
    'Ana',
    'ana@x.org',
    'member',
    now(),
  ]);
  sent.length = 0;
  await person()('POST', '/api/login/email', { email: 'ana@x.org' });
  assert.deepEqual(
    sent.map((m) => m.subject),
    ['Sign in to Porch'],
  );
  assert.equal(sent[0].from, '"Porch via StoaReads" <hi@stoareads.app>');
});

// UX-009: someone who tapped "Start a club" on the website should land on the start-a-club form.
test('signing up to start a club sends the sign-in link on to the start-a-club form', async () => {
  const { person } = setup({ env: HOSTED, now });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana', email: 'ana@x.org', intent: 'start' });
  assert.equal(res.status, 201, res.text);
  assert.match(res.body.signInUrl, /^https:\/\/stoareads\.app\/login\?next=start#[A-Za-z0-9]{32}$/);
  const other = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Bo', email: 'bo@x.org', intent: 'nope' });
  assert.match(other.body.signInUrl, /^https:\/\/stoareads\.app\/login#/, 'any other intent is ignored');
});

// V-002: "Save to your list" on a book at stoareads.com, then sign up: the sign-in link finishes the save.
test('signing up to save a book sends the sign-in link on to save it; an unknown book is ignored', async () => {
  const { person } = setup({ env: HOSTED, now });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana', email: 'ana@x.org', save: 'meditations' });
  assert.equal(res.status, 201, res.text);
  assert.match(res.body.signInUrl, /^https:\/\/stoareads\.app\/login\?save=meditations#[A-Za-z0-9]{32}$/);
  for (const save of ['no-such-book', '../evil', 42]) {
    const other = await person({ origin: SITE })('POST', '/api/accounts', {
      name: 'Bo',
      email: `bo${String(save).length}@x.org`,
      save,
    });
    assert.equal(other.status, 201, other.text);
    assert.match(other.body.signInUrl, /^https:\/\/stoareads\.app\/login#/, `${save} is ignored`);
  }
});

// WS-36: "I've read it" on a book at stoareads.com, then sign up: the sign-in link goes on to /finished/<id>.
test('signing up from "I\u2019ve read it" sends the sign-in link on to mark the book; an unknown book is ignored', async () => {
  const { person } = setup({ env: HOSTED, now });
  const res = await person({ origin: SITE })('POST', '/api/accounts', {
    name: 'Ana',
    email: 'ana@x.org',
    finished: 'meditations',
  });
  assert.equal(res.status, 201, res.text);
  assert.match(res.body.signInUrl, /^https:\/\/stoareads\.app\/login\?finished=meditations#[A-Za-z0-9]{32}$/);
  const other = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Bo', email: 'bo@x.org', finished: '../evil' });
  assert.match(other.body.signInUrl, /^https:\/\/stoareads\.app\/login#/);
});

// S-005: "Read with a club" on a book at stoareads.com, then sign up: the link opens /read/<id>.
test('signing up to read a book with a club sends the sign-in link on to start one with it', async () => {
  const { person } = setup({ env: HOSTED, now });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana', email: 'ana@x.org', read: 'spqr' });
  assert.equal(res.status, 201, res.text);
  assert.match(res.body.signInUrl, /^https:\/\/stoareads\.app\/login\?read=spqr#[A-Za-z0-9]{32}$/);
  const bad = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Bo', email: 'bo@x.org', read: '../evil' });
  assert.match(bad.body.signInUrl, /^https:\/\/stoareads\.app\/login#/);
});

test('a sign-up proves its email only by a link from the inbox, not the one shown on screen', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  const { db, person } = setup({
    env: { SITE_URL: SITE, APP_URL: 'https://stoareads.app', EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' },
    fetchImpl,
  });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana', email: 'ana@x.org' });
  assert.equal(res.status, 201);
  const screen = person();
  await screen('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  assert.equal((await screen('GET', '/api/me')).body.member.emailConfirmed, false);
  const emailed = sent.at(-1).text.match(/https:\/\/\S+\/login\S*#(\S+)/)[1];
  const inbox = person();
  await inbox('POST', '/api/login', { token: emailed });
  assert.equal((await inbox('GET', '/api/me')).body.member.emailConfirmed, true);
  // Rows from before this change were never marked, so they count as confirmed.
  const { id } = await db.first("SELECT id FROM members WHERE email = 'ana@x.org'");
  assert.equal((await db.first('SELECT email_unconfirmed FROM members WHERE id = ?', [id])).email_unconfirmed, null);
});

// SP08-07: "you already have an account" says an email is taken, so one IP gets 10 of those an
// hour; a new person's sign-up from the same IP is untouched.
test('the "already have an account" answer is limited per IP; new sign-ups are not affected', async () => {
  let t = 1_800_000_000_000;
  const { person } = setup({ env: HOSTED, now: () => t });
  const from = (ip) => person({ origin: SITE, 'cf-connecting-ip': ip });
  assert.equal((await from('203.0.113.1')('POST', '/api/accounts', { name: 'Ana', email: 'ana@x.org' })).status, 201);
  const probe = from('198.51.100.7');
  for (let i = 0; i < 10; i++) {
    const res = await probe('POST', '/api/accounts', { name: 'Not Ana', email: 'ana@x.org' });
    assert.equal(res.status, 409, `try ${i + 1}`);
    assert.ok(res.body.signIn);
  }
  const eleventh = await probe('POST', '/api/accounts', { name: 'Not Ana', email: 'ana@x.org' });
  assert.equal(eleventh.status, 429);
  assert.doesNotMatch(eleventh.body.error, /already have/);
  // An honest new person behind the same IP still signs up in one step.
  const ben = await probe('POST', '/api/accounts', { name: 'Ben', email: 'ben@x.org' });
  assert.equal(ben.status, 201);
  assert.ok(ben.body.signInUrl);
  // Another IP is untouched, and the limit clears after an hour.
  assert.equal((await from('198.51.100.8')('POST', '/api/accounts', { name: 'X', email: 'ana@x.org' })).status, 409);
  t += 61 * 60 * 1000;
  assert.equal((await probe('POST', '/api/accounts', { name: 'X', email: 'ana@x.org' })).status, 409);
});
