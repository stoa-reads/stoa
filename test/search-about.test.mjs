// SPEC-SEARCH §1 (audit S1, V2): a book is found by its Genres v2 genre and sub-genre names, their synonyms and its
// topic tags' synonyms, though none of its own fields holds the word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allBooks, makeIndex, search, shardIndex, shardsFor, genreOf, aboutNames, aboutWords, topicsOf } from '../site/search.js';
import { readGenres } from '../scripts/index.mjs';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const catalog = fileURLToPath(new URL('../data/catalog/', import.meta.url));
const json = (f) => JSON.parse(readFileSync(join(site, f), 'utf8'));
const core = json('search-index.json');
const all = allBooks(json);
const full = makeIndex(all);
const ids = (q) => search(full, q).map((b) => b.id);

test('a topic word finds the books filed under that sub-genre (negotiation, S1)', () => {
  assert.ok(ids('negotiation').includes('never-split-the-difference-voss'), 'no field of the book says "negotiation"; its sub-genre does');
  for (const q of ['negotiation', 'venture capital', 'mathematics', 'stoicism', 'longevity']) assert.ok(ids(q).length, `"${q}" finds books`);
});

test('a synonym finds the same sub-genre (search-synonyms.tsv)', () => {
  const vc = ids('vc');
  assert.ok(vc.length && vc.every((id) => all.find((b) => b.id === id).sub === 'venture-capital'), '"vc" is Venture capital, and nothing else');
  assert.ok(ids('healthspan').every((id) => all.find((b) => b.id === id).sub === 'longevity') && ids('healthspan').length);
});

test('every row carries its genre and sub-genre, from the core alone', () => {
  assert.equal(core.gen.length, core.count * 2);
  const known = new Map(core.genres.map(([id, , , subs]) => [id, new Set(subs.map(([s]) => s))]));
  all.forEach((b, i) => {
    assert.deepEqual(genreOf(core, i), { genre: b.genre, sub: b.sub });
    assert.ok(known.get(b.genre)?.has(b.sub), `${b.id}: ${b.genre}/${b.sub}`);
    assert.deepEqual(b.aboutWords, aboutWords(core, i, b.tags));
    assert.deepEqual(b.aboutNames, aboutNames(core, i));
    assert.deepEqual({ topics: b.topics, genreWords: b.genreWords }, topicsOf(core, i, b.tags));
    assert.deepEqual([...b.genreWords, ...b.topics.slice(0, b.topics.length - b.aboutWords.length)], b.aboutNames, 'genre words, then the sub-genre\'s');
  });
  assert.deepEqual(genreOf({}, 0), { genre: '', sub: '' }, 'a core without genres still reads');
  assert.deepEqual(aboutWords({}, 0, ['x']), []);
  assert.deepEqual(aboutNames({}, 0), []);
});

test('the page (word shards) and the full index agree on topic words', () => {
  for (const q of ['negotiation', 'negotiations', 'vc', 'venture capital', 'healthspan', 'history of mathematics', 'leadership', 'science and nature', 'natural', 'power', 'capital']) {
    const got = search(shardIndex(core, shardsFor(core, q).map((k) => json(`search/w/${k}.json`))), q).map((b) => all[b.i].id);
    assert.deepEqual(got, ids(q), q);
  }
});

test('a synonym for something that does not exist fails the build', () => {
  const dir = (rows) => {
    const d = mkdtempSync(join(tmpdir(), 'syn-'));
    for (const f of ['genres.json', 'genre-map.tsv']) copyFileSync(join(catalog, f), join(d, f));
    writeFileSync(join(d, 'search-synonyms.tsv'), ['# note', 'kind\tkey\twords', ...rows].join('\n') + '\n');
    return d;
  };
  assert.deepEqual(readGenres(dir(['sub\tstartups/venture-capital\tvc, seed funding'])).syn.sub.get('startups/venture-capital'), ['vc', 'seed funding']);
  assert.throws(() => readGenres(dir(['sub\tstartups/venture\tvc'])), /not in genres\.json/);
  assert.throws(() => readGenres(dir(['genre\tstartup\tfounders'])), /not in genres\.json/);
  assert.throws(() => readGenres(dir(['shelf\tstartups\tfounders'])), /kind is genre, sub, tag or alias/);
  assert.throws(() => readGenres(dir(['genre\tstartups\tfounders', 'genre\tstartups\tbuilders'])), /repeated/);
  assert.throws(() => readGenres(dir(['genre\tstartups\tVC!'])), /lowercase words/);
  assert.throws(() => readGenres(dir(['genre\tstartups\t'])), /lowercase words/);
});

test('a small index: names and synonyms match whole, tag synonyms are words; a dead reference fails the build', async () => {
  const { shardedIndex } = await import('../scripts/index.mjs');
  const books = { topics: [{ id: 'business', label: 'Business', books: [] }] };
  const fp = { year: 2000, date: '2000', approx: false, source: 'x', level: 'work' };
  const w = (id, title, tags = []) => ({ id, title, authors: [{ name: 'A Writer' }], first_published: fp, subjects: { home: 'business', also: [] }, tags });
  const works = [w('deal', 'Never Split the Difference'), w('fund', 'Sand Hill Road', ['term sheets']), w('other', 'Plain Title')];
  const taxonomy = [
    { id: 'leadership', label: 'Leadership and management', subs: [['negotiation', 'Negotiation']] },
    { id: 'startups', label: 'Startups and entrepreneurship', subs: [['venture-capital', 'Venture capital']] },
  ];
  const genres = (of, tag = []) => ({ taxonomy, of: new Map(of), syn: { genre: new Map(), sub: new Map([['startups/venture-capital', ['vc']]]), tag: new Map(tag) } });
  const placed = [['deal', { genre: 'leadership', sub: 'negotiation' }], ['fund', { genre: 'startups', sub: 'venture-capital' }]];
  const files = shardedIndex(books, '2026-11-11', works, { genres: genres(placed, [['term sheets', ['fundraising']]]) });
  const core = files['search-index.json'];
  const rows = allBooks((f) => files[f]);
  const find = (q) => search(shardIndex(core, shardsFor(core, q).map((k) => files[`search/w/${k}.json`])), q).map((b) => rows[b.i].id);
  assert.deepEqual(find('negotiation'), ['deal']);
  assert.deepEqual(find('vc'), ['fund']);
  assert.deepEqual(find('fundraising'), ['fund'], 'a tag synonym');
  assert.deepEqual(find('leadership and management'), ['deal'], 'the genre name, whole');
  assert.deepEqual(find('management leadership books'), ['deal'], 'in any order, among other words');
  assert.deepEqual(find('negotiations'), ['deal'], 'a word form of the name');
  // A word of a longer name finds nothing through it (Juno, on #410): "management" alone is not the genre.
  assert.deepEqual(find('management'), []);
  assert.deepEqual(find('capital'), []);
  assert.deepEqual(find('venture capital'), ['fund']);
  assert.deepEqual(genreOf(core, rows.findIndex((b) => b.id === 'other')), { genre: '', sub: '' }, 'a row the map does not place has no genre');
  assert.throws(() => shardedIndex(books, '2026-11-11', works, { genres: genres(placed, [['seed rounds', ['fundraising']]]) }), /no book carries the tag "seed rounds"/);
  assert.throws(() => shardedIndex(books, '2026-11-11', works, { genres: genres([['deal', { genre: 'leadership', sub: 'bargaining' }]]) }), /genres\.json doesn't have/);
  assert.equal(shardedIndex(books, '2026-11-11', works)['search-index.json'].genres, undefined, 'no taxonomy, no genre fields');
});

test('a genre or sub-genre name matches whole, never one word of it (Juno, on #410)', () => {
  const inGenre = (g) => new Set(all.filter((b) => b.genre === g).map((b) => b.id));
  const science = inGenre('science');
  // "natural" used to answer for every Science and nature book through the genre's name.
  assert.ok(ids('natural').length < science.size / 2, `"natural" finds ${ids('natural').length} books`);
  const whole = new Set(ids('science and nature'));
  assert.ok([...science].every((id) => whole.has(id)), 'the whole name finds the genre');
});

test('places (Rhea, argmax #98/#99): English headings only, qualifiers and broken headings dropped, found but never close on their own', async () => {
  const { placeWords } = await import('../scripts/index.mjs');
  const { makeIndex, search, closestBooks, WEIGHTS, CODES } = await import('../site/search-core.js');
  assert.deepEqual(placeWords(['New York (N.Y.)', 'New York', 'États-Unis', 'Estados Unidos', 'N.Y.) Harlem (New York', '(Congo) (Democratic Republic)', 'Oregon Territory']), ['New York', 'Oregon Territory']);
  assert.deepEqual(placeWords(['N.Y. Attica', 'U.S.', 'Washington D.C.']), ['U.S.', 'Washington D.C.'], 'a heading led by a state abbreviation is dropped (Theo, W1)');
  assert.ok(CODES.length <= 16 && CODES.includes(WEIGHTS.place), 'a code of its own, inside a posting\'s four bits');
  const books = [
    { title: 'What Hath God Wrought', places: ['Oregon Territory'], subjects: [], subjectWords: ['history'] },
    { title: 'The Mushroom at the End of the World', tags: ['mushrooms'], subjects: [], subjectWords: [] },
  ];
  const ix = makeIndex(books);
  assert.deepEqual(search(ix, 'oregon').map((b) => b.title), ['What Hath God Wrought'], 'a place finds its book');
  assert.ok(!closestBooks(ix, 'mushroom foraging oregon').some((b) => b.title === 'What Hath God Wrought'), 'but never makes it close');
});
