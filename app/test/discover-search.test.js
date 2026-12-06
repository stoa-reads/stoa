// Discover's search (WS-13): the site's search core, sort and filters, vendored unchanged with its index
// (scripts/search-data.js). The app draws them; these check the data and how a result becomes a pick row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBundle, MODULES } from '../scripts/search-data.js';
import { booksFrom, makeIndex } from '../public/search/search-core.js';
import { asRow, results } from '../public/discover-search.js';
import { CATALOG_ROWS } from '../src/catalog-data.js';

const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const bundle = parseBundle(file('public/search/books.json'));
const { core } = bundle;
const books = bundle.chunks.flatMap((rows, c) => booksFrom(core, rows, c * core.chunk));
const data = { core, books, ix: makeIndex(books) };
const state = (s) => ({ q: '', sort: 'match', subjects: [], published: '', ...s });

test('the vendored search files are pure: no page, network or storage', () => {
  for (const f of MODULES) {
    const code = file(`public/search/${f}`).replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    for (const banned of ['document', 'window', 'fetch(', 'location', 'localStorage', 'navigator'])
      assert.ok(!code.includes(banned), `${f} uses ${banned}`);
  }
});

test('every book Discover can find is one the app can save (data/CATALOG.json)', () => {
  const ids = new Set(CATALOG_ROWS.map((r) => r[0]));
  const missing = books.filter((b) => !ids.has(b.id)).map((b) => b.id);
  assert.deepEqual(missing.slice(0, 5), [], `${missing.length} books missing from the catalog`);
});

test('a search finds books, and the filters and sort narrow and order them', () => {
  const rome = results(data, state({ q: 'rome' }));
  assert.ok(rome.length >= 5, String(rome.length));
  const hist = results(data, state({ q: 'rome', subjects: ['history'] }));
  assert.ok(hist.length > 0 && hist.length <= rome.length);
  assert.ok(hist.every((b) => b.subjects.includes('history')));
  const since = results(data, state({ subjects: ['history'], published: '2000', sort: 'new' }));
  assert.ok(since.length > 0);
  const month = (b) => (/^\d{4}-\d{2}/.test(b.pub || '') ? b.pub.slice(0, 7) : `${b.year}-12`);
  assert.ok(
    since.every((b, i) => i === 0 || month(b) <= month(since[i - 1])),
    'newest first',
  );
  assert.equal(results(data, state({ q: 'zzqxvw' })).length, 0);
});

test('a result becomes a pick row: picks keep their shelf, others are catalog works; never a number', () => {
  const pick = books.find((b) => b.pick);
  const row = asRow(pick, core, (id) => (id === pick.id ? 'history' : null));
  assert.ok(row.shelf === 'history' && !row.catalog, 'a pick takes its shelf from the app’s own lists');
  assert.equal(asRow(pick, core).catalog, true, 'a site-only pick is a catalog work');
  const work = books.find((b) => !b.pick);
  const w = asRow(work, core);
  assert.equal(w.catalog, true);
  assert.ok(Array.isArray(w.authors) && w.authors.length > 0);
  if (core.rank) {
    const ranked = books.find((b) => core.rank[b.i] && core.basis?.[b.i]);
    assert.equal(asRow(ranked, core).standing, core.basis[ranked.i], 'a ranked book shows its proof, with no label');
    assert.equal(
      asRow(
        books.find((b) => !core.rank[b.i]),
        core,
      ).standing,
      '',
      'a book with no ranking shows nothing',
    );
    // The banned labels never come back (UX-AUDIT-2026-11-11 D2), and no rank number is shown.
    for (const b of books) assert.doesNotMatch(asRow(b, core).standing, /Ranked on|Not yet ranked|#\d|\brank(ed)? \d/i);
  }
});

test('the service worker keeps the search files for offline use', () => {
  const sw = file('public/sw.js');
  for (const f of ['/discover-search.js', '/search/search-core.js', '/search/refine.js', '/search/index-rows.js'])
    assert.ok(sw.includes(`'${f}'`), f);
});

test('Not here? The Amazon search for your own words carries only k, i and the tag (WS-28)', async () => {
  const { amazonQueryUrl } = await import('../public/amazon-search.js');
  assert.equal(
    amazonQueryUrl('  Rome   and the sea ', 'stoareads-20'),
    'https://www.amazon.com/s?k=Rome+and+the+sea&i=stripbooks&tag=stoareads-20',
  );
  assert.equal(amazonQueryUrl('   ', 'stoareads-20'), null);
  assert.equal(amazonQueryUrl(''), null);
  // Words that look like parameters stay inside k.
  const odd = new URL(amazonQueryUrl('a&tag=theirs-20?x=1', 'stoareads-20'));
  assert.deepEqual([...odd.searchParams.keys()], ['k', 'i', 'tag']);
  assert.equal(odd.searchParams.get('k'), 'a&tag=theirs-20?x=1');
  assert.equal(odd.searchParams.get('tag'), 'stoareads-20');
  assert.equal(new URL(amazonQueryUrl('x'.repeat(300), 't-20')).searchParams.get('k').length, 200);
  assert.equal(amazonQueryUrl('Rome'), 'https://www.amazon.com/s?k=Rome&i=stripbooks');
});
