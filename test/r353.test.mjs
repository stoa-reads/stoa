// R3-53 (Juno, Vera B's VB-32): /browse's Topic filter is the 20 genres of genres.json, in its order, by their short
// names, with the old 13 subjects' links still filtering (as the genres that hold their books).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readState, writeState, refine, filtered } from '../site/refine.js';
import { GENRES, genreFrom, SUBJECT_GENRES } from '../shared/discover/genres.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const taxonomy = JSON.parse(read('data/catalog/genres.json')).genres;
const GALLERY_OFF = process.env.STOA_GALLERY === '0';
const from = genreFrom({ subjects: [{ id: 'lives', slug: 'biography-and-memoir' }, { id: 'mind', slug: 'psychology' }, { id: 'arts', slug: 'design' }, { id: 'nature' }, { id: 'business' }], aliases: { biography: 'lives', thinking: 'mind', religion: 'philosophy', craft: 'arts' } });

test('every Topic option on the built /browse is a genres.json short name, all 20 in its order', { skip: GALLERY_OFF && 'the gallery is off: no Reading Room /browse' }, () => {
  const page = read('site/browse/index.html');
  const menu = /<details class="find-tool"><summary>Topic<\/summary>([\s\S]*?)<\/details>/.exec(page)?.[1] || '';
  const opts = [...menu.matchAll(/value="([^"]+)"> ([^<]+)<\/label>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(opts.map(([, t]) => t), taxonomy.map((g) => g.short));
  assert.deepEqual(opts.map(([v]) => v), taxonomy.map((g) => g.id));
  const genres = JSON.parse(/data-genres="([^"]*)"/.exec(page)[1].replace(/&quot;/g, '"'));
  assert.deepEqual(genres.map(([, , s]) => s), taxonomy.map((g) => g.short));
});

test('every old subject maps to genres that exist', () => {
  const ids = new Set(GENRES.map((g) => g.id));
  for (const [s, gs] of Object.entries(SUBJECT_GENRES)) assert.ok(gs.length && gs.every((g) => ids.has(g)), s);
});

test('a subject= link reads as genres: a genre slug or id is itself, an old subject its genres, others drop', () => {
  const s = (v) => readState(new URLSearchParams(`subject=${v}`), [], { genres: { from } });
  assert.deepEqual(s('business').genres, ['strategy']); // the genre slug wins over the old subject
  assert.deepEqual(s('technology').genres, ['ai-and-computing']);
  assert.deepEqual(s('lives').genres, ['biography-and-memoir']);
  assert.deepEqual(s('biography').genres, ['biography-and-memoir']);
  assert.deepEqual(s('mind').genres, ['psychology']);
  assert.deepEqual(s('religion').genres, ['religion']);
  assert.deepEqual(s('nature').genres, ['science', 'adventure']);
  assert.deepEqual(s('design').genres, ['arts-and-literature', 'product-and-design']);
  assert.deepEqual(s('startups,nope').genres, ['startups']);
  assert.deepEqual(s('startups').subjects, []);
});

test('the filter keeps a genre\'s books only, and writes the genre\'s address slug', () => {
  const books = [{ id: 'a', genre: 'strategy' }, { id: 'b', genre: 'startups' }, { id: 'c', genre: '' }];
  const st = { q: '', sort: 'match', subjects: [], genres: ['strategy'], published: '', length: '' };
  assert.deepEqual(refine(books, st).map((b) => b.id), ['a']);
  assert.equal(filtered(st), true);
  const slug = Object.fromEntries(GENRES.map((g) => [g.id, g.slug]));
  assert.equal(writeState(new URLSearchParams(), { ...st, genres: ['strategy', 'ai-and-computing'] }, { genreSlug: slug }).get('subject'), 'business,technology');
});
