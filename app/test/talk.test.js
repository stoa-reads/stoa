import { test } from 'node:test';
import assert from 'node:assert/strict';
import { average } from '../src/talk.js';
import { setup, newClub } from './helpers.js';

async function club() {
  let t = 1_800_000_000_000;
  const { person } = setup({ now: () => (t += 1000) });
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  const book = (await org('POST', '/api/books', { title: 'Meditations', authors: ['Marcus Aurelius'] })).body.book;
  return { person, org, ana, club, book };
}

test('average turns half-star ratings into stars, ignoring blanks', () => {
  assert.equal(average([]), null);
  assert.equal(average([null, null]), null);
  assert.equal(average([8, 9, null]), 4.3);
  assert.equal(average([10, 1]), 2.8);
});

test('members rate and review a book; the club sees the average and everyone’s take', async () => {
  const { org, ana, book } = await club();
  let res = await org('PUT', `/api/books/${book.id}/review`, { rating: 4.5, body: 'Still useful.' });
  assert.equal(res.status, 200);
  assert.equal(res.body.average, 4.5);
  assert.equal(res.body.mine.rating, 4.5);

  res = await ana('PUT', `/api/books/${book.id}/review`, { rating: 3, body: 'The ending surprised me.', hasSpoilers: true });
  assert.equal(res.body.average, 3.8);
  assert.equal(res.body.ratings, 2);
  assert.equal(res.body.reviews.length, 2);
  assert.equal(res.body.reviews[0].member.name, 'Ana');
  assert.equal(res.body.reviews[0].hasSpoilers, true);
  assert.equal(res.body.reviews[0].member.email, undefined);

  // Editing replaces your review rather than adding a second.
  res = await ana('PUT', `/api/books/${book.id}/review`, { rating: 5 });
  assert.equal(res.body.reviews.length, 2);
  assert.equal(res.body.mine.body, null);
  assert.equal(res.body.average, 4.8);

  // Words without a rating are fine, and don't move the average.
  res = await org('PUT', `/api/books/${book.id}/review`, { body: 'Changed my mind about rating it.' });
  assert.equal(res.body.average, 5);
  assert.equal(res.body.ratings, 1);

  res = await ana('DELETE', `/api/books/${book.id}/review`);
  assert.equal(res.body.mine, null);
  assert.equal(res.body.average, null);
});

test('ratings must be whole or half stars from ½ to 5, and a review needs something in it', async () => {
  const { org, book } = await club();
  for (const rating of [0, 0.3, 5.5, 'lots'])
    assert.equal((await org('PUT', `/api/books/${book.id}/review`, { rating })).status, 400, `rating ${rating}`);
  assert.equal((await org('PUT', `/api/books/${book.id}/review`, {})).status, 400);
  assert.equal((await org('PUT', `/api/books/${book.id}/review`, { rating: 0.5 })).status, 200);
});

test('reviews are private to the club', async () => {
  const { person, book } = await club();
  const stranger = person();
  assert.equal((await stranger('GET', `/api/books/${book.id}/reviews`)).status, 401);
  assert.equal((await stranger('GET', '/api/wall')).status, 401);
  assert.equal((await stranger('GET', '/api/posts?on=club')).status, 401);
});

test('organizers can remove anyone’s review; members only their own', async () => {
  const { org, ana, book } = await club();
  const orgReview = (await org('PUT', `/api/books/${book.id}/review`, { rating: 4 })).body.mine;
  const anaReview = (await ana('PUT', `/api/books/${book.id}/review`, { rating: 1 })).body.mine;
  assert.equal((await ana('DELETE', `/api/reviews/${orgReview.id}`)).status, 403);
  assert.equal((await org('DELETE', `/api/reviews/${anaReview.id}`)).status, 200);
  assert.equal((await org('GET', `/api/books/${book.id}/reviews`)).body.reviews.length, 1);
});

test('the Painted Wall shows books read, with when we met and the club average', async () => {
  const { org, ana, book } = await club();
  const other = (await org('POST', '/api/books', { title: 'Letters from a Stoic' })).body.book;
  await org('PATCH', `/api/books/${book.id}`, { status: 'read' });
  await org('PATCH', `/api/books/${other.id}`, { status: 'read' });
  await org('PUT', `/api/books/${book.id}/review`, { rating: 4 });
  await ana('PUT', `/api/books/${book.id}/review`, { rating: 5, body: 'Loved it' });
  await ana('PUT', `/api/books/${other.id}/review`, { body: 'No rating from me' });
  const { books } = (await ana('GET', '/api/wall')).body;
  assert.deepEqual(
    books.map((b) => [b.title, b.average, b.ratings]),
    [
      ['Letters from a Stoic', null, 0],
      ['Meditations', 4.5, 2],
    ],
  );
  assert.equal((await ana('POST', '/api/books', { title: 'Not read yet' })).status, 201);
  assert.equal((await ana('GET', '/api/wall')).body.books.length, 2);
});

test('every book on the Painted Wall links out to Amazon, using a pasted link when there is one', async () => {
  const { org, ana, book } = await club();
  const other = (await org('POST', '/api/books', { title: 'Letters from a Stoic', isbn: '9780140442106' })).body.book;
  await org('PATCH', `/api/books/${book.id}`, { status: 'read', amazonLink: 'https://www.amazon.com/dp/0812968255' });
  await org('PATCH', `/api/books/${other.id}`, { status: 'read' });
  const { books } = (await ana('GET', '/api/wall')).body;
  const byTitle = Object.fromEntries(books.map((b) => [b.title, b.amazonUrl]));
  assert.equal(byTitle.Meditations, 'https://www.amazon.com/dp/0812968255');
  assert.equal(byTitle['Letters from a Stoic'], 'https://www.amazon.com/dp/0140442103');
});

test('threads: comments, quotes, one level of replies, reactions', async () => {
  const { org, ana, book } = await club();
  const on = `book:${book.id}`;
  const first = (await ana('POST', '/api/posts', { on, body: 'Book 2 is the best part.' })).body.post;
  const quote = (
    await org('POST', '/api/posts', {
      on,
      kind: 'quote',
      body: 'Waste no more time arguing what a good man should be. Be one.',
      page: '10.16',
    })
  ).body.post;
  assert.equal(quote.page, '10.16');
  const reply = (await org('POST', '/api/posts', { parentId: first.id, body: 'Agreed.' })).body.post;
  assert.equal(reply.parentId, first.id);
  assert.equal((await ana('POST', '/api/posts', { parentId: reply.id, body: 'Replies stay one level deep' })).status, 400);

  await org('PUT', `/api/posts/${first.id}/reactions`, { emoji: '👍' });
  await ana('PUT', `/api/posts/${first.id}/reactions`, { emoji: '👍' });
  let res = await ana('PUT', `/api/posts/${first.id}/reactions`, { emoji: '👍' }); // twice is still once
  assert.deepEqual(res.body.post.reactions, [{ emoji: '👍', count: 2, mine: true }]);
  res = await ana('PUT', `/api/posts/${first.id}/reactions`, { emoji: '👍', on: false });
  assert.deepEqual(res.body.post.reactions, [{ emoji: '👍', count: 1, mine: false }]);
  assert.equal((await ana('PUT', `/api/posts/${first.id}/reactions`, { emoji: '💩' })).status, 400);

  const { posts } = (await ana('GET', `/api/posts?on=${on}`)).body;
  assert.deepEqual(
    posts.map((p) => [p.kind, p.member.name, p.replies.length]),
    [
      ['comment', 'Ana', 1],
      ['quote', 'Rowan', 0],
    ],
  );
  assert.equal(posts[0].replies[0].body, 'Agreed.');
  // The club thread is separate.
  assert.deepEqual((await ana('GET', '/api/posts?on=club')).body.posts, []);
});

test('announcements are for organizers and pinned to the top', async () => {
  const { org, ana } = await club();
  await ana('POST', '/api/posts', { on: 'club', body: 'Hello all' });
  assert.equal((await ana('POST', '/api/posts', { on: 'club', kind: 'announcement', body: 'Hi' })).status, 403);
  const ann = (await org('POST', '/api/posts', { on: 'club', kind: 'announcement', body: 'Next one is at my place.' })).body.post;
  assert.equal(ann.pinned, true);
  let { posts } = (await ana('GET', '/api/posts?on=club')).body;
  assert.equal(posts[0].id, ann.id);
  assert.equal((await ana('PATCH', `/api/posts/${ann.id}`, { pinned: false })).status, 403);
  await org('PATCH', `/api/posts/${ann.id}`, { pinned: false });
  ({ posts } = (await ana('GET', '/api/posts?on=club')).body);
  assert.equal(posts[1].id, ann.id);
});

test('authors edit their posts; authors and organizers remove them, replies included', async () => {
  const { org, ana, book } = await club();
  const post = (await org('POST', '/api/posts', { on: `book:${book.id}`, body: 'Typo hree' })).body.post;
  assert.equal((await ana('PATCH', `/api/posts/${post.id}`, { body: 'Hacked' })).status, 403);
  const edited = (await org('PATCH', `/api/posts/${post.id}`, { body: 'Typo here' })).body.post;
  assert.equal(edited.body, 'Typo here');
  assert.ok(edited.editedAt);

  const mine = (await ana('POST', '/api/posts', { on: `book:${book.id}`, body: 'Mine' })).body.post;
  await org('POST', '/api/posts', { parentId: mine.id, body: 'A reply' });
  assert.equal((await ana('DELETE', `/api/posts/${post.id}`)).status, 403);
  assert.equal((await org('DELETE', `/api/posts/${mine.id}`)).status, 200);
  const { posts } = (await ana('GET', `/api/posts?on=book:${book.id}`)).body;
  assert.deepEqual(
    posts.map((p) => p.body),
    ['Typo here'],
  );
});

test('threads must point at something in this club', async () => {
  const { org } = await club();
  assert.equal((await org('POST', '/api/posts', { on: 'book:nope', body: 'x' })).status, 404);
  assert.equal((await org('POST', '/api/posts', { on: 'elsewhere', body: 'x' })).status, 400);
  assert.equal((await org('GET', '/api/posts?on=gathering:nope')).status, 404);
  assert.equal((await org('POST', '/api/posts', { on: 'club', body: '   ' })).status, 400);
});

test('removing a book removes its reviews and talk', async () => {
  const { org, ana, book } = await club();
  await ana('PUT', `/api/books/${book.id}/review`, { rating: 2 });
  const post = (await ana('POST', '/api/posts', { on: `book:${book.id}`, body: 'Hm' })).body.post;
  await org('PUT', `/api/posts/${post.id}/reactions`, { emoji: '🤔' });
  assert.equal((await org('DELETE', `/api/books/${book.id}`)).status, 200);
  assert.equal((await org('PATCH', `/api/posts/${post.id}`, { pinned: true })).status, 404);
});
