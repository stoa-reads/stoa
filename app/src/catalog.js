// Stoa's public books (stoareads.com's catalog, src/catalog-data.js), for saving any of them to a reader's
// list from the site (web sprint G1). Read-only and public: the same title, authors and year the book's
// page shows. Picks keep their own richer record (picks.js); this covers every other public book.
//
//   GET /api/catalog/:id          -> { book: { id, title, authors, year, yearLabel, catalog: true } } or 404
//   GET /api/catalog?ids=a,b,c    -> { books: [...] } for up to MAX_IDS ids, unknown ones left out (a kept list)

import { CATALOG_BUILT, CATALOG_ROWS } from './catalog-data.js';
import { CATALOG_ISBNS } from './catalog-isbn.js';
import { savablePick } from './picks.js';

const byId = new Map(CATALOG_ROWS.map(([id, title, authors, year]) => [id, { id, title, authors, year }]));

export const catalogBuilt = CATALOG_BUILT;
/** The most books one kept list moves to an account at a time. */
export const MAX_IDS = 50;

/** A public catalog book by its site id, or null. */
export function catalogBook(id) {
  const b = typeof id === 'string' ? byId.get(id) : null;
  return b ? { ...b, authors: [...b.authors], yearLabel: b.year == null ? '' : String(b.year), catalog: true } : null;
}

// Public, the same for everyone, and changed only by a deploy: browsers may keep it for five minutes.
const PUBLIC = { 'cache-control': 'public, max-age=300' };

export async function handleCatalog(request, db, { json }) {
  const url = new URL(request.url);
  if (url.pathname.replace(/\/+$/, '') === '/api/catalog') {
    if (request.method !== 'GET') return json({ error: 'Use GET' }, 405);
    const ids = [...new Set((url.searchParams.get('ids') || '').split(',').filter(Boolean))];
    if (ids.length > MAX_IDS) return json({ error: `At most ${MAX_IDS} books at a time` }, 400);
    // A book that is also one of the app's picks says so, so its save is recorded as p:<id> like any pick's.
    const books = ids
      .map(catalogBook)
      .filter(Boolean)
      .map((b) => (savablePick(b.id) ? { ...b, pick: true } : b));
    return json({ books }, 200, PUBLIC);
  }
  const one = url.pathname.match(/^\/api\/catalog\/([a-z0-9-]{1,80})\/?$/);
  if (!one) return null;
  if (request.method !== 'GET') return json({ error: 'Use GET' }, 405);
  const book = catalogBook(one[1]);
  return book ? json({ book }, 200, PUBLIC) : json({ error: 'No such book' }, 404);
}

// ---- Matching an imported book to its public record (personal sweep F2; Rhea's rule, 22:43 UTC Nov 14) -------------
//
// A Goodreads or StoryGraph export keeps each book's subtitle ("Deep Work: Rules for Focused Success in a Distracted
// World"), so it never matched stoareads.com's own record, and the book showed as a stranger on My Shelf. At import the
// book takes its public record's title and authors when one, and only one, is found:
//   1. by ISBN: any ISBN-13 in the work's list (an ISBN-10 is turned into its 13 first);
//   2. else by the short title (before the first colon, in any case, without punctuation or a leading The, A or An) on
//      both sides, and the first author's surname. Two or more books that fit is no match.
// Nothing fuzzier, and no model.

/** An ISBN-10 as its ISBN-13 ("978" and a new check digit); an ISBN-13 as it is; anything else null. */
export function isbn13(value) {
  const s = String(value ?? '').replace(/[^0-9Xx]/g, '');
  if (/^97[89]\d{10}$/.test(s)) return s;
  if (!/^\d{9}[\dXx]$/.test(s)) return null;
  const core = `978${s.slice(0, 9)}`;
  const sum = [...core].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0);
  return `${core}${(10 - (sum % 10)) % 10}`;
}

/** "The Hard Thing: Building..." -> "hard thing". */
export function shortTitle(title) {
  return String(title ?? '')
    .split(':')[0]
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');
}

/** The first author's surname, in the same form: "Cal Newport" -> "newport". */
export function surname(authors) {
  const first = String((Array.isArray(authors) ? authors[0] : authors) ?? '').split(',')[0];
  const words = first
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^(jr|sr|ii|iii|iv|phd|md)$/.test(w));
  return words.at(-1) || '';
}

let index = null;
function matchIndex() {
  if (index) return index;
  const byIsbn = new Map();
  for (const line of CATALOG_ISBNS.split('\n')) {
    const [row, ...isbns] = line.split(' ');
    for (const n of isbns) byIsbn.set(n, CATALOG_ROWS[Number(row)][0]);
  }
  const byTitle = new Map();
  for (const [id, title, authors] of CATALOG_ROWS) {
    const k = `${shortTitle(title)}|${surname(authors)}`;
    byTitle.set(k, [...(byTitle.get(k) || []), id]);
  }
  return (index = { byIsbn, byTitle });
}

/** The public record an imported { title, authors, isbn } is, by Rhea's rule, or null. */
export function matchCatalog(book) {
  const { byIsbn, byTitle } = matchIndex();
  const n = isbn13(book?.isbn);
  if (n && byIsbn.has(n)) return catalogBook(byIsbn.get(n));
  const t = shortTitle(book?.title);
  const s = surname(book?.authors);
  if (!t || !s) return null;
  const ids = byTitle.get(`${t}|${s}`) || [];
  return ids.length === 1 ? catalogBook(ids[0]) : null;
}
