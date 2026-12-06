import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tally, leaders } from '../src/books.js';
import { setup, newClub } from './helpers.js';

const sapiens = {
  title: 'Sapiens',
  authors: ['Yuval Noah Harari'],
  year: 2011,
  coverUrl: 'https://covers.openlibrary.org/b/id/8370226-M.jpg',
  openLibraryKey: '/works/OL17075811W',
  pitch: 'A fast tour of everything.',
};

async function clubWithMember(opts) {
  const { person } = setup(opts);
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;
  return { person, org, ana, anaId, club };
}

const nominate = async (who, title, extra = {}) => (await who('POST', '/api/books', { title, ...extra })).body.book;

test('search goes to Open Library with a User-Agent and is cached', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), ua: init.headers['user-agent'] });
    return new Response(
      JSON.stringify({
        docs: [
          {
            key: '/works/OL17075811W',
            title: 'Sapiens',
            author_name: ['Yuval Noah Harari'],
            first_publish_year: 2011,
            cover_i: 8370226,
            isbn: ['9780062316097'],
            number_of_pages_median: 464,
          },
          { key: '/works/OL1W', title: 'No cover' },
        ],
      }),
    );
  };
  const { org } = await clubWithMember({ fetchImpl });
  const res = await org('GET', '/api/books/search?q=Sapiens%20cache-test');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.results[0], {
    title: 'Sapiens',
    authors: ['Yuval Noah Harari'],
    year: 2011,
    coverUrl: 'https://covers.openlibrary.org/b/id/8370226-M.jpg',
    openLibraryKey: '/works/OL17075811W',
    isbn: '9780062316097',
    pages: 464,
  });
  assert.equal(res.body.results[1].coverUrl, null);
  assert.match(calls[0].url, /^https:\/\/openlibrary\.org\/search\.json\?q=Sapiens\+cache-test/);
  assert.match(calls[0].ua, /Stoa/);
  await org('GET', '/api/books/search?q=sapiens%20CACHE-test');
  assert.equal(calls.length, 1, 'second search came from the cache');
  assert.equal((await org('GET', '/api/books/search?q=a')).status, 400);
});

test('search failures are a friendly 502', async () => {
  const { org } = await clubWithMember({ fetchImpl: async () => new Response('down', { status: 503 }) });
  const res = await org('GET', '/api/books/search?q=unreachable-book');
  assert.equal(res.status, 502);
  assert.match(res.body.error, /add the book by hand/);
});

test('members nominate books from search or by hand', async () => {
  const { org, ana } = await clubWithMember();
  const book = await nominate(ana, 'Sapiens', sapiens);
  assert.equal(book.status, 'nominated');
  assert.deepEqual(book.authors, ['Yuval Noah Harari']);
  assert.equal(book.nominatedBy.name, 'Ana');
  assert.equal(book.pitch, 'A fast tour of everything.');

  const manual = await nominate(org, 'A Local History', { authors: ['Someone Nearby'], pages: '212' });
  assert.equal(manual.pages, 212);
  assert.equal(manual.coverUrl, null);

  assert.equal((await ana('POST', '/api/books', sapiens)).status, 409, 'no duplicate nominations');
  assert.equal((await ana('POST', '/api/books', { title: 'X', coverUrl: 'https://evil.example/x.jpg' })).status, 400);
  assert.equal((await ana('POST', '/api/books', { title: '' })).status, 400);
  assert.equal((await ana('GET', '/api/books')).body.books.length, 2);
});

test('the nominator or an organizer can edit and remove; only organizers move books', async () => {
  const { person, org, ana, club } = await clubWithMember();
  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  const book = await nominate(ana, 'Sapiens', sapiens);

  assert.equal((await ben('PATCH', `/api/books/${book.id}`, { pitch: 'mine now' })).status, 403);
  assert.equal(
    (await ana('PATCH', `/api/books/${book.id}`, { pitch: 'Even better pitch' })).body.book.pitch,
    'Even better pitch',
  );
  assert.equal((await ana('PATCH', `/api/books/${book.id}`, { status: 'read' })).status, 403);
  const moved = await org('PATCH', `/api/books/${book.id}`, { status: 'up_next' });
  assert.equal(moved.body.book.status, 'up_next');
  assert.equal(moved.body.book.title, 'Sapiens', 'other fields kept');
  assert.equal((await ana('DELETE', `/api/books/${book.id}`)).status, 409, "members can't remove a picked book");
  assert.equal((await org('DELETE', `/api/books/${book.id}`)).status, 200);
});

test('tally gives points by rank and shares leftover points among unranked books', () => {
  // 3 books: 1st = 3, 2nd = 2, 3rd = 1.
  const results = tally(
    ['a', 'b', 'c'],
    [
      ['a', 'b', 'c'], // a3 b2 c1
      ['b', 'a'], // b3 a2 c1
      ['c'], // c3, a and b share 2 + 1 = 3 -> 1.5 each
    ],
  );
  assert.deepEqual(results, [
    { bookId: 'a', points: 6.5, firstChoices: 1 },
    { bookId: 'b', points: 6.5, firstChoices: 1 },
    { bookId: 'c', points: 5, firstChoices: 1 },
  ]);
  assert.deepEqual(leaders(results), ['a', 'b']);
  assert.deepEqual(leaders(tally(['a', 'b'], [])), [], 'no ballots, no winner');
  assert.deepEqual(
    leaders(
      tally(
        ['a', 'b'],
        [
          ['a', 'b'],
          ['a', 'b'],
        ],
      ),
    ),
    ['a'],
  );
});

test('a ranked vote picks the next book, with results hidden until it closes', async () => {
  const { person, org, ana, club } = await clubWithMember();
  const a = await nominate(ana, 'Sapiens', sapiens);
  const b = await nominate(org, 'The Dawn of Everything');
  const c = await nominate(org, 'Thinking, Fast and Slow');

  assert.equal((await ana('POST', '/api/votes', { bookIds: [a.id, b.id] })).status, 403, 'organizers start votes');
  assert.equal((await org('POST', '/api/votes', { bookIds: [a.id] })).status, 400, 'at least two books');
  const vote = (await org('POST', '/api/votes', { bookIds: [a.id, b.id, c.id] })).body.vote;
  assert.equal(vote.title, 'What should we read next?');
  assert.equal(vote.books.length, 3);

  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [a.id, b.id] });
  await ben('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [a.id, c.id, b.id] });
  const mine = await org('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [b.id] });
  assert.deepEqual(mine.body.vote.myRanking, [b.id]);
  assert.equal(mine.body.vote.ballots, 3);
  assert.equal(mine.body.vote.results, undefined, 'no results while open');
  assert.equal((await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [a.id, a.id] })).status, 400);
  assert.equal((await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: ['nope'] })).status, 400);

  assert.equal((await ana('POST', `/api/votes/${vote.id}/close`)).status, 403);
  const closed = (await org('POST', `/api/votes/${vote.id}/close`)).body.vote;
  assert.equal(closed.status, 'closed');
  assert.equal(closed.winnerBookId, a.id);
  assert.equal(closed.results[0].bookId, a.id);
  assert.deepEqual(
    closed.voters.map((v) => v.name),
    ['Ana', 'Ben', 'Rowan'],
  );
  assert.equal((await ana('GET', `/api/books/${a.id}`)).body.book.status, 'up_next');
  assert.equal((await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [b.id] })).status, 409);
});

test('anonymous votes never show who voted for what', async () => {
  const { org, ana } = await clubWithMember();
  const a = await nominate(ana, 'One');
  const b = await nominate(ana, 'Two');
  const vote = (await org('POST', '/api/votes', { bookIds: [a.id, b.id], anonymous: true })).body.vote;
  await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [b.id, a.id] });
  const open = (await org('GET', `/api/votes/${vote.id}`)).body.vote;
  assert.equal(open.members, 2);
  assert.equal(open.stillToVote, undefined, 'not even who is still to vote');
  const closed = (await org('POST', `/api/votes/${vote.id}/close`)).body.vote;
  assert.equal(closed.winnerBookId, b.id);
  assert.equal(closed.voters, undefined);
});

// UX-032: organizers can see who hasn't voted yet, by name, but never how anyone ranked.
test('an open vote says how many have voted, and organizers see who is still to vote', async () => {
  const { person, org, ana, club } = await clubWithMember();
  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  const a = await nominate(ana, 'One');
  const b = await nominate(ana, 'Two');
  const vote = (await org('POST', '/api/votes', { bookIds: [a.id, b.id] })).body.vote;
  await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [b.id, a.id] });

  const seen = (await org('GET', `/api/votes/${vote.id}`)).body.vote;
  assert.equal(seen.ballots, 1);
  assert.equal(seen.members, 3);
  assert.deepEqual(
    seen.stillToVote.map((m) => m.name),
    ['Ben', 'Rowan'],
  );
  assert.equal(JSON.stringify(seen).includes('ranking'), false, 'no rankings while open');

  const member = (await ben('GET', `/api/votes/${vote.id}`)).body.vote;
  assert.equal(member.members, 3);
  assert.equal(member.stillToVote, undefined, 'members get the count only');

  const closed = (await org('POST', `/api/votes/${vote.id}/close`)).body.vote;
  assert.equal(closed.stillToVote, undefined);
});

test('a tie waits for an organizer to pick between the tied books', async () => {
  const { org, ana } = await clubWithMember();
  const a = await nominate(ana, 'One');
  const b = await nominate(ana, 'Two');
  const c = await nominate(ana, 'Three');
  const vote = (await org('POST', '/api/votes', { bookIds: [a.id, b.id, c.id] })).body.vote;
  await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [a.id, b.id, c.id] });
  await org('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [b.id, a.id, c.id] });
  const tied = (await org('POST', `/api/votes/${vote.id}/close`)).body.vote;
  assert.equal(tied.status, 'tied');
  assert.deepEqual(tied.tiedBookIds.sort(), [a.id, b.id].sort());
  assert.equal((await org('POST', `/api/votes/${vote.id}/close`, { winnerBookId: c.id })).status, 400);
  const decided = (await org('POST', `/api/votes/${vote.id}/close`, { winnerBookId: b.id })).body.vote;
  assert.equal(decided.status, 'closed');
  assert.equal(decided.winnerBookId, b.id);
});

test('votes close by themselves at their closing time', async () => {
  let t = 1_800_000_000_000;
  const { org, ana } = await clubWithMember({ now: () => t });
  const a = await nominate(ana, 'One');
  const b = await nominate(ana, 'Two');
  assert.equal((await org('POST', '/api/votes', { bookIds: [a.id, b.id], closesAt: t - 1 })).status, 400);
  const vote = (await org('POST', '/api/votes', { bookIds: [a.id, b.id], closesAt: t + 60_000 })).body.vote;
  await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [a.id] });
  t += 120_000;
  const later = (await ana('GET', '/api/votes')).body.votes[0];
  assert.equal(later.status, 'closed');
  assert.equal(later.winnerBookId, a.id);
});

test('only current nominations can be in a vote', async () => {
  const { org, ana } = await clubWithMember();
  const a = await nominate(ana, 'One');
  const b = await nominate(ana, 'Two');
  await org('PATCH', `/api/books/${b.id}`, { status: 'read' });
  assert.equal((await org('POST', '/api/votes', { bookIds: [a.id, b.id] })).status, 400);
});

test('a book removed while a vote is open can’t win it; the vote goes to the books still on the shelf', async () => {
  const { org, ana } = await clubWithMember();
  const gone = await nominate(ana, 'Withdrawn');
  const stays = await nominate(org, 'Still here');
  const third = await nominate(org, 'Third');
  const vote = (await org('POST', '/api/votes', { bookIds: [gone.id, stays.id, third.id] })).body.vote;
  assert.equal((await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [gone.id, stays.id] })).status, 200);
  assert.equal((await ana('DELETE', `/api/books/${gone.id}`)).status, 200);

  const closed = (await org('POST', `/api/votes/${vote.id}/close`, {})).body.vote;
  assert.equal(closed.status, 'closed');
  assert.equal(closed.winnerBookId, stays.id);
  assert.deepEqual(
    closed.results.map((r) => r.bookId),
    [stays.id, third.id],
  );
  const shelf = (await org('GET', '/api/books')).body.books;
  assert.equal(shelf.find((b) => b.id === stays.id).status, 'up_next');
  assert.equal((await org('POST', `/api/votes/${vote.id}/close`, { winnerBookId: gone.id })).status, 409, 'already decided');
});

test('an Open Library result lists each author once (lifecycle #4)', async () => {
  const { searchOpenLibrary } = await import('../src/books.js');
  const fetchImpl = async () =>
    new Response(
      JSON.stringify({
        docs: [
          {
            key: '/works/OL1W',
            title: 'Poor Charlie’s Almanack',
            author_name: ['Charles T. Munger', 'Charles T. Munger ', 'Peter D. Kaufman'],
          },
        ],
      }),
      { headers: { 'content-type': 'application/json' } },
    );
  const [r] = await searchOpenLibrary('lifecycle-4 dup authors', { fetchImpl });
  assert.deepEqual(r.authors, ['Charles T. Munger', 'Peter D. Kaufman']);
});
