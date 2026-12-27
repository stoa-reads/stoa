// SPEC-SEARCH §2: the word search finds the books and Stoa's engine orders them (site/search-order.js over
// site/rec/search-rank.js). The page ranks index stubs, so everything the engine needs comes from the core and the
// word files: the field each word matched, the row's topics and tags, and its standing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allBooks, search, shardIndex, shardsFor } from '../site/search-core.js';
import { orderedSearch, orderShards, orderTexts, standingOf, tagsOf, aliasesOf } from '../site/search-order.js';
import { readGenres } from '../scripts/index.mjs';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const json = (f) => JSON.parse(readFileSync(join(site, f), 'utf8'));
const core = json('search-index.json');
const ix = shardIndex(core, readdirSync(join(site, 'search/w')).map((f) => json(`search/w/${f}`)));
const rows = allBooks(json);
const order = (q, o) => orderedSearch(core, ix, q, o);
const ids = (q, o) => order(q, o).map((b) => rows[b.i].id);

test('search-order.js is pure: no DOM, network or storage, and no model', () => {
  const code = readFileSync(join(site, 'search-order.js'), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
  for (const banned of ['document', 'window', 'fetch(', 'location', 'localStorage', 'sessionStorage', 'navigator', 'XMLHttpRequest'])
    assert.ok(!code.includes(banned), `uses ${banned}`);
  const from = [...code.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
  assert.deepEqual(from, ['./search-core.js', './rec-web/search-rank.js']);
});

test('the engine orders the same books the word search finds, and keeps its flags', () => {
  for (const q of ['negotiation', 'stoicism', 'the power broker', 'kahneman', 'roman empire']) {
    const found = search(ix, q);
    const out = order(q);
    assert.deepEqual([...out.map((b) => b.i)].sort((a, b) => a - b), [...found.map((b) => b.i)].sort((a, b) => a - b), q);
    assert.equal(Boolean(out.partial), Boolean(found.partial), q);
    assert.ok(out.every((b) => b === ix.books[b.i]), 'the same stubs, not copies');
  }
  assert.equal(ids('the power broker')[0], 'the-power-broker');
  assert.equal(order('xqzzy').length, 0);
  // A title word beats a surname for one typed word (Juno on #421; engine 28): The Power Broker, not Samantha Power.
  // From wide net W3b, Steven Lukes' book titled exactly Power leads, and The Power Broker follows it.
  assert.deepEqual(ids('power').slice(0, 2), ['power-lukes', 'the-power-broker']);
  assert.equal(ids('kahneman thinking')[0], 'thinking-fast-and-slow');
});

test('a list that matches only part of the query keeps the word search’s order (Vera, #429)', () => {
  for (const q of ['bitcoin startup', 'sleep leadership', 'sapiens business']) {
    const found = search(ix, q);
    assert.ok(found.partial, q);
    assert.deepEqual(order(q).map((b) => b.i), found.map((b) => b.i), q);
    assert.deepEqual(order(q, { plain: true }).map((b) => b.i), search(ix, q, { exact: true }).map((b) => b.i), `${q}, plain`);
    assert.equal(order(q).partial, true);
  }
  // The Nov 23 intake added The Cult of We (WeWork), a startup history that ranks high, so the two classics
  // are now among the first three rather than the first two. The Dec 27 classics intake (argmax #272) added
  // The $100 Startup, so they are among the first four.
  for (const id of ['bitcoin-standard-ammous', 'lean-startup-ries']) assert.ok(ids('bitcoin startup').slice(0, 4).includes(id), id);
});

test('a word Stoa does not have is not read as a different word (Rhea, #429)', () => {
  // Four letters with one changed, or six that fit the start of a longer word, are words of their own.
  for (const q of ['okrs', 'saas', 'czarist']) {
    const found = search(ix, q);
    assert.equal(found.meant, undefined, q);
    assert.equal(found.length, 0, q);
  }
  // "ussr" is a word Stoa has now (a book's Open Library place, as written): found as itself, never read as "user".
  assert.equal(search(ix, 'ussr').meant, undefined);
  assert.ok(search(ix, 'ussr').length > 0);
  assert.ok(!search(ix, 'czarist union').meant);
  assert.deepEqual(search(ix, 'czarist union').missed, ['czarist']);
  // Real slips are still read: a swap in a short word, a dropped letter, a slip in the start of a long word.
  assert.equal(search(ix, 'gusn').meant, 'guns');
  assert.equal(search(ix, 'stocism').meant, 'stoicism');
  assert.equal(search(ix, 'kahnemn').meant, 'kahneman');
  assert.equal(search(ix, 'pschology').meant, 'psychology');
});

test('a typed word that finds nothing and is read as an alias takes the alias list’s flags', () => {
  // "czarist", not "tsarist": the catalog has The End of Tsarist Russia now (Theo, recent-gap sweep).
  // "soviet" was the missing word here until the catalog tagged its Soviet history (Theo, #443).
  // "tzar", not "czar": from wide net W3a "czar" finds car and care titles by spelling (Theo, Nov 21).
  const c = { ...core, alias: { ww2: 'second world war', tzar: 'czarist union' } };
  const full = orderedSearch(c, ix, 'ww2');
  assert.equal(full.ask, 'second world war');
  assert.ok(full.length > 5 && !full.partial);
  const part = orderedSearch(c, ix, 'tzar');
  assert.equal(part.ask, 'czarist union');
  assert.equal(part.partial, true, 'the page says these are the closest');
  assert.deepEqual(part.missed, ['czarist']);
  assert.deepEqual(part.map((b) => b.i), search(ix, 'czarist union').map((b) => b.i));
});

test('an ask is read without its frame, and the page is told what it was read as', () => {
  const out = order('how to run a startup');
  assert.equal(out.ask, 'startup');
  assert.ok(out.length > 5);
  assert.ok(out.slice(0, 5).every((b) => rows[b.i].genre === 'startups'), 'the first five are startup books');
  assert.deepEqual(orderTexts(core, 'how to run a startup'), ['how to run a startup', 'startup']);
  assert.deepEqual(orderTexts(core, 'stoicism'), ['stoicism']);
  // The ask's words may live in other word files than the typed words: both sets are fetched.
  for (const k of shardsFor(core, 'startup')) assert.ok(orderShards(core, 'how to run a startup').includes(k));
  for (const k of shardsFor(core, 'how to run a startup')) assert.ok(orderShards(core, 'how to run a startup').includes(k));
  assert.equal(new Set(orderShards(core, 'how to run a startup')).size, orderShards(core, 'how to run a startup').length);
});

test('plain: the exact words, no ask and no typo forgiven, still in the engine order', () => {
  const out = order('how to run a startup', { plain: true });
  assert.equal(out.ask, undefined);
  assert.equal(order('thinking fast and slwo')[0] && rows[order('thinking fast and slwo')[0].i].id, 'thinking-fast-and-slow');
  assert.ok(!ids('thinking fast and slwo', { plain: true }).includes('thinking-fast-and-slow') || order('thinking fast and slwo', { plain: true }).partial);
});

test('search() says which field each word matched, one per word, for the engine', () => {
  const found = search(ix, 'kahneman thinking');
  const i = rows.findIndex((b) => b.id === 'thinking-fast-and-slow');
  assert.deepEqual(found.words, ['kahneman', 'thinking']);
  assert.deepEqual(found.hits.get(i), ['author', 'title']);
  // The start of a longer surname is not the author: "longer" in Longerich counts for nothing.
  const long = search(ix, 'longer');
  for (const b of long) if (/Longerich/.test(rows[b.i].authors) && !/longer/i.test(rows[b.i].title)) assert.notEqual(long.hits.get(b.i)[0], 'author');
  const tagged = search(ix, 'negotiation');
  assert.ok(tagged.length && tagged.every((b) => tagged.hits.get(b.i).length === 1));
});

test('standing, tags and aliases come from the core alone', () => {
  assert.equal(core.shf.length, core.count);
  assert.ok(core.top.length > 0 && core.top.every((i) => core.rank[i] != null), 'the top tier is ranked rows');
  const top = core.top[0];
  assert.deepEqual(standingOf(core, top), { rank: core.rank[top], top: true, pick: top < core.picks, shelf: core.shf[top] === '1' });
  assert.deepEqual(standingOf({ picks: 0 }, 3), { rank: null, top: false, pick: false, shelf: false });
  for (const [i, ks] of Object.entries(core.tg)) {
    assert.deepEqual(tagsOf(core, Number(i)), ks.map((k) => core.tagv[k]));
    assert.deepEqual([...tagsOf(core, Number(i))].sort(), [...(rows[i].tags || [])].sort(), `row ${i}`);
  }
  assert.equal(Object.keys(core.tg).length, rows.filter((b) => b.tags?.length).length);
  // A stub carries its subject words as a full row does, so a subject name that is also a title word counts.
  for (const i of [0, 9, 40, 500, core.count - 1]) assert.deepEqual(ix.books[i].subjectWords, rows[i].subjectWords, `row ${i}`);
  assert.match(readFileSync(join(site, 'search-order.js'), 'utf8'), /subjectWords: b\.subjectWords \|\| \[\]/);
  assert.deepEqual(tagsOf(core, -1), []);
  assert.deepEqual(aliasesOf({}), {});
  assert.deepEqual(aliasesOf(core), core.alias);
});

test('search-synonyms.tsv takes an alias row: another name, read as the catalog’s words', async () => {
  const { mkdtempSync, writeFileSync, copyFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const catalog = fileURLToPath(new URL('../data/catalog/', import.meta.url));
  const dir = (rows) => {
    const d = mkdtempSync(join(tmpdir(), 'alias-'));
    for (const f of ['genres.json', 'genre-map.tsv']) copyFileSync(join(catalog, f), join(d, f));
    writeFileSync(join(d, 'search-synonyms.tsv'), ['kind\tkey\twords', ...rows].join('\n') + '\n');
    return d;
  };
  assert.deepEqual(readGenres(dir(['alias\tww2\tsecond world war'])).syn.alias.get('ww2'), ['second world war']);
  assert.throws(() => readGenres(dir(['alias\tWW2!\tsecond world war'])), /lowercase words/);
});

test('the page searches through the order: suggestions, the sheet, the results list and Ask’s no-fit fallback (R3-79)', () => {
  const js = readFileSync(join(site, 'search.js'), 'utf8');
  assert.equal([...js.matchAll(/orderedSearch\(c, ix, q/g)].length, 4);
  assert.doesNotMatch(js, /: search\(ix, q, \{ exact/, 'no list is left in word-search order');
});

test('a place alone never outranks a title: a book named for the place leads, place-only matches follow (Vera, #448)', () => {
  const titles = (q) => orderedSearch(core, ix, q).map((b) => ix.titles[b.i]);
  for (const [q, first] of [['new york', 'new york'], ['paris', 'paris'], ['london', 'london'], ['mexico', 'mexico'], ['africa', 'africa']]) {
    const t = titles(q);
    const list = orderedSearch(core, ix, q);
    const fields = search(ix, q).hits;
    const placeOnly = (b) => (fields.get(b.i) || []).every((f) => f === 'place');
    // Named for the place: the place's own name as a word of the title ("parisian" is a word form, not the name).
    // A possessive is the name too: "londons triumph" is London's Triumph (wide net W3a).
    const named = t.filter((x) => new RegExp(`(^| )${first}s?( |$)`).test(x));
    assert.ok(named.length, q);
    // Every book with the place in its title comes before every book that has it only as a place. From wide net W3c,
    // a ranked book with the place in its subtitle (Hotel Exile: Paris in the Shadow of War) may come between them.
    const lastNamed = Math.max(...named.map((x) => t.lastIndexOf(x)));
    const firstPlaceOnly = list.findIndex(placeOnly);
    assert.ok(firstPlaceOnly < 0 || lastNamed < firstPlaceOnly, `${q}: a place-only match before a titled book`);
    assert.ok(!placeOnly(list[0]), `${q}: the first book names the place`);
  }
  // A place-only book is still found.
  assert.ok(titles('oregon').length > 0);
});

test('engine 37 on the page path: "andy grove" leads with Grove, and a why line lifts The Ghost Map for "london"', () => {
  const grove = ids('andy grove');
  assert.equal(grove[0], 'high-output-management-grove');
  assert.ok(grove.indexOf('daughters-of-the-bamboo-grove-demick') > 1, 'the Bamboo Grove follows both of his books');
  // The why line lifts it over every place-only match; the books with London in the title or subtitle still lead
  // (wide net W2 added several, so a fixed top five no longer says this; W3a and W3c added more, so the bound is 25).
  for (const [q, id] of [['london', 'the-ghost-map'], ['new york', 'the-power-broker']]) {
    const list = ids(q);
    const at = list.indexOf(id);
    const found = search(ix, q);
    const placeOnly = new Set([...found.hits].filter(([, f]) => f.every((x) => x === 'place')).map(([i]) => rows[i].id));
    assert.ok(at >= 0 && at < 25, `${q}: near the top`);
    assert.ok(list.slice(0, at).every((x) => !placeOnly.has(x)), `${q}: no place-only match before it`);
  }
});

test('an exact author name finds that author, never a near neighbour by spelling (Rhea, Nov 13)', () => {
  const found = search(ix, 'robert caro');
  assert.equal(found.meant, undefined);
  assert.ok(found.length > 0);
  for (const b of found.slice(0, 3)) assert.match(rows[b.i].authors, /Caro/);
  // The fallback still serves a misspelt name.
  // "cairo" is a word Stoa has now (wide net W2), so the slip to read is one that isn't a word: two letters swapped.
  assert.equal(search(ix, 'robert caor').meant, 'robert caro');
});
