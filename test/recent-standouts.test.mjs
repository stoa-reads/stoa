// Recent standouts on genre pages: ranked, first published 2020 on, counted picks, up to 8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recentStandouts, subjectMain, RECENT_TITLE, RECENT_MAX, RECENT_MIN, RECENT_DEK, RECENT_FROM } from '../scripts/gallery-subject.mjs';

const r = (id, year, order) => ({ id, title: `Book ${id}`, by: 'A. Writer', year, order, path: `/book/${id}`, coverSrc: `/c/${id}.jpg` });
const recs = { a: 2, b: 1, c: 0, d: 3, e: 1, s: 4 };

test('keeps ranked 2020+ books with a counted pick, in genre order, never the spotlight', () => {
  const picks = [r('d', 2023, 5), r('a', 2021, 2), r('b', 2019, 1), r('c', 2022, 3), r('e', 2020, 0), r('s', 2024, 1)];
  assert.deepEqual(recentStandouts(picks, { recommenders: (id) => recs[id] || 0, skip: 's' }).map((x) => x.id), ['a', 'd']);
});

test('caps at RECENT_MAX', () => {
  const picks = Array.from({ length: 12 }, (_, i) => r(`x${i}`, 2022, i + 1));
  assert.equal(recentStandouts(picks, { recommenders: () => 1 }).length, RECENT_MAX);
});

test('the row draws on page 1 unfiltered with RECENT_MIN or more, else not at all', () => {
  const s = { id: 'g', slug: 'g', label: 'G', listView: 'list', fewAt: 8 };
  const rows = Array.from({ length: 3 }, (_, i) => r(`y${i}`, 2022, i + 1));
  const listing = { state: {}, rows };
  const on = subjectMain({ s, all: rows, listing, page: 1, has: () => false, recent: rows });
  assert.match(on, new RegExp(`id="rcs-title">${RECENT_TITLE}<`));
  assert.ok(on.indexOf('rcs-title') < on.indexOf('class="lst'));
  assert.match(on, new RegExp(`class="rcs-d">${RECENT_DEK}<`));
  assert.ok(RECENT_DEK.includes(String(RECENT_FROM)));
  const thin = subjectMain({ s, all: rows, listing, page: 1, has: () => false, recent: rows.slice(0, RECENT_MIN - 1) });
  assert.doesNotMatch(thin, /rcs-title/);
  const p2 = subjectMain({ s, all: rows, listing, page: 2, has: () => false, recent: rows });
  assert.doesNotMatch(p2, /rcs-title/);
});
