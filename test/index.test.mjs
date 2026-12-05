// Catalog scale (catalog/SCALE.md, catalog/SEARCH-SHARDS.md): the small data files are in sync, and
// nothing the site ships outgrows its budget when the catalog grows. test/shards.test.mjs checks the
// word shards rank exactly like the full index, today and at twice batch 1's size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
const json = (p) => JSON.parse(readFileSync(join(fileURLToPath(new URL('../site', import.meta.url)), p), 'utf8'));
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { build, FIELDS, ALL_FIELDS, CHUNK, shardedIndex, writeIndex, compact, readTopicTags, trustCore } from '../scripts/index.mjs';
import { trustAt } from '../site/search-core.js';
import { withIsbns, rank, allBooks, makeIndex, search, shardIndex, shardsFor, idKey, booksById, fresh } from '../site/search.js';
import { decodeRow, slugOf } from '../site/index-rows.js';
import { scopeFrom } from '../site/ask-scope.js';

const site = fileURLToPath(new URL('../site', import.meta.url));
const read = (p) => readFileSync(join(site, p), 'utf8');
const KB = 1024;

test('scope.json and search-index.json match books.json (run node scripts/index.mjs)', () => {
  // The build date is the only thing allowed to differ from a fresh build.
  const built = JSON.parse(read('search-index.json')).built;
  assert.match(built, /^\d{4}-\d{2}-\d{2}$/);
  for (const [name, text] of Object.entries(build(undefined, built))) assert.equal(read(name), text, name);
});

test('Ask reads the same scope from scope.json as from books.json', () => {
  const a = scopeFrom(JSON.parse(read('scope.json')));
  const b = scopeFrom(JSON.parse(read('books.json')));
  assert.deepEqual([...a.topics], [...b.topics]);
  assert.deepEqual([...a.books], [...b.books]);
  assert.match(read('ask-scope.js'), /fetch\('\/scope\.json'\)/);
});

test('the search index has one row per book, every path is a built page, and every file fits its budget', () => {
  const core = JSON.parse(read('search-index.json'));
  assert.equal(core.v, 3);
  assert.deepEqual(core.fields, ALL_FIELDS);
  const all = allBooks(json);
  const ids = all.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length, 'one row per book, and no two rows decode to the same id');
  assert.equal(core.count, ids.length);
  assert.equal(core.dates.length, core.count, 'a date per row');
  assert.equal(core.subj.length, core.count, 'subjects per row');
  assert.equal(core.rows.length, core.picks, 'the core carries every pick, and only picks');
  assert.ok(all.slice(0, core.picks).every((b) => b.pick === 1) && all.slice(core.picks).every((b) => b.pick === 0), 'picks are rows 0 .. picks-1');
  for (const f of all) {
    for (const s of f.subjects) assert.ok(core.subjects[s]?.label, `${f.id}: unknown subject ${s}`);
    statSync(join(site, f.path.slice(1), 'index.html'));
    assert.match(f.year, /^(-?\d{1,4})?$/, f.id);
    assert.match(f.pub, /^(\d{4}-\d{2})?$/, f.id);
    assert.ok(f.pick === 0 || f.pick === 1, f.id);
    assert.ok(Number.isInteger(f.pages) && f.pages >= 0, f.id);
    assert.ok(Array.isArray(f.alt) && Array.isArray(f.tags) && f.tags.length <= 6, f.id);
  }
  for (const [id, s] of Object.entries(core.subjects)) assert.equal(s.n, all.filter((b) => b.subjects.includes(id)).length, `${id}: its count`);
  // Exactly the shard and chunk files the core names: none missing, none stale.
  assert.deepEqual(readdirSync(join(site, 'search/w')).sort(), core.keys.map((k) => `${k}.json`).sort());
  assert.deepEqual(readdirSync(join(site, 'search/r')).sort(), Array.from({ length: Math.ceil(core.count / core.chunk) }, (_, i) => `${i}.json`).sort());
  assert.ok(!readdirSync(site).some((f) => /^search-(more-\d+|details)\.json$/.test(f)), 'no v2 files left');
  // Every row's id is in its id file, pointing at that row; and no id file is stale.
  const idFiles = readdirSync(join(site, 'search/id'));
  assert.deepEqual(idFiles.sort(), [...new Set(ids.map(idKey))].map((k) => `${k}.json`).sort());
  const byId = Object.assign({}, ...idFiles.map((f) => JSON.parse(read(`search/id/${f}`)).id));
  assert.equal(Object.keys(byId).length, ids.length);
  ids.forEach((id, i) => assert.equal(byId[id], i, id));
  // Budgets (Forge, v3): the core is the only fetch on focus; shards and chunks come per query.
  const budget = (f, kb) => {
    const gz = gzipSync(read(f)).length;
    assert.ok(gz <= kb * KB, `${f} is ${(gz / KB).toFixed(1)} KB gzipped; budget ${kb} KB (catalog/SEARCH-SHARDS.md)`);
  };
  // 160, not 150 (Forge, Nov 23 2026): first-publication dates plus intake growth; back to 150 once trust is deduplicated against basis.
  budget('search-index.json', 150);
  for (const k of core.keys) budget(`search/w/${k}.json`, 50);
  for (const f of readdirSync(join(site, 'search/r'))) budget(`search/r/${f}`, 50);
  for (const f of idFiles) budget(`search/id/${f}`, 50);
});

test('compact rows read back exactly: an id is left out only when slugOf gives it back, a path only when it is /book/<id>', () => {
  const o = { id: 'the-gene-mukherjee', title: 'The Gene: An Intimate History', authors: 'Siddhartha Mukherjee, Ann Other', year: '2016', subjects: ['science'], path: '/book/the-gene-mukherjee', pick: 0, why: '' };
  assert.equal(slugOf(o.title, o.authors), 'gene-mukherjee');
  const kept = compact(o);
  assert.equal(kept[0], 'the-gene-mukherjee', 'an id slugOf does not give back is kept');
  assert.equal(decodeRow(FIELDS, kept).path, '/book/the-gene-mukherjee', 'its path is worked out from the kept id');
  const derived = compact({ ...o, id: 'gene-mukherjee', path: '/book/gene-mukherjee' });
  assert.equal(derived[0], '');
  assert.equal(derived.length, FIELDS.indexOf('subjects') + 1, 'trailing empty fields are cut');
  assert.deepEqual(decodeRow(FIELDS, derived), { ...o, id: 'gene-mukherjee', path: '/book/gene-mukherjee' });
  assert.equal(slugOf('Über die Freiheit', 'José Ortega y Gasset'), 'uber-die-freiheit-gasset', 'accents fold the way Ledger folds them');
});

test('row order: picks first, then catalog works with something to show, then dated ones newest first, then A to Z; chunks hold every row in order', () => {
  const books = { topics: [{ id: 'history', label: 'History', books: [{ id: 'spqr', title: 'SPQR', author: 'Mary Beard', year: 2015 }] }] };
  const fp = (year, level = 'work') => ({ year, date: String(year), approx: false, source: 'x', level });
  const w = (id, first_published, more = {}) => ({ id, title: id, authors: [{ name: 'A Writer' }], first_published, subjects: { home: 'history', also: [] }, ...more });
  const works = [
    w('zebra-old', fp(1950)),
    w('apple-undated', fp(2001, 'edition')),
    w('recognised', fp(1900), { recognition: [{ prize: 'x', year: 1901, source: 'y' }] }),
    w('new-one', fp(2026)),
    ...Array.from({ length: 100 }, (_, i) => w(`filler-${String(i).padStart(3, '0')}`, fp(1800, 'edition'))),
    w('zz-last-of-all', fp(1700, 'edition')),
  ];
  const files = shardedIndex(books, '2026-11-03', works);
  const order = allBooks((f) => files[f]).map((b) => b.id);
  assert.deepEqual(order.slice(0, 5), ['spqr', 'recognised', 'new-one', 'zebra-old', 'apple-undated']);
  assert.equal(order.at(-1), 'zz-last-of-all');
  assert.equal(Object.keys(files).filter((f) => f.startsWith('search/r/')).length, Math.ceil(order.length / CHUNK));
  // The last row is found from its words' shards alone, and its row comes from the last chunk.
  const core = files['search-index.json'];
  const shards = shardsFor(core, 'zz last of all').map((k) => files[`search/w/${k}.json`]);
  const [hit] = search(shardIndex(core, shards), 'zz last of all');
  assert.equal(hit.i, order.length - 1);
  assert.equal(allBooks((f) => files[f])[hit.i].id, 'zz-last-of-all');
});

test('a heavy two-letter shard splits into three-letter ones, and queries still find every word', () => {
  const books = { topics: [{ id: 'history', label: 'History', books: [] }] };
  const fp = { year: 2000, date: '2000', approx: false, source: 'x', level: 'work' };
  const works = Array.from({ length: 300 }, (_, i) => ({ id: `w${i}`, title: `${['stone', 'storm', 'story'][i % 3]} number ${i}`, authors: [{ name: 'A Writer' }], first_published: fp, subjects: { home: 'history', also: [] } }));
  const files = shardedIndex(books, '2026-11-03', works, { splitCap: 400 });
  const core = files['search-index.json'];
  assert.ok(core.splits.includes('st'), core.splits.join(','));
  assert.ok(core.keys.includes('sto') && !core.keys.includes('st'));
  const read = (k) => files[`search/w/${k}.json`];
  const all = allBooks((f) => files[f]);
  for (const q of ['storm', 'story number 7', 'stone 12', 'stor']) {
    const want = search(makeIndex(all), q).map((b) => b.id);
    const got = search(shardIndex(core, shardsFor(core, q).map(read)), q).map((b) => all[b.i].id);
    assert.deepEqual(got, want, q);
  }
});

test('a rebuild deletes shard, chunk and v2 files it no longer writes, and nothing else', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stoa-index-'));
  try {
    mkdirSync(join(dir, 'search/w'), { recursive: true });
    mkdirSync(join(dir, 'search/r'), { recursive: true });
    mkdirSync(join(dir, 'search/id'), { recursive: true });
    const stale = ['search-details.json', 'search-more-1.json', 'search/w/zz.json', 'search/r/999.json', 'search/id/zz.json'];
    const kept = ['books.json', 'search/w/README.txt', 'search.js'];
    for (const f of [...stale, ...kept]) writeFileSync(join(dir, f), '{}');
    // No catalog works here, so no topic tags either: the shipped file tags catalog books this small index doesn't hold.
    const files = build(JSON.parse(read('books.json')), '2026-11-03', [], undefined, undefined, new Map());
    const gone = writeIndex(dir, files);
    assert.deepEqual(gone.sort(), stale.sort());
    for (const f of stale) assert.ok(!existsSync(join(dir, f)), `${f} was left behind`);
    for (const f of kept) assert.ok(existsSync(join(dir, f)), `${f} was deleted`);
    for (const f of Object.keys(files)) assert.ok(existsSync(join(dir, f)), `${f} was not written`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a page never says "no match" before the files for its query are in, and says so when one fails', () => {
  const js = read('search.js');
  // The answer waits for every shard (or ISBN file) the query needs, then the rows it shows.
  assert.match(js, /const urls = n \? \[isbnUrl\(n\)\] : \(plain \? shardsFor\(c, q\) : orderShards\(c, q\)\)\.map\(shardUrl\);\n  const parts = await Promise\.allSettled\(urls\.map\(\(u\) => read\(u\)\)\);/);
  assert.match(js, /shown = await rowsFor\(c, found\.slice\(0, max\), read\);/);
  // A failed fetch shows what was found and says some may be missing (Sage, #97); "no match" only
  // when nothing failed.
  assert.match(js, /const MISSING = 'Couldn’t load every book just now\. Results may be missing some\. Try again\.';/);
  assert.match(js, /else if \(failed && !shown\.length\) say\(MISSING\);\n    else if \(!found\.length && found\.before\) noneFiltered\(found\.before, q\);\n    else if \(!found\.length\) fillNone\(none, ix\.books, q, ix, a\.closest\);/);
  assert.match(js, /status\.textContent = 'Searching…';/);
  // Zero results still offer the subjects and "describe what you're after" (Forge: the typo gap in a
  // word's first two letters is accepted while this holds).
  assert.match(js, /p\(link\(askHref\(q\), 'Or describe what you’re after →'\)\)/);
  assert.match(js, /near\.length \? p\('Try a subject: '\) : G \? null : p\(link\('\/books', 'Browse all subjects →'\)\)/);
  // Gallery /browse: with no near subject, the page's own Browse by subject list shows instead.
  assert.match(js, /if \(G && browse\) browse\.hidden = Boolean\(found\.length\) \|\| nearShelves\(ix\.books, q, 3, ix\)\.length > 0;/);
});

test('focus fetches only the core; shards, ISBN files and row chunks load per query', () => {
  const js = read('search.js');
  assert.match(js, /const loadCore = \(\) => get\('\/search-index\.json'\);/);
  assert.match(js, /input\.addEventListener\('focus', \(\) => ready\(\)\.catch\(\(\) => \{\}\), \{ once: true \}\);/);
  const ready = js.slice(js.indexOf('const ready = '), js.indexOf('\n', js.indexOf('const ready = ')));
  assert.doesNotMatch(ready.replace('loadCore()', ''), /get\(|fetch\(|load\(/, 'ready() loads the core and nothing else');
  assert.match(js, /const isbnUrl = \(n\) => `\/isbn\/\$\{n\.at\(-1\)\}\.json`;/);
  assert.equal(shardsFor({ splits: [], keys: ['97'] }, '9780000000017').length, 0, 'an ISBN query loads its ISBN file, no word shards');
  assert.deepEqual(shardsFor({ splits: ['st'], keys: ['sto', 'ro', 'em'] }, 'Roman stoic empire xq'), ['ro', 'sto', 'em'], 'only shards that exist');
});

test('ISBNs sit in ten lazy files by last digit: every key an ISBN-13 in its shard, every value a row', () => {
  const core = JSON.parse(read('search-index.json'));
  assert.ok(!core.fields.includes('isbn'), 'no ISBNs in the main file (Forge, #91)');
  for (const d of '0123456789') {
    const shard = JSON.parse(read(`isbn/${d}.json`));
    for (const [n, i] of Object.entries(shard.isbn)) {
      assert.match(n, /^97[89]\d{10}$/);
      assert.equal(n.at(-1), d, `${n} is in shard ${d}`);
      assert.ok(Number.isInteger(i) && i >= 0 && i < core.count, `${n} → ${i} is not a row`);
    }
    assert.ok(gzipSync(read(`isbn/${d}.json`)).length <= 150 * KB);
  }
});

test('no built HTML page is over 100 KB', () => {
  const big = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.html') && statSync(p).size > 100 * KB) big.push(`${p.slice(site.length)} ${(statSync(p).size / KB).toFixed(0)} KB`);
    }
  })(site);
  assert.deepEqual(big, [], 'paginate or move rows into a data file loaded on demand');
});

// Open Library serves a cover by redirecting covers.openlibrary.org → archive.org → ia<n>.us.archive.org,
// and CSP checks every hop, so all three hosts are needed or no cover loads (Vera, 3 Nov).
test('covers may load from Open Library, the Internet Archive hosts it redirects to, and Google Books, nothing else external', () => {
  const img = read('_headers').match(/img-src ([^;]+);/)[1].trim().split(/\s+/);
  assert.deepEqual(img, ["'self'", 'data:', 'https://covers.openlibrary.org', 'https://archive.org', 'https://*.us.archive.org', 'https://books.google.com']);
});

test("year and pub are the work's first publication, never an edition's: a 1962 work reissued in 2025 isn't recent", () => {
  const work = {
    id: 'silent-spring',
    title: 'Silent Spring',
    authors: [{ name: 'Rachel Carson' }],
    path: '/books/nature/silent-spring',
    pick: false,
    first_published: { year: 1962, date: '1962-09-27' },
    editions: [{ date: '2025-03-04', isbn13: '9780000000002' }],
  };
  const topics = { topics: [{ id: 'nature', label: 'Nature', books: [work] }] };
  const files = shardedIndex(topics, '2026-11-03');
  const [f] = allBooks((p) => files[p]);
  assert.equal(f.year, '1962');
  assert.equal(f.pub, '1962-09');
  assert.equal(f.pick, 0);
  assert.ok(!JSON.stringify(files).includes('2025'), 'no edition date reaches any file');
  // A pub that disagrees with the year is dropped rather than trusted.
  const odd = { topics: [{ id: 'n', label: 'N', books: [{ ...work, first_published: { year: 1962, date: '2025-01-01' } }] }] };
  const oddFiles = shardedIndex(odd);
  assert.equal(allBooks((p) => oddFiles[p])[0].pub, '');
});

test('/start?save= reads the book from the search index core, not the whole books.json', () => {
  const js = read('start.js');
  assert.match(js, /fetch\('\/search-index\.json'\)/);
  assert.match(js, /index\.rows\.map\(\(r\) => decodeRow\(index\.fields, r\)\)/);
  assert.doesNotMatch(js, /books\.json'\)/);
  for (const k of ['id', 'title', 'authors', 'year']) assert.ok(FIELDS.includes(k), k);
  // Only picks can be saved, and the core carries every pick's row.
  const core = JSON.parse(read('search-index.json'));
  const picks = new Set(JSON.parse(read('books.json')).topics.flatMap((t) => t.books.map((b) => b.id)));
  assert.deepEqual(new Set(core.rows.map((r) => decodeRow(core.fields, r).id)), picks);
});

test('catalog works get one search row each, at /book/<id>, with their subjects and first publication only', async () => {
  const books = JSON.parse(read('books.json'));
  const fp = (year, date, more = {}) => ({ year, date, approx: false, source: 'Open Library work', level: 'work', ...more });
  const works = [
    { id: 'cat-faith', title: 'A Quiet Faith', authors: [{ name: 'Ann Writer' }], first_published: fp(2026, '2026-09-01'), subjects: { home: 'religion', also: ['history'] }, ids: { isbn13: ['9780000000017'] }, editions: [{ date: '2026-09-01' }] },
    { id: 'cat-reprint', title: 'Old Roads', authors: [{ name: 'Bo Writer' }], first_published: fp(1962, '1962-05'), subjects: { home: 'travel', also: [] }, editions: [{ date: '2025-10-01' }] },
    { id: 'cat-edition', title: 'Edition Dated', authors: [{ name: 'Cy Writer' }], first_published: fp(2025, '2025-03', { level: 'edition' }), subjects: { home: 'society', also: [] } },
    { id: books.topics[0].books[0].id, title: 'Duplicate of a pick', authors: [], first_published: fp(2000, null), subjects: { home: 'history', also: [] } },
  ];
  const files = shardedIndex(books, '2026-11-03', works);
  const core = files['search-index.json'];
  const list = allBooks((f) => files[f]);
  const rows = Object.fromEntries(list.map((b) => [b.id, b]));
  assert.equal(core.count, new Set(books.topics.flatMap((t) => t.books.map((b) => b.id))).size + 3);
  assert.deepEqual(rows['cat-faith'].subjects, ['religion', 'history']);
  assert.equal(rows['cat-faith'].path, '/book/cat-faith');
  assert.equal(rows['cat-faith'].pick, 0);
  assert.equal(rows['cat-faith'].pub, '2026-09');
  assert.equal(rows['cat-reprint'].year, '1962', 'the work’s year, never an edition’s');
  assert.equal(rows['cat-edition'].year, '', 'an edition-level date is not shown as a first publication');
  assert.notEqual(rows[books.topics[0].books[0].id].title, 'Duplicate of a pick', 'a catalog line on a pick is not a second row');
  assert.deepEqual(core.subjects.religion, { label: 'Religion and belief', aliases: ['faith', 'belief', 'theology', 'spirituality'], n: 1 });
  assert.equal(rank(list, 'quiet faith')[0].id, 'cat-faith');
  assert.equal(rank(list, '9780000000017').length, 0, 'ISBNs are not in the rows');
  const at = list.findIndex((b) => b.id === 'cat-faith');
  assert.equal(files['isbn/7.json'].isbn['9780000000017'], at, 'in the file of its last digit, as its row');
  const viaIsbn = search(shardIndex(core, [], [files['isbn/7.json']]), '9780000000017');
  assert.equal(list[viaIsbn[0].i].id, 'cat-faith');
  assert.equal(rank(withIsbns(list, files['isbn/7.json']), '9780000000017')[0].id, 'cat-faith');
  assert.ok(rank(list, 'theology').some((b) => b.id === 'cat-faith'), 'a catalog subject alias finds its works');
});

test('"Show more" on /search: focus moves to the first new row, the count is announced, and the end says "Showing all N."', () => {
  const js = read('search.js');
  assert.match(js, /const from = keep \? list\.querySelectorAll\('\.find-item'\)\.length : 0;/);
  assert.match(js, /list\.querySelectorAll\('\.find-item'\)\[from\]\?\.querySelector\('a\.find-title'\)/);
  assert.match(js, /next\.focus\(\);/);
  assert.match(js, /more\.append\(isTotal\(found\.length\) \? 'Showing every book\.' : `Showing all \$\{found\.length\.toLocaleString\('en-US'\)\}\.`\);/);
  // No total book count at runtime either (Vera on #338): the whole catalog's number is never drawn.
  assert.match(js, /const isTotal = \(n\) => Boolean\(core\?\.count\) && n >= core\.count;/);
  assert.doesNotMatch(js, /Ranked so far: \$\{[^}]+\} of /);
  assert.match(['core', 'home', 'books', 'pages'].map((n) => read(`css/${n}.css`)).join('\n'), /@media \(max-width: 400px\) \{\n  \.find-more \{\n    flex-direction: column;/);
});

test('a shared list finds any work by id, picks and catalog works alike, from its id file and chunk only', async () => {
  const core = JSON.parse(read('search-index.json'));
  const all = allBooks(json);
  const want = [all[0].id, all[core.picks].id, all.at(-1).id, 'not-a-book-at-all'];
  const asked = [];
  const got = await booksById(core, want, async (p) => (asked.push(p), json(p.slice(1))));
  assert.deepEqual([...got.keys()], want.slice(0, 3));
  assert.equal(got.get(all.at(-1).id).title, all.at(-1).title);
  assert.ok(asked.every((p) => /^\/search\/(id\/[a-z0-9-]+|r\/\d+)\.json$/.test(p)), asked.join(' '));
});

test('every index file carries the build hash, and a page starts again when a file is from another build (Forge, #111)', () => {
  const core = JSON.parse(read('search-index.json'));
  assert.match(core.h, /^[0-9a-f]{12}$/);
  const dirs = ['search/w', 'search/r', 'search/id', 'isbn'];
  for (const d of dirs) for (const f of readdirSync(join(site, d))) assert.equal(JSON.parse(read(`${d}/${f}`)).h, core.h, `${d}/${f}`);
  assert.equal(fresh(core, { h: core.h, rows: [] }).rows.length, 0);
  assert.throws(() => fresh(core, { h: 'aaaaaaaaaaaa' }), (e) => e.stale === true);
  const js = read('search.js');
  // answerQuery throws a stale error for a shard or row file from another build; wire() renews and asks once more.
  assert.match(js, /if \(ok\.some\(\(f\) => f\.h !== c\.h\)\) throw stale\(retry\);/);
  assert.match(js, /if \(e\.stale && retry\) throw e;/);
  assert.match(js, /if \(!e\.stale\) throw e;\n\s+renew\(\);\n\s+return answer\(q, max, false\);/);
  // The same data always builds the same hash (CI rebuilds and diffs site/).
  const books = JSON.parse(read('books.json'));
  assert.equal(shardedIndex(books, '2026-11-03')['search-index.json'].h, shardedIndex(books, '2026-11-03')['search-index.json'].h);
});

test('book pages name sources for readers, never pipeline step names, and link Open Library work and edition records (Iris recon)', async () => {
  const { sourceLink } = await import('../scripts/books.mjs');
  assert.deepEqual(sourceLink({ source: 'openlibrary-dump', record: '/works/OL1W' }), { href: 'https://openlibrary.org/works/OL1W', name: 'Open Library' });
  assert.deepEqual(sourceLink({ source: 'openlibrary-dump', record: '/books/OL2M' }), { href: 'https://openlibrary.org/books/OL2M', name: 'Open Library edition' });
  assert.deepEqual(sourceLink({ source: 'title-fix', record: 'https://www.wikidata.org/wiki/Q1' }), { href: 'https://www.wikidata.org/wiki/Q1', name: 'Wikidata' });
  assert.deepEqual(sourceLink({ source: 'prize-page', record: 'https://www.nationalbook.org/a ; https://www.kirkusreviews.com/b' }), { href: 'https://www.nationalbook.org/a', name: 'National Book Foundation' });
  assert.deepEqual(sourceLink({ source: 'hand-intake', record: 'https://www.googleapis.com/books/v1/volumes/-HvVEQAAQBAJ' }), { href: 'https://books.google.com/books?id=-HvVEQAAQBAJ', name: 'Google Books' }, 'a Google Books API record links the reader page');
  assert.deepEqual(sourceLink({ source: 'author-fix', record: '' }), { href: null, name: 'Catalog record' });
  const { readdirSync } = await import('node:fs');
  const steps = /<li>(?:<a [^>]*>)?(openlibrary-dump|title-fix|author-fix|recognition_seeded|prize-page)\b/;
  const bad = readdirSync(new URL('../site/book/', import.meta.url)).filter((d) => steps.test(readFileSync(new URL(`../site/book/${d}/index.html`, import.meta.url), 'utf8')));
  assert.deepEqual(bad, []);
});

test('every linked source on a book page shows a mapped publisher name, never a bare host (Sage, #136)', async () => {
  const { readdirSync } = await import('node:fs');
  const raw = new Set();
  for (const d of readdirSync(new URL('../site/book/', import.meta.url))) {
    const html = readFileSync(new URL(`../site/book/${d}/index.html`, import.meta.url), 'utf8');
    const block = html.split('id="sources-title"')[1]?.split('</ul>')[0] || '';
    for (const [, name] of block.matchAll(/<a href="[^"]*">([^<]*)<span aria-hidden/g)) if (/\.[a-z]{2,}$/.test(name)) raw.add(name);
  }
  assert.deepEqual([...raw], [], 'add these hosts to HOST_NAMES in scripts/books.mjs');
});

test('the empty state is honest, offers the closest real books only when some exist, then subjects (Juno, UX pass)', () => {
  const js = read('search.js');
  assert.match(js, /G \? `No books match “\$\{q\}”\.` : `Nothing on Stoa matches “\$\{q\}”\.`/);
  assert.match(js, /'Stoa lists selected nonfiction, so some books aren’t on it\.'/);
  assert.match(js, /\.\.\.\(near3 \? \[nearTitle, near3\] : \[\]\),\n    \.\.\.\(subjects \? \[subjects\] : \[\]\),/, 'closest books before the subjects, only when there are some');
  assert.match(js, /if \(!n && !found\.length && !found\.before && !short\) \{/, 'never after a failed fetch, nor when filters hid every match');
  assert.match(js, /near = closestBooks\(ix, q, rr \? 6 : 3\);\n    if \(near\.length\) closest = await rowsFor\(c, near, read\)/, 'real rows from closestBooks');
  assert.match(js, /p\('Closest on Stoa:'\)/, 'one label for one book or three (Juno, #145)');
  assert.match(js, /if \(account\) account\.hidden = !found\.length;/, 'no account line when nothing matched (Juno, #145)');
});

test('search results never move what is in view: the search area holds a screen, the phone status two lines (Forge, CLS)', () => {
  const css = read('css/books.css');
  assert.match(css, /\[data-search\] \{\n  min-height: 100svh;\n\}/);
  assert.match(css, /\[data-search\] \.find-status:not\(\.sr-only\) \{\n    min-height: calc\(2em \* 1\.45\);/);
});

test('meaning texts: one per row in row order, under the build hash, by the engine recipe (A5)', () => {
  const books = { topics: [{ id: 'history', label: 'History', books: [] }] };
  const fp = { year: 2000, date: '2000', approx: false, source: 'x', level: 'work' };
  const works = ['rome', 'carthage'].map((id) => ({ id, title: id, authors: [{ name: 'A Writer' }], first_published: fp, subjects: { home: 'history', also: [] } }));
  const files = shardedIndex(books, '2026-11-08', works, { descriptions: new Map([['rome', 'The city and its empire.']]) });
  const m = files['search/meaning-text.json'];
  const core = files['search-index.json'];
  assert.equal(m.h, core.h);
  assert.equal(m.model, '@cf/baai/bge-small-en-v1.5');
  assert.equal(m.texts.length, core.count);
  const ids = allBooks((f) => files[f]).map((b) => b.id);
  assert.equal(m.texts[ids.indexOf('rome')], 'rome. History. The city and its empire.');
  assert.equal(m.texts[ids.indexOf('carthage')], 'carthage. History');
  // The real build: every row has a text, under the shipped index's hash.
  const real = JSON.parse(readFileSync(new URL('../site/search/meaning-text.json', import.meta.url), 'utf8'));
  const realCore = JSON.parse(readFileSync(new URL('../site/search-index.json', import.meta.url), 'utf8'));
  assert.equal(real.h, realCore.h);
  assert.equal(real.texts.length, realCore.count);
});

test('a topic tag makes a book findable by a word it never names (Nt3-1: mycology finds Entangled Life)', () => {
  const books = { topics: [{ id: 'nature', label: 'Nature', books: [{ id: 'entangled-life', title: 'Entangled Life', author: 'Merlin Sheldrake', year: '2020', why: 'Fungi, and how they quietly shape the world.' }] }] };
  const find = (files, q) => {
    const core = files['search-index.json'];
    const shards = shardsFor(core, q).map((k) => files[`search/w/${k}.json`]).filter(Boolean);
    return search(shardIndex(core, shards), q).map((h) => allBooks((f) => files[f])[h.i].id);
  };
  assert.deepEqual(find(shardedIndex(books, '2026-11-10'), 'mycology'), []);
  const tagged = shardedIndex(books, '2026-11-10', [], { topicTags: new Map([['entangled-life', ['mycology', 'fungi']]]) });
  assert.deepEqual(find(tagged, 'mycology'), ['entangled-life']);
  assert.deepEqual(allBooks((f) => tagged[f])[0].tags, ['mycology', 'fungi']);
  assert.throws(() => shardedIndex(books, '2026-11-10', [], { topicTags: new Map([['entangled-lyfe', ['mycology']]]) }), /entangled-lyfe is not a book/);
});

test('topic-tags.jsonl rows need an id, a source url, a checked date and 1 to 6 lowercase tags', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tags-'));
  const at = (rows) => {
    const p = join(dir, 'topic-tags.jsonl');
    writeFileSync(p, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    return p;
  };
  const ok = { id: 'entangled-life', tags: ['mycology', 'fungi'], url: 'https://en.wikipedia.org/wiki/Entangled_Life', checked: '2026-11-10' };
  assert.deepEqual([...readTopicTags(at([ok]))], [['entangled-life', ['mycology', 'fungi']]]);
  assert.equal(readTopicTags(join(dir, 'missing.jsonl')).size, 0);
  for (const bad of [{ ...ok, url: '' }, { ...ok, checked: 'today' }, { ...ok, tags: [] }, { ...ok, tags: ['Mycology'] }, { ...ok, tags: Array(7).fill('fungi') }])
    assert.throws(() => readTopicTags(at([bad])));
  assert.throws(() => readTopicTags(at([ok, ok])), /repeated/);
  rmSync(dir, { recursive: true });
  // The shipped file, if there is one, reads cleanly.
  readTopicTags();
});

test('the core keeps a trust line only where it differs from the basis line, and trustAt reads every line back', () => {
  const trust = { 0: 'Recommended by A', 1: 'Won the X Prize, 2004', 3: 'Recommended by C' };
  const basis = { 0: 'Recommended by A', 1: 'Won the X Prize 2004', 2: 'First published 2008, in 9 editions' };
  const c = { ...trustCore(trust, basis), basis };
  assert.deepEqual(c, { tb: 1, trust: { 1: 'Won the X Prize, 2004', 2: 0, 3: 'Recommended by C' }, basis });
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => trustAt(c, i)), ['Recommended by A', 'Won the X Prize, 2004', '', 'Recommended by C', '']);
  // An older core (no tb) holds every line itself: a basis line is never read as a trust line.
  assert.equal(trustAt({ trust: {}, basis }, 0), '');
  // The built core: deduplicated, and nothing in trust repeats its basis line.
  const core = json('search-index.json');
  assert.equal(core.tb, 1);
  for (const [i, t] of Object.entries(core.trust)) assert.notEqual(t, core.basis?.[i], `trust[${i}] repeats basis`);
  assert.match(read('search.js'), /trustAt\(c, /);
  assert.doesNotMatch(read('search.js'), /c\.trust\?\.\[/, 'search.js reads trust only through trustAt');
});
