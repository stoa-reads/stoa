// Year in review (Nov 29): when it shows, what it counts, and that a rating only reaches the image when chosen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewYear, yearReview, reviewLines, goalLine, andList } from '../shared/library/year-review.js';

test('the window: all of December for this year, January 1 to 15 for last year, else none', () => {
  assert.equal(reviewYear(new Date(2026, 11, 1)), 2026);
  assert.equal(reviewYear(new Date(2026, 11, 31, 23)), 2026);
  assert.equal(reviewYear(new Date(2027, 0, 15, 22)), 2026);
  assert.equal(reviewYear(new Date(2027, 0, 16)), null);
  assert.equal(reviewYear(new Date(2026, 10, 30)), null);
});

const books = [
  { title: 'Zero to One: Notes on Startups', authors: ['Peter Thiel'], shelf: 'read', finishedOn: '2026-02-01', rating: 4.5, g: 'Business' },
  { title: 'Inspired', authors: ['Marty Cagan'], shelf: 'read', finishedOn: '2026-09-01', rating: 4.5, g: 'Business' },
  { title: 'SPQR', authors: ['Mary Beard'], shelf: 'read', finishedOn: '2026-05-01', rating: 3, g: 'History' },
  { title: 'Old', authors: ['A'], shelf: 'read', finishedOn: '2025-12-30', rating: 5, g: 'History' },
  { title: 'Want', authors: ['B'], shelf: 'want', g: 'Business' },
  { title: 'No genre', authors: ['C'], shelf: 'read', finishedOn: '2026', g: null },
];
const subjectOf = (b) => b.g;

test('counts the year’s Read books only, top genres by count, top-rated with ties to the later finish', () => {
  const r = yearReview({ books, goals: [{ year: 2026, target: 3 }], year: 2026, subjectOf });
  assert.equal(r.count, 4);
  assert.deepEqual(r.genres, [['Business', 2], ['History', 1]]);
  assert.equal(r.top.title, 'Inspired');
  assert.deepEqual(r.goal, { target: 3, met: true });
  assert.equal(goalLine(r), 'Goal of 3 met.');
  assert.equal(goalLine({ ...r, count: 2, goal: { target: 12, met: false } }), '2 of a 12-book goal.');
  assert.equal(yearReview({ books, goals: [], year: 2026, subjectOf }).goal, null);
});

test('the top-rated read reaches the shared lines only when chosen', () => {
  const r = yearReview({ books, goals: [], year: 2026, subjectOf });
  assert.equal(reviewLines(r).top, '');
  assert.equal(reviewLines(r, { withTop: true }).top, 'Inspired');
  assert.equal(reviewLines(r).genres, 'Mostly Business and History');
  assert.equal(reviewLines(r).count, '4 books');
});

test('no ratings means no top-rated read', () => {
  const r = yearReview({ books: books.map(({ rating, ...b }) => b), goals: [], year: 2026, subjectOf });
  assert.equal(r.top, null);
  assert.equal(reviewLines(r, { withTop: true }).top, '');
});

test('andList', () => {
  assert.equal(andList([]), '');
  assert.equal(andList(['A']), 'A');
  assert.equal(andList(['A', 'B', 'C']), 'A, B and C');
});

test('the share sheet starts with the rating off, and nothing is sent anywhere', () => {
  const src = readFileSync(new URL('../shared/library/year-review.js', import.meta.url), 'utf8');
  assert.match(src, /let withTop = false;/);
  assert.doesNotMatch(src, /fetch\(/);
  assert.equal(readFileSync(new URL('../site/library/year-review.js', import.meta.url), 'utf8'), src);
});

test('public wording: the image and its option never name a rating; at most two genres', async () => {
  const src = readFileSync(new URL('../shared/library/year-review.js', import.meta.url), 'utf8');
  const { genreLine } = await import('../shared/library/year-review.js');
  assert.match(src, /'Book of my year'/);
  assert.match(src, /'Include my book of the year'/);
  assert.doesNotMatch(src, /'My top-rated read'|Include my top-rated/);
  assert.equal(genreLine(['Business', 'Economics', 'History']), 'Mostly Business and Economics');
  assert.equal(genreLine(['Business', 'Design and the arts']), 'Mostly Business, plus Design and the arts');
  assert.equal(genreLine(['History']), 'Mostly History');
  assert.equal(genreLine([]), '');
});
