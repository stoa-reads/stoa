// Stoa's book of the month for clubs (sprint-6/SPEC-BOOK-OF-MONTH.md §4): the month as New York counts it, only a
// catalog book ever shows, the line on club home goes with the organizer's switch (on by default), and the file never
// reaches a ranking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { setup, newClub } from './helpers.js';
import { BOTM, botmMonth, bookOfMonth } from '../src/book-of-month.js';
import { CATALOG_ROWS } from '../src/catalog-data.js';
import { FILES } from '../scripts/discover-sync.js';

const ID = CATALOG_ROWS[0][0];
const TITLE = CATALOG_ROWS[0][1];
const SHORT = TITLE.split(':')[0].trim();
const at = (iso) => Date.parse(iso);

test('the month turns at midnight in New York, not at midnight UTC', () => {
  // 04:30 UTC on Dec 1 is still 23:30 on Nov 30 in New York (EST, UTC-5).
  assert.equal(botmMonth(at('2026-12-01T04:30:00Z')), '2026-11');
  assert.equal(botmMonth(at('2026-12-01T05:00:00Z')), '2026-12');
  // Summer time (EDT, UTC-4).
  assert.equal(botmMonth(at('2026-07-01T03:59:00Z')), '2026-06');
  assert.equal(botmMonth(at('2026-07-01T04:00:00Z')), '2026-07');
});

test('the club line and book step use the short title, before any colon', () => {
  const row = CATALOG_ROWS.find((r) => r[1].includes(':'));
  const b = bookOfMonth(Date.parse('2026-11-15T14:00:00Z'), [{ month: '2026-11', book: row[0] }]);
  assert.equal(b.title, row[1].split(':')[0].trim());
  assert.equal(b.fullTitle, row[1]);
});

test('this month’s entry, a catalog book only; anything else shows nothing', () => {
  const now = at('2026-11-15T14:00:00Z');
  const entries = [
    { month: '2026-12', book: 'not-yet', note: null },
    { month: '2026-11', book: ID, note: null },
  ];
  const b = bookOfMonth(now, entries);
  assert.equal(b.month, '2026-11');
  assert.equal(b.id, ID);
  assert.equal(b.title, SHORT);
  assert.equal(b.fullTitle, TITLE);
  assert.ok(Array.isArray(b.authors));
  // A later month in the file never shows early, and a past month never shows late.
  assert.equal(bookOfMonth(at('2026-10-31T12:00:00Z'), entries), null);
  assert.equal(bookOfMonth(at('2027-01-02T12:00:00Z'), entries), null);
  // A book the catalog doesn't have, a bad month or a bad file: nothing, never a guessed title.
  assert.equal(bookOfMonth(now, [{ month: '2026-11', book: 'no-such-book-anywhere' }]), null);
  assert.equal(bookOfMonth(now, [{ month: '2026-13', book: ID }]), null);
  assert.equal(bookOfMonth(now, [{ month: '2026-11' }]), null);
  assert.equal(bookOfMonth(now, null), null);
  assert.equal(bookOfMonth(now, []), null);
  // the owner’s note is never sent to clubs: the result has no note.
  assert.equal('note' in bookOfMonth(now, [{ month: '2026-11', book: ID, note: 'Words' }]), false);
});

test('club home: the book comes with the club, and the organizer’s switch (on by default) turns it off', async (t) => {
  const saved = BOTM.entries;
  t.after(() => (BOTM.entries = saved));
  BOTM.entries = [{ month: botmMonth(1_800_000_000_000), book: ID, note: null }];
  const { person } = setup();
  const { org } = await newClub(person);
  const first = (await org('GET', '/api/club')).body;
  assert.equal(first.bookOfMonth.id, ID);
  assert.equal(first.bookOfMonth.title, SHORT);
  assert.equal(first.club.showBookOfMonth, true);

  const code = first.club.inviteCode;
  const ana = person();
  await ana('POST', '/api/join', { code, name: 'Ana', email: 'ana@x.org' });
  assert.equal((await ana('GET', '/api/club')).body.bookOfMonth.id, ID);
  // Members never see the switch and can't flip it.
  assert.equal((await ana('GET', '/api/club')).body.club.showBookOfMonth, undefined);
  assert.equal((await ana('PUT', '/api/club/book-of-month', { show: false })).status, 403);

  assert.equal((await org('PUT', '/api/club/book-of-month', { show: 'no' })).status, 400);
  assert.deepEqual((await org('PUT', '/api/club/book-of-month', { show: false })).body, { show: false });
  assert.equal((await org('GET', '/api/club')).body.club.showBookOfMonth, false);
  // Off covers the home line only, as the switch says; the book step still offers the row (Juno on #557).
  for (const who of [org, ana]) {
    const off = (await who('GET', '/api/club')).body;
    assert.equal(off.bookOfMonthOnHome, false);
    assert.equal(off.bookOfMonth.id, ID);
  }
  assert.deepEqual((await org('PUT', '/api/club/book-of-month', { show: true })).body, { show: true });
  assert.equal((await ana('GET', '/api/club')).body.bookOfMonth.id, ID);
  assert.equal((await ana('GET', '/api/club')).body.bookOfMonthOnHome, true);

  // No book this month: nothing, for everyone.
  BOTM.entries = [];
  assert.equal((await org('GET', '/api/club')).body.bookOfMonth, null);
});

test('choosing it in the book step is the same as choosing any catalog book', async (t) => {
  const saved = BOTM.entries;
  t.after(() => (BOTM.entries = saved));
  BOTM.entries = [{ month: botmMonth(1_800_000_000_000), book: ID, note: null }];
  const { person } = setup();
  const { org } = await newClub(person);
  const b = (await org('GET', '/api/club')).body.bookOfMonth;
  const body = b.pickId ? { pickId: b.pickId } : { title: b.fullTitle, authors: b.authors, year: b.year };
  const res = await org('POST', '/api/books', body);
  assert.equal(res.status, 201);
  assert.equal(res.body.book.title, b.fullTitle);
  assert.equal(res.body.book.status, 'nominated');
});

test('editorial only: no ranking, pick or engine file reads the book of the month', () => {
  const files = [
    ...readdirSync(new URL('../src/', import.meta.url))
      .filter((f) => f.endsWith('.js'))
      .map((f) => `src/${f}`),
    ...readdirSync(new URL('../src/rec/', import.meta.url))
      .filter((f) => f.endsWith('.js'))
      .map((f) => `src/rec/${f}`),
  ];
  const readers = files.filter((f) => /book-of-month/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')));
  assert.deepEqual(readers.sort(), ['src/book-of-month.js', 'src/club.js']);
});

test('one source: the synced copy of stoareads.com’s data/book-of-month.json', () => {
  assert.equal(FILES['book-of-month.json'], 'data/book-of-month.json');
});

test('the club line links to the book’s own page on stoareads.com (/book/<id>/), never a club book route', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const line = src.slice(src.indexOf('function botmLine'), src.indexOf('function botmSection'));
  assert.match(line, /onSite\(`\/book\/\$\{encodeURIComponent\(book\.id\)\}\/`\)/);
  assert.doesNotMatch(line, /\/books\//);
});

test('switch off: no home line, but the book step and round pick still offer the row (Juno on #557)', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(
    app,
    /botmLine\(bookOfMonthOnHome === false \|\| settingUp \|\| readingIt\(upNext, bookOfMonth\) \? null : bookOfMonth\)/,
  );
  for (const f of ['shelf.js', 'rounds.js']) {
    const src = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
    assert.match(src, /\.bookOfMonth \|\| null/, f);
    assert.doesNotMatch(src, /bookOfMonthOnHome/, f);
  }
});
