// Google Books jackets (Theo's exact-ISBN batches, Vera-checked): stored as { source: "google", id },
// rendered only from a URL rebuilt from the volume id, credited, and allowed by the CSP host alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validCover, coverOf, gbCoverUrl, creditFor, COVER_CREDIT } from '../scripts/covers.mjs';
import { parsePickCovers, coverUrl } from '../scripts/catalog.mjs';
import { coverToken } from '../scripts/index.mjs';
import { coverSrc } from '../site/search.js';

const G = { source: 'google', id: '313TEAAAQBAJ', zoom: 3 };
const G1 = { source: 'google', id: 'vS-S0QEACAAJ' };

test('a google cover is a volume id and its checked zoom, nothing else', () => {
  assert.equal(validCover(G), true);
  assert.equal(validCover(G1), true);
  assert.equal(validCover({ ...G, zoom: 4 }), false);
  assert.equal(validCover({ ...G, zoom: '3' }), false);
  assert.equal(validCover({ source: 'google', id: 'vS-S0QEACAAJ' }), true);
  for (const bad of [
    { source: 'google', id: 'bad id!' },
    { source: 'google', id: '123' },
    { source: 'google', id: 12345678 },
    { source: 'google', id: '313TEAAAQBAJ', url: 'https://evil.example/x.jpg' },
    { source: 'googlebooks', id: '313TEAAAQBAJ' },
    { source: 'openlibrary', id: 0 },
    null,
  ])
    assert.equal(validCover(bad), false, JSON.stringify(bad));
  assert.equal(validCover({ source: 'openlibrary', id: 8848108 }), true);
});

test('the image URL is rebuilt from the volume id, never above the zoom Vera checked', () => {
  const base = (id, z) => `https://books.google.com/books/content?id=${id}&printsec=frontcover&img=1&zoom=${z}`;
  assert.equal(coverOf(G), base('313TEAAAQBAJ', 2));
  assert.equal(coverOf(G, 'hero'), base('313TEAAAQBAJ', 3));
  assert.equal(coverOf(G, 'S'), base('313TEAAAQBAJ', 1));
  assert.equal(coverOf({ ...G, zoom: 2 }, 'hero'), base('313TEAAAQBAJ', 2));
  // No zoom recorded: only zoom 1, the size Google always has a real jacket for.
  assert.equal(coverOf(G1), base('vS-S0QEACAAJ', 1));
  assert.equal(coverOf(G1, 'hero'), base('vS-S0QEACAAJ', 1));
  assert.equal(coverUrl({ cover: G }), base('313TEAAAQBAJ', 2));
  assert.equal(gbCoverUrl('x"><script>'), '');
  // Open Library is unchanged, including on the hero.
  assert.equal(coverOf({ source: 'openlibrary', id: 7 }, 'hero'), 'https://covers.openlibrary.org/b/id/7-M.jpg?default=false');
});

test('the search index carries g:<id>, and search.js turns only that shape into a Google URL', () => {
  assert.equal(coverToken(G), 'g2:313TEAAAQBAJ');
  assert.equal(coverToken(G1), 'g1:vS-S0QEACAAJ');
  assert.equal(coverToken({ source: 'openlibrary', id: 42 }), '42');
  assert.equal(coverToken({ source: 'google', id: 'no good' }), '');
  assert.equal(coverSrc('g2:313TEAAAQBAJ'), coverOf(G));
  assert.equal(coverSrc('g1:vS-S0QEACAAJ'), coverOf(G1));
  for (const bad of ['g:313TEAAAQBAJ', 'g3:313TEAAAQBAJ', 'g2:x', 'g2:313TEAAAQBAJ&zoom=9']) assert.equal(coverSrc(bad), '', bad);
});

test('pick-covers.tsv takes google rows with a volume id and an optional checked zoom', () => {
  const tsv = [
    'pick_id\tisbn13\tisbn_source\tcover_source\tcover_id\tzoom',
    'a-pick\t9781250066350\thttps://example.org\tgoogle\t313TEAAAQBAJ\t3',
    'b-pick\t9781250066350\thttps://example.org\tgoogle\tbad id\t3',
    'c-pick\t9781101912379\thttps://example.org\topenlibrary\t8848108\t',
    'd-pick\t9781250066350\thttps://example.org\tgoogle\tvS-S0QEACAAJ\t',
    'e-pick\t9781250066350\thttps://example.org\tgoogle\tvS-S0QEACAAJ\t9',
  ].join('\n');
  assert.deepEqual(parsePickCovers(tsv), { 'a-pick': G, 'c-pick': { source: 'openlibrary', id: 8848108 }, 'd-pick': G1 });
});

test('the credit names exactly the sources a page shows', () => {
  const ol = 'https://covers.openlibrary.org/b/id/1-M.jpg?default=false';
  assert.equal(creditFor([ol]), COVER_CREDIT);
  assert.match(creditFor([coverOf(G)]), /^<p class="cover-credit">Covers from <a href="https:\/\/books\.google\.com">Google Books<\/a>\.<\/p>$/);
  assert.match(creditFor([ol, coverOf(G)]), /Open Library<\/a> and <a href="https:\/\/books\.google\.com">Google Books/);
  assert.equal(creditFor([]), '');
});

test('a zoom-1 jacket is capped at 150px in the hero, and untouched at tile size (Juno, #184)', async () => {
  const { coverHtml } = await import('../scripts/gallery.mjs');
  const z1 = coverOf({ source: 'google', id: 'vS-S0QEACAAJ' }, 'hero');
  // The box carries the size (and the subject tone, DIRECTION §4); the jacket inside it keeps its own width.
  assert.match(coverHtml({ src: z1, title: 'T', width: 260 }), /class="cov cv-box cov-sm cvt-[a-z]+"[^]*<img class="cv"[^>]*width="150" height="225"/);
  assert.match(coverHtml({ src: z1, title: 'T' }), /class="cov cv-box cvt-[a-z]+"[^]*<img class="cv"[^>]*width="184" height="276"/);
  assert.doesNotMatch(coverHtml({ src: coverOf(G, 'hero'), title: 'T', width: 260 }), /cov-sm/);
});
