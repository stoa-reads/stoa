// "Keep my shelf" (SPEC-FIRST-FIVE §3.5, §6): the books a reader loved and saved on this device before they had an
// account, written to the account once, by their own action.
//
//   POST /api/me/device-shelf   { books: [{ id, loved }], dry? } -> { added, already, unknown, full, taken: [id], adds: [id] }
//
// `id` is a book's stoareads.com id (the device shelf, `stoa:kept`, keeps only those). A loved book goes on Read with
// no date and a "loved it" like, as the loved step does (picker.js); any other goes on Want to read, in the order sent.
//
// It merges and never changes anything already there (§6 rule 4): a book already on any of the reader's lists keeps
// its shelf, its rating and its opinion, and is counted as `already`. So the write is safe to repeat (§6 rule 6): a
// second send of the same books adds nothing. Ids Stoa doesn't list are left out and counted as `unknown`.
// `taken` names the ids now on the account (added or already there): the page clears only those from the device, so a
// book Stoa doesn't list, or one past the cap, stays on the phone (Vera, #400). `adds` names the ids it adds. With
// `dry: true` nothing is written: the page asks about only the books that would be added (Juno, #400).
//
// Nothing here goes to a model, a third party or analytics (§6 rule 9): two statements into the reader's own rows.

import { requireAccount } from './club.js';
import { randomId } from './auth.js';
import { catalogBook } from './catalog.js';
import { readerIdFor } from './reading.js';
import { looseRef, titleRef } from './signals.js';
import { HttpError, ValidationError, readJson } from './validate.js';
import { isOneSite } from './one-site.js';

/** The most books one call carries. The device shelf holds up to 500, so the page sends it in batches. */
export const DEVICE_BATCH = 100;
const MAX_BOOKS = 3000;
const ID = /^[a-z0-9-]{1,80}$/;
const PRIVATE = { 'cache-control': 'private, no-store', vary: 'Cookie' };

const keysOf = (title, authors) =>
  [`k:${String(title).toLowerCase().trim()}|${authors}`, titleRef(title, authors), looseRef(title, authors)].filter(Boolean);

export async function handleDeviceShelf(request, db, { json, now: clock = Date.now }) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path !== '/api/me/device-shelf') return null;
  // The device shelf is stoareads.com's, so the route answers only there, in the one-site mode (Forge on #400).
  if (!isOneSite(request)) throw new HttpError(404, 'Not found');
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST');
  const now = clock();
  const me = await requireAccount(db, request, now);
  const readerId = await readerIdFor(db, me);
  const { books, dry } = await readJson(request);
  if (!Array.isArray(books) || books.length > DEVICE_BATCH)
    throw new ValidationError(`Send up to ${DEVICE_BATCH} books at a time`);

  const existing = await db.all('SELECT title, authors FROM reader_books WHERE reader_id = ?', [readerId]);
  const have = new Set(existing.flatMap((b) => keysOf(b.title, b.authors)));
  const room = Math.max(0, MAX_BOOKS - existing.length);
  const pos = await db.first("SELECT MAX(position) AS p FROM reader_books WHERE reader_id = ? AND shelf = 'want'", [readerId]);
  let position = pos?.p === null || pos?.p === undefined ? 0 : pos.p + 1;

  const rows = [];
  const liked = [];
  const seen = new Set();
  const taken = [];
  const adds = [];
  let already = 0;
  let unknown = 0;
  let full = 0;
  for (const item of books) {
    const id = typeof item?.id === 'string' && ID.test(item.id) ? item.id : null;
    const book = id && !seen.has(id) ? catalogBook(id) : null;
    if (id) seen.add(id);
    if (!book) {
      unknown++;
      continue;
    }
    const authors = JSON.stringify(book.authors);
    const keys = keysOf(book.title, authors);
    if (keys.some((k) => have.has(k))) {
      already++;
      taken.push(id);
      continue;
    }
    if (rows.length >= room) {
      full++;
      continue;
    }
    keys.forEach((k) => have.add(k));
    taken.push(id);
    adds.push(id);
    const loved = item.loved === true;
    rows.push({
      id: randomId(),
      title: book.title,
      authors,
      year: book.year ?? null,
      shelf: loved ? 'read' : 'want',
      position: loved ? null : position++,
    });
    if (loved) liked.push({ ref: titleRef(book.title, authors) });
  }

  // One statement each for the whole batch: hosted databases cap the queries a single request may make. The insert skips
  // a book already there by title and authors, so two tabs writing at once can't add it twice (Forge on #400).
  if (rows.length && dry !== true)
    await db.run(
      `INSERT INTO reader_books (id, reader_id, title, authors, year, shelf, position, finished_on, created_at, updated_at)
       SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.title'), json_extract(value, '$.authors'),
         json_extract(value, '$.year'), json_extract(value, '$.shelf'), json_extract(value, '$.position'), NULL, ?, ?
       FROM json_each(?)
       WHERE NOT EXISTS (SELECT 1 FROM reader_books b WHERE b.reader_id = ? AND b.title = json_extract(value, '$.title')
         AND b.authors = json_extract(value, '$.authors'))`,
      [readerId, now, now, JSON.stringify(rows), readerId],
    );
  // A like only where the reader has no opinion yet: an opinion they gave is never changed.
  if (liked.length && dry !== true)
    await db.run(
      `INSERT INTO reader_opinions (reader_id, book_ref, opinion, reasons, updated_at)
       SELECT ?, json_extract(value, '$.ref'), 'like', '[]', ? FROM json_each(?) WHERE true
       ON CONFLICT(reader_id, book_ref) DO NOTHING`,
      [readerId, now, JSON.stringify(liked)],
    );
  return json({ added: rows.length, already, unknown, full, taken, adds }, 200, PRIVATE);
}
