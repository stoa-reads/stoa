// R3-30 (Juno, UX audit round 3): a book page lists each edition once. Open Library often holds one edition as two
// records with the same ISBN-13; those are one row, with missing fields filled from the twin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bookEditions, editionLine } from '../scripts/books.mjs';

test('bookEditions: one row per ISBN-13, fields filled from the twin, same-reading rows once, empty rows out', () => {
  const w = { editions: [
    { isbn13: ['9780805512564'], publisher: 'Hart Pub. Co', date: '1978', format: null },
    { isbn13: ['9780805512564'], publisher: 'Hart Pub. Co.', date: '1978', format: 'Hardcover' },
    { isbn13: ['9780883656365', '9780000000002'], publisher: 'Galahad Books', date: '1982', format: 'Hardcover' },
    { isbn13: ['9780000000002'], publisher: 'Galahad', date: '1983', format: 'Paperback' },
    { isbn13: [], publisher: 'Citadel', date: '1990', format: 'Paperback' },
    { isbn13: [], publisher: 'Citadel', date: '1990-05-01', format: 'Paperback' },
    { isbn13: [], publisher: null, date: null, format: 'Paperback' },
  ] };
  const got = bookEditions(w).map(editionLine);
  assert.deepEqual(got, [
    'Hart Pub. Co, 1978, Hardcover<span class="ed-isbn">ISBN 9780805512564</span>',
    'Galahad Books, 1982, Hardcover<span class="ed-isbn">ISBN 9780883656365</span>',
    'Citadel, 1990, Paperback',
  ]);
  assert.equal(editionLine({ publisher: 'Vintage', date: '2006-01-01', format: null, isbn13: [] }), 'Vintage, 2006', 'no format, no trailing comma');
  assert.equal(w.editions[0].format, null, 'the catalog record is not changed');
  assert.deepEqual(bookEditions({}), []);
});

test('no book page in the catalog lists an ISBN-13 twice or the same row twice', () => {
  const works = fs.readFileSync(new URL('../data/catalog/works.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  let before = 0;
  for (const w of works) {
    const raw = (w.editions || []).filter((e) => e.date || e.publisher || e.isbn13?.length);
    const isb = raw.flatMap((e) => e.isbn13?.slice(0, 1) || []);
    if (new Set(isb).size < isb.length) before++;
    const eds = bookEditions(w);
    const all = eds.flatMap((e) => e.isbn13 || []);
    assert.equal(new Set(all).size, all.length, `${w.id}: an ISBN-13 on two rows`);
    const lines = eds.map(editionLine);
    assert.equal(new Set(lines).size, lines.length, `${w.id}: two rows read the same`);
  }
  assert.ok(before > 500, `the catalog had duplicates to fix (${before} works)`);
});

test('the ISBN sits on its own muted line that never wraps', () => {
  const css = fs.readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.match(css, /\.bk-body \.ed-isbn \{\n  display: block;\n  color: var\(--soft\);\n  white-space: nowrap;/);
});

test('R3-50: every format a page shows is one of the nine names', async () => {
  const { editionFormat, EDITION_FORMATS } = await import('../scripts/books.mjs');
  const eq = (a, b) => assert.equal(editionFormat(a), b, a);
  eq('paperback', 'Paperback'); eq('Hardback', 'Hardcover'); eq('Mass Market Paperback', 'Mass-market paperback'); eq('E-book', 'eBook');
  eq('mp3 cd', 'Audio CD'); eq('Audio Cassette', 'Audio cassette'); eq('preloaded digital audio player', 'Audiobook'); eq('Unknown Binding', null);
  eq('Paperback; Hardcover', null); eq('hardcover, large print', 'Large print'); eq('Microform', null);
  const works = fs.readFileSync(new URL('../data/catalog/works.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const w of works) for (const e of bookEditions(w)) if (e.format) assert.ok(EDITION_FORMATS.includes(e.format), `${w.id}: "${e.format}"`);
});

test('R3-51: a row with no ISBN goes when an ISBN row has its publisher and year; its format joins that row', () => {
  const got = bookEditions({ editions: [
    { isbn13: ['9780000000019'], publisher: 'Vintage Books', date: '2006', format: null },
    { isbn13: [], publisher: 'Vintage books.', date: '2006-03', format: 'paperback' },
    { isbn13: [], publisher: 'Knopf', date: '2005', format: 'Hardcover' },
  ] }).map(editionLine);
  assert.deepEqual(got, ['Vintage Books, 2006, Paperback<span class="ed-isbn">ISBN 9780000000019</span>', 'Knopf, 2005, Hardcover']);
});

test('VB-48: catalogue placeholders and brackets never reach an Editions row', async () => {
  const { editionPublisher, editionFormat, bookEditions, editionLine } = await import('../scripts/books.mjs');
  for (const junk of ['None', 'Unknown', 'unknown', 'Unknown Publisher', 'Unknown Binding', 'Imprint unknown', 's.n.]', '[s.n.]', 's.n.', '[S.l.]', '', null, '2018'])
    assert.equal(editionPublisher(junk), null, String(junk));
  assert.equal(editionPublisher('[Dell Pub. Co.]'), 'Dell Pub. Co.');
  assert.equal(editionPublisher('[CreateSpace Independent Publishing Platform]'), 'CreateSpace Independent Publishing Platform');
  assert.equal(editionPublisher('The author [priv. print.]'), 'The author');
  assert.equal(editionPublisher('The Open court publishing co.; [etc.'), 'The Open court publishing co.');
  assert.equal(editionPublisher('Superstar Press'), 'Superstar Press');
  for (const [raw, want] of [['[electronic resource] :', 'eBook'], ['[electronic resource] /', 'eBook'], ['[Elektronische Ressource] /', 'eBook'], ['Electronic resource', 'eBook'], ['[sound recording] :', 'Audiobook'], ['[sound recording] /', 'Audiobook'], ['Unknown Binding', null], ['unknown binding', null], ['[microform] /', null], ['audio cd', 'Audio CD']])
    assert.equal(editionFormat(raw), want, raw);
  const rows = bookEditions({ editions: [
    { publisher: 'None', date: '1943', isbn13: ['9780060652944'] },
    { publisher: 's.n.]', date: '2003', isbn13: ['9780471265177'] },
    { publisher: 'Superstar Press', date: '2011', format: '[electronic resource] :', isbn13: ['9781607730170'] },
  ] }).map(editionLine);
  assert.deepEqual(rows.map((r) => r.replace(/<span.*$/, '')), ['1943', '2003', 'Superstar Press, 2011, eBook']);
  for (const r of rows) assert.ok(!/\[|\]|\bNone\b|Unknown|s\.n\./i.test(r), r);
});

test('VB-50, VB-51 (Vera B on #623): a date with no year is no date, and a row with no ISBN and no publisher goes', () => {
  const got = bookEditions({ editions: [
    { isbn13: ['9780000000026'], publisher: 'Liberty Fund', date: 'undefined', format: 'Paperback' },
    { isbn13: [], publisher: 'None', date: '1943', format: null },
    { isbn13: [], publisher: null, date: '1947', format: 'Hardcover' },
    { isbn13: [], publisher: 'Macmillan', date: '1947', format: null },
  ] }).map(editionLine);
  assert.deepEqual(got, ['Liberty Fund, Paperback<span class="ed-isbn">ISBN 9780000000026</span>', 'Macmillan, 1947']);
});
