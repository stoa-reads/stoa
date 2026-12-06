import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setup, newClub } from './helpers.js';
import { welcomeMail } from '../src/request-mail.js';
import { eraseAccount } from '../src/account-delete.js';

const SITE = 'https://stoareads.com';
const hashOf = (email) => createHash('sha256').update(email).digest('hex');
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app', INVITE_ONLY: 'on', INVITE_ADMIN_HASHES: hashOf('boss@x.org') };
let clock = 1_800_000_000_000;
const now = () => clock;

let ip = 1;
/** Signs up on the website (with an invite code or not) and signs in from the one-time link. */
async function signUp(person, body) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': `198.51.100.${ip++}` })('POST', '/api/accounts', body);
  if (res.status !== 201) return { res };
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return { res, browser };
}

/** An existing account: made while invites were off, then signed in. */
async function existing(env, person, name, email) {
  const { res, browser } = await signUp(person, { name, email });
  assert.equal(res.status, 201, res.text);
  return browser;
}

test('invite-only: no invite, no new account; with one, a new account, and the link works once', async () => {
  const env = { ...HOSTED, INVITE_ONLY: 'off' };
  const { person } = setup({ env, now });
  const ana = await existing(env, person, 'Ana Reader', 'ana@x.org');
  env.INVITE_ONLY = 'on';

  const none = await signUp(person, { name: 'Ben', email: 'ben@x.org' });
  assert.equal(none.res.status, 403);
  assert.match(none.res.body.error, /invite-only/);

  const made = await ana('POST', '/api/me/invites', { note: 'Ben from work' });
  assert.equal(made.status, 201, made.text);
  assert.match(made.body.invite.url, /^https:\/\/stoareads\.com\/invite\/[A-Za-z0-9]{12}$/);
  assert.equal(made.body.left, 9);
  const code = made.body.invite.code;

  // The public lookup gives the inviter's name only.
  const look = await person()('GET', `/api/stoa-invite/${code}`);
  assert.deepEqual(look.body, { inviter: { name: 'Ana Reader' } });

  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org', invite: code });
  assert.equal(ben.res.status, 201, ben.res.text);
  // Used: it no longer works, and Ana sees who joined.
  assert.equal((await person()('GET', `/api/stoa-invite/${code}`)).status, 404);
  const again = await signUp(person, { name: 'Cy', email: 'cy@x.org', invite: code });
  assert.equal(again.res.status, 403);
  assert.match(again.res.body.error, /used or cancelled/);
  const mine = (await ana('GET', '/api/me/invites')).body;
  assert.equal(mine.left, 9);
  assert.equal(mine.invites[0].usedBy.name, 'Ben');
  assert.equal(mine.invites[0].note, 'Ben from work');

  // The new member has ten of their own.
  assert.equal((await ben.browser('GET', '/api/me/invites')).body.left, 10);
  // Existing members still sign in with no invite.
  assert.equal((await ana('GET', '/api/me')).status, 200);
});

test('an email that already has an account never uses up an invite', async () => {
  const env = { ...HOSTED, INVITE_ONLY: 'off' };
  const { person } = setup({ env, now });
  const ana = await existing(env, person, 'Ana', 'ana@x.org');
  env.INVITE_ONLY = 'on';
  const code = (await ana('POST', '/api/me/invites', {})).body.invite.code;
  const taken = await signUp(person, { name: 'Ana', email: 'ana@x.org', invite: code });
  assert.equal(taken.res.status, 409);
  assert.equal((await person()('GET', `/api/stoa-invite/${code}`)).status, 200, 'still works');
});

test('ten invites each; cancelling an unused one gives it back; admins have no limit', async () => {
  const env = { ...HOSTED, INVITE_ONLY: 'off' };
  const { person } = setup({ env, now });
  const ana = await existing(env, person, 'Ana', 'ana@x.org');
  const boss = await existing(env, person, 'Rowan', 'Boss@X.org');
  env.INVITE_ONLY = 'on';

  const codes = [];
  for (let i = 0; i < 10; i++) codes.push((await ana('POST', '/api/me/invites', {})).body.invite.code);
  const full = await ana('POST', '/api/me/invites', {});
  assert.equal(full.status, 409);
  assert.match(full.body.error, /all 10/);

  const cancelled = await ana('DELETE', `/api/me/invites/${codes[0]}`);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.left, 1);
  assert.equal((await person()('GET', `/api/stoa-invite/${codes[0]}`)).status, 404, 'a cancelled link stops at once');
  assert.equal((await ana('POST', '/api/me/invites', {})).status, 201);
  // Someone else's invite can't be cancelled.
  assert.equal((await boss('DELETE', `/api/me/invites/${codes[1]}`)).status, 404);

  for (let i = 0; i < 12; i++) assert.equal((await boss('POST', '/api/me/invites', {})).status, 201);
  const b = (await boss('GET', '/api/me/invites')).body;
  assert.equal(b.unlimited, true);
  assert.equal(b.left, null);
  assert.equal(b.invites.length, 12);
});

test('admins come from the INVITE_ADMIN_HASHES secret or the old INVITE_ADMINS var; with neither, nobody is unlimited', async () => {
  for (const admins of [{ INVITE_ADMINS: hashOf('boss@x.org') }, {}]) {
    const env = { ...HOSTED, INVITE_ADMIN_HASHES: undefined, ...admins, INVITE_ONLY: 'off' };
    const { person } = setup({ env, now });
    const boss = await existing(env, person, 'Boss', 'boss@x.org');
    env.INVITE_ONLY = 'on';
    assert.equal((await boss('GET', '/api/me/invites')).body.unlimited, Boolean(admins.INVITE_ADMINS));
  }
});

test('club invite links still bring new people in, with no Stoa invite', async () => {
  const env = { ...HOSTED, INVITE_ONLY: 'off' };
  const { person } = setup({ env, now });
  const ana = await existing(env, person, 'Ana', 'ana@x.org');
  assert.equal((await ana('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC' })).status, 201);
  const club = (await ana('GET', '/api/club')).body.club;
  env.INVITE_ONLY = 'on';
  const dee = person();
  const joined = await dee('POST', '/api/join', { code: club.inviteCode, name: 'Dee', email: 'dee@x.org' });
  assert.equal(joined.status, 201, joined.text);
  assert.equal((await dee('GET', '/api/club')).body.club.name, 'Porch');
});

test('starting a club from the website without an account needs an invite too', async () => {
  const env = { ...HOSTED, INVITE_ONLY: 'off' };
  const { person } = setup({ env, now });
  const ana = await existing(env, person, 'Ana', 'ana@x.org');
  env.INVITE_ONLY = 'on';
  const site = person({ origin: SITE, 'cf-connecting-ip': '198.51.100.200' });
  const body = { clubName: 'Night Owls', timezone: 'UTC', name: 'Eve', email: 'eve@x.org' };
  assert.equal((await site('POST', '/api/clubs', body)).status, 403);
  const code = (await ana('POST', '/api/me/invites', {})).body.invite.code;
  assert.equal((await site('POST', '/api/clubs', { ...body, invite: code })).status, 201);
  assert.equal((await person()('GET', `/api/stoa-invite/${code}`)).status, 404);
});

test('with INVITE_ONLY off (the default), sign-up works as before and there are no invites anywhere', async () => {
  const env = { ...HOSTED, INVITE_ONLY: 'off' };
  const { db, person } = setup({ env, now });
  const { res, browser } = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  assert.equal(res.status, 201);
  assert.equal((await browser('GET', '/api/me/invites')).status, 404, 'Settings shows no Invite friends');
  assert.equal((await browser('POST', '/api/me/invites', {})).status, 404);
  await db.run("INSERT INTO invites (code, reader_id, created_at) VALUES ('AbCdEf123456', 'r1', 0)");
  assert.equal((await person()('GET', '/api/stoa-invite/AbCdEf123456')).status, 404, 'the site shows no invite page');
});

test('a self-hosted Stoa has no invites', async () => {
  const { person } = setup({ now });
  const { org } = await newClub(person);
  assert.equal((await org('GET', '/api/me/invites')).status, 404);
});

test('erasing an account erases the invites it made, and forgets who joined with one', async () => {
  const env = { ...HOSTED, INVITE_ONLY: 'off' };
  const { db, person } = setup({ env, now });
  const ana = await existing(env, person, 'Ana', 'ana@x.org');
  env.INVITE_ONLY = 'on';
  const code = (await ana('POST', '/api/me/invites', { note: 'for Ben' })).body.invite.code;
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org', invite: code });
  const benReader = (await db.first('SELECT id FROM members WHERE email = ?', ['ben@x.org'])).id;
  await ben.browser('GET', '/api/me/invites'); // settles Ben's reader id
  await eraseAccount(db, benReader, false, { now: clock });
  assert.equal((await db.first('SELECT used_by FROM invites WHERE code = ?', [code])).used_by, null);
  const anaReader = (await db.first('SELECT reader_id FROM members WHERE email = ?', ['ana@x.org'])).reader_id;
  await eraseAccount(db, anaReader, false, { now: clock });
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM invites')).n, 0);
});

test('the welcome email: six parts, the invite count, and a sign-in button only with a token', () => {
  const env = { SITE_URL: SITE, INVITE_ONLY: 'on' };
  const withLink = welcomeMail(env, { to: 'a@x.org', name: 'Ana Reader', token: 'T0K3N', next: '?save=x' });
  assert.equal(withLink.subject, 'Welcome to StoaReads');
  assert.match(withLink.text, /^Welcome to Stoa\n\nHi Ana,/);
  assert.match(withLink.text, /Sign in to Stoa:\nhttps:\/\/stoareads\.com\/login\?save=x#T0K3N/);
  assert.match(withLink.text, /You have 10 invites/);
  assert.match(withLink.text, /Invite friends: https:\/\/stoareads\.com\/settings#invites/);
  assert.equal((withLink.html.match(/font:400 20px\/26px/g) || []).length, 6);
  const google = welcomeMail(env, { to: 'a@x.org', name: 'Ana', token: null });
  assert.match(google.text, /Open Stoa:\nhttps:\/\/stoareads\.com\//);
  assert.doesNotMatch(google.text, /button above signs you in once/);
});

test('with INVITE_ONLY off, the welcome email has five parts and says nothing about invites', () => {
  const mail = welcomeMail({ SITE_URL: SITE }, { to: 'a@x.org', name: 'Ana', token: null });
  assert.equal((mail.html.match(/font:400 20px\/26px/g) || []).length, 5);
  assert.doesNotMatch(mail.text, /invite-only|invites|settings#invites/i);
  assert.match(mail.html, />V</);
  assert.doesNotMatch(mail.html, />VI</);
});

test('/api/config says invite-only only on a hosted Stoa with the flag on, so sign-up prompts say how to get in', async () => {
  const { config } = await import('../src/api.js');
  assert.equal(config({ ...HOSTED, INVITE_ONLY: 'on' }).inviteOnly, true);
  assert.equal(config({ ...HOSTED, INVITE_ONLY: 'off' }).inviteOnly, false);
  assert.equal(config({ INVITE_ONLY: 'on' }).inviteOnly, false, 'a self-hosted Stoa');
  const { INVITE_LINE, INVITE_NEW_HERE } = await import('../public/invite-copy.js');
  assert.equal(INVITE_LINE, 'Have an invite? Open the link you were sent to join.');
  assert.equal(INVITE_NEW_HERE, 'New here? Stoa is invite-only for now. Open the invite link a member sent you.');
});
