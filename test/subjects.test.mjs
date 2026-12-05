// PLAN row 6: subject pages at scale (Juno's catalog-scale spec §C; paths agreed with Mason, canonicals with Forge).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build, readOverlay, pickYear } from '../scripts/books.mjs';
import { within, monthsBefore, listPath, PER_PAGE } from '../scripts/subjects.mjs';
import { OLD_ONLY } from './mode.mjs';

function work(i, extra = {}) {
  return {
    id: `subj-work-${i}`,
    key: `ol:OL${2000000 + i}W`,
    title: `Thing ${String(i).padStart(4, '0')}`,
    authors: [{ name: `Writer ${i % 300}` }],
    first_published: { year: 1950 + (i % 77), date: null, source: 'x', level: 'work' },
    subjects: { home: 'history', also: [], sub: null, raw: [] },
    provenance: [{ source: 'openlibrary', record: `/works/OL${2000000 + i}W`, fields: ['title'] }],
    ...extra,
  };
}
const jsonl = (rs) => rs.map((r) => JSON.stringify(r)).join('\n') + '\n';
const run = (rs, asOf = '2026-11-03') => build(undefined, undefined, { ...readOverlay(), catalog: jsonl(rs), asOf });

test('"recent" means the whole first-publication interval lies inside the window before asOf', () => {
  assert.equal(monthsBefore('2026-11-03', 12), '2025-11-03');
  assert.equal(monthsBefore('2026-03-31', 1), '2026-02-28');
  assert.equal(within({ year: 2026, month: 3 }, 12, '2026-11-03'), true);
  assert.equal(within({ year: 2025, month: 11 }, 12, '2026-11-03'), false, 'Nov 2025 starts before the cutoff');
  assert.equal(within({ year: 2026, month: 11 }, 12, '2026-11-03'), false, 'the month is not over yet');
  assert.equal(within({ year: 2026, month: null }, 12, '2026-11-03'), false, 'a bare 2026 is not yet inside');
  assert.equal(within({ year: 2025, month: null }, 24, '2026-11-03'), true);
  assert.equal(within({ year: 2026, month: 3 }, 12, null), false, 'no run report, no "recent"');
  assert.equal(pickYear('c. 399 BC (written later)'), -399);
  assert.equal(pickYear('2015'), 2015);
});

test('row 6: a subject with catalog works gets "All books", paging and filter pages, only where there are results', { skip: OLD_ONLY }, () => {
  const recent = Array.from({ length: 3 }, (_, i) => work(9000 + i, { first_published: { year: 2026, date: `2026-0${i + 2}`, source: 'x', level: 'work' } }));
  const rs = [...Array.from({ length: 60 }, (_, i) => work(i)), ...recent];
  const { files } = run(rs);
  const page1 = files['site/books/history/index.html'];
  assert.ok(page1.includes('<h2 id="all">All History books</h2>'));
  const total = 63 + 9; // 63 works plus History's Picks
  assert.ok(page1.includes(`${total} books, page 1 of ${Math.ceil(total / PER_PAGE)}`));
  assert.ok(page1.includes('aria-label="Pagination"'));
  // Page 2: indexable, canonical to itself, title says the page.
  const p2 = files['site/books/history/page/2/index.html'];
  assert.ok(p2 && !p2.includes('name="robots"'));
  assert.ok(p2.includes('<link rel="canonical" href="https://stoareads.com/books/history/page/2" />'));
  assert.ok(p2.includes('(page 2 of 3), StoaReads</title>'));
  // Filters: noindex, canonical to themselves.
  const f = files['site/books/history/f/12m/index.html'];
  assert.ok(f.includes('<meta name="robots" content="noindex" />'));
  assert.ok(f.includes('<link rel="canonical" href="https://stoareads.com/books/history/f/12m" />'));
  assert.ok(f.includes('3 books'));
  assert.ok(f.includes('Showing: <a href="/books/history#all" aria-label="Remove filter: Last 12 months">Last 12 months<span aria-hidden="true">&nbsp;×</span></a>'));
  assert.ok(files['site/books/history/f/picks/az/index.html']);
  // Nothing built for an empty combination, and its option is plain text, not a link.
  assert.ok(!Object.keys(files).some((p) => p.startsWith('site/books/history/f/12m/picks')));
  assert.ok(f.includes('<span class="list-opt-off">Stoa picks</span>'));
  assert.equal(listPath('history', { published: '12m', sort: 'az' }, 2), '/books/history/f/12m/az/page/2');
  // Rows: Picks say "Stoa pick"; catalog rows carry Keep, never an app link.
  assert.ok(page1.includes('<span>Stoa pick</span>'));
  assert.ok(p2.includes('data-keep-row'));
  // Subjects without catalog works are untouched.
  assert.ok(!files['site/books/science/index.html'].includes('id="all"'));
});

test('a subject the catalog adds gets its own page, and its works link back to it', { skip: OLD_ONLY }, () => {
  const { files } = run([work(1, { subjects: { home: 'religion', also: [], sub: null, raw: [] } })]);
  const page = files['site/books/religion/index.html'];
  assert.ok(page.includes('<h1 id="title">Religion and belief</h1>'));
  assert.ok(files['site/book/subj-work-1/index.html'].includes('<p class="book-back"><a href="/books/religion">Religion and belief</a></p>'));
});

test('row 6 budgets: 2,500 works build in time, every listing page under 100 KB', { skip: OLD_ONLY }, () => {
  const subjects = ['history', 'science', 'biography', 'philosophy', 'thinking', 'economics', 'politics', 'technology', 'health', 'nature', 'craft', 'religion', 'arts', 'society', 'travel'];
  const rs = Array.from({ length: 2500 }, (_, i) => work(i, { subjects: { home: subjects[i % 15], also: [], sub: null, raw: [] } }));
  const t0 = Date.now();
  const { files } = run(rs);
  const ms = Date.now() - t0;
  assert.ok(ms < 30000, `${ms} ms`);
  const listing = Object.keys(files).filter((p) => /^site\/books\/[^/]+\/(page|f)\//.test(p));
  assert.ok(listing.length > 15);
  for (const p of [...listing, ...subjects.map((s) => `site/books/${s}/index.html`)]) assert.ok(Buffer.byteLength(files[p]) <= 100 * 1024, `${p} over 100 KB`);
});

test('PLAN v2 §10.1: month dates count by the window; year-only only with agreeing sources and an edition out by asOf', () => {
  const asOf = '2026-11-03';
  // Catch the Devil: OL says 2025, but Knopf and Kirkus give 2026-07-14, so Ledger records the day.
  assert.equal(within({ year: 2026, month: 7, day: 14 }, 12, asOf), true);
  // Big Math: due 10 Nov 2026, three sources agree, but it isn't out on asOf.
  assert.equal(within({ year: 2026, month: 11, day: 10, yearSources: 3, editionDates: ['2026-11-10'] }, 12, asOf), false);
  // A World Appears: sources disagree on the month, so Ledger flags it; a flagged date is never New.
  assert.equal(within({ year: 2026, month: null, needsCheck: true, yearSources: 3, editionDates: ['2026-02-24'] }, 12, asOf), false);
  // Year only, this year, two sources agree, an edition out by asOf: New, and the row shows just "2026".
  assert.equal(within({ year: 2026, month: null, yearSources: 2, editionDates: ['2026-03-01'] }, 12, asOf), true);
  assert.equal(within({ year: 2026, month: null, yearSources: 1, editionDates: ['2026-03-01'] }, 12, asOf), false, 'one source');
  assert.equal(within({ year: 2026, month: null, yearSources: 2, editionDates: ['2026-12-01'] }, 12, asOf), false, 'no edition out yet');
  assert.equal(within({ year: 2025, month: null, yearSources: 4, editionDates: ['2025-05-01'] }, 12, asOf), false, 'last year, year only');
  assert.equal(within({ year: 2026, month: 3 }, 12, null), false, 'no asOf');
});

test('the build feeds §10.1 from the record: provenance and edition years agree, needs_check and edition-level dates block', { skip: OLD_ONLY }, () => {
  const fp = { year: 2026, date: '2026', source: 'x', level: 'work' };
  const ol = [{ source: 'openlibrary', record: '/works/OL2000001W', fields: ['first_published'] }];
  const two = [{ key: 'e', isbn13: [], date: '2026-02-03' }, { key: 'f', isbn13: [], date: '2026-04-01' }];
  const agreed = work(1, { first_published: fp, provenance: ol, editions: two });
  const flagged = work(2, { first_published: { ...fp, needs_check: true }, provenance: ol, editions: two });
  // One OL work and the one edition it came from are one source, not two (Sage, #86); two OL
  // records are still one source.
  const single = work(3, { first_published: fp, provenance: [...ol, { ...ol[0], record: '/works/OL2000003W' }], editions: [two[0]] });
  const edLevel = work(4, { first_published: { ...fp, level: 'edition' }, provenance: ol, editions: two });
  const { files } = run([agreed, flagged, single, edLevel]);
  const f = files['site/books/history/f/12m/index.html'];
  assert.ok(f.includes('href="/book/subj-work-1"'));
  for (const n of [2, 3, 4]) assert.ok(!f.includes(`href="/book/subj-work-${n}"`), `work ${n} is not New`);
  assert.ok(f.includes('<span>Writer 1</span><span>2026</span>'), 'year-only row shows the year alone');
});

test('§10.11: How we pick says works, not editions; with catalog books it claims hand-picking only for Stoa picks', { skip: OLD_ONLY }, () => {
  const { files } = run([work(1)]);
  const shelf = files['site/books/history/index.html'];
  assert.ok(shelf.includes('A person chooses every Stoa pick') && shelf.includes('Dates show when a book first came out, where we know it, not the edition.') && !/not an algorithm|affiliate/i.test(shelf));
  assert.ok(!shelf.includes('A person chooses every book here'));
  assert.ok(files['site/books/science/index.html'].includes('A person chooses every book here'));
  assert.ok(files['site/book/subj-work-1/index.html'].includes('Catalog details, not a Stoa pick. Works, not editions: dates are first publication.'));
});

test('/search says what it searches, with no total count, and Browse lists the subjects the catalog adds', { skip: OLD_ONLY }, () => {
  const { files } = run([work(1), work(2, { subjects: { home: 'religion', also: ['history'], sub: null, raw: [] } })]);
  const page = files['site/search/index.html'];
  // No ISBNs anywhere yet, so the page doesn't offer ISBN search (Forge, after #97).
  assert.ok(page.includes('Search nonfiction books by title, author or subject.</p>'));
  assert.ok(!/Search \d+ nonfiction/.test(page));
  assert.ok(!/or ISBN/.test(page));
  const withIsbn = run([work(1, { ids: { isbn13: ['9780691170817'] } })]).files['site/search/index.html'];
  assert.ok(withIsbn.includes('Search nonfiction books by title, author, subject or ISBN.</p>'));
  assert.ok(withIsbn.includes('content="Search nonfiction books by title, author, subject or ISBN."'));
  assert.ok(page.includes('<a href="/books/religion">Religion and belief</a> <span class="find-count">1 book</span>'));
  assert.ok(files['site/books/religion/index.html'], 'the Browse link has a page');
});

test('row 4 wiring: "New in <subject>" sits under Start here and above All books, only with 2+ new works that have a line', { skip: OLD_ONLY }, () => {
  const prize = (y) => [{ prize: 'Wolfson History Prize', year: y, status: 'shortlist', url: 'https://example.org/wolfson', checked: 'Nov 2026' }];
  const fresh = (i, date, extra = {}) => work(i, { first_published: { year: 2026, date, source: 'x', level: 'work' }, recognition: prize(2026), ...extra });
  const page = (rs) => run(rs).files['site/books/history/index.html'];
  const two = page([fresh(1, '2026-03'), fresh(2, '2026-05'), work(3)]);
  const at = (s) => two.indexOf(s);
  assert.ok(at('<h2 id="new-in-history">New in History</h2>') > at('class="picks"'), 'after the Picks');
  assert.ok(at('id="new-in-history"') < at('<h2 id="all">'), 'before All books');
  assert.ok(two.includes('href="/books/new/history"'));
  assert.ok(two.includes('<title>Good books on') && two.includes(': Stoa picks and more nonfiction') && !two.includes('picked by hand</title>'), 'title claims hand-picking only for Picks');
  const block = two.slice(at('class="new-in"'), at('<h2 id="all">'));
  assert.ok(!/<span>History<\/span>/.test(block), 'no subject line on its own subject page');
  // One new work, a new work without a line, or an edition-level date: hidden.
  assert.ok(!page([fresh(1, '2026-03'), work(3)]).includes('New in History'));
  assert.ok(!page([fresh(1, '2026-03'), fresh(2, '2026-05', { recognition: [] })]).includes('New in History'));
  assert.ok(!page([fresh(1, '2026-03'), fresh(2, '2026-05', { first_published: { year: 2026, date: '2026-05', source: 'x', level: 'edition' } })]).includes('New in History'));
});

test('row 4 wiring: a catalog-only subject page leads with New in', { skip: OLD_ONLY }, () => {
  const r = (i, date) => work(i, { first_published: { year: 2026, date, source: 'x', level: 'work' }, subjects: { home: 'religion', also: [], sub: null, raw: [] }, recognition: [{ prize: 'Wolfson History Prize', year: 2026, status: 'shortlist', url: 'https://example.org/w', checked: 'Nov 2026' }] });
  const f = run([r(1, '2026-03'), r(2, '2026-06')]).files['site/books/religion/index.html'];
  assert.ok(f.indexOf('id="new-in-religion"') > 0 && f.indexOf('id="new-in-religion"') < f.indexOf('<h2 id="all">'));
});
