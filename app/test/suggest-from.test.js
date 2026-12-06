// Suggest a book from anywhere (the owner 20:04 UTC Nov 24; Juno's spec 20:08 UTC Nov 24): the suggest page offers your own
// shelf first, then Stoa's books, then Open Library's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shelfChoices, fromShelf, fromStoa, titleKey, SHELF_MAX, notTheBook, NOT_THE_BOOK } from '../public/suggest-from.js';

const src = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('From your shelf: Next up, then Reading now, then Read, at most 12, without the club’s own books', () => {
  const b = (id, shelf, title = `Book ${id}`) => ({ id, shelf, title, authors: ['A'] });
  const list = shelfChoices(
    [
      b('r1', 'read'),
      b('n1', 'reading'),
      b('w1', 'want'),
      b('w2', 'want', 'Seeing Like a State'),
      b('d1', 'dnf'),
      b('w3', 'want'),
    ],
    new Set([titleKey('Seeing like a state ')]),
  );
  assert.deepEqual(
    list.map((x) => x.id),
    ['w1', 'w3', 'n1', 'r1'],
  );
  const many = Array.from({ length: 30 }, (_, i) => b(`w${i}`, 'want'));
  assert.equal(shelfChoices(many).length, SHELF_MAX);
  assert.equal(SHELF_MAX, 12);
});

test('a book from your shelf goes as its own details only, never its rating, note or shelf', () => {
  const sent = fromShelf({
    id: 'x',
    title: 'Deep Work',
    authors: ['Cal Newport'],
    year: 2016,
    isbn: '9781455586691',
    coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
    openLibraryKey: '/works/OL1W',
    cover: '/api/covers/mine/x?v=1',
    rating: 5,
    note: 'private',
    shelf: 'read',
    finishedOn: '2026-01-01',
  });
  assert.deepEqual(Object.keys(sent).sort(), ['authors', 'cover', 'coverUrl', 'isbn', 'openLibraryKey', 'title', 'year']);
  // The page drops `cover` (drawn only) before it posts.
  assert.match(src('shelf.js'), /const \{ cover: _drawn, \.\.\.send \} = picked;/);
});

test('a Stoa pick goes by its pick id, any other catalog book by its details', () => {
  assert.deepEqual(
    fromStoa({ id: 'meditations', shelf: 'philosophy', title: 'Meditations', authors: ['Marcus Aurelius'], year: 180 }),
    {
      pickId: 'meditations',
      title: 'Meditations',
      authors: ['Marcus Aurelius'],
      year: 180,
      coverUrl: undefined,
    },
  );
  assert.ok(!('pickId' in fromStoa({ id: 'w1', catalog: true, title: 'X', authors: [] })));
});

test('the page: your shelf, then one search (On Stoa, then Not on Stoa yet), then Add it by hand; back to the Shelf lit', () => {
  const shelf = src('shelf.js');
  assert.match(shelf, /fromShelf = await yourShelfRail\(\(book\) => select\(book\), onClubShelf\);/);
  assert.match(shelf, /\{ stoa: true, onClubShelf \}/);
  assert.match(shelf, /stoa \? 'Add it by hand' : 'Can’t find it\? Add it by hand'/);
  assert.match(shelf, /navigate\(`\/shelf\?new=\$\{encodeURIComponent\(book\.id\)\}`\)/);
  const js = src('suggest-from.js');
  assert.match(js, /'On Stoa'/);
  assert.match(js, /'sf-group-h sf-quiet' \}, 'Not on Stoa yet'/);
  assert.match(js, /'From your shelf'/);
  const css = src('styles.css');
  assert.match(css, /\.sf-card\[aria-pressed='true'\] \.cover \{\s*box-shadow:\s*0 0 0 2px var\(--color-primary\)/);
  assert.match(css, /\.sf-result \{\s*min-height: 2\.75rem;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.sf-new \{\s*transition: none;/);
});

test('My Shelf’s sheet asks the same routes as .com, and only loads them when asked', () => {
  const reading = src('reading.js');
  assert.match(reading, /clubSuggest: clubsVia\(me\)/);
  assert.match(reading, /import\('\.\/suggest-from\.js'\)/);
  const js = src('suggest-from.js');
  assert.match(js, /`\/api\/me\/suggest\/where\?title=/);
  assert.match(
    js,
    /book: \{\s*title: book\.title,\s*authors: book\.authors,\s*isbn: book\.isbn,\s*coverUrl: book\.coverUrl,\s*openLibraryKey: book\.openLibraryKey,?\s*\}/,
  );
});

test('Not on Stoa yet leaves out summaries, study guides and workbooks, in any case (Juno, #721)', () => {
  for (const t of [
    'Summary of Never Split the Difference',
    'SUMMARY: Atomic Habits',
    'Summary : Never Split the Difference',
    'Workbook on Never Split the Difference',
    'Review of Never Split the Difference',
    'Summary and Analysis of Thinking, Fast and Slow',
    'A Macat Analysis of Daniel Kahneman’s Thinking, Fast and Slow',
    'Thinking, Fast and Slow ... in 30 Minutes',
    'Companion Workbook : Atomic Habits',
    'Coaching Workbook for Atomic Habits',
    'Atomic Habits Journal for Daily Practice',
    'Habit Tracker for Atomic Habits',
    'Resumen de Sapiens',
    'Study Guide for Sapiens',
    'Workbook for Deep Work',
    'Analysis of The Prince',
    'SparkNotes 1984',
    'Key Takeaways from Grit',
    'Book Summary - Zero to One',
  ])
    assert.ok(notTheBook(t), t);
  for (const t of [
    'Never Split the Difference',
    'The Summary Judgment',
    'Analysis',
    'Workbooks of the Mind',
    'Thinking, Fast and Slow',
    'The Bullet Journal Method',
    'Sapiens',
    'Journal of a Soul',
    'Summary Judgments',
    'Twenty-Something',
  ])
    assert.ok(!notTheBook(t), t);
  // Vera on #712: journals on the headline search, and a summary or workbook after the real title.
  for (const t of [
    'Atomic Habits Journal',
    'Atomic Habits Daily Journal',
    'Atomic Habits: Summary',
    'Atomic Habits (Summary)',
    'Atomic Habits | Summary',
    'Atomic Habits: Workbook',
  ])
    assert.ok(notTheBook(t), t);
  assert.ok(NOT_THE_BOOK.every((p) => p === p.toLowerCase()));
  const src = readFileSync(new URL('../public/suggest-from.js', import.meta.url), 'utf8');
  assert.match(src, /!notTheBook\(r\.title\)/);
});
