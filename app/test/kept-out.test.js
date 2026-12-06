import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

// S-S01: organizers see who they kept out, by name and date only, and can let them back in.
test('organizers see who is kept out and can let them back in', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' })).body.member.id;
  const bo = person();
  await bo('POST', '/api/join', { code: club.inviteCode, name: 'Bo', email: 'bo@example.com' });

  assert.deepEqual((await org('GET', '/api/blocks')).body.blocks, []);
  await org('DELETE', `/api/members/${anaId}`, { block: true });
  const { blocks } = (await org('GET', '/api/blocks')).body;
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].name, 'Ana');
  assert.equal(typeof blocks[0].since, 'number');
  // Names and dates only: never the address or its hash.
  assert.deepEqual(Object.keys(blocks[0]).sort(), ['id', 'name', 'since']);
  assert.doesNotMatch(JSON.stringify(blocks), /ana@example\.com|[0-9a-f]{40}/);

  // A member can't list or undo blocks.
  assert.equal((await bo('GET', '/api/blocks')).status, 403);
  assert.equal((await bo('DELETE', `/api/blocks/${blocks[0].id}`)).status, 403);
  // Nor can someone signed out.
  assert.equal((await person()('GET', '/api/blocks')).status, 401);

  // Letting them back in removes only the block: they're not a member until they rejoin.
  assert.equal((await org('DELETE', `/api/blocks/${blocks[0].id}`)).status, 200);
  assert.deepEqual((await org('GET', '/api/blocks')).body.blocks, []);
  assert.equal(
    (await org('GET', '/api/club')).body.members.some((m) => m.name === 'Ana'),
    false,
  );
  assert.equal(
    (await person()('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' })).status,
    201,
  );
  assert.equal((await org('DELETE', `/api/blocks/${blocks[0].id}`)).status, 404);
});

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };

/** Signs up on the website and follows the one-time link in, then starts a club. */
async function organizerOf(person, name, email, n) {
  const site = person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${n}` });
  const res = await site('POST', '/api/accounts', { name, email, password: 'correct horse battery' });
  assert.equal(res.status, 201, res.text);
  const org = person();
  assert.equal((await org('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  const club = (await org('POST', '/api/me/clubs', { clubName: `${name}'s club`, timezone: 'UTC' })).body.club;
  return { org, club };
}

test("an organizer of another club can't see or undo this club's blocks", async () => {
  const { person } = setup({ env: HOSTED });
  const one = await organizerOf(person, 'Uma', 'uma@x.org', 1);
  const two = await organizerOf(person, 'Tess', 'tess@x.org', 2);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: one.club.inviteCode, name: 'Ana', email: 'ana@example.com' })).body.member
    .id;
  await one.org('DELETE', `/api/members/${anaId}`, { block: true });
  const [{ id }] = (await one.org('GET', '/api/blocks')).body.blocks;

  assert.deepEqual((await two.org('GET', '/api/blocks')).body.blocks, []);
  assert.equal((await two.org('DELETE', `/api/blocks/${id}`)).status, 404);
  assert.equal((await one.org('GET', '/api/blocks')).body.blocks.length, 1, 'still kept out');
  // And the block still holds: Ana, signed in, can't come back through the invite.
  assert.notEqual((await ana('POST', '/api/join', { code: one.club.inviteCode })).status, 201);
});
