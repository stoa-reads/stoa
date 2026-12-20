// The live reveal (the owner 16:15Z Nov 29: "when a new book is finished ... reveal it and have members vote and reveal
// their vote live to the group"). It runs on the club ratings that already exist: a book's ratings are sealed while the
// club reads it (books.js SEAL), and the reveal (talk.js POST /api/books/:id/reveal) opens them. This adds the moment
// in between, on Club Home: an organizer opens the reveal, everyone sees who has voted (never what) as votes come in,
// and when the organizer reveals, every screen turns the votes over in the same order at the same time, lowest first,
// then the club average and the book's place in the club ranking.
//
//   GET    /api/room/reveal          the club's reveal: the one being voted on, or one revealed in the last day
//                                    (to replay), or the books an organizer could open one for
//   POST   /api/room/reveal          organizer: { bookId } open the reveal for a sealed book
//   DELETE /api/room/reveal          organizer: close it again before the reveal (the ratings stay sealed)
//   PUT    /api/room/reveal/vote     { rating: 1-5 | null } your vote on the open reveal's book; your words stay
//   POST   /api/room/reveal/open     organizer: reveal the votes to everyone, now
//
// Privacy: members of this club only. Until the reveal nobody, organizers included, gets anyone else's vote: only
// who has voted. After it, the votes are the club ratings every member already sees once a book is revealed. Live
// is polling (the client asks every few seconds while a reveal is open): no new service, nothing outside the club.

import { requireMember, requireOrganizer } from './club.js';
import { publicBook, isSealed } from './books.js';
import { pendingMemberSql } from './pending.js';
import { HttpError, ValidationError, readJson } from './validate.js';
import { randomId } from './auth.js';
import { average, ratingHalves } from './talk.js';

/** How long after the reveal Club Home keeps it, so someone who missed the moment can still watch it. */
export const REPLAY_MS = 24 * 3600e3;
/** The gap between two votes turning over, in milliseconds. The client uses the same number. */
export const FLIP_MS = 1400;

/** The reveal Club Home shows: one being voted on, else the latest revealed within REPLAY_MS. */
async function liveBook(db, clubId, now) {
  return db.first(
    `SELECT * FROM books WHERE club_id = ? AND reveal_started_at IS NOT NULL AND hidden_at IS NULL
       AND (ratings_sealed = 1 OR ratings_revealed_at > ?)
     ORDER BY ratings_sealed = 1 DESC, COALESCE(ratings_revealed_at, reveal_started_at) DESC LIMIT 1`,
    [clubId, now - REPLAY_MS],
  );
}

/** Books an organizer could open a reveal for: sealed, and finished (or being met about now). */
async function candidates(db, clubId, now) {
  return db.all(
    `SELECT * FROM books b WHERE b.club_id = ? AND b.ratings_sealed = 1 AND b.hidden_at IS NULL AND (b.status = 'read'
       OR (b.status = 'up_next' AND EXISTS (SELECT 1 FROM gatherings g WHERE g.book_id = b.id AND g.cancelled_at IS NULL
         AND g.status = 'set' AND g.starts_at <= ?)))
     ORDER BY b.status = 'up_next' DESC, b.up_next_at DESC LIMIT 3`,
    [clubId, now],
  );
}

export async function revealState(db, me, now) {
  const book = await liveBook(db, me.club_id, now);
  if (!book) {
    const can = me.role === 'organizer' ? await candidates(db, me.club_id, now) : [];
    return { reveal: null, canStart: can.map((b) => publicBook(b)), now };
  }
  const members = await db.all(
    `SELECT id, name, photo FROM members WHERE club_id = ? AND NOT ${pendingMemberSql('id')} ORDER BY name COLLATE NOCASE`,
    [me.club_id],
  );
  const rows = await db.all(
    `SELECT r.member_id, r.rating_halves FROM reviews r WHERE r.book_id = ? AND r.rating_halves IS NOT NULL
       AND NOT ${pendingMemberSql('r.member_id')}`,
    [book.id],
  );
  const halves = new Map(rows.map((r) => [r.member_id, r.rating_halves]));
  const sealed = isSealed(book);
  const person = (m) => ({ id: m.id, name: m.name, photo: m.photo });
  const voted = members.filter((m) => halves.has(m.id));
  const reveal = {
    book: publicBook(book),
    phase: sealed ? 'voting' : 'revealed',
    startedAt: book.reveal_started_at,
    revealedAt: sealed ? null : book.ratings_revealed_at,
    // Who has voted, never what (until the reveal).
    voted: voted.map(person),
    waiting: members.filter((m) => !halves.has(m.id)).map(person),
    mine: halves.has(me.id) ? halves.get(me.id) / 2 : null,
    canReveal: me.role === 'organizer' && sealed,
  };
  if (!sealed) {
    // The order every screen turns them over in: lowest first, so the best comes last; ties by name.
    reveal.votes = voted
      .map((m) => ({ member: person(m), rating: halves.get(m.id) / 2 }))
      .sort((a, b) => a.rating - b.rating || a.member.name.localeCompare(b.member.name));
    reveal.average = average(rows.map((r) => r.rating_halves));
    reveal.flipMs = FLIP_MS;
    // Whether anyone has put it in their ranking yet: a just-finished book has no place worth showing until they do.
    const lists = await db.all('SELECT ranking FROM book_rankings WHERE club_id = ?', [me.club_id]);
    reveal.inRankings = lists.filter((l) => JSON.parse(l.ranking || '[]').includes(book.id)).length;
    // The gathering it was revealed at, for "Open the wrap-up" (wrap.js): the latest about this book that has started.
    const g = await db.first(
      `SELECT id FROM gatherings WHERE club_id = ? AND book_id = ? AND cancelled_at IS NULL AND starts_at <= ?
       ORDER BY starts_at DESC LIMIT 1`,
      [me.club_id, book.id, now + 3600e3],
    );
    reveal.gatheringId = g?.id ?? null;
  }
  return { reveal, canStart: [], now };
}

export async function handleReveal(request, db, path, now, json) {
  if (!path.startsWith('/api/room/reveal')) return null;
  const method = request.method;
  const fresh = { 'cache-control': 'private, no-store', vary: 'Cookie' };

  if (path === '/api/room/reveal' && method === 'GET') {
    const me = await requireMember(db, request, now);
    return json(await revealState(db, me, now), 200, fresh);
  }

  if (path === '/api/room/reveal' && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const body = await readJson(request);
    const book = await db.first('SELECT * FROM books WHERE id = ? AND club_id = ? AND hidden_at IS NULL', [
      String(body.bookId || ''),
      me.club_id,
    ]);
    if (!book) throw new HttpError(404, 'No such book');
    if (!isSealed(book)) throw new HttpError(409, 'This book’s ratings are already showing');
    const open = await liveBook(db, me.club_id, now);
    if (open && isSealed(open) && open.id !== book.id) throw new HttpError(409, `The reveal for ${open.title} is still open`);
    await db.run('UPDATE books SET reveal_started_at = COALESCE(reveal_started_at, ?) WHERE id = ?', [now, book.id]);
    return json(await revealState(db, me, now), 200, fresh);
  }

  if (path === '/api/room/reveal' && method === 'DELETE') {
    const me = await requireOrganizer(db, request, now);
    await db.run(
      'UPDATE books SET reveal_started_at = NULL WHERE club_id = ? AND ratings_sealed = 1 AND reveal_started_at IS NOT NULL',
      [me.club_id],
    );
    return json(await revealState(db, me, now), 200, fresh);
  }

  if (path === '/api/room/reveal/vote' && method === 'PUT') {
    const me = await requireMember(db, request, now);
    const body = await readJson(request);
    const book = await liveBook(db, me.club_id, now);
    if (!book || !isSealed(book)) throw new HttpError(409, 'There’s no reveal to vote in right now');
    if (body.rating !== null && (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5))
      throw new ValidationError('Vote from 1 to 5 laurels');
    const halves = ratingHalves(body.rating);
    const existing = await db.first('SELECT id, body FROM reviews WHERE book_id = ? AND member_id = ?', [book.id, me.id]);
    if (existing) {
      // Your words stay; with no words and no vote, there's nothing left to keep.
      if (halves === null && !existing.body) await db.run('DELETE FROM reviews WHERE id = ?', [existing.id]);
      else await db.run('UPDATE reviews SET rating_halves = ?, updated_at = ? WHERE id = ?', [halves, now, existing.id]);
    } else if (halves !== null) {
      await db.run(
        'INSERT INTO reviews (id, book_id, member_id, rating_halves, body, has_spoilers, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, 0, ?, ?)',
        [randomId(), book.id, me.id, halves, now, now],
      );
    }
    return json(await revealState(db, me, now), 200, fresh);
  }

  if (path === '/api/room/reveal/open' && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const book = await liveBook(db, me.club_id, now);
    if (!book || !isSealed(book)) throw new HttpError(409, 'There’s no reveal waiting');
    await db.run('UPDATE books SET ratings_sealed = 0, ratings_revealed_at = ? WHERE id = ?', [now, book.id]);
    return json(await revealState(db, me, now), 200, fresh);
  }

  return null;
}
