// Slice 7: an organizer puts the club's Next book queue in order from the top shelf (PUT /api/books/order).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };

async function clubWithQueue() {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  const ids = [];
  for (const title of ['Sapiens', 'Endurance', 'The Wager']) {
    const { book } = (await org('POST', '/api/books', { title })).body;
    assert.equal((await org('PATCH', `/api/books/${book.id}`, { status: 'up_next' })).status, 200);
    ids.push(book.id);
  }
  return { org, ana, ids };
}

const queue = async (who) => {
  const { books, currentId } = (await who('GET', '/api/books')).body;
  const up = books.filter((b) => b.status === 'up_next');
  up.sort((a, b) => (a.upNextAt ?? a.createdAt) - (b.upNextAt ?? b.createdAt));
  return { order: up.map((b) => b.id), currentId };
};

test('an organizer reorders the queue; the books after the current read move, and everyone sees the new order', async () => {
  const { org, ana, ids } = await clubWithQueue();
  const [a, b, c] = ids;
  assert.deepEqual((await queue(ana)).order, [a, b, c]);
  assert.equal((await queue(ana)).currentId, a);
  const res = await org('PUT', '/api/books/order', { ids: [a, c, b] });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.ids, [a, c, b]);
  assert.deepEqual((await queue(ana)).order, [a, c, b]);
  // The current read follows the queue when no gathering names a book (currentRead).
  await org('PUT', '/api/books/order', { ids: [c, a, b] });
  assert.equal((await queue(ana)).currentId, c);
});

test('only organizers, only the whole queue, each book once', async () => {
  const { org, ana, ids } = await clubWithQueue();
  const [a, b, c] = ids;
  assert.equal((await ana('PUT', '/api/books/order', { ids: [c, b, a] })).status, 403);
  assert.equal((await org('PUT', '/api/books/order', { ids: [a, b] })).status, 409);
  assert.equal((await org('PUT', '/api/books/order', { ids: [a, b, c, 'nope'] })).status, 409);
  assert.equal((await org('PUT', '/api/books/order', { ids: [a, a, b] })).status, 400);
  assert.equal((await org('PUT', '/api/books/order', { ids: 'a,b,c' })).status, 400);
  assert.equal((await org('PUT', '/api/books/order', {})).status, 400);
  // A nomination is not in the queue.
  const { book: nom } = (await org('POST', '/api/books', { title: 'Meditations' })).body;
  assert.equal((await org('PUT', '/api/books/order', { ids: [a, b, c, nom.id] })).status, 409);
  assert.deepEqual((await queue(org)).order, [a, b, c]);
});

test('another club\u2019s books are never touched: its ids make the list wrong (409)', async () => {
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
  await ana('POST', '/api/me/clubs', { clubName: 'Stoics', timezone: 'UTC' });
  const ben = await signUp('Ben', 'ben@x.org');
  await ben('POST', '/api/me/clubs', { clubName: 'Ben\u2019s Table', timezone: 'UTC' });
  const theirs = [];
  for (const title of ['Sapiens', 'Endurance']) {
    const { book } = (await ana('POST', '/api/books', { title })).body;
    await ana('PATCH', `/api/books/${book.id}`, { status: 'up_next' });
    theirs.push(book.id);
  }
  assert.equal((await ben('PUT', '/api/books/order', { ids: [...theirs].reverse() })).status, 409);
  assert.deepEqual((await queue(ana)).order, theirs);
});
