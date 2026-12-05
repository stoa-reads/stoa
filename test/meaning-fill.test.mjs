// Books close in meaning under a short word list (argmax engine 39, fillShort).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allBooks, shardIndex } from '../site/search-core.js';
import { orderedSearch, standingOf } from '../site/search-order.js';
import { wantsMeaning, meaningRows, fetchNear, MEANING_URL } from '../site/meaning-fill.js';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const json = (f) => JSON.parse(readFileSync(join(site, f), 'utf8'));
const core = json('search-index.json');
const ix = shardIndex(core, readdirSync(join(site, 'search/w')).map((f) => json(`search/w/${f}`)));
const rows = allBooks(json);
const shelf = (i) => {
  const s = standingOf(core, i);
  return Boolean(s.top || s.rank != null || s.pick || s.shelf);
};

test('asks meaning only for a short, unnamed, plain-words list', () => {
  const few = Object.assign([{ i: 1 }, { i: 2 }], { exact: new Set() });
  assert.equal(wantsMeaning('mycology', few), true);
  assert.equal(wantsMeaning('mycology', Object.assign([1, 2, 3, 4, 5].map((i) => ({ i })), { exact: new Set() })), false, 'five or more');
  assert.equal(wantsMeaning('sapiens', Object.assign([{ i: 1 }], { exact: new Set([1]) })), false, 'a named book');
  assert.equal(wantsMeaning('9780374533557', few), false, 'an ISBN');
  assert.equal(wantsMeaning('mycology', few, { plain: true }), false, 'the plain word search');
  assert.equal(wantsMeaning('mycology', few, { filtered: true }), false, 'a filtered list');
  assert.equal(wantsMeaning('mycology', few, { failed: true }), false, 'a failed load');
  assert.equal(wantsMeaning('', few), false);
  assert.equal(wantsMeaning('mycology', Object.assign([], { before: 4 }), { filtered: true }), false, 'filters hid the matches');
  assert.equal(wantsMeaning('mycology', Object.assign([{ i: 1 }], { exact: new Set(), before: 1 })), true, 'refine always counts what it had');
});

test('adds only shelf books that share a topic with the list, at most enough to make five, never a found one', () => {
  const found = orderedSearch(core, ix, 'mycology');
  assert.ok(found.length > 0 && found.length < 5, `mycology finds ${found.length}`);
  const have = new Set(found.map((b) => b.i));
  // Every other row, as if all were close in meaning.
  const near = rows.map((_, i) => [i, 0.9]);
  const add = meaningRows(core, found, near);
  assert.ok(add.length > 0 && add.length <= 5 - found.length);
  const topics = new Set(found.flatMap((b) => rows[b.i].topics));
  for (const i of add) {
    assert.ok(!have.has(i), 'not already listed');
    assert.ok(shelf(i), `${rows[i].id} is a shelf book`);
    assert.ok(rows[i].topics.some((t) => topics.has(t)), `${rows[i].id} shares a topic`);
  }
  assert.deepEqual(meaningRows(core, found, rows.map((_, i) => [i, 0.6])), [], 'below the 0.65 floor');
});

test('a bad answer adds nothing: out-of-range rows, wrong shapes, nothing found and nothing very close', () => {
  const found = orderedSearch(core, ix, 'mycology');
  assert.deepEqual(meaningRows(core, found, [[core.count + 5, 0.99], [-1, 0.99], ['x', 0.99], [3, 'a'], null]), []);
  assert.deepEqual(meaningRows(core, found, null), []);
  const none = Object.assign([], { exact: new Set() });
  assert.deepEqual(meaningRows(core, none, rows.map((_, i) => [i, 0.7])), [], 'words found nothing: 0.72 needed');
});

test('the endpoint is asked once with only the words and the build, and anything but a meaning answer is []', async () => {
  const calls = [];
  const ok = async (url, init) => {
    calls.push([url, init]);
    return new Response(JSON.stringify({ v: 'stoa.meaning.v1', h: 'abc123', near: [[4, 0.8]], used: 'meaning' }));
  };
  assert.deepEqual(await fetchNear('mycology', 'abc123', { fetchImpl: ok }), [[4, 0.8]]);
  assert.equal(calls[0][0], MEANING_URL);
  assert.deepEqual(JSON.parse(calls[0][1].body), { q: 'mycology', h: 'abc123' });
  assert.equal(calls[0][1].credentials, 'omit', 'no cookies: nothing about the reader');
  const reply = (j, status = 200) => async () => new Response(JSON.stringify(j), { status });
  assert.deepEqual(await fetchNear('m', 'abc123', { fetchImpl: reply({ h: 'abc123', near: [], used: 'words', why: 'busy' }) }), []);
  assert.deepEqual(await fetchNear('m', 'abc123', { fetchImpl: reply({ h: 'other1', near: [[1, 0.9]], used: 'meaning' }) }), [], 'another build');
  assert.deepEqual(await fetchNear('m', 'abc123', { fetchImpl: reply({ error: 'x' }, 500) }), []);
  assert.deepEqual(await fetchNear('m', 'abc123', { fetchImpl: async () => Promise.reject(new Error('down')) }), []);
  const slow = (url, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted'))));
  assert.deepEqual(await fetchNear('m', 'abc123', { fetchImpl: slow, ms: 20 }), [], 'a timeout');
});

test('search.js asks only after drawing the words, never inline or for Show more, and labels the rows', () => {
  const js = readFileSync(join(site, 'search.js'), 'utf8');
  assert.match(js, /if \(me === latest && !keep\) meaningAfter\(q, a, me\);/);
  assert.match(js, /if \(inline \|\| !core\?\.h \|\| !wantsMeaning\(/);
  assert.match(js, /'Related books'/);
  assert.match(js, /if \(me !== latest \|\| !pos\.length\) return;/, 'a newer search wins');
});

test('Related topics never counts a meaning row as a word-search book', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(src, /x\.matches\('[^']*\.find-meaning-row[^']*'\)/);
});
