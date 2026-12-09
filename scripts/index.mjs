// Small data files the site's scripts load instead of the whole of books.json (catalog/SCALE.md):
//   site/scope.json         topic and book ids only, for Ask (ask-scope.js)
//   site/search-index.json, site/search/w/*, site/search/r/*, site/isbn/<d>.json   for search boxes (v3, below)
//   site/search/meaning-text.json   the text each row is embedded from, for meaning search on the stoa Worker
//   site/app-books.json     every book with a public page, for the app's save-any-book check (appBooks)
// Built from site/books.json, so run it after `node scripts/books.mjs`: `node scripts/index.mjs`.
// test/index.test.mjs fails when any of them is out of date or over its size budget.

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readOverlay, CATALOG_LABELS, CATALOG_ALIASES } from './books.mjs';
import { readRanking, basisLines } from './home.mjs';
import { trustLine, readingRoomOn } from './reading-room.mjs';
import { galleryOn } from './gallery.mjs';
import { peopleMode, peopleOf, namesById, namesByGroup } from './people.mjs';
import { lengthOf, LENGTH_CODES, rbMask, RECOMMENDERS } from '../site/refine.js';
import { parseCatalog, indexable, parsePickCovers, withPickCovers, shownText } from './catalog.mjs';
import { validCover, gbZoom } from './covers.mjs';
import { gzipSync } from 'node:zlib';
import { gradeOf } from './grade.mjs';
import { createHash } from 'node:crypto';
import { slugOf } from '../site/index-rows.js';
import { makeIndex, bookFrom, aboutNames, aboutWords, shardKey, idKey, CODES } from '../site/search.js';
import { trustAt } from '../site/search-core.js';
import { MEANING, bookText } from '../site/rec/meaning.js';
import { isbnsOf } from './search.mjs';

const site = (p) => fileURLToPath(new URL(`../site/${p}`, import.meta.url));

/** Topic and book ids, in the shape ask-scope.js's scopeFrom() already reads. */
export function scope(books) {
  return { topics: books.topics.map((t) => ({ id: t.id, books: t.books.map((b) => ({ id: b.id })) })) };
}

// Index v3: word-sharded (Mason with Forge, catalog/SEARCH-SHARDS.md). A search costs about the same
// whatever the catalog's size, because a page only fetches the files for the words typed:
//   search-index.json   the core, fetched on focus: counts, subjects, the picks' rows, and for every row
//                       its first-publication date and subject ids (all the ranking needs besides words).
//   search/w/<key>.json for each word whose key (first two letters, or three where a shard was split) is
//                       <key>: its postings [rowDelta*8 + weightCode], plus the normalized titles that
//                       start with one of its words (after a leading the/a/an), for the title bonus.
//   search/r/<n>.json   rows n*32 .. n*32+31, every field, fetched only for the rows a page shows.
//   search/id/<k>.json  { id: row } for ids starting with <k> (idKey), for shared lists (kept-shared.js).
//   search/look/<k>.json  { look: { id: [cover, subjects, label, grade?] } } for search-only books (look.json has the shelf books).
//   isbn/<d>.json       { isbn13: row } for ISBNs ending in digit d. Fetched only for an ISBN query.
// site/search.js turns the loaded shards into the same word index makeIndex() builds from every row,
// and ranks with the same search(), so results don't depend on which files are in (test/index.test.mjs).
// year is the original first-publication year, never an edition's; pub is "YYYY-MM" when known; pages
// only when sourced (else 0); pick is 1 for Stoa's curated picks; why is a pick's own line (Mason, row 3),
// searched at the lowest weight. Rows are compact (compact() below; site/index-rows.js reads them).
export const FIELDS = ['id', 'title', 'authors', 'year', 'subjects', 'path', 'pick', 'why'];
// cover (Gallery search rows): the work's Open Library cover id; '' for none.
export const DETAIL_FIELDS = ['subtitle', 'pub', 'pages', 'alt', 'tags', 'cover', 'places'];
export const ALL_FIELDS = [...FIELDS, ...DETAIL_FIELDS];

/** A curated book from books.json, or a catalog work (which carries pick: false), as { field: value }. */
//
// year and pub describe the WORK's first publication, never an edition's (Sage): a 1962 book reissued
// in 2025 has year "1962", and so never counts as recent. Catalog works carry first_published
// {year, date}; their editions' dates are ignored here on purpose.
function row(b, subject) {
  // A date known only at edition level can be a reprint's, so search shows no date for it (#85).
  const first = b.first_published?.level === 'edition' ? { year: '' } : b.first_published || {};
  const year = String(first.year ?? b.year ?? '');
  const pub = String(first.date || b.pub || '').slice(0, 7);
  return {
    id: b.id,
    title: b.title,
    subtitle: b.subtitle || '',
    authors: b.author || (b.authors || []).map((a) => a.name || a).join(', '),
    year: /^-?\d{1,4}$/.test(year) ? year : '',
    pub: /^\d{4}-\d{2}$/.test(pub) && pub.startsWith(year) ? pub : '',
    subjects: Array.isArray(subject) ? subject : [subject],
    path: b.path || `/book/${b.id}`,
    pick: b.pick === false ? 0 : 1,
    // A counted, sourced length only: "Under 50 pages" is a band, not a count.
    pages: Number.isInteger(b.pages) && b.pages > 0 && /\bPages: \d+ \(/.test(b.notes || '') ? b.pages : 0,
    // WS-56: a non-English original title (Lettres philosophiques) is a search alias; cards keep the English title.
    alt: [...(b.alt || []), ...(b.original_title ? [b.original_title] : [])],
    tags: (b.tags || []).slice(0, 6),
    why: b.pick === false ? '' : b.why || '',
    cover: coverToken(b.cover),
    places: placeWords(b.facets?.places),
  };
}

/** A stored cover as the index carries it: an Open Library cover id, g<zoom>:<Google Books volume id>, or ''. */
export function coverToken(cover) {
  if (!validCover(cover)) return '';
  return cover.source === 'google' ? `g${gbZoom(cover, 'M')}:${cover.id}` : String(cover.id);
}


const empty = (v) => v === '' || v === 0 || (Array.isArray(v) && !v.length);
const trim = (r) => {
  while (r.length && empty(r[r.length - 1])) r.pop();
  return r;
};

/**
 * A core row: id is "" when slugOf(title, authors) gives it back, path is "" when it's /book/<id>, and
 * trailing empty fields are cut (batch 1: id and path were 137 KB of 248). slugOf is the very function
 * the browser runs (site/index-rows.js), so the two can't drift.
 */
export function compact(o, fields = FIELDS) {
  const r = fields.map((k) => o[k]);
  if (o.path === `/book/${o.id}`) r[fields.indexOf('path')] = '';
  if (slugOf(o.title, o.authors) === o.id) r[fields.indexOf('id')] = '';
  return trim(r);
}

const gz = (o) => gzipSync(JSON.stringify(o)).length;

// Place headings that are other languages' names for places already listed in English (Rhea, argmax placeWords).
const FOREIGN_PLACES = new Set(['Estados Unidos', 'Grande-Bretagne', 'URSS', 'Allemagne', 'Alemania', 'Deutschland', 'Inglaterra', 'Angleterre', 'Russie', 'Chine', 'Italie', 'Espagne', 'Japon', 'Europa']);

/**
 * A work's places (works.jsonl facets.places, from its Open Library subjects) as search words, by the rule Rhea's
 * blind read tested (argmax #98 placeWords, sprint-4/search-eval/PLACES-BLIND-READ.md). Each row carries them
 * (the `places` field), so the shards and every reader of the rows agree: English headings only (none
 * with an accented letter, none from FOREIGN_PLACES), bracketed qualifiers dropped ("New York (N.Y.)" is "New York"),
 * each once. They are indexed at the place weight (search-core.js WEIGHTS.place, just under a subject word), so a
 * place finds the books about it without outranking a title, and never makes a book close on its own.
 */
export function placeWords(places = []) {
  const out = [];
  for (const p of places || []) {
    if (typeof p !== 'string' || /[^\x00-\x7F]/.test(p) || FOREIGN_PLACES.has(p.trim())) continue;
    const name = p.replace(/\s*\([^()]*\)/g, '').replace(/\s+/g, ' ').trim();
    // A heading Open Library stored broken ("N.Y.) Harlem (New York") is dropped, not guessed at: its stray "N.Y."
    // would make the letter y a search word.
    if (!name || /[()]/.test(name)) continue;
    // So is one that leads with a state's abbreviation ("N.Y. Attica", Blood in the Water; Theo, wide net W1).
    if (/^(?:[A-Z]\.){2,} \S/.test(name)) continue;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

export const CHUNK = 32; // rows per search/r/<n>.json
// A two-letter shard bigger than this (gz) splits into three-letter ones. 4 KB, not 24: a one-word slip
// ("eocnomics") may load up to 40 shards for the letter that could go first, and at twice batch 1 those
// two-letter shards summed to 150.3 KB with the core and rows, over Forge's 150. Split, it loads only the
// three-letter shard each guess needs: 114.5 KB worst, core +1.1 KB (test/shards.test.mjs).
export const SPLIT_CAP = 4 * 1024;
const ARTICLE = /^(the|a|an)$/;

/**
 * Index v3 (above): { 'search-index.json': core, 'search/w/<key>.json': shard, 'search/r/<n>.json':
 * chunk, 'isbn/<d>.json': isbns } as objects. The postings come from site/search.js's own makeIndex()
 * over the rows exactly as the browser decodes them, so the two can't disagree about a word.
 */
export function shardedIndex(books, built = new Date().toISOString().slice(0, 10), works = [], { splitCap = SPLIT_CAP, chunk = CHUNK, ranking = null, pickCovers = {}, recognition = {}, descriptions = new Map(), topicTags = new Map(), genres = null, people = null, groups = null, groupNames = null } = {}) {
  const { rows, subjects } = collect(books, works, pickCovers, topicTags);
  const list = [...rows.values()];
  const full = list.map((r) => compact(r.row, ALL_FIELDS));
  // Genres v2 and synonyms (SPEC-SEARCH §1): what each row is about beyond its own words, carried by the core.
  const about = genreCore(genres, list);
  const ix = makeIndex(full.map((r, i) => {
    const b = bookFrom(ALL_FIELDS, r, subjects);
    return Object.assign(b, { aboutNames: aboutNames(about, i), aboutWords: aboutWords(about, i, b.tags) });
  }));
  const P = list.filter((r) => r.rank == null).length; // picks are rows 0 .. P-1
  const posting = (m) => {
    let prev = 0;
    return [...m].sort((x, y) => x[0] - y[0]).map(([i, weight]) => {
      const v = (i - prev) * 16 + CODES.indexOf(weight);
      prev = i;
      return v;
    });
  };
  // A title is filed under its first word, or under the word after a leading the/a/an: the title bonus
  // only applies when the title starts with what was typed, and that word's shard is always loaded.
  const titleWord = (t) => {
    const ws = t.split(' ');
    return ARTICLE.test(ws[0]) && ws[1] ? ws[1] : ws[0];
  };
  const fill = (keyOf) => {
    const files = new Map();
    const file = (k) => files.get(k) || files.set(k, { v: 3, w: {}, t: {} }).get(k);
    for (const [w, m] of ix.map) file(keyOf(w)).w[w] = posting(m);
    ix.titles.forEach((t, i) => t && (file(keyOf(titleWord(t))).t[i] = t));
    return files;
  };
  const two = fill((w) => w.slice(0, 2));
  const splits = [...two].filter(([, o]) => gz(o) > splitCap).map(([k]) => k).sort();
  const keyOf = shardKey(splits);
  const shards = splits.length ? fill(keyOf) : two;
  // Subjects carry their book counts, for "All N books on History" without loading every row.
  const n = {};
  for (const r of list) for (const id of r.row.subjects) n[id] = (n[id] || 0) + 1;
  const ids = Object.keys(subjects);
  const stand = standing(list, ranking);
  const core = {
    v: 3,
    built,
    count: list.length,
    picks: P,
    chunk,
    fields: ALL_FIELDS,
    subjects: Object.fromEntries(ids.map((id) => [id, { ...subjects[id], n: n[id] || 0 }])),
    splits,
    keys: [...shards.keys()].sort(), // every shard that exists, so a page never asks for one that doesn't
    // Per row: its first-publication date (pub, else year) and its subjects as positions in `subjects`.
    dates: list.map((r) => r.row.pub || r.row.year || ''),
    subj: list.map((r) => r.row.subjects.map((id) => ids.indexOf(id))),
    rows: full.slice(0, P),
    ...stand,
    // The Reading Room's search page (SPEC-RR-SEARCH.md §2): each row's length band (0 none, 1 short, 2 medium,
    // 3 long, from a counted page count only), for the Length filter. A to Z order is its own file (search/az.json),
    // fetched only when that sort is chosen, so no other search pays for it.
    len: list.map((r) => LENGTH_CODES.indexOf(lengthOf(r.row.pages)) || 0).join(''),
    // Each row's one trust line when it has cited evidence (LABELS.md, Juno's copy pass §2): a prize result in
    // the prize's own word, else the recommenders. A pick with neither says "Editorial pick" in the browser.
    // Stored only where it differs from that row's basis line (tb: 1); trustAt() in search-core.js reads it back.
    ...trustCore(trustOf(list, ranking, recognition, people), stand.basis),
    // The Stoa grade (SPEC-STOA-GRADE): each row's tier as one character, 0 for none. Only while the switch is on
    // (scripts/grade.mjs), so the core is byte-identical without it.
    ...(list.some((r) => gradeOf(r.id)) ? { grade: list.map((r) => gradeOf(r.id) || 0).join('') } : {}),
    // Browse's Recommended by filter: each row's tech builder groups with a verified pick (recommenderGroups), as one
    // base-32 character of refine.js rbMask bits, 0 for none. Only while People is on, so the core is byte-identical without it.
    ...(groups && list.some((r) => groups.get(r.id)) ? { rb: list.map((r) => (groups.get(r.id) || 0).toString(32)).join('') } : {}),
    // With the filter on, a row's proof line leads with someone from a chosen group (Juno on #753): each such row's lead
    // name per group, in RECOMMENDERS order, '|'-joined ('' for a group with none). search.js trustLed reads it.
    ...(groups && groupNames && list.some((r) => groups.get(r.id)) ? { rbn: rbNames(list, groupNames) } : {}),
    ...about,
    ...tagCore(list),
  };
  const out = { 'search-index.json': core };
  out['search/az.json'] = { v: 3, az: list.map((r, i) => [sortTitle(r.row.title), i]).sort((x, y) => x[0].localeCompare(y[0], 'en') || x[1] - y[1]).map(([, i]) => i) };
  for (const [k, o] of [...shards].sort()) out[`search/w/${k}.json`] = o;
  for (let i = 0; i * chunk < full.length; i++) out[`search/r/${i}.json`] = { v: 3, rows: full.slice(i * chunk, (i + 1) * chunk) };
  // Id → row, filed by the id's first two characters, so a shared list (kept-shared.js) can find any
  // work from its id without loading every chunk.
  for (const [i, r] of list.entries()) ((out[`search/id/${idKey(r.id)}.json`] ||= { v: 3, id: {} }).id[r.id] = i);
  const isbn = Object.fromEntries([...'0123456789'].map((d) => [d, { v: 3, isbn: {} }]));
  list.forEach((r, i) => r.isbns.forEach((x) => (isbn[x.at(-1)].isbn[x] ??= i)));
  for (const [d, o] of Object.entries(isbn)) out[`isbn/${d}.json`] = o;
  // Every file carries the build's hash, so a page that loaded an older core can tell that a shard or
  // chunk it fetched is from a newer build (rows would be off by position) and start again (Forge, #111).
  const h = createHash('sha256').update(JSON.stringify(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex').slice(0, 12);
  for (const o of Object.values(out)) o.h = h;
  // My Shelf's covers and subject tones in one file (speed-app, sprint 6): id → [cover, subjects, first label]. A
  // shelf of 92 books needed ~150 id and row files for these, ~80 KB in small requests that held its first draw; this
  // is one ~40 KB file, asked for as the page starts. Written after the hash, under the same h, as meaning-text is. Public catalogue data only, nothing about the member.
  // Split by shelf (Forge, Nov 21, wide net): look.json holds the books that stand on a shelf (picks, and works the
  // genre map lists as shelf), so it stays small as the catalog grows; a search-only book's entry is in
  // search/look/<k>.json, filed by idKey as search/id/<k>.json is, fetched only when a member's shelf holds one.
  const lookOf = (r, i) => { const b = bookFrom(core.fields, full[i], core.subjects); return [r.id, [b.cover || '', b.subjects || [], b.labels?.[0] || null, ...(gradeOf(r.id) ? [gradeOf(r.id)] : [])]]; };
  const shelved = (r, i) => i < P || !genres || Boolean(genres.of.get(r.id)?.shelf);
  out['search/look.json'] = { v: 3, h, look: Object.fromEntries(list.flatMap((r, i) => (shelved(r, i) ? [lookOf(r, i)] : []))) };
  for (const [i, r] of list.entries()) if (!shelved(r, i)) ((out[`search/look/${idKey(r.id)}.json`] ||= { v: 3, h, look: {} }).look[r.id] = lookOf(r, i)[1]);
  // Meaning search (A5; stoa src/meaning.js): the text each row is embedded from, in row order, by the engine's
  // bookText() (the recipe argmax #57 evaluated). Written after the hash, under the same h.
  const label = (id) => subjects[id]?.label || id;
  out['search/meaning-text.json'] = {
    v: 3,
    h,
    model: MEANING.model,
    texts: full.map((r) => {
      const b = bookFrom(ALL_FIELDS, r, subjects);
      return bookText(b, label, descriptions.get(b.id) || '');
    }),
  };
  return out;
}

const GEN = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * The rows' topic tags, for ranking over stubs (site/search-order.js): `tagv` is every tag some row carries, sorted,
 * and `tg` maps a tagged row to its tags' positions in it. Few rows are tagged, so untagged rows have no entry.
 */
function tagCore(list) {
  const tagv = [...new Set(list.flatMap((r) => r.row.tags || []))].sort();
  if (!tagv.length) return {};
  const at = new Map(tagv.map((t, k) => [t, k]));
  const tg = {};
  list.forEach((r, i) => {
    if (r.row.tags?.length) tg[i] = r.row.tags.map((t) => at.get(t));
  });
  return { tagv, tg };
}
const TERM = /^[a-z0-9][a-z0-9' -]{1,39}$/;

/**
 * The core's genre fields (site/search-core.js genreOf, aboutNames, aboutWords): `genres` is the taxonomy in Discover order with
 * each genre's and sub-genre's synonyms, `gen` two characters per row (genre position, sub-genre position, "--" for a
 * row the map doesn't place), and `syn` the synonyms of the topic tags some row carries. {} without a taxonomy.
 */
function genreCore(g, list) {
  if (!g) return {};
  const at = new Map(g.taxonomy.map((x, k) => [x.id, k]));
  if (g.taxonomy.length > GEN.length || g.taxonomy.some((x) => x.subs.length > GEN.length)) throw new Error('genres.json: more genres or sub-genres than core.gen can number');
  const gen = list.map((r) => {
    const m = g.of.get(r.id);
    const k = m ? at.get(m.genre) : undefined;
    const j = k == null ? -1 : g.taxonomy[k].subs.findIndex(([id]) => id === m.sub);
    if (m && (k == null || j < 0)) throw new Error(`genre-map.tsv: ${r.id} is filed under ${m.genre}/${m.sub}, which genres.json doesn't have`);
    return m ? GEN[k] + GEN[j] : '--';
  });
  const used = new Set(list.flatMap((r) => r.row.tags));
  for (const t of g.syn.tag.keys()) if (!used.has(t)) throw new Error(`search-synonyms.tsv: no book carries the tag "${t}"`);
  return {
    genres: g.taxonomy.map((x) => [x.id, x.label, g.syn.genre.get(x.id) || [], x.subs.map(([id, label]) => [id, label, g.syn.sub.get(`${x.id}/${id}`) || []])]),
    gen: gen.join(''),
    syn: Object.fromEntries([...g.syn.tag].sort(([a], [b]) => (a < b ? -1 : 1))),
    // For ranking (site/search-order.js): one character per row, "1" for a book on its genre's shelf; and the aliases.
    shf: list.map((r) => (g.of.get(r.id)?.shelf ? '1' : '0')).join(''),
    alias: Object.fromEntries([...(g.syn.alias || [])].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, ws]) => [k, ws.join(' ')])),
  };
}

/**
 * Genres v2 for search (SPEC-SEARCH §1): the taxonomy (data/catalog/genres.json), each book's genre and sub-genre
 * (genre-map.tsv), and the curated synonyms (search-synonyms.tsv: kind, key, words; kind is genre, sub or tag, key a
 * genre id, "genre/sub" or a topic tag, words comma-separated). A synonym for a genre or sub-genre that doesn't exist,
 * a repeated key or a malformed word throws, so a typo never ships as a dead search term. null without genres.json.
 */
export function readGenres(dir = join(fileURLToPath(new URL('..', import.meta.url)), 'data', 'catalog')) {
  const file = (f) => join(dir, f);
  if (!existsSync(file('genres.json')) || !existsSync(file('genre-map.tsv'))) return null;
  const taxonomy = JSON.parse(readFileSync(file('genres.json'), 'utf8')).genres.map((x) => ({ id: x.id, label: x.label, subs: x.subs }));
  const lines = (f) => readFileSync(file(f), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t'));
  const [head, ...map] = lines('genre-map.tsv');
  const [i, gi, si, ni] = ['id', 'genre', 'sub', 'now'].map((c) => head.indexOf(c));
  // shelf: the map's `now` column says the book stands on its genre's shelf (the rest are search-only).
  const of = new Map(map.map((r) => [r[i], { genre: r[gi], sub: r[si], shelf: ni >= 0 && r[ni] === 'shelf' }]));
  // alias: another name for a topic, read as the words the catalog uses ("ww2" → "second world war"; Rhea, search-rank).
  const syn = { genre: new Map(), sub: new Map(), tag: new Map(), alias: new Map() };
  const known = { genre: new Set(taxonomy.map((x) => x.id)), sub: new Set(taxonomy.flatMap((x) => x.subs.map(([id]) => `${x.id}/${id}`))) };
  if (existsSync(file('search-synonyms.tsv')))
    for (const [kind, key, list] of lines('search-synonyms.tsv').slice(1)) {
      const where = `search-synonyms.tsv: ${kind} ${key}`;
      if (!syn[kind]) throw new Error(`${where}: kind is genre, sub, tag or alias`);
      if (kind === 'alias' && !TERM.test(key)) throw new Error(`${where}: the other name is lowercase words`);
      if (known[kind] && !known[kind].has(key)) throw new Error(`${where}: not in genres.json`);
      if (syn[kind].has(key)) throw new Error(`${where}: repeated`);
      const ws = String(list || '').split(',').map((w) => w.trim()).filter(Boolean);
      if (!ws.length || ws.some((w) => !TERM.test(w))) throw new Error(`${where}: needs lowercase words, comma-separated`);
      syn[kind].set(key, ws);
    }
  return { taxonomy, of, syn };
}

const TAG = /^[a-z][a-z' -]{1,39}$/;

/**
 * data/catalog/topic-tags.jsonl as id → [tag]: { id, tags: [lowercase words, up to 6], url, checked }, one row per
 * book, each tag read from the book's own description at url (publisher, Wikipedia). A row without a url, a bad
 * tag or a repeated id throws, so a build never ships an unsourced tag. Empty when the file is missing.
 * checked is the day the source was read. For a row whose url is an Open Library work, the tags come from that work's
 * subject headings as stored in works.jsonl, and checked is the date of the Open Library dump they came from.
 */
export function readTopicTags(path = join(fileURLToPath(new URL('..', import.meta.url)), 'data', 'catalog', 'topic-tags.jsonl')) {
  const out = new Map();
  if (!existsSync(path)) return out;
  readFileSync(path, 'utf8').split('\n').forEach((l, n) => {
    if (!l.trim()) return;
    const d = JSON.parse(l);
    const where = `topic-tags.jsonl line ${n + 1}`;
    if (!d?.id || out.has(d.id)) throw new Error(`${where}: missing or repeated id`);
    if (!/^https:\/\//.test(d.url || '')) throw new Error(`${where}: ${d.id} needs the https url its tags were read from`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.checked || '')) throw new Error(`${where}: ${d.id} needs a checked date`);
    const tags = Array.isArray(d.tags) ? d.tags : [];
    if (!tags.length || tags.length > 6 || tags.some((t) => !TAG.test(t))) throw new Error(`${where}: ${d.id} needs 1 to 6 lowercase tags`);
    out.set(d.id, tags);
  });
  return out;
}

/** data/catalog/descriptions.jsonl as id → text (A5 book texts). Empty when the file is missing. */
export function readDescriptions(path = join(fileURLToPath(new URL('..', import.meta.url)), 'data', 'catalog', 'descriptions.jsonl')) {
  if (!existsSync(path)) return new Map();
  return new Map(
    readFileSync(path, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l))
      // Hardcover gap-fill text (uncredited, to be replaced) is not embedded for meaning search, and keeps the file in budget.
      .filter((d) => d?.id && d?.text && d.source !== 'hardcover')
      .map((d) => [d.id, shownText(d.text)]), // as the book page shows it, without a cataloguer's credit (Vera B, #660)
  );
}

function collect(books, works, pickCovers = {}, topicTags = new Map()) {
  const rows = new Map();
  // A pick's catalog record carries its original title (Terre des hommes), so search finds the pick by it too (WS-56).
  const records = catalogOf(books).picks || {};
  for (const t of books.topics) {
    for (const b of t.books) {
      const seen = rows.get(b.id);
      if (seen) {
        if (!seen.row.subjects.includes(t.id)) seen.row.subjects.push(t.id);
        continue;
      }
      rows.set(b.id, { id: b.id, row: row({ ...b, original_title: b.original_title || records[b.id]?.original_title, cover: b.cover || pickCovers[b.id] }, t.id), isbns: isbnsOf({ isbn13: [...new Set([...(b.isbn13 || []), ...(b.ids?.isbn13 || []), ...(records[b.id]?.ids?.isbn13 || [])])] }) }); // a pick is found by its catalog record's editions too (Juno DZ-R S4)
    }
  }
  // A pick is also found under the subjects whose `Also:` line lists it (SUBJECTS.md), as its subject page shows it, so
  // a subject filter in Discover finds the same picks as /subject/<id> (app #250, Vera 22:30 Nov 9).
  for (const t of books.topics) for (const id of t.also || []) {
    const seen = rows.get(id);
    if (seen && !seen.row.subjects.includes(t.id)) seen.row.subjects.push(t.id);
  }
  const subjects = Object.fromEntries(books.topics.map((t) => [t.id, { label: t.label, aliases: t.aliases || [] }]));
  for (const w of works) {
    if (rows.has(w.id)) {
      // A pick that is also a catalog work takes the work's places (BOOKS.md has none).
      const seen = rows.get(w.id);
      if (!seen.row.places.length) seen.row.places = placeWords(w.facets?.places);
      continue;
    }
    const ids = [...new Set([w.subjects.home, ...(w.subjects.also || [])])];
    for (const id of ids) subjects[id] ||= { label: CATALOG_LABELS[id] || id, aliases: CATALOG_ALIASES[id] || [] };
    rows.set(w.id, { id: w.id, row: row({ ...w, pick: false }, ids), isbns: isbnsOf(w), rank: tierOf(w) });
  }
  // Picks keep their order; catalog works follow in TIER order (Forge): facts we show, never `signal`.
  // Topic words a book is about but never names in its title, subtitle or why line ("mycology" for Entangled
  // Life; Nt3-1), from data/catalog/topic-tags.jsonl, each row sourced from the book's own description.
  for (const [id, tags] of topicTags) {
    const r = rows.get(id);
    // An id that matches no book is a typo in the file, not a book to skip quietly. Topic tags go first, so the cap of 6
    // never drops a sourced tag in favour of a row's own.
    if (!r) throw new Error(`topic-tags.jsonl: ${id} is not a book in the index`);
    r.row.tags = [...new Set([...tags, ...r.row.tags])].slice(0, 6);
  }
  const picks = [...rows.values()].filter((r) => r.rank == null);
  const rest = [...rows.values()].filter((r) => r.rank != null).sort(byTier);
  return { rows: new Map([...picks, ...rest].map((r) => [r.id, r])), subjects };
}

// The order catalog works go into the files, so the first file holds the ones most worth finding
// first (Forge, batch 2): pages with recognition or a description (the indexable ones), then works
// with a work-level date, newest first-published first, then the rest A to Z. Built only from facts
// the site shows; `signal` never leaves catalog.mjs.
const sortTitle = (t = '') => t.replace(/^(the|a|an)\s+/i, '').toLowerCase();
function tierOf(w) {
  const dated = w.first_published?.level === 'work' && Number.isInteger(w.first_published?.year);
  return { group: indexable(w) ? 0 : dated ? 1 : 2, year: dated ? w.first_published.year : -1e9, date: dated ? String(w.first_published.date || '') : '', title: sortTitle(w.title) };
}
function byTier(a, b) {
  const x = a.rank;
  const y = b.rank;
  return x.group - y.group || y.year - x.year || y.date.localeCompare(x.date) || x.title.localeCompare(y.title, 'en') || a.id.localeCompare(b.id);
}

// The ranking export and its card lines: one reading, shared with the home page and book pages.
export { readRanking, basisLine } from './home.mjs';

/**
 * The search core's ranking fields, by row position, only for ranked rows: rank (argmax's catalog order,
 * a sort key never shown) and basis (the card's "Ranked on" line), plus what the coverage line says.
 * Nothing at all when there is no export.
 */
function standing(list, ranking) {
  if (!ranking) return {};
  const rank = {};
  const basis = {};
  const top = []; // the rows in the ranking's top tier, for search ranking's standing (site/search-order.js)
  list.forEach((r, i) => {
    const w = ranking.works[r.id];
    if (!w || !Number.isInteger(w.order) || w.order < 1) return;
    rank[i] = w.order;
    if (w.top) top.push(i);
    const line = basisLines(w.basis)[0]; // strongest first (argmax #21); recommenders merged (Juno, #166)
    if (line) basis[i] = line;
  });
  return { rank, basis, top, ranked: { ranked: Object.keys(rank).length, visible: list.length, as_of: ranking.as_of || '', engine: ranking.engine || '', quality: ranking.quality || '' } };
}

/**
 * The core's trust lines, without the ones its basis already holds (SRE, core budget): about 3 in 4 trust lines are
 * the row's basis line word for word. trust[i] is kept only when it differs; 0 marks a row with a basis line but no
 * trust line. tb: 1 tells the reader (trustAt) to fall back to basis[i] for a row trust leaves out.
 */
export function trustCore(trust, basis = {}) {
  const out = {};
  for (const [i, t] of Object.entries(trust)) if (basis[i] !== t) out[i] = t;
  for (const i of Object.keys(basis)) if (!(i in trust)) out[i] = 0;
  // Read every line back the way the browser does (Forge's round trip): a row's line never changes in the core.
  const c = { tb: 1, trust: out, basis };
  for (const i of new Set([...Object.keys(trust), ...Object.keys(basis)]))
    if (trustAt(c, i) !== (trust[i] || '')) throw new Error(`trustCore: row ${i} would read "${trustAt(c, i)}", not "${trust[i] || ''}"`);
  return { tb: 1, trust: out };
}

/** Row position → trust line text, for rows with a prize result or a recommender (trustLine, ev only). */
function trustOf(list, ranking, recognition, people = null) {
  const out = {};
  list.forEach((r, i) => {
    const t = trustLine({ recognition: recognition[r.id] || [], basis: ranking?.works[r.id]?.basis || [], people: people ? people.get(r.id) || [] : null });
    if (t?.ev) out[i] = t.text;
  });
  return out;
}

/** The catalog works the site builds (books.mjs reads the same file the same way). */
export function catalogWorks(books) {
  return catalogOf(books).works;
}

const catalogOf = (books) => parseCatalog(readOverlay().catalog || '', new Set(books.topics.flatMap((t) => t.books.map((b) => b.id))));

/** Cited prize results by id: the picks' catalog records, then the works'. */
export function recognitionOf(books, works = []) {
  const out = {};
  for (const [id, p] of Object.entries(catalogOf(books).picks || {})) if (p?.recognition?.length) out[id] = p.recognition;
  for (const w of works) if (w.recognition?.length) out[w.id] ??= w.recognition;
  return out;
}

/** The picks' stored covers, by pick id, from their catalog records. */
export const pickCoversOf = (books) =>
  Object.fromEntries(Object.entries(withPickCovers(catalogOf(books).picks, parsePickCovers(readOverlay().pickCovers || ''))).map(([id, w]) => [id, w.cover]).filter(([, c]) => c));

// `built` is the catalog's as-of date, not today's, so the same data always builds the same files
// (CI checks that site/ matches `npm run books`, and a clock date would fail it the next day).
const builtDate = () => readOverlay().asOf || new Date().toISOString().slice(0, 10);

/**
 * Every book with a public page, for stoareads.app/save/<id> (Wren, web sprint G1): the app vendors this
 * file and accepts a save only for an id in it, so it never takes a title from a URL (DR-3). Exactly the
 * search index's id set; id, title, authors and first-publication year only (no why lines, no proof).
 * Sorted by id so diffs stay small. { v, built, count, rows: [[id, title, [authors], year|null]] }
 */
export function appBooks(books, built, works) {
  const { rows } = collect(books, works);
  const src = new Map();
  for (const t of books.topics) for (const b of t.books) if (!src.has(b.id)) src.set(b.id, b);
  for (const w of works) if (!src.has(w.id)) src.set(w.id, w);
  const names = (b) => (b.authors?.length ? b.authors.map((a) => a.name || a) : b.author ? [b.author] : []);
  const out = [...rows.values()].map(({ id, row: r }) => [id, r.title, names(src.get(id)), r.year ? Number(r.year) : null]);
  out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { v: 1, built, count: out.length, rows: out };
}

/**
 * Each book's verified recommenders, as books.mjs counts them for the cards (people.mjs namesById), so a search row's
 * proof line reads the same as the book's card and page. null unless the Reading Room and People are both on.
 */
export function verifiedPeople(books, works, opts = {}) {
  const list = verifiedPeopleList(books, works, opts);
  return list && namesById(list);
}

/** Row position → its lead names per recommender group ('|'-joined, RECOMMENDERS order), for rows with any. */
export function rbNames(list, groupNames) {
  const out = {};
  list.forEach((r, i) => {
    const g = groupNames.get(r.id);
    const names = Object.keys(RECOMMENDERS).map((k) => g?.[k]?.[0] || '');
    if (names.some(Boolean)) out[i] = names.join('|');
  });
  return out;
}

/** Each book's recommender groups as a refine.js rbMask bitmask: Map(id → bits), books with none left out. */
export function recommenderGroups(people) {
  const out = new Map();
  for (const p of people || []) {
    const bit = rbMask([p.group]);
    if (bit) for (const b of p.books) out.set(b.id, (out.get(b.id) || 0) | bit);
  }
  return out;
}

/** The verified recommenders verifiedPeople counts, as people.mjs peopleOf lists them; null unless People is on. */
export function verifiedPeopleList(books, works, { on = galleryOn() && readingRoomOn() && peopleMode() === 'on', evidence = () => readOverlay().evidence } = {}) {
  if (!on) return null;
  const byW = new Map(works.map((w) => [w.id, w]));
  const pickBy = new Map(books.topics.flatMap((t) => t.books.map((b) => [b.id, b])));
  const authors = (id) => (byW.get(id)?.authors || []).map((a) => a.name).concat(pickBy.get(id)?.author ? [pickBy.get(id).author] : []);
  return peopleOf(evidence(), { has: (id) => byW.has(id) || pickBy.has(id), authors });
}

export function build(books = JSON.parse(readFileSync(site('books.json'), 'utf8')), built = builtDate(), works = catalogWorks(books), ranking = readRanking(), pickCovers = pickCoversOf(books), topicTags = readTopicTags()) {
  const json = (o) => `${JSON.stringify(o)}\n`;
  const people = verifiedPeopleList(books, works);
  return {
    'scope.json': json(scope(books)),
    'app-books.json': json(appBooks(books, built, works)),
    ...Object.fromEntries(Object.entries(shardedIndex(books, built, works, { ranking, pickCovers, recognition: recognitionOf(books, works), descriptions: readDescriptions(), topicTags, genres: readGenres(), people: people && namesById(people), groups: people && recommenderGroups(people), groupNames: people && namesByGroup(people) })).map(([name, o]) => [name, json(o)])),
  };
}

// Files a build owns that this build may no longer write: v2's files, and shards or chunks left from a
// bigger or differently split catalog.
export const OWNED = [/^search-more-\d+\.json$/, /^search-details\.json$/, /^search\/w\/[a-z0-9]+\.json$/, /^search\/r\/\d+\.json$/, /^search\/id\/[a-z0-9-]+\.json$/, /^search\/look\/[a-z0-9-]+\.json$/];

/**
 * Writes a build into a site folder, and first deletes every file the build owns (OWNED) that it no
 * longer writes, so a smaller or differently split catalog leaves no stale shard or chunk behind.
 * Returns the paths it deleted.
 */
export function writeIndex(root, files) {
  const at = (p) => join(root, p);
  for (const d of ['isbn', 'search/w', 'search/r', 'search/id', 'search/look']) mkdirSync(at(d), { recursive: true });
  const have = [...readdirSync(root), ...['search/w', 'search/r', 'search/id', 'search/look'].flatMap((d) => readdirSync(at(d)).map((f) => `${d}/${f}`))];
  const gone = have.filter((f) => OWNED.some((re) => re.test(f)) && !(f in files));
  for (const f of gone) unlinkSync(at(f));
  for (const [name, text] of Object.entries(files)) writeFileSync(at(name), text);
  return gone;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = build();
  writeIndex(site('.'), files);
  const bytes = Object.values(files).reduce((a, t) => a + t.length, 0);
  const count = (re) => Object.keys(files).filter((f) => re.test(f)).length;
  console.log(`Wrote site/scope.json, site/app-books.json, site/search-index.json, ${count(/^search\/w\//)} word shards, ${count(/^search\/r\//)} row chunks, ${count(/^search\/id\//)} id files and 10 ISBN files (${(bytes / 1024).toFixed(0)} KB).`);
}
