import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// UX-023: the Painted Wall is only the club's finished books; notes pinned for a gathering or book
// are "Notes for the table".
test('pinned notes are called Notes for the gathering', () => {
  const wall = read('wall.js');
  assert.match(wall, /'Notes for the gathering',/);
  assert.match(wall, /'Pin your note'/);
  assert.doesNotMatch(wall, /labels\(\)\.wall|on the wall|to the wall|off the wall/);
  assert.match(read('gatherings.js'), /'Leave a note for the gathering'/);
  assert.match(read('help.js'), /pin a note under Notes for the gathering/);
});

test('the Shelf names the finished books with the club’s own label (Read together by default)', () => {
  assert.match(read('talk.js'), /h\('h2', \{\}, labels\(\)\.wall,/);
});
