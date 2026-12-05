// The cover rule (ingest/lib/cover.mjs; COVERS-AUDIT.md, WS-19): the work cover unless it is a translation's or a
// known blank, then the Buy edition's, then an English edition's, else none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chooseCover, parseCoverSkip, readCoverSkip } from '../ingest/lib/cover.mjs';

const eds = [
  { key: 'ol:ES', isbn13: ['9788400000000'], cover_id: 11, language: 'spa' },
  { key: 'ol:EN1', isbn13: ['9780300000001'], cover_id: 22, language: 'eng' },
  { key: 'ol:BUY', isbn13: ['9780300000002'], cover_id: 33, language: 'eng' },
  { key: 'ol:NOLANG', isbn13: ['9781400000003'], cover_id: 44, language: null },
];
const buy = { edition: 'ol:BUY', isbn13: '9780300000002' };

test('the work cover comes first when it is not a translation’s or a known blank', () => {
  assert.equal(chooseCover(eds, buy, 77), 77);
  assert.equal(chooseCover(eds, buy, 22), 22);
});

test('a translation’s cover gives way to the Buy edition’s, then an English edition’s', () => {
  assert.equal(chooseCover(eds, buy, 11), 33);
  assert.equal(chooseCover(eds, { edition: 'isbn:9780300000002', isbn13: '9780300000002' }, 11), 33, 'Buy edition matched by ISBN');
  assert.equal(chooseCover(eds, { search: true }, 11), 22);
  assert.equal(chooseCover([eds[0]], null, 11), null, 'no English edition: no cover');
});

test('a known blank is never chosen, at any step', () => {
  const skip = new Set([77, 33]);
  assert.equal(chooseCover(eds, buy, 77, skip), 22);
});

test('an edition with no language counts as English only with an English-group ISBN', () => {
  assert.equal(chooseCover([eds[0], eds[3]], null, 11), 44);
  assert.equal(chooseCover([eds[0], { key: 'x', isbn13: ['9788400000009'], cover_id: 55, language: null }], null, 11), null);
});

test('cover-skip.tsv parses, and the repo list holds the #172 blanks', () => {
  assert.deepEqual([...parseCoverSkip('# c\ncover_id\twork_id\n5\ta\nx\tb\n')], [5]);
  const skip = readCoverSkip();
  assert.ok(skip.has(6805565) && skip.has(14431939));
  assert.ok(skip.has(6763647) && skip.has(6752932));
  assert.ok(skip.has(7895385) && skip.has(11646867) && skip.has(125755) && skip.has(7418788));
});

test('no shelf book shows a translation’s cover or a known blank', () => {
  const skip = readCoverSkip();
  for (const l of readFileSync(new URL('../data/catalog/works.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean)) {
    const w = JSON.parse(l);
    if (!w.cover || w.shelf === false || w.hidden) continue;
    assert.ok(!skip.has(w.cover.id), `${w.id} shows a known blank`);
    const e = (w.editions || []).find((x) => x.cover_id === w.cover.id);
    assert.ok(!e || e.language == null || e.language === 'eng', `${w.id} shows a ${e?.language} cover`);
  }
});

test('google-covers.tsv parses, keeps only well-formed volume ids, and never outranks Open Library', async () => {
  const { parseGoogleCovers, readGoogleCovers } = await import('../ingest/lib/cover.mjs');
  const m = parseGoogleCovers('work_id\tisbn13\tvolume_id\tmax_zoom\nok\t9780000000000\t313TEAAAQBAJ\t3\nbad\t9780000000001\thttps://x\t3\nnozoom\t9780000000002\tEcUyEQAAQBAJ\t\n');
  assert.deepEqual([...m], [['ok', { id: '313TEAAAQBAJ', zoom: 3 }]]);
  const repo = readGoogleCovers();
  const works = readFileSync(new URL('../data/catalog/works.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  for (const w of works) {
    if (w.cover?.source !== 'google') continue;
    assert.deepEqual({ id: w.cover.id, zoom: w.cover.zoom }, repo.get(w.id), `${w.id} google cover comes from google-covers.tsv`);
    assert.deepEqual(Object.keys(w.cover).sort(), ['id', 'source', 'zoom'], `${w.id} google cover has no extra fields`);
  }
});

test('cover pins: a Vera-checked print jacket wins, but never a skipped id or an unchecked row', async () => {
  const { parseCoverPins } = await import('../ingest/lib/cover.mjs');
  const tsv = 'work_id\tisbn13\tcover_id\tchecked\na\t9780000000001\t111\tVera, by eye\nb\t9780000000002\t222\tVera, by eye\nc\t9780000000003\t333\t\nd\t9780000000004\tx\tVera\n';
  const pins = parseCoverPins(tsv, new Set([222]));
  assert.deepEqual([...pins], [['a', 111]]);
});
