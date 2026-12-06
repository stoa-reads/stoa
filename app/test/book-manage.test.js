import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('the book page keeps organizer tools in one "Manage this book" fold', () => {
  const shelf = read('shelf.js');
  assert.match(shelf, /'Manage this book'/);
  assert.match(shelf, /class: 'manage-book'/);
  // The Amazon editor and the nominator editor are only placed inside the fold.
  assert.equal(shelf.match(/[^n] amazonEditor\(book, navigate\)/g).length, 1);
  assert.equal(shelf.match(/\? nominatorEditor\(book, members, me, navigate\)/g).length, 1);
  assert.match(shelf, /'Remove from the shelf'/);
});

test('removing someone else’s review sits in a per-review menu, not under every review', () => {
  const talk = read('talk.js');
  assert.match(talk, /function reviewMenu/);
  assert.match(talk, /'Remove review'/);
  assert.match(talk, /'aria-label': `More for \$\{r\.member\.name\}’s review`/);
  assert.doesNotMatch(talk, /onClick: \(\) => onRemove\(r\) \}, 'Remove'\)/);
});

test('a vote closing this year leaves the year out, and keeps it for next year', async () => {
  const { closesText } = await import('../public/times.js');
  const now = Date.parse('2026-11-02T12:00:00Z');
  assert.doesNotMatch(closesText(Date.parse('2026-11-05T21:28:00Z'), now), /2026/);
  assert.match(closesText(Date.parse('2027-01-05T21:28:00Z'), now), /2027/);
});

test('the vote page uses closesText, and Delete on your review is a full tap target', () => {
  assert.match(read('shelf.js'), /closesText\(vote\.closesAt\)/);
  assert.match(
    read('talk.js'),
    /class: 'link-button tap',\s+onclick: async \(\) => \{\s+if \(!confirm\('Delete your review\?'\)\)/,
  );
});
