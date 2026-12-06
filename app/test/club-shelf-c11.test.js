// Audit C11 (Juno, Nov 23): a club shelf with one or two books stands on a ledge sized to them, the vote club's
// override says what it does ("Pick the next book yourself"), and Rank our reads waits for the first finished book.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
const cs3 = readFileSync(new URL('../public/club-shelf3.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('one or two books get a shorter ledge, off the held door', () => {
  assert.match(cs3, /const few = all\.length <= 2 && !audit2Held\(\) \? `cs3-few cs3-few-\$\{all\.length\}` : '';/);
  assert.match(css, /\.cs3-few-1 \{\n {2}max-width: min\(100%, 22rem\);\n\}/);
  assert.match(css, /\.cs3-few-2 \{\n {2}max-width: min\(100%, 32rem\);\n\}/);
});

test('Rank our reads shows on shelf v3 only once the club has finished a book', () => {
  assert.match(shelf, /const canRank = books\.some\(\(b\) => b\.status === 'read'\);/);
  assert.match(
    shelf,
    /canRank \? h\('a', \{ href: '\/rankings', 'data-link': true, class: 'button secondary' \}, 'Rank our reads'\) : null,/,
  );
});
