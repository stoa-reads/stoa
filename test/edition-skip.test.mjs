// R3-32: young-readers editions listed in
// data/catalog/edition-skip.tsv leave Editions, the buy edition and ISBN search, matched by edition key or ISBN-13.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readEditionSkip, withoutSkipped } from '../scripts/catalog.mjs';
import { build } from '../scripts/books.mjs';

const skip = { keys: new Set(['ol:OL2M']), isbns: new Set(['9780000000033', '9780000000040']) };
const w = { id: 'x', ids: { isbn13: ['9780000000019', '9780000000026', '9780000000033', '9780000000040'] }, editions: [
  { key: 'ol:OL1M', isbn13: ['9780000000019'] },
  { key: 'ol:OL2M', isbn13: ['9780000000026'] },
  { key: 'ol:OL3M', isbn13: ['9780000000033'] },
] };

test('withoutSkipped: drops by key and by ISBN-13, from editions and the work\'s ISBNs; leaves the record unchanged', () => {
  const got = withoutSkipped(w, skip);
  assert.deepEqual(got.editions.map((e) => e.key), ['ol:OL1M']);
  assert.deepEqual(got.ids.isbn13, ['9780000000019']);
  assert.equal(w.editions.length, 3, 'the catalog record is not changed');
  assert.equal(withoutSkipped({ id: 'y', editions: [{ key: 'ol:OL9M', isbn13: ['1'] }] }, skip).editions.length, 1);
});

test('a listed edition goes even when it is the work’s only one (Vibe, BOTM-VIBE)', () => {
  const only = { id: 'z', editions: [{ key: 'ol:OL2M', isbn13: ['9780000000026'] }], ids: { isbn13: ['9780000000026'] } };
  const out = withoutSkipped(only, skip);
  assert.deepEqual(out.editions, []);
  assert.deepEqual(out.ids.isbn13, []);
  assert.equal(only.editions.length, 1, 'the catalog record is not changed');
});

test('readEditionSkip reads the file: header, comments, ";"-joined ISBNs', () => {
  const s = readEditionSkip();
  const text = fs.readFileSync(new URL('../data/catalog/edition-skip.tsv', import.meta.url), 'utf8');
  assert.match(text, /^edition\tisbn13\twork\treason\tsource_url$/m);
  if (text.includes('ol:OL27144856M')) {
    assert.ok(s.keys.has('ol:OL27144856M'));
    assert.ok(s.isbns.has('9780385743181') && s.isbns.has('9780375990991'));
  }
});

test('no built page or search file carries a listed edition', () => {
  const s = readEditionSkip();
  if (!s.isbns.size) return;
  const { files } = build(undefined, undefined, undefined, { gallery: true, readingRoom: true });
  for (const [f, body] of Object.entries(files)) {
    if (typeof body !== 'string') continue;
    for (const i of s.isbns) assert.ok(!body.includes(i), `${f} still carries ${i}`);
  }
});

test('R3-52: a children\'s-imprint edition never shows on an adult book unless cleared', async () => {
  const { CHILDRENS_IMPRINT } = await import('../scripts/catalog.mjs');
  for (const p of ["Random House Children's Books", 'Random House Children’s Books', 'Penguin Young Readers', 'Juvenile Press', 'Kids Can Press']) assert.match(p, CHILDRENS_IMPRINT, p);
  for (const p of ['Penguin', 'Knopf', 'Kidder Press']) assert.doesNotMatch(p, CHILDRENS_IMPRINT, p);
  const none = { keys: new Set(), isbns: new Set() };
  const w = { id: 'a', editions: [{ key: 'ol:OL1M', publisher: 'Knopf', isbn13: ['9780000000019'] }, { key: 'ol:OL2M', publisher: "Random House Children's Books", isbn13: ['9781847920000'] }] };
  assert.deepEqual(withoutSkipped(w, none, none).editions.map((e) => e.key), ['ol:OL1M']);
  assert.deepEqual(withoutSkipped(w, none, { keys: new Set(), isbns: new Set(['9781847920000']) }).editions.length, 2, 'cleared by ISBN');
  assert.deepEqual(withoutSkipped(w, none, { keys: new Set(['ol:OL2M']), isbns: new Set() }).editions.length, 2, 'cleared by key');
});
