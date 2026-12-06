// The club in a member's own Stoa (PROPOSAL-CLUBS-CONNECTED P1 #2; SPEC-MY-SHELF-AND-CLUBS §3a, §3b, §3e). Routes for
// Discover and a book page, which act on any of the caller's own memberships without switching the club they have open.
//
//   GET    /api/me/clubs-reading           signed in: per membership, what the club is reading, its next gathering,
//                                          an open vote, and an open own-pick round with the caller's own "picked"
//   POST   /api/me/suggest                 { memberId, pickId | book } nominates the book on that club's shelf
//   DELETE /api/me/suggest/:bookId         { memberId } Undo: the caller's own nomination, still nominated, in no vote
//   GET    /api/me/suggest/where?title=…   which of the caller's own clubs already have that title up for a pick, as
//                                          { memberIds }: what a 409 from POST would say, asked before the tap (Juno)
//   PUT    /api/me/rounds/pick             { memberId, pickId | book } "Make this my pick for {club}"
//
// `memberId` must be one of the caller's own memberships (yourClubs: same reader, never matched by email). Anything
// else is a 404, so other people's membership ids can't be probed. Nothing here says anything about another member:
// no names, picks or counts. Suggestions are member data inside the club only; they never feed ranking or counts
// (Rhea, §3c). Nothing is posted, emailed, logged with a body, or sent to a model.

import { requireAccount } from './club.js';
import { inClub, yourClubs } from './accounts.js';
import { BOOK_SELECT, currentRead, nominate, TITLE_IS, titleKey } from './books.js';
import { openRound, putPick, roundView, ROUND_WRITES } from './rounds.js';
import { pickById } from './picks.js';
import { forgetSubject } from './talk.js';
import { pickCoverPath, pickCovers } from './covers.js';
import { HOUR, hit } from './limits.js';
import { HttpError, ValidationError, readJson } from './validate.js';

const PRIVATE = { 'cache-control': 'private, no-store', vary: 'Cookie' };

/** Suggestions per account per hour, across all its clubs. */
export const SUGGEST_WRITES = 30;

/** The caller's membership with this id, as its full row, or a 404. */
async function ownMembership(db, me, memberId, now) {
  if (typeof memberId !== 'string' || !memberId) throw new ValidationError('Choose one of your clubs');
  const mine = (await yourClubs(db, me, now)).find((c) => c.memberId === memberId);
  const row = mine ? await db.first('SELECT * FROM members WHERE id = ? AND club_id = ?', [mine.memberId, mine.clubId]) : null;
  if (!row || row.invited_at != null) throw new HttpError(404, 'That club isn’t one of yours');
  const club = await db.first('SELECT id, name, pick_mode FROM clubs WHERE id = ?', [row.club_id]);
  return { member: row, club };
}

/** One of Stoa's picks as a club book to nominate, or the book sent, unchanged for nominate() to check. */
const bookBody = (body) => {
  if (body.pickId !== undefined && body.pickId !== null) return { pickId: body.pickId };
  if (!body.book || typeof body.book !== 'object' || Array.isArray(body.book)) throw new ValidationError('Choose a book');
  const { title, authors, isbn, coverUrl, openLibraryKey } = body.book;
  return { title, authors, isbn, coverUrl, openLibraryKey };
};

const ROUTES = [
  ['reading', /^\/api\/me\/clubs-reading$/],
  ['suggest', /^\/api\/me\/suggest$/],
  ['where', /^\/api\/me\/suggest\/where$/],
  ['unsuggest', /^\/api\/me\/suggest\/([A-Za-z0-9]+)$/],
  ['pick', /^\/api\/me\/rounds\/pick$/],
];

export async function handleMyClubs(request, db, { json, now: clock = Date.now }) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  let name = null;
  let id = null;
  for (const [n, re] of ROUTES) {
    const m = path.match(re);
    if (m) {
      name = n;
      id = m[1] ?? null;
      break;
    }
  }
  if (!name) return null;
  const now = clock();
  const method = request.method;
  const me = await requireAccount(db, request, now);

  if (name === 'reading') {
    if (method !== 'GET') throw new HttpError(405, 'Use GET');
    return json({ clubs: inClub(me) ? await clubsReading(db, me, now) : [] }, 200, PRIVATE);
  }

  if (name === 'suggest') {
    if (method !== 'POST') throw new HttpError(405, 'Use POST');
    const body = await readJson(request);
    const { member, club } = await ownMembership(db, me, body.memberId, now);
    await hit(db, [{ key: `suggest:${me.reader_id || me.id}`, max: SUGGEST_WRITES, windowMs: HOUR }], now);
    try {
      const { id: bookId, created } = await nominate(db, member, bookBody(body), now);
      if (!created) throw new HttpError(409, 'That book is already on the shelf.');
      // "Suggested" in every club, organiser-picks included (proposal item 5 retires "Pitch").
      return json({ bookId, club: club.name, verb: 'suggested' }, 201, PRIVATE);
    } catch (e) {
      // Named, so a reader in several clubs reads "Already on {club}'s shelf" (Iris).
      if (e instanceof HttpError && e.status === 409) return json({ error: e.message, club: club.name }, 409, PRIVATE);
      throw e;
    }
  }

  if (name === 'where') {
    if (method !== 'GET') throw new HttpError(405, 'Use GET');
    const title = new URL(request.url).searchParams.get('title') || '';
    if (!title.trim() || title.length > 200) throw new ValidationError('Give a title');
    const memberIds = [];
    for (const c of await yourClubs(db, me, now)) {
      // The same match nominate() makes, by title among the books not yet read, so the list never disagrees with a 409.
      const on = await db.first(`SELECT 1 AS x FROM books WHERE club_id = ? AND ${TITLE_IS} AND status != 'read' LIMIT 1`, [
        c.clubId,
        titleKey(title),
      ]);
      if (on) memberIds.push(c.memberId);
    }
    return json({ memberIds }, 200, PRIVATE);
  }

  if (name === 'unsuggest') {
    if (method !== 'DELETE') throw new HttpError(405, 'Use DELETE');
    const body = await readJson(request).catch(() => ({}));
    const { member } = await ownMembership(db, me, body.memberId, now);
    const book = await db.first('SELECT id, status, nominated_by FROM books WHERE id = ? AND club_id = ?', [id, member.club_id]);
    if (!book || book.nominated_by !== member.id) throw new HttpError(404, 'That suggestion isn’t here');
    // On any vote's ballot, open or closed: the club has seen it, so it's no longer only the caller's to take back.
    const inVote = await db.first(`SELECT 1 AS x FROM votes WHERE club_id = ? AND book_ids LIKE '%"' || ? || '"%' LIMIT 1`, [
      member.club_id,
      book.id,
    ]);
    if (book.status !== 'nominated' || inVote) throw new HttpError(409, 'The club has already taken this one up');
    await forgetSubject(db, 'book', book.id);
    await db.run('DELETE FROM book_links WHERE book_id = ?', [book.id]);
    await db.run("DELETE FROM books WHERE id = ? AND club_id = ? AND nominated_by = ? AND status = 'nominated'", [
      book.id,
      member.club_id,
      member.id,
    ]);
    return json({ ok: true }, 200, PRIVATE);
  }

  // name === 'pick'
  if (method !== 'PUT') throw new HttpError(405, 'Use PUT');
  const body = await readJson(request);
  const { member } = await ownMembership(db, me, body.memberId, now);
  const open = await openRound(db, member.club_id, now);
  if (!open) throw new HttpError(409, 'That club has no round open now');
  await hit(db, [{ key: `round-writes:${member.id}`, max: ROUND_WRITES, windowMs: HOUR }], now);
  const book =
    body.pickId !== undefined && body.pickId !== null
      ? { workId: typeof body.pickId === 'string' ? body.pickId : null }
      : body.book && typeof body.book === 'object' && !Array.isArray(body.book)
        ? { title: body.book.title, authors: body.book.authors, cover: body.book.cover }
        : null;
  await putPick(db, member, open.round, { book }, now);
  return json({ round: await roundView(db, member, open, now) }, 200, PRIVATE);
}

/**
 * §3b: per membership, the club's current book (or that it's choosing), its next set gathering, an open vote, and an
 * open own-pick round with only the caller's own "picked". Nothing about any other member.
 */
async function clubsReading(db, me, now) {
  const clubs = await yourClubs(db, me, now);
  const covers = await pickCovers(db);
  const out = [];
  for (const c of clubs) {
    const currentId = await currentRead(db, c.clubId, now);
    const book = currentId ? await db.first(`${BOOK_SELECT} WHERE b.id = ? AND b.club_id = ?`, [currentId, c.clubId]) : null;
    const vote = await db.first(
      "SELECT id FROM votes WHERE club_id = ? AND status != 'closed' ORDER BY created_at DESC LIMIT 1",
      [c.clubId],
    );
    const open = await openRound(db, c.clubId, now);
    let round = null;
    if (open) {
      const own = await db.first('SELECT skipped FROM round_picks WHERE round_id = ? AND member_id = ?', [
        open.round.id,
        c.memberId,
      ]);
      round = { id: open.round.id, theme: open.round.theme, picked: Boolean(own) };
    }
    out.push({
      memberId: c.memberId,
      clubId: c.clubId,
      club: c.club,
      // S3: the club's photo or logo where its organizer set one (its own public path), for My Shelf's row.
      image: c.image ?? null,
      reading: book
        ? {
            title: book.title,
            authors: book.authors ? JSON.parse(book.authors) : [],
            cover: book.pick_id && pickById.has(book.pick_id) ? pickCoverPath(book.pick_id, covers) : book.cover_url || null,
          }
        : null,
      choosing: !book,
      voteId: vote?.id ?? null,
      next: c.nextId ? { id: c.nextId, startsAt: c.next } : null,
      round,
    });
  }
  return out;
}

/**
 * What sells a club to someone it invites (Juno's audit C2): the book it is reading, with its cover, and the date of its
 * next set gathering in the club's own time zone. Never a place, a member, a vote or anything else about the club.
 */
export async function clubShowcase(db, clubId, now) {
  const currentId = await currentRead(db, clubId, now);
  const book = currentId ? await db.first(`${BOOK_SELECT} WHERE b.id = ? AND b.club_id = ?`, [currentId, clubId]) : null;
  const next = await db.first(
    `SELECT g.starts_at, c.timezone FROM gatherings g JOIN clubs c ON c.id = g.club_id
     WHERE g.club_id = ? AND g.status = 'set' AND g.cancelled_at IS NULL AND g.starts_at > ? ORDER BY g.starts_at LIMIT 1`,
    [clubId, now],
  );
  const covers = book?.pick_id && pickById.has(book.pick_id) ? await pickCovers(db) : null;
  return {
    reading: book
      ? {
          title: book.title,
          authors: book.authors ? JSON.parse(book.authors) : [],
          cover: covers ? pickCoverPath(book.pick_id, covers) : book.cover_url || null,
        }
      : null,
    next: next ? { startsAt: next.starts_at, timezone: next.timezone || 'UTC' } : null,
  };
}
