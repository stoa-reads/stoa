// Sort and filters for /search (site/refine.js; web-sprint/search/PLAN.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readState, writeState, refine, spanOf, publishedLabel, filtered, lengthOf } from '../site/refine.js';
import { allBooks, makeIndex, search, shardIndex, shardsFor } from '../site/search.js';

const site = (p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'));
const books = allBooks(site);
const core = site('search-index.json');
const ids = Object.keys(core.subjects);
const now = new Date(Date.UTC(2026, 10, 4));

test('the URL holds the state; defaults stay out, unknown values are dropped, old links still work', () => {
  const s = readState(new URLSearchParams('q=war&sort=new&subject=history,nope,lives&published=1900s'), ids);
  assert.deepEqual(s, { q: 'war', sort: 'new', subjects: ['history', 'lives'], published: '1900s', length: '' });
  assert.equal(writeState(new URLSearchParams('words=1'), s).toString(), 'words=1&q=war&sort=new&subject=history%2Clives&published=1900s');
  // A link from before subjects v2 still works: its old ids read as the new ones, once each.
  const old = readState(new URLSearchParams('subject=biography,thinking,lives'), ids, { renamed: { biography: 'lives', thinking: 'mind' } });
  assert.deepEqual(old.subjects, ['lives', 'mind']);
  const plain = readState(new URLSearchParams('q=spqr'), ids);
  assert.deepEqual(plain, { q: 'spqr', sort: 'match', subjects: [], published: '', length: '' });
  assert.equal(writeState(new URLSearchParams(), plain).toString(), 'q=spqr');
  assert.equal(readState(new URLSearchParams('sort=rank'), ids).sort, 'match', 'no Stoa ranking sort until the export is on the site');
  assert.equal(readState(new URLSearchParams('sort=rank'), ids, { ranked: true }).sort, 'rank');
  assert.equal(readState(new URLSearchParams('published=1999-1990'), ids).published, '', 'a backwards range is ignored');
  assert.equal(filtered(plain), false);
});

test('published windows: buckets, year ranges from the query reading step, recent is 24 months (WS-5)', () => {
  assert.deepEqual(spanOf('recent', now), ['2024-11', '9999-12']);
  assert.deepEqual(spanOf('1900s'), ['1900-01', '1999-12']);
  assert.deepEqual(spanOf('2015-'), ['2015-01', '9999-12']);
  assert.deepEqual(spanOf('-1989'), ['0000-01', '1989-12']);
  assert.deepEqual(spanOf('1970-1979'), ['1970-01', '1979-12']);
  assert.equal(spanOf('soon'), null);
  assert.equal(publishedLabel('1970-1979'), 'Published 1970–1979');
  assert.equal(publishedLabel('2015-'), 'Published since 2015');
  assert.equal(publishedLabel('2000'), 'Since 2000');
});

test('filters combine: any chosen subject AND the published window; the list keeps its flags', () => {
  const ix = makeIndex(books);
  const found = search(ix, 'war');
  const s = { q: 'war', sort: 'match', subjects: ['history', 'politics'], published: '1900s' };
  const out = refine(found, s, { now });
  assert.ok(out.length > 0 && out.length < found.length);
  for (const b of out) {
    assert.ok(b.subjects.some((x) => x === 'history' || x === 'politics'));
    const y = String(b.pub || b.year).slice(0, 4);
    assert.ok(y >= '1900' && y <= '1999', `${b.title} ${y}`);
  }
  assert.deepEqual([...out], [...found].filter((b) => out.includes(b)), 'relevance order is kept');
  assert.equal(out.before, found.length);
  const partial = search(ix, 'stoic pschology');
  assert.equal(refine(partial, { ...s, subjects: [], published: '' }).partial, partial.partial);
});

test('Newest sorts by first published, but an exact title or author stays first', () => {
  const ix = makeIndex(books);
  const found = search(ix, 'grant');
  const out = refine(found, { q: 'grant', sort: 'new', subjects: [], published: '' }, { exact: found.exact });
  assert.equal(out[0].id, 'grant', 'the book called Grant stays first');
  const rest = out.slice(out.findIndex((b) => !found.exact.has(b.i)));
  for (let k = 1; k < rest.length; k++) assert.ok(String(rest[k - 1].pub || rest[k - 1].year).slice(0, 7) >= String(rest[k].pub || rest[k].year).slice(0, 7));
  const holland = search(ix, 'tom holland');
  assert.ok(holland.length && [...holland].every((b) => holland.exact.has(b.i)), 'every Tom Holland book is an exact author match');
});

test('Stoa ranking: argmax order first, unranked after in relevance order; never computed here', () => {
  const ix = makeIndex(books);
  const found = search(ix, 'history');
  const order = new Map([[found[5].id, 1], [found[9].id, 2]]);
  const out = refine(found, { q: 'history', sort: 'rank', subjects: [], published: '' }, { ranking: { order } });
  // A book titled exactly what was typed stays first in every sort (refine.js): wide net W3b added Felix Gilbert's History.
  const lead = out.filter((b) => found.exactTitle?.has(b.i) || found.exact?.has(b.i));
  const rest = out.slice(lead.length);
  assert.deepEqual(rest.slice(0, 2).map((b) => b.id), [found[5].id, found[9].id]);
  assert.deepEqual(rest.slice(2), found.filter((b) => !order.has(b.id) && !lead.includes(b)));
  assert.doesNotMatch(readFileSync(new URL('../site/refine.js', import.meta.url), 'utf8'), /score|quality|weight/i, 'no ranking is made on the site');
});

test('the sharded page filters its stubs as the full index filters rows', () => {
  const q = 'war';
  const got = shardsFor(core, q).map((k) => site(`search/w/${k}.json`));
  const viaShards = search(shardIndex(core, got), q);
  const full = search(makeIndex(books), q);
  const s = { q, sort: 'new', subjects: ['history'], published: '1900s' };
  assert.deepEqual(refine(viaShards, s, { now, exact: viaShards.exact }).map((b) => b.i), refine(full, s, { now, exact: full.exact }).map((b) => b.i));
});

test('the query reading step: nothing over an exact match, dates only when asked, subjects only offered (Sage, AC J2)', async () => {
  const { planReading } = await import('../site/refine.js');
  const ix = makeIndex(books);
  const s = { q: '', sort: 'match', subjects: [], published: '' };
  const deep = search(ix, 'deep work');
  assert.deepEqual(planReading('deep work', deep, s, { filters: { subject: 'arts' } }, ids), { apply: {}, offer: [], unsupported: [] }, 'an exact title is never filtered');
  for (const q of ['the power of habit', 'a mind for numbers']) {
    const p = planReading(q, search(ix, q), s, { filters: { subject: q.includes('habit') ? 'politics' : 'mind' } }, ids);
    assert.deepEqual(p.apply, {}, `${q}: a subject read from a title is never applied`);
  }
  const p = planReading('economics since 2015', search(ix, 'economics since 2015'), s, { filters: { subject: 'economics', published: '2015-' }, unsupported: ['accessible'] }, ids);
  assert.deepEqual(p, { apply: { published: '2015-' }, offer: ['economics'], unsupported: ['accessible'] });
  assert.deepEqual(planReading('roman history', search(ix, 'roman history'), s, { filters: { published: 'recent' } }, ids).apply, {}, 'no date unless the words ask for one');
  assert.deepEqual(planReading('war', search(ix, 'war'), s, { filters: { subject: 'nope' } }, ids).offer, [], 'unknown subjects are dropped');
});

test('Reading Room filters (SPEC-RR-SEARCH.md §2): Length, This year, Last 5 years, Before 2000, and A to Z', () => {
  const s = readState(new URLSearchParams('q=war&length=medium&published=5y&sort=az'), ids);
  assert.deepEqual(s, { q: 'war', sort: 'az', subjects: [], published: '5y', length: 'medium' });
  assert.equal(writeState(new URLSearchParams(), s).toString(), 'q=war&sort=az&published=5y&length=medium');
  assert.equal(readState(new URLSearchParams('length=huge'), ids).length, '', 'an unknown length is dropped');
  assert.equal(filtered({ subjects: [], published: '', length: 'long' }), true);
  assert.deepEqual(spanOf('year', now), ['2026-01', '9999-12']);
  assert.deepEqual(spanOf('5y', now), ['2021-11', '9999-12']);
  assert.deepEqual(spanOf('pre2000'), ['0000-01', '1999-12']);
  assert.equal(publishedLabel('5y'), 'Last 5 years');
  assert.equal(lengthOf(249), 'short');
  assert.equal(lengthOf(250), 'medium');
  assert.equal(lengthOf(450), 'medium');
  assert.equal(lengthOf(451), 'long');
  assert.equal(lengthOf(0), '');
  const books = [
    { i: 0, title: 'Zebra', len: 'short', year: '2001' },
    { i: 1, title: 'Apple', len: 'medium', year: '2020' },
    { i: 2, title: 'Mango', len: 'medium', year: '1999' },
    { i: 3, title: 'Kiwi', len: '', year: '2024' },
  ];
  const az = new Map([[1, 0], [3, 1], [2, 2], [0, 3]]);
  const st = { subjects: [], published: '', length: '', sort: 'az' };
  assert.deepEqual(refine(books, st, { titleOrder: az, idOf: (b) => b.i }).map((b) => b.title), ['Apple', 'Kiwi', 'Mango', 'Zebra']);
  assert.deepEqual(refine(books, { ...st, length: 'medium' }, { titleOrder: az, idOf: (b) => b.i }).map((b) => b.title), ['Apple', 'Mango']);
  // Highly ranked with no query: the ranked books in argmax's order, then the rest newest first.
  const ranking = { order: new Map([[2, 1]]) };
  assert.deepEqual(refine(books, { ...st, sort: 'rank' }, { ranking, idOf: (b) => b.i, tail: 'new' }).map((b) => b.title), ['Mango', 'Kiwi', 'Apple', 'Zebra']);
});

test('S9: a genre slug in a link reads as the ids it holds, and search.js passes slugs, not the id→slug map, as renames', () => {
  const s = readState(new URLSearchParams('subject=lives,biography-and-memoir,science-and-nature'), ['lives', 'science', 'nature', 'history'], { renamed: { 'biography-and-memoir': ['lives'], 'science-and-nature': ['science', 'nature'] } });
  assert.deepEqual(s.subjects, ['lives', 'science', 'nature']);
  const src = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /renamed: G\?\.subjects/);
  assert.equal((src.match(/renamed: slugIds\(\)/g) || []).length, 2);
});

test('Newest: an exact title leads an exact author (Theo, Nov 15)', () => {
  const b = (i, id, pub) => ({ i, id, pub, subjects: [] });
  const found = [b(0, 'by-author-new', '2026-10'), b(1, 'titled', '1990-01'), b(2, 'other', '2025-01')];
  found.exact = new Set([0, 1]);
  found.exactTitle = new Set([1]);
  const out = refine(found, { q: 'grant', sort: 'new', subjects: [], published: '' }, { exact: found.exact });
  assert.deepEqual(out.map((x) => x.id), ['titled', 'by-author-new', 'other']);
  assert.deepEqual([...out.exactTitle], [1]);
});
