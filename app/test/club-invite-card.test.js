import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

// Juno's audit C2 (the owner "Go fix it all", 23:53 UTC Nov 23 2026): the join page and the invite emails sell the club with
// its image, the book it is reading and when it next meets. C13: the emails say StoaReads.
const T0 = 1_800_000_000_000;
const DAY = 86_400_000;
const env = {
  EMAIL_FROM: 'StoaReads <club@stoareads.app>',
  RESEND_API_KEY: 're_test',
  APP_URL: 'https://stoareads.app',
  SITE_URL: 'https://stoareads.com',
};
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAAJJRU5ErkJggg==';

/** An account on hosted Stoa, signed in. */
async function account(person, name, email) {
  const made = await person({ origin: 'https://stoareads.com' })('POST', '/api/accounts', { name, email });
  assert.equal(made.status, 201, made.text);
  const who = person();
  await who('POST', '/api/login', { token: new URL(made.body.signInUrl).hash.slice(1) });
  return who;
}

async function newClub(person) {
  const org = await account(person, 'Dana', 'dana@x.org');
  const res = await org('POST', '/api/me/clubs', { clubName: 'Elm Street Readers', timezone: 'UTC' });
  assert.equal(res.status, 201, res.text);
  return { org, club: res.body.club };
}

async function club() {
  const sent = [];
  const fetchImpl = async (u, init) => (sent.push(JSON.parse(init.body)), new Response('{"id":"x"}'));
  const { person } = setup({ env, now: () => T0, fetchImpl });
  const { org, club: c } = await newClub(person);
  return { org, c, person, sent };
}

test('the invite page names the organizer, and shows the book and the next gathering once there are any', async () => {
  const { org, c, person } = await club();
  const bare = (await person()('GET', `/api/invite/${c.inviteCode}`)).body;
  assert.equal(bare.reading, null);
  assert.equal(bare.next, null);
  assert.equal(typeof bare.organizer, 'string');

  await org('PUT', '/api/brand/image', { image: PNG });
  const book = (await org('POST', '/api/books', { title: 'Meditations', authors: ['Marcus Aurelius'] })).body.book;
  await org('POST', '/api/gatherings', { bookId: book.id, place: 'Library', startsAt: T0 + 10 * DAY });
  const full = (await person()('GET', `/api/invite/${c.inviteCode}`)).body;
  assert.match(full.club.image, /^\/api\/brand\/club\/.+\.png\?v=/);
  assert.equal(full.reading.title, 'Meditations');
  assert.deepEqual(full.next, { startsAt: T0 + 10 * DAY, timezone: 'UTC' });
  assert.equal(JSON.stringify(full).includes('Library'), false, 'never the place');
});

test('an invite email carries the club card with whole addresses, and says StoaReads', async () => {
  const { org, c, person, sent } = await club();
  // Someone who already has an account gets the invited email.
  await account(person, 'Ben', 'ben@x.org');
  const email = 'ben@x.org';
  await org('PUT', '/api/brand/image', { image: PNG });
  const book = (await org('POST', '/api/books', { title: 'Meditations', authors: ['Marcus Aurelius'] })).body.book;
  await org('POST', '/api/gatherings', { bookId: book.id, startsAt: T0 + 10 * DAY });
  sent.length = 0;
  const res = await org('POST', '/api/club/members', { email });
  assert.equal(res.status, 200, res.text);
  const m = sent.at(-1);
  assert.ok(m, 'an email went out');
  assert.match(m.html, new RegExp(`src="https://stoareads\\.com/api/brand/club/${c.id}\\.png\\?v=`));
  assert.match(m.text, /Reading: Meditations by Marcus Aurelius/);
  assert.match(m.text, /Next gathering: /);
  assert.match(m.text, /on StoaReads/);
  assert.doesNotMatch(m.text, /on Stoa\b(?!Reads)/);
});
