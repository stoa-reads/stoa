// Related topics in search results (SPEC-SEARCH-BAR §5 and §13; Rhea's RELATED-TOPICS-HANDOFF.md, Nov 12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { relatedTopics, topicRows, subKey, closestTopics, genreOf } from '../shared/discover/related-topics.js';
import { relatedTopicsJson } from '../scripts/books.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const GALLERY = process.env.STOA_GALLERY !== '0';

const page = (label, parent = 'History', n = 10) => ({ href: `/subject/x/${label}`, label, parent, n });
const related = {
  subs: { 'history/ancient': ['history/world', 'history/military'], 'history/modern': ['history/world'] },
  pages: { 'history/ancient': page('Ancient'), 'history/world': page('World'), 'history/military': page('Military', 'History', 1), 'history/modern': page('Modern'), 'science/physics': page('Physics', 'Science and nature', 7) },
};
const b = (genre, sub) => ({ genre, sub });

test('the table first, in its order, then the results’ sub-genres by count; never the lead; at most three', () => {
  const results = [b('history', 'ancient'), b('science', 'physics'), b('history', 'modern'), b('history', 'modern'), b('science', 'physics'), b('science', 'physics')];
  assert.deepEqual(relatedTopics(results, related), ['history/world', 'history/military', 'science/physics']);
  assert.deepEqual(relatedTopics(results, related, 'history/ancient', 2), ['history/world', 'history/military']);
  // The lead from the query (a named topic) instead of the top result.
  assert.deepEqual(relatedTopics([b('science', 'physics'), b('history', 'ancient')], related, 'history/modern'), ['history/world', 'science/physics', 'history/ancient']);
});

test('drawn only with two or more, only sub-genres with a page, only from the first twenty results', () => {
  assert.deepEqual(relatedTopics([b('history', 'modern')], related), []);
  assert.deepEqual(relatedTopics([b('history', 'modern'), b('science', 'nope')], related), []);
  const late = [b('science', 'physics'), ...Array.from({ length: 19 }, () => b('science', 'physics')), b('history', 'modern')];
  assert.deepEqual(relatedTopics(late, related), []);
  assert.deepEqual(relatedTopics([], related), []);
  assert.deepEqual(relatedTopics([b('', '')], null), []);
  assert.equal(subKey({ genre: 'history' }), '');
});

test('each row: the name, then "{n} books in {genre}" (Juno on #458)', () => {
  assert.deepEqual(topicRows(['science/physics', 'history/military'], related), [
    { href: '/subject/x/Physics', label: 'Physics', meta: '7 books in Science and nature' },
    { href: '/subject/x/Military', label: 'Military', meta: '1 book in History' },
  ]);
});

test('the served file: neighbours only where both pages exist, and every page with its picks, as the page counts them (Vera on #458)', () => {
  const pages = [
    { slug: 'history', genre: 'history', rows: [1, 2, 3] },
    { slug: 'history/ancient', genre: 'history', sub: 'ancient', label: 'Ancient', parent: { label: 'History' }, rows: [1, 2] },
    { slug: 'history/world', genre: 'history', sub: 'world', label: 'World', parent: { label: 'History' }, rows: [1, 2, 3, { more: true }] },
    { slug: 'history/late', genre: 'history', sub: 'late', label: 'Late', parent: { label: 'History' }, rows: [{ more: true }] },
  ];
  // A name that can't stand alone takes its genre: World is "World history" here, as in the like reasons.
  const table = { source: 'like-1', subs: { 'history/ancient': [{ sub: 'history/world', picks: 4 }, { sub: 'history/gone', picks: 3 }, { sub: 'history/late', picks: 3 }], 'history/gone': [{ sub: 'history/world', picks: 3 }] } };
  assert.deepEqual(JSON.parse(relatedTopicsJson(table, pages)), {
    v: 1,
    source: 'like-1',
    subs: { 'history/ancient': ['history/world'], 'history/gone': ['history/world'] },
    pages: { 'history/ancient': { href: '/subject/history/ancient', label: 'Ancient history', parent: 'History', n: 2 }, 'history/world': { href: '/subject/history/world', label: 'World history', parent: 'History', n: 3 } },
  });
});

test('the built /related-topics.json names only real sub-genre pages, from Rhea’s table', { skip: !GALLERY }, () => {
  const j = JSON.parse(read('site/related-topics.json'));
  const table = JSON.parse(read('data/related-topics.json'));
  assert.equal(j.source, table.source);
  assert.ok(Object.keys(j.subs).length >= 30, 'most of the table survives');
  for (const [k, list] of Object.entries(j.subs)) for (const s of list) assert.ok(j.pages[s], `${k} → ${s}`);
  for (const p of Object.values(j.pages)) {
    assert.ok(existsSync(new URL(`../site${p.href}/index.html`, import.meta.url)), p.href);
    assert.ok(Number.isInteger(p.n) && p.n > 0 && p.label && p.parent, p.href);
  }
  for (const k of ['history/modern', 'history/world', 'history/military']) if (j.pages[k]) assert.match(j.pages[k].label, / history$/, k);
});

test('the results page draws it after the fifth book, once, and the label never says how the list was made', () => {
  const js = read('site/search.js');
  assert.match(js, /import \{ relatedTopics, topicRows, closestTopics, genreOf \} from '\.\/related-topics\.js';/);
  assert.match(js, /relatedAfter\(state4 === 'results' && q && !state\.subjects\.length && !state\.genres\?\.length \? found : \[\], shown\.length\);/);
  assert.match(js, /books\[Math\.min\(5, books\.length\) - 1\]/);
  assert.match(js, /textContent: 'Related topics'/);
  const shared = read('shared/discover/related-topics.js');
  const block = js.slice(js.indexOf('const relatedAfter = '), js.indexOf('const groupsAfter = '));
  for (const src of [block, shared]) assert.doesNotMatch(src, /readers who|popular|people also|Topic, in|·/i);
  // The meta line under the name, 14 px muted, and the whole row a link at least 44 px tall (Juno on #458).
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.rs-rel \.rs-au a\{flex-direction:column;align-items:flex-start;justify-content:center;min-height:44px;padding:8px 0\}/);
  assert.match(css, /\.rs-rel-m\{color:var\(--mut\);font-size:14px;line-height:20px\}/);
  assert.equal(read('site/related-topics.js'), shared, 'served copy');
});

// Search step 5 (SPEC-SEARCH-BAR §5, §13): Closest topics on a no-results page, and More in {genre} at the list's end.
test('Closest topics: the book’s table neighbours, then its sibling sub-genres, biggest first; never one lonely link', () => {
  const rel = {
    subs: { 'history/war': ['history/world', 'politics/power'] },
    pages: {
      'history/war': { href: '/subject/history/war', label: 'Military history', parent: 'History', n: 90 },
      'history/world': { href: '/subject/history/world', label: 'World history', parent: 'History', n: 70 },
      'history/ancient': { href: '/subject/history/ancient', label: 'Ancient history', parent: 'History', n: 40 },
      'history/modern': { href: '/subject/history/modern', label: 'Modern history', parent: 'History', n: 50 },
      'politics/power': { href: '/subject/politics/power', label: 'Power', parent: 'Politics', n: 9 },
    },
  };
  assert.deepEqual(closestTopics({ genre: 'history', sub: 'war' }, rel), ['history/world', 'politics/power', 'history/modern']);
  assert.deepEqual(closestTopics({ genre: 'history', sub: 'war' }, rel, 5), ['history/world', 'politics/power', 'history/modern', 'history/ancient']);
  // No table row: the siblings carry it, biggest first.
  assert.deepEqual(closestTopics({ genre: 'history', sub: 'ancient' }, rel), ['history/war', 'history/world', 'history/modern']);
  // One sibling only, or no book: not drawn.
  assert.deepEqual(closestTopics({ genre: 'politics', sub: 'power' }, { pages: { 'politics/power': rel.pages['politics/power'], 'politics/x': rel.pages['politics/power'] } }), []);
  assert.deepEqual(closestTopics(undefined, rel), []);
  assert.deepEqual(closestTopics({ genre: 'history', sub: '' }, rel), []);
});

test('More in {genre}: the genre’s page and name, read from its sub-genre pages, even where the genre lives under another address', () => {
  const rel = { pages: { 'ai-and-computing/artificial-intelligence': { href: '/subject/technology/artificial-intelligence', label: 'Artificial intelligence', parent: 'AI and computing', n: 12 } } };
  assert.deepEqual(genreOf({ genre: 'ai-and-computing', sub: 'x' }, rel), { href: '/subject/technology', label: 'AI and computing' });
  assert.equal(genreOf({ genre: 'history' }, rel), null);
  assert.equal(genreOf({}, rel), null);
  assert.equal(genreOf({ genre: 'ai-and-computing' }, null), null);
});

test('step 5 on the results page: a modest heading with the count, Go to under it, the ask line, the end of the list, and the no-results page', () => {
  const js = read('site/search.js');
  const room = js.slice(js.indexOf('const drawRoom = '), js.indexOf('// `from` is how many rows'));
  // The heading: "9 books for “q”", "No books for “q”"; never "Results for".
  // roomView reads the answer for drawRoom and the Worker alike.
  const view = js.slice(js.indexOf('export function roomView('), js.indexOf('export function roomItems('));
  assert.match(view, /`\$\{plural\(found\.length\)\} for “\$\{shownFor\}”`/);
  assert.match(view, /`No books for “\$\{sq\}”`/);
  assert.doesNotMatch(room, /Results for|Search the words instead|filter by length/);
  // The status line repeats the heading for screen readers only.
  assert.match(room, /status\.classList\.toggle\('sr-only', Boolean\(q\)\);/);
  // What an ask was searched as, and the door to asking it; the readAs "can't" sentence is never drawn here.
  assert.match(room, /r\.what\?\.length \? `Searched for \$\{andList\(r\.what\)\}`/);
  assert.doesNotMatch(room, /readAs\.cant/);
  // Go to: the sheet's own goTo over the sheet's own sources, under a corrected spelling too.
  assert.match(js, /goTo\(q, \{ authors: authorsIn\(q, shown, 10\), genres: subjectMatches\(q, subjects\), topics, lists, mine \}\)\.rows/);
  assert.match(room, /goRowsFor\(q, shown, related, sheetSources\(document\.querySelector\('#ss'\)\), document\.documentElement\.hasAttribute\('data-signed-in'\)\)/);
  assert.match(room, /goRows\(found\.meant && !found\.readAs \? found\.meant : q, shown, a\.related\)/);
  // Groups after the list leave out what Go to already names.
  assert.match(js, /const rest = au\.filter\(\(a\) => !named\.has\(/);
  // The end of the list and the no-results blocks, in order.
  assert.match(room, /`More in \$\{g\.label\}`/);
  assert.match(room, /'Ask in your own words'/);
  const none = js.slice(js.indexOf('const noMatch = '), js.indexOf('const run = (raw'));
  const order = ["'Did you mean'", "'Closest topics'", "`Browse all ${G.genres.length} genres`"].map((x) => none.indexOf(x));
  assert.ok(order.every((x, k) => x > 0 && (k === 0 || x > order[k - 1])), 'Did you mean, Closest topics, Browse all N genres');
  assert.doesNotMatch(js, /all 19 genres/, 'the genre count comes from data-genres, never a fixed number');
  assert.doesNotMatch(none, /cloneNode/, 'never the generic lists alone');
  // related-topics.json comes with the word files, so the page draws once (no shift as Go to arrives).
  assert.match(js, /const relatedP = RR \? get\('\/related-topics\.json'\)\.catch\(\(\) => null\) : Promise\.resolve\(null\);/);
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.rs-head\.rs-q \.rs-ql\{margin:0;font:500 22px\/28px Newsreader,serif;letter-spacing:-\.01em;/);
  assert.match(css, /\.rs-go a\{display:flex;align-items:center;gap:12px;min-height:52px;/);
  assert.match(css, /\.rs-nm-all a\{display:inline-flex;align-items:center;min-height:44px;/);
});
