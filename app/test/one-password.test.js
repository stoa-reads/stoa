import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { verifyPassword } from '../src/password.js';

// I-02 (QA1-01): one person, one password, whichever club they set it in.

const SITE = 'https://stoareads.com';
const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' };
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };

async function signUp(person, name, email, password) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name,
    email,
    password,
  });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

/** Ana in two clubs (A, then B, where her browser now is); Ben elsewhere. */
async function anaWorld({ env = {}, fetchImpl } = {}) {
  const t = setup({ env: { ...HOSTED, ...env }, fetchImpl });
  const ana = await signUp(t.person, 'Ana', 'ana@x.org', 'old-password-1');
  assert.equal((await ana('POST', '/api/me/clubs', { clubName: 'Club A', timezone: 'UTC' })).status, 201);
  assert.equal((await ana('POST', '/api/me/clubs', { clubName: 'Club B', timezone: 'UTC' })).status, 201);
  const ben = await signUp(t.person, 'Ben', 'ben@x.org', 'bens-password');
  const anaRows = () => t.db.all('SELECT club_id, password_hash FROM members WHERE email = ? ORDER BY joined_at', ['ana@x.org']);
  assert.equal((await anaRows()).length, 2, 'Club A (her first club takes over the no-club account) and Club B');
  return { ...t, ana, ben, anaRows };
}

/** Signs in with a password and opens the named club (or the only membership). */
async function signInTo(person, email, password, club) {
  const b = person();
  const res = await b('POST', '/api/login/password', { email, password });
  if (res.status !== 200) return { status: res.status, b };
  if (res.body.choose) {
    const { choices } = (await b('POST', '/api/auth/choose', { token: res.body.choose })).body;
    const pick = choices.find((c) => c.club === club);
    if (!pick) return { status: 404, b, clubs: choices.map((c) => c.club) };
    await b('POST', '/api/auth/choose', { token: res.body.choose, memberId: pick.id });
  }
  return { status: 200, b, club: (await b('GET', '/api/me')).body.club?.name };
}

const allMatch = async (rows, password) =>
  (await Promise.all(rows.map((r) => verifyPassword(password, r.password_hash)))).every(Boolean);

test('changing the password in one club changes it for every club', async () => {
  const { person, ana, anaRows } = await anaWorld();
  const tablet = await signInTo(person, 'ana@x.org', 'old-password-1', 'Club A');
  assert.equal(tablet.club, 'Club A');

  assert.equal((await ana('GET', '/api/me')).body.club.name, 'Club B');
  const res = await ana('POST', '/api/me/password', { password: 'new-password-2', currentPassword: 'old-password-1' });
  assert.equal(res.status, 200, res.text);

  // AC2.1: the old password opens nothing; the new one opens both clubs.
  assert.equal((await signInTo(person, 'ana@x.org', 'old-password-1', 'Club A')).status, 401);
  assert.equal((await signInTo(person, 'ana@x.org', 'new-password-2', 'Club A')).club, 'Club A');
  assert.equal((await signInTo(person, 'ana@x.org', 'new-password-2', 'Club B')).club, 'Club B');
  assert.ok(await allMatch(await anaRows(), 'new-password-2'));

  // AC2.3: the other club's devices are signed out; this one stays.
  assert.equal((await tablet.b('GET', '/api/me')).status, 401);
  assert.equal((await ana('GET', '/api/me')).status, 200);
});

test('removing the password removes it from every membership', async () => {
  const { ana, anaRows } = await anaWorld();
  assert.equal((await ana('DELETE', '/api/me/password', { currentPassword: 'old-password-1' })).status, 200);
  assert.ok((await anaRows()).every((r) => r.password_hash === null));
});

test('a reset link sends one email and resets every club, signing out everywhere', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  const { person, ana, anaRows } = await anaWorld({ env: EMAIL, fetchImpl });
  const before = sent.length;
  assert.equal((await person()('POST', '/api/password/forgot', { email: 'ana@x.org' })).status, 200);
  const resets = sent.slice(before);
  assert.equal(resets.length, 1, 'one email per person, not one per club');
  const token = resets[0].text.match(/reset-password#([A-Za-z0-9]+)/)[1];

  const phone = person();
  assert.equal((await phone('POST', '/api/password/reset', { token, password: 'reset-password-3' })).status, 200);
  assert.equal((await signInTo(person, 'ana@x.org', 'old-password-1', 'Club A')).status, 401);
  assert.equal((await signInTo(person, 'ana@x.org', 'reset-password-3', 'Club A')).club, 'Club A');
  assert.equal((await signInTo(person, 'ana@x.org', 'reset-password-3', 'Club B')).club, 'Club B');
  assert.ok(await allMatch(await anaRows(), 'reset-password-3'));
  assert.equal((await ana('GET', '/api/me')).status, 401, 'the old browser is signed out');
});

test('AC2.4: someone who shares nothing keeps their password and sessions', async () => {
  const { person, ana, ben } = await anaWorld();
  await ana('POST', '/api/me/password', { password: 'new-password-2', currentPassword: 'old-password-1' });
  assert.equal((await ben('GET', '/api/me')).status, 200);
  assert.equal((await person()('POST', '/api/login/password', { email: 'ben@x.org', password: 'bens-password' })).status, 200);
});

test('a password change leaves a membership that only shares the email (joining proves no address)', async () => {
  const { db, ana, ben } = await anaWorld();
  assert.equal((await ben('POST', '/api/me/clubs', { clubName: 'Club C', timezone: 'UTC' })).status, 201);
  const club = await db.first("SELECT id FROM clubs WHERE name = 'Club C'");
  await db.run(
    "INSERT INTO members (id, club_id, name, email, role, joined_at, password_hash, reader_id) VALUES ('stranger', ?, 'Not Ana', 'ana@x.org', 'member', 1, 'kept', 'stranger')",
    [club.id],
  );
  await ana('POST', '/api/me/password', { password: 'new-password-2', currentPassword: 'old-password-1' });
  assert.equal((await db.first("SELECT password_hash FROM members WHERE id = 'stranger'")).password_hash, 'kept');
});
