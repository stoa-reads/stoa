// "Tap books you loved", the cold-start step at /welcome/loved (M4, SPEC-COLDSTART-rhea): which covers to show next.
//
//   GET    /api/me/picker?shown=<ids>&genres=<ids>&subjects=<ids>&count=<n> -> { books: [{ id, title, authors, year, subject, genre, cover }] }
//                                                 genres (the 19) win over subjects (the old 13) when both are sent
//   PUT    /api/me/picker/loved/:id               "loved it": a like on that book, keyed as the reader's own copy is
//                                                 (titleRef), so For you counts it; -> { prior: 'like'|'dislike'|null }
//   DELETE /api/me/picker/loved/:id?prior=<p>     takes the tap back: the opinion it replaced, or none
//
// The book goes on Read through /api/me/books, as the rate step does; these two only ever touch the reader's own
// opinion on one book from the pool, never free text.
//
// The pool is the rate step's own books (public/onboarding/rate-books.json, built by stoareads.com from its catalog):
// real covers only, none already on the reader's lists, no author twice, each next book the one furthest from every
// book already shown (the engine's pickerNext, synced from argmax-books). Subjects the reader picked go first; the rest
// fill in once they run out. Rules only: no model, no fetch, nothing written. App-only: not on stoareads.com's binding.

import RATE from '../public/onboarding/rate-books.json' with { type: 'json' };
import { requireAccount } from './club.js';
import { readerIdFor } from './reading.js';
import { looseRef, titleRef } from './signals.js';
import { HttpError, ValidationError } from './validate.js';
import { GENRE_IDS } from './genre-taste.js';
import { pickerNext } from './rec/index.js';

export const PICKER_MAX = 24;
export const SHOWN_MAX = 300;
const ID = /^[a-z0-9][a-z0-9-]{0,89}$/;
/** stoareads.com's 13 subjects, as the rate step's books carry them. */
export const PICKER_SUBJECTS = new Set([
  'business',
  'technology',
  'economics',
  'mind',
  'history',
  'politics',
  'science',
  'philosophy',
  'lives',
  'society',
  'health',
  'nature',
  'arts',
]);

/**
 * The pool as pickerNext reads it: books with a real cover, in the file's own order (Stoa's shelf first, then the
 * fill books by mention count, as stoareads.com builds it). `rank` is that place, so the engine's first pick and its
 * tie-breaks follow the file rather than the catalog rank. Neither rank nor fill ever reaches the screen.
 */
export const POOL = RATE.books
  .filter((b) => b.cover)
  .map((b, i) => ({
    id: b.id,
    title: b.title,
    authors: b.authors,
    year: Number.isInteger(b.year) ? b.year : null,
    subjects: [b.subject],
    genre: b.genre || null,
    rank: i + 1,
    fill: Boolean(b.fill),
    cover: b.cover,
  }));
const BY_ID = new Map(POOL.map((b) => [b.id, b]));

const list = (value, max, ok) =>
  [
    ...new Set(
      String(value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ]
    .filter(ok)
    .slice(0, max);

/**
 * The next `count` books for someone who has `shelf` (refs of their own books) and has seen `shown` (ids). Pure.
 * `subjects` (the 13's ids) go first; once none of theirs is left, any subject.
 */
export function nextCovers({ shown = [], subjects = [], genres = [], count = 12, shelf = new Set() } = {}) {
  // Genres v2 (G4): the chosen genres when there are any, else the old subjects.
  const byGenre = genres.length > 0;
  const want = new Set(byGenre ? genres : subjects);
  const seen = shown.map((id) => BY_ID.get(id)).filter(Boolean);
  const mine = (b) => shelf.has(titleRef(b.title, b.authors)) || shelf.has(looseRef(b.title, b.authors));
  const free = POOL.filter((b) => !mine(b));
  const first = want.size ? free.filter((b) => want.has(byGenre ? b.genre : b.subjects[0])) : free;
  const out = [];
  for (const pool of want.size ? [first, free] : [free]) {
    while (out.length < count) {
      const next = pickerNext(pool, seen);
      if (!next) break;
      seen.push(next);
      out.push(next);
    }
  }
  return out.map((b) => ({
    id: b.id,
    title: b.title,
    authors: b.authors,
    year: b.year,
    subject: b.subjects[0],
    genre: b.genre,
    cover: b.cover,
  }));
}

const PRIVATE = { 'cache-control': 'private, no-store', vary: 'Cookie' };

export async function handlePicker(request, db, { json, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const one = path.match(/^\/api\/me\/picker\/loved\/([^/]+)$/);
  if (path !== '/api/me/picker' && !one) return null;
  if (one ? !['PUT', 'DELETE'].includes(request.method) : request.method !== 'GET')
    throw new HttpError(405, one ? 'Use PUT or DELETE' : 'Use GET');
  const now = clock();
  const me = await requireAccount(db, request, now);
  const readerId = await readerIdFor(db, me);

  if (one) {
    const book = BY_ID.get(one[1]);
    if (!book) throw new ValidationError('That isn’t one of the books to tap');
    const ref = titleRef(book.title, book.authors);
    if (request.method === 'PUT') {
      const had = await db.first('SELECT opinion FROM reader_opinions WHERE reader_id = ? AND book_ref = ?', [readerId, ref]);
      await db.run(
        `INSERT INTO reader_opinions (reader_id, book_ref, opinion, reasons, updated_at) VALUES (?, ?, 'like', '[]', ?)
         ON CONFLICT(reader_id, book_ref) DO UPDATE SET opinion = 'like', updated_at = excluded.updated_at`,
        [readerId, ref, now],
      );
      return json({ prior: had?.opinion ?? null }, 200, PRIVATE);
    }
    const prior = url.searchParams.get('prior');
    if (prior !== null && !['like', 'dislike'].includes(prior)) throw new ValidationError('Prior must be like or dislike');
    if (prior)
      await db.run('UPDATE reader_opinions SET opinion = ?, updated_at = ? WHERE reader_id = ? AND book_ref = ?', [
        prior,
        now,
        readerId,
        ref,
      ]);
    else await db.run('DELETE FROM reader_opinions WHERE reader_id = ? AND book_ref = ?', [readerId, ref]);
    return json({ ok: true }, 200, PRIVATE);
  }
  const n = Number.parseInt(url.searchParams.get('count') || '12', 10);
  const count = Number.isInteger(n) ? Math.min(Math.max(n, 1), PICKER_MAX) : 12;
  const shown = list(url.searchParams.get('shown'), SHOWN_MAX, (id) => ID.test(id));
  const subjects = list(url.searchParams.get('subjects'), PICKER_SUBJECTS.size, (s) => PICKER_SUBJECTS.has(s));
  const genres = list(url.searchParams.get('genres'), GENRE_IDS.length, (g) => GENRE_IDS.includes(g));
  const rows = await db.all('SELECT title, authors FROM reader_books WHERE reader_id = ?', [readerId]);
  const shelf = new Set(rows.flatMap((r) => [titleRef(r.title, r.authors), looseRef(r.title, r.authors)]).filter(Boolean));
  return json({ books: nextCovers({ shown, subjects, genres, count, shelf }) }, 200, PRIVATE);
}
