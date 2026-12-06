// Book covers: real cover art for every book Stoa shows, loaded from where it lives.
//   GET /api/covers/book/:id?s=S|M|L    a club's book (books table)
//   GET /api/covers/mine/:id?s=S|M|L    a book on someone's own shelf (reader_books table)
//   GET /api/covers/pick/:id?s=S|M|L    a book on the hand-picked shelves (picks.js, pick_covers table)
//
// A book that has a cover_url is served from it. A book without one (typed in by hand, or found
// before it had art) gets one looked up the first time it's shown, by ISBN and then by title and
// author, from Open Library and then Google Books, and the answer is saved on the book. A miss is
// remembered for a week so Stoa doesn't keep asking. When there's no cover, the answer is 404 and
// the app keeps its plain cloth cover.
//
// Stoa keeps and serves no image: the answer is a redirect to the cover at Open Library or Google
// Books, so the reader's browser loads it from the source. Only Open Library addresses by cover id or OLID and Google Books addresses are
// ever redirected to, whatever is in the database. An Open Library address by ISBN counts as no
// cover: those are rate-limited per visitor.
//
// GOOGLE_BOOKS_API_KEY (a Worker secret) gives Google Books lookups their own quota. Without it they share
// the anonymous one, which busy hosts like Cloudflare's run out of, so Open Library goes first. The key
// only ever goes to Google, server-side: it is never in a stored URL, a response or a log line.
// By ISBN, a Google volume counts only when it carries that exact ISBN; a pick with an ISBN takes an
// exact-ISBN cover or none (no title fallback).

import { HttpError } from './validate.js';
import { pickById } from './picks.js';
import { currentMember } from './auth.js';
import { readerIdFor } from './reading.js';

const OPEN_LIBRARY = 'https://openlibrary.org';
const GOOGLE_BOOKS = 'https://www.googleapis.com/books/v1/volumes';
const USER_AGENT = 'Stoa book club app (https://github.com/stoa-reads/stoareads-app)';
const RETRY_AFTER = 7 * 24 * 60 * 60 * 1000;
// How long a browser may reuse the redirect. An hour, like a miss, and never immutable: the address
// already changes with the cover (?v=), and a short life lets a corrected cover show the same day.
const REDIRECT_CACHE = 'public, max-age=3600';

// Cover URLs Stoa will store and fetch. Anything else in cover_url is ignored.
export const OPEN_LIBRARY_COVER = /^https:\/\/covers\.openlibrary\.org\/b\/(id|olid|isbn)\/[A-Za-z0-9-]+-[SML]\.jpg$/;
export const GOOGLE_COVER =
  /^https:\/\/books\.google\.com\/books\/content\?id=[A-Za-z0-9_-]{6,20}&printsec=frontcover&img=1&zoom=1$/;
export const isCoverUrl = (url) => OPEN_LIBRARY_COVER.test(url) || GOOGLE_COVER.test(url);
/**
 * A cover URL as it is stored: the form a page draws (public/discover/cover-box.js coverSrc adds ?default=false to an
 * Open Library cover and asks Google for zoom=2) folded back to the stored form, so a Stoa book's own cover is accepted
 * when it is suggested (Vera, live pass on #712). Anything else comes back unchanged for isCoverUrl to judge.
 */
export const storedCoverUrl = (url) => {
  if (typeof url !== 'string') return url;
  const ol = url.replace(/\?default=false$/, '');
  if (OPEN_LIBRARY_COVER.test(ol)) return ol;
  const g = url.replace(/&zoom=[1-9]$/, '&zoom=1');
  return GOOGLE_COVER.test(g) ? g : url;
};

const TABLES = { book: 'books', mine: 'reader_books' };

/** Open Library's cover URL for a cover id. */
export const openLibraryCover = (coverId) => `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`;

/** Google Books' cover URL for a volume, from any of its image links, or null. */
export function googleCover(link) {
  if (!link) return null;
  try {
    const id = new URL(link).searchParams.get('id');
    if (!id || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
    return `https://books.google.com/books/content?id=${id}&printsec=frontcover&img=1&zoom=1`;
  } catch {
    return null;
  }
}

/** A Google Books volume as a search result shaped like Open Library's (books.js). */
export function googleResult(item) {
  const v = item?.volumeInfo || {};
  const ids = v.industryIdentifiers || [];
  const isbn = (ids.find((i) => i.type === 'ISBN_13') || ids.find((i) => i.type === 'ISBN_10'))?.identifier ?? null;
  const year = Number.parseInt(String(v.publishedDate || '').slice(0, 4), 10);
  return {
    title: v.subtitle && v.title && v.title.length < 40 ? `${v.title}: ${v.subtitle}` : v.title,
    authors: (v.authors || []).slice(0, 3),
    year: Number.isFinite(year) ? year : null,
    coverUrl: googleCover(v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail),
    openLibraryKey: null,
    isbn,
    pages: v.pageCount || null,
  };
}

/** Searches Google Books. Returns its volumes, or [] when it can't answer. */
export async function searchGoogleBooks(q, { fetchImpl = fetch, env = {}, limit = 12 } = {}) {
  const url = new URL(GOOGLE_BOOKS);
  url.searchParams.set('q', q);
  url.searchParams.set('maxResults', String(limit));
  url.searchParams.set('printType', 'books');
  // The key travels in a header, never the URL, so no logged subrequest URL holds it (Vera, #198).
  const headers = { accept: 'application/json' };
  if (env.GOOGLE_BOOKS_API_KEY) headers['x-goog-api-key'] = env.GOOGLE_BOOKS_API_KEY;
  try {
    const res = await fetchImpl(url, { headers });
    if (!res.ok) return [];
    return (await res.json()).items || [];
  } catch {
    return [];
  }
}

async function openLibraryCoverId(q, fetchImpl) {
  const url = new URL('/search.json', OPEN_LIBRARY);
  url.searchParams.set('q', q);
  url.searchParams.set('fields', 'cover_i');
  url.searchParams.set('limit', '5');
  try {
    const res = await fetchImpl(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' } });
    if (!res.ok) return null;
    const doc = ((await res.json()).docs || []).find((d) => d.cover_i);
    return doc ? openLibraryCover(doc.cover_i) : null;
  } catch {
    return null;
  }
}

async function googleCoverFor(q, fetchImpl, env, isbn = null) {
  for (const item of await searchGoogleBooks(q, { fetchImpl, env, limit: 5 })) {
    // By ISBN, only a volume that carries exactly that ISBN counts: Google's isbn: search can return others.
    if (
      isbn &&
      !(item.volumeInfo?.industryIdentifiers || []).some((x) => String(x?.identifier || '').replace(/[^0-9Xx]/g, '') === isbn)
    )
      continue;
    const url = googleCover(item.volumeInfo?.imageLinks?.thumbnail || item.volumeInfo?.imageLinks?.smallThumbnail);
    if (url) return url;
  }
  return null;
}

const quote = (s) => `"${String(s).replace(/"/g, '')}"`;

/**
 * Finds a cover for a book: by ISBN first (the exact edition), then by title and first author.
 * Open Library goes first each time and Google Books fills its gaps. Returns a URL or null.
 */
export async function findCover({ isbn, title, authors = [] }, { fetchImpl = fetch, env = {}, exact = false } = {}) {
  const digits = String(isbn || '').replace(/[^0-9Xx]/g, '');
  if (digits.length === 10 || digits.length === 13) {
    const found =
      (await openLibraryCoverId(`isbn:${digits}`, fetchImpl)) || (await googleCoverFor(`isbn:${digits}`, fetchImpl, env, digits));
    if (found) return found;
  }
  // Shelf books (the hand-picked shelves) take an exact-ISBN cover or none: a title match can be the
  // wrong edition or the wrong book (the cover rule, curation sprint).
  if (!title || exact) return null;
  const author = authors[0];
  return (
    (await openLibraryCoverId(author ? `title:${quote(title)} author:${quote(author)}` : `title:${quote(title)}`, fetchImpl)) ||
    (await googleCoverFor(
      author ? `intitle:${quote(title)} inauthor:${quote(author)}` : `intitle:${quote(title)}`,
      fetchImpl,
      env,
    ))
  );
}

// Open Library limits covers asked for by ISBN to 100 per visitor every five minutes, so a reader's
// browser is never sent to one.
const RATE_LIMITED = /^https:\/\/covers\.openlibrary\.org\/b\/isbn\//;

/** The URL a stored cover loads from at a size: S and M share Open Library's M, L gets its L. */
export function sourceFor(coverUrl, size) {
  if (RATE_LIMITED.test(coverUrl)) return null;
  if (OPEN_LIBRARY_COVER.test(coverUrl)) {
    return `${coverUrl.replace(/-[SML]\.jpg$/, size === 'L' ? '-L.jpg' : '-M.jpg')}?default=false`;
  }
  if (GOOGLE_COVER.test(coverUrl)) return coverUrl;
  return null;
}

/** A short tag for a cover URL, so a book's image address changes when its cover does. */
export function coverVersion(coverUrl) {
  let n = 0;
  for (const ch of coverUrl || '') n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return n.toString(36);
}

/** The address the app shows a book's cover from (it adds &s= for the size). */
export const coverPath = (kind, row) =>
  `/api/covers/${kind}/${row.id}?v=${coverVersion(row.cover_url)}${coverSource(row.cover_url)}`;

/**
 * Picks whose jacket was chosen by eye (Theo's cover audit, sprint 6, APP-PICK-COVERS-EYECHECK.tsv): the Open Library
 * cover id of the edition the site shows (its cover-pins). A pinned pick never uses the lookup or the pick_covers
 * cache, so a re-lookup can't bring back a wrong edition (SPQR found a Spanish one by title alone).
 * Add one only for a cover someone has checked.
 */
export const PINNED_PICK_COVERS = Object.freeze({
  spqr: 10382021, // Liveright (English); the lookup found 7418788, "Una historia de la antigua Roma"
  'letters-to-a-young-poet': 15160931, // the lookup found a German edition
  'autobiography-of-benjamin-franklin': 5308329, // the lookup found a 1796 title-page scan
  'trial-and-death-of-socrates': 14400147, // the lookup found an untitled antique binding
  'wind-sand-and-stars': 115615, // the lookup found a French edition
  'h-is-for-hawk': 7349309, // the lookup found a different Macdonald book
  walden: 102816, // the lookup found a rewritten "modern English" edition
  'the-craftsman': 12529767, // Penguin; the lookup found a Spanish edition
  'consolation-of-philosophy': 6649737, // Penguin Classics; the lookup found a Latin scan
});

const pinnedCover = (id) => (Object.hasOwn(PINNED_PICK_COVERS, id) ? openLibraryCover(PINNED_PICK_COVERS[id]) : null);

/** The cover address of every picked book that has one, by pick id (one read per listing); pinned ones win. */
export async function pickCovers(db) {
  const rows = await db.all('SELECT id, cover_url FROM pick_covers WHERE cover_url IS NOT NULL');
  const known = new Map(rows.map((r) => [r.id, r.cover_url]));
  for (const id of Object.keys(PINNED_PICK_COVERS)) known.set(id, pinnedCover(id));
  return known;
}

/** The address the app shows a picked book's cover from, given pickCovers(db). */
export const pickCoverPath = (id, known) => `/api/covers/pick/${id}?v=1${coverSource(known?.get(id))}`;

/** Which site a stored cover loads from, for the credit line: &f=o (Open Library), &f=g (Google Books) or nothing. */
function coverSource(coverUrl) {
  if (!coverUrl || !sourceFor(coverUrl, 'M')) return '';
  return GOOGLE_COVER.test(coverUrl) ? '&f=g' : '&f=o';
}

const imageHeaders = (extra = {}) => ({
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
  ...extra,
});

function noCover(cache = 'public, max-age=3600') {
  // A short browser cache, so a cover found later (or added by hand) shows up the same day.
  return new Response(null, { status: 404, headers: imageHeaders({ 'cache-control': cache }) });
}

/** Whether a reader's shelf may be shown to this request: 'public', 'own' or false. */
async function shelfShown(db, request, readerId, env, now) {
  const reader = await db.first('SELECT public FROM readers WHERE id = ?', [readerId]);
  const viewer = await currentMember(db, request, now).catch(() => null);
  if (viewer && (await readerIdFor(db, viewer)) === readerId) return 'own';
  const privateStoa = env.PRIVATE === true || env.PRIVATE === 'true';
  return reader?.public && (viewer || !privateStoa) ? 'public' : false;
}

export async function handleCovers(request, db, { env = {}, now: clock = Date.now, fetchImpl = fetch }) {
  const url = new URL(request.url);
  const m = url.pathname.match(/^\/api\/covers\/(book|mine|pick)\/([A-Za-z0-9_-]{1,64})\/?$/);
  if (!m) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(405, 'Covers can only be fetched');
  const size = ['S', 'M', 'L'].includes(url.searchParams.get('s')) ? url.searchParams.get('s') : 'M';

  let row;
  let table = TABLES[m[1]];
  if (m[1] === 'pick') {
    // Picked books live in code; only what was found for their covers is kept in the database.
    const pick = pickById.get(m[2]);
    if (!pick) return noCover();
    const pinned = pinnedCover(pick.id);
    if (pinned) {
      const source = sourceFor(pinned, size);
      return new Response(null, { status: 302, headers: imageHeaders({ location: source, 'cache-control': REDIRECT_CACHE }) });
    }
    await db.run('INSERT OR IGNORE INTO pick_covers (id) VALUES (?)', [pick.id]);
    const found = await db.first('SELECT cover_url, cover_checked_at FROM pick_covers WHERE id = ?', [pick.id]);
    row = { ...found, id: pick.id, title: pick.title, authors: JSON.stringify(pick.authors), isbn: pick.isbn };
    table = 'pick_covers';
  } else {
    const owner = m[1] === 'mine' ? ', reader_id' : '';
    row = await db.first(`SELECT id, title, authors, isbn, cover_url, cover_checked_at${owner} FROM ${table} WHERE id = ?`, [
      m[2],
    ]);
  }
  // A missing book on someone's shelf answers exactly as a hidden one does, so an id can't be tested (Forge, #319).
  if (!row) return noCover(m[1] === 'mine' ? 'private, no-store' : undefined);
  // A book on someone's own shelf is theirs: its cover answers only for them, or for anyone when their reader page
  // is public (the same rule as /api/readers/:handle). Anyone else gets the plain "no cover" answer (Forge, #316).
  let cache = REDIRECT_CACHE;
  if (m[1] === 'mine') {
    const shown = await shelfShown(db, request, row.reader_id, env, clock());
    // Not kept anywhere: the same reader may sign in a moment later, and must then see their cover.
    if (!shown) return noCover('private, no-store');
    if (shown === 'own') cache = 'private, max-age=3600';
  }

  let coverUrl = row.cover_url && isCoverUrl(row.cover_url) ? row.cover_url : null;
  const now = clock();
  if (!coverUrl && (!row.cover_checked_at || now - row.cover_checked_at > RETRY_AFTER)) {
    coverUrl = await findCover(
      { isbn: row.isbn, title: row.title, authors: row.authors ? JSON.parse(row.authors) : [] },
      { fetchImpl, env, exact: m[1] === 'pick' && Boolean(row.isbn) },
    );
    // Only fill an empty cover: someone may have set one while we were looking.
    await db.run(`UPDATE ${table} SET cover_url = COALESCE(cover_url, ?), cover_checked_at = ? WHERE id = ?`, [
      coverUrl,
      now,
      row.id,
    ]);
  }
  if (!coverUrl) return noCover();

  const source = sourceFor(coverUrl, size);
  if (!source) return noCover();
  return new Response(null, { status: 302, headers: imageHeaders({ location: source, 'cache-control': cache }) });
}
