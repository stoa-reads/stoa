// The live reveal on Club Home: open it for a finished book, everyone sees who has voted and never
// what, then one reveal turns every vote over on every screen in the same order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const T0 = 1_800_000_000_000;

async function world() {
  let t = T0;
  const { person } = setup({ now: () => (t += 1000) });
  const { org, club } = await newClub(person);
  const join = async (name) => {
    const p = person();
    assert.equal((await p('POST', '/api/join', { code: club.inviteCode, name })).status, 201);
    return p;
  };
  const ana = await join('Ana');
  const ben = await join('Ben');
  const cy = await join('Cy');
  const book = (await org('POST', '/api/books', { title: 'High Output Management', authors: ['Andrew S. Grove'] })).body.book;
  await org('PATCH', `/api/books/${book.id}`, { status: 'up_next' });
  await org('PATCH', `/api/books/${book.id}`, { status: 'read' });
  return { person, org, ana, ben, cy, book };
}

test('an organizer opens the reveal for a finished, sealed book; members cannot', async () => {
  const { org, ana, book } = await world();
  let r = (await org('GET', '/api/room/reveal')).body;
  assert.equal(r.reveal, null);
  assert.deepEqual(
    r.canStart.map((b) => b.id),
    [book.id],
  );
  assert.deepEqual((await ana('GET', '/api/room/reveal')).body.canStart, [], 'only organizers are offered it');
  assert.equal((await ana('POST', '/api/room/reveal', { bookId: book.id })).status, 403);
  r = (await org('POST', '/api/room/reveal', { bookId: book.id })).body;
  assert.equal(r.reveal.phase, 'voting');
  assert.equal(r.reveal.book.id, book.id);
  assert.equal(r.reveal.canReveal, true);
  assert.equal((await ana('GET', '/api/room/reveal')).body.reveal.canReveal, false);
});

test('while voting, everyone sees who has voted and never what', async () => {
  const { org, ana, ben, book } = await world();
  await org('POST', '/api/room/reveal', { bookId: book.id });
  await ana('PUT', '/api/room/reveal/vote', { rating: 2 });
  await ben('PUT', '/api/room/reveal/vote', { rating: 5 });
  for (const who of [org, ana, ben]) {
    const r = (await who('GET', '/api/room/reveal')).body.reveal;
    assert.deepEqual(r.voted.map((m) => m.name).sort(), ['Ana', 'Ben']);
    assert.ok(r.waiting.some((m) => m.name === 'Cy'));
    assert.equal(r.votes, undefined);
    assert.equal(r.average, undefined);
  }
  const seen = JSON.stringify((await ana('GET', '/api/room/reveal')).body);
  assert.ok(!seen.includes('"rating":5'), 'Ben’s vote is nowhere in Ana’s answer');
  assert.equal((await ana('GET', '/api/room/reveal')).body.reveal.mine, 2, 'your own vote is yours to see');
  // The book page stays sealed too.
  const reviews = (await org('GET', `/api/books/${book.id}/reviews`)).body;
  assert.equal(reviews.sealed, true);
  assert.equal(reviews.average, null);
  for (const bad of [0, 6, 2.5, 'five']) assert.equal((await ana('PUT', '/api/room/reveal/vote', { rating: bad })).status, 400);
});

test('a vote keeps your words, and clearing it takes you off the voted list', async () => {
  const { org, ana, book } = await world();
  await ana('PUT', `/api/books/${book.id}/review`, { body: 'The 1:1 chapter is the book.' });
  await org('POST', '/api/room/reveal', { bookId: book.id });
  await ana('PUT', '/api/room/reveal/vote', { rating: 4 });
  const mine = (await ana('GET', `/api/books/${book.id}/reviews`)).body.mine;
  assert.equal(mine.body, 'The 1:1 chapter is the book.');
  assert.equal(mine.rating, 4);
  const r = (await ana('PUT', '/api/room/reveal/vote', { rating: null })).body.reveal;
  assert.equal(r.mine, null);
  assert.ok(!r.voted.some((m) => m.name === 'Ana'));
  assert.equal((await ana('GET', `/api/books/${book.id}/reviews`)).body.mine.body, 'The 1:1 chapter is the book.');
});

test('the reveal turns every vote over, lowest first, with the average; it stays a day to replay', async () => {
  const { org, ana, ben, cy, book } = await world();
  await org('POST', '/api/room/reveal', { bookId: book.id });
  await ana('PUT', '/api/room/reveal/vote', { rating: 4 });
  await ben('PUT', '/api/room/reveal/vote', { rating: 5 });
  await cy('PUT', '/api/room/reveal/vote', { rating: 2 });
  assert.equal((await ana('POST', '/api/room/reveal/open')).status, 403);
  const r = (await org('POST', '/api/room/reveal/open')).body.reveal;
  assert.equal(r.phase, 'revealed');
  assert.ok(r.revealedAt);
  assert.deepEqual(
    r.votes.map((v) => [v.member.name, v.rating]),
    [
      ['Cy', 2],
      ['Ana', 4],
      ['Ben', 5],
    ],
  );
  assert.equal(r.average, 3.7);
  assert.equal(r.inRankings, 0, 'nobody has ranked it yet, so no place to show');
  const seen = (await cy('GET', '/api/room/reveal')).body.reveal;
  assert.deepEqual(seen.votes, r.votes, 'every member sees the same order');
  assert.equal((await org('GET', `/api/books/${book.id}/reviews`)).body.sealed, false, 'the book page opens with it');
  assert.equal((await ana('PUT', '/api/room/reveal/vote', { rating: 1 })).status, 409, 'voting ends at the reveal');
});

test('closing an open reveal keeps the ratings sealed; a stranger gets nothing', async () => {
  const { person, org, ana, book } = await world();
  await org('POST', '/api/room/reveal', { bookId: book.id });
  await ana('PUT', '/api/room/reveal/vote', { rating: 3 });
  assert.equal((await ana('DELETE', '/api/room/reveal')).status, 403);
  const r = (await org('DELETE', '/api/room/reveal')).body;
  assert.equal(r.reveal, null);
  assert.equal((await org('GET', `/api/books/${book.id}/reviews`)).body.sealed, true);
  assert.equal((await person()('GET', '/api/room/reveal')).status, 401);
});
