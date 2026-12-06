import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

// C7 (Juno's audit): a gathering page says which book is being discussed,
// has one writing box on stoareads.com, no lone step number, and never lists the host under "Not replied yet".
const DAY = 86_400_000;
const T0 = 1_800_000_000_000;

test('a gathering with no book of its own says what the club is reading; one with a book does not repeat it', async () => {
  const { person } = setup({ now: () => T0 });
  const { org } = await newClub(person);
  const bare = (await org('POST', '/api/gatherings', { title: 'December meeting', startsAt: T0 + 10 * DAY })).body.gathering;
  assert.equal((await org('GET', `/api/gatherings/${bare.id}`)).body.gathering.clubReading, undefined, 'no read yet, nothing');

  const book = (await org('POST', '/api/books', { title: 'Meditations', authors: ['Marcus Aurelius'] })).body.book;
  const withBook = (await org('POST', '/api/gatherings', { bookId: book.id, startsAt: T0 + 5 * DAY })).body.gathering;
  const read = (await org('GET', `/api/gatherings/${bare.id}`)).body.gathering.clubReading;
  assert.equal(read.id, book.id);
  assert.equal(read.title, 'Meditations');
  assert.deepEqual(read.authors, ['Marcus Aurelius']);
  assert.match(read.cover, /^\/api\/covers\/book\//);
  assert.equal((await org('GET', `/api/gatherings/${withBook.id}`)).body.gathering.clubReading, undefined);
});

test('the page: one box with Pin it for the group on stoareads.com, host left out of Not replied yet, no lone number', () => {
  const g = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  const talk = readFileSync(new URL('../public/talk.js', import.meta.url), 'utf8');
  const wall = readFileSync(new URL('../public/wall.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(g, /const oneBox = plain\(\) && upcoming;/);
  assert.match(g, /pinNote: oneBox/);
  assert.match(g, /pinBelow: oneBox/);
  assert.match(g, /\(g\.noReply \?\? \[\]\)\.filter\(\(m\) => !g\.host \|\| m\.id !== g\.host\.id\)/);
  assert.match(g, /'The club is reading'/);
  assert.match(talk, /'Pin it for the group'/);
  assert.match(talk, /kind: 'note', body: d\.body/);
  assert.match(wall, /pinBelow \? null : composer/);
  assert.match(css, /\.club-plain \.before-steps > li:only-child::before \{\s*content: none;/);
});
