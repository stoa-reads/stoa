// Index v3 (catalog/SEARCH-SHARDS.md): a page ranks from the core plus the word shards of the words typed,
// and must answer exactly as the full index does, today and at twice batch 1's size (about 10.9k works),
// within Forge's budgets: core ≤ 150 KB gz, every shard and row chunk ≤ 50 KB gz, and no query fetching
// more than 150 KB gz in all (core, its shards, and the chunks for the 30 rows /search draws first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { allBooks, isbn13, makeIndex, search, shardIndex, shardsFor, slipShards, withShards } from '../site/search.js';
import { catalogWorks, shardedIndex } from '../scripts/index.mjs';
import { QUERIES, runQueries } from './queries.js';

const KB = 1024;
const SHOWN = 30; // PAGE_MAX in site/search.js: rows /search draws before "Show more"
const site = (p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'));
const EDGE = ['the power broker', 'how to', 'meditatons', 'medtiations', 'marcus aurelus', 'stoicsm', 'pschology', 'psychlogy', 'evxeritt', 'eocnomics', 'pschology eocnomics hsitory phliosophy', 'awlking suthon', 'stoic pschology', 'feynman', 'new history books', 'gen', 'war and peace', 'churchill', 'surely you', '1914', 'economics', 'biography', 'gulag', 'stoic'];
const ASKED = [...new Set([...QUERIES.filter((x) => !x.isbn).flatMap((x) => [x.q, x.same].filter(Boolean)), ...EDGE])];

/** What a page fetches and ranks for one query, from a reader over built files. */
function viaShards(read, q) {
  const core = read('search-index.json');
  const n = isbn13(q);
  const urls = n ? [`isbn/${n.at(-1)}.json`] : shardsFor(core, q).map((k) => `search/w/${k}.json`);
  let got = urls.map(read);
  if (!n) {
    // Then, as the page does, the shards a slip's right spelling may sit in (slipShards).
    const more = slipShards(core, shardIndex(core, got), q).map((k) => `search/w/${k}.json`);
    urls.push(...more);
    got = [...got, ...more.map(read)];
  }
  const found = search(n ? shardIndex(core, [], got) : shardIndex(core, got), q);
  const chunks = [...new Set(found.slice(0, SHOWN).map((b) => Math.floor(b.i / core.chunk)))].map((c) => `search/r/${c}.json`);
  return { found: found.map((b) => b.i), urls: ['search-index.json', ...urls, ...chunks] };
}

function check(read, label) {
  const books = allBooks(read);
  const at = new Map(books.map((b, i) => [b, i]));
  const ix = withShards(makeIndex(books), read('search-index.json'));
  const diffs = [];
  for (const q of ASKED) {
    const want = search(ix, q).map((b) => at.get(b));
    const { found } = viaShards(read, q);
    if (JSON.stringify(want) !== JSON.stringify(found)) diffs.push(`${label} "${q}": full ${want.length} [${want.slice(0, 5)}], shards ${found.length} [${found.slice(0, 5)}]`);
  }
  return { books, diffs };
}

test(`the shards answer exactly like the full index on today's catalog (${ASKED.length} queries)`, () => {
  const { diffs } = check(site, 'today');
  assert.deepEqual(diffs, []);
});

test('the recorded query set passes through the shards as it does on the full index', () => {
  const books = allBooks(site);
  const results = runQueries((q) => viaShards(site, q).found.map((i) => books[i]), books);
  const live = results.filter((r) => r.result !== null);
  const bad = results.filter((r) => r.must && r.result === false);
  assert.deepEqual(bad.map((r) => r.q), []);
  assert.ok(live.filter((r) => r.result).length / live.length >= 0.9);
});

test('an ISBN query reads one ISBN file and lands on its work', () => {
  const core = site('search-index.json');
  const d = [...'0123456789'].find((x) => Object.keys(site(`isbn/${x}.json`).isbn).length);
  const [n, row] = Object.entries(site(`isbn/${d}.json`).isbn)[0];
  const { found, urls } = viaShards(site, n);
  assert.equal(found[0], row);
  assert.deepEqual(urls.slice(0, 2), ['search-index.json', `isbn/${d}.json`]);
  assert.ok(row < core.count);
});

// Twice batch 1 (5,507 rows): today's works copied with a different last title word each time, so every
// common word's postings grow as a real catalog's would. Each copy gets its own first-published year, so
// the tier order scatters copies through the files instead of side by side (side by side, postings
// compress far better than a real catalog's would).
const SUFFIX = ['volume', 'revisited', 'reconsidered', 'again', 'anew', 'redux', 'second', 'third', 'later'];
const TARGET = 10900;
function synthetic() {
  const books = site('books.json');
  const works = catalogWorks(books);
  const picks = new Set(books.topics.flatMap((t) => t.books.map((b) => b.id)));
  const copies = Math.ceil((TARGET - picks.size) / works.length);
  const all = [];
  for (let c = 0; c < copies; c++) {
    for (const w of works) {
      if (!c) {
        all.push(w);
        continue;
      }
      const id = `${w.id}-c${c}`;
      let h = 0;
      for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      const year = 1800 + (h % 226);
      const first_published = { year, date: String(year), approx: false, source: 'synthetic', level: 'work' };
      all.push({ ...w, id, title: `${w.title} ${SUFFIX[c % SUFFIX.length]}`, first_published, ids: {}, editions: [] });
    }
  }
  // Cut to the target: whole copies overshoot it as the catalog grows (wide net W3a: 3 copies of 4.9k works is 14.7k).
  all.length = Math.min(all.length, TARGET - picks.size);
  const out = shardedIndex(books, '2026-11-03', all);
  const text = Object.fromEntries(Object.entries(out).map(([f, o]) => [f, JSON.stringify(o)]));
  return { read: (f) => out[f], gz: (f) => gzipSync(text[f]).length, names: Object.keys(out) };
}

test('at twice batch 1, every file fits its budget, every query fetches ≤ 150 KB gz, and results match the full index', () => {
  const { read, gz, names } = synthetic();
  const core = read('search-index.json');
  assert.ok(core.count >= TARGET, `${core.count} rows`);
  const over = (re, kb) => Object.keys(Object.fromEntries(core.keys.map((k) => [`search/w/${k}.json`, 1])))
    .concat(Array.from({ length: Math.ceil(core.count / core.chunk) }, (_, i) => `search/r/${i}.json`))
    .filter((f) => re.test(f) && gz(f) > kb * KB)
    .map((f) => `${f} ${(gz(f) / KB).toFixed(1)} KB`);
  assert.ok(gz('search-index.json') <= 150 * KB, `core ${(gz('search-index.json') / KB).toFixed(1)} KB`);
  assert.deepEqual(over(/^search\/w\//, 50), [], 'shards over 50 KB gz');
  assert.deepEqual(over(/^search\/r\//, 50), [], 'row chunks over 50 KB gz');
  assert.deepEqual(names.filter((f) => f.startsWith('search/id/') && gz(f) > 50 * KB), [], 'id files over 50 KB gz');
  let worst = ['', 0];
  for (const q of ASKED) {
    const total = viaShards(read, q).urls.reduce((a, f) => a + gz(f), 0);
    if (total > worst[1]) worst = [q, total];
  }
  assert.ok(worst[1] <= 150 * KB, `"${worst[0]}" fetches ${(worst[1] / KB).toFixed(1)} KB gz`);
  const { diffs } = check(read, '2×');
  assert.deepEqual(diffs, []);
});

test('a slip in the first letters is corrected through the shards, and lists what the right spelling does (Vera, #138)', () => {
  const books = allBooks(site);
  const at = new Map(books.map((b, i) => [b, i]));
  const ix = withShards(makeIndex(books), site('search-index.json'));
  for (const [typo, right] of [['pschology', 'psychology'], ['marcus aurelus', 'marcus aurelius'], ['eocnomics', 'economics'], ['sychology', 'psychology'], ['istory', 'history']]) {
    const want = search(ix, right).map((b) => at.get(b));
    assert.ok(want.length, right);
    const full = search(ix, typo);
    assert.equal(full.meant, right);
    assert.deepEqual(full.map((b) => at.get(b)), want, `${typo} lists what ${right} does`);
    assert.deepEqual(viaShards(site, typo).found, want, `${typo} through the shards`);
  }
  // A query whose words all match loads no extra shards.
  const core = site('search-index.json');
  const own = shardsFor(core, 'marcus aurelius').map((k) => site(`search/w/${k}.json`));
  assert.deepEqual(slipShards(core, shardIndex(core, own), 'marcus aurelius'), []);
  // Only the first two words with no match of their own get a slip, so a query of typos stays small,
  // and the page still answers with what matched (Sage, #138).
  const typos = 'pschology eocnomics hsitory phliosophy';
  const first = shardsFor(core, typos).map((k) => site(`search/w/${k}.json`));
  assert.ok(slipShards(core, shardIndex(core, first), typos).length <= 24);
  const capped = search(ix, typos);
  assert.ok(capped.length && capped.partial, 'answers with what the corrected words match');
  assert.ok(capped.meant);
  assert.deepEqual(viaShards(site, typos).found, capped.map((b) => at.get(b)));
});

test('a shelf book is found by its 6th edition ISBN (FSG Thinking, Fast and Slow; Juno DZ-R S4)', () => {
  assert.equal(site('isbn/7.json').isbn['9780374533557'] !== undefined, true, '9780374533557 is in isbn/7.json');
});
