// Stoa’s book of the month (SPEC-BOOK-OF-MONTH, Juno, Nov 15): the data's rules, the New York month, the shared row,
// the stale-page check, and the one rule that matters most: the pick never feeds ranking (WS-29).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readBotm, nyMonth, monthLabel, currentBotm, pastBotm, botmBadge, botmBuyVerified, botmBuyReady, BOTM_LABEL } from '../scripts/botm.mjs';
import { botmSection, botmArchiveMain } from '../scripts/reading-room.mjs';
import { readCatalog } from '../scripts/catalog.mjs';
import { todayRow } from '../shared/discover/home.mjs';
import { hideStaleBotm, nyMonthNow } from '../site/botm-stale.js';

const root = new URL('..', import.meta.url).pathname;
const fixture = (list) => {
  const f = join(mkdtempSync(join(tmpdir(), 'botm-')), 'b.json');
  writeFileSync(f, JSON.stringify(list));
  return f;
};

test('the data: month and book only, newest first, each month once', () => {
  assert.deepEqual(readBotm(join(root, 'data/book-of-month.json')).every((e) => Object.keys(e).sort().join() === 'book,month'), true);
  assert.deepEqual(readBotm(fixture([{ month: '2026-10', book: 'a' }, { month: '2026-11', book: 'b' }])).map((e) => e.month), ['2026-11', '2026-10']);
  assert.throws(() => readBotm(fixture([{ month: '2026-11', book: 'b', note: 'Picked by someone' }])), /only month and book/);
  assert.throws(() => readBotm(fixture([{ month: '2026-13', book: 'b' }])), /bad entry/);
  assert.throws(() => readBotm(fixture([{ month: '2026-11', book: 'a' }, { month: '2026-11', book: 'b' }])), /twice/);
});

test('the month rolls over at midnight in New York, not UTC (Atlas)', () => {
  assert.equal(nyMonth(new Date('2026-12-01T04:59:59Z')), '2026-11'); // 11:59 pm Nov 30 in New York
  assert.equal(nyMonth(new Date('2026-12-01T05:00:00Z')), '2026-12');
  assert.equal(nyMonthNow(new Date('2026-12-01T04:59:59Z')), '2026-11', 'the page check agrees with the build');
  const list = [{ month: '2026-12', book: 'c' }, { month: '2026-11', book: 'b' }, { month: '2026-10', book: 'a' }];
  const nov = new Date('2026-11-20T12:00:00Z');
  assert.equal(currentBotm(list, nov).book, 'b');
  assert.equal(currentBotm(list, new Date('2027-01-02T12:00:00Z')), null, 'a month without an entry renders nothing');
  assert.deepEqual(pastBotm(list, nov).map((e) => e.month), ['2026-11', '2026-10'], 'a future month never shows early');
  assert.equal(monthLabel('2026-11'), 'November 2026');
  assert.equal(botmBadge('a', list, nov), 'Stoa’s book of the month, October 2026', 'the badge stays on a past pick');
  assert.equal(botmBadge('c', list, nov), '', 'and never shows early');
});

const row = { id: 'x', title: 'A Book: Its Subtitle', by: 'Ann Author', year: 2026, coverSrc: '', path: '/book/x/', saveHref: '/save/x', trust: null };

test('Home and Discover draw Today’s book row as is, under the label and Past months', () => {
  const html = botmSection(row, '2026-11');
  assert.match(html, /^\s*<section class="w sec bm-r" aria-labelledby="bm" data-botm-month="2026-11"><div class="sec-h"><h2 class="sh" id="bm">Stoa’s book of the month<\/h2><a href="\/book-of-the-month">Past months<\/a><\/div><ul class="rank one"><li class="brow"/);
  assert.equal((html.match(/<li class="brow"/g) || []).length, 1);
  assert.match(botmSection(row, '2026-11', { id: 'dz-bm', cls: 'dz-s dh-sec' }), /<section class="dz-s dh-sec bm-r" aria-labelledby="dz-bm"/);
  assert.match(botmSection({ ...row, out: 'Out March 3, 2027' }, '2026-11'), /<p class="tr"><span>Out March 3, 2027<\/span><\/p>/, 'a forthcoming book: the publisher’s date only');
  assert.doesNotMatch(botmSection(row, '2026-11'), /class="tr"/, 'no proof, no line');
  assert.equal(botmSection(null, '2026-11'), '');
  // The row inside is todayRow's, byte for byte.
  assert.ok(html.includes('<ul class="rank one">') && typeof todayRow === 'function');
});

test('the archive: h1, the one line, S7 rows with the month in the line slot, headings h1 then h2', () => {
  const html = botmArchiveMain([{ row, label: 'November 2026' }, { row: { ...row, id: 'y', path: '/book/y/' }, label: 'October 2026' }]);
  assert.match(html, /<h1 id="bm-t">Stoa’s book of the month<\/h1>\s*<p class="bm-l">One book each month\.<\/p>/);
  assert.deepEqual([...html.matchAll(/<h(\d)/g)].map((m) => m[1]), ['1', '2', '2']);
  assert.deepEqual([...html.matchAll(/<p class="tr n">([^<]+)</g)].map((m) => m[1]), ['November 2026', 'October 2026']);
  assert.match(html, /<li class="rs-row find-item" data-id="x"><a class="rs-cv"/);
});

test('a page built last month hides its section (site.js)', () => {
  const sec = { hidden: false, getAttribute: () => '2026-11' };
  const doc = { querySelectorAll: (s) => (s === '[data-botm-month]' ? [sec] : []) };
  assert.equal(hideStaleBotm(doc, '2026-11'), false);
  assert.equal(sec.hidden, false);
  assert.equal(hideStaleBotm(doc, '2026-12'), true);
  assert.equal(sec.hidden, true);
});

// WS-29: the pick carries zero ranking weight. Only the pages that draw it may read the file; argmax's synced engine,
// the search index and the ranking export never name it.
const READERS = new Set(['scripts/botm.mjs', 'scripts/books.mjs', 'scripts/reading-room.mjs', 'scripts/gallery-browse.mjs', 'scripts/landing.mjs', 'site/site.js', 'site/botm-stale.js']);
const walk = (dir) =>
  readdirSync(join(root, dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    if (/node_modules|\.git$/.test(p)) return [];
    return statSync(join(root, p)).isDirectory() ? walk(p) : /\.(m?js|json)$/.test(n) ? [p] : [];
  });

test('the ranking build never reads book-of-month.json (WS-29): only the pages that draw it do', () => {
  const names = /book-of-month\.json|botm\.mjs|BOTM_FILE|readBotm|currentBotm|botmRow/;
  const code = [...walk('scripts'), ...walk('shared'), ...walk('worker'), ...walk('site/rec'), ...readdirSync(join(root, 'site')).filter((n) => /\.m?js$/.test(n)).map((n) => `site/${n}`)];
  const readers = code.filter((p) => names.test(readFileSync(join(root, p), 'utf8')));
  assert.deepEqual(readers.filter((p) => !READERS.has(p)), [], 'a new reader of the book of the month');
  for (const p of code.filter((p) => /rank|rec\/|index\.mjs|search-order|refine|argmax/.test(p))) assert.doesNotMatch(readFileSync(join(root, p), 'utf8'), names, p);
});

test('no person is named: the label is Stoa’s, everywhere', () => {
  assert.equal(BOTM_LABEL, 'Stoa’s book of the month');
  for (const p of READERS) assert.doesNotMatch(readFileSync(join(root, p), 'utf8').match(/book of the month[\s\S]{0,400}/gi)?.join('') || '', /the owner|picked by|chosen by|founder/i, p);
});

test('every month’s book is a published catalog book: a missing one would render nothing', () => {
  const catalog = readCatalog(join(root, 'data/catalog'));
  for (const e of readBotm(join(root, 'data/book-of-month.json'))) assert.ok(catalog.includes(`"id":"${e.book}"`), `${e.month}: ${e.book}`);
});

test('the pick shows Buy only when its buy is verified, not just pinned (Juno, §0)', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'botm-')), 'v.tsv');
  writeFileSync(f, '# c\nwork_id\tisbn13\tsource_url\tnote\nvibe-grant\t9798217059706\thttps://www.penguinrandomhouse.com/x\tViking hardcover\nbad\t123\thttps://x\t\n');
  assert.deepEqual([...botmBuyVerified(f)], [['vibe-grant', '9798217059706']]);
  assert.ok(botmBuyVerified() instanceof Map);
  // Ready only when the book's pin opens that same edition: Theo's hardcover row waits for his repin off large print.
  const v = botmBuyVerified(f);
  assert.equal(botmBuyReady('vibe-grant', v, new Map([['vibe-grant', '9798217414222']])), false);
  assert.equal(botmBuyReady('vibe-grant', v, new Map([['vibe-grant', '9798217059706']])), true);
  assert.equal(botmBuyReady('bad', v, new Map([['bad', '123']])), false);
});

test('session-state.js marks html[data-botm-stale] in <head> only when the page’s month is before New York’s (Vera B, #633)', async () => {
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  const src = readFileSync(new URL('../site/session-state.js', import.meta.url), 'utf8');
  const run = (meta, iso) => {
    const attrs = {};
    const RealDate = Date;
    const ctx = {
      Intl,
      Date: class extends RealDate { constructor(...a) { super(...(a.length ? a : [iso])); } },
      document: {
        cookie: '',
        querySelector: (s) => (s === 'meta[name="stoa-botm"]' && meta ? { getAttribute: () => meta } : null),
        documentElement: { setAttribute: (k, v) => (attrs[k] = v), style: { setProperty() {} } },
        addEventListener() {},
      },
      localStorage: { getItem: () => null, removeItem() {} },
      location: { pathname: '/', search: '' },
      window: { innerWidth: 375 },
    };
    vm.runInNewContext(src, ctx);
    return 'data-botm-stale' in attrs;
  };
  assert.equal(run('2026-11', '2026-11-30T12:00:00Z'), false);
  assert.equal(run('2026-11', '2026-12-01T04:30:00Z'), false, 'still Nov 30 in New York');
  assert.equal(run('2026-11', '2026-12-01T06:00:00Z'), true);
  assert.equal(run('', '2026-12-02T12:00:00Z'), false, 'no meta, no mark');
});
