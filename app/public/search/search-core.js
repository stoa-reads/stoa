// Find a book by title, author, subject or ISBN (N-013; catalog sprint row 3). Every search box (the
// /search page, /books, the 404 page) loads a small core file, /search-index.json, the first time you
// use it; then each query fetches only the word shards for the words typed and the rows it shows (index
// v3, scripts/index.mjs, catalog/SEARCH-SHARDS.md), and ranks here. What you type stays on this page;
// only the "Describe what you’re after" link, if you follow it, takes the words to Ask.
//
// The loaded shards become the same word index (word → books) that makeIndex() builds from every row,
// so a keystroke looks up the words you typed instead of reading every book, at any catalog size.
//
// Ranking, best first:
//   1. how many of your words match a whole word (or its word form: rome/Roman, war/wars) somewhere,
//   2. where they match: title, other titles, ISBN, author, topic words, subject, subtitle, year, the
//      pick's "why" line; plus a bonus for the whole title or a title that starts with what you typed,
//   3. then Stoa's picks, then the most recently first-published, then A to Z.
// The last word you type may be the start of a longer one (you're still typing it), if it has three or
// more letters; earlier words must be whole words. One slip is forgiven in a word of six or more
// letters. Every word has to match somewhere, except small words like "the", "of" or "books", which
// only help. There are no popularity signals: we don't have any, and won't invent them.
//
// This file is the pure part: no document, window or fetch, so the app can vendor it (WS-13,
// SEARCH-API.md). site/search.js re-exports it and draws the page.
import { decodeRow, slugOf } from './index-rows.js';

export { slugOf };

/**
 * A row's trust line from the index core (scripts/index.mjs trustCore): with tb set, a row the trust map leaves out
 * has its basis line as its trust line, and 0 means none. Without tb (an older core), trust holds every line.
 */
export function trustAt(c, i) {
  const t = c?.trust?.[i];
  if (t !== undefined || !c?.tb) return t || '';
  return c.basis?.[i] || '';
}

/** Lower case, accents off, curly quotes and punctuation to spaces, & to "and". */
export function normalize(s = '') {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    // French and Italian elision is two words ("d'une" is "d une", never "dune"); an English
    // apostrophe joins ("Lincoln's" is "lincolns").
    .replace(/\b(qu|[cdjlmnst])['’‘](?=[a-z])/g, '$1 ')
    .replace(/['’‘]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const words = (s) => (s ? normalize(Array.isArray(s) ? s.join(' ') : s).split(' ').filter(Boolean) : []);

/** True when a and b differ by at most one edit (insert, delete or change one letter). */
function oneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    // Two letters swapped ("sapeins") count as one slip.
    if (a.length === b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) {
      i += 2;
      j += 2;
      continue;
    }
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const ENDINGS = ['ians', 'ian', 'ans', 'ics', 'ism', 'ists', 'ist', 'ies', 'ing', 'an', 'ic', 'es', 'ed', 'al', 'y', 's', 'e'];

/** A word and its rough stems: each common English ending taken off once, never below three letters. */
export function stems(w) {
  const out = new Set([w]);
  for (const end of ENDINGS) if (w.endsWith(end) && w.length - end.length >= 3) out.add(w.slice(0, -end.length));
  return out;
}

/** True when two words share a stem, so word forms meet: rome and roman, stoics and stoicism, war and wars. */
export function sameStem(a, b) {
  const sa = stems(a);
  for (const x of stems(b)) if (sa.has(x)) return true;
  return false;
}

/**
 * Small words that never have to match: "books about money", "biography of lincoln", "the stoics",
 * "how the brain works". They still help a book that has them.
 */
// The body of the query reading request: JSON as text/plain, so the browser sends no preflight
// (stoareads-app src/interpret.js answers 400 "Send { q }." to anything else; Vera, #156).
export const readingBody = (q) => JSON.stringify({ q });

// "y" is "and" in a Spanish title (Historia General y Natural de las Indias, W3c), never a word to search on.
export const STOP = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'to', 'for', 'and', 'by', 'with', 'about', 'book', 'books', 'how', 'what', 'why', 'is', 'are', 'do', 'does', 'works', 'y']);

/** An ISBN typed with or without hyphens, as ISBN-13 digits; ISBN-10 is converted. Else null. */
export function isbn13(raw = '') {
  const d = String(raw).replace(/[\s-]/g, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(d)) return d;
  if (!/^\d{9}[\dX]$/.test(d)) return null;
  const body = `978${d.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 ? 3 : 1);
  return body + ((10 - (sum % 10)) % 10);
}

// Where a word is found. A title word counts most; the why line (picks only) least.
// A place (the row's `places`, English headings from Open Library; Rhea, argmax #98) counts as a subject word, a hair
// below one so it has its own code: it finds the book, but it is never what makes a book close to an ask (TOPICAL,
// ABOUT), since a place alone is weak evidence ("history of mushroom foraging oregon" is not What Hath God Wrought).
export const WEIGHTS = { title: 10, alt: 9, isbn: 10, author: 8, subtitle: 6, tags: 5, subject: 4, year: 3, why: 1, place: 3.99 };
// A shard posting's field weight, by its code (rowDelta * 16 + code; scripts/index.mjs writes them).
export const CODES = [...new Set(Object.values(WEIGHTS))];
// The fields that say what a book is about. Closest matches (below) count only these, so "harry potter"
// never returns a book because its author is called Harry (Sage). A pick's why line is about the book
// too, so "roman empire" finds SPQR, whose only mention of Rome is there (Cooper).
const TOPICAL = new Set([WEIGHTS.title, WEIGHTS.alt, WEIGHTS.subtitle, WEIGHTS.tags, WEIGHTS.subject, WEIGHTS.why]);
// How well it's found: the whole word, a word form, the start of a longer word (last word only), one slip.
const EXACT = 2;
const STEM = 1.8;
const PREFIX = 1.5;
const SLIP = 0.15;
// What a query word that names a subject adds to a book filed under that subject (search(), below).
const SUBJECT_ASKED = 40;

/**
 * One searchable book from the index file's row, with its subjects' labels and aliases as words.
 * subjects is the file's top-level map: { id: { label, aliases } }.
 */
export function bookFrom(fields, row, subjects = {}) {
  const b = decodeRow(fields, row);
  b.subjects = b.subjects || [];
  b.labels = b.subjects.map((s) => subjects[s]?.label || s);
  b.subjectWords = b.subjects.flatMap((s) => [s.replace(/-/g, ' '), subjects[s]?.label || '', ...(subjects[s]?.aliases || [])]);
  return b;
}

/**
 * The same books with ISBN-13s from an /isbn/<d>.json file ({ isbn: { isbn13: row } }), for ranking
 * whole book lists (tests); the page puts the file straight into shardIndex(). A new array.
 */
export function withIsbns(books, isbnJson) {
  const by = new Map();
  for (const [n, at] of Object.entries(isbnJson?.isbn || {})) (by.get(at) || by.set(at, []).get(at)).push(n);
  return books.map((b, k) => {
    const n = by.get(b.i ?? k) || by.get(b.id);
    return n ? { ...b, isbn: [...(b.isbn || []), ...n] } : b;
  });
}

const GEN = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * A row's Genres v2 genre and sub-genre (SPEC-SEARCH §1), from the core: `core.genres` is the taxonomy in Discover
 * order, [[id, label, [synonyms], [[subId, subLabel, [synonyms]]]]], and `core.gen` holds two characters per row, the
 * genre's position then the sub-genre's ("--" for a row with none). Empty strings when the core has no genres.
 */
export function genreOf(core, i) {
  const g = core.genres?.[GEN.indexOf(core.gen?.[i * 2])];
  const s = g?.[3][GEN.indexOf(core.gen[i * 2 + 1])];
  return { genre: g?.[0] || '', sub: s?.[0] || '' };
}

/**
 * The names a row answers to that its own fields never say (SPEC-SEARCH §1, audit S1): its genre and sub-genre names
 * and their synonyms, each a whole phrase. "negotiation" finds Never Split the Difference through its sub-genre,
 * though no field of the book holds the word. A name matches a query that holds all of its content words (namesIn),
 * never word by word: "power" alone is not every book in Politics and power (Juno, on #410).
 */
export function aboutNames(core, i) {
  const g = core.genres?.[GEN.indexOf(core.gen?.[i * 2])];
  const s = g?.[3][GEN.indexOf(core.gen[i * 2 + 1])];
  return [...(g ? [g[1], ...g[2]] : []), ...(s ? [s[1], ...s[2]] : [])];
}

/** The synonyms of a row's topic tags (`core.syn`, { tag: [words] }), indexed as its own words at the subject weight. */
export function aboutWords(core, i, tags = []) {
  return tags.flatMap((t) => core.syn?.[t] || []);
}

/**
 * What ranking reads of a row's genre (Rhea, argmax engine/search-rank.js): `topics` is its sub-genre name, that
 * name's synonyms and its tag synonyms; `genreWords` its genre name and synonyms. A match on the genre alone scores
 * below a match on a topic.
 */
export function topicsOf(core, i, tags = []) {
  const g = core.genres?.[GEN.indexOf(core.gen?.[i * 2])];
  const s = g?.[3][GEN.indexOf(core.gen[i * 2 + 1])];
  return { topics: [...(s ? [s[1], ...s[2]] : []), ...aboutWords(core, i, tags)], genreWords: g ? [g[1], ...g[2]] : [] };
}

/** Rows of index v3 (a core's picks, or a search/r/<n>.json chunk) as books, numbered from `from`. */
/** A row's recommender groups from the core (scripts/index.mjs core.rb), as { rb: bitmask } or nothing (refine.js rbMask). */
export const rbAt = (core, i) => {
  const v = parseInt(core.rb?.[i] || '0', 32) || 0;
  return v ? { rb: v } : {};
};
/** A row's Stoa grade from the core (scripts/index.mjs core.grade), as { grade } or nothing when it has none. */
export const gradeAt = (core, i) => {
  const g = Number(core.grade?.[i]) || 0;
  return g ? { grade: g } : {};
};

export function booksFrom(core, rows, from = 0) {
  return rows.map((r, k) => {
    const b = bookFrom(core.fields, r, core.subjects);
    return Object.assign(b, { i: from + k, ...genreOf(core, from + k), ...topicsOf(core, from + k, b.tags), aboutNames: aboutNames(core, from + k), aboutWords: aboutWords(core, from + k, b.tags), ...gradeAt(core, from + k), ...rbAt(core, from + k) });
  });
}

/**
 * Every book, in the index's order, as tests and build scripts see them: the core and every row chunk.
 * `read(name)` returns a file's JSON (from disk, in node).
 */
export function allBooks(read) {
  const core = read('search-index.json');
  const n = Math.ceil(core.count / core.chunk);
  return Array.from({ length: n }, (_, c) => booksFrom(core, read(`search/r/${c}.json`).rows, c * core.chunk)).flat();
}

/** The shard a word's postings live in: its first two letters, or three where the build split the pair. */
export function shardKey(splits = []) {
  const split = new Set(splits);
  return (w) => (split.has(w.slice(0, 2)) ? w.slice(0, 3) : w.slice(0, 2));
}

/** The word shards a query needs (none for an ISBN, which has its own file), only ones that exist. */
/** Which search/id/<key>.json file holds a book id's row: its first two characters. */
export const idKey = (id) => String(id).slice(0, 2);

/**
 * A shard, chunk, id or ISBN file from the same build as the core, or an error marked stale (a deploy
 * landed after the core loaded; its row positions may not match). Files without a hash pass.
 */
export function fresh(core, file) {
  if (core.h && file?.h && file.h !== core.h) throw Object.assign(new Error('The search index changed; load it again.'), { stale: true });
  return file;
}

/**
 * Books by id, for a shared list: the id files for those ids, then the chunks holding their rows.
 * read(path) → Promise of parsed JSON, so the caller chooses how it fetches. Returns Map(id → book);
 * an id that isn't a row is left out.
 */
export async function booksById(core, ids, read) {
  const keys = [...new Set(ids.map(idKey))];
  const rows = new Map();
  await Promise.all(
    keys.map((k) =>
      read(`/search/id/${k}.json`).then(
        (f) => (fresh(core, f), ids.forEach((id) => Number.isInteger(f.id?.[id]) && rows.set(id, f.id[id]))),
        (e) => {
          if (e.stale) throw e; // from a newer build: the caller loads the core again
        }, // no file for that key: none of its ids is a row
      ),
    ),
  );
  const chunks = [...new Set([...rows.values()].map((i) => Math.floor(i / core.chunk)))];
  const got = new Map(await Promise.all(chunks.map((c) => read(`/search/r/${c}.json`).then((j) => [c, fresh(core, j)]))));
  const out = new Map();
  for (const [id, i] of rows) {
    const c = Math.floor(i / core.chunk);
    const b = booksFrom(core, [got.get(c).rows[i - c * core.chunk]], i)[0];
    if (b.id === id) out.set(id, b);
  }
  return out;
}

export function shardsFor(core, query) {
  if (isbn13(query)) return [];
  const key = shardKey(core.splits);
  const have = new Set(core.keys);
  return [...new Set(words(query).map(key))].filter((k) => have.has(k));
}

// What ranking needs of every row besides its words: pick, first-publication date and subjects. Built
// once per core.
const stubsOnce = new WeakMap();
function stubsOf(core) {
  let s = stubsOnce.get(core);
  if (s) return s;
  const ids = Object.keys(core.subjects);
  s = core.dates.map((date, i) => {
    const subjects = (core.subj[i] || []).map((k) => ids[k]);
    const b = bookFrom(['subjects'], [subjects], core.subjects);
    // len: the row's length band, for the Reading Room's Length filter (refine.js LENGTH_CODES).
    return Object.assign(b, { i, pick: i < core.picks ? 1 : 0, pub: date, year: '', len: ['', 'short', 'medium', 'long'][core.len?.[i]] || '', ...genreOf(core, i), aboutNames: aboutNames(core, i), ...gradeAt(core, i), ...rbAt(core, i) });
  });
  stubsOnce.set(core, s);
  return s;
}

/**
 * The word index search() reads (makeIndex's shape), built from the core plus whichever word shards and
 * ISBN files have loaded (index v3, scripts/index.mjs). For the words in those shards it is the index
 * makeIndex() builds from every row, so a query whose words' shards are all in ranks the same.
 * ix.books are stubs ({ i, pick, pub, subjects, labels }): rowsFor() fetches the rows to show.
 */
export function shardIndex(core, shards = [], isbns = []) {
  const map = new Map();
  const titles = [];
  for (const sh of shards) {
    for (const [w, list] of Object.entries(sh.w)) {
      const m = new Map();
      let i = 0;
      for (const v of list) {
        i += v >> 4;
        m.set(i, CODES[v & 15]);
      }
      map.set(w, m);
    }
    for (const [i, t] of Object.entries(sh.t)) titles[i] = t;
  }
  for (const sh of isbns) for (const [n, i] of Object.entries(sh.isbn || {})) map.set(n, new Map([[i, WEIGHTS.isbn]]));
  const books = stubsOf(core);
  const all = [...map.keys()].sort();
  const byStem = new Map();
  for (const w of all) for (const st of stems(w)) (byStem.get(st) || byStem.set(st, []).get(st)).push(w);
  const subjectTerms = new Set(Object.entries(core.subjects).flatMap(([id, s]) => words([id.replace(/-/g, ' '), s.label || '', ...(s.aliases || [])])));
  return withShards({ books, map, all, byStem, subjectTerms, titles, names: namesOf(books) }, core);
}

// A name's content words: "Politics and power" is politics + power.
const contentOf = (name) => words(name).filter((w) => !STOP.has(w));

/** Names → rows, from (name, row) pairs: [{ ws: content words, rows: [row] }], one entry per distinct name. */
function nameIndex(pairs) {
  const by = new Map();
  for (const [name, i] of pairs) {
    const ws = contentOf(name);
    if (!ws.length) continue;
    const key = ws.join(' ');
    (by.get(key) || by.set(key, { ws, rows: [] }).get(key)).rows.push(i);
  }
  return [...by.values()];
}

// Every name a book answers to as a whole phrase: its subjects' ids, labels and aliases, and its genre and sub-genre
// names and synonyms. Built once per list of books (a core's stubs are one list).
const namesOnce = new WeakMap();
function namesOf(books) {
  let n = namesOnce.get(books);
  if (!n) namesOnce.set(books, (n = nameIndex(books.flatMap((b, i) => [...(b.subjectWords || []), ...(b.aboutNames || [])].map((name) => [name, i])))));
  return n;
}

/**
 * The subject, genre and sub-genre names a query holds, as hits for its words: word → Map(row → hit). A name counts only when
 * every content word of it is in the query, whole or as a word form ("negotiations", "startup"), so a word of a longer
 * name finds nothing through it. Each row filed under the name is then found by those words, at the subject weight.
 */
function namesIn(ix, q) {
  const out = new Map();
  if (!ix.names?.length) return out;
  const qs = [...new Set(q.filter((w) => !STOP.has(w)))];
  for (const { ws, rows } of ix.names) {
    const by = ws.map((n) => qs.find((w) => w === n) || qs.find((w) => sameStem(w, n)));
    if (by.some((w) => !w)) continue;
    by.forEach((w, k) => {
      const s = (w === ws[k] ? EXACT : STEM) * WEIGHTS.subject;
      const m = out.get(w) || out.set(w, new Map()).get(w);
      for (const i of rows) if (!((m.get(i)?.s || 0) >= s)) m.set(i, { strong: true, s, weight: WEIGHTS.subject, named: true });
    });
  }
  return out;
}

/**
 * The word index for a list of books: built once, then each query only looks at the books that
 * share a word with it.
 */
export function makeIndex(books) {
  const map = new Map(); // word → Map(book position → best field weight)
  const add = (w, i, weight) => {
    let m = map.get(w);
    if (!m) map.set(w, (m = new Map()));
    if ((m.get(i) || 0) < weight) m.set(i, weight);
  };
  books.forEach((b, i) => {
    for (const w of words(b.title)) add(w, i, WEIGHTS.title);
    for (const w of words(b.alt)) add(w, i, WEIGHTS.alt);
    for (const w of words(b.authors ?? b.author)) add(w, i, WEIGHTS.author);
    for (const w of words(b.tags)) add(w, i, WEIGHTS.tags);
    for (const w of words(b.aboutWords)) add(w, i, WEIGHTS.subject);
    for (const w of words(b.places)) add(w, i, WEIGHTS.place);
    for (const w of words(b.subtitle)) add(w, i, WEIGHTS.subtitle);
    for (const w of words(b.year)) add(w, i, WEIGHTS.year);
    for (const w of words(b.why)) add(w, i, WEIGHTS.why);
    for (const n of b.isbn || []) add(n, i, WEIGHTS.isbn);
  });
  const all = [...map.keys()].sort();
  const byStem = new Map();
  for (const w of all) for (const s of stems(w)) (byStem.get(s) || byStem.set(s, []).get(s)).push(w);
  const subjectTerms = new Set(books.flatMap((b) => words(b.subjectWords)));
  return { books, map, all, byStem, subjectTerms, titles: books.map((b) => normalize(b.title)), names: namesOf(books) };
}

/** The words in the index that start with p (binary search over the sorted words). */
function startingWith(ix, p) {
  let lo = 0;
  let hi = ix.all.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ix.all[mid] < p) lo = mid + 1;
    else hi = mid;
  }
  const out = [];
  for (let k = lo; k < ix.all.length && ix.all[k].startsWith(p); k++) out.push(ix.all[k]);
  return out;
}

// A word long enough to be forgiven one slip: four or more letters, and not a number. A word of four or
// five letters (SHORT_SLIP) is forgiven one only into a title or author word with its own first letter
// (WS-47: "gusn" finds Guns, "baerd" finds Beard, but a short word never turns into a description word).
const slips = (q) => q.length >= 4 && !/^\d+$/.test(q);
export const SHORT_SLIP = 5;
// A slip inside the start of a longer word ("meditatins" for "meditations" half typed) needs seven letters:
// six with one changed is another word ("soviet" is not "society"; Rhea, #429).
const PREFIX_SLIP = 7;
const NAMES = new Set([WEIGHTS.title, WEIGHTS.alt, WEIGHTS.author]);
// A short word's slip: a letter added or dropped, two letters swapped, or a key next to the one meant
// ("gusn", "baerd"; of five letters only, "beqrd"), never any other letter changed: "dune" is a word, not a slip of "dung".
const shortSlip = (q, w) => {
  // Four letters with one added or dropped is a word of its own just as often ("saas" is not Salas, "tzar" not
  // Tar; Theo's wide net W3d): only a swap is read as a slip of a four-letter word.
  if (q.length !== w.length) return q.length >= SHORT_SLIP && oneEdit(q, w);
  const diff = [...q].map((c, k) => (c === w[k] ? -1 : k)).filter((k) => k >= 0);
  // Four letters with one changed is as likely a word of its own that Stoa doesn't have ("ussr", "okrs", "saas")
  // as a slip of the one it found ("user", "ours", "saad"): only five-letter words are read that way (Rhea, #429).
  if (diff.length === 1) return q.length >= SHORT_SLIP && (NEAR.get(q[diff[0]]) || '').includes(w[diff[0]]);
  return diff.length === 2 && diff[1] === diff[0] + 1 && q[diff[0]] === w[diff[1]] && q[diff[1]] === w[diff[0]];
};
const namesAuthor = (ix, w) => { for (const weight of ix.map.get(w)?.values() || []) if (weight === WEIGHTS.author) return true; return false; };
/** True when a and b are at most `max` edits apart: a letter added, dropped or changed, or two next to each other swapped. */
export function editsWithin(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      row.push(d);
    }
    if (Math.min(...row) > max) return false;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length] <= max;
}
const namesBook = (ix, w) => { for (const weight of ix.map.get(w)?.values() || []) if (NAMES.has(weight)) return true; return false; };
const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';
// Keys next to each other on a keyboard: a slip in the first two letters is nearly always one of these,
// and trying every letter there would mean fetching most shards.
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const NEAR = new Map();
ROWS.forEach((row, r) =>
  [...row].forEach((c, k) => {
    const near = new Set([row[k - 1], row[k + 1]]);
    for (const d of [-1, 1]) {
      const other = ROWS[r + d] || '';
      for (const j of [k - 1, k, k + 1]) near.add(other[j]);
    }
    near.delete(undefined);
    NEAR.set(c, [...near].join(''));
  }),
);

/**
 * The first three letters a word one slip away from q can have. A slip after the fourth letter keeps
 * q's own; one in the first four (a letter changed, added, dropped or two swapped) can change them.
 */
export function slipStarts(q, lead = false) {
  const out = new Set([q.slice(0, 3)]);
  const head = q.slice(0, 5);
  for (let k = 0; k <= 3; k++) {
    out.add((head.slice(0, k) + head.slice(k + 1)).slice(0, 3)); // a letter dropped
    if (k < 3) out.add((head.slice(0, k) + head[k + 1] + head[k] + head.slice(k + 2)).slice(0, 3)); // two swapped
    // From the third letter on, any letter (those mostly share the word's own shard); before it, a
    // neighbouring key: changed for one next to it, or one next to it (or to the letter before it) added.
    // A missing first letter ("istory") could be any letter: only for a one-word query (lead), which may
    // load more shards (SLIP_SHARDS_ONE).
    const sub = k >= 2 ? LETTERS : NEAR.get(head[k]) || LETTERS;
    const add = k >= 2 ? LETTERS : k === 1 ? `aeiouy${head[0]}${head[1] || ''}` : lead ? LETTERS : '';
    for (const c of sub) out.add((head.slice(0, k) + c + head.slice(k + 1)).slice(0, 3)); // a letter changed
    for (const c of add) out.add((head.slice(0, k) + c + head.slice(k)).slice(0, 3)); // a letter added
  }
  return out;
}

/**
 * The word shards a page must add, once the query's own shards are in (ix), so that every word that
 * needs a slip can find it as the full index would: only for the words slipTargets picks, and
 * only shards that exist and aren't loaded yet. Empty for most queries.
 */
export function slipShards(core, ix, query) {
  if (isbn13(query)) return [];
  const key = shardKey(core.splits);
  const have = new Set(core.keys);
  const own = new Set(shardsFor(core, query));
  const out = new Set();
  for (const w of slipTargets(withShards(ix, core), words(query))) for (const p of slipStarts(w, words(query).length === 1)) if (have.has(key(p)) && !own.has(key(p))) out.add(key(p));
  return [...out];
}

// A query gets at most two words read as a slip, and at most 24 extra shards for them: a pasted
// sentence of typos would otherwise fetch dozens (Sage, #138). The rest answer with what matched.
// A one-word query may use 40: its first letter can be the one missing ("istory"), and any letter could
// go before it. That's about 20 KB at most, fetched together, and only for a word with no match.
const SLIP_WORDS = 2;
const SLIP_SHARDS = 24;
const SLIP_SHARDS_ONE = 40;

/**
 * An index that knows the shard layout (shardIndex sets it; a full index given it with this), so the
 * shard cap on slips picks the same words on the page and on the full index.
 */
export function withShards(ix, core) {
  if (!ix.shardOf) Object.assign(ix, { shardOf: shardKey(core.splits), shardSet: new Set(core.keys) });
  return ix;
}

/** The words of a query that may be read as a slip: in order, long enough, with no match of their own, within the caps. */
function slipTargets(ix, q) {
  const last = q[q.length - 1];
  const nm = namesIn(ix, q);
  const open = [...new Set(q.filter((w) => !STOP.has(w) && slips(w)))].filter((w) => !findWord(ix, w, w === last, true, false, nm.get(w)).size);
  if (!ix.shardOf) return Object.assign(open.slice(0, SLIP_WORDS), { open });
  const own = new Set(q.map(ix.shardOf));
  const extra = new Set();
  const out = [];
  for (const w of open) {
    if (out.length === SLIP_WORDS) break;
    // The caps count two-letter families, not files: a family split into three-letter shards (SPLIT_CAP) costs
    // a guess one small file, so finer shards never cost a word its slip.
    const mine = [...slipStarts(w, q.length === 1)].map(ix.shardOf).filter((k) => ix.shardSet.has(k) && !own.has(k)).map((k) => k.slice(0, 2));
    if (new Set([...extra, ...mine]).size > (q.length === 1 ? SLIP_SHARDS_ONE : SLIP_SHARDS)) continue; // too many for this word: try the next
    mine.forEach((k) => extra.add(k));
    out.push(w);
  }
  return Object.assign(out, { open });
}

/** 1 when w is q with two neighbouring letters swapped ("gusn", "guns"), else 0. */
function swapped(q, w) {
  if (q.length !== w.length) return 0;
  const d = [...q].flatMap((c, k) => (c === w[k] ? [] : [k]));
  return d.length === 2 && d[1] === d[0] + 1 && q[d[0]] === w[d[1]] && q[d[1]] === w[d[0]] ? 1 : 0;
}

/**
 * A two-word query that reads as a person's name Stoa doesn't carry ("harry potter"): both words are words of
 * authors' names, one of them mostly names authors, and no book has both. Its words then never find a book
 * one at a time (the Harry in a subtitle, the Potter who wrote about efficiency; Theo's wide net W2).
 */
function personNotCarried(ix, ws, per) {
  if (ws.length !== 2 || !ws.every((w) => namesAuthor(ix, w))) return false;
  // Mostly an author's name: more books have it in a byline than anywhere else (W3c: The Radical Potter has "potter").
  const mostlyAuthor = (w) => {
    const all = [...(ix.map.get(w)?.values() || [])];
    const by = all.filter((weight) => weight === WEIGHTS.author).length;
    return by > all.length - by;
  };
  if (!ws.some(mostlyAuthor)) return false;
  return ![...per[0].keys()].some((i) => per[1].has(i));
}

/** The books one typed word finds: position → { strong, s } (strong: a whole word or word form). */
function findWord(ix, q, last, exact = false, lead = false, named = null) {
  const hits = new Map();
  const put = (w, how) => {
    const m = ix.map.get(w);
    if (!m) return;
    for (const [i, weight] of m) {
      const s = how * weight;
      const h = hits.get(i);
      if (!h || s > h.s) hits.set(i, { strong: how >= STEM, s, weight, how });
    }
  };
  put(q, EXACT);
  for (const st of stems(q)) for (const w of ix.byStem.get(st) || []) if (w !== q) put(w, STEM);
  // The rows a genre or sub-genre name in the query finds for this word (namesIn).
  if (named) for (const [i, h] of named) if (!((hits.get(i)?.s || 0) >= h.s)) hits.set(i, h);
  // The start of a longer word, for the word still being typed, and only when it isn't a word on the
  // list already: "gen" finds The Gene and Grant ("general"), but "gene" finds books about genes, not Grant through "general" (Cooper).
  if (last && q.length >= 3 && !ix.map.has(q)) for (const w of startingWith(ix, q)) if (w !== q) put(w, PREFIX);
  // A slip in a number (a year, an ISBN) is a different number, so only words get one.
  // Only words that start the way one slip of q could start (slipStarts), so a page that loads those
  // words' shards (slipShards) slips exactly as the full index does, typos in the first letters included.
  if (!exact && slips(q) && !hits.size) {
    const short = q.length <= SHORT_SLIP;
    const near = [...slipStarts(q, lead)]
      .flatMap((p) => startingWith(ix, p))
      .filter((w) => (short ? w[0] === q[0] && shortSlip(q, w) && namesBook(ix, w) : Math.abs(w.length - q.length) <= 2 && (oneEdit(q, w) || (q.length >= PREFIX_SLIP && oneEdit(q, w.slice(0, q.length))))));
    // Two slips, for an author's surname only (Rhea's search round, Y06: "kahnamen" for Kahneman): a word of seven
    // letters or more, with its own first three letters, so the page needs no shard beyond the word's own. Never a
    // title, subtitle or topic word: two slips there read one word as another ("ken horton").
    if (!near.length && q.length >= PREFIX_SLIP) near.push(...startingWith(ix, q.slice(0, 3)).filter((w) => w.length >= PREFIX_SLIP && Math.abs(w.length - q.length) <= 2 && namesAuthor(ix, w) && editsWithin(q, w, 2)));
    for (const w of near) put(w, SLIP);
    // The word the page says it read instead ("Showing results for …"): the slip found in most books.
    // Two letters swapped is the likelier slip, so it wins over a dropped or added letter whatever the counts: "gusn"
    // is "guns", not "gun" (Theo's wide net W2 added Gun Country).
    if (hits.size) hits.slip = near.reduce((a, w) => (swapped(q, w) - swapped(q, a) || (ix.map.get(w)?.size || 0) - (ix.map.get(a)?.size || 0)) > 0 ? w : a);
  }
  return hits;
}

// What a closest book may match on: what it is about, not who wrote it or the why line (Juno, #145).
const ABOUT = new Set([WEIGHTS.title, WEIGHTS.alt, WEIGHTS.subtitle, WEIGHTS.tags, WEIGHTS.subject]);
// Words too broad to make a book close on their own: half the list is a history or a life (Juno, Vera, #145).
const GENERIC = ['history', 'book', 'guide', 'introduction', 'story', 'life'];
// Everyday words that say nothing about what a book is about: a book is never close on one of them alone
// (a search for "logos that last"). Numbers in words count here too.
export const COMMON = new Set([
  'last', 'first', 'second', 'third', 'next', 'that', 'this', 'these', 'those', 'than', 'then', 'there', 'here',
  'they', 'them', 'their', 'your', 'yours', 'what', 'when', 'where', 'which', 'while', 'with', 'from', 'into', 'over',
  'under', 'after', 'before', 'without', 'within', 'between', 'through', 'about', 'also', 'just', 'only', 'even',
  'ever', 'never', 'every', 'very', 'really', 'much', 'many', 'more', 'most', 'some', 'other', 'others', 'same',
  'such', 'still', 'well', 'will', 'would', 'could', 'should', 'make', 'made', 'makes', 'making', 'take', 'takes',
  'thing', 'things', 'ways', 'want', 'need', 'like', 'good', 'best', 'better', 'great', 'little', 'long', 'back',
  'again', 'always', 'something', 'anything', 'everything', 'nothing', 'options', 'option', 'three', 'four', 'five',
  'seven', 'eight', 'nine', 'twelve', 'hundred', 'thousand', 'million', 'billion', 'books', 'read', 'reads', 'reading',
  'people',
]);
// The relevance floor for closest books (Juno's SPEC-RR-SEARCH "closest" state). The query's content words are
// those of 4+ letters that aren't small (STOP), everyday (COMMON) or generic (GENERIC) words or numbers. A book
// must share CLOSEST_FLOOR of them (closestFloor, at least one), and a book that shares only one must match it
// whole, not by a word form ("logos that last" is not No Logo). Below it there is no closest list, and the page
// offers the Amazon search instead.
export const CLOSEST_FLOOR = 1 / 3;
// Words that only frame a phrase when the next word follows: "the art of persuasion" asks about persuasion.
export const FRAMES = { art: 'of', how: 'to', guide: 'to', introduction: 'to', science: 'of' };
/** The frame words a query uses as a frame ("art" in "the art of war"): not a subject, and not a word to search on. */
export const framed = (query) => {
  const q = words(query);
  return new Set(q.flatMap((w, k) => (FRAMES[w] && FRAMES[w] === q[k + 1] ? [w] : [])));
};

/** Words a closest book must share, for a query with `content` content words: a third of them, and at least one. */
export const closestFloor = (content) => Math.max(1, Math.ceil(content * CLOSEST_FLOOR - 1e-9));

/**
 * The closest real books when nothing matches a query: up to `max` books that share a longer word of it
 * (4+ letters, not a small word), whole or as a word form, in the title or subjects. More words matched
 * ranks first, then whole words. A book found only through a word form of one word ("edited" for
 * "editing") is left out when any book does better, so the list can be shorter (Juno, #145).
 * A book must share at least one specific word: not a subject's name ("history", "science") and not a
 * generic word (GENERIC). With none, there's no closest list, and the subjects below say the rest.
 */
export function closestBooks(ix, query, max = 3) {
  const ws = [...new Set(words(query).filter((w) => w.length >= 4 && !STOP.has(w) && !COMMON.has(w) && !/^\d+$/.test(w)))];
  const floor = closestFloor(ws.filter((w) => !GENERIC.some((g) => g === w || sameStem(g, w))).length);
  const broad = (w) => ix.subjectTerms.has(w) || GENERIC.some((g) => g === w || sameStem(g, w));
  const per = new Map();
  const nm = namesIn(ix, words(query));
  if (ws.length === 2 && personNotCarried(ix, ws, ws.map((w) => findWord(ix, w, false, true, false, nm.get(w))))) return [];
  for (const w of ws)
    for (const [i, h] of findWord(ix, w, false, true, false, nm.get(w))) {
      if (!ABOUT.has(h.weight)) continue;
      const r = per.get(i) || per.set(i, { i, n: 0, full: 0, s: 0, specific: false }).get(i);
      r.n++;
      if (h.s >= EXACT * h.weight) r.full++;
      if (!broad(w)) r.specific = true;
      r.s += h.s;
    }
  let out = [...per.values()].filter((r) => r.specific && r.n >= floor && (r.n >= 2 || r.full));
  if (out.some((r) => r.n >= 2 || r.full)) out = out.filter((r) => r.n >= 2 || r.full);
  const b = ix.books;
  out.sort((x, y) => y.n - x.n || y.full - x.full || y.s - x.s || (b[y.i].pick ? 1 : 0) - (b[x.i].pick ? 1 : 0) || x.i - y.i);
  return out.slice(0, max).map((r) => b[r.i]);
}

/**
 * Which books in a search result match the query strongly: every distinctive word of it in what the book is about
 * (title, other title, subtitle, topics, subjects) or its author, not only in the why line, a place or a year. A
 * distinctive word is a content word that isn't everyday (COMMON), generic (GENERIC), a number, or a subject's own
 * name ("history", "science"). "the history of coffee" has one, coffee, so five general history books are not a
 * strong match; "history of science" has none, so a book matching its subject words is one. For a fallback that
 * shows search results only when they answer the query (Ask Stoa's no-fit state, Juno 16:19 UTC Nov 15).
 * Returns a Set of book indexes (book.i, the keys of result.hits); empty when nothing matches strongly.
 */
const STRONG = new Set(['title', 'alt', 'subtitle', 'tags', 'subject', 'author']);
const ABOUT_FIELDS = new Set(['title', 'alt', 'subtitle', 'tags']);
export function strongMatches(ix, result) {
  const ws = result?.words || [];
  const broad = (w) => ix.subjectTerms.has(w) || GENERIC.some((g) => g === w || sameStem(g, w));
  const small = (w) => STOP.has(w) || COMMON.has(w) || /^\d+$/.test(w);
  const key = ws.flatMap((w, k) => (small(w) || broad(w) ? [] : [k]));
  // No distinctive word ("history of science", "a history of money"): every content word must match, and the rarest
  // of them must be in what the book is about, not only its subject's name. A history book filed under Science is
  // not, on that alone, a history of science (Vera B on #619).
  const content = ws.flatMap((w, k) => (small(w) ? [] : [k]));
  const df = (k) => ix.map.get(ws[k])?.size || Infinity; // a word only a subject name holds is not the rarest
  const rarest = content.length ? content.reduce((x, y) => (df(y) <= df(x) ? y : x)) : -1; // a tie goes to the later word ("history of money")
  // "books like Atomic Habits" asks for other books: the named book itself is not an answer (Vera B on #619).
  const like = ws.lastIndexOf('like');
  const gist = (list) => list.filter((w) => !small(w)).join(' ');
  const named = like >= 0 ? gist(ws.slice(like + 1)) : '';
  const isNamed = (i, h) => {
    if (!named) return false;
    const t = ix.titles?.[i];
    if (t) return gist(words(t)) === named;
    return ws.slice(like + 1).every((w, j) => small(w) || h[like + 1 + j] === 'title');
  };
  const at = (b) => b.i ?? ix.books.indexOf(b);
  const rows = (result || []).map(at);
  // Books like a book Stoa has: sharing a word of its title ("power") says nothing about being like it, so nothing here
  // answers; Ask says so honestly (Vera B on #626).
  if (named && rows.some((i) => isNamed(i, result.hits?.get(i) || []))) return new Set();
  return new Set(
    rows.filter((i) => {
      const h = result.hits?.get(i) || [];
      if (key.length) return key.every((k) => STRONG.has(h[k]));
      if (!content.every((k) => STRONG.has(h[k]))) return false;
      // One subject word alone ("stoicism") is answered by that subject's books (Vera B on #626).
      return content.length === 1 || ABOUT_FIELDS.has(h[rarest]);
    }),
  );
}

/** Books with every one of these words in the title, in list order (a query of only small words). */
function titleOnly(ix, ws) {
  const sets = ws.map((w) => new Set([...ix.map.get(w)].filter(([, weight]) => weight === WEIGHTS.title).map(([i]) => i)));
  const rows = [...sets[0]].filter((i) => sets.every((x) => x.has(i))).sort((a, b) => a - b);
  return Object.assign(rows.map((i) => ix.books[i]), { words: ws, hits: new Map(rows.map((i) => [i, ws.map(() => 'title')])) });
}

/**
 * The field a typed word matched in a book, for ranking over stubs (site/rec/search-rank.js `hits`): 'title', 'alt',
 * 'author', 'subtitle', 'tags', 'subject', 'year', 'why', 'place', or null. A topic tag's other name (aboutWords) is a tag; a
 * place is its own field, below every title, author and topic match in the ranker (Vera, #448). A
 * genre, sub-genre or subject name the query holds whole is 'subject': the ranker reads which it was from the row's
 * own names. An author counts only as the whole name word that was typed, or the one a typo was read as: the start
 * of a longer name ("longer" in Longerich) is no author match (Rhea, on #421).
 */
const FIELD = new Map([[WEIGHTS.title, 'title'], [WEIGHTS.alt, 'alt'], [WEIGHTS.subtitle, 'subtitle'], [WEIGHTS.tags, 'tags'], [WEIGHTS.subject, 'tags'], [WEIGHTS.place, 'place'], [WEIGHTS.year, 'year'], [WEIGHTS.why, 'why']]);
function fieldOf(h) {
  if (!h) return null;
  if (h.named) return 'subject';
  if (h.weight === WEIGHTS.author) return h.how === EXACT || h.how === SLIP ? 'author' : null;
  return FIELD.get(h.weight) || null;
}

const indexes = new WeakMap();
const indexOf = (books) => {
  let ix = indexes.get(books);
  if (!ix) indexes.set(books, (ix = makeIndex(books)));
  return ix;
};

/** Words that ask for recent books with a subject: "new history books" is History, newest first. */
export const RECENT = new Set(['new', 'newest', 'recent', 'latest']);

/**
 * The books that match a query, best first (see the top of this file). When no book matches every
 * word of a longer query, the books that match all but one come back instead, marked partial, so
 * "roman empire" still finds Rome books; the page says they're the closest, not exact.
 */
export function search(ix, query, { exact = false } = {}) {
  const isbn = isbn13(query);
  const q = isbn ? [isbn] : words(query);
  if (!q.length) return [];
  let needed = q.filter((w) => !STOP.has(w));
  // Only small words ("the", "how to") say nothing about a book, so nothing comes back (Cooper), unless
  // a longer one is a word of a title: "book" still finds How to Read a Book.
  if (!needed.length) {
    const titled = q.filter((w) => w.length >= 4 && [...(ix.map.get(w) || [])].some(([, weight]) => weight === WEIGHTS.title));
    if (!titled.length) return [];
    return titleOnly(ix, titled);
  }
  // "new history books" asks for History, newest first; "new york" is still a place.
  const rest = needed.filter((w) => !RECENT.has(w));
  const newest = rest.length > 0 && rest.length < needed.length && rest.every((w) => ix.subjectTerms.has(w));
  if (newest) needed = rest;
  const must = needed.length ? needed : q;
  const last = q[q.length - 1];
  const take = exact ? null : slipTargets(ix, q);
  const may = new Set(take || []);
  // A word left unread by the caps can't match anything: answer with what the others match, and say
  // it's partial, rather than with nothing.
  const left = take ? take.open.filter((w) => !may.has(w)) : [];
  const kept = left.length ? must.filter((w) => !left.includes(w)) : must;
  if (kept.length && kept.length < must.length) {
    const r = search(ix, kept.join(' '), { exact });
    r.partial = true;
    r.missed = [...new Set([...(r.missed || []), ...left])];
    return r;
  }
  const nm = namesIn(ix, q);
  const per = must.map((w) => findWord(ix, w, w === last, exact || !may.has(w), q.length === 1, nm.get(w)));
  // A corrected word beside one nothing matches, even with a slip ("awlking suthon"): answer for the
  // words that do match, as when the caps leave a word out, and name the one that didn't.
  const none = must.filter((w, k) => !per[k].size);
  if (none.length && none.length < must.length && per.some((h) => h.slip)) {
    const r = search(ix, q.filter((w) => !none.includes(w)).join(' '), { exact });
    r.partial = true;
    r.missed = [...new Set([...(r.missed || []), ...none])];
    return r;
  }
  const found = new Map();
  per.forEach((hits) => {
    for (const [i, h] of hits) {
      const r = found.get(i) || found.set(i, { n: 0, strong: 0, s: 0 }).get(i);
      r.n++;
      r.strong += h.strong ? 1 : 0;
      r.s += h.s;
    }
  });
  let need = must.length;
  if (personNotCarried(ix, must, per)) return Object.assign([], { words: must, hits: new Map() });
  if (![...found.values()].some((r) => r.n === need) && need >= 2) {
    // Closest: all words but one, counting only whole-word matches on what a book is about. A lone letter or the
    // frame of a phrase ("the art of …", "how to …") never counts: "the art of x" is not Ibram X. Kendi, nor
    // every book on art.
    need -= 1;
    const frame = new Set(q.flatMap((w, k) => (FRAMES[w] && FRAMES[w] === q[k + 1] ? [w] : [])));
    const counts = (w) => w.length > 1 && !frame.has(w);
    for (const [i, r] of found) {
      const hit = per.map((h, k) => counts(must[k]) && h.get(i)?.strong && TOPICAL.has(h.get(i).weight));
      // An everyday word helps ("the second world war") but never carries a book alone ("fonts that last").
      r.n = hit.some((x, k) => x && !COMMON.has(must[k])) ? hit.filter(Boolean).length : 0;
    }
  }
  for (const [i, r] of found) if (r.n < need) found.delete(i);
  // "new history books": only books on that subject, so the newest are History's newest.
  if (newest)
    for (const i of found.keys()) {
      const own = new Set(words(ix.books[i].subjectWords));
      if (!rest.every((w) => own.has(w))) found.delete(i);
    }
  // Small words only help: "the power broker" over another power book.
  for (const w of q)
    if (STOP.has(w) && needed.length)
      for (const [i, h] of findWord(ix, w, w === last)) {
        const r = found.get(i);
        if (r) r.s += h.s / 4;
      }
  const typed = q.join(' ');
  // A word that names a subject ("psychology", "economics") asks for books on it: a book filed under that
  // subject outranks one that only has the word in a title or tag (The Art of Visual Perception's
  // "psychology" tag). Less than an exact title (+60), so a book called "Psychology" still leads.
  const asked = needed.filter((w) => ix.subjectTerms.has(w));
  const out = [];
  for (const [i, r] of found) {
    if (asked.length) {
      const own = new Set(words(ix.books[i].subjectWords));
      r.s += SUBJECT_ASKED * asked.filter((w) => own.has(w)).length;
    }
    const t = ix.titles[i] || ''; // a shard index has the titles that could start with what was typed
    if (t === typed) r.s += 60;
    else if (t.startsWith(typed) || t.replace(/^(the|a|an) /, '').startsWith(typed)) r.s += 25;
    if (ix.books[i].pick && per.every((h) => (h.get(i)?.weight || 0) >= WEIGHTS.author)) r.s += 30; // Mason: only when every word hits title, alt or author // a curated pick that matches as strongly outranks a catalog title that merely starts with the word ("feynman")
    out.push({ i, ...r });
  }
  const b = ix.books;
  const first = (x) => String(b[x].pub || b[x].year || '');
  const recent = (x, y) => first(y.i).localeCompare(first(x.i));
  out.sort(
    (x, y) =>
      y.n - x.n ||
      y.strong - x.strong ||
      (newest ? recent(x, y) : 0) ||
      y.s - x.s ||
      (b[y.i].pick ? 1 : 0) - (b[x.i].pick ? 1 : 0) ||
      recent(x, y) ||
      x.i - y.i,
  );
  const result = out.map((r) => b[r.i]);
  // For ranking (searchRank): the content words searched, and for each book the field each one matched.
  result.words = must;
  result.hits = new Map(out.map((r) => [r.i, per.map((h) => fieldOf(h.get(r.i)))]));
  if (need < must.length) result.partial = true;
  // Exact title or author matches, which stay first whatever the sort (refine.js): the title is what was
  // typed, or every word found the author and nothing better.
  result.exact = new Set(out.filter((r) => (ix.titles[r.i] || '') === typed || (need === must.length && per.every((h) => h.get(r.i)?.weight === WEIGHTS.author && h.get(r.i).strong))).map((r) => r.i));
  // The exact titles among them lead the exact authors (a book called Grant before Adam Grant's books).
  result.exactTitle = new Set(out.filter((r) => (ix.titles[r.i] || '') === typed).map((r) => r.i));
  // The words nothing matched, so the page can say so ("No match for “suthon”").
  const missed = must.filter((w, k) => !per[k].size);
  if (result.partial && missed.length) result.missed = missed;
  // A misspelt word read as its closest spelling: the page says what it searched for (did you mean).
  const slips = new Map(must.map((w, k) => [w, per[k].slip]).filter(([, s]) => s));
  if (slips.size) {
    // Show what the corrected words find, so "marcus aurelus" lists what "marcus aurelius" does. A corrected word can
    // complete a subject or genre name the typed one couldn't ("pschology"), so this runs even when nothing matched yet.
    const meant = q.map((w) => slips.get(w) || w).join(' ');
    const again = search(ix, meant, { exact: true });
    if (!again.length && !result.length) return result;
    const out2 = again.length ? again : result;
    out2.meant = meant;
    out2.fixes = [...slips]; // [typed, read as] for each corrected word
    return out2;
  }
  return result;
}

/** The books that match, best first. books: rows from booksFrom() (or objects with the same fields). */
export function rank(books, query) {
  return search(indexOf(books), query);
}

/** 1 when one book matches the query, else 0 (for checks on a single book). */
export function score(book, query) {
  return rank([book], query).length ? 1 : 0;
}

const subjectsOf = (books) => {
  const seen = new Map();
  for (const b of books) b.subjects.forEach((id, k) => seen.has(id) || seen.set(id, { id, label: b.labels[k] }));
  return seen;
};

/**
 * The nearest subjects for a query that found nothing: subjects whose books match any one typed word,
 * most first. Empty when nothing is near; then the page offers every subject instead of three that
 * would look chosen for the query (Wren's #63 check).
 */
export function nearShelves(books, query, max = 3, ix = indexOf(books)) {
  const all = subjectsOf(books);
  const n = new Map();
  const frame = framed(query); // "the art of war" is about war, not Arts (Vera, #257)
  for (const w of words(query))
    if (!STOP.has(w) && !frame.has(w)) for (const b of search(ix, w)) for (const s of b.subjects) n.set(s, (n.get(s) || 0) + 1);
  return [...n]
    .sort((x, y) => y[1] - x[1])
    .slice(0, max)
    .map(([id, k]) => ({ ...all.get(id), n: k }));
}

/** The subject a query names exactly ("history", "The Stoics", "lives"), if any, with its book count. */
export function namedShelf(books, query) {
  const q = normalize(query).replace(/^the /, '');
  if (!q) return null;
  for (const s of subjectsOf(books).values())
    if (normalize(s.label).replace(/^the /, '') === q || s.id === q)
      return { ...s, n: books.filter((b) => b.subjects.includes(s.id)).length };
  return null;
}
