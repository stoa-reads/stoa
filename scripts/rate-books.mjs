// The books the "Rate books you've read" strip offers (SPEC-PRE-SPRINT §E, §I.3), for stoareads.com and the app:
// Stoa's ranked books, most independent mentions first, so they're the ones a reader has most likely read. Written
// to site/onboarding/rate-books.json at the end of `npm run books`, after the book pages, so it's never stale; the
// app copies that file byte-identical with the rest of shared/onboarding/ (shared/onboarding/README.md).
//
// Every field is copied from this site's own data: the work's id, title and authors (data/catalog/works.jsonl), its
// subject, tier, rank and breadth (data/rank/analysis.json), and the cover its book page shows (site/book/<id>/).
// Nothing about any reader is in it, and nothing is written by a model. Ported from the app's scripts/rate-books.js.
//
// Genres v2 (Theo, data/catalog/genres.json): each book also carries its `genre` and `sub` from
// data/catalog/genre-map.tsv, read at build time because Forge's intake runs regenerate it. `genres` lists the
// genres present in Discover order, and `topics` maps each genre to its sub-genres with at least TOPIC_MIN books
// here (and fewer than all of them, so a topic always narrows), ids and labels taken only from genres.json. Data only: whether a page shows these labels is that page's
// call.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
export const OUT = 'site/onboarding/rate-books.json';
const SUBJECTS = ['business', 'technology', 'economics', 'mind', 'history', 'politics', 'science', 'philosophy', 'lives', 'society', 'health', 'nature', 'arts'];
export const TOPIC_MIN = 5;
// The lead eight (genres v2, Discover order). Each should offer at least LEAD_MIN books to rate (Atlas, Nov 12): shelf
// books first, then Stoa's ranked, covered books not yet on a shelf as fill, only until the genre reaches LEAD_MIN.
// A fill row carries `fill: true` and is never shown as a pick or with a shelf badge. Asking someone to rate a book
// doesn't promote it, so the curation rule holds; each fill row drops out on its own once the shelf fills its genre.
export const LEAD = ['startups', 'strategy', 'leadership', 'product-and-design', 'ai-and-computing', 'economics', 'personal-growth', 'health'];
export const LEAD_MIN = 8;
// No one genre takes more than GENRE_CAP of the pool (history had 68 of 234), so the strip isn't mostly history.
// Books on the first-five cover grid (data/onboarding/first-five-grid.tsv) are kept past the cap: within the cap, the
// genre's grid books first, then its most mentioned others (Atlas, Nov 12).
export const GENRE_CAP = 24;
export const GRID = 'data/onboarding/first-five-grid.tsv';
const COVER = /^https:\/\/(covers\.openlibrary\.org\/b\/id\/\d+-M\.jpg|books\.google\.com\/books\/content\?[^"<>\s]+)$/;

/** Throws unless `data` is { v: 1, books: [...] } with sound rows; returns it. The app's check, unchanged. */
export function check(data) {
  if (data?.v !== 1 || !Array.isArray(data.books)) throw new Error('rate-books.json: expected { v: 1, books: [...] }');
  const ids = new Set();
  for (const b of data.books) {
    if (!/^[a-z0-9-]{1,90}$/.test(b.id) || ids.has(b.id)) throw new Error(`rate-books.json: bad or repeated id ${b.id}`);
    ids.add(b.id);
    if (typeof b.title !== 'string' || !b.title.trim()) throw new Error(`${b.id}: no title`);
    if (!Array.isArray(b.authors) || !b.authors.every((a) => typeof a === 'string')) throw new Error(`${b.id}: bad authors`);
    if (!SUBJECTS.includes(b.subject)) throw new Error(`${b.id}: unknown subject ${b.subject}`);
    if (b.cover !== null && !COVER.test(b.cover)) throw new Error(`${b.id}: cover must be Open Library or Google Books`);
    if (!Number.isInteger(b.people) || b.people < 0) throw new Error(`${b.id}: bad breadth`);
    if (data.topics && !(typeof b.genre === 'string' && typeof b.sub === 'string')) throw new Error(`${b.id}: no genre`);
  }
  if (data.topics) {
    const known = new Set((data.genres || []).map((g) => g.id));
    for (const [g, subs] of Object.entries(data.topics)) {
      if (!known.has(g)) throw new Error(`rate-books.json: topics for unknown genre ${g}`);
      for (const t of subs) {
        if (!/^[a-z0-9-]{1,60}$/.test(t.id) || typeof t.label !== 'string' || !t.label) throw new Error(`rate-books.json: bad topic in ${g}`);
        if (data.books.filter((b) => b.genre === g && b.sub === t.id).length < TOPIC_MIN) throw new Error(`rate-books.json: ${g}/${t.id} under ${TOPIC_MIN} books`);
      }
    }
  }
  return data;
}

/** id -> { genre, sub } from data/catalog/genre-map.tsv (header row: id, genre, sub, ...). */
function readGenreMap() {
  const lines = readFileSync(root('data/catalog/genre-map.tsv'), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const cols = lines.shift().split('\t');
  const [i, g, s] = ['id', 'genre', 'sub'].map((c) => cols.indexOf(c));
  return new Map(lines.map((l) => l.split('\t')).map((r) => [r[i], { genre: r[g], sub: r[s] }]));
}

/** The genres present in `books`, in Discover order, and each one's sub-genres with at least TOPIC_MIN books. */
export function genreTopics(books, taxonomy) {
  const genres = [];
  const topics = {};
  for (const g of taxonomy.genres) {
    const mine = books.filter((b) => b.genre === g.id);
    if (!mine.length) continue;
    genres.push({ id: g.id, label: g.label });
    // A topic that holds every one of the genre's books here narrows nothing, so it's left out.
    const subs = g.subs
      .filter(([id]) => {
        const n = mine.filter((b) => b.sub === id).length;
        return n >= TOPIC_MIN && n < mine.length;
      })
      .map(([id, label]) => ({ id, label }));
    if (subs.length) topics[g.id] = subs;
  }
  return { genres, topics };
}

export function build() {
  const taxonomy = JSON.parse(readFileSync(root('data/catalog/genres.json'), 'utf8'));
  const known = new Set(taxonomy.genres.flatMap((g) => g.subs.map(([id]) => `${g.id}/${id}`)));
  const gmap = readGenreMap();
  const works = new Map(
    readFileSync(root('data/catalog/works.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .map((w) => [w.id, w]),
  );
  const analysis = JSON.parse(readFileSync(root('data/rank/analysis.json'), 'utf8'));
  const shelf = [];
  const spare = [];
  for (const [id, a] of Object.entries(analysis.works)) {
    if (a.tier !== 'top' && a.tier !== 'ranked') continue;
    const w = works.get(id);
    const page = root(`site/book/${id}/index.html`);
    if (!w || !existsSync(page)) continue;
    // A shelf book has its shelf subject; a ranked book that's search-only has none, and is fill at most.
    const onShelf = SUBJECTS.includes(a.subject?.id);
    const subject = onShelf ? a.subject.id : w.subjects?.home;
    if (!SUBJECTS.includes(subject)) continue;
    const gs = gmap.get(id);
    if (!gs || !known.has(`${gs.genre}/${gs.sub}`)) {
      if (!onShelf) continue;
      throw new Error(`${id}: not placed in genres.json (run node scripts/genres.mjs)`);
    }
    // The page's first cover is the book's own (later ones are related books).
    const src = readFileSync(page, 'utf8').match(/<img class="cv" src="([^"]+)"/);
    const raw = (src?.[1] || '').replace(/&amp;/g, '&').replace(/\?default=false$/, '');
    const cover = COVER.test(raw) ? raw : null;
    if (!onShelf && !cover) continue;
    const book = {
      id,
      title: w.title,
      authors: w.authors.map((x) => x.name),
      year: w.first_published?.year ?? null,
      subject,
      people: a.breadth?.people || 0,
      rank: a.rank,
      cover,
      genre: gs.genre,
      sub: gs.sub,
    };
    if (onShelf) shelf.push(book);
    else spare.push({ ...book, fill: true });
  }
  const order = (x, y) => y.people - x.people || x.rank - y.rank || x.id.localeCompare(y.id);
  shelf.sort(order);
  spare.sort(order);
  const books = [];
  const count = new Map();
  const add = (b) => (books.push(b), count.set(b.genre, (count.get(b.genre) || 0) + 1));
  // Most widely read (most mentioned) first within a genre; past GENRE_CAP the least mentioned go, after grid books
  // and covered ones are kept.
  const grid = new Set(
    readFileSync(root(GRID), 'utf8')
      .split('\n')
      .filter((l) => /^\d/.test(l))
      .map((l) => l.split('\t')[1]),
  );
  const rankOf = (b) => (grid.has(b.id) ? 0 : 1) + (b.cover ? 0 : 2);
  const covered = shelf.slice().sort((x, y) => rankOf(x) - rankOf(y) || order(x, y));
  for (const b of covered) if ((count.get(b.genre) || 0) < GENRE_CAP) add(b);
  // Shelf books first; fill only for a lead genre still under LEAD_MIN with covers.
  const withCover = (g) => books.filter((b) => b.genre === g && b.cover).length;
  for (const b of spare) if (LEAD.includes(b.genre) && withCover(b.genre) < LEAD_MIN) add(b);
  books.sort((x, y) => Boolean(x.fill) - Boolean(y.fill) || order(x, y));
  const as_of = JSON.parse(readFileSync(root('data/rank/ranking.json'), 'utf8')).as_of;
  return check({ v: 1, as_of, ...genreTopics(books, taxonomy), books });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = build();
  mkdirSync(root('site/onboarding'), { recursive: true });
  writeFileSync(root(OUT), `${JSON.stringify(data, null, 2)}\n`);
  console.log(`${OUT}: ${data.books.length} books (${data.books.filter((b) => b.cover).length} with covers), as of ${data.as_of}`);
}
