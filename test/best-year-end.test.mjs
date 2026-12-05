// Year-end picks as Best of the year proof (engine 57, argmax #186; Theo's bar 23:13 UTC Nov 23): only on the page whose
// year is the pick's and the book's, crediting the person and linking their list; never on the Best of lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yearEndFor, yearEndLine, yearEndSeason } from '../scripts/gallery-best.mjs';
import { evidencedRows } from '../scripts/books.mjs';
import { bestMain, check } from '../shared/collections/collections.mjs';
import { COM_PARTS, bestJsonRow, yearEndCite } from '../scripts/collection-rows.mjs';

const pick = (o) => ({ person_id: 'p-ana', name: 'Ana Ruiz', year: 2026, said_at: '2026-12-02', url: 'https://ana.example/best-2026', title: 'Best books of 2026', mention_id: 'list:ana-2026', ...o });

test('only picks for the page year, with a name and an https list, one per person', () => {
  const got = yearEndFor([pick(), pick({ mention_id: 'x' }), pick({ person_id: 'p-bo', name: 'Bo Li', year: 2025 }), pick({ person_id: 'p-cy', name: 'Cy', url: 'http://x' }), pick({ person_id: 'p-di', name: ' ' }), null], 2026);
  assert.deepEqual(got.map((x) => x.name), ['Ana Ruiz']);
  assert.deepEqual(yearEndFor(undefined, 2026), []);
});

test('the line credits the person and says "named it a best book of <year>"', () => {
  const ye = (names) => names.map((name) => ({ name }));
  assert.equal(yearEndLine(ye(['Ana Ruiz']), 2026), 'Ana Ruiz named it a best book of 2026');
  assert.equal(yearEndLine(ye(['A', 'B']), 2026), 'A and B named it a best book of 2026');
  assert.equal(yearEndLine(ye(['A', 'B', 'C', 'D']), 2026), 'A, B and 2 more named it a best book of 2026');
});

test('only the year being chosen: the as_of year, and last year through January', () => {
  assert.equal(yearEndSeason(2026, '2026-12-08'), true);
  assert.equal(yearEndSeason(2026, '2027-01-20'), true);
  assert.equal(yearEndSeason(2026, '2027-02-01'), false);
  assert.equal(yearEndSeason(2014, '2026-12-08'), false);
  assert.equal(yearEndSeason(2025, '2026-12-08'), false);
  assert.equal(yearEndSeason(2026, ''), false);
});

const works = [
  { id: 'new', title: 'New Book', authors: [{ name: 'Writer' }], first_published: { year: 2026 } },
  { id: 'old', title: 'Old Book', authors: [{ name: 'Writer' }], first_published: { year: 2025 } },
  { id: 'both', title: 'Counted Book', authors: [{ name: 'Writer' }], first_published: { year: 2026 } },
];
const ranking = { as_of: '2026-12-08', works: { new: { order: 1, basis: [] }, old: { order: 2, basis: [] }, both: { order: 3, basis: [{ kind: 'prize', prize: 'X Prize' }] } } };
const analysis = { works: { new: { year_end: [pick()] }, old: { year_end: [pick()] }, both: { year_end: [pick()] } } };

test('a launch-window book stands on a year-end pick for its own year only', () => {
  const rows = evidencedRows([], { works, picks: {}, ranking, analysis });
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(byId.new.trust.text, 'Ana Ruiz named it a best book of 2026');
  assert.equal(byId.new.yearEndOnly, true);
  assert.deepEqual(byId.new.yearEnd, [{ name: 'Ana Ruiz', url: 'https://ana.example/best-2026' }]);
  // A 2026 pick of a 2025 book is not proof on any page.
  assert.equal(byId.old, undefined);
  // A past year's book with an in-window pick for its own year (Dying Every Day, Best of 2014 on #704's data): no row.
  const past = evidencedRows([], { works: [{ id: 'p', title: 'P', authors: [], first_published: { year: 2014 } }], picks: {}, ranking: { as_of: '2026-12-08', works: { p: { order: 1, basis: [] } } }, analysis: { works: { p: { year_end: [pick({ year: 2014 })] } } } });
  assert.deepEqual(past, []);
  // Without the analysis nothing changes: no counted basis, no row.
  assert.deepEqual(evidencedRows([], { works, picks: {}, ranking }).map((r) => r.id), []);
});

test('rows.json carries the people and lists, check() holds them to https, and the page links each list', () => {
  const r = { id: 'new', title: 'New Book', by: 'Writer', year: 2026, path: '/book/new', coverSrc: '', saveHref: null, trust: { text: 'Ana Ruiz named it a best book of 2026', ev: true }, yearEnd: [{ name: 'Ana Ruiz', url: 'https://ana.example/best-2026' }] };
  const row = bestJsonRow(r);
  assert.equal(row.proof, 'Ana Ruiz named it a best book of 2026');
  assert.deepEqual(row.ye, [{ name: 'Ana Ruiz', url: 'https://ana.example/best-2026' }]);
  const page = { v: 1, kind: 'best', year: 2026, title: 'Best of 2026 so far', as_of: '2026-12-08', rows: [row], others: [{ year: 2026, n: 1 }] };
  assert.doesNotThrow(() => check(page));
  assert.throws(() => check({ ...page, rows: [{ ...row, ye: [{ name: 'Ana', url: 'javascript:alert(1)' }] }] }), /bad ye/);
  const html = bestMain(page, COM_PARTS);
  assert.match(html, /<p class="tr pp-c"><a class="pp-cite" href="https:\/\/ana\.example\/best-2026" rel="noopener noreferrer">Ana Ruiz<\/a> named it a best book of 2026<\/p>/);
  assert.equal(yearEndCite({ year: 2026, ye: [{ name: '<b>', url: 'https://x.example/?a=1&b="2"' }] }), '<a class="pp-cite" href="https://x.example/?a=1&amp;b=&quot;2&quot;" rel="noopener noreferrer">&lt;b&gt;</a> named it a best book of 2026');
});
