import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { deviceName } from '../src/auth.js';
import { runNotifications } from '../src/notify.js';

const DAY = 24 * 60 * 60 * 1000;
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';
const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' };

function mailbox() {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  return { sent, fetchImpl };
}

test('device names are short and readable', () => {
  const named = (ua) => deviceName(new Request('https://x', { headers: { 'user-agent': ua } }));
  assert.equal(named(IPHONE), 'Safari on iPhone');
  assert.equal(named(MAC_CHROME), 'Chrome on Mac');
  assert.equal(named('Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/131.0'), 'Firefox on Windows');
  assert.equal(named(''), 'Unknown device');
});

test('members see their devices and can sign out the others', async () => {
  const { person } = setup();
  const org = person({ 'user-agent': MAC_CHROME });
  await org('POST', '/api/setup', { clubName: 'C', timezone: 'UTC', name: 'Rowan' });
  const phone = person({ 'user-agent': IPHONE });
  const { code } = (await org('POST', '/api/me/login-code')).body;
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal((await phone('POST', '/api/login', { token: code.toLowerCase().replace('-', ' ') })).status, 200);
  assert.equal((await person()('POST', '/api/login', { token: code })).status, 400, 'a code works once');

  const { sessions } = (await org('GET', '/api/me/sessions')).body;
  assert.deepEqual(
    sessions.map((s) => [s.device, s.current]),
    [
      ['Chrome on Mac', true],
      ['Safari on iPhone', false],
    ],
  );
  assert.equal((await org('DELETE', `/api/me/sessions/${sessions[0].id}`)).status, 400, 'use Sign out for this device');
  assert.equal((await org('DELETE', `/api/me/sessions/${sessions[1].id}`)).status, 200);
  assert.equal((await phone('GET', '/api/me')).status, 401);
  assert.equal((await org('DELETE', `/api/me/sessions/${sessions[1].id}`)).status, 404);

  // Sign out everywhere else.
  for (let i = 0; i < 2; i++) {
    const { code: c } = (await org('POST', '/api/me/login-code')).body;
    await person()('POST', '/api/login', { token: c });
  }
  assert.equal((await org('GET', '/api/me/sessions')).body.sessions.length, 3);
  assert.equal((await org('POST', '/api/me/sessions/sign-out-others')).body.ended, 2);
  assert.equal((await org('GET', '/api/me/sessions')).body.sessions.length, 1);
  assert.equal((await org('GET', '/api/me')).status, 200);
});

test("one member can't see or end another member's sessions", async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  const anaSession = (await ana('GET', '/api/me/sessions')).body.sessions[0].id;
  assert.equal((await org('DELETE', `/api/me/sessions/${anaSession}`)).status, 404);
  assert.equal((await ana('GET', '/api/me')).status, 200);
});

test('sign-in codes expire after 10 minutes', async () => {
  let t = 1_800_000_000_000;
  const { person } = setup({ now: () => t });
  const { org } = await newClub(person);
  const { code } = (await org('POST', '/api/me/login-code')).body;
  t += 11 * 60 * 1000;
  assert.equal((await person()('POST', '/api/login', { token: code })).status, 400);
});

test('sessions end after 90 days away, or a year after signing in', async () => {
  let t = 1_800_000_000_000;
  const { person } = setup({ now: () => t });
  const { org } = await newClub(person);
  t += 89 * DAY;
  assert.equal((await org('GET', '/api/me')).status, 200, 'still signed in, and the visit counts');
  t += 89 * DAY;
  assert.equal((await org('GET', '/api/me')).status, 200);
  t += 91 * DAY;
  assert.equal((await org('GET', '/api/me')).status, 401, 'away too long');
});

test('a session lasts a year at most, however often you visit', async () => {
  let t = 1_800_000_000_000;
  const { person } = setup({ now: () => t });
  const { org } = await newClub(person);
  for (let i = 0; i < 6; i++) {
    t += 60 * DAY;
    assert.equal((await org('GET', '/api/me')).status, 200);
  }
  t += 6 * DAY;
  assert.equal((await org('GET', '/api/me')).status, 401);
});

test('the timer clears out expired sessions and sign-in links', async () => {
  let t = 1_800_000_000_000;
  const { person, db } = setup({ now: () => t });
  const { org } = await newClub(person);
  await org('POST', '/api/me/login-code');
  t += 100 * DAY;
  await runNotifications(db, { env: {}, now: t });
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM sessions')).n, 0);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM login_links')).n, 0);
});

test('without email, a new email address changes at once', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  const res = await org('POST', '/api/me/email', { email: 'New@Example.com' });
  assert.deepEqual(res.body, { email: 'new@example.com', pendingEmail: null });
  assert.equal((await org('GET', '/api/me')).body.member.email, 'new@example.com');
});

test('with email, a new address waits until it is confirmed, and the old one is told', async () => {
  const { sent, fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl });
  const { org } = await newClub(person);
  const res = await org('PATCH', '/api/me', { email: 'rowan@new.org', bio: 'Reads a lot' });
  assert.equal(res.status, 200);
  assert.equal(res.body.member.email, 'rowan@example.com', 'unchanged until confirmed');
  assert.equal(res.body.member.pendingEmail, 'rowan@new.org');
  assert.equal(res.body.member.bio, 'Reads a lot');
  assert.deepEqual(
    sent.map((m) => m.to[0]),
    ['rowan@new.org', 'rowan@example.com'],
  );
  // Saving the profile again with the old address keeps the change waiting.
  assert.equal((await org('PATCH', '/api/me', { email: 'rowan@example.com' })).body.member.pendingEmail, 'rowan@new.org');

  const token = sent[0].text.match(/confirm-email#([A-Za-z0-9]{32})/)[1];
  assert.equal((await person()('POST', '/api/email/confirm', { token: 'nope' })).status, 400);
  // Another device that isn't signed in can't finish the move, and the link still works afterwards (SP-08).
  const elsewhere = await person()('POST', '/api/email/confirm', { token });
  assert.equal(elsewhere.status, 401);
  assert.match(elsewhere.body.error, /Sign in to the account this email is for/);
  assert.deepEqual((await org('POST', '/api/email/confirm', { token })).body, { email: 'rowan@new.org' });
  const me = (await org('GET', '/api/me')).body.member;
  assert.equal(me.email, 'rowan@new.org');
  assert.equal(me.pendingEmail, null);
  assert.equal((await person()('POST', '/api/email/confirm', { token })).status, 400, 'works once');
});

test('an unconfirmed change can be cancelled, and expires after a day', async () => {
  let t = 1_800_000_000_000;
  const { sent, fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl, now: () => t });
  const { org } = await newClub(person);
  await org('POST', '/api/me/email', { email: 'a@new.org' });
  await org('DELETE', '/api/me/email/pending');
  assert.equal((await org('GET', '/api/me')).body.member.pendingEmail, null);
  const cancelled = sent[0].text.match(/confirm-email#([A-Za-z0-9]{32})/)[1];
  assert.equal((await person()('POST', '/api/email/confirm', { token: cancelled })).status, 400);

  await org('POST', '/api/me/email', { email: 'b@new.org' });
  const late = sent.at(-2).text.match(/confirm-email#([A-Za-z0-9]{32})/)[1];
  t += 2 * DAY;
  assert.equal((await person()('POST', '/api/email/confirm', { token: late })).status, 400);
});

test("you can't take an address someone in the club already uses", async () => {
  const { fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl });
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@x.org' });
  assert.equal((await org('POST', '/api/me/email', { email: 'ana@x.org' })).status, 409);
});

test('removing your email takes effect at once', async () => {
  const { fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl });
  const { org } = await newClub(person);
  assert.deepEqual((await org('POST', '/api/me/email', { email: '' })).body, { email: null, pendingEmail: null });
});

test("emailed sign-in links last an hour, and the form can't flood an inbox", async () => {
  let t = 1_800_000_000_000;
  const { sent, fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl, now: () => t });
  await newClub(person);
  const p = person({ 'cf-connecting-ip': '203.0.113.9' });
  for (let i = 0; i < 3; i++) assert.equal((await p('POST', '/api/login/email', { email: 'rowan@example.com' })).status, 200);
  const flood = await p('POST', '/api/login/email', { email: 'rowan@example.com' });
  assert.equal(flood.status, 429);
  assert.match(flood.body.error, /inbox/);
  assert.equal(sent.length, 3);
  // The same answer for an address that isn't a member's, so the limit gives nothing away.
  for (let i = 0; i < 3; i++) await p('POST', '/api/login/email', { email: 'stranger@x.org' });
  assert.equal((await p('POST', '/api/login/email', { email: 'stranger@x.org' })).status, 429);

  const token = sent[0].text.match(/login#([A-Za-z0-9]{32})/)[1];
  assert.match(sent[0].text, /for the next hour/);
  t += 61 * 60 * 1000;
  assert.equal((await person()('POST', '/api/login', { token })).status, 400, 'an hour has passed');

  // From one address, only so many emails an hour in all.
  const other = person({ 'cf-connecting-ip': '203.0.113.10' });
  for (let i = 0; i < 10; i++) await other('POST', '/api/login/email', { email: `p${i}@x.org` });
  assert.equal((await other('POST', '/api/login/email', { email: 'p99@x.org' })).status, 429);
});

test('guessing sign-in codes is slowed down', async () => {
  const { person } = setup();
  await newClub(person);
  const guesser = person({ 'cf-connecting-ip': '198.51.100.1' });
  for (let i = 0; i < 30; i++) assert.equal((await guesser('POST', '/api/login', { token: 'AAAA-AAAA' })).status, 400);
  assert.equal((await guesser('POST', '/api/login', { token: 'AAAA-AAAA' })).status, 429);
  assert.equal((await person({ 'cf-connecting-ip': '198.51.100.2' })('POST', '/api/login', { token: 'x' })).status, 400);
});

test('joining is rate limited per address', async () => {
  const { person } = setup();
  const { club } = await newClub(person);
  const bot = { 'cf-connecting-ip': '192.0.2.1' };
  for (let i = 0; i < 30; i++)
    assert.equal((await person(bot)('POST', '/api/join', { code: club.inviteCode, name: `Bot ${i}` })).status, 201);
  assert.equal((await person(bot)('POST', '/api/join', { code: club.inviteCode, name: 'One more' })).status, 429);
});

test('the server owner can sign an organizer back in with the recovery code', async () => {
  const { person } = setup({ env: { RECOVERY_TOKEN: 'long-secret' } });
  await newClub(person);
  const p = person();
  assert.equal((await p('POST', '/api/recover', { recoveryToken: 'wrong', email: 'rowan@example.com' })).status, 403);
  const res = await p('POST', '/api/recover', { recoveryToken: 'long-secret', email: 'rowan@example.com' });
  assert.equal(res.status, 201);
  assert.equal(res.body.links[0].name, 'Rowan');
  const token = res.body.links[0].url.split('#')[1];
  assert.equal((await p('POST', '/api/login', { token })).body.member.name, 'Rowan');
  assert.equal((await p('POST', '/api/recover', { recoveryToken: 'long-secret', name: 'rowan' })).status, 201, 'or by name');
});

test('recovery is off without a recovery code, and slowed down', async () => {
  const off = setup();
  await newClub(off.person);
  assert.equal((await off.person()('POST', '/api/recover', { recoveryToken: 'x', email: 'rowan@example.com' })).status, 404);

  const { person } = setup({ env: { SETUP_TOKEN: 'setup-secret' } });
  const p = person();
  for (let i = 0; i < 5; i++) await p('POST', '/api/recover', { recoveryToken: 'guess', email: 'a@b.co' });
  assert.equal((await p('POST', '/api/recover', { recoveryToken: 'setup-secret', email: 'a@b.co' })).status, 429);
});

test('the sign-in email carries a code for Stoa installed on a home screen', async () => {
  const { sent, fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl });
  await newClub(person);
  await person()('POST', '/api/login/email', { email: 'rowan@example.com' });
  const code = sent[0].text.match(/type ([A-Z2-9]{4}-[A-Z2-9]{4})/)[1];
  // The installed app types the code into "Sign in with a code", which posts it as a token.
  const app = person();
  const res = await app('POST', '/api/login', { token: code });
  assert.equal(res.status, 200);
  assert.equal(res.body.member.name, 'Rowan');
  assert.equal((await person()('POST', '/api/login', { token: code })).status, 400);
});
