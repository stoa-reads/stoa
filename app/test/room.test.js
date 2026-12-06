// The club reading room's server side (UX audit Nov 28, rows 7 and 8): progress on your own books, the one-time choice
// whether your club sees it, posts that know where their writer was, questions with votes, and nothing leaking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const T0 = 1_800_000_000_000;
const DAY = 864e5;

async function world() {
  let t = T0;
  const { person, db } = setup({ now: () => (t += 1000) });
  const { org, club } = await newClub(person);
  const join = async (name) => {
    const p = person();
    assert.equal((await p('POST', '/api/join', { code: club.inviteCode, name })).status, 201);
    return p;
  };
  const ana = await join('Ana');
  const ben = await join('Ben');
  const book = (
    await org('POST', '/api/books', {
      title: 'The Hard Thing About Hard Things',
      authors: ['Ben Horowitz'],
      openLibraryKey: '/works/OL17075811W',
    })
  ).body.book;
  await org('PATCH', `/api/books/${book.id}`, { status: 'up_next' });
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, place: 'Library', startsAt: T0 + 7 * DAY })).body.gathering;
  return { person, db, org, ana, ben, book, club, g };
}

test('progress on My Shelf: 0-100, a Want to read book moves to Reading now, back to Want clears it', async () => {
  const { ana } = await world();
  const b = (await ana('POST', '/api/me/books', { title: 'Meditations', authors: ['Marcus Aurelius'] })).body.book;
  assert.equal(b.progress, null);
  let res = await ana('PATCH', `/api/me/books/${b.id}`, { progress: 42 });
  assert.equal(res.status, 200);
  assert.equal(res.body.book.progress, 42);
  assert.equal(res.body.book.shelf, 'reading');
  for (const bad of [-1, 101, 'lots'])
    assert.equal((await ana('PATCH', `/api/me/books/${b.id}`, { progress: bad })).status, 400, `progress ${bad}`);
  res = await ana('PATCH', `/api/me/books/${b.id}`, { shelf: 'want' });
  assert.equal(res.body.book.progress, null);
  assert.equal(res.body.book.shelf, 'want');
});

test('the room: the current read and its gathering, and your place from your own shelf', async () => {
  const { ana, book, g } = await world();
  let r = (await ana('GET', '/api/room')).body;
  assert.equal(r.book.id, book.id);
  assert.equal(r.gathering.id, g.id);
  assert.deepEqual(r.me, { pct: null, share: null });
  assert.equal(r.questionsOn, `gathering:${g.id}`);

  // Saying where you are puts the book on your Reading now, with the same number My Shelf shows.
  r = (await ana('PUT', '/api/room/progress', { pct: 40, share: true })).body;
  assert.deepEqual(r.me, { pct: 40, share: true });
  const mine = (await ana('GET', '/api/me/books')).body.books.find((x) => x.title === book.title);
  assert.equal(mine.shelf, 'reading');
  assert.equal(mine.progress, 40);
  // And setting it on My Shelf moves the room.
  await ana('PATCH', `/api/me/books/${mine.id}`, { progress: 55 });
  assert.equal((await ana('GET', '/api/room')).body.me.pct, 55);
});

test('the room finds your copy by Open Library key or by title and first author', async () => {
  const { ana, book } = await world();
  await ana('POST', '/api/me/books', {
    title: 'The Hard Thing About Hard Things: Building a Business When There Are No Easy Answers',
    authors: ['Ben Horowitz'],
    shelf: 'reading',
  });
  const own = (await ana('GET', '/api/me/books')).body.books[0];
  await ana('PATCH', `/api/me/books/${own.id}`, { progress: 30 });
  assert.equal((await ana('GET', '/api/room')).body.me.pct, 30);
  // A book you've finished is the whole way through, and stays Read.
  await ana('PATCH', `/api/me/books/${own.id}`, { shelf: 'read' });
  let r = (await ana('PUT', '/api/room/progress', { pct: 20 })).body;
  assert.equal(r.me.pct, 100);
  assert.equal((await ana('GET', '/api/me/books')).body.books.length, 1, 'no second copy');
  void book;
  r = (await ana('GET', '/api/room')).body;
  assert.equal(r.me.pct, 100);
});

test('your club sees your place only once you choose to share it; until then you are "not said yet"', async () => {
  const { ana, ben } = await world();
  await ana('PUT', '/api/room/progress', { pct: 35 });
  let seen = (await ben('GET', '/api/room')).body;
  assert.deepEqual(seen.where, []);
  assert.ok(seen.quiet.includes('Ana'));
  assert.ok(!JSON.stringify(seen).includes('35'), 'Ana’s place is nowhere in Ben’s room');

  await ana('PUT', '/api/room/progress', { share: true });
  seen = (await ben('GET', '/api/room')).body;
  assert.deepEqual(
    seen.where.map((w) => [w.name, w.pct]),
    [['Ana', 35]],
  );
  assert.ok(!seen.quiet.includes('Ana'));

  // Changing your mind takes it back at once.
  await ana('PUT', '/api/room/progress', { share: false });
  seen = (await ben('GET', '/api/room')).body;
  assert.deepEqual(seen.where, []);
  assert.equal((await ana('GET', '/api/room')).body.me.share, false);
  assert.equal((await ana('PUT', '/api/room/progress', { share: 'yes' })).status, 400);
});

test('the room is the club’s own: strangers get nothing', async () => {
  const { person, ana } = await world();
  await ana('PUT', '/api/room/progress', { pct: 35, share: true });
  const stranger = person();
  assert.equal((await stranger('GET', '/api/room')).status, 401);
});

test('posts carry where their writer was, and fold for readers not as far in', async () => {
  const { ana, ben, book } = await world();
  await ana('PUT', '/api/room/progress', { pct: 70, share: true });
  await ben('PUT', '/api/room/progress', { pct: 20, share: false });
  const late = (await ana('POST', '/api/posts', { on: `book:${book.id}`, body: 'The ending of chapter 9!' })).body.post;
  assert.equal(late.atPct, 70);
  const early = (await ben('POST', '/api/posts', { on: `book:${book.id}`, body: 'Loving the first part.' })).body.post;
  assert.equal(early.atPct, 20, 'your own place shows to you');

  const benSees = (await ben('GET', `/api/posts?on=book:${book.id}`)).body;
  assert.equal(benSees.place, 20);
  const ahead = benSees.posts.find((p) => p.id === late.id);
  assert.equal(ahead.ahead, true);
  assert.equal(ahead.atPct, 70);
  assert.equal(benSees.posts.find((p) => p.id === early.id).ahead, false);

  // Ben doesn't share his place, so Ana sees his post without it.
  const anaSees = (await ana('GET', `/api/posts?on=book:${book.id}`)).body;
  const his = anaSees.posts.find((p) => p.id === early.id);
  assert.equal(his.atPct, null);
  assert.equal(his.ahead, true, 'a non-sharer’s post stays folded until you’ve finished, whatever their place');
});

test('a non-sharer’s place can’t be found by moving your own (Forge, #722)', async () => {
  const { ana, ben, book } = await world();
  const on = `book:${book.id}`;
  for (const pct of [30, 70]) {
    await ben('PUT', '/api/room/progress', { pct, share: false });
    await ben('POST', '/api/posts', { on, body: `At ${pct}.` });
  }
  for (const place of [0, 31, 69, 99, 100]) {
    await ana('PUT', '/api/room/progress', { pct: place });
    const posts = (await ana('GET', `/api/posts?on=${on}`)).body.posts;
    assert.equal(posts.length, 2);
    assert.deepEqual(
      posts.map((p) => [p.ahead, p.atPct]),
      [
        [place < 100, null],
        [place < 100, null],
      ],
      `at ${place}`,
    );
  }
});

test('with=club folds the club’s own talk into the book’s stream, so Club Home is never empty while people talk', async () => {
  const { org, ana, book } = await world();
  await org('POST', '/api/posts', { on: 'club', body: 'Welcome, everyone.', kind: 'announcement' });
  await ana('POST', '/api/posts', { on: `book:${book.id}`, body: 'Chapter 2 hit hard.' });
  const merged = (await ana('GET', `/api/posts?on=book:${book.id}&with=club`)).body.posts;
  assert.deepEqual(merged.map((p) => p.body).sort(), ['Chapter 2 hit hard.', 'Welcome, everyone.']);
  const plain = (await ana('GET', `/api/posts?on=book:${book.id}`)).body.posts;
  assert.equal(plain.length, 1);
});

test('questions for the gathering: one vote each, most votes first, raised ones last; never in the talk', async () => {
  const { org, ana, ben, g, book } = await world();
  const on = `gathering:${g.id}`;
  const q1 = (await ana('POST', '/api/posts', { on, kind: 'question', body: 'Is wartime vs peacetime too neat?' })).body.post;
  const q2 = (
    await ben('POST', '/api/posts', { on: `book:${book.id}`, kind: 'question', body: 'Still right for a 10-person team?' })
  ).body.post;
  assert.equal((await ana('POST', '/api/posts', { on: 'club', kind: 'question', body: 'x' })).status, 400);
  assert.equal(
    (await ana('POST', '/api/posts', { on, kind: 'question', body: 'x'.repeat(301) })).status,
    400,
    'questions are short',
  );

  let r = await org('PUT', `/api/posts/${q2.id}/upvote`, { on: true });
  assert.deepEqual(r.body, { votes: 1, voted: true });
  await org('PUT', `/api/posts/${q2.id}/upvote`, { on: true });
  await ana('PUT', `/api/posts/${q2.id}/upvote`, { on: true });
  let qs = (await ben('GET', '/api/room')).body.questions;
  assert.deepEqual(
    qs.map((q) => [q.body, q.votes, q.voted]),
    [
      ['Still right for a 10-person team?', 2, false],
      ['Is wartime vs peacetime too neat?', 0, false],
    ],
  );
  r = await ana('PUT', `/api/posts/${q2.id}/upvote`, { on: false });
  assert.equal(r.body.votes, 1);
  // A vote is not a reaction, and a comment takes no votes.
  const talk = (await ana('GET', `/api/posts?on=book:${book.id}`)).body.posts;
  assert.equal(talk.length, 0, 'questions are not in the talk');
  const c = (await ana('POST', '/api/posts', { on: `book:${book.id}`, body: 'hi' })).body.post;
  assert.equal((await ana('PUT', `/api/posts/${c.id}/upvote`, { on: true })).status, 400);

  // The host (here the organizer) marks one raised at the table; it drops to the end.
  assert.equal((await ana('PATCH', `/api/posts/${q2.id}`, { raised: true })).status, 403);
  await org('PATCH', `/api/posts/${q2.id}`, { raised: true });
  qs = (await ben('GET', '/api/room')).body.questions;
  assert.equal(qs.at(-1).id, q2.id);
  assert.ok(qs.at(-1).raised);
  assert.equal(qs[0].id, q1.id);
});

test('the reading goal: organizers and the host set it; members cannot', async () => {
  const { org, ana } = await world();
  assert.equal((await ana('PUT', '/api/room/goal', { readTo: 'the end of chapter 6' })).status, 403);
  const r = (await org('PUT', '/api/room/goal', { readTo: 'the end of chapter 6', pct: 45 })).body;
  assert.equal(r.gathering.readTo, 'the end of chapter 6');
  assert.equal(r.gathering.readToPct, 45);
  assert.equal((await ana('GET', '/api/room')).body.gathering.canSetGoal, false);
});

test('the meeting brief: questions in vote order, sharers’ places only, the goal and the reveal’s state', async () => {
  const { person, org, ana, ben, g, book } = await world();
  await org('PUT', '/api/room/goal', { readTo: 'the end of chapter 6', pct: 45 });
  await ana('PUT', '/api/room/progress', { pct: 60, share: true });
  await ben('PUT', '/api/room/progress', { pct: 25, share: false });
  const q1 = (await ana('POST', '/api/posts', { on: `gathering:${g.id}`, kind: 'question', body: 'Too neat?' })).body.post;
  const q2 = (await ben('POST', '/api/posts', { on: `book:${book.id}`, kind: 'question', body: 'Right for small teams?' })).body
    .post;
  await ana('PUT', `/api/posts/${q2.id}/upvote`, { on: true });
  await ana('PUT', `/api/books/${book.id}/review`, { rating: 4 });
  const b = (await org('GET', `/api/room/brief/${g.id}`)).body;
  assert.deepEqual(
    b.questions.map((q) => q.id),
    [q2.id, q1.id],
  );
  assert.deepEqual(b.where, [{ name: 'Ana', pct: 60 }]);
  assert.ok(b.quiet.includes('Ben'));
  assert.ok(!JSON.stringify(b).includes('25'), 'Ben’s place is nowhere in the brief');
  assert.equal(b.gathering.readTo, 'the end of chapter 6');
  assert.deepEqual(b.ratings, { sealed: true, open: false, voted: 1, average: null });
  assert.equal((await ana('GET', `/api/room/brief/${g.id}`)).status, 200, 'any member may open it');
  assert.equal((await person()('GET', `/api/room/brief/${g.id}`)).status, 401);
  assert.equal((await org('GET', '/api/room/brief/nosuchone')).status, 404);
});
