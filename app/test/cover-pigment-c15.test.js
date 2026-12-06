// Audit C15 (Juno, Nov 23): on stoareads.com a typeset cover is the same colour on club Home (cover.js) as on the
// club Shelf (shelf v3): both take the book's pigment, and the CSS keeps shelf v3's list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PIGMENTS, pigment } from '../public/library/shelf3/layout.js';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const cover = readFileSync(new URL('../public/cover.js', import.meta.url), 'utf8');

test('the cover CSS holds shelf v3’s pigments in order, on stoareads.com club pages only', () => {
  const got = [...css.matchAll(/\.club-plain \.cover-blank\[data-p='(\d+)'\] \{\n {2}--cloth: (#[0-9a-f]{6});/g)].map((m) => [
    Number(m[1]),
    m[2],
  ]);
  assert.deepEqual(
    got,
    PIGMENTS.map((c, i) => [i, c]),
  );
});

test('cover.js picks the pigment the way shelf v3 does', () => {
  const m = cover.match(/const pig = \(id\) => (.+);\n/);
  assert.ok(m, 'pig is defined');
  const pig = new Function('id', `return ${m[1]}`);
  for (const id of ['a1', 'XyZ0987', 'eNVKEZthUY', 'b-42']) assert.equal(PIGMENTS[pig(id)], pigment(id), id);
  assert.match(cover, /'data-p': book\.id \? pig\(book\.id\) : null/);
});
