import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

async function club() {
  let t = 1_800_000_000_000;
  const { person } = setup({ now: () => (t += 1000) });
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  const book = (await org('POST', '/api/books', { title: 'Meditations', authors: ['Marcus Aurelius'] })).body.book;
  const other = setup({ now: () => (t += 1000) });
  const stranger = (await newClub(other.person)).org;
  const elsewhere = (await stranger('POST', '/api/books', { title: 'Walden' })).body.book;
  return { org, ana, book, elsewhere };
}

test('a passage on the porch names its book and page', async () => {
  const { ana, book } = await club();
  const res = await ana('POST', '/api/posts', {
    on: 'club',
    kind: 'quote',
    body: 'Waste no more time arguing what a good man should be. Be one.',
    page: '10.16',
    bookId: book.id,
  });
  assert.equal(res.status, 201, res.text);
  assert.deepEqual(res.body.post.book, { id: book.id, title: 'Meditations' });
  assert.equal(res.body.post.page, '10.16');
  const { posts } = (await ana('GET', '/api/posts?on=club')).body;
  assert.deepEqual(posts[0].book, { id: book.id, title: 'Meditations' });
});

test('only a book on this club’s shelf, and only on a passage', async () => {
  const { ana, book, elsewhere } = await club();
  const bad = await ana('POST', '/api/posts', { on: 'club', kind: 'quote', body: 'x', bookId: elsewhere.id });
  assert.equal(bad.status, 400);
  const comment = await ana('POST', '/api/posts', { on: 'club', body: 'Hello', bookId: book.id });
  assert.equal(comment.status, 201);
  assert.equal(comment.body.post.book, undefined);
  // A quote without a book still works, as before.
  const plain = await ana('POST', '/api/posts', { on: 'club', kind: 'quote', body: 'A line', page: '3' });
  assert.equal(plain.status, 201);
  assert.equal(plain.body.post.book, undefined);
});

test('the porch offers Passage from the book up next, and cites it', () => {
  const talk = readFileSync(new URL('../public/talk.js', import.meta.url), 'utf8');
  assert.match(talk, /\['quote', 'Passage'\]/);
  assert.match(talk, /A passage from \$\{book\.title\}, word for word/);
  assert.match(talk, /function quoteCite/);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /passageBook: shelf\.then/);
});
