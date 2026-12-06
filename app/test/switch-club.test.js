import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;

async function signUp(person, name, email) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', { name, email });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('someone in two clubs lists both and switches between them in this browser', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, 'Ana', 'ana@x.org');
  assert.deepEqual((await ana('GET', '/api/me/clubs')).body.clubs, [], 'no club yet, nothing to switch');
  await ana('POST', '/api/me/clubs', { clubName: 'Night Owls', timezone: 'UTC' });
  await ana('POST', '/api/me/clubs', { clubName: 'Atlas Readers', timezone: 'UTC' });

  const { clubs } = (await ana('GET', '/api/me/clubs')).body;
  assert.deepEqual(
    clubs.map((c) => [c.club, c.role, c.current]),
    [
      ['Atlas Readers', 'organizer', true],
      ['Night Owls', 'organizer', false],
    ],
  );
  const owls = clubs.find((c) => c.club === 'Night Owls');
  const res = await ana('POST', '/api/me/switch', { memberId: owls.memberId });
  assert.equal(res.status, 200, res.text);
  assert.equal((await ana('GET', '/api/me')).body.club.name, 'Night Owls');
  // Switching to the club you're in already is a no-op.
  assert.equal((await ana('POST', '/api/me/switch', { memberId: owls.memberId })).status, 200);
  assert.equal((await ana('GET', '/api/me')).body.club.name, 'Night Owls');
});

test('nobody can switch into a membership that is not theirs, even with the same email', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, 'Ana', 'ana@x.org');
  await ana('POST', '/api/me/clubs', { clubName: 'Night Owls', timezone: 'UTC' });
  const code = (await ana('GET', '/api/club')).body.club.inviteCode;

  const ben = await signUp(person, 'Ben', 'ben@x.org');
  await ben('POST', '/api/me/clubs', { clubName: 'Ben Club', timezone: 'UTC' });
  const anaId = (await ana('GET', '/api/me')).body.member.id;

  const theirs = (await ben('GET', '/api/me/clubs')).body.clubs;
  assert.deepEqual(
    theirs.map((c) => c.club),
    ['Ben Club'],
  );
  // Someone signed out joins Ana's club typing Ana's email: that still doesn't make Ana's club theirs.
  const mal = person();
  const joined = await mal('POST', '/api/join', { code, name: 'Mal', email: 'ana@x.org' });
  assert.ok([201, 409].includes(joined.status), joined.text);
  if (joined.status === 201) {
    assert.deepEqual((await mal('GET', '/api/me/clubs')).body.clubs.length, 1);
    assert.equal((await mal('POST', '/api/me/switch', { memberId: anaId })).status, 404);
  }
  const res = await ben('POST', '/api/me/switch', { memberId: anaId });
  assert.equal(res.status, 404);
  assert.equal((await ben('GET', '/api/me')).body.club.name, 'Ben Club');
  assert.equal((await ben('POST', '/api/me/switch', {})).status, 404);
  assert.equal((await person()('POST', '/api/me/switch', { memberId: anaId })).status, 401);
});
