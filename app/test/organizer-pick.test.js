import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

const T0 = 1_800_000_000_000;
const DAY = 86_400_000;
const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

async function club() {
  const { person } = setup({ now: () => T0 });
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;
  return { org, ana, anaId };
}

test('clubs vote by default, and an organizer can switch to picking the next book', async () => {
  const { org, ana } = await club();
  assert.equal((await org('GET', '/api/club')).body.club.pickMode, 'vote');
  assert.equal((await ana('PATCH', '/api/club', { pickMode: 'organizer' })).status, 403);
  assert.equal((await org('PATCH', '/api/club', { pickMode: 'chaos' })).status, 400);
  const res = await org('PATCH', '/api/club', { pickMode: 'organizer' });
  assert.equal(res.status, 200);
  assert.equal(res.body.club.pickMode, 'organizer');
  // Everyone sees it, so the app can hide voting for members too.
  assert.equal((await ana('GET', '/api/me')).body.club.pickMode, 'organizer');
  // Saving other club details leaves it alone.
  await org('PATCH', '/api/club', { tagline: 'We pitch, Rowan picks' });
  assert.equal((await org('GET', '/api/club')).body.club.pickMode, 'organizer');
  assert.equal((await org('GET', '/api/club/export')).body.club.pickMode, 'organizer');
  await org('PATCH', '/api/club', { pickMode: 'vote' });
  assert.equal((await org('GET', '/api/club')).body.club.pickMode, 'vote');
});

test('an organizer picks the next book and the gathering it is for, no vote needed', async () => {
  const { org, ana } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'January', startsAt: T0 + 30 * DAY })).body.gathering;
  const book = (await ana('POST', '/api/books', { title: 'The Wager', authors: ['David Grann'] })).body.book;
  assert.equal(book.status, 'nominated');

  assert.equal((await ana('POST', `/api/books/${book.id}/pick`, {})).status, 403);
  assert.equal((await org('POST', `/api/books/${book.id}/pick`, { gatheringId: 'nope' })).status, 400);

  const res = await org('POST', `/api/books/${book.id}/pick`, { gatheringId: g.id });
  assert.equal(res.status, 200);
  assert.equal(res.body.book.status, 'up_next');
  assert.equal(res.body.gatheringId, g.id);
  assert.equal((await ana('GET', `/api/gatherings/${g.id}`)).body.gathering.book.id, book.id);

  // Picking without a gathering just makes it up next.
  const other = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const solo = await org('POST', `/api/books/${other.id}/pick`, {});
  assert.equal(solo.body.book.status, 'up_next');
  assert.equal(solo.body.gatheringId, null);
});

test('a gathering that has happened cannot be given a new book by a pick', async () => {
  let t = T0;
  const { person } = setup({ now: () => t });
  const { org } = await newClub(person);
  const g = (await org('POST', '/api/gatherings', { title: 'Past', startsAt: T0 + DAY })).body.gathering;
  t += 3 * DAY;
  await org('GET', '/api/gatherings'); // marks it held
  const book = (await org('POST', '/api/books', { title: 'Walden' })).body.book;
  assert.equal((await org('POST', `/api/books/${book.id}/pick`, { gatheringId: g.id })).status, 400);
});

test('pitches logged at a gathering record who pitched what', async () => {
  const { org, ana, anaId } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'October', startsAt: T0 + DAY })).body.gathering;

  const res = await org('POST', '/api/books', {
    title: 'The Wager',
    authors: ['David Grann'],
    pitch: 'Shipwreck, mutiny, and lawyers',
    pitchedBy: anaId,
    gatheringId: g.id,
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.book.pitchedAt, g.id);
  assert.equal(res.body.book.nominatedBy.id, anaId);
  assert.equal(res.body.book.nominatedBy.name, 'Ana');

  // Members can log their own pitch, but not put words in someone else's mouth.
  const mine = await ana('POST', '/api/books', { title: 'Meditations', gatheringId: g.id });
  assert.equal(mine.status, 201);
  assert.equal(mine.body.book.nominatedBy.id, anaId);
  const orgId = (await org('GET', '/api/me')).body.member.id;
  assert.equal((await ana('POST', '/api/books', { title: 'Walden', pitchedBy: orgId })).status, 403);
  assert.equal((await org('POST', '/api/books', { title: 'Walden', pitchedBy: 'nobody' })).status, 400);
  assert.equal((await org('POST', '/api/books', { title: 'Walden', gatheringId: 'nowhere' })).status, 400);

  const books = (await ana('GET', '/api/books')).body.books.filter((b) => b.pitchedAt === g.id);
  assert.equal(books.length, 2);
  const exported = (await org('GET', '/api/club/export')).body.books.find((b) => b.id === res.body.book.id);
  assert.equal(exported.pitchedAt, g.id);
});

test('a book pitched again at a later gathering moves to that gathering’s pitches', async () => {
  const { org, anaId } = await club();
  const first = (await org('POST', '/api/gatherings', { title: 'One', startsAt: T0 + DAY })).body.gathering;
  const second = (await org('POST', '/api/gatherings', { title: 'Two', startsAt: T0 + 9 * DAY })).body.gathering;
  const key = '/works/OL123W';
  const a = await org('POST', '/api/books', { title: 'Dune', openLibraryKey: key, gatheringId: first.id });
  assert.equal(a.status, 201);
  const b = await org('POST', '/api/books', {
    title: 'Dune',
    openLibraryKey: key,
    gatheringId: second.id,
    pitchedBy: anaId,
    pitch: 'Spice',
  });
  assert.equal(b.status, 200);
  assert.equal(b.body.book.id, a.body.book.id);
  assert.equal(b.body.book.pitchedAt, second.id);
  assert.equal(b.body.book.pitch, 'Spice');
  // Without a gathering, the same book is still a duplicate.
  assert.equal((await org('POST', '/api/books', { title: 'Dune', openLibraryKey: key })).status, 409);
});

test('choosing a book for an upcoming gathering makes it up next', async () => {
  const { org } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'Soon', startsAt: T0 + DAY })).body.gathering;
  const book = (await org('POST', '/api/books', { title: 'Walden' })).body.book;
  await org('PATCH', `/api/gatherings/${g.id}`, { bookId: book.id });
  assert.equal((await org('GET', `/api/books/${book.id}`)).body.book.status, 'up_next');
});

test('the app hides voting and offers the organizer’s pick when the club picks that way', () => {
  const shelf = read('shelf.js');
  const app = read('app.js');
  const mobile = read('mobile.js');
  const gatherings = read('gatherings.js');
  assert.match(shelf, /const canStartVote = organizer && !picks && nominated.length >= 2/);
  assert.match(shelf, /'Pick the next book'/);
  assert.match(shelf, /api\('POST', `\/api\/books\/\$\{book\.id\}\/pick`/);
  assert.match(app, /if \(path === '\/shelf\/pick'\) return await clubPages\.nominatePage\(me, pages, \{ pick: true \}\)/);
  assert.match(app, /option\(\s*'organizer',\s*'An organizer picks'/);
  // Starting a vote lives on the Shelf, where the nominations are (the Create sheet is gone).
  assert.match(shelf, /id: 'start-vote', onclick: openVoteSheet \}, 'Start a vote'/);
  assert.doesNotMatch(mobile, /'Start a vote'/);
  assert.match(gatherings, /pitchesSection\(me, g, \{ navigate, reload \}\)/);
  assert.match(gatherings, /bookId: data\.bookId \|\| null/);
  assert.match(read('pitches.js'), /gatheringId: g\.id/);
});

test('only organizers change who nominated a book, past and imported books too', async () => {
  let t = T0;
  const { person } = setup({ now: () => t });
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;
  const orgId = (await org('GET', '/api/me')).body.member.id;
  const mine = (await ana('POST', '/api/books', { title: 'Walden' })).body.book;
  // Not even the nominator may hand it to someone else.
  assert.equal((await ana('PATCH', `/api/books/${mine.id}`, { nominatedBy: orgId })).status, 403);
  assert.equal((await org('PATCH', `/api/books/${mine.id}`, { nominatedBy: 'nobody' })).status, 400);
  const moved = await org('PATCH', `/api/books/${mine.id}`, { nominatedBy: orgId });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.book.nominatedBy.id, orgId);
  // A book the club has read, like an imported one with no nominator.
  const old = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  await org('PATCH', `/api/books/${old.id}`, { status: 'read', nominatedBy: null });
  assert.equal((await org('GET', `/api/books/${old.id}`)).body.book.nominatedBy, null);
  const res = await org('PATCH', `/api/books/${old.id}`, { nominatedBy: anaId });
  assert.equal(res.body.book.nominatedBy.name, 'Ana');
  assert.equal(res.body.book.status, 'read');
  // Other edits leave it alone.
  await org('PATCH', `/api/books/${old.id}`, { pitch: 'Still good' });
  assert.equal((await org('GET', `/api/books/${old.id}`)).body.book.nominatedBy.id, anaId);
  assert.match(read('shelf.js'), /organizer \? nominatorEditor\(book, members, me, navigate\)/);
});

test('a member pitching someone else’s book again cannot take over its nominator or pitch', async () => {
  const { person } = setup({ now: () => T0 });
  const { org, club } = await newClub(person);
  const chloe = person();
  const chloeId = (await chloe('POST', '/api/join', { code: club.inviteCode, name: 'Chloe' })).body.member.id;
  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  const g = (await org('POST', '/api/gatherings', { title: 'Two', startsAt: T0 + 9 * DAY })).body.gathering;
  const key = '/works/OL777W';
  const first = (await chloe('POST', '/api/books', { title: 'Dune', openLibraryKey: key, pitch: 'Chloe’s case' })).body.book;
  const again = await ben('POST', '/api/books', { title: 'Dune', openLibraryKey: key, gatheringId: g.id, pitch: 'Mine now' });
  assert.equal(again.status, 409);
  const book = (await org('GET', `/api/books/${first.id}`)).body.book;
  assert.equal(book.nominatedBy.id, chloeId);
  assert.equal(book.pitch, 'Chloe’s case');
  assert.equal(book.pitchedAt, null);
});
