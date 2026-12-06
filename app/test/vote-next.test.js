import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
const gatherings = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');

// UX-034: a vote's results say where the winner went and offer the next step.
test('closed vote results point to the next book and, for organizers, planning a gathering', () => {
  assert.match(shelf, /is now the next book on the \$\{labels\(\)\.shelf\}/);
  assert.match(shelf, /href: `\/gatherings\/new\?book=\$\{winner\.id\}`/);
  assert.match(shelf, /'Plan a gathering for it'/);
  assert.match(shelf, /organizer\s*\?\s*h\(\s*'a',\s*\{ href: `\/gatherings\/new\?book=/);
});

test('the new-gathering form picks the book named in ?book=', () => {
  assert.match(gatherings, /get\('book'\)/);
  assert.match(gatherings, /candidates\.find\(\(b\) => b\.id === asked\)/);
});
