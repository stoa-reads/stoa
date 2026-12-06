import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

// I-03: one current read everywhere. I-04: a book isn't read while a later gathering for it is coming.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function publicClub() {
  let t = T0;
  const world = setup({ env: HOSTED, now: () => t });
  const res = await world.person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name: 'Ana',
    email: 'ana@x.org',
    password: 'a long password',
  });
  const org = world.person();
  await org('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  const made = await org('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC', visibility: 'public' });
  assert.equal(made.status, 201, made.text);
  // Each book is added a minute after the last, so "chosen first" is well defined.
  const add = async (title, status) => {
    t += 60_000;
    const book = (await org('POST', '/api/books', { title })).body.book;
    if (status) assert.equal((await org('PATCH', `/api/books/${book.id}`, { status })).status, 200);
    return book;
  };
  const clock = { advance: (ms) => (t += ms), now: () => t };
  return { ...world, org, add, clock, clubId: made.body.club.id };
}

const current = async (org) => {
  const { books, currentId } = (await org('GET', '/api/books')).body;
  return books.find((b) => b.id === currentId)?.title ?? null;
};
const status = async (org, id) => (await org('GET', `/api/books/${id}`)).body.book.status;

test('AC3.4: one up-next book and no gathering is the current read, as before', async () => {
  const { org, add } = await publicClub();
  assert.equal(await current(org), null);
  await add('Meditations', 'up_next');
  await add('Walden');
  assert.equal(await current(org), 'Meditations');
});

test('a later pick queues after the book already up next (QA2-02)', async () => {
  const { org, add, person, clubId } = await publicClub();
  await add('Braiding Sweetgrass', 'up_next');
  await add('Piranesi', 'up_next'); // a newer vote winner
  assert.equal(await current(org), 'Braiding Sweetgrass');
  // AC3.3: Explore shows the same book.
  assert.equal((await person()('GET', `/api/explore/${clubId}`)).body.club.reading.title, 'Braiding Sweetgrass');
});

test('the next gathering’s book is the current read, even when it was picked later', async () => {
  const { org, add, person, clubId } = await publicClub();
  await add('Braiding Sweetgrass', 'up_next');
  const piranesi = await add('Piranesi', 'up_next');
  await org('POST', '/api/gatherings', { bookId: piranesi.id, startsAt: T0 + 3 * DAY });
  assert.equal(await current(org), 'Piranesi');
  assert.equal((await person()('GET', `/api/explore/${clubId}`)).body.club.reading.title, 'Piranesi');
});

test('AC4.1: part one ending keeps the book up next; part two ending marks it read', async () => {
  const { org, add, clock } = await publicClub();
  const book = await add('Piranesi', 'up_next');
  await org('POST', '/api/gatherings', { bookId: book.id, title: 'Piranesi, part one', startsAt: T0 + DAY });
  await org('POST', '/api/gatherings', { bookId: book.id, title: 'Piranesi, part two', startsAt: T0 + 8 * DAY });

  clock.advance(2 * DAY);
  const after1 = (await org('GET', '/api/gatherings')).body;
  assert.deepEqual(
    after1.past.map((g) => g.title),
    ['Piranesi, part one'],
  );
  assert.equal(await status(org, book.id), 'up_next', 'part two is still coming');
  assert.equal(await current(org), 'Piranesi');

  clock.advance(8 * DAY);
  await org('GET', '/api/gatherings');
  assert.equal(await status(org, book.id), 'read');
});

test('both parts passing unseen are settled in order: the book ends up read', async () => {
  const { org, add, clock } = await publicClub();
  const book = await add('Piranesi', 'up_next');
  await org('POST', '/api/gatherings', { bookId: book.id, startsAt: T0 + DAY });
  await org('POST', '/api/gatherings', { bookId: book.id, startsAt: T0 + 2 * DAY });
  clock.advance(5 * DAY);
  await org('GET', '/api/gatherings');
  assert.equal(await status(org, book.id), 'read');
});

test('a cancelled part two doesn’t hold the book back', async () => {
  const { org, add, clock } = await publicClub();
  const book = await add('Piranesi', 'up_next');
  await org('POST', '/api/gatherings', { bookId: book.id, startsAt: T0 + DAY });
  const two = (await org('POST', '/api/gatherings', { bookId: book.id, startsAt: T0 + 8 * DAY })).body.gathering;
  assert.equal((await org('POST', `/api/gatherings/${two.id}/cancel`)).status < 300, true);
  clock.advance(2 * DAY);
  await org('GET', '/api/gatherings');
  assert.equal(await status(org, book.id), 'read');
});

// PM review 1: with no gathering, the current read is the book picked first, not the book added first.
test('an older nomination that wins later queues after the book the club is already reading', async () => {
  const { org, add, clock } = await publicClub();
  const older = await add('Added long ago'); // nominated first
  clock.advance(30 * DAY);
  await add('Picked first', 'up_next');
  assert.equal(await current(org), 'Picked first');
  clock.advance(DAY);
  assert.equal((await org('PATCH', `/api/books/${older.id}`, { status: 'up_next' })).status, 200);
  assert.equal(await current(org), 'Picked first');
});

test('F3 (club-e2e): the books list ends a passed gathering’s book itself, before any gatherings read', async () => {
  const { org, add, clock } = await publicClub();
  const book = await add('The Scout Mindset', 'up_next');
  await org('POST', '/api/gatherings', { bookId: book.id, startsAt: T0 + DAY });
  assert.equal(await current(org), 'The Scout Mindset');
  clock.advance(3 * DAY);
  // Home asks for the books first (or at once): no GET /api/gatherings has run since the gathering passed.
  assert.equal(await current(org), null);
  assert.equal(await status(org, book.id), 'read');
});
