import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

// I-08 (QA2-07): a book added by hand is checked against the shelf by title, as search results are.

test('AC8.1: a hand-added title already on the shelf is refused, any case or spacing', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  const first = await org('POST', '/api/books', { title: 'Piranesi', authors: ['Susanna Clarke'] });
  assert.equal(first.status, 201);
  for (const title of ['Piranesi', 'piranesi', '  PIRANESI ']) {
    const again = await ben('POST', '/api/books', { title, authors: ['Susanna Clarke'] });
    assert.equal(again.status, 409, title);
    assert.equal(again.body.error, 'That book is already on the shelf.');
  }
  // Up next counts as on the shelf too.
  await org('PATCH', `/api/books/${first.body.book.id}`, { status: 'up_next' });
  assert.equal((await ben('POST', '/api/books', { title: 'Piranesi' })).status, 409);
  const books = (await org('GET', '/api/books')).body.books;
  assert.equal(books.filter((b) => b.title === 'Piranesi').length, 1);
});

test('a book the club has read can be suggested again, and other titles are fine', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  const read = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  await org('PATCH', `/api/books/${read.id}`, { status: 'read' });
  assert.equal((await org('POST', '/api/books', { title: 'Meditations' })).status, 201);
  assert.equal((await org('POST', '/api/books', { title: 'Meditations II' })).status, 201);
});
