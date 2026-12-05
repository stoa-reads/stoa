// Stage 1 (discovery/CANDIDATES.md): candidates() only ever returns real index rows, each with the
// sources that found it, deterministically; parseIntent() reads the request shapes we support without a
// model. The like-this source is measured here but not shipped (see the log for why).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIntent, candidates, withRows, KINDS, MAX } from '../site/candidates.js';
import { allBooks } from '../site/search.js';

const read = async (p) => JSON.parse(readFileSync(new URL(`../site${p}`, import.meta.url), 'utf8'));
const readSync = (p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'));
const core = readSync('search-index.json');
const books = allBooks(readSync);
const year = Number(core.built.slice(0, 4));

const PARSE = [
  ['recent books about AI', { text: 'ai', since: year - 2 }],
  ['new history books', { subjects: ['history'], since: year - 2, text: '' }],
  ['books by Mary Beard', { authors: ['mary beard'], text: '' }],
  ['something like SPQR', { like: ['spqr'], text: '' }],
  ['economics since 2020', { subjects: ['economics'], since: 2020 }],
  ['books published before 1900', { before: 1900 }],
  ['rome before 1900', { before: null, text: 'rome before 1900' }],
  ['war books from the 1960s', { since: 1960, before: 1970, text: 'war' }],
  ['stoicism', { subjects: ['philosophy'], text: '' }],
  ['books about psychology and decisions', { subjects: ['mind'], text: '' }],
  ['true crime', { subjects: ['society'], text: '' }],
  ['short books on the cold war', { text: 'cold war', unsupported: ['length'] }],
  ['france in the 1960s', { since: null, before: null, text: 'france 1960s' }],
  ['books published in the 1960s about war', { since: 1960, before: 1970, text: 'war' }],
  ['easy books on economics', { subjects: ['economics'], unsupported: ['difficulty'] }],
  ['history under 300 pages', { subjects: ['history'], unsupported: ['length'] }],
  ['the history of rome by mary beard', { subjects: ['history'], authors: ['mary beard'], text: 'rome' }],
  // A date window in words (A4, WS-23).
  ['books on AI from the last five years', { text: 'ai', since: year - 5 }],
  ['economics in the past 10 years', { subjects: ['economics'], since: year - 10, text: '' }],
  ['history over the last decade', { subjects: ['history'], since: year - 10, text: '' }],
  ['history books published since 2020', { subjects: ['history'], since: 2020, text: '' }],
  ['war books from recent years', { since: year - 5, text: 'war' }],
  // "New" inside a title or a name is a word, not a window.
  ['The Soul of a New Machine', { since: null, text: 'soul new machine' }],
  ['books on new york', { since: null, text: 'new york' }],
  // Filler before the recency word still asks for new books (Vera, #236).
  ['best new books on china', { since: year - 2, text: 'china' }],
  ['good recent books on stoicism', { since: year - 2, subjects: ['philosophy'], text: '' }],
  ['some new biographies', { since: year - 2 }],
  ['great new history books', { since: year - 2, subjects: ['history'], text: '' }],
  ['top new books on economics', { since: year - 2, subjects: ['economics'], text: '' }],
  ['brand new books', { since: year - 2, text: '' }],
];

test('parseIntent reads the request shapes we support, and says what it cannot honour', () => {
  for (const [q, want] of PARSE) {
    const got = parseIntent(q, core);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, `${q}: ${k}`);
  }
});

test('every candidate is a real row with at least one known source, in at most MAX, the same every time', async () => {
  for (const q of ['recent books about AI', 'new history books', 'books by mary beard', 'something like spqr', 'stoicism', 'cold war', 'lincoln', 'the history of rome by mary beard']) {
    const intent = parseIntent(q, core);
    const a = await candidates(intent, read);
    const b = await candidates(intent, read);
    assert.deepEqual(a, b, `${q}: deterministic`);
    assert.ok(a.length <= MAX);
    assert.equal(new Set(a.map((c) => c.i)).size, a.length, `${q}: no duplicates`);
    for (const c of a) {
      assert.ok(Number.isInteger(c.i) && c.i >= 0 && c.i < core.count, `${q}: ${c.i} is a row`);
      assert.ok(c.sources.length && c.sources.every((s) => KINDS.includes(s.kind)), `${q}: sources`);
    }
  }
});

test('hard constraints hold: since, before and exclusions; undated rows never pass a date window', async () => {
  const since = await candidates({ subjects: ['history'], since: 2020 }, read);
  assert.ok(since.length > 0);
  for (const c of since) assert.ok(Number(String(core.dates[c.i]).slice(0, 4)) >= 2020, books[c.i].title);
  const before = await candidates({ text: 'war', before: 1950 }, read);
  for (const c of before) assert.ok(/^-?\d/.test(core.dates[c.i]) && Number(String(core.dates[c.i]).match(/^-?\d+/)[0]) < 1950, books[c.i].title);
  const all = await candidates({ subjects: ['philosophy'] }, read);
  const ex = await candidates({ subjects: ['philosophy'], exclude: { rows: [all[0].i] } }, read);
  assert.equal(ex.length, all.length - 1);
  assert.ok(!ex.some((c) => c.i === all[0].i));
});

test('sources are what found the row: a stoic author search is author-sourced, a subject is subject-sourced', async () => {
  const beard = await withRows(core, await candidates({ authors: ['mary beard'] }, read), read);
  assert.ok(beard.length && beard.every((c) => /mary beard/i.test(c.book.authors) && c.sources[0].kind === 'author'));
  const stoics = await withRows(core, await candidates({ subjects: ['philosophy'] }, read), read);
  assert.ok(stoics.every((c) => c.book.subjects.includes('philosophy') && c.sources.some((s) => s.kind === 'subject' && s.detail === 'philosophy')));
});

test('a request with several parts puts rows that meet all of them first, and says when none does', async () => {
  const both = await withRows(core, await candidates(parseIntent('the history of rome by mary beard', core), read), read);
  // Wide net W3b added her The Roman Triumph, which meets all three parts too: every row that does comes first.
  const all3 = (c) => ['lexical', 'subject', 'author'].every((k) => c.sources.some((s) => s.kind === k));
  const cut = both.findIndex((c) => !all3(c));
  const lead = cut < 0 ? both.length : cut;
  assert.ok(lead > 0 && both.slice(lead).every((c) => !all3(c)), 'rows meeting all three parts lead');
  assert.ok(both.slice(0, lead).some((c) => c.book.title === 'SPQR'));
  assert.ok(both.slice(0, lead).every((c) => /mary beard/i.test(c.book.authors)));
  const none = await candidates({ subjects: ['philosophy'], authors: ['mary beard'] }, read);
  assert.equal(none.partial, true);
});

test('an unknown subject, author or title adds nothing (no guessing)', async () => {
  assert.deepEqual(await candidates({ subjects: ['astrology'], authors: ['zzqx qqq'], like: ['zzqx'] }, read), []);
});

test('a structured request is read as one, and the page says how it read it (no model)', async () => {
  const { structured, describe } = await import('../site/candidates.js');
  const it = (q) => parseIntent(q, core);
  assert.ok(structured(it('economics since 2020')) && structured(it('books by mary beard')) && structured(it('short books on the cold war')));
  assert.ok(!structured(it('stoicism')) && !structured(it('the power broker')), 'plain words stay plain search');
  assert.deepEqual(describe(it('economics since 2020'), core), { how: 'on Economics and finance, first published since 2020', cant: '', what: [] });
  assert.deepEqual(describe(it('war books from the 1960s'), core), { how: 'matching “war”, first published 1960–1969', cant: '', what: [] });
  // An ask shaped by nothing but its subject and words is searched as them: "Searching for grief" (SPEC-SEARCH-BAR §4).
  assert.deepEqual(describe(it('short books on the cold war'), core).what, ['cold war']);
  assert.equal(describe(it('short books on the cold war'), core).cant, 'We can’t filter by length yet.');
  assert.equal(describe(it('easy books on economics'), core).cant, 'We can’t filter by difficulty yet.');
  assert.equal(describe(it('short easy history books'), core).cant, 'We can’t filter by length or difficulty yet.');
  const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(js, /if \(!n && !plain && !found\.ask\) found = await readRequest\(q, c, ix, found, read\);/, 'one shared reading step');
  assert.match(js, /if \(structured\(intent\) && found\.length && !found\.partial\) return found;/, 'only when the words alone answer badly');
  assert.match(js, /await import\('\.\/candidates\.js'\)/, 'loaded only when needed');
});

test('lexical and like sources carry a rank score in 0..1; exclusions work by id too (Rhea, #114)', async () => {
  const list = await candidates({ text: 'war' }, read);
  const scores = list.map((c) => c.sources.find((s) => s.kind === 'lexical').score);
  assert.ok(scores.every((x) => x > 0 && x <= 1) && scores[0] === 1);
  assert.deepEqual([...scores].sort((a, b) => b - a), scores, 'best first');
  const rows = await withRows(core, list.slice(0, 1), read);
  const ex = await candidates({ text: 'war', exclude: { ids: [rows[0].book.id] } }, read);
  assert.ok(!ex.some((c) => c.i === list[0].i));
});

test('a read request can be undone, and an empty date window widens instead of dead-ending (Juno, #118)', async () => {
  const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(js, /'Search the words instead'/, 'one link back to the plain word search');
  assert.match(js, /if \(q && asWords === q\) url\.searchParams\.set\('words', '1'\);/, 'the choice stays in the URL');
  assert.match(js, /w\.start\(q, \{ plain: params\.get\('words'\) === '1' \}\)/, 'and a reload or shared link keeps it');
  assert.match(js, /if \(!n && !plain && !found\.ask\) found = await readRequest/, 'the plain search skips the reading');
  assert.match(js, /querySelectorAll\('\.find-item'\)\[from\]/, 'Show more focus counts rows, not the undo line');
  const narrow = parseIntent('stoicism since 2026', core);
  assert.deepEqual(await candidates(narrow, read), []);
  const wide = await candidates({ ...narrow, since: null, before: null }, read);
  assert.ok(wide.length > 0, 'dropping the window finds the subject');
});

test('scripts/arms.mjs gives each eval request its A1 (topic) and A2 (lexical) top 20, as real ids', async () => {
  const { arms } = await import('../scripts/arms.mjs');
  const ids = new Set(books.map((b) => b.id));
  const a = await arms('new history books');
  assert.ok(a.A1.length === 20 && a.A2.length > 0 && a.A2.length <= 20);
  assert.ok([...a.A1, ...a.A2].every((id) => ids.has(id)));
  assert.deepEqual((await arms('the power broker')).A1, [], 'no subject, no topic arm');
});

test('when no row meets every part of a read request, the page says so instead of claiming a match (Sage, #118)', async () => {
  const list = await candidates(parseIntent('stoicism by mary beard', core), read);
  assert.equal(list.partial, true);
  const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(js, /if \(list\.partial\) out\.partial = true;/, 'partial survives the swap to candidates');
  assert.match(js, /found\.readAs && found\.partial\s*\? \[`No book meets every part of “\$\{q\}”/, 'and the status line says no book meets every part');
});

test('a subject keeps every row another source found in it, and lists its own rows ranked first (A4, WS-23)', async () => {
  // Byzantium: the one history book about it is old, so newest-first subject rows never reached it and the
  // whole subject filled the list. Now the words and the subject meet.
  const list = await withRows(core, await candidates(parseIntent('the history of byzantium', core), read), read);
  assert.ok(list.length >= 1 && !list.partial);
  for (const c of list) assert.deepEqual(new Set(c.sources.map((s) => s.kind)), new Set(['lexical', 'subject']), c.book.id);
  // A subject alone: Stoa's ranked books first, in ranking order, each with a score from its place.
  const hist = await candidates({ subjects: ['history'] }, read);
  const ranked = hist.filter((c) => core.rank[c.i] != null);
  assert.ok(ranked.length > 10);
  assert.deepEqual(hist.slice(0, ranked.length).map((c) => c.i), ranked.map((c) => c.i), 'ranked rows lead');
  const orders = ranked.map((c) => core.rank[c.i]);
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b), 'in ranking order');
  assert.ok(hist.every((c) => c.sources[0].score >= 0 && c.sources[0].score <= 1));
});

test('words no book has together still find the books with the rarer ones, marked partial (A4, Algorithm v2)', async () => {
  // "populism nationalism today": no row has all three, or two of them. Before, nothing came back.
  const intent = parseIntent('populism and nationalism today', core);
  const raw = await candidates(intent, read);
  assert.equal(raw.partial, true, 'never called matches');
  assert.ok(Array.isArray(raw.missed) && !raw.missed.includes('nationalism'), 'only words no book has are named as missed');
  const sel = await candidates(parseIntent('evolution and natural selection', core), read);
  assert.ok(sel.partial && sel.length);
  const list = await withRows(core, raw, read);
  assert.ok(list.length >= 3, 'closest books come back');
  assert.ok(list.some((c) => /populis/.test(`${c.book.title} ${c.book.subtitle || ''}`.toLowerCase())), 'the rare word leads');
  for (const c of list) assert.ok(c.sources.every((s) => s.kind !== 'lexical' || s.score <= 0.5), 'half weight');
  // A request every word of which some book has is untouched: the full matches, not the fallback.
  const full = await candidates(parseIntent('the history of byzantium', core), read);
  assert.ok(full.length && !full.partial);
});

test('the any-word fallback keeps the relevance floor: everyday and number words never find a book', async () => {
  for (const q of ['fonts that last', 'three options that last', 'the art of x', 'the art of juggling', 'how to y']) {
    const raw = await candidates(parseIntent(q, core), read);
    assert.deepEqual(raw, [], `${q}: no rows, so the page leads with the Amazon search`);
  }
  // The frame of a phrase is neither a subject nor a word to match: "the art of war" is war, not Arts.
  assert.deepEqual(parseIntent('the art of war', core).subjects, []);
  assert.equal(parseIntent('the art of war', core).text, 'war');
  assert.equal(parseIntent('how to win friends', core).text, 'win friends');
  assert.ok(parseIntent('art history', core).subjects.includes('arts'), 'art on its own is still the subject');
});

test("the word search's own closest books stay closest: partial carries through candidates (Rhea, on #410)", async () => {
  // A stub index: two rows, and a search that finds no row with both words, so it answers with all-but-one, partial.
  const { search, makeIndex } = await import('../site/search.js');
  const ix = makeIndex([{ title: 'Roman Roads', authors: 'A' }, { title: 'Empire of Salt', authors: 'B' }, { title: 'Roman Empire Coins', authors: 'C' }]);
  assert.ok(!search(ix, 'roman empire').partial && search(ix, 'roman empire').length === 1);
  const js = readFileSync(new URL('../site/candidates.js', import.meta.url), 'utf8');
  assert.match(js, /if \(hits\.length && all\.partial\) lexicalPartial = \{ missed: all\.missed \|\| \[\] \};/);
  // On the built index: any words-only request the word search answers partially is partial here too.
  const core = readSync('search-index.json');
  for (const q of ['financial crisis', 'roman empire', 'populism and nationalism today']) {
    const list = await candidates(parseIntent(q, core), read);
    const intent = parseIntent(q, core);
    if (list.length && !intent.subjects.length && !intent.authors.length) {
      const { shardIndex, shardsFor } = await import('../site/search.js');
      const shards = shardsFor(core, intent.text).map((k) => readSync(`search/w/${k}.json`));
      const found = search(shardIndex(core, shards), intent.text);
      if (!found.length || found.partial) assert.equal(list.partial, true, q);
    }
  }
});

// Juno on #480: readers only ever see genre names, and three terms join with commas and one "and".
test('describe() names genres, never the old subject labels, and lists them with one "and"', async () => {
  const { describe, andList, genreNameFor } = await import('../site/candidates.js');
  const core = {
    subjects: { religion: { label: 'Philosophy and religion', aliases: [] }, mind: { label: 'Psychology', aliases: ['thinking'] }, lives: { label: 'Biography and memoir', aliases: ['biography'] }, odd: { label: 'Odd things', aliases: [] } },
    genres: [['philosophy', 'Philosophy', ['philosophy', 'stoic']], ['psychology', 'Psychology and behavior', ['psychology']], ['biography-and-memoir', 'Biography and memoir', ['biography', 'memoir']]],
  };
  assert.equal(genreNameFor('religion', core), 'Philosophy');
  assert.equal(genreNameFor('mind', core), 'Psychology and behavior');
  assert.equal(genreNameFor('lives', core), 'Biography and memoir');
  assert.equal(genreNameFor('odd', core), 'Odd things', 'no genre answers: the label stands');
  assert.equal(andList(['a']), 'a');
  assert.equal(andList(['a', 'b']), 'a and b');
  assert.equal(andList(['a', 'b', 'c']), 'a, b and c');
  const d = describe({ subjects: ['religion'], text: 'qwerty', authors: [], unsupported: [] }, core);
  assert.deepEqual(d.what, ['Philosophy', 'qwerty']);
  assert.match(d.how, /^on Philosophy, matching/);
  assert.doesNotMatch(JSON.stringify(d), /and religion/);
});

// Juno on #480: the read line names only the terms that shaped the results.
test('a word that found none of the rows drops out of the read line; with nothing left there is no line', async () => {
  const { describe, shapedBy } = await import('../site/candidates.js');
  const core = { subjects: { religion: { label: 'Philosophy and religion', aliases: [] } }, genres: [['philosophy', 'Philosophy', ['philosophy']]] };
  const intent = { subjects: ['religion'], text: 'qwerty', authors: [], unsupported: [] };
  const bySubject = [{ i: 1, sources: [{ kind: 'subject', detail: 'religion' }] }];
  const byWords = [{ i: 1, sources: [{ kind: 'lexical', detail: 'qwerty' }] }];
  assert.deepEqual(describe(shapedBy(intent, bySubject), core).what, ['Philosophy'], 'qwerty matched nothing');
  assert.doesNotMatch(describe(shapedBy(intent, bySubject), core).how, /qwerty/);
  assert.deepEqual(describe(shapedBy(intent, byWords), core).what, ['Philosophy', 'qwerty'], 'a word that found rows stays');
  assert.equal(shapedBy(intent, []), intent);
  const none = describe(shapedBy({ subjects: [], text: 'qwerty', authors: [], unsupported: [] }, bySubject), core);
  assert.deepEqual(none.what, []);
  assert.equal(none.how, '', 'no term shaped the rows: no line');
  const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(js, /if \(list\.length && shapedBy\(intent, list\) !== intent\) Object\.assign\(how, describe\(shapedBy\(intent, list\), c\)\);/);
});
