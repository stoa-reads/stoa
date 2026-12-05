// strongMatches (site/search-core.js): which search results answer the query's distinctive words (Juno 16:19 UTC Nov 15).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeIndex, search, strongMatches } from '../site/search-core.js';

const ix = makeIndex([
  { title: 'A Short History of Byzantium', authors: 'J. Norwich', subjectWords: ['history'] },
  { title: 'The History of Warfare', authors: 'J. Keegan', subjectWords: ['history'] },
  { title: 'Uncommon Grounds', subtitle: 'The History of Coffee', authors: 'M. Pendergrast', subjectWords: ['history'] },
  { title: 'The Beginnings of Western Science', authors: 'D. Lindberg', subjectWords: ['history', 'science'] },
  { title: 'Deep Work', authors: 'C. Newport', why: 'a classic on coffee-free focus' },
]);
const strong = (q) => { const r = search(ix, q); return [...strongMatches(ix, r)].map((i) => ix.books[i].title); };

test('general history books are not a strong match for "the history of salt"', () => {
  assert.ok(search(ix, 'the history of salt').length > 0, 'search still lists history books');
  assert.deepEqual(strong('the history of salt'), []);
});

test('the book on the distinctive word is the strong match', () => {
  assert.deepEqual(strong('the history of coffee'), ['Uncommon Grounds']);
});

test('a query of only subject words counts its subject matches', () => {
  assert.ok(strong('history of science').includes('The Beginnings of Western Science'));
});

test('a why-line match alone is not strong', () => {
  assert.deepEqual(strong('coffee free focus').filter((t) => t === 'Deep Work'), []);
});

test('an author match is strong', () => {
  assert.deepEqual(strong('keegan'), ['The History of Warfare']);
});

test('empty and missing results give an empty set', () => {
  assert.equal(strongMatches(ix, search(ix, 'zorbing')).size, 0);
  assert.equal(strongMatches(ix, undefined).size, 0);
});

// Vera B's P3 notes on #619 (GATE-619-95c228b).
const ix2 = makeIndex([
  { title: 'The Ascent of Money', authors: 'N. Ferguson', subjectWords: ['history', 'money'] },
  { title: 'The Box', authors: 'M. Levinson', subjectWords: ['history', 'money'] },
  { title: 'A Little History of Science', authors: 'W. Bynum', subjectWords: ['history', 'science'] },
  { title: 'Who We Are and How We Got Here', authors: 'D. Reich', subjectWords: ['history', 'science'] },
  { title: 'Atomic Habits', authors: 'J. Clear', subjectWords: ['habits'] },
  { title: 'The Power of Habit', authors: 'C. Duhigg', subjectWords: ['habits'] },
]);
ix2.subjectTerms = new Set(['history', 'science', 'money']);
const strong2 = (q) => { const r = search(ix2, q); return [...strongMatches(ix2, r)].map((i) => ix2.books[i].title); };

test('with no distinctive word, the rarest word must be in what the book is about, not only its subject', () => {
  assert.deepEqual(strong2('a history of money'), ['The Ascent of Money']);
  assert.deepEqual(strong2('history of science'), ['A Little History of Science']);
});

test('"books like X" leaves out X itself', () => {
  assert.ok(!strong2('books like atomic habits').includes('Atomic Habits'));
  assert.deepEqual(strong2('books like the power of habit'), [], 'a shared title word is no likeness');
  assert.ok(strong2('atomic habits').includes('Atomic Habits'), 'without "like" the book is still its own match');
});

test('one subject word alone counts that subject\'s books', () => {
  const ix3 = makeIndex([{ title: 'A Guide to the Good Life', authors: 'W. Irvine', subjectWords: ['stoicism'] }]);
  ix3.subjectTerms = new Set(['stoicism']);
  assert.deepEqual([...strongMatches(ix3, search(ix3, 'stoicism'))].map((i) => ix3.books[i].title), ['A Guide to the Good Life']);
});
