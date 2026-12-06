import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const DAY = 24 * 60 * 60 * 1000;
const clock = (start = 1_800_000_000_000) => {
  let t = start;
  const now = () => t;
  now.add = (ms) => (t += ms);
  return now;
};

// SP-04: an organizer's "Get your club going" steps on the Porch.
test('the setup steps follow members, the first book and the first gathering', async () => {
  const now = clock();
  const { person } = setup({ now });
  const { org, club } = await newClub(person);

  let { setup: steps } = (await org('GET', '/api/club')).body;
  assert.deepEqual(steps, {
    show: 'steps',
    steps: { invite: false, book: false, gathering: false, welcome: false, image: false },
    gatheringId: null,
    canShowAgain: false,
  });

  const ana = person();
  assert.equal((await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).status, 201);
  steps = (await org('GET', '/api/club')).body.setup;
  assert.deepEqual(steps.steps, { invite: true, book: false, gathering: false, welcome: false, image: false });

  // A nomination isn't a first book; picking it is.
  const { book } = (await org('POST', '/api/books', { title: 'Piranesi', authors: ['Susanna Clarke'] })).body;
  assert.equal((await org('GET', '/api/club')).body.setup.steps.book, false);
  assert.equal((await org('POST', `/api/books/${book.id}/pick`, {})).status, 200);
  assert.equal((await org('GET', '/api/club')).body.setup.steps.book, true);

  const made = await org('POST', '/api/gatherings', { startsAt: now() + 7 * DAY, durationMinutes: 120 });
  assert.equal(made.status, 201);
  // Steps 4 and 5 (Juno's audit C1, C5): a welcome note and the club's photo or logo.
  assert.equal((await org('GET', '/api/club')).body.setup.show, 'steps');
  await org('PATCH', '/api/club', { welcome: 'We meet monthly.' });
  assert.equal((await org('GET', '/api/club')).body.setup.steps.welcome, true);
  await org('PUT', '/api/brand/image', { image: PNG });
  steps = (await org('GET', '/api/club')).body.setup;
  assert.equal(steps.steps.image, true);
  assert.equal(steps.show, 'set');
  assert.equal(steps.gatheringId, made.body.gathering.id);
});

test('members never get the setup steps, and only organizers hide them', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  assert.equal('setup' in (await ana('GET', '/api/club')).body, false);
  assert.equal((await ana('PUT', '/api/club/setup', { hidden: true })).status, 403);
  assert.equal((await person()('PUT', '/api/club/setup', { hidden: true })).status, 401);
  assert.equal((await org('PUT', '/api/club/setup', {})).status, 400);
});

test('hiding the steps sticks for the club, and can be undone', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  assert.equal((await org('PUT', '/api/club/setup', { hidden: true })).status, 200);
  assert.equal((await org('GET', '/api/club')).body.setup.show, null);
  // Club settings offers the way back while steps are still to do.
  assert.equal((await org('GET', '/api/club')).body.setup.canShowAgain, true);
  await org('PUT', '/api/club/setup', { hidden: false });
  assert.equal((await org('GET', '/api/club')).body.setup.canShowAgain, false);
  assert.equal((await org('GET', '/api/club')).body.setup.show, 'steps');
});

test('a club that has long been going never sees "your club is set"', async () => {
  const now = clock();
  const { person } = setup({ now });
  const { org, club } = await newClub(person);
  await person()('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  const { book } = (await org('POST', '/api/books', { title: 'Piranesi', authors: ['Susanna Clarke'] })).body;
  await org('PATCH', `/api/books/${book.id}`, { status: 'read' });
  await org('POST', '/api/gatherings', { startsAt: now() + DAY, durationMinutes: 60 });
  now.add(60 * DAY);
  const { setup: steps } = (await org('GET', '/api/club')).body;
  assert.deepEqual(steps.steps, { invite: true, book: true, gathering: true, welcome: false, image: false });
  assert.equal(steps.show, null);
});

test('while the steps show, the Porch drops its duplicate invite card and buttons', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../public/setup.js', import.meta.url), 'utf8');
  assert.match(app, /alone && !settingUp \? invitePanel\(club, \{ first: true \}\)/);
  assert.match(card, /'For a first meeting, a book around 300 pages or less is easiest\.'/);
  assert.match(card, /'Hide this'/);
  assert.match(card, /'Show again'/);
  // Done and to do are in words, not only the mark.
  assert.match(card, /'Done'/);
  assert.match(card, /', to do'/);
  assert.match(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), /'\/setup\.js'/);
});

test('an older club that has met never gets the steps, even with one member', async () => {
  const now = clock();
  const { person } = setup({ now });
  const { org } = await newClub(person);
  await org('POST', '/api/gatherings', { startsAt: now() + DAY, durationMinutes: 60 });
  now.add(40 * DAY);
  const { setup: steps } = (await org('GET', '/api/club')).body;
  assert.equal(steps.steps.invite, false);
  assert.equal(steps.show, null);
});

test('an older club that has never met still gets the steps', async () => {
  const now = clock();
  const { person } = setup({ now });
  const { org } = await newClub(person);
  now.add(40 * DAY);
  assert.equal((await org('GET', '/api/club')).body.setup.show, 'steps');
});

test('a new club imported with a past gathering never gets the steps', async () => {
  const now = clock();
  const { person } = setup({ now });
  const { org } = await newClub(person);
  await org('POST', '/api/gatherings', { startsAt: now() + DAY, durationMinutes: 60 });
  now.add(2 * DAY);
  const { setup: steps } = (await org('GET', '/api/club')).body;
  assert.equal(steps.steps.invite, false);
  assert.equal(steps.show, null);
});
