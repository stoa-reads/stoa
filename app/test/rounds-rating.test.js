import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { handleApi } from '../src/api.js';

// the owner 13:21Z Dec 9 2026: a club setting where each member reads their own book and the club meets to talk about them,
// still with rating and reviews. The club's read format, and a member's laurels for their own pick (Forge's five
// changes, Dec 9: validation, visibility, export, deletes).

const DAY = 864e5;
const T0 = 1_800_000_000_000;

async function club({ env } = {}) {
  let t = T0;
  const clock = () => t;
  const s = setup({ env, now: clock });
  const { org, club } = await newClub(s.person);
  const people = {};
  for (const name of ['Ana Lee', 'Ben Okafor']) {
    const p = s.person();
    const res = await p('POST', '/api/join', { code: club.inviteCode, name });
    assert.equal(res.status, 201, res.text);
    people[name.split(' ')[0]] = p;
  }
  return { ...s, org, club, ...people, tick: (ms) => (t += ms), clock };
}

const view = async (p) => (await p('GET', '/api/club/round')).body.round;
const rate = (p, id, rating) => p('PUT', `/api/club/rounds/${id}/rating`, { rating });

async function metRound(c) {
  const g = (await c.org('POST', '/api/gatherings', { title: 'Night', startsAt: c.clock() + DAY })).body.gathering;
  const round = (await c.org('POST', '/api/club/rounds', { gatheringId: g.id })).body.round;
  return { round, g };
}

test('read format: organisers set own or null; anything else is a 400; members cannot', async () => {
  const { org, Ana } = await club();
  assert.equal((await org('GET', '/api/club')).body.club.readFormat, 'one', 'NULL reads as one book');
  assert.equal((await Ana('PATCH', '/api/club', { readFormat: 'own' })).status, 403);
  for (const bad of ['one', 'OWN', '', 1, true, {}])
    assert.equal((await org('PATCH', '/api/club', { readFormat: bad })).status, 400, String(bad));
  const set = await org('PATCH', '/api/club', { readFormat: 'own' });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.club.readFormat, 'own');
  assert.equal((await Ana('GET', '/api/club')).body.club.readFormat, 'own', 'members see the format');
  // Other settings leave it as it is.
  await org('PATCH', '/api/club', { tagline: 'Hi' });
  assert.equal((await org('GET', '/api/club')).body.club.readFormat, 'own');
  assert.equal((await org('PATCH', '/api/club', { readFormat: null })).body.club.readFormat, 'one');
});

test('rating: whole laurels 1 to 5 only; 0, 4.5, "5", null and missing are 400s', async () => {
  const c = await club();
  const { round } = await metRound(c);
  await c.Ana('PUT', `/api/club/rounds/${round.id}/pick`, { book: { title: 'Dune' } });
  for (const bad of [0, 6, 4.5, '5', null, undefined, -1])
    assert.equal((await rate(c.Ana, round.id, bad)).status, 400, String(bad));
  assert.equal((await c.Ana('PUT', `/api/club/rounds/${round.id}/rating`, {})).status, 400, 'missing');
  const ok = await rate(c.Ana, round.id, 5);
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.round.mine.rating, 5);
  assert.equal((await c.Ana('POST', `/api/club/rounds/${round.id}/rating`, { rating: 3 })).status, 405);
});

test('rating needs a pick of your own, and another club’s round is a 404', async () => {
  const c = await club();
  const { round } = await metRound(c);
  assert.equal((await rate(c.Ana, round.id, 4)).status, 409, 'no pick yet');
  await c.Ana('PUT', `/api/club/rounds/${round.id}/pick`, { skip: true });
  assert.equal((await rate(c.Ana, round.id, 4)).status, 409, 'sitting out');
  assert.equal((await rate(c.Ana, 'nope', 4)).status, 404);
  await c.db.run("INSERT INTO clubs (id, name, invite_code, timezone, created_at) VALUES ('club-b', 'B', 'codeb', 'UTC', 1)");
  await c.db.run("UPDATE club_rounds SET club_id = 'club-b' WHERE id = ?", [round.id]);
  assert.equal((await rate(c.Ana, round.id, 4)).status, 404);
  assert.equal((await c.Ana('DELETE', `/api/club/rounds/${round.id}/rating`)).status, 404);
});

test('who sees a rating: only its member until the club has met, then the club beside a shown pick only', async () => {
  const c = await club();
  const { round } = await metRound(c);
  const id = round.id;
  await c.Ana('PUT', `/api/club/rounds/${id}/pick`, { book: { title: 'Dune' } });
  await c.Ben('PUT', `/api/club/rounds/${id}/pick`, { book: { title: 'Middlemarch' } });
  await c.org('PUT', `/api/club/rounds/${id}/pick`, { book: { title: 'Hidden Book' } });
  await c.Ana('PATCH', `/api/club/rounds/${id}/pick`, { shown: true });
  await c.Ben('PATCH', `/api/club/rounds/${id}/pick`, { shown: true });
  await rate(c.Ana, id, 3);
  await rate(c.Ben, id, 5);
  await rate(c.org, id, 1);
  // Before the gathering: nobody else sees any rating, in any field.
  const before = await view(c.Ben);
  assert.equal(before.mine.rating, 5);
  assert.deepEqual(before.sharebacks, []);
  assert.ok(!JSON.stringify(before).includes('"rating":3'));
  // After it: shown picks with a rating are on What we read, highest first; the hidden pick is in neither list nor order.
  c.tick(2 * DAY);
  const after = await view(c.Ben);
  assert.deepEqual(
    after.sharebacks.map((s) => [s.name, s.book.title, s.rating, s.body]),
    [
      ['Ben', 'Middlemarch', 5, null],
      ['Ana', 'Dune', 3, null],
    ],
  );
  assert.ok(!JSON.stringify(after).includes('Hidden Book'));
  assert.equal((await view(c.org)).mine.rating, 1, 'the hidden pick’s member still sees their own');
  // Words and laurels sit together; switching the pick off takes both away on the next request.
  await c.Ana('PUT', `/api/club/rounds/${id}/shareback`, { body: 'Sand everywhere.' });
  assert.deepEqual(
    (await view(c.Ben)).sharebacks.map((s) => [s.name, s.rating, s.body]),
    [
      ['Ben', 5, null],
      ['Ana', 3, 'Sand everywhere.'],
    ],
  );
  await c.Ana('PATCH', `/api/club/rounds/${id}/pick`, { shown: false });
  const hidden = await view(c.Ben);
  assert.deepEqual(
    hidden.sharebacks.map((s) => s.name),
    ['Ben'],
  );
  assert.ok(!JSON.stringify(hidden).includes('Dune'));
  // Our shelf carries no ratings.
  assert.ok(!JSON.stringify((await c.Ben('GET', '/api/club/rounds')).body).includes('rating'));
});

test('a rating can be changed or taken off after the round ends', async () => {
  const c = await club();
  const { round } = await metRound(c);
  await c.Ana('PUT', `/api/club/rounds/${round.id}/pick`, { book: { title: 'Dune' } });
  await c.org('POST', `/api/club/rounds/${round.id}/end`, {});
  assert.equal((await rate(c.Ana, round.id, 2)).body.round.mine.rating, 2);
  const off = await c.Ana('DELETE', `/api/club/rounds/${round.id}/rating`);
  assert.equal(off.status, 200, off.text);
  assert.equal(off.body.round.mine.rating, null);
  assert.equal((await c.db.first('SELECT rating FROM round_picks')).rating, null);
});

test('a new book, or sitting out then the same book again, never brings an old rating back (Forge)', async () => {
  const c = await club();
  const { round } = await metRound(c);
  const id = round.id;
  const pick = (title) => c.Ana('PUT', `/api/club/rounds/${id}/pick`, { book: { title } });
  await pick('Dune');
  await rate(c.Ana, id, 4);
  assert.equal((await pick('Dune')).body.round.mine.rating, 4, 'the same book keeps it');
  assert.equal((await pick('Emma')).body.round.mine.rating, null);
  await rate(c.Ana, id, 4);
  await c.Ana('PUT', `/api/club/rounds/${id}/pick`, { skip: true });
  assert.equal((await c.db.first('SELECT rating FROM round_picks')).rating, null);
  assert.equal((await pick('Emma')).body.round.mine.rating, null);
});

test('deleting the pick, leaving, removal and club delete take the rating with the row', async () => {
  const c = await club();
  const { round } = await metRound(c);
  const ids = Object.fromEntries((await c.db.all('SELECT id, name FROM members')).map((m) => [m.name.split(' ')[0], m.id]));
  for (const p of [c.Ana, c.Ben, c.org]) {
    await p('PUT', `/api/club/rounds/${round.id}/pick`, { book: { title: 'Dune' } });
    await rate(p, round.id, 4);
  }
  const rated = async (id) =>
    (await c.db.first('SELECT COUNT(*) AS n FROM round_picks WHERE member_id = ? AND rating IS NOT NULL', [id])).n;
  assert.equal((await c.org('DELETE', `/api/club/rounds/${round.id}/pick`)).status, 200);
  assert.equal(await rated(ids.Rowan), 0);
  await c.Ana('DELETE', `/api/members/${ids.Ana}`);
  assert.equal(await rated(ids.Ana), 0);
  await c.org('DELETE', `/api/members/${ids.Ben}`);
  assert.equal(await rated(ids.Ben), 0);
  await c.org('PUT', `/api/club/rounds/${round.id}/pick`, { book: { title: 'Dune' } });
  await rate(c.org, round.id, 4);
  assert.equal((await c.org('DELETE', '/api/club', { confirm: c.club.name })).status, 200);
  assert.equal((await c.db.first('SELECT COUNT(*) AS n FROM round_picks')).n, 0);
});

test('a rating is never in the club export', async () => {
  const c = await club();
  const { round } = await metRound(c);
  await c.org('PUT', `/api/club/rounds/${round.id}/pick`, { book: { title: 'Dune' } });
  await rate(c.org, round.id, 4);
  const res = await c.org.raw('GET', '/api/club/export', undefined, { cookie: c.org.cookie() });
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.ok(!text.includes('round_picks') && !text.includes('Dune'), 'no own-pick rows at all');
});

test('the developer API never carries an own-pick rating (dev API v1 has no ratings)', async () => {
  const SITE = 'https://stoareads.com';
  const env = { SITE_URL: SITE, APP_URL: 'https://stoareads.app', PUBLIC_SHELVES: 'on', DEV_API: 'on' };
  let t = T0;
  const s = setup({ env, now: () => t });
  const made = await s.person({ origin: SITE })('POST', '/api/accounts', { name: 'Cy', email: 'cy@x.org' });
  assert.equal(made.status, 201, made.text);
  const cy = s.person();
  assert.equal((await cy('POST', '/api/login', { token: new URL(made.body.signInUrl).hash.slice(1) })).status, 200);
  const started = await s.person({ origin: SITE })('POST', '/api/clubs', {
    clubName: 'Elm Street Readers',
    timezone: 'UTC',
    name: 'Org',
    email: 'org@x.org',
  });
  assert.equal(started.status, 201, started.text);
  const org = s.person();
  assert.equal((await org('POST', '/api/login', { token: new URL(started.body.signInUrl).hash.slice(1) })).status, 200);
  const code = (await org('GET', '/api/club')).body.club.inviteCode;
  const joined = await cy('POST', '/api/join', { code, name: 'Cy' });
  assert.ok(joined.status < 300, joined.text);
  const g = (await org('POST', '/api/gatherings', { title: 'Night', startsAt: t + DAY })).body.gathering;
  const round = (await org('POST', '/api/club/rounds', { gatheringId: g.id })).body.round;
  const key = await cy('POST', '/api/me/keys', { name: 'site' });
  assert.equal(key.status, 201, key.text);
  const v1 = async (path) => {
    const res = await handleApi(
      new Request(`https://stoa.test${path}`, { headers: { authorization: `Bearer ${key.body.secret}` } }),
      s.db,
      { env, now: () => t },
    );
    assert.equal(res.status, 200);
    return res.text();
  };
  const before = await v1('/api/v1/me/shelf');
  assert.equal((await cy('PUT', `/api/club/rounds/${round.id}/pick`, { book: { title: 'Zq Own Pick' } })).status, 200);
  assert.equal((await rate(cy, round.id, 5)).status, 200);
  t += 2 * DAY;
  assert.equal(await v1('/api/v1/me/shelf'), before);
  assert.ok(!(await v1('/api/v1/me')).includes('Zq Own Pick'));
});
