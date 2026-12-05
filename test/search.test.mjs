// Search (N-013, catalog sprint row 3): ranking in site/search.js over site/search-index.json, the
// /search page (scripts/search.mjs) and the boxes on /books and the 404 page (N-020).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalize, rank, nearShelves, namedShelf, sameStem, isbn13, bookFrom, firstPublished, makeIndex, search, allBooks, closestBooks, closestFloor, CLOSEST_FLOOR, COMMON } from '../site/search.js';
import { searchBooks } from '../scripts/search.mjs';
import { build, FICTION_TOPICS } from '../scripts/books.mjs';
import { shardedIndex } from '../scripts/index.mjs';
import { OLD_ONLY } from './mode.mjs';

const { topics, files } = build();
const index = JSON.parse(readFileSync(new URL('../site/search-index.json', import.meta.url), 'utf8'));
const books = allBooks((p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8')));
const top = (q) => rank(books, q)[0]?.title;

test('normalize drops accents, case, punctuation and apostrophes', () => {
  assert.equal(normalize('Surely You’re Joking, Mr. Feynman!'), 'surely youre joking mr feynman');
  assert.equal(normalize('Montaigne & Café'), 'montaigne and cafe');
  // French elision splits ("d'une" is two words, so "dune" can't find it); English apostrophes join.
  assert.equal(normalize('Voyage d’une Parisienne à Lhassa'), 'voyage d une parisienne a lhassa');
  assert.equal(normalize("L'Homme révolté"), 'l homme revolte');
  assert.equal(normalize("Lincoln's Melancholy, don't"), 'lincolns melancholy dont');
});

test('title, author and subject lookups put the right book first', () => {
  assert.equal(top('SPQR'), 'SPQR');
  assert.equal(top('mary beard'), 'SPQR');
  assert.equal(top('marcus'), 'Meditations');
  assert.match(top('feynman'), /^Surely You/);
  assert.equal(top('guns of'), 'The Guns of August');
  assert.equal(top('the power broker'), 'The Power Broker');
});

test('one slip in a longer word is forgiven, short words must match', () => {
  assert.equal(top('meditatons'), 'Meditations');
  assert.equal(rank(books, 'xq').length, 0);
});

test('every typed word must match, except small words; else the closest come back, marked partial', () => {
  const two = [bookFrom(['id', 'title', 'authors'], ['spqr', 'SPQR', 'Mary Beard']), bookFrom(['id', 'title', 'authors'], ['z', 'Zebra Stripes', 'Q'])];
  assert.deepEqual(rank(two, 'beard').map((b) => b.id), ['spqr']);
  assert.equal(rank(two, 'beard').partial, undefined);
  assert.deepEqual(rank(two, 'books by beard').map((b) => b.id), ['spqr']);
  // No book has both words: the books with all but one, flagged so the page says "closest".
  const near = rank(two, 'beard zebra');
  assert.equal(near.partial, true);
  assert.deepEqual(near.map((b) => b.id), ['z']); // "Zebra" is in a title; "Beard" only names an author
  // Closest counts only what a book is about: an author called Harry doesn't answer "harry potter" (Sage).
  const harry = [bookFrom(['id', 'title', 'authors'], ['h', 'On Bullshit', 'Harry G. Frankfurt']), bookFrom(['id', 'title', 'authors'], ['r', 'Roman Lives', 'X'])];
  assert.equal(rank(harry, 'harry potter').length, 0);
  assert.deepEqual(rank(harry, 'roman empire').map((b) => b.id), ['r']);
  // A single word that matches nothing is no results, not a guess.
  assert.equal(rank(two, 'brain').length, 0);
});

test('"new" with a subject sorts that subject newest first; "new york" is still words', () => {
  const f = ['id', 'title', 'authors', 'year', 'pub', 'subjects'];
  const list = [
    bookFrom(f, ['a', 'Old Times', 'X', '1990', '', ['history']], { history: { label: 'History' } }),
    bookFrom(f, ['b', 'Fresh Times', 'Y', '2026', '2026-05', ['history']], { history: { label: 'History' } }),
    bookFrom(f, ['c', 'The Power Broker', 'Robert A. Caro', '1974', '', ['politics']], { politics: { label: 'Politics', aliases: ['new york'] } }),
  ];
  assert.deepEqual(rank(list, 'new history books').map((b) => b.id), ['b', 'a']);
  assert.deepEqual(rank(list, 'recent history').map((b) => b.id), ['b', 'a']);
  assert.deepEqual(rank(list, 'new york').map((b) => b.id), ['c']);
});

test('only the last word may be the start of a longer one, and only from three letters', () => {
  const list = [
    bookFrom(['id', 'title', 'authors'], ['a', 'Warmth of Other Suns', 'X']),
    bookFrom(['id', 'title', 'authors', 'why'], ['b', 'The Guns of August', 'Y', 'How a war began']),
    bookFrom(['id', 'title', 'authors'], ['c', 'When Breath Becomes Air', 'Z']),
  ];
  // A typed word that is a word on the list is taken as finished: "war" doesn't bring in "Warmth"
  // (Cooper's P3s on #65 and #76); a part word still does.
  assert.deepEqual(rank(list, 'war').map((b) => b.id), ['b']);
  assert.deepEqual(rank(list, 'warmt').map((b) => b.id), ['a']);
  assert.deepEqual(rank(list, 'warm').map((b) => b.id), ['a']);
  // "ai" is two letters: whole words only, so "Air" doesn't match (Cooper's P3).
  assert.deepEqual(rank(list, 'ai').map((b) => b.id), []);
  // An earlier word must be whole: "war guns" finds b; in "wa guns" only "guns" counts (closest).
  assert.deepEqual(rank(list, 'war guns').map((b) => b.id), ['b']);
  assert.equal(rank(list, 'wa guns').partial, true);
});

test('only small words find nothing; a why line counts toward the closest books (Cooper, #76)', () => {
  const list = [
    bookFrom(['id', 'title', 'authors'], ['a', 'The Road to Character', 'X']),
    bookFrom(['id', 'title', 'authors', 'why'], ['b', 'SPQR', 'Y', 'A history of ancient Rome']),
  ];
  assert.deepEqual(rank(list, 'the'), []);
  assert.deepEqual(rank(list, 'how to'), []);
  // A longer small word in a title still finds it (Cooper, #82).
  const more = [...list, bookFrom(['id', 'title', 'authors', 'why'], ['c', 'How to Read a Book', 'Z', 'Reading well'])];
  assert.deepEqual(rank(more, 'book').map((b) => b.id), ['c']);
  // "books" is a small word and not a title word here, so it finds nothing (Sage, #82).
  assert.deepEqual(rank(more, 'books'), []);
  assert.equal(rank(more, 'how to read a book')[0].id, 'c');
  const r = rank(list, 'roman empire');
  assert.equal(r.partial, true);
  assert.deepEqual(r.map((b) => b.id), ['b']);
});

test('an exact title beats a word in another book', () => {
  const list = [
    bookFrom(['title', 'authors', 'why'], ['On the Shortness of Life', 'Seneca', 'Meditations on time']),
    bookFrom(['title', 'authors', 'why'], ['Meditations', 'Marcus Aurelius', '']),
  ];
  assert.equal(rank(list, 'meditations')[0].title, 'Meditations');
});

test('an ISBN finds its work, typed with hyphens or as ISBN-10', () => {
  assert.equal(isbn13('12345'), null);
  assert.equal(isbn13('0871404230'), '9780871404237');
  assert.equal(isbn13('978-0-87140-423-7'), '9780871404237');
  const list = [bookFrom(['id', 'title', 'authors', 'isbn'], ['spqr', 'SPQR', 'Mary Beard', ['9780871404237']])];
  for (const q of ['9780871404237', '978-0-87140-423-7', '0871404230']) assert.equal(rank(list, q)[0]?.id, 'spqr', q);
  assert.equal(rank(list, '9780871404238').length, 0);
});

test('ties go to Stoa picks, then the most recently first-published', () => {
  const f = ['id', 'title', 'authors', 'year', 'pub', 'subjects', 'pick'];
  const list = [
    bookFrom(f, ['old', 'Old Times', 'X', '1990', '', ['history'], 0]),
    bookFrom(f, ['new', 'New Times', 'Y', '2026', '2026-05', ['history'], 0]),
    bookFrom(f, ['pick', 'Picked Times', 'Z', '1980', '', ['history'], 1]),
  ];
  assert.deepEqual(rank(list, 'history').map((b) => b.id), ['pick', 'new', 'old']);
});

test('rows show the first-published month when known, never an edition date', () => {
  assert.equal(firstPublished({ year: '2026', pub: '2026-09' }), 'Sep 2026');
  assert.equal(firstPublished({ year: '1962', pub: '' }), '1962');
  assert.equal(firstPublished({ year: '-44', pub: '' }), '44 BC');
  // A catalog work reissued in 2025 keeps its 1962 date all the way to the row.
  const t = { topics: [{ id: 'n', label: 'N', books: [{ id: 'w', title: 'W', authors: [{ name: 'A' }], path: '/book/w', pick: false, first_published: { year: 1962, date: '1962-09' }, year: 2025 }] }] };
  const files = shardedIndex(t);
  const [w] = allBooks((p) => files[p]);
  assert.equal(firstPublished(w), 'Sep 1962');
});

test('no results still offers subjects, and a named subject is found', () => {
  assert.equal(rank(books, 'dune').length, 0);
  assert.deepEqual(nearShelves(books, 'dune'), []);
  assert.equal(nearShelves(books, 'roman history')[0].id, 'history');
  assert.equal(namedShelf(books, 'history')?.id, 'history');
  assert.equal(namedShelf(books, 'philosophy')?.id, 'philosophy'); // the Stoics are a collection in subjects v2
  assert.equal(namedShelf(books, 'rome'), null);
});

test('the word index answers like a fresh one, and is reused', () => {
  const ix = makeIndex(books);
  for (const q of ['rome', 'war', 'stoicism', 'mary beard']) assert.deepEqual(search(ix, q).map((b) => b.id), rank(books, q).map((b) => b.id), q);
});

test("Wren's relevance checks still hold on the index: why words, typos, word forms", () => {
  // "war" is a whole word in their why lines, so The Guns of August is found; a "warm"-style prefix
  // never outranks a whole word. (With the catalog, books with War in the title rank first.)
  const war = rank(books, 'war');
  assert.ok(war.some((b) => b.title === 'The Guns of August'));
  const whole = (b) => /\bwars?\b/i.test([b.title, b.subtitle, b.why, (b.tags || []).join(' ')].join(' '));
  assert.ok(war.slice(0, 3).every(whole), war.slice(0, 3).map((b) => b.title).join(', '));
  // "brain" finds Mind and behavior through its alias, never Braiding Sweetgrass through a slip.
  const brain = rank(books, 'brain');
  assert.ok(brain.some((b) => b.subjects.includes('mind')), brain.map((b) => b.title).join(', '));
  assert.ok(!brain.some((b) => /braid/i.test(b.title)), 'no slip from brain to braid');
  const rome = rank(books, 'rome').map((b) => b.title);
  assert.ok(rome.includes('SPQR') && rome.includes('Rubicon'), rome.join(', '));
  assert.ok(sameStem('economics', 'economy') && sameStem('wars', 'war') && sameStem('stoicism', 'stoics'));
  assert.ok(!sameStem('brain', 'braid'));
  assert.ok(rank(books, 'stoicism').length >= 6);
});

test('/search no longer embeds every book: a search box, then ways to browse; noindex', { skip: OLD_ONLY }, () => {
  const page = files['site/search/index.html'];
  assert.doesNotMatch(page, /class="find-item"/);
  assert.match(page, /<ul class="find-list" role="list" hidden><\/ul>/);
  assert.match(page, /<meta name="robots" content="noindex" \/>/);
  assert.match(page, /<script type="module" src="\/search.js"><\/script>/);
  assert.equal((page.match(/<h1/g) || []).length, 1);
  assert.match(page, /<noscript>/);
  for (const t of topics) assert.match(page, new RegExp(`href="/books/${t.id}"`), t.id);
  assert.ok(!topics.some((t) => FICTION_TOPICS.has(t.id)));
  // Picks plus catalog works: one per row of the search index.
  assert.match(page, /Search nonfiction books by title/);
  assert.ok(!page.includes(index.count.toLocaleString("en-US")), "no total count");
});

test('every box reads the search index, not the /search page', () => {
  const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(js, /const loadCore = \(\) => get\('\/search-index\.json'\);/);
  assert.doesNotMatch(js, /fetch\('\/search'\)/);
});

test('/books has the search box as a plain GET to /search', { skip: OLD_ONLY }, () => {
  const page = files['site/books/index.html'];
  assert.match(page, /<form class="find" action="\/search" method="get" role="search" data-find>/);
  assert.match(page, /<label for="find-q">Search books<\/label>/);
  assert.match(page, /src="\/search.js"/);
});

test('the 404 page offers search, guessed from the address (N-020)', () => {
  const page = readFileSync(new URL('../pages/404.html', import.meta.url), 'utf8');
  assert.match(page, /action="\/search" method="get" role="search" data-find data-from-path/);
  assert.match(page, /src="\/search.js"/);
  assert.match(page, /href="\/books">Browse every shelf/);
});

test('N-026: the 404 page offers the shelf\'s page 1 for a removed /books/<shelf>/page/<n>', () => {
  const page = readFileSync(new URL('../pages/404.html', import.meta.url), 'utf8');
  assert.match(page, /<p class="lost-shelf" hidden><a class="button" href="\/books"><\/a><\/p>/);
  const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  // The same pattern search.js uses: a shelf or one of its filtered lists, then /page/<n>.
  const src = /function shelfPage\(path\) \{\n\s+const m = (\/.+\/)\.exec\(path\);/.exec(js)?.[1];
  assert.ok(src, 'search.js has shelfPage');
  const re = new RegExp(src.slice(1, -1));
  assert.deepEqual(re.exec('/books/history/page/99').slice(1), ['/books/history', 'history']);
  assert.deepEqual(re.exec('/books/history/f/az/page/8/').slice(1), ['/books/history/f/az', 'history']);
  assert.deepEqual(re.exec('/books/politics/f/classics/az/page/3').slice(1), ['/books/politics/f/classics/az', 'politics']);
  for (const p of ['/books/history/spqr', '/books/history/page/x', '/books/page/2', '/book/x/page/2']) assert.equal(re.exec(p), null, p);
  assert.match(js, /Back to \$\{label\}, page 1/);
  assert.match(js, /has fewer pages now, so this one is gone/);
  assert.ok(page.indexOf('class="lost-shelf"') < page.indexOf('data-find'), 'the shelf button comes before search');
});

test('did you mean: a misspelt word is read as its closest spelling, and the page says so (UX pass)', async () => {
  const { readFileSync } = await import('node:fs');
  const { allBooks, makeIndex, search } = await import('../site/search.js');
  const read = (p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'));
  const ix = makeIndex(allBooks(read));
  const m = search(ix, 'meditatons');
  assert.equal(m[0].title, 'Meditations');
  assert.equal(m.meant, 'meditations');
  assert.equal(search(ix, 'medtiations').meant, 'meditations', 'two swapped letters are one slip');
  assert.equal(search(ix, 'marcus aurelus').meant, 'marcus aurelius', 'only the misspelt word changes');
  assert.equal(search(ix, 'meditations').meant, undefined, 'a word on the list is never "corrected"');
  assert.equal(search(ix, 'xyzzyq').meant, undefined);
  const js = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(js, /found\.meant\s*\?\s*didYouMean\(found\)/);
  assert.match(js, /`Search for “\$\{q\}” instead`/, 'and the reader can search the exact words');
  assert.equal(search(ix, 'meditatons', { exact: true }).length, 0, 'which never corrects');
});

test('did you mean, short words (WS-47): a 4-5 letter slip into a title or author word, keyboard slips only', () => {
  const ix = makeIndex(books);
  assert.equal(search(ix, 'gusn of august').meant, 'guns of august', 'two letters swapped');
  assert.equal(search(ix, 'mary baerd').meant, 'mary beard', 'an author surname');
  assert.ok(search(ix, 'mary baerd').some((b) => b.id === 'spqr'));
  assert.equal(search(ix, 'dune').length, 0, 'a real word is not a slip of another (e and g are not neighbours)');
  assert.equal(search(ix, 'beard').meant, undefined, 'a word on the list is never corrected');
});

test('did you mean names each corrected word against its typo, then the words nothing matched (Vera, #138)', async () => {
  const { allBooks: all, makeIndex: mk, search: find, didYouMean, withShards } = await import('../site/search.js');
  const read = (p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'));
  const ix = withShards(mk(all(read)), read('search-index.json')); // as the page reads it: with the shard cap
  const walk = find(ix, 'awlking suthon');
  assert.ok(walk.length && walk.partial);
  assert.deepEqual(walk.missed, ['suthon']);
  assert.equal(didYouMean(walk), `${walk.length} books for “walking” (closest spelling to “awlking”). No match for “suthon”.`);
  const stoic = find(ix, 'rome physcs'); // no book is about both (the Nov 8 intake added a book on Rome and psychology, so the pair moved to physics)
  assert.ok(stoic.length);
  assert.ok(stoic.partial);
  assert.equal(didYouMean(stoic), `No book matches every word. ${stoic.length} books match “rome” or “physics” (closest spelling to “physcs”).`);
  const many = find(ix, 'meditatons xyzzyq qqqqqq');
  assert.match(didYouMean(many), /No match for “(?:xyzzyq” or “qqqqqq|qqqqqq” or “xyzzyq)”\.$/, 'several unread words, joined as a sentence would (their order follows the index; Theo, Nov 23)');
  const marcus = find(ix, 'marcus aurelus');
  assert.equal(didYouMean(marcus), `${marcus.length} books for “marcus aurelius” (closest spelling to “aurelus”).`);
});

test('closest books: at most three, on what a book is about, and no lone word-form match when better ones exist (Juno, #145)', () => {
  const ix = makeIndex(books);
  const titles = (q) => closestBooks(ix, q).map((b) => b.title);
  assert.ok(!titles('gene editing crispr').includes('The World She Edited'), '"edited" alone is too weak beside books on genes');
  assert.ok(titles('gene editing crispr').length >= 1);
  assert.ok(titles('quantum gravity loops').length <= 3);
  assert.equal(titles('quantum gravity loops')[0], 'Three Roads to Quantum Gravity', 'two words matched ranks first');
  assert.deepEqual(titles('harry potter'), [], 'never through an author\'s name');
  assert.deepEqual(titles('zzqx blorp'), []);
  // "history" alone never makes a book close: only the book on mushrooms (Vera, Juno, #145).
  assert.deepEqual(titles('history of mushroom foraging'), ['The Mushroom at the End of the World']);
  assert.deepEqual(titles('history of falconry'), [], 'only a subject word matches: no closest list');
  assert.deepEqual(titles('a life story guide'), []);
});

test('closest books: must not mislead; below the relevance floor there is no closest list', () => {
  const ix = makeIndex(books);
  const titles = (q) => closestBooks(ix, q).map((b) => b.title);
  // From a live search: "last" is an everyday word (not Fermat's Last Theorem) and "logo" is only a word form of
  // "logos" (not No Logo). Logos That Last is now in the catalog (#256), so it is the only close book.
  assert.deepEqual(titles('logos that last'), ['Logos That Last']);
  assert.ok(!titles('logos that endure').some((t) => /No Logo|Fermat/.test(t)));
  assert.deepEqual(titles('designs that last'), [], 'an everyday word never makes a book close');
  assert.deepEqual(titles('the art of x'), []);
  assert.deepEqual(titles('how to y'), []);
  assert.deepEqual(titles('three options that last'), [], 'numbers in words and filler words are never enough');
  // Real asks still find their closest books.
  assert.deepEqual(titles('history of mushroom foraging'), ['The Mushroom at the End of the World']);
  assert.ok(titles('gene editing crispr').includes('The Gene'));
  assert.ok(titles('three options on the origins of institutions').some((t) => /^The Origins of/.test(t)));
});

test('the relevance floor is a named third of the content words, and at least one (Iris, Juno)', () => {
  assert.equal(CLOSEST_FLOOR, 1 / 3);
  assert.deepEqual([0, 1, 2, 3, 4, 6, 7].map(closestFloor), [1, 1, 1, 1, 2, 2, 3]);
  for (const w of ['last', 'that', 'three', 'options', 'things']) assert.ok(COMMON.has(w), w);
});

test('the frame of a phrase never makes a closest match on its own', () => {
  const ix = makeIndex(books);
  for (const q of ['the art of x', 'the art of juggling', 'how to y']) assert.equal(search(ix, q).length, 0, q);
  assert.ok(search(ix, 'art history').length, 'art itself still searches');
});

test('a word that names a subject puts that subject’s books first; an exact title still leads (Mason, web sprint)', () => {
  const ix = makeIndex(books);
  const top = (q, n = 4) => search(ix, q).slice(0, n);
  assert.ok(top('psychology').every((b) => b.subjects.includes('mind')), 'Mind and behavior books lead "psychology"');
  assert.ok(top('economics').every((b) => b.subjects.includes('economics')));
  assert.equal(search(ix, 'cosmos')[0].id, 'cosmos', 'a title is still first');
  assert.equal(search(ix, 'the gene')[0].id, 'the-gene');
});
