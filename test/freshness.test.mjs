// AC J17 (web sprint): catalog updates reach every surface in one build, and the build says how fresh
// the catalog is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cat from '../scripts/catalog.mjs';

const { freshness, parseCatalog } = cat;
import { build as buildBooks, readOverlay } from '../scripts/books.mjs';
import { build as buildIndex } from '../scripts/index.mjs';
import { OLD_ONLY } from './mode.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const md = readFileSync(join(root, 'data/BOOKS.md'), 'utf8');
const qmd = readFileSync(join(root, 'data/QUESTIONS.md'), 'utf8');

test('freshness counts what the last run or a later fix added or changed, from the records alone', () => {
  const w = (id, first_ingested, last_changed) => ({ id, first_ingested, last_changed });
  const works = [w('a', '2026-11-01', '2026-11-01'), w('b', '2026-11-04', '2026-11-04'), w('c', '2026-11-01', '2026-11-05')];
  assert.deepEqual(freshness(works, { run: 'r1', today: '2026-11-04', finished: '2026-11-04T03:25:18Z' }), {
    v: 1, last_ingest: { run: 'r1', date: '2026-11-04', finished: '2026-11-04T03:25:18Z' }, last_change: '2026-11-05', works: 3, since: '2026-11-04', added: 1, changed: 1,
  });
  assert.equal(freshness(works, null).since, '2026-11-05', 'no run report: count from the newest change');
});

test('the built freshness file matches the catalog', () => {
  const f = JSON.parse(readFileSync(join(root, 'site/catalog-freshness.json'), 'utf8'));
  const { files } = buildBooks(md, qmd, readOverlay());
  assert.deepEqual(JSON.parse(files['site/catalog-freshness.json']), f, 'run npm run books');
  assert.match(f.last_ingest.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(f.works > 1000);
});

// A fixture work goes in through works.jsonl like any ingested work, and comes out of one build on
// its page, its subject listing, the Recent page, search and with a buy edition. Taking it out
// removes it from all of them.
test('a fixture work reaches every surface in one build, and leaves them all when removed', { skip: OLD_ONLY }, () => {
  const overlay = readOverlay();
  const lines = overlay.catalog.trim().split('\n');
  // A shelf work: from wide net W2 the first history line is search-only (shelf false), which no subject page lists.
  const base = JSON.parse(lines.find((l) => /"home":"history"/.test(l) && !/"pick":true/.test(l) && !/"shelf":false/.test(l)));
  const asOf = overlay.asOf;
  const fixture = {
    ...base,
    id: 'stoa-fixture-work-j17',
    key: 'ol:OL999999990W',
    title: 'Fixture Work for Catalog Freshness',
    subtitle: null,
    first_published: { year: Number(asOf.slice(0, 4)), date: asOf, approx: false, source: 'fixture', level: 'work' },
    editions: [{ key: 'ol:OL999999990M', isbn13: ['9780140449266'], publisher: 'Fixture Press', date: asOf, format: 'Paperback', pages: 300, cover_id: null, language: 'eng' }],
    hidden: undefined,
    pick: undefined,
  };
  const withFixture = { ...overlay, catalog: `${overlay.catalog}${JSON.stringify(fixture)}\n` };
  const { files, catalog } = buildBooks(md, qmd, withFixture);
  const w = catalog.works.find((x) => x.id === fixture.id);
  assert.ok(w, 'parsed');
  assert.ok(files[`site/book/${fixture.id}/index.html`], 'book page');
  assert.ok(Object.entries(files).some(([p, b]) => p.startsWith('site/books/history/') && b.includes(`/book/${fixture.id}`)), 'subject listing');
  assert.ok(files['site/books/new/index.html']?.includes(`/book/${fixture.id}`), 'Recent page');
  // The buy edition lands with Cooper's module (#153); once it's in, the fixture must get one too.
  if (cat.buyEdition) assert.equal(w.buy.isbn10, '0140449264', 'buy edition');
  assert.equal(JSON.parse(files['site/catalog-freshness.json']).works, catalog.works.length + Object.keys(catalog.picks).length);
  const books = JSON.parse(readFileSync(join(root, 'site/books.json'), 'utf8'));
  const index = buildIndex(books, asOf, catalog.works);
  assert.ok(Object.values(index).some((body) => body.includes(fixture.id)), 'search');

  const { files: without } = buildBooks(md, qmd, overlay);
  assert.ok(!Object.values(without).some((body) => body.includes(fixture.id)), 'gone from every page');
  const pickIds = new Set(books.topics.flatMap((t) => t.books.map((b) => b.id)));
  const index2 = buildIndex(books, asOf, parseCatalog(overlay.catalog, pickIds).works);
  assert.ok(!Object.values(index2).some((body) => body.includes(fixture.id)), 'gone from search');
});
