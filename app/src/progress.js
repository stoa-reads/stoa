// Where a member is in a club's book, read from their own shelf (UX audit Nov 28, the club reading room). A leaf module
// so talk.js and room.js can both use it. The number itself is private: callers decide who may see it (room.js).
import { readerIdFor } from './reading.js';

const norm = (x) =>
  String(x || '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const shortTitle = (t) => norm(String(t || '').split(':')[0]);
const firstAuthor = (authors) => {
  try {
    return norm((typeof authors === 'string' ? JSON.parse(authors) : authors)?.[0]);
  } catch {
    return '';
  }
};

/**
 * A reader's own copy of a club book, matched as My Shelf matches one (status-control.js sameBook): the Open Library
 * key, or the title (or its part before a colon) with the first author.
 */
export async function readerCopy(db, readerId, book) {
  if (!readerId || !book) return null;
  const rows = await db.all(
    `SELECT * FROM reader_books WHERE reader_id = ? AND (
       (open_library_key IS NOT NULL AND open_library_key = ?) OR lower(title) = lower(?) OR lower(title) LIKE ?)`,
    [readerId, book.open_library_key ?? '', book.title, `${shortTitle(book.title).replace(/[%_]/g, '')}%`],
  );
  const key = book.open_library_key;
  return (
    rows.find((r) => key && r.open_library_key === key) ||
    rows.find(
      (r) =>
        firstAuthor(r.authors) === firstAuthor(book.authors) &&
        (norm(r.title) === norm(book.title) || shortTitle(r.title) === shortTitle(book.title)),
    ) ||
    null
  );
}

/** How far into the book a copy says you are: Read is the whole book, Want to read hasn't started. */
export function pctOf(copy) {
  if (!copy) return null;
  if (copy.shelf === 'read') return 100;
  if (Number.isInteger(copy.progress)) return copy.progress;
  return null;
}

/** Your place in the club's current book, from your own shelf. Null when you haven't said. */
export async function myPct(db, me, book) {
  if (!book) return null;
  return pctOf(await readerCopy(db, await readerIdFor(db, me), book));
}
