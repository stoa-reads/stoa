import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const T0 = 1_800_000_000_000;
const DAY = 86_400_000;

async function clubWithGathering() {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  const ben = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  const { book } = (await org('POST', '/api/books', { title: 'Sapiens' })).body;
  const g = (
    await org('POST', '/api/gatherings', {
      bookId: book.id,
      startsAt: T0 + DAY,
      questions: ['Was the cognitive revolution real?', 'Are we happier than foragers?'],
    })
  ).body.gathering;
  return { org, ana, ben, book, g };
}

test('members who can’t come leave notes on the wall, and the table marks them raised', async () => {
  const { org, ana, ben, book, g } = await clubWithGathering();
  await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'no' });
  await ben('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'going' });

  const posted = await ana('POST', '/api/posts', {
    on: `gathering:${g.id}`,
    kind: 'note',
    body: 'Harari skips over how much farming was chosen, not stumbled into.',
    prompt: 'Was the cognitive revolution real?',
  });
  assert.equal(posted.status, 201);
  assert.equal(posted.body.post.prompt, 'Was the cognitive revolution real?');
  assert.equal(posted.body.post.raised, null);
  await ben('POST', '/api/posts', { on: `gathering:${g.id}`, kind: 'note', body: 'Bring snacks from the Neolithic.' });

  // Notes stay off the gathering's talk thread.
  assert.equal((await ben('GET', `/api/posts?on=gathering:${g.id}`)).body.posts.length, 0);

  const wall = (await ben('GET', `/api/notes?on=gathering:${g.id}`)).body;
  assert.deepEqual(wall.prompts, ['Was the cognitive revolution real?', 'Are we happier than foragers?']);
  assert.equal(wall.canRaise, false);
  assert.equal(wall.notes.length, 2);
  assert.equal(wall.notes[1].member.name, 'Ana');
  assert.equal(wall.notes[1].away, true);
  assert.equal(wall.notes[0].away, false);

  // Only organizers and the host raise notes. Raising stays once set, and can be undone.
  const note = posted.body.post;
  assert.equal((await ben('PATCH', `/api/posts/${note.id}`, { raised: true })).status, 403);
  const raised = await org('PATCH', `/api/posts/${note.id}`, { raised: true });
  assert.equal(raised.body.post.raised.by, 'Rowan');
  const reply = await ben('POST', '/api/posts', { parentId: note.id, body: 'We argued about this for an hour.' });
  assert.equal(reply.status, 201);

  // The book's wall gathers its gatherings' notes, with their replies.
  const onBook = (await ana('GET', `/api/notes?on=book:${book.id}`)).body;
  assert.equal(onBook.notes.length, 2);
  const mine = onBook.notes.find((n) => n.id === note.id);
  assert.equal(mine.gathering.id, g.id);
  assert.equal(mine.raised.by, 'Rowan');
  assert.equal(mine.replies[0].body, 'We argued about this for an hour.');

  // A note on the book itself (after the meeting) counts on the Painted Wall.
  await org('PATCH', `/api/books/${book.id}`, { status: 'read' });
  await ana('POST', '/api/posts', { on: `book:${book.id}`, kind: 'note', body: 'Still thinking about it.' });
  const shelf = (await ana('GET', '/api/wall')).body.books;
  assert.equal(shelf[0].notes, 3);

  assert.equal((await org('PATCH', `/api/posts/${note.id}`, { raised: false })).body.post.raised, null);
});

test('wall notes are checked', async () => {
  const { org, ana, g } = await clubWithGathering();
  assert.equal((await ana('POST', '/api/posts', { on: 'club', kind: 'note', body: 'Hi' })).status, 400);
  assert.equal((await ana('POST', '/api/posts', { on: `gathering:${g.id}`, kind: 'note', body: 'x'.repeat(601) })).status, 400);
  assert.equal((await ana('GET', '/api/notes?on=club')).status, 400);
  const { post } = (await ana('POST', '/api/posts', { on: `gathering:${g.id}`, body: 'A comment' })).body;
  assert.equal((await org('PATCH', `/api/posts/${post.id}`, { raised: true })).status, 400);
  const note = (await ana('POST', '/api/posts', { on: `gathering:${g.id}`, kind: 'note', body: 'A note' })).body.post;
  assert.equal((await ana('POST', '/api/posts', { parentId: note.id, kind: 'note', body: 'Nested' })).status, 400);
});

test('the host of the gathering can raise notes too', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  const joined = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body;
  const g = (await org('POST', '/api/gatherings', { startsAt: T0 + DAY, hostMemberId: joined.member.id })).body.gathering;
  const note = (await org('POST', '/api/posts', { on: `gathering:${g.id}`, kind: 'note', body: 'Away that week' })).body.post;
  assert.equal((await ana('GET', `/api/notes?on=gathering:${g.id}`)).body.canRaise, true);
  assert.equal((await ana('PATCH', `/api/posts/${note.id}`, { raised: true })).body.post.raised.by, 'Ana');
});
