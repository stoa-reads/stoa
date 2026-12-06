import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const talk = readFileSync(new URL('../public/talk.js', import.meta.url), 'utf8');
const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');

// UX-040: a past read has three places to write; each says what it's for, and the Shelf glosses the Painted Wall.
test('each place to write on a book says what it is for', () => {
  assert.match(talk, /'Your rating and what you thought of the book\.'/);
  assert.match(shelf, /'Questions and ideas for the club, kept with this book\. Missed the night\? Add yours\.'/);
  assert.match(shelf, /intro: 'Conversation, quotes and replies, any time\.'/);
});

test('the Shelf says what the Painted Wall is', () => {
  assert.match(talk, /'Every book the club has finished, with everyone’s reviews\.'/);
});
