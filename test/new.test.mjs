// /books/new, its subject and year pages, and "New in <subject>" (PLAN row 4; spec §D), on
// catalog-shaped fixtures (ingest/SCHEMA.md). "New" is always the work's first publication.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newPages, newIn, isNew, worksOf, groupOf } from '../scripts/new.mjs';
import { pageNumbers, paging } from '../scripts/paging.mjs';
import { timeRow } from '../scripts/books.mjs';
import { within } from '../scripts/subjects.mjs';
import { OLD_ONLY } from './mode.mjs';

const head = ({ title, path }) => `<html><head><title>${title}</title>\n    <link rel="canonical" href="https://stoareads.com${path}" />\n  </head>`;
const parts = { head, header: '<body>', footer: '</body></html>', timeRow };
const asOf = '2026-11-03';

const topics = [
  { id: 'history', label: 'History', books: [{ id: 'spqr', title: 'SPQR', author: 'Mary Beard', year: 2015, why: 'Rome, told plainly.' }] },
  { id: 'science', label: 'Science', books: [{ id: 'fresh-pick', title: 'A Fresh Pick', author: 'P. Writer', year: 2026, why: 'Out this year.' }] },
];
let n = 0;
const work = (title, date, home = 'history', more = {}) => ({
  id: `w${++n}`,
  title,
  authors: [{ name: `Author ${n}` }],
  first_published: { year: Number(String(date).slice(0, 4)), date: String(date).length > 4 ? date : null },
  subjects: { home, also: [] },
  description: { text: `About ${title}. More words.`, source: 'Open Library', url: 'https://openlibrary.org/works/OL1W' },
  ...more,
});

test('a reprint is never new: only the work’s first publication counts', () => {
  const catalog = [work('Old Book, New Edition', '1962-05-01', 'history', { editions: [{ date: '2026-09-01', publisher: 'Reprint House' }] }), work('Really New', '2026-09-15')];
  const files = newPages(topics, { asOf, catalog, ...parts });
  const page = files['site/books/new/index.html'];
  assert.match(page, /Really New/);
  assert.doesNotMatch(page, /Old Book, New Edition/);
  assert.doesNotMatch(page, /Reprint House/);
  // A date that is only the earliest edition found isn't a first publication: never listed here.
  const ed = work('Earliest Edition Only', '2026-10-01');
  ed.first_published.level = 'edition';
  assert.doesNotMatch(Object.values(newPages(topics, { asOf, catalog: [ed, work('Lined', '2026-10-01')], ...parts })).join(''), /Earliest Edition Only/);
  // A known day later in the as-of month isn't out yet: not on the year page, not a subject's newest.
  const later = Object.values(newPages(topics, { asOf, catalog: [work('Later This Month', '2026-11-20'), work('Lined', '2026-10-01')], ...parts })).join('');
  assert.doesNotMatch(later, /Later This Month/);
});

test('month groups, newest first; new means the subject filter\'s "Last 12 months" (Iris\'s within)', () => {
  const catalog = [work('September Book', '2026-09-02'), work('Year Only', '2026'), work('October Book', '2026-10-20'), work('Last December', '2025-12-01'), work('Too Old', '2025-10-31'), work('This Month', '2026-11-01')];
  const files = newPages(topics, { asOf, catalog, ...parts });
  const page = files['site/books/new/index.html'];
  const heads = [...page.matchAll(/<h2 id="g-\d+">([^<]+)/g)].map((m) => m[1].trim());
  assert.deepEqual(heads, ['November 2026', 'October 2026', 'September 2026', 'December 2025']);
  // A known day counts by the day: out on 1 Nov is new on 3 Nov (Sage, #85; PLAN v2 AC 13).
  assert.match(page, /This Month/);
  // Month or year only: the whole month or year must lie inside the window, so a bare "2026" isn't.
  assert.doesNotMatch(page, /Too Old|Year Only|A Fresh Pick/);
  assert.match(page, /Updated 3 Nov 2026\. 4 books\./);
  const mOnly = newPages(topics, { asOf, catalog: [work('Month Only Now', '2026-11'), work('Lined', '2026-10-01')], ...parts })['site/books/new/index.html'];
  assert.doesNotMatch(mOnly, /Month Only Now/, 'a month-only date in the as-of month waits for the month to end');
  // The year page lists them all, a year-only work after the dated ones as "month not known".
  const year = files['site/books/new/2026/index.html'];
  assert.match(year, /October Book[\s\S]*September Book[\s\S]*2026, month not known[\s\S]*A Fresh Pick/);
});

test('an upcoming book shows only with a dated source, under Coming soon', () => {
  const catalog = [
    work('Due With Source', '2027-02-01', 'history', { due: { date: '2027-02-10', source: 'https://publisher.example/catalog' } }),
    work('Due No Source', '2027-03-01', 'history', { due: { date: '2027-03-10' } }),
    work('Future No Due', '2027-04-01'),
  ];
  catalog.push(
    work('Due Later This Month', '2026-11-10', 'history', { due: { date: '2026-11-10', source: 'https://publisher.example/nov' } }),
    work('Due And Out', '2026-11-01', 'history', { due: { date: '2026-11-01', source: 'https://publisher.example/out' } }),
  );
  const files = newPages(topics, { asOf, catalog, ...parts });
  const page = files['site/books/new/index.html'];
  assert.match(page, /<h2 id="g-coming">Coming soon<\/h2>[\s\S]*Due Later This Month[\s\S]*Due 10 Nov 2026|<h2 id="g-coming">Coming soon<\/h2>[\s\S]*Due Later This Month[\s\S]*Due Nov 2026/);
  assert.match(page, /<h2 id="g-coming">Coming soon<\/h2>[\s\S]*Due With Source[\s\S]*Due Feb 2027/);
  // Once its sourced date has passed, a due book is simply out, and new (Sage, #85).
  const before = page.slice(0, page.indexOf('g-coming'));
  assert.match(before, /Due And Out/);
  assert.doesNotMatch(page.slice(page.indexOf('g-coming')), /Due And Out/);
  assert.doesNotMatch(Object.values(files).join(''), /Due No Source|Future No Due/);
});

test('a work is listed under its home subject only', () => {
  const catalog = [work('History Home', '2026-08-01', 'history', { subjects: { home: 'history', also: ['science'] } })];
  const files = newPages(topics, { asOf, catalog, ...parts });
  assert.match(files['site/books/new/history/index.html'], /History Home/);
  assert.doesNotMatch(files['site/books/new/science/index.html'], /History Home/);
  assert.match(files['site/books/new/science/index.html'], /A Fresh Pick/);
});

test('a subject with nothing new keeps its page, says so, and shows its newest', () => {
  const files = newPages(topics, { asOf, catalog: [work('Quiet History', '2019-03-01'), work('New Science', '2026-10-01', 'science')], ...parts });
  const page = files['site/books/new/history/index.html'];
  assert.match(page, /Nothing on History was first published in the last 12 months\./);
  assert.doesNotMatch(page, /class="lede"/, 'no lede promising new books on a quiet page (Juno, #85)');
  assert.match(page, /The newest on our list[\s\S]*Quiet History[\s\S]*SPQR/);
  // The subject links above the list name only subjects with something new, plus this page's own.
  assert.match(files['site/books/new/index.html'], /href="\/books\/new\/science"/);
  assert.doesNotMatch(files['site/books/new/index.html'], /href="\/books\/new\/history"/);
});

test('year pages from 2000, a fixed floor; nothing dated after the as-of month', () => {
  const catalog = [work('Nineties', '1999-01-01'), work('Two Thousand', '2000-06-01'), work('Twenty Nineteen', '2019-03-01')];
  const files = newPages(topics, { asOf, catalog, ...parts });
  assert.ok(files['site/books/new/2000/index.html']);
  assert.ok(files['site/books/new/2019/index.html']);
  assert.ok(!files['site/books/new/1999/index.html']);
  assert.match(files['site/books/new/2015/index.html'], /SPQR/);
  assert.match(files['site/books/new/2019/index.html'], /← 2026[\s\S]*2015 →/);
});

test('25 rows a page, the page number in the title, and a month that carries over says so', () => {
  const catalog = Array.from({ length: 30 }, (_, i) => work(`October ${String(i).padStart(2, '0')}`, '2026-10-01'));
  const files = newPages(topics, { asOf, catalog, ...parts });
  const one = files['site/books/new/index.html'];
  const two = files['site/books/new/page/2/index.html'];
  assert.equal((one.match(/class="find-item/g) || []).length, 25);
  assert.match(two, /<title>New nonfiction \(page 2 of 2\)<\/title>/);
  assert.match(two, /Updated 3 Nov 2026\. 30 books, page 2 of 2\./);
  assert.match(two, /October 2026 <span class="new-cont">\(continued\)<\/span>/);
  assert.match(two, /<link rel="canonical" href="https:\/\/stoareads.com\/books\/new\/page\/2" \/>/);
  assert.match(one, /<a class="paging-next" href="\/books\/new\/page\/2" rel="next">/);
});

test('no as-of date (no catalog run yet): no pages, no New in block', () => {
  assert.deepEqual(newPages(topics, { asOf: null, catalog: [work('X', '2026-10-01')], ...parts }), {});
  assert.equal(newIn(topics[0], [work('Y', '2026-10-01'), work('Z', '2026-09-01')], null), '');
});

test('New in <subject>: two or more new works with a line, five at most, linking to the subject list', () => {
  const t = topics[0];
  assert.equal(newIn(t, [work('Only One', '2026-10-01')], asOf), '');
  const none = work('No Line', '2026-10-01');
  delete none.description;
  assert.equal(newIn(t, [work('Lined', '2026-10-01'), none], asOf), '', 'a work with nothing sourced to say is skipped');
  const block = newIn(t, Array.from({ length: 7 }, (_, i) => work(`Recent ${i}`, `2026-0${i + 2}-01`)), asOf);
  assert.equal((block.match(/class="find-item find-compact"/g) || []).length, 5);
  assert.match(block, /Recent 6[\s\S]*Recent 2/);
  assert.match(block, /href="\/books\/new\/history">All new History books →/);
  assert.doesNotMatch(block, /find-save/, 'compact rows have no Save');
});

test('rows: a pick links to its shelf page with Save; a catalog work to /book/<id> without', () => {
  const ws = worksOf(topics, { catalog: [work('Cat Work', '2026-10-01')], canSave: (b) => b.id === 'fresh-pick' });
  const pick = ws.find((w) => w.id === 'fresh-pick');
  assert.equal(pick.path, '/books/science/fresh-pick');
  assert.equal(pick.save, true);
  assert.equal(ws.find((w) => w.title === 'Cat Work').path, `/book/w${n}`);
  const page = newPages(topics, { asOf, catalog: [work('Cat Work 2', '2026-10-01')], canSave: () => true, ...parts })['site/books/new/2026/index.html'];
  assert.equal((page.match(/class="find-save"/g) || []).length, 1, 'Save on the pick only');
  assert.equal(groupOf({ first: { year: 2026, month: 10 } }), 'October 2026');
  assert.ok(isNew({ first: { year: 2025, month: 12 } }, asOf));
  assert.ok(!isNew({ first: { year: 2025, month: 11 } }, asOf));
  assert.ok(!isNew({ first: { year: 2026, month: null } }, asOf));
});

test('paging shows first, last and neighbours with gaps, and real links', () => {
  assert.deepEqual(pageNumbers(5, 10, 1), [1, null, 4, 5, 6, null, 10]);
  assert.deepEqual(pageNumbers(1, 3, 2), [1, 2, 3]);
  assert.equal(paging({ base: '/b', page: 1, pages: 1 }), '');
  const nav = paging({ base: '/b', page: 2, pages: 3 });
  assert.match(nav, /<a href="\/b" aria-label="Page 1">1<\/a>/);
  assert.match(nav, /aria-label="Page 2" aria-current="page"/);
  assert.match(nav, /rel="prev"[\s\S]*rel="next"/);
});

test('the build: /books links to /books/new only once there is an as-of date', { skip: OLD_ONLY }, async () => {
  const { build, readOverlay } = await import('../scripts/books.mjs');
  const none = build(undefined, undefined, { ...readOverlay(), asOf: null });
  assert.ok(!none.files['site/books/new/index.html']);
  // The header always offers New; the page itself links it only once there's a date to count from.
  assert.doesNotMatch(none.files['site/books/index.html'].split('<main')[1].split('</main>')[0], /href="\/books\/new"/);
  const w = work('Built New', '2026-10-01', 'history', {
    id: 'built-new',
    key: 'ol:OL900001W',
    first_published: { year: 2026, date: '2026-10-01', approx: false, source: 'Open Library work', level: 'work' },
    provenance: [{ source: 'openlibrary', dataset: 'ol_dump_works', record: '/works/OL900001W', source_modified: '2026-10-01', fields: ['title'] }],
  });
  const line = JSON.stringify(w);
  const some = build(undefined, undefined, { ...readOverlay(), catalog: `${line}\n`, asOf });
  assert.match(some.files['site/books/new/index.html'], /Built New/);
  assert.match(some.files['site/books/index.html'], /<a href="\/books\/new"><span class="new-link-title">New nonfiction<\/span>/);
  // How we pick, with the works-not-editions line, as on the subject pages (Iris, #86).
  assert.match(some.files['site/books/new/index.html'], /id="how-we-pick"[\s\S]*Dates show when a book first came out, where we know it, not the edition\./);
});

test('one rule: /books/new agrees with the subject filter on every fixture, needs_check included (Sage, Cooper, #85)', () => {
  const flagged = work('Flagged Day', '2026-10-15');
  flagged.first_published.needs_check = true;
  const edition = work('Edition Level', '2026-05-01');
  edition.first_published.level = 'edition';
  const catalog = [
    flagged,
    edition,
    work('Day This Month', '2026-11-01'),
    work('Day Last Year In', '2025-11-10'),
    work('Day Last Year Out', '2025-11-02'),
    work('Month Only Now', '2026-11'),
    work('Month Last Year', '2025-12'),
    work('Year Only', '2026'),
    work('Lined', '2026-10-01'),
  ];
  const page = Object.values(newPages(topics, { asOf, catalog, ...parts })).filter((h) => /New nonfiction<\/h1>|New nonfiction \(/.test(h)).join('');
  for (const w of catalog) {
    const filter = within(timeRow(w), 12, asOf);
    assert.equal(new RegExp(`>${w.title}<`).test(page), filter, `${w.title}: /books/new and the subject filter must agree`);
  }
  assert.doesNotMatch(page, /Flagged Day/, 'a day-dated work flagged needs_check is not New');
});
