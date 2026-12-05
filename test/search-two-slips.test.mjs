// Rhea's search round (Y06): "kahnamen" finds Kahneman. Two slips are read only into an author's surname of seven
// letters or more that starts as typed; never into a title or topic word ("ken horton").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allBooks, makeIndex, search } from '../site/search.js';
import { editsWithin } from '../site/search-core.js';

const ix = makeIndex(allBooks((p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'))));
const titles = (q) => search(ix, q).map((b) => `${b.title} | ${[].concat(b.authors || []).join(', ')}`);

test('editsWithin: added, dropped, changed or swapped letters, up to max', () => {
  assert.ok(editsWithin('kahnamen', 'kahneman', 2));
  assert.ok(!editsWithin('kahnamen', 'kahneman', 1));
  assert.ok(editsWithin('sapeins', 'sapiens', 1));
  assert.ok(!editsWithin('abcdefgh', 'abxyzfgh', 2));
});

test('"kahnamen" finds Kahneman; a two-slip word never turns into a title or topic word', () => {
  assert.ok(titles('kahnamen').some((t) => /Kahneman/.test(t)), titles('kahnamen').slice(0, 3).join(' / '));
  assert.ok(titles('thinking kahnamen').some((t) => /Kahneman/.test(t)));
  // A title word two slips away is not read that way (only one slip is): "medtatoins" is not "meditations".
  assert.ok(!titles('medtatoins').some((t) => /Meditations/.test(t)));
});
