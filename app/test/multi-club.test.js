import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { appSource } from './app-source.js';

// One Stoa account, more than one club (hosted Stoa). The switcher itself is in switch-club.test.js.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;
const app = appSource();
const mobile = readFileSync(new URL('../public/mobile.js', import.meta.url), 'utf8');

async function signUp(person, name, email, password = 'a long password') {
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

async function twoClubs() {
  const t = setup({ env: HOSTED, now });
  const ana = await signUp(t.person, 'Ana', 'ana@x.org');
  await ana('POST', '/api/me/clubs', { clubName: 'Night Owls', timezone: 'UTC' });
  const ben = await signUp(t.person, 'Ben', 'ben@x.org');
  await ben('POST', '/api/me/clubs', { clubName: 'Atlas Readers', timezone: 'UTC' });
  const code = (await ben('GET', '/api/club')).body.club.inviteCode;
  return { ...t, ana, ben, code };
}

test('joining signed out with an email that has an account asks you to sign in, never makes a second account', async () => {
  const { person, db, code } = await twoClubs();
  const res = await person()('POST', '/api/join', { code, name: 'Ana', email: 'ANA@x.org' });
  assert.equal(res.status, 409, res.text);
  assert.equal(res.body.code, 'sign-in');
  assert.match(res.body.error, /already have a Stoa account/);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM members WHERE email = ?', ['ana@x.org'])).n, 1);

  // Signed in, the same invite joins as Ana: one account, both clubs.
  const phone = person();
  assert.equal((await phone('POST', '/api/login/password', { email: 'ana@x.org', password: 'a long password' })).status, 200);
  assert.equal((await phone('POST', '/api/join', { code })).status, 201);
  assert.deepEqual(
    (await phone('GET', '/api/me/clubs')).body.clubs.map((c) => [c.club, c.current]),
    [
      ['Atlas Readers', true],
      ['Night Owls', false],
    ],
  );
});

test('a new email still joins with the form, and an email already in the club still gets "sign in"', async () => {
  const { person, code } = await twoClubs();
  assert.equal((await person()('POST', '/api/join', { code, name: 'Cy', email: 'cy@x.org' })).status, 201);
  const again = await person()('POST', '/api/join', { code, name: 'Ben', email: 'ben@x.org' });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, undefined);
});

test('leaving one of your clubs keeps you signed in, in another of them', async () => {
  const { ana, code } = await twoClubs();
  await ana('POST', '/api/join', { code });
  const me = (await ana('GET', '/api/me')).body;
  assert.equal(me.club.name, 'Atlas Readers');
  const left = await ana('DELETE', `/api/members/${me.member.id}`);
  assert.equal(left.status, 200, left.text);
  assert.equal(left.body.switchedTo, 'Night Owls');
  const after = await ana('GET', '/api/me');
  assert.equal(after.status, 200);
  assert.equal(after.body.club.name, 'Night Owls');
  assert.deepEqual(
    (await ana('GET', '/api/me/clubs')).body.clubs.map((c) => c.club),
    ['Night Owls'],
  );
});

test('the club sheet offers joining and starting another club, on the main app only', () => {
  assert.match(mobile, /hosted \? item\('\/clubs\/join', 'Join with an invite link'\) : null/);
  assert.match(mobile, /hosted \? item\('\/clubs\/new', 'Start a club'\) : null/);
  // Someone in no club can use it too: it's their way in from the menu and Explore (dead-ends walk, Nov 14).
  assert.match(
    app,
    /path === '\/clubs\/join' && config\.site && !config\.home\) return \(await outMod\(\)\)\.joinAnotherPage\(me\)/,
  );
  // An emailed sign-in link opened from the invite page comes back to the invite.
  assert.match(app, /invite \? `\/join\/\$\{invite\}`/);
});

test('Your clubs carries each club’s next set gathering, and only the date (app UX sprint, PR 2)', async () => {
  const { ana, ben, code } = await twoClubs();
  // Ben's club meets tomorrow; Ana's has nothing set. Ana joins Ben's club too.
  const startsAt = now() + 864e5;
  const g = (await ben('POST', '/api/gatherings', { title: 'Spring', startsAt })).body.gathering;
  assert.equal(g.status, 'set');
  await ana('POST', '/api/join', { code });
  const clubs = (await ana('GET', '/api/me/clubs')).body.clubs;
  const atlas = clubs.find((c) => c.club === 'Atlas Readers');
  const owls = clubs.find((c) => c.club === 'Night Owls');
  assert.equal(atlas.next, startsAt);
  assert.equal(atlas.timezone, 'UTC');
  assert.equal(atlas.nextId, g.id, 'the id, so Home links straight to it (PR 7)');
  assert.equal(owls.next, null);
  assert.equal(owls.nextId, null);
  assert.deepEqual(Object.keys(atlas).sort(), [
    'club',
    'clubId',
    'current',
    'image',
    'joinedAt',
    'memberId',
    'next',
    'nextId',
    'role',
    'timezone',
  ]);
  // A past or cancelled gathering is not "next".
  assert.equal((await ben('POST', `/api/gatherings/${g.id}/cancel`, {})).status, 200);
  assert.equal((await ana('GET', '/api/me/clubs')).body.clubs.find((c) => c.club === 'Atlas Readers').next, null);
});
