// Stoa's book of the month for clubs (sprint-6/SPEC-BOOK-OF-MONTH.md §4). the owner names the book each month; stoareads.com
// keeps the one file, data/book-of-month.json, newest first: [{ month: 'YYYY-MM', book: '<catalog id>', note }]. The
// app reads the synced copy (scripts/discover-sync.js, public/discover/book-of-month.json), never a second source.
//
// Editorial only: nothing here feeds a ranking, a pick or a club's order (§1, WS-29). Club home shows one quiet line
// under the next gathering, unless the organizer switched it off, and the book step lists it first, labelled.
//
// The month turns at midnight in America/New_York (§1, Atlas 14:05 Nov 15). A month with no entry shows nothing, and an
// entry whose book isn't in the app's copy of the catalog shows nothing either: never a guessed title.

import ENTRIES from '../public/discover/book-of-month.json' with { type: 'json' };
import { catalogBook } from './catalog.js';
import { pickById } from './picks.js';

export const BOTM_ZONE = 'America/New_York';
/** The synced entries. Tests swap them for a fixture; nothing else writes here. */
export const BOTM = { entries: ENTRIES };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const monthOf = new Intl.DateTimeFormat('en-CA', { timeZone: BOTM_ZONE, year: 'numeric', month: '2-digit' });

/** 'YYYY-MM' for a time in ms, as the month runs in New York. */
export function botmMonth(now) {
  const parts = Object.fromEntries(monthOf.formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}`;
}

/**
 * This month's book, or null: { month, id, title, fullTitle, authors, year, pickId }. pickId is set when the book is also one of
 * Stoa's picks, so choosing it in the book step carries the pick's own record. Entries that aren't well formed are
 * skipped, never shown.
 */
export function bookOfMonth(now, entries = BOTM.entries) {
  if (!Array.isArray(entries)) return null;
  const month = botmMonth(now);
  const entry = entries.find((e) => e && e.month === month && MONTH.test(e.month) && typeof e.book === 'string');
  const book = entry ? catalogBook(entry.book) : null;
  if (!book) return null;
  return {
    month,
    id: book.id,
    // The short title on the club line and in the book step ("Vibe", Juno 14:14 Nov 15); the full one goes on the shelf.
    title: book.title.split(':')[0].trim() || book.title,
    fullTitle: book.title,
    authors: book.authors,
    year: book.year ?? null,
    pickId: pickById.has(book.id) ? book.id : null,
  };
}

/** Whether a club shows the line on its home: on unless the organizer turned it off. */
export const showsBotm = (club) => club?.botm_hidden !== 1;
