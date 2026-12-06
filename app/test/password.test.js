import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { hashPassword, verifyPassword } from '../src/password.js';

const MINUTE = 60 * 1000;
const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' };

function mailbox() {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  return { sent, fetchImpl };
}

test('passwords are salted PBKDF2 hashes that verify', async () => {
  const a = await hashPassword('correct horse');
  const b = await hashPassword('correct horse');
  assert.match(a, /^pbkdf2-sha256\$100000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.notEqual(a, b, 'each hash has its own salt');
  assert.equal(await verifyPassword('correct horse', a), true);
  assert.equal(await verifyPassword('correct horsf', a), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
  assert.equal(await verifyPassword('x', null), false);
});

test('join with a password, then sign in with email and password', async () => {
  const { person } = setup();
  const { club } = await newClub(person);
  const ana = person();
  const joined = await ana('POST', '/api/join', {
    code: club.inviteCode,
    name: 'Ana',
    email: 'ana@example.com',
    password: 'reading-is-fun',
  });
  assert.equal(joined.status, 201);
  assert.equal(joined.body.member.hasPassword, true);
  assert.equal(JSON.stringify(joined.body).includes('pbkdf2'), false, 'the hash never leaves the server');

  const laptop = person();
  assert.equal((await laptop('POST', '/api/login/password', { email: 'ANA@example.com', password: 'nope-nope' })).status, 401);
  const ok = await laptop('POST', '/api/login/password', { email: 'ANA@example.com', password: 'reading-is-fun' });
  assert.equal(ok.status, 200);
  assert.equal((await laptop('GET', '/api/me')).body.member.name, 'Ana');

  // An unknown email gets the same answer as a wrong password.
  const unknown = await person()('POST', '/api/login/password', { email: 'who@example.com', password: 'reading-is-fun' });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.error, 'That email and password don’t match');
});

test('sign-up checks the password', async () => {
  const { person } = setup();
  const { club } = await newClub(person);
  const short = await person()('POST', '/api/join', { code: club.inviteCode, name: 'B', email: 'b@x.co', password: 'short' });
  assert.equal(short.status, 400);
  assert.match(short.body.error, /at least 8/);
  const noEmail = await person()('POST', '/api/join', { code: club.inviteCode, name: 'B', password: 'long enough' });
  assert.equal(noEmail.status, 400);
  assert.match(noEmail.body.error, /email/);
  // Without a password, joining works as before and nobody can sign in with one.
  const plain = await person()('POST', '/api/join', { code: club.inviteCode, name: 'C', email: 'c@x.co' });
  assert.equal(plain.status, 201);
  assert.equal(plain.body.member.hasPassword, false);
  assert.equal((await person()('POST', '/api/login/password', { email: 'c@x.co', password: '' })).status, 400);
});

test('setup takes a password for the first organizer', async () => {
  const { person } = setup();
  const org = person();
  const res = await org('POST', '/api/setup', {
    clubName: 'C',
    timezone: 'UTC',
    name: 'Rowan',
    email: 'rowan@example.com',
    password: 'porch-and-books',
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.member.hasPassword, true);
  assert.equal(
    (await person()('POST', '/api/login/password', { email: 'rowan@example.com', password: 'porch-and-books' })).status,
    200,
  );
});

test('set, change and remove a password from your account', async () => {
  let t = 1_800_000_000_000;
  const { person } = setup({ now: () => t });
  const { org } = await newClub(person);
  assert.equal((await org('POST', '/api/me/password', { password: 'first-password' })).body.hasPassword, true);
  assert.equal((await org('GET', '/api/me')).body.member.hasPassword, true);

  const phone = person();
  assert.equal(
    (await phone('POST', '/api/login/password', { email: 'rowan@example.com', password: 'first-password' })).status,
    200,
  );

  // Later, changing it asks for the current one.
  t += 60 * MINUTE;
  const without = await org('POST', '/api/me/password', { password: 'second-password' });
  assert.equal(without.status, 403);
  const wrong = await org('POST', '/api/me/password', { password: 'second-password', currentPassword: 'nope' });
  assert.equal(wrong.status, 403);
  const changed = await org('POST', '/api/me/password', { password: 'second-password', currentPassword: 'first-password' });
  assert.equal(changed.status, 200);
  assert.equal((await phone('GET', '/api/me')).status, 401, 'other devices are signed out');
  assert.equal((await org('GET', '/api/me')).status, 200, 'this one stays signed in');
  assert.equal(
    (await person()('POST', '/api/login/password', { email: 'rowan@example.com', password: 'first-password' })).status,
    401,
  );

  // Someone who just signed in with a code can set a new one without the old one (they forgot it).
  const { code } = (await org('POST', '/api/me/login-code')).body;
  const fresh = person();
  await fresh('POST', '/api/login', { token: code });
  assert.equal((await fresh('POST', '/api/me/password', { password: 'third-password' })).status, 200);
  assert.equal((await org('GET', '/api/me')).status, 401, 'a new password signs out the rest again');

  t += 60 * MINUTE;
  assert.equal((await fresh('DELETE', '/api/me/password', {})).status, 403);
  assert.equal((await fresh('DELETE', '/api/me/password', { currentPassword: 'third-password' })).body.hasPassword, false);
  assert.equal(
    (await person()('POST', '/api/login/password', { email: 'rowan@example.com', password: 'third-password' })).status,
    401,
  );
});

test('a password needs an email to sign in with', async () => {
  const { person } = setup();
  const { club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  const res = await ana('POST', '/api/me/password', { password: 'long enough' });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /email/);
});

test('guessing passwords is rate limited', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  await org('POST', '/api/me/password', { password: 'the-real-one' });
  const guesser = person({ 'cf-connecting-ip': '203.0.113.9' });
  for (let i = 0; i < 8; i++)
    assert.equal(
      (await guesser('POST', '/api/login/password', { email: 'rowan@example.com', password: `guess-${i}` })).status,
      401,
    );
  const blocked = await guesser('POST', '/api/login/password', { email: 'rowan@example.com', password: 'the-real-one' });
  assert.equal(blocked.status, 429);
  // From anywhere: the limit is on the address too.
  const elsewhere = person({ 'cf-connecting-ip': '198.51.100.2' });
  assert.equal(
    (await elsewhere('POST', '/api/login/password', { email: 'rowan@example.com', password: 'the-real-one' })).status,
    429,
  );
});

test('forgot password: an emailed link sets a new one and signs out everywhere', async () => {
  const { sent, fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl });
  const { org } = await newClub(person);
  await org('POST', '/api/me/password', { password: 'forgotten-one' });

  const visitor = person();
  assert.equal((await visitor('POST', '/api/password/forgot', { email: 'nobody@example.com' })).status, 200);
  assert.equal(sent.length, 0, 'same answer, but no email for strangers');
  assert.equal((await visitor('POST', '/api/password/forgot', { email: 'rowan@example.com' })).status, 200);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /Reset your Stoa password/);
  const token = sent[0].text.match(/reset-password#([A-Za-z0-9]+)/)[1];

  // The reset token isn't a sign-in link.
  assert.equal((await person()('POST', '/api/login', { token })).status, 400);
  assert.equal((await visitor('POST', '/api/password/reset', { token, password: 'short' })).status, 400);
  const reset = await visitor('POST', '/api/password/reset', { token, password: 'brand-new-one' });
  assert.equal(reset.status, 200);
  assert.equal((await visitor('GET', '/api/me')).body.member.name, 'Rowan');
  assert.equal((await org('GET', '/api/me')).status, 401, 'old devices are signed out');
  assert.match(sent.at(-1).subject, /password changed/);
  assert.equal((await person()('POST', '/api/password/reset', { token, password: 'another-one' })).status, 400, 'works once');
  assert.equal(
    (await person()('POST', '/api/login/password', { email: 'rowan@example.com', password: 'brand-new-one' })).status,
    200,
  );
});

test('reset links expire after an hour, and forgot is off without email', async () => {
  let t = 1_800_000_000_000;
  const { sent, fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl, now: () => t });
  await newClub(person);
  await person()('POST', '/api/password/forgot', { email: 'rowan@example.com' });
  const token = sent[0].text.match(/reset-password#([A-Za-z0-9]+)/)[1];
  t += 61 * MINUTE;
  assert.equal((await person()('POST', '/api/password/reset', { token, password: 'brand-new-one' })).status, 400);

  const { person: other } = setup();
  await newClub(other);
  assert.equal((await other()('POST', '/api/password/forgot', { email: 'rowan@example.com' })).status, 404);
});

test('the same password in two hosted clubs asks which to open', async () => {
  const env = { SITE_URL: 'https://stoareads.com' };
  const { person } = setup({ env });
  const start = (clubName) =>
    person({ origin: 'https://stoareads.com' })('POST', '/api/clubs', {
      clubName,
      timezone: 'UTC',
      name: 'Rowan',
      email: 'rowan@example.com',
      password: 'one-for-both',
    });
  assert.equal((await start('Porch')).status, 201);
  assert.equal((await start('Shelf')).status, 201);
  const short = await person({ origin: 'https://stoareads.com' })('POST', '/api/clubs', {
    clubName: 'X',
    timezone: 'UTC',
    name: 'S',
    email: 's@example.com',
    password: 'short',
  });
  assert.equal(short.status, 400);

  const me = person();
  const res = await me('POST', '/api/login/password', { email: 'rowan@example.com', password: 'one-for-both' });
  assert.equal(res.status, 200);
  assert.ok(res.body.choose);
  const { choices } = (await me('POST', '/api/auth/choose', { token: res.body.choose })).body;
  assert.deepEqual(choices.map((c) => c.club).sort(), ['Porch', 'Shelf']);
  await me('POST', '/api/auth/choose', { token: res.body.choose, memberId: choices[0].id });
  assert.equal((await me('GET', '/api/me')).status, 200);
});

test('a private club stays invite only: a password signs in members, never makes one', async () => {
  const { person } = setup({ env: { PRIVATE: 'true' } });
  await newClub(person);
  assert.equal(
    (await person()('POST', '/api/login/password', { email: 'new@example.com', password: 'let-me-in-pls' })).status,
    401,
  );
  assert.equal(
    (await person()('POST', '/api/join', { code: 'wrong', name: 'X', email: 'x@x.co', password: 'let-me-in-pls' })).status,
    404,
  );
});

test('PASSWORD_ROUNDS lowers the rounds for new hashes, within limits', async () => {
  const { rounds } = await import('../src/password.js');
  assert.equal(rounds({}), 100000);
  assert.equal(rounds({ PASSWORD_ROUNDS: '50000' }), 50000);
  assert.equal(rounds({ PASSWORD_ROUNDS: '5' }), 20000);
  assert.equal(rounds({ PASSWORD_ROUNDS: '900000' }), 100000);
  const { person } = setup({ env: { PASSWORD_ROUNDS: '50000' } });
  const { org } = await newClub(person);
  await org('POST', '/api/me/password', { password: 'fifty-thousand' });
  assert.equal(
    (await person()('POST', '/api/login/password', { email: 'rowan@example.com', password: 'fifty-thousand' })).status,
    200,
  );
});

test('a password reset proves the address, so club email starts reaching it', async () => {
  const { sent, fetchImpl } = mailbox();
  const { person } = setup({ env: EMAIL, fetchImpl });
  const { club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' });
  assert.equal((await ana('GET', '/api/me')).body.member.emailConfirmed, false);
  await person()('POST', '/api/password/forgot', { email: 'ana@example.com' });
  const token = sent.at(-1).text.match(/reset-password#([A-Za-z0-9]+)/)[1];
  const visitor = person();
  assert.equal((await visitor('POST', '/api/password/reset', { token, password: 'brand-new-one' })).status, 200);
  assert.equal((await visitor('GET', '/api/me')).body.member.emailConfirmed, true);
});
