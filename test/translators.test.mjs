// "Translated by" (Juno, Theo, 2026-11-09): the translator of the edition we list and sell shows on the book page only,
// directly under the byline in its style, never in the byline and never on tiles. Their old author page 301s.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readTranslators } from '../scripts/books.mjs';

const site = (p) => new URL(`../site/${p}`, import.meta.url);
const gallery = process.env.STOA_GALLERY !== '0';

test('translators.tsv: every row has a name and a source', () => {
  const t = readTranslators();
  assert.ok(t.size >= 2);
  for (const [key, r] of t) {
    assert.match(key, /^ol:OL\d+W$/);
    assert.ok(r.name && /^https:\/\//.test(r.source_url), key);
  }
});

test('the book page shows "Translated by" under the byline, and the byline drops the translator', { skip: !gallery }, () => {
  for (const [book, author, translator] of [
    ['republic-plato', 'Plato', 'Benjamin Jowett'],
    ['le-parfum-des-fleurs-la-nuit-slimani', 'Leïla Slimani', 'Sam Taylor'],
  ]) {
    const html = readFileSync(site(`book/${book}/index.html`), 'utf8');
    const by = html.match(/<p class="by">(.*?)<\/p>(<p class="by tl">Translated by ([^<]*)<\/p>)?(?:<p class="stg-l bk-g">.*?<\/p>)?<p class="subj-l">/); // the grade line, when on
    assert.ok(by, book);
    assert.ok(by[1].includes(`>${author}</a>`), book);
    assert.ok(!by[1].includes(translator), `${book}: translator not in the byline`);
    assert.equal(by[3], translator, book);
    assert.ok(!html.includes('<li class="card"') || !/<li class="card"[^]*?Translated by/.test(html), `${book}: never on tiles`);
  }
});

test('the translators\' author pages 301 to the author', { skip: !gallery }, () => {
  const r = readFileSync(site('_redirects'), 'utf8');
  assert.match(r, /^\/author\/benjamin-jowett \/author\/plato 301$/m);
  assert.match(r, /^\/author\/sam-taylor \/author\/leila-slimani 301$/m);
  assert.ok(!existsSync(site('author/benjamin-jowett/index.html')));
  assert.ok(!existsSync(site('author/sam-taylor/index.html')));
});

test('the translator line keeps the byline style with no gap', () => {
  const css = readFileSync(site('css/gallery.css'), 'utf8');
  assert.match(css, /\.bk \.by\.tl \{\s*margin-top: 0;\s*\}/);
});
