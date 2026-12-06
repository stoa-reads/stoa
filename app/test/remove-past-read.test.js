// Slice 7: "Remove from our shelf". An organizer takes a past read off the club's shelf, and Undo puts it back. A soft
// hide (books.hidden_at): the book, its reviews and talk stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { MIGRATIONS } from '../src/db.js';

async function clubWithPastRead() {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  const { book } = (await org('POST', '/api/books', { title: 'Sapiens', authors: ['Yuval Noah Harari'] })).body;
  assert.equal((await org('PATCH', `/api/books/${book.id}`, { status: 'read' })).status, 200);
  const { book: other } = (await org('POST', '/api/books', { title: 'Endurance' })).body;
  await org('PATCH', `/api/books/${other.id}`, { status: 'read' });
  await ana('PUT', `/api/books/${book.id}/review`, { rating: 4, body: 'Big ideas.' });
  return { org, ana, book, other };
}

const titles = async (who) => (await who('GET', '/api/wall')).body.books.map((b) => b.title).sort();

test('an organizer takes a past read off the shelf, and Undo puts it back with its reviews', async () => {
  const { org, ana, book } = await clubWithPastRead();
  assert.deepEqual(await titles(ana), ['Endurance', 'Sapiens']);

  const off = await org('PATCH', `/api/books/${book.id}`, { hidden: true });
  assert.equal(off.status, 200);
  assert.deepEqual(await titles(ana), ['Endurance']);
  assert.deepEqual(await titles(org), ['Endurance']);
  // The club's ranking leaves it out too.
  const ranking = (await ana('GET', '/api/rankings')).body;
  assert.ok(!JSON.stringify(ranking).includes(book.id));
  // Soft: the book page still opens, and the review is kept.
  assert.equal((await ana('GET', `/api/books/${book.id}`)).status, 200);
  const reviews = (await ana('GET', `/api/books/${book.id}/reviews`)).body;
  assert.ok(JSON.stringify(reviews).includes('Big ideas.'));

  const undo = await org('PATCH', `/api/books/${book.id}`, { hidden: false });
  assert.equal(undo.status, 200);
  assert.deepEqual(await titles(ana), ['Endurance', 'Sapiens']);
});

test('only organizers, only past reads, and only true or false', async () => {
  const { org, ana, book } = await clubWithPastRead();
  assert.equal((await ana('PATCH', `/api/books/${book.id}`, { hidden: true })).status, 403);
  assert.equal((await org('PATCH', `/api/books/${book.id}`, { hidden: 'yes' })).status, 400);
  const { book: nom } = (await ana('POST', '/api/books', { title: 'Dune' })).body;
  // A nomination is removed as before (DELETE); hiding is for the shelf's past reads.
  assert.equal((await org('PATCH', `/api/books/${nom.id}`, { hidden: true })).status, 409);
  // Its own nominator can't hide it either.
  assert.equal((await ana('PATCH', `/api/books/${nom.id}`, { hidden: true })).status, 403);
  assert.deepEqual(await titles(ana), ['Endurance', 'Sapiens']);
});

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };

/** Two clubs on one Stoa: Ana's public one with a past read, and Ben's. */
async function twoClubs() {
  const t = setup({ env: HOSTED });
  const signUp = async (name, email) => {
    const res = await t.person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
      name,
      email,
      password: 'a long password',
    });
    assert.equal(res.status, 201, res.text);
    const browser = t.person();
    await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
    return browser;
  };
  const ana = await signUp('Ana', 'ana@x.org');
  const club = (await ana('POST', '/api/me/clubs', { clubName: 'Stoics', timezone: 'UTC', visibility: 'public' })).body.club;
  const ben = await signUp('Ben', 'ben@x.org');
  await ben('POST', '/api/me/clubs', { clubName: 'Ben\u2019s Table', timezone: 'UTC' });
  const { book } = (await ana('POST', '/api/books', { title: 'Sapiens' })).body;
  assert.equal((await ana('PATCH', `/api/books/${book.id}`, { status: 'read' })).status, 200);
  return { ana, ben, club, book };
}

test('scoped to the session\u2019s club: another club\u2019s book id answers 404, not 403 (Forge)', async () => {
  const { ana, ben, book } = await twoClubs();
  assert.equal((await ben('PATCH', `/api/books/${book.id}`, { hidden: true })).status, 404);
  assert.equal((await ana('GET', '/api/wall')).body.books.length, 1);
});

test('the column comes from the migration list, so setUp adds it on prod with no manual step; no hidden_by', () => {
  assert.ok(MIGRATIONS.includes('ALTER TABLE books ADD COLUMN hidden_at INTEGER'));
  assert.ok(!MIGRATIONS.some((m) => /hidden_by/.test(m)));
});

test('a public club\u2019s page leaves a hidden past read out of its recent reads and its count', async () => {
  const { ana, ben, club, book } = await twoClubs();
  const page = async () => (await ben('GET', `/api/explore/${club.id}`)).body.club;
  const before = await page();
  assert.ok(
    before.recent.some((b) => b.id === book.id),
    JSON.stringify(before),
  );
  await ana('PATCH', `/api/books/${book.id}`, { hidden: true });
  const after = await page();
  assert.ok(!after.recent.some((b) => b.id === book.id));
  assert.equal(after.read, before.read - 1);
});

test('a hidden book is still read: the club\u2019s book list keeps it, so it is never offered again', async () => {
  const { org, book } = await clubWithPastRead();
  await org('PATCH', `/api/books/${book.id}`, { hidden: true });
  const all = (await org('GET', '/api/books')).body.books;
  assert.equal(all.find((b) => b.id === book.id)?.status, 'read');
});

test('a hidden past read moved back off the past reads is no longer hidden, so it never returns hidden later', async () => {
  const { org, ana, book } = await clubWithPastRead();
  await org('PATCH', `/api/books/${book.id}`, { hidden: true });
  assert.equal((await org('PATCH', `/api/books/${book.id}`, { status: 'up_next' })).status, 200);
  assert.equal((await org('PATCH', `/api/books/${book.id}`, { status: 'read' })).status, 200);
  assert.deepEqual(await titles(ana), ['Endurance', 'Sapiens']);
});
