// Genres v2 page switch (sprint 4 item 7): the fields the genre pages, Home and
// Discover read from data/catalog/genres.json. short, lede, lead and tile per genre, and replaces where a genre
// keeps an old subject's address (GENRES-COPY.md, approved by Juno 03:52 UTC).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SUBJECTS_V2 } from '../shared/discover/subjects.mjs';

const cfg = JSON.parse(readFileSync(new URL('../data/catalog/genres.json', import.meta.url), 'utf8'));
const [head, ...rows] = readFileSync(new URL('../data/catalog/genre-map.tsv', import.meta.url), 'utf8').trim().split('\n').map((l) => l.split('\t'));
const col = Object.fromEntries(head.map((c, i) => [c, i]));
const map = new Map(rows.map((r) => [r[col.id], { genre: r[col.genre], sub: r[col.sub], shelf: r[col.now] === 'shelf' }]));

test('every genre has a short name, a lede, a lead flag and a tile book', () => {
  for (const g of cfg.genres) {
    assert.ok(typeof g.short === 'string' && g.short.length > 0 && g.short.length <= 12, `${g.id}: short is 1 to 12 characters`);
    assert.equal(typeof g.lead, 'boolean', `${g.id}: lead is true or false`);
    assert.equal(typeof g.tile, 'string', `${g.id}: tile is a book id`);
  }
});

test('the lead flag marks exactly the first eight genres, in Discover order', () => {
  assert.deepEqual(cfg.genres.map((g) => g.lead), cfg.genres.map((_, i) => i < 8));
});

test('short names and ledes are unique', () => {
  for (const k of ['short', 'lede']) assert.equal(new Set(cfg.genres.map((g) => g[k])).size, cfg.genres.length, `${k} repeats`);
});

test('a lede is one plain sentence: capital start, one full stop at the end, no second person or "our", no praise words', () => {
  for (const { id, lede } of cfg.genres) {
    assert.match(lede, /^[A-Z]/, `${id}: starts with a capital`);
    assert.match(lede, /[^.]\.$/, `${id}: ends with one full stop`);
    assert.equal(lede.slice(0, -1).includes('. '), false, `${id}: one sentence`);
    assert.ok(lede.length <= 120, `${id}: at most 120 characters`);
    assert.doesNotMatch(lede, /\b(our|you|your|I|my)\b/, `${id}: no second person or "our"` /* "how we live" is kept from the Technology lede */);
    assert.doesNotMatch(lede, /\b(best|great|greatest|essential|must-read|masterpiece|brilliant|well)\b/i, `${id}: no praise words`);
  }
});

test('the tile book is already on its genre\'s shelf (nothing is promoted to fill a tile)', () => {
  for (const g of cfg.genres) {
    const m = map.get(g.tile);
    assert.ok(m, `${g.id}: tile ${g.tile} is in genre-map.tsv`);
    assert.equal(m.genre, g.id, `${g.id}: tile ${g.tile} is filed under ${m.genre}`);
    assert.equal(m.shelf, true, `${g.id}: tile ${g.tile} is search-only`);
  }
});

test('replaces names old subjects, each at most once; the two that are not kept are Nature and travel, and Design and the arts', () => {
  const old = new Set(SUBJECTS_V2.map((s) => s.id));
  const used = cfg.genres.filter((g) => g.replaces).map((g) => g.replaces);
  for (const r of used) assert.ok(old.has(r), `replaces ${r} is not an old subject`);
  assert.equal(new Set(used).size, used.length, 'an old subject is replaced twice');
  assert.deepEqual([...old].filter((id) => !used.includes(id)).sort(), ['arts', 'nature']);
});

test('no sub-genre id clashes with the listing paths a genre page already uses (/f/..., /page/N)', () => {
  for (const g of cfg.genres) for (const [id] of g.subs) assert.ok(!['f', 'page'].includes(id), `${g.id}/${id}`);
});
