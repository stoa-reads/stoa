// Short lists of books worth reading, picked by hand, one per topic, for anyone looking for their
// next book. Short on purpose: a handful of good books with a reason each beats an endless feed. No
// algorithm, no tracking: everyone sees the same lists.
//
//   GET /api/picks                       the topics, with each book's cover address
//   GET /api/picks/:id                   one book, signed in or not (for "Save" from stoareads.com)
//   GET /api/covers/pick/:id?s=S|M|L     a picked book's cover (covers.js)
//
// The books come from data/BOOKS.md (built into src/books-data.js by scripts/books.js), the same
// list stoareads.com shows at /books, with the same ids. Change books there, not here.

import { requireAccount } from './club.js';
import { catalogBook } from './catalog.js';
import { pickCoverPath, pickCovers } from './covers.js';
import { QUESTIONS, TOPICS } from './books-data.js';

/** The fiction shelves in data/BOOKS.md (SP-03): everything else on the list is non-fiction. */
export const FICTION = new Set(['novels', 'short', 'mysteries', 'imagined']);

/** A year from BOOKS.md as a number for saving ("c. 180" is 180, "c. 399 BC" is -399), or null. */
export function yearNumber(text) {
  const m = String(text).match(/(\d+)\s*(BC|BCE)?/);
  if (!m) return null;
  return m[2] ? -Number(m[1]) : Number(m[1]);
}

/** What the notes say a reader should see: checked prizes, and a free copy for public-domain books. */
export function bookNotes(notes) {
  const prize = notes
    .split(/(?<=\.)\s+/)
    .filter((s) => /\b(Prize|Award|Nobel)\b/.test(s))
    .map((s) => s.replace(/\.$/, ''))
    .join('; ');
  const free = notes.match(/Gutenberg (\d+)/);
  return { prize: prize || null, free: free ? `https://www.gutenberg.org/ebooks/${free[1]}` : null, ...bookLength(notes) };
}

/**
 * How long a book is, only when BOOKS.md says so with a source ("Pages: 608 (first edition, ...)",
 * or "Under 50 pages"), as a band, since page counts change between editions. Same as stoareads.com.
 */
export function bookLength(notes = '') {
  const counted = String(notes).match(/\bPages: (\d+) \(/);
  if (counted) {
    const pages = Number(counted[1]);
    const length = pages < 200 ? 'short' : pages > 400 ? 'long' : 'medium';
    const words = { short: 'Short read', medium: 'Medium length', long: 'Long read' }[length];
    return { pages, length, lengthLabel: `${words}, about ${pages} pages` };
  }
  const under = String(notes).match(/\bUnder (\d+) pages\b/);
  if (under) return { pages: Number(under[1]), length: 'short', lengthLabel: `Short read, under ${under[1]} pages` };
  return { pages: null, length: null, lengthLabel: null };
}

/** The topics as shelves: id, title, the short label for its button, and the plain gloss. */
export const SHELVES = TOPICS.map((t) => ({
  id: t.id,
  title: t.title,
  label: t.label,
  blurb: t.gloss,
  start: t.start,
  books: t.books,
}));

/** Every picked book as an object, with the topic it's in. */
export const PICKS = TOPICS.flatMap((topic) =>
  topic.books.map((b) => ({
    id: b.id,
    shelf: topic.id,
    title: b.title,
    authors: b.author.split(' and '),
    year: yearNumber(b.year),
    yearLabel: b.year,
    kind: FICTION.has(topic.id) ? 'fiction' : 'nonfiction',
    why: b.why,
    ...bookNotes(b.notes),
    // The one book to begin the topic with (BOOKS.md "Start here"), listed first.
    ...(b.id === topic.start ? { start: true, ...(topic.startBecause ? { because: topic.startBecause } : {}) } : {}),
  })),
);

export const pickById = new Map(PICKS.map((b) => [b.id, b]));

/*
 * What the app offers when someone is looking for a book: Discover, the rows on home, Ask and Next
 * for you. Stoa is nonfiction only (squad/MISSION.md), so the fiction shelves are hidden here. They
 * stay in BOOKS.md and in PICKS above, so a member's own books, club history, covers and questions
 * for a fiction book they already have work as before. Nothing is deleted.
 */
export const DISCOVER_SHELVES = SHELVES.filter((s) => !FICTION.has(s.id));
export const DISCOVER_PICKS = PICKS.filter((b) => b.kind === 'nonfiction');
export const discoverById = new Map(DISCOVER_PICKS.map((b) => [b.id, b]));

/** The shelves as the app gets them (nonfiction only): each book with its cover address and nothing else added. */
export function publicShelves(covers) {
  return DISCOVER_SHELVES.map((s) => ({
    id: s.id,
    title: s.title,
    label: s.label,
    blurb: s.blurb,
    start: s.start,
    books: DISCOVER_PICKS.filter((b) => b.shelf === s.id).map((b) => ({ ...b, cover: pickCoverPath(b.id, covers) })),
  }));
}

/**
 * Stoa's three open questions for a picked book, the same ones its stoareads.com page shows
 * (data/QUESTIONS.md, written by hand and reviewed). Empty for anything that isn't a pick.
 */
export const pickQuestions = (id) => (typeof id === 'string' && QUESTIONS[id] ? [...QUESTIONS[id]] : []);

/** A free, legal copy of a pick (Project Gutenberg, from BOOKS.md) or null. Never guessed for other books. */
export const pickFree = (id) => (typeof id === 'string' && pickById.get(id)?.free) || null;

/** A picked book id as stoareads.com links to it, or null if it isn't one. */
export const savablePick = (id) => (typeof id === 'string' && pickById.has(id) ? id : null);

/**
 * A book stoareads.com can send to "Save to your list": a pick, or any public catalog book (web sprint G1).
 * "Read with a club" stays picks only (savablePick).
 */
export const savableBook = (id) => savablePick(id) || (catalogBook(id) ? id : null);

export async function handlePicks(request, db, { json, now: clock = Date.now }) {
  const url = new URL(request.url);
  const one = url.pathname.match(/^\/api\/picks\/([a-z0-9-]{1,80})\/?$/);
  if (one && request.method === 'GET') {
    // Public: the same facts stoareads.com shows, so the app can name the book before sign-in.
    const book = pickById.get(one[1]);
    if (!book) return json({ error: 'No such book' }, 404);
    const topic = SHELVES.find((s) => s.id === book.shelf);
    return json({
      book: {
        ...book,
        cover: pickCoverPath(book.id, await pickCovers(db)),
        topic: { id: topic.id, label: topic.label },
        questions: pickQuestions(book.id),
      },
    });
  }
  if (url.pathname.replace(/\/+$/, '') !== '/api/picks' || request.method !== 'GET') return null;
  await requireAccount(db, request, clock());
  return json({ shelves: publicShelves(await pickCovers(db)) });
}
