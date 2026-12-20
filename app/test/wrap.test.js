// The wrap-up (src/wrap.js): ratings live at the meeting, sealed until the reveal; each member's line and the quotes;
// whoever runs the gathering leaves lines out and publishes it to the club. Club only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const T0 = 1_800_000_000_000;
const DAY = 24 * 3600e3;

async function world() {
  let t = T0;
  const { person } = setup({ now: () => (t += 1000) });
  const { org, club } = await newClub(person);
  const ids = {};
  const join = async (name) => {
    const p = person();
    const r = await p('POST', '/api/join', { code: club.inviteCode, name });
    assert.equal(r.status, 201);
    ids[name] = r.body.member.id;
    return p;
  };
  const ana = await join('Ana');
  const ben = await join('Ben');
  const cy = await join('Cy');
  const book = (await org('POST', '/api/books', { title: 'High Output Management', authors: ['Andrew S. Grove'] })).body.book;
  await org('PATCH', `/api/books/${book.id}`, { status: 'up_next' });
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, place: 'Library', startsAt: T0 + 7 * DAY })).body.gathering;
  await org('PATCH', `/api/books/${book.id}`, { status: 'read' });
  return { person, org, ana, ben, cy, book, g, club, ids };
}

test('sealed: counts and words only, never anyone else’s laurels, the average or the spread', async () => {
  const { org, ana, ben, book, g } = await world();
  await org('POST', '/api/room/reveal', { bookId: book.id });
  await ana('PUT', '/api/room/reveal/vote', { rating: 2 });
  await ben('PUT', '/api/room/reveal/vote', { rating: 5 });
  await ben('PUT', `/api/wrap/${g.id}/take`, { body: 'Managers are made in the 1:1s.' });
  for (const who of [org, ana]) {
    const w = (await who('GET', `/api/wrap/${g.id}`)).body;
    assert.equal(w.ratings.sealed, true);
    assert.equal(w.ratings.open, true);
    assert.equal(w.ratings.voted, 2);
    assert.equal(w.ratings.members, 4);
    assert.equal(w.ratings.average, undefined);
    assert.equal(w.ratings.spread, undefined);
    assert.deepEqual(
      w.lines.map((l) => [l.member.name, l.rating, l.body]),
      [['Ben', null, 'Managers are made in the 1:1s.']],
      'only lines with words, and no laurels on them',
    );
    assert.ok(!JSON.stringify(w).includes('"rating":5'), 'Ben’s vote is nowhere');
  }
  assert.equal((await ana('GET', `/api/wrap/${g.id}`)).body.ratings.mine, 2, 'your own vote is yours');
});

test('your line keeps your laurels, and the reveal opens the average, the spread and every row, highest first', async () => {
  const { org, ana, ben, cy, book, g } = await world();
  await org('POST', '/api/room/reveal', { bookId: book.id });
  await ana('PUT', '/api/room/reveal/vote', { rating: 3 });
  await ana('PUT', `/api/wrap/${g.id}/take`, { body: 'Good on meetings.' });
  await ben('PUT', '/api/room/reveal/vote', { rating: 5 });
  await cy('PUT', `/api/wrap/${g.id}/take`, { body: 'Didn’t finish, loved the start.' });
  assert.equal((await ana('GET', `/api/wrap/${g.id}`)).body.ratings.mine, 3, 'saving a line kept the vote');
  await org('POST', '/api/room/reveal/open');
  const w = (await cy('GET', `/api/wrap/${g.id}`)).body;
  assert.equal(w.ratings.sealed, false);
  assert.equal(w.ratings.average, 4);
  assert.deepEqual(
    w.ratings.spread.map((s) => s.count),
    [1, 0, 1, 0, 0],
  );
  assert.deepEqual(
    w.lines.map((l) => [l.member.name, l.rating]),
    [
      ['Ben', 5],
      ['Ana', 3],
      ['Cy', null],
    ],
  );
  assert.equal(w.me.take, 'Didn’t finish, loved the start.');
  // Clearing a line with no laurels behind it leaves nothing.
  await cy('PUT', `/api/wrap/${g.id}/take`, { body: '' });
  assert.ok(!(await cy('GET', `/api/wrap/${g.id}`)).body.lines.some((l) => l.member.name === 'Cy'));
  assert.equal((await cy('PUT', `/api/wrap/${g.id}/take`, { body: 'x'.repeat(281) })).status, 400);
});

test('quotes from the meeting and the book; the runner leaves one out and members stop seeing it', async () => {
  const { org, ana, ben, book, g } = await world();
  const q1 = (
    await ana('POST', '/api/posts', {
      on: `gathering:${g.id}`,
      kind: 'quote',
      body: 'Your output is the output of your org.',
      page: '17',
    })
  ).body;
  await ben('POST', '/api/posts', { on: `book:${book.id}`, kind: 'quote', body: 'Only the paranoid survive.' });
  await ben('POST', '/api/posts', { on: `gathering:${g.id}`, kind: 'comment', body: 'Not a quote' });
  let w = (await ben('GET', `/api/wrap/${g.id}`)).body;
  assert.deepEqual(
    w.quotes.map((q) => [q.member.name, q.page]),
    [
      ['Ana', '17'],
      ['Ben', null],
    ],
  );
  const qid = w.quotes[0].id;
  assert.ok(q1);
  assert.equal((await ben('PUT', `/api/wrap/${g.id}/out`, { id: qid, out: true })).status, 403, 'members don’t run it');
  w = (await org('PUT', `/api/wrap/${g.id}/out`, { id: qid, out: true })).body;
  assert.equal(w.quotes.find((q) => q.id === qid).out, true, 'the runner still sees it, marked');
  assert.ok(!(await ben('GET', `/api/wrap/${g.id}`)).body.quotes.some((q) => q.id === qid), 'gone for members');
  assert.ok(
    (await ana('GET', `/api/wrap/${g.id}`)).body.quotes.some((q) => q.id === qid),
    'its writer still sees it',
  );
  assert.equal((await ben('GET', `/api/wrap/${g.id}`)).body.quotes[0].out, undefined, 'members never see the flag');
  await org('PUT', `/api/wrap/${g.id}/out`, { id: qid, out: false });
  assert.ok((await ben('GET', `/api/wrap/${g.id}`)).body.quotes.some((q) => q.id === qid));
  assert.equal((await org('PUT', `/api/wrap/${g.id}/out`, { id: 'nosuchpost', out: true })).status, 404);
  assert.equal((await org('PUT', `/api/wrap/${g.id}/out`, { id: qid, out: 'yes' })).status, 400);
});

test('the host and organizers publish it; the gathering says so; members can’t', async () => {
  const { org, ana, ben, g, ids } = await world();
  assert.equal((await ana('POST', `/api/wrap/${g.id}/publish`, { on: true })).status, 403);
  let w = (await org('POST', `/api/wrap/${g.id}/publish`, { on: true })).body;
  assert.ok(w.gathering.publishedAt);
  const at = w.gathering.publishedAt;
  assert.equal((await ben('GET', `/api/gatherings/${g.id}`)).body.gathering.wrapPublishedAt, at);
  w = (await org('POST', `/api/wrap/${g.id}/publish`, { on: true })).body;
  assert.equal(w.gathering.publishedAt, at, 'publishing again keeps the first time');
  w = (await org('POST', `/api/wrap/${g.id}/publish`, { on: false })).body;
  assert.equal(w.gathering.publishedAt, null);
  // The gathering's host runs it too.
  assert.equal((await org('PATCH', `/api/gatherings/${g.id}`, { hostMemberId: ids.Ana })).status, 200);
  assert.equal((await ana('GET', `/api/wrap/${g.id}`)).body.canRun, true);
  assert.equal((await ana('POST', `/api/wrap/${g.id}/publish`, { on: true })).status, 200);
  assert.equal((await ben('GET', `/api/wrap/${g.id}`)).body.canRun, false);
});

test('members only, and a gathering without a book has no wrap-up', async () => {
  const { person, org, g } = await world();
  assert.equal((await person()('GET', `/api/wrap/${g.id}`)).status, 401);
  assert.equal((await org('GET', '/api/wrap/nosuchone')).status, 404);
  const bare = (await org('POST', '/api/gatherings', { place: 'Park', startsAt: T0 + 9 * DAY })).body.gathering;
  assert.equal((await org('GET', `/api/wrap/${bare.id}`)).status, 409);
});
