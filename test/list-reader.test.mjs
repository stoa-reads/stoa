// List pages for a signed-in reader (SPEC-LIST-PAGES phase 2): shelved books last on a like page (§2.2), and the
// reader's own loved books with a list in Discover's If you liked (§3). Only the member's own data, never stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lovedOf, likedFor, shelvedLast, titleRef, LATE } from '../site/list-reader.js';
import { GALLERY_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const bookKey = (b) => `${String(b.title).toLowerCase()}\n${JSON.stringify(b.authors || [])}`; // site.js's

test('shelved books go last, each group in the list’s own order', () => {
  assert.deepEqual(shelvedLast(['a', 'b', 'c', 'd'], new Set(['a', 'c'])), ['b', 'd', 'a', 'c']);
  assert.deepEqual(shelvedLast(['a', 'b'], new Set()), ['a', 'b']);
});

test('titleRef is the app’s: slug of the title (120), "|", slug of the first author (80)', () => {
  assert.equal(titleRef('The Scout Mindset', ['Julia Galef', 'Someone Else']), 't:the-scout-mindset|julia-galef');
  assert.equal(titleRef('Thinking, Fast and Slow', ['Daniel Kahneman']), 't:thinking-fast-and-slow|daniel-kahneman');
  assert.equal(titleRef('Café Society: Ünïcode', ['José Ortega']), 't:cafe-society-unicode|jose-ortega');
  assert.equal(titleRef('x'.repeat(200), ['y'.repeat(100)]), `t:${'x'.repeat(120)}|${'y'.repeat(80)}`);
  assert.equal(titleRef('', '["Ann Lee"]'), 't:untitled|ann-lee');
});

test('loved is a favorite, a rating of 4.5 or more, or a "like" tap; newest first', () => {
  const books = [
    { title: 'A', authors: ['X'], rating: 4, updatedAt: '2026-01-03' },
    { title: 'B', authors: ['X'], rating: 4.5, updatedAt: '2026-01-01' },
    { title: 'C', authors: ['X'], favourite: true, rating: null, updatedAt: '2026-01-02' },
    { title: 'D', authors: ['X'], rating: null },
  ];
  const opinions = [
    { book: 't:e|x', opinion: 'like', updatedAt: '2026-01-01' },
    { book: 't:f|x', opinion: 'dislike' },
    { book: 'w:g', opinion: 'like' },
  ];
  const got = lovedOf(books, opinions, bookKey);
  assert.deepEqual(got.keys, ['c\n["X"]', 'b\n["X"]']);
  assert.deepEqual(got.refs, ['t:e|x']);
});

test('If you liked takes the reader’s loved books that have a list, then the build’s links; none: the build’s stay', () => {
  const rows = [
    ['b1', 'B', ['X']],
    ['e1', 'E', ['X']],
    ['n1', 'N', ['X']], // loved but no list: never linked
  ];
  const listed = new Set(['b1', 'e1', 'd1', 'd2', 'd3']);
  const defaults = [{ id: 'd1' }, { id: 'e1' }, { id: 'd2' }];
  const got = likedFor({ keys: ['n\n["X"]', 'b\n["X"]'], refs: ['t:e|x'] }, rows, listed, defaults, bookKey);
  assert.deepEqual(got.map((b) => b.id), ['b1', 'e1', 'd1']);
  assert.equal(likedFor({ keys: ['n\n["X"]'], refs: [] }, rows, listed, defaults, bookKey), null);
  assert.ok(LATE <= 1200, 'a list never moves after the CSS has shown it');
});

test('a like page’s picks and Discover’s links wait hidden in place for a signed-in reader, at most 1.2 s', { skip: GALLERY_ONLY }, () => {
  assert.match(read('site/css/reading-room.css'), /:root\[data-signed-in\] :is\(\.lp-order,\.lp-liked\):not\(\.lp-ready\)\{visibility:hidden;animation:lp-show 0s 1\.2s forwards\}/);
  assert.match(read('site/like/1491/index.html'), /<h2 class="vh">Books to read next<\/h2>\n\s*<ol class="rank lp-list lp-order" role="list">/);
  const site = read('site/site.js');
  assert.match(site, /if \(signedIn\(\) && document\.querySelector\('\.lp-order, \.lp-liked'\)\)\n\s*import\('\.\/list-reader\.js'\)/); // signed in, where a list is
  assert.match(site, /initListReader\(\{ signedIn, myBooks, bookFor, bookKey, allBooks \}\)/); // app-books.json once
  assert.doesNotMatch(site, /from '\.\/list-reader\.js'/);
});
