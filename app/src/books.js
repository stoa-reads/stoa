// Milestone 2: the Shelf and choosing the next book.
//   GET    /api/books/search?q=            Open Library search (no API key), cached for an hour
//   GET    /api/books                       the club's books, by status
//   POST   /api/books                       nominate a book (from search, or typed in by hand)
//   GET    /api/books/:id
//   POST   /api/books                       { ..., gatheringId?, pitchedBy? } logs a pitch made at a gathering;
//                                            only organizers name someone else as the one who pitched it
//   POST   /api/books/:id/pick              organizer: { gatheringId? } makes it the next book, without a vote,
//                                            and the book for that gathering when one is named
//   PATCH  /api/books/:id                   the nominator or an organizer edits it; organizers move it on the shelf
//                                            and change who nominated it { nominatedBy: memberId | null }
//                                            organizers take a past read off the shelf { hidden: true }, Undo { hidden: false }
//   DELETE /api/books/:id                   the nominator or an organizer, while it's still a nomination; its reviews and talk go too
//   GET    /api/votes                       open votes and recent results
//   POST   /api/votes                       organizer: { title, bookIds, closesAt?, anonymous? }
//   GET    /api/votes/:id                   the vote, its books, your ballot, and the results once closed
//   PUT    /api/votes/:id/ballot            { ranking: [bookId...] } while the vote is open
//   POST   /api/votes/:id/close             organizer: close now; { winnerBookId } breaks a tie
//   DELETE /api/votes/:id                   organizer
//
// Every book carries amazonUrl: the link to show (see amazon.js), and amazonLink: the one a member
// pasted, if any. Set amazonLink when nominating or editing; send null to go back to the built link.

import { pendingMemberSql } from './pending.js';
import { markHeld } from './gatherings.js';
import { randomId } from './auth.js';
import { requireAccount, requireMember, requireOrganizer } from './club.js';
import { forgetSubject } from './talk.js';
import { amazonSettings, amazonUrl, cleanAmazonUrl } from './amazon.js';
import { HttpError, ValidationError, readJson, text } from './validate.js';
import { PICKS, pickById, pickQuestions, pickFree } from './picks.js';
import { catalogBook, matchCatalog } from './catalog.js';
import { coverPath, googleResult, isCoverUrl, openLibraryCover, searchGoogleBooks, storedCoverUrl } from './covers.js';

/** A title as clubs match it: lower case, curly quotes straightened, runs of spaces as one, trimmed (as public/suggest-from.js titleKey). */
export const titleKey = (t = '') =>
  String(t).replace(/\s+/g, ' ').trim().toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
/** SQL for "this row's title is titleKey(?)", folding the stored title the same way (three passes fold up to 8 spaces into one). */
const FOLDED = "lower(trim(replace(replace(replace(title, '  ', ' '), '  ', ' '), '  ', ' ')))";
export const TITLE_IS = `replace(replace(replace(replace(${FOLDED}, '’', ''''), '‘', ''''), '“', '"'), '”', '"') = ?`;

export const STATUSES = ['nominated', 'up_next', 'read'];
const OPEN_LIBRARY = 'https://openlibrary.org';
const USER_AGENT = 'Stoa book club app (https://github.com/stoa-reads/stoareads-app)';

// Search results, per server or Worker isolate: Open Library asks callers to be gentle.
const searchCache = new Map();
const SEARCH_TTL = 60 * 60 * 1000;

export async function searchOpenLibrary(q, { fetchImpl = fetch, now = Date.now(), env = {} } = {}) {
  const key = q.toLowerCase();
  const hit = searchCache.get(key);
  if (hit && now - hit.at < SEARCH_TTL) return hit.results;
  const url = new URL('/search.json', OPEN_LIBRARY);
  url.searchParams.set('q', q);
  url.searchParams.set('fields', 'key,title,author_name,first_publish_year,cover_i,isbn,number_of_pages_median');
  url.searchParams.set('limit', '12');
  let docs = null;
  try {
    const res = await fetchImpl(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' } });
    if (res.ok) docs = (await res.json()).docs || [];
  } catch {
    docs = null;
  }
  let results = (docs || []).map((d) => ({
    title: d.title,
    // Open Library can list one author twice ("Charles T. Munger, Charles T. Munger"; lifecycle #4): once each.
    authors: [...new Set((d.author_name || []).map((a) => String(a).trim()).filter(Boolean))].slice(0, 3),
    year: d.first_publish_year ?? null,
    coverUrl: d.cover_i ? openLibraryCover(d.cover_i) : null,
    openLibraryKey: d.key || null,
    isbn: d.isbn?.[0] ?? null,
    pages: d.number_of_pages_median ?? null,
  }));
  // When Open Library is down or has nothing, Google Books gets a turn.
  if (!results.length) results = (await searchGoogleBooks(q, { fetchImpl, env })).map(googleResult).filter((r) => r.title);
  if (!results.length && docs === null)
    throw new HttpError(502, 'Book search is not answering right now. Try again, or add the book by hand.');
  if (searchCache.size > 500) searchCache.clear();
  searchCache.set(key, { at: now, results });
  return results;
}

// W2-3: a club book that is the same book as one of Stoa's picks, by title and author exactly (case,
// accents and punctuation aside). It's only ever offered to an organizer to confirm, never linked
// silently, and only for picks that have questions to bring.
const plain = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const matchKey = (title, authors) => `${plain(title)}|${authors.map(plain).sort().join(';')}`;
let picksByKey;
export function samePick(book) {
  if (!book || book.pick_id) return null;
  picksByKey ??= new Map(PICKS.filter((p) => pickQuestions(p.id).length).map((p) => [matchKey(p.title, p.authors), p]));
  const authors = book.authors ? JSON.parse(book.authors) : [];
  if (!book.title || !authors.length) return null;
  const pick = picksByKey.get(matchKey(book.title, authors)) || null;
  // An organizer said it's a different book (W2-3b): don't ask again.
  return pick && pick.id !== book.pick_declined ? pick : null;
}

/** A club book's stoareads.com id (catalog.js), or null. */
export function stoaIdOf(b) {
  if (b.pick_id && catalogBook(b.pick_id)) return b.pick_id;
  let authors;
  try {
    authors = b.authors ? JSON.parse(b.authors) : [];
  } catch {
    authors = [];
  }
  return matchCatalog({ title: b.title, authors, isbn: b.isbn })?.id ?? null;
}

export function publicBook(b, amazon = amazonSettings()) {
  const book = {
    id: b.id,
    title: b.title,
    authors: b.authors ? JSON.parse(b.authors) : [],
    year: b.year,
    coverUrl: b.cover_url,
    // Where the app shows the cover from: Stoa's own copy, looked up if the book has none yet.
    cover: coverPath('book', b),
    openLibraryKey: b.open_library_key,
    isbn: b.isbn,
    pages: b.pages,
    description: b.description,
    status: b.status,
    pitch: b.pitch,
    nominatedBy: b.nominated_by ? { id: b.nominated_by, name: b.nominator_name ?? null } : null,
    // The gathering it was pitched at, when the pitch was made at the table and logged there.
    pitchedAt: b.pitched_at ?? null,
    createdAt: b.created_at,
    // Its place in the Next book queue (null on older rows, which queue by createdAt, as currentRead does).
    upNextAt: b.up_next_at ?? null,
    amazonLink: b.amazon_link ?? null,
    // From Stoa's picks: its id and the reviewed questions its stoareads.com page shows (SP-02).
    pickId: b.pick_id ?? null,
    // Its stoareads.com page (/book/<stoaId>/), so the club's book page can open it: the pick's own record, else the
    // catalog book it is by Rhea's match rule (ISBN, else one title and surname). Null when Stoa doesn't have it.
    stoaId: stoaIdOf(b),
    stoaQuestions: pickQuestions(b.pick_id),
    // W2-2: a public-domain pick's free copy, so members can get the book from inside the club.
    freeUrl: pickFree(b.pick_id),
    // Ratings sealed until an organizer reveals them, and when they were revealed (talk.js).
    ratingsSealed: isSealed(b),
    ratingsRevealedAt: b.ratings_revealed_at ?? null,
  };
  book.amazonUrl = amazonUrl(book, amazon);
  return book;
}

/**
 * The club's current read (I-03), the same on the porch, Explore and passages: the book of the next
 * gathering that has an up-next book, or else the up-next book chosen first. Later picks queue after
 * it. There's no pick date, so "chosen first" is the earliest added, as the repeating series uses.
 */
export async function currentRead(db, clubId, now) {
  const next = await db.first(
    `SELECT b.id FROM gatherings g JOIN books b ON b.id = g.book_id
     WHERE g.club_id = ? AND g.cancelled_at IS NULL AND b.status = 'up_next'
       AND (g.status = 'proposing' OR (g.status = 'set' AND COALESCE(g.ends_at, g.starts_at) > ?))
     ORDER BY g.status = 'proposing', g.starts_at, g.created_at LIMIT 1`,
    [clubId, now],
  );
  if (next) return next.id;
  // Otherwise the book picked first: a later vote winner or pick queues after it (PM review 1).
  const first = await db.first(
    "SELECT id FROM books WHERE club_id = ? AND status = 'up_next' ORDER BY COALESCE(up_next_at, created_at), created_at LIMIT 1",
    [clubId],
  );
  return first?.id || null;
}

// A nominator whose account is waiting to be erased shows without a name, as after erasure (account-delete.js).
export const BOOK_SELECT = `SELECT b.*, m.name AS nominator_name, l.amazon_url AS amazon_link FROM books b
  LEFT JOIN members m ON m.id = b.nominated_by AND NOT ${pendingMemberSql('m.id')} LEFT JOIN book_links l ON l.book_id = b.id`;

/**
 * Seals a book's ratings as the club picks it, unless it was sealed or revealed before (talk.js): members' ratings
 * and its place in the club ranking then wait for an organizer's reveal. A past read added straight to the shelf
 * is never sealed.
 */
export const SEAL = 'ratings_sealed = COALESCE(ratings_sealed, 1)';

/** Whether a book's ratings are sealed until its reveal. */
export const isSealed = (b) => b?.ratings_sealed === 1;

/** Saves (or clears) a book's pasted Amazon link. */
async function saveAmazonLink(db, bookId, link) {
  if (link) {
    await db.run(
      'INSERT INTO book_links (book_id, amazon_url) VALUES (?, ?) ON CONFLICT (book_id) DO UPDATE SET amazon_url = excluded.amazon_url',
      [bookId, link],
    );
  } else {
    await db.run('DELETE FROM book_links WHERE book_id = ?', [bookId]);
  }
}

function int(value, field, { min = 0, max }) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new ValidationError(`${field} must be a whole number from ${min} to ${max}`);
  return n;
}

export function cleanBook(body) {
  const authors = body.authors === undefined ? [] : body.authors;
  if (!Array.isArray(authors) || authors.length > 5) throw new ValidationError('Authors must be a list of up to 5 names');
  const coverUrl = storedCoverUrl(text(body.coverUrl, 'Cover', { max: 160 }));
  if (coverUrl && !isCoverUrl(coverUrl)) throw new ValidationError('Covers must come from Open Library or Google Books');
  const olKey = text(body.openLibraryKey, 'Open Library key', { max: 40 });
  if (olKey && !/^\/works\/OL\d+W$/.test(olKey)) throw new ValidationError('That Open Library key does not look right');
  return {
    title: text(body.title, 'Title', { max: 200, required: true }),
    authors: JSON.stringify(authors.map((a) => text(a, 'Author', { max: 100 })).filter(Boolean)),
    year: int(body.year, 'Year', { min: -3000, max: 2100 }),
    cover_url: coverUrl,
    open_library_key: olKey,
    isbn: text(body.isbn, 'ISBN', { max: 20 }),
    pages: int(body.pages, 'Pages', { min: 1, max: 20000 }),
    description: text(body.description, 'Description', { max: 2000 }),
    pitch: text(body.pitch, 'Pitch', { max: 280 }),
    amazon_link: cleanAmazonUrl(body.amazonLink),
  };
}

/**
 * Nominates a book on a member's club shelf (POST /api/books, and "Suggest to my club" from a member's other clubs in
 * my-clubs.js). `me` is the membership it lands in: its club_id, id and role. Returns { id, created }.
 */
export async function nominate(db, me, body, now) {
  // Suggested from one of Stoa's picked books (Discover): the book's details come from our own list.
  const pick = body.pickId ? pickById.get(String(body.pickId)) : null;
  if (body.pickId && !pick) throw new ValidationError('That book isn’t on Stoa’s list');
  const book = cleanBook(
    pick ? { ...body, title: pick.title, authors: pick.authors, year: pick.year, pages: pick.pages, isbn: pick.isbn } : body,
  );
  if (pick) {
    const onShelf = await db.first(
      "SELECT id FROM books WHERE club_id = ? AND lower(title) = lower(?) AND status != 'read' LIMIT 1",
      [me.club_id, book.title],
    );
    if (onShelf) throw new HttpError(409, 'That book is already on the shelf.');
  }
  // A pitch made at a gathering: which one, and who made it (an organizer may log anyone's).
  let pitchedAt = null;
  if (body.gatheringId) {
    const g = await db.first('SELECT id FROM gatherings WHERE id = ? AND club_id = ?', [String(body.gatheringId), me.club_id]);
    if (!g) throw new ValidationError('No such gathering');
    pitchedAt = g.id;
  }
  let pitcher = me.id;
  if (body.pitchedBy && body.pitchedBy !== me.id) {
    if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers log pitches for someone else');
    const m = await db.first('SELECT id FROM members WHERE id = ? AND club_id = ?', [String(body.pitchedBy), me.club_id]);
    if (!m) throw new ValidationError('No such member');
    pitcher = m.id;
  }
  if (!pick) {
    // From the search, the same Open Library work; added by hand, the same title (I-08, QA2-07).
    // Either way the title too, with curly and straight quotes alike (Vera, #721: "Don’t" and "Don't" were two books).
    const dupe =
      (book.open_library_key &&
        (await db.first("SELECT id FROM books WHERE club_id = ? AND open_library_key = ? AND status != 'read'", [
          me.club_id,
          book.open_library_key,
        ]))) ||
      (await db.first(`SELECT id FROM books WHERE club_id = ? AND ${TITLE_IS} AND status != 'read' LIMIT 1`, [
        me.club_id,
        titleKey(book.title),
      ]));
    // Pitched again at the table: an organizer moves the book to this gathering's pitches, under its
    // new pitch and pitcher. Who nominated a book is the organizers' call, so members get a 409.
    if (dupe && pitchedAt && me.role === 'organizer') {
      await db.run(
        "UPDATE books SET pitched_at = ?, nominated_by = ?, pitch = COALESCE(?, pitch) WHERE id = ? AND status = 'nominated'",
        [pitchedAt, pitcher, book.pitch, dupe.id],
      );
      return { id: dupe.id, created: false };
    }
    if (dupe) throw new HttpError(409, 'That book is already on the shelf.');
  }
  const id = randomId();
  await db.run(
    `INSERT INTO books (id, club_id, title, authors, year, cover_url, open_library_key, isbn, pages, description, status, nominated_by, pitch, pitched_at, created_at, pick_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nominated', ?, ?, ?, ?, ?)`,
    [
      id,
      me.club_id,
      book.title,
      book.authors,
      book.year,
      book.cover_url,
      book.open_library_key,
      book.isbn,
      book.pages,
      book.description,
      pitcher,
      book.pitch,
      pitchedAt,
      now,
      pick ? pick.id : null,
    ],
  );
  if (book.amazon_link) await saveAmazonLink(db, id, book.amazon_link);
  return { id, created: true };
}

// ---- Votes ----------------------------------------------------------------------------------

/**
 * Points by rank, the way Bookclubs counts ranked choice: with n books, first place gets n points,
 * second n - 1, and so on. Books a voter leaves unranked share that voter's leftover points equally.
 * Returns [{ bookId, points, firstChoices }] sorted best first.
 */
export function tally(bookIds, rankings) {
  const n = bookIds.length;
  const totals = new Map(bookIds.map((id) => [id, { bookId: id, points: 0, firstChoices: 0 }]));
  for (const ranking of rankings) {
    const ranked = ranking.filter((id) => totals.has(id));
    ranked.forEach((id, i) => (totals.get(id).points += n - i));
    if (ranked[0]) totals.get(ranked[0]).firstChoices += 1;
    const unranked = bookIds.filter((id) => !ranked.includes(id));
    if (unranked.length) {
      // Points for places n - ranked.length ... 1, shared.
      const left = ((n - ranked.length) * (n - ranked.length + 1)) / 2;
      for (const id of unranked) totals.get(id).points += left / unranked.length;
    }
  }
  return [...totals.values()]
    .map((t) => ({ ...t, points: Math.round(t.points * 100) / 100 }))
    .sort((a, b) => b.points - a.points || b.firstChoices - a.firstChoices);
}

/** The winners of a tally: one book, or several when they tie on points and first choices. */
export function leaders(results) {
  if (!results.length || results[0].points === 0) return [];
  const top = results[0];
  return results.filter((r) => r.points === top.points && r.firstChoices === top.firstChoices).map((r) => r.bookId);
}

/** The books in a vote that are still on the club's shelf: one removed since the vote opened can't win it. */
async function standingBookIds(db, vote) {
  const ids = JSON.parse(vote.book_ids);
  if (!ids.length) return [];
  const rows = await db.all(`SELECT id FROM books WHERE club_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [
    vote.club_id,
    ...ids,
  ]);
  const standing = new Set(rows.map((r) => r.id));
  return ids.filter((id) => standing.has(id));
}

async function closeVote(db, vote, now, winnerBookId) {
  const bookIds = await standingBookIds(db, vote);
  // Ballots of an account waiting to be erased are left out, as they will be (open votes; account-delete.js).
  const ballots = await db.all(`SELECT ranking FROM ballots WHERE vote_id = ? AND NOT ${pendingMemberSql('member_id')}`, [
    vote.id,
  ]);
  const results = tally(
    bookIds,
    ballots.map((b) => JSON.parse(b.ranking)),
  );
  const top = leaders(results);
  let winner = top.length === 1 ? top[0] : null;
  if (winnerBookId) {
    if (top.length > 1 && !top.includes(winnerBookId)) throw new ValidationError('Pick one of the books that tied');
    if (top.length <= 1 && !bookIds.includes(winnerBookId)) throw new ValidationError('That book is not in this vote');
    winner = winnerBookId;
  }
  const status = winner ? 'closed' : 'tied';
  await db.run('UPDATE votes SET status = ?, winner_book_id = ?, closes_at = COALESCE(MIN(closes_at, ?), ?) WHERE id = ?', [
    status,
    winner,
    now,
    now,
    vote.id,
  ]);
  if (winner)
    await db.run(`UPDATE books SET status = 'up_next', up_next_at = ?, ${SEAL} WHERE id = ? AND status = 'nominated'`, [
      now,
      winner,
    ]);
  return { ...vote, status, winner_book_id: winner };
}

/** Closes a vote whose time is up the first time anyone looks at it. */
async function freshVote(db, vote, now) {
  if (vote && vote.status === 'open' && vote.closes_at && vote.closes_at <= now) return closeVote(db, vote, now);
  return vote;
}

async function voteDetail(db, vote, me) {
  const bookIds = JSON.parse(vote.book_ids);
  const placeholders = bookIds.map(() => '?').join(',');
  const books = bookIds.length ? await db.all(`${BOOK_SELECT} WHERE b.id IN (${placeholders})`, bookIds) : [];
  const byId = new Map(books.map((b) => [b.id, publicBook(b)]));
  const ballots = await db.all(
    `SELECT b.member_id, b.ranking, m.name FROM ballots b LEFT JOIN members m ON m.id = b.member_id
     WHERE b.vote_id = ? AND NOT ${pendingMemberSql('b.member_id')} ORDER BY b.updated_at, m.name COLLATE NOCASE`,
    [vote.id],
  );
  const mine = ballots.find((b) => b.member_id === me.id);
  const out = {
    id: vote.id,
    title: vote.title,
    books: bookIds.map((id) => byId.get(id)).filter(Boolean),
    closesAt: vote.closes_at,
    anonymous: Boolean(vote.anonymous),
    status: vote.status,
    ballots: ballots.length,
    myRanking: mine ? JSON.parse(mine.ranking) : null,
    winnerBookId: vote.winner_book_id,
    createdAt: vote.created_at,
  };
  // While a vote is open, everyone sees "3 of 8 have voted". Organizers also see who hasn't, by
  // name only, so they can nudge them; never on an anonymous vote, and never anyone's ranking.
  if (vote.status === 'open') {
    const members = await db.all('SELECT id, name FROM members WHERE club_id = ? ORDER BY name COLLATE NOCASE', [me.club_id]);
    out.members = members.length;
    if (me.role === 'organizer' && !vote.anonymous) {
      const voted = new Set(ballots.map((b) => b.member_id));
      out.stillToVote = members.filter((m) => !voted.has(m.id)).map((m) => ({ id: m.id, name: m.name }));
    }
  }
  // Results stay hidden while the vote is open, so nobody votes with the crowd.
  if (vote.status !== 'open') {
    out.results = tally(
      bookIds.filter((id) => byId.has(id)),
      ballots.map((b) => JSON.parse(b.ranking)),
    );
    out.tiedBookIds = vote.status === 'tied' ? leaders(out.results) : [];
    if (!vote.anonymous) out.voters = ballots.map((b) => ({ id: b.member_id, name: b.name, ranking: JSON.parse(b.ranking) }));
  }
  return out;
}

// ---- Routes ---------------------------------------------------------------------------------

export async function handleBooks(request, db, { json, env = {}, now: clock = Date.now, fetchImpl = fetch }) {
  const amazon = amazonSettings(env);
  const show = (b) => publicBook(b, amazon);
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const now = clock();

  if (path === '/api/books/search' && method === 'GET') {
    // Anyone signed in, club or not: search fills in your own books too (reading.js).
    await requireAccount(db, request, now);
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length < 2 || q.length > 120) throw new ValidationError('Type at least 2 characters');
    return json({ results: await searchOpenLibrary(q, { fetchImpl, now, env }) });
  }

  if (path === '/api/books' && method === 'GET') {
    const me = await requireMember(db, request, now);
    // F3 (club-e2e): a gathering whose time has passed ends its book here too, not only when the gatherings are read,
    // so Home's "Reading" card and its gathering card (fetched side by side) never disagree.
    await markHeld(db, me.club_id, now);
    const books = await db.all(`${BOOK_SELECT} WHERE b.club_id = ? ORDER BY b.created_at DESC`, [me.club_id]);
    return json({ books: books.map(show), currentId: await currentRead(db, me.club_id, now) });
  }

  if (path === '/api/books' && method === 'POST') {
    const me = await requireMember(db, request, now);
    const { id, created } = await nominate(db, me, await readJson(request), now);
    return json({ book: show(await db.first(`${BOOK_SELECT} WHERE b.id = ?`, [id])) }, created ? 201 : 200);
  }

  // An organizer puts the club's Next book queue in order (slice 7, the top shelf): `ids` is every up-next book, in the
  // order the club reads them. Only the queue's order changes (books.up_next_at), which currentRead() already follows
  // when no gathering names a book; a gathering's book stays the current read.
  if (path === '/api/books/order' && method === 'PUT') {
    const me = await requireOrganizer(db, request, now);
    const { ids } = await readJson(request);
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string') || new Set(ids).size !== ids.length)
      throw new ValidationError('ids must be a list of book ids, each once');
    const queue = await db.all("SELECT id FROM books WHERE club_id = ? AND status = 'up_next'", [me.club_id]);
    const have = new Set(queue.map((b) => b.id));
    // The whole queue, so a list from a stale page can't drop or invent a book: the page reloads and tries again.
    if (ids.length !== have.size || !ids.every((id) => have.has(id)))
      throw new HttpError(409, 'The club’s Next book list has changed. Reload and try again.');
    await db.batch(
      ids.map((id, i) => [
        "UPDATE books SET up_next_at = ? WHERE id = ? AND club_id = ? AND status = 'up_next'",
        [now + i, id, me.club_id],
      ]),
    );
    return json({ ids, currentId: await currentRead(db, me.club_id, now) });
  }

  // An organizer confirms that a club book is Stoa's pick (W2-3): it then gets the pick's questions.
  const linkMatch = path.match(/^\/api\/books\/([A-Za-z0-9]+)\/stoa-pick$/);
  if (linkMatch && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const book = await db.first('SELECT id, title, authors, pick_id FROM books WHERE id = ? AND club_id = ?', [
      linkMatch[1],
      me.club_id,
    ]);
    if (!book) throw new HttpError(404, 'No such book');
    if (book.pick_id) throw new HttpError(409, 'This book already has Stoa’s questions');
    const body = await readJson(request);
    // Match as if never declined: linking on purpose overrides an earlier "Not this book" (W2-3c).
    const pick = samePick({ ...book, pick_declined: null });
    if (!pick || pick.id !== body.pickId) throw new HttpError(409, 'This book doesn’t match that Stoa pick');
    // Linking is the organizer's latest word on the book, so it also clears an earlier "Not this book" (W2-3c).
    await db.run('UPDATE books SET pick_id = ?, pick_declined = NULL WHERE id = ? AND pick_id IS NULL', [pick.id, book.id]);
    return json({ book: show(await db.first(`${BOOK_SELECT} WHERE b.id = ?`, [book.id])) });
  }

  // "Not this book" (W2-3b): an organizer says the match is a different book, once, for the whole club.
  const declineMatch = path.match(/^\/api\/books\/([A-Za-z0-9]+)\/stoa-pick\/decline$/);
  if (declineMatch && (method === 'POST' || method === 'DELETE')) {
    const me = await requireOrganizer(db, request, now);
    const book = await db.first('SELECT id, title, authors, pick_id FROM books WHERE id = ? AND club_id = ?', [
      declineMatch[1],
      me.club_id,
    ]);
    if (!book) throw new HttpError(404, 'No such book');
    if (book.pick_id) throw new HttpError(409, 'This book already has Stoa’s questions');
    // DELETE is the status line's Undo: the offer comes back, and the book can still be linked.
    if (method === 'DELETE') {
      await db.run('UPDATE books SET pick_declined = NULL WHERE id = ?', [book.id]);
      return json({ ok: true });
    }
    const body = await readJson(request);
    // Match as if never declined, so saying "Not this book" twice is fine.
    const pick = samePick({ ...book, pick_declined: null });
    if (!pick || pick.id !== body.pickId) throw new HttpError(409, 'This book doesn’t match that Stoa pick');
    await db.run('UPDATE books SET pick_declined = ? WHERE id = ?', [pick.id, book.id]);
    return json({ ok: true });
  }

  const pickMatch = path.match(/^\/api\/books\/([A-Za-z0-9]+)\/pick$/);
  if (pickMatch && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const book = await db.first('SELECT id, status FROM books WHERE id = ? AND club_id = ?', [pickMatch[1], me.club_id]);
    if (!book) throw new HttpError(404, 'No such book');
    const body = await readJson(request);
    let gathering = null;
    if (body.gatheringId) {
      gathering = await db.first('SELECT id, status FROM gatherings WHERE id = ? AND club_id = ?', [
        String(body.gatheringId),
        me.club_id,
      ]);
      if (!gathering) throw new ValidationError('No such gathering');
      if (gathering.status === 'held' || gathering.status === 'cancelled')
        throw new ValidationError('Pick a gathering that hasn’t happened yet');
    }
    if (book.status !== 'up_next')
      await db.run(`UPDATE books SET status = 'up_next', up_next_at = ?, ${SEAL} WHERE id = ?`, [now, book.id]);
    if (gathering) await db.run('UPDATE gatherings SET book_id = ? WHERE id = ?', [book.id, gathering.id]);
    return json({
      book: show(await db.first(`${BOOK_SELECT} WHERE b.id = ?`, [book.id])),
      gatheringId: gathering?.id ?? null,
    });
  }

  const bookMatch = path.match(/^\/api\/books\/([A-Za-z0-9]+)$/);
  if (bookMatch) {
    const me = await requireMember(db, request, now);
    const book = await db.first(`${BOOK_SELECT} WHERE b.id = ? AND b.club_id = ?`, [bookMatch[1], me.club_id]);
    if (!book) throw new HttpError(404, 'No such book');
    const mayEdit = me.role === 'organizer' || book.nominated_by === me.id;

    if (method === 'GET') {
      // Organizers only: Stoa has this same book, and its questions could come with it (W2-3).
      const same = me.role === 'organizer' ? samePick(book) : null;
      return json({
        book: show(book),
        ...(same
          ? { stoaPick: { id: same.id, title: same.title, authors: same.authors, questions: pickQuestions(same.id) } }
          : {}),
      });
    }

    if (method === 'PATCH') {
      if (!mayEdit) throw new HttpError(403, 'Only the person who nominated it or an organizer can change it');
      const body = await readJson(request);
      const merged = cleanBook({ ...publicBook(book), ...body });
      let status = book.status;
      if ('status' in body) {
        if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers move books on the shelf');
        if (!STATUSES.includes(body.status)) throw new ValidationError('Status must be nominated, up_next or read');
        status = body.status;
      }
      // Who nominated (or pitched) it: organizers only, for any book, past and imported ones too.
      let nominatedBy = book.nominated_by;
      if ('nominatedBy' in body) {
        if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers change who nominated a book');
        if (body.nominatedBy === null || body.nominatedBy === '') nominatedBy = null;
        else {
          const m = await db.first('SELECT id FROM members WHERE id = ? AND club_id = ?', [String(body.nominatedBy), me.club_id]);
          if (!m) throw new ValidationError('No such member');
          nominatedBy = m.id;
        }
      }
      // "Remove from our shelf" (slice 7): an organizer hides a past read, and Undo puts it back. Only a past read: a
      // nomination or the next book is removed with DELETE, as before.
      if ('hidden' in body) {
        if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers remove a book from the club’s shelf');
        if (typeof body.hidden !== 'boolean') throw new ValidationError('hidden must be true or false');
        if (status !== 'read') throw new HttpError(409, 'Only a book the club has read can be taken off its shelf');
        await db.run('UPDATE books SET hidden_at = ? WHERE id = ?', [body.hidden ? (book.hidden_at ?? now) : null, book.id]);
      } else if (status !== 'read' && book.hidden_at != null) {
        // Moved off the past reads: it is no longer hidden, so it never comes back hidden without anyone choosing that.
        await db.run('UPDATE books SET hidden_at = NULL WHERE id = ?', [book.id]);
      }
      // A new title, author or ISBN is worth a fresh look for a cover (covers.js).
      const relook = ['title', 'authors', 'isbn'].some((k) => k in body) ? 1 : 0;
      await db.run(
        'UPDATE books SET title = ?, authors = ?, year = ?, cover_url = ?, open_library_key = ?, isbn = ?, pages = ?, description = ?, pitch = ?, status = ?, nominated_by = ?, cover_checked_at = CASE WHEN ? THEN NULL ELSE cover_checked_at END WHERE id = ?',
        [
          merged.title,
          merged.authors,
          merged.year,
          merged.cover_url,
          merged.open_library_key,
          merged.isbn,
          merged.pages,
          merged.description,
          merged.pitch,
          status,
          nominatedBy,
          relook,
          book.id,
        ],
      );
      // Marked up next by hand: it joins the queue now, after whatever the club is already reading.
      if (status === 'up_next' && book.status !== 'up_next')
        await db.run(`UPDATE books SET up_next_at = ?, ${SEAL} WHERE id = ?`, [now, book.id]);
      if ('amazonLink' in body) await saveAmazonLink(db, book.id, merged.amazon_link);
      return json({ book: show(await db.first(`${BOOK_SELECT} WHERE b.id = ?`, [book.id])) });
    }

    if (method === 'DELETE') {
      if (!mayEdit) throw new HttpError(403, 'Only the person who nominated it or an organizer can remove it');
      if (book.status !== 'nominated' && me.role !== 'organizer')
        throw new HttpError(409, 'Only organizers can remove a book the club has picked');
      await forgetSubject(db, 'book', book.id);
      await db.run('DELETE FROM book_links WHERE book_id = ?', [book.id]);
      await db.run('DELETE FROM books WHERE id = ?', [book.id]);
      return json({ ok: true });
    }
  }

  if (path === '/api/votes' && method === 'GET') {
    const me = await requireMember(db, request, now);
    const rows = await db.all('SELECT * FROM votes WHERE club_id = ? ORDER BY created_at DESC LIMIT 20', [me.club_id]);
    const votes = [];
    for (const row of rows) votes.push(await voteDetail(db, await freshVote(db, row, now), me));
    return json({ votes });
  }

  if (path === '/api/votes' && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const body = await readJson(request);
    const bookIds = Array.isArray(body.bookIds) ? [...new Set(body.bookIds)] : [];
    if (bookIds.length < 2 || bookIds.length > 10) throw new ValidationError('Pick 2 to 10 books for the vote');
    const found = await db.all(
      `SELECT id FROM books WHERE club_id = ? AND status = 'nominated' AND id IN (${bookIds.map(() => '?').join(',')})`,
      [me.club_id, ...bookIds],
    );
    if (found.length !== bookIds.length) throw new ValidationError('Every book in a vote must be a current nomination');
    let closesAt = null;
    if (body.closesAt !== undefined && body.closesAt !== null) {
      closesAt = Number(body.closesAt);
      if (!Number.isFinite(closesAt) || closesAt <= now) throw new ValidationError('The vote must close in the future');
    }
    const id = randomId();
    await db.run(
      'INSERT INTO votes (id, club_id, title, book_ids, closes_at, anonymous, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        id,
        me.club_id,
        text(body.title, 'Title', { max: 120 }) || 'What should we read next?',
        JSON.stringify(bookIds),
        closesAt,
        body.anonymous ? 1 : 0,
        'open',
        now,
      ],
    );
    return json({ vote: await voteDetail(db, await db.first('SELECT * FROM votes WHERE id = ?', [id]), me) }, 201);
  }

  const voteMatch = path.match(/^\/api\/votes\/([A-Za-z0-9]+)(\/ballot|\/close)?$/);
  if (voteMatch) {
    const me = await requireMember(db, request, now);
    let vote = await db.first('SELECT * FROM votes WHERE id = ? AND club_id = ?', [voteMatch[1], me.club_id]);
    if (!vote) throw new HttpError(404, 'No such vote');
    vote = await freshVote(db, vote, now);
    const action = voteMatch[2];

    if (!action && method === 'GET') return json({ vote: await voteDetail(db, vote, me) });

    if (!action && method === 'DELETE') {
      if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers can do that');
      await db.run('DELETE FROM ballots WHERE vote_id = ?', [vote.id]);
      await db.run('DELETE FROM votes WHERE id = ?', [vote.id]);
      return json({ ok: true });
    }

    if (action === '/ballot' && method === 'PUT') {
      if (vote.status !== 'open') throw new HttpError(409, 'This vote has closed');
      const body = await readJson(request);
      const bookIds = JSON.parse(vote.book_ids);
      const ranking = Array.isArray(body.ranking) ? body.ranking : null;
      if (!ranking || !ranking.length) throw new ValidationError('Rank at least one book');
      if (new Set(ranking).size !== ranking.length || ranking.some((id) => !bookIds.includes(id)))
        throw new ValidationError('Rank each book in this vote at most once');
      await db.run(
        'INSERT INTO ballots (vote_id, member_id, ranking, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (vote_id, member_id) DO UPDATE SET ranking = excluded.ranking, updated_at = excluded.updated_at',
        [vote.id, me.id, JSON.stringify(ranking), now],
      );
      return json({ vote: await voteDetail(db, vote, me) });
    }

    if (action === '/close' && method === 'POST') {
      if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers can close a vote');
      if (vote.status === 'closed') throw new HttpError(409, 'This vote is already decided');
      const body = request.headers.get('content-type') ? await readJson(request) : {};
      vote = await closeVote(db, vote, now, body.winnerBookId);
      return json({ vote: await voteDetail(db, vote, me) });
    }
  }

  return null;
}
