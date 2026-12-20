// A club's year in review (the owner, 15:33Z Dec 20 2026): the books the club read in a year, its favourite and the book that
// split the room, how many times it met and how many came, and who suggested the books it read. Only the club's own
// members get it (requireMember), and it holds nothing a member can't already see on the club's pages:
//
//   - A book whose ratings are still sealed (books.js SEAL) has no average and no spread here either, and it is never
//     the favourite or the split, so the review gives no rating away before the organizer's reveal.
//   - Ratings come from the club's own reviews only, never a reader's private shelf, and a member waiting to be erased
//     is left out (pending.js), as on every club page.
//   - Nothing here is sent to a model or stored: it is counted on each request.
//
//   GET /api/club/year?year=YYYY   member: the review for that year (default: the year in review, else this year)

import { requireMember, getClub } from './club.js';
import { publicBook, isSealed } from './books.js';
import { pendingMemberSql } from './pending.js';
import { ValidationError } from './validate.js';

/** The year of `ms` in the club's time zone (a meeting at 11pm on Dec 31 in New York is that year's). */
export function yearIn(ms, timeZone) {
  try {
    return Number(new Intl.DateTimeFormat('en-US', { timeZone: timeZone || 'UTC', year: 'numeric' }).format(new Date(ms)));
  } catch {
    return new Date(ms).getUTCFullYear();
  }
}

/** The month and day of `ms` in the club's time zone, as [month 1-12, day]. */
function monthDay(ms, timeZone) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: timeZone || 'UTC', month: 'numeric', day: 'numeric' }).formatToParts(
      new Date(ms),
    );
  } catch {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'numeric', day: 'numeric' }).formatToParts(new Date(ms));
  }
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  return [get('month'), get('day')];
}

/**
 * The year a review is for on `now`, as the personal Year in review counts it (shared/library/year-review.js): this
 * year in December, last year until January 15, else null.
 */
export function reviewYear(now, timeZone) {
  const [m, d] = monthDay(now, timeZone);
  const y = yearIn(now, timeZone);
  if (m === 12) return y;
  if (m === 1 && d <= 15) return y - 1;
  return null;
}

/** Club average in laurels, to one decimal, from ratings stored as halves (talk.js average). */
const avg = (halves) => Math.round((halves.reduce((a, b) => a + b, 0) / halves.length / 2) * 10) / 10;

/** The spread of a book's ratings, for ties between two books that ran as wide: the standard deviation, in halves. */
function sd(halves) {
  const m = halves.reduce((a, b) => a + b, 0) / halves.length;
  return Math.sqrt(halves.reduce((a, b) => a + (b - m) ** 2, 0) / halves.length);
}

/** At least this many ratings before a book can be the club's favourite: one rating is its own average. */
export const FAVOURITE_MIN = 2;
/** At least this many ratings, at least a laurel apart, before a book can have split the room. */
export const SPLIT_MIN = 3;

/**
 * The review from rows already read: `books` (the club's read books, each with `when`, `halves` and `sealed`),
 * `meetings` (each { at, came, headcount }), `joined` (members who joined that year). Pure, so the rules are tested
 * without a database.
 */
export function summarize({ year, books, meetings, joined = 0 }) {
  const read = books.filter((b) => b.year === year).sort((a, b) => a.when - b.when || a.title.localeCompare(b.title));
  const open = read.filter((b) => !b.sealed);
  let favourite = null;
  for (const b of open) {
    if (b.halves.length < FAVOURITE_MIN) continue;
    const a = avg(b.halves);
    if (!favourite || a > favourite.average || (a === favourite.average && b.halves.length > favourite.ratings)) {
      favourite = { id: b.id, average: a, ratings: b.halves.length };
    }
  }
  let split = null;
  for (const b of open) {
    if (b.halves.length < SPLIT_MIN || b.id === favourite?.id) continue;
    const low = Math.min(...b.halves);
    const high = Math.max(...b.halves);
    if (high - low < 2) continue;
    const s = sd(b.halves);
    if (!split || high - low > split.range || (high - low === split.range && s > split.sd)) {
      split = { id: b.id, low: low / 2, high: high / 2, range: high - low, sd: s, ratings: b.halves.length };
    }
  }
  // Who suggested the books the club read: most first, then by name.
  const by = new Map();
  for (const b of read) {
    if (!b.nominatedBy?.name) continue;
    const s = by.get(b.nominatedBy.id) || { id: b.nominatedBy.id, name: b.nominatedBy.name, books: [] };
    s.books.push(b.id);
    by.set(b.nominatedBy.id, s);
  }
  const suggesters = [...by.values()].sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name));
  const held = meetings.filter((g) => g.year === year);
  // Turnout counts only the meetings an organizer recorded: who came, or the headcount, whichever is larger.
  const counted = held.map((g) => Math.max(g.came || 0, g.headcount || 0)).filter((n) => n > 0);
  const pages = read.every((b) => b.pages > 0) && read.length ? read.reduce((a, b) => a + b.pages, 0) : null;
  return {
    year,
    count: read.length,
    pages,
    sealed: read.length - open.length,
    favourite: favourite ? { bookId: favourite.id, average: favourite.average, ratings: favourite.ratings } : null,
    split: split ? { bookId: split.id, low: split.low, high: split.high, ratings: split.ratings } : null,
    suggesters: suggesters.map((s) => ({ id: s.id, name: s.name, bookIds: s.books })),
    meetings: held.length,
    turnout: counted.length
      ? { meetings: counted.length, average: Math.round(counted.reduce((a, b) => a + b, 0) / counted.length) }
      : null,
    joined,
    readIds: read.map((b) => b.id),
  };
}

/** The review for `year` (or the year in review, else this year), as GET /api/club/year answers it. */
export async function clubYear(db, me, { year: asked, now }) {
  const club = await getClub(db, me.club_id);
  const tz = club?.timezone || 'UTC';
  const thisYear = yearIn(now, tz);
  let year = reviewYear(now, tz) ?? thisYear;
  if (asked !== null && asked !== undefined && asked !== '') {
    if (!/^\d{4}$/.test(String(asked)) || Number(asked) < 2000 || Number(asked) > thisYear) {
      throw new ValidationError('Pick a year from 2000 to this one');
    }
    year = Number(asked);
  }
  const notPending = (col) => `NOT ${pendingMemberSql(col)}`;
  // When the club read it: its last meeting that has happened, else its reveal, else when the club picked it. A past
  // read added straight to the shelf has none of these, so it belongs to no year (it was read before the club was here).
  const rows = await db.all(
    `SELECT b.*, nm.name AS nominator_name, l.amazon_url AS amazon_link,
            (SELECT MAX(g.starts_at) FROM gatherings g WHERE g.book_id = b.id AND g.cancelled_at IS NULL
               AND g.status IN ('set', 'held') AND g.starts_at <= ?) AS met_at
     FROM books b LEFT JOIN members nm ON nm.id = b.nominated_by AND ${notPending('nm.id')}
     LEFT JOIN book_links l ON l.book_id = b.id
     WHERE b.club_id = ? AND b.status = 'read' AND b.hidden_at IS NULL`,
    [now, me.club_id],
  );
  const ratings = await db.all(
    `SELECT r.book_id, r.rating_halves FROM reviews r JOIN books b ON b.id = r.book_id
     WHERE b.club_id = ? AND b.status = 'read' AND r.rating_halves IS NOT NULL AND ${notPending('r.member_id')}`,
    [me.club_id],
  );
  const halvesOf = new Map();
  for (const r of ratings) halvesOf.set(r.book_id, [...(halvesOf.get(r.book_id) || []), r.rating_halves]);
  const books = rows
    .map((b) => {
      const when = b.met_at ?? b.ratings_revealed_at ?? b.up_next_at ?? null;
      return when === null
        ? null
        : {
            id: b.id,
            title: b.title,
            when,
            year: yearIn(when, tz),
            pages: b.pages,
            sealed: isSealed(b),
            halves: halvesOf.get(b.id) || [],
            nominatedBy: b.nominated_by && b.nominator_name ? { id: b.nominated_by, name: b.nominator_name } : null,
            row: b,
          };
    })
    .filter(Boolean);
  const gatherings = await db.all(
    `SELECT g.id, g.starts_at, g.headcount,
            (SELECT COUNT(*) FROM attendance a WHERE a.gathering_id = g.id AND ${notPending('a.member_id')}) AS came
     FROM gatherings g WHERE g.club_id = ? AND g.cancelled_at IS NULL AND g.status IN ('set', 'held')
       AND g.starts_at IS NOT NULL AND g.starts_at <= ?`,
    [me.club_id, now],
  );
  const meetings = gatherings.map((g) => ({ year: yearIn(g.starts_at, tz), came: Number(g.came) || 0, headcount: g.headcount }));
  const members = await db.all(`SELECT joined_at FROM members WHERE club_id = ? AND ${notPending('id')}`, [me.club_id]);
  const joined = members.filter((m) => m.joined_at && yearIn(m.joined_at, tz) === year).length;
  const r = summarize({ year, books, meetings, joined });
  const byId = new Map(books.map((b) => [b.id, b]));
  const years = [...new Set([...books.map((b) => b.year), ...meetings.map((g) => g.year)])].sort((a, b) => b - a);
  return {
    club: { name: club?.name ?? '' },
    year,
    years,
    count: r.count,
    pages: r.pages,
    sealed: r.sealed,
    meetings: r.meetings,
    turnout: r.turnout,
    joined: r.joined,
    favourite: r.favourite,
    split: r.split,
    suggesters: r.suggesters,
    books: r.readIds.map((id) => {
      const b = byId.get(id);
      return {
        ...publicBook(b.row),
        readAt: b.when,
        // Sealed: no average, so no screen can show it before the reveal (talk.js reviewsFor).
        average: b.sealed || !b.halves.length ? null : avg(b.halves),
        ratings: b.halves.length,
      };
    }),
  };
}

export async function handleClubYear(request, db, { json, now: clock = Date.now }) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/club/year' || request.method !== 'GET') return null;
  const now = clock();
  const me = await requireMember(db, request, now);
  return json(await clubYear(db, me, { year: url.searchParams.get('year'), now }));
}
