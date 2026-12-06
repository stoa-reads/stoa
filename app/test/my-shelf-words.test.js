// Juno (personal sweep): the private book page and the club shelf call the reader's shelf by its name, My Shelf,
// through myShelf(), so nothing still says "your books" where the shelf is meant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('remove, add and the not-found page name My Shelf', () => {
  const reading = read('reading.js');
  assert.match(reading, /`Remove from \$\{myShelf\(\)\}`/);
  assert.match(reading, /`Take \$\{book\.title\} off \$\{myShelf\(\)\}\? What you wrote about it goes too\.`/);
  assert.match(reading, /`Not on \$\{myShelf\(\)\}`/);
  assert.match(reading, /openSheet\(\s+`Add to \$\{myShelf\(\)\}`/);
  // S6: a club book's status control (status-control.js) took the club shelf's Add; its Remove names My Shelf too.
  assert.match(read('status-control.js'), /`Remove from \$\{myShelf\(\)\}`/);
  for (const f of ['reading.js', 'shelf.js', 'status-control.js']) {
    const strings = read(f).replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(strings, /['`][^'`]*\byour books\b[^'`]*['`]/i, f);
  }
});
