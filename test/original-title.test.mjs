// WS-56 (Atlas + Juno, 02:06 Nov 9): a non-English original title shows only on its book page, as an "Original title"
// row in its own language, and is a search alias; every card and row keeps the English title.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allBooks, makeIndex, search } from '../site/search.js';
import { GALLERY_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');
const works = readFileSync(new URL('../data/catalog/works.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((w) => w.original_title);

test('Voltaire: "Original title" row in French on the book page, English title everywhere else', { skip: GALLERY_ONLY }, () => {
  assert.ok(works.some((w) => w.id === 'lettres-philosophiques-voltaire'));
  const page = read('book/lettres-philosophiques-voltaire/index.html');
  assert.match(page, /<dt>Original title<\/dt><dd><span lang="fr">Lettres philosophiques<\/span><\/dd>/);
  assert.match(page, /<h1[^>]*>Letters on the English/);
});

test('the original title finds the book in search', () => {
  const books = allBooks((p) => JSON.parse(read(p.replace(/^\//, ''))));
  const ix = makeIndex(books);
  for (const w of works) {
    const hits = search(ix, w.original_title).map((b) => b.id);
    assert.ok(hits.slice(0, 3).includes(w.id), `${w.original_title}: ${hits.slice(0, 3)}`);
  }
});
