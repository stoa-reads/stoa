// The club reading room (UX audit Nov 28, rows 7 and 8; Juno's mocks 6 and 7).
// Club Home becomes the room for the book the club is reading: where everyone is in it, the questions for the next
// gathering in vote order, and one spoiler-safe stream of talk.
//
//   GET   /api/room                 the current read, its next gathering's reading goal, where everyone is, your own
//                                   place and choice, and the questions for the gathering
//   PUT   /api/room/progress        { pct: 0-100 | null, share?: true | false } how far in you are. It is the same number
//                                   as your Reading now on My Shelf (the book goes there if it isn't yet). `share` is
//                                   the one-time choice whether this club sees it; it can be changed any time.
//   GET   /api/room/brief/:id       the meeting brief for a gathering: questions, where everyone is, the reveal
//   PUT   /api/room/goal            organizer or the gathering's host: { readTo: words, pct?: 0-100 | null }
//   PUT   /api/posts/:id/upvote     { on: true | false } one vote per member on a question (talk.js stores it)
//
// Privacy (Forge): everything here needs a member of this club. A member's progress shows to their club only when they
// chose to share it (members.share_progress = 1); until then they're named as not having said yet, and nothing else.
// Your own progress is always yours to see. Nothing here goes outside the club or to any model.

import { requireMember } from './club.js';
import { currentRead, publicBook } from './books.js';
import { readerIdFor, progress as cleanProgress } from './reading.js';
import { readerCopy, pctOf, myPct } from './progress.js';
import { pendingMemberSql } from './pending.js';
import { HttpError, ValidationError, readJson, text } from './validate.js';
import { randomId } from './auth.js';
import { questionsFor } from './talk.js';
import { handleReveal } from './reveal.js';

/** The gathering the room is getting ready for: the next one about the current read that hasn't ended. */
async function nextGathering(db, clubId, bookId, now) {
  if (!bookId) return null;
  return db.first(
    `SELECT * FROM gatherings WHERE club_id = ? AND book_id = ? AND cancelled_at IS NULL
       AND (status = 'proposing' OR (status = 'set' AND COALESCE(ends_at, starts_at) > ?))
     ORDER BY status = 'proposing', starts_at, created_at LIMIT 1`,
    [clubId, bookId, now],
  );
}

/** Where everyone is in a book: only members who chose to show their club are placed; your own place is yours. */
async function places(db, me, row, members) {
  const mine = await myPct(db, me, row);
  const me2 = members.find((m) => m.id === me.id);
  const where = [];
  const quiet = [];
  for (const m of members) {
    if (m.id === me.id) continue;
    // Only a member who chose to show their club is placed; anyone else is just "hasn't said yet".
    const pct = m.share_progress === 1 && m.reader_id ? pctOf(await readerCopy(db, m.reader_id, row)) : null;
    if (pct === null) quiet.push(m.name);
    else where.push({ id: m.id, name: m.name, photo: m.photo, pct });
  }
  if (mine !== null && me2?.share_progress === 1)
    where.push({ id: me.id, name: me2.name, photo: me2.photo, pct: mine, me: true });
  where.sort((a, b) => a.pct - b.pct || a.name.localeCompare(b.name));
  return { mine, me2, where, quiet };
}

const membersOf = (db, clubId) =>
  db.all(
    `SELECT id, name, photo, reader_id, share_progress FROM members
     WHERE club_id = ? AND NOT ${pendingMemberSql('id')} ORDER BY name COLLATE NOCASE`,
    [clubId],
  );

/**
 * The meeting brief: one page for whoever runs the gathering, on a phone or printed. The
 * questions in vote order, where everyone who shares is, the reading goal and the reveal's state. Only what any member
 * of the club already sees on Club Home: the gathering's own details come from GET /api/gatherings/:id.
 */
export async function brief(db, me, gatheringId, now) {
  const g = await db.first('SELECT * FROM gatherings WHERE id = ? AND club_id = ?', [gatheringId, me.club_id]);
  if (!g) throw new HttpError(404, 'No such gathering');
  const row = g.book_id ? await db.first('SELECT * FROM books WHERE id = ? AND club_id = ?', [g.book_id, me.club_id]) : null;
  const members = await membersOf(db, me.club_id);
  const out = {
    gathering: {
      id: g.id,
      readTo: g.read_to ?? null,
      readToPct: Number.isInteger(g.read_to_pct) ? g.read_to_pct : null,
    },
    book: row ? publicBook(row) : null,
    questions: await questionsFor(db, { type: 'gathering', id: g.id }, me, now),
    members: members.length,
  };
  if (row) {
    const { where, quiet } = await places(db, me, row, members);
    out.where = where.map(({ name, pct }) => ({ name, pct }));
    out.quiet = quiet;
    const voted = await db.first(
      `SELECT COUNT(*) AS n, AVG(rating_halves) AS avg FROM reviews WHERE book_id = ? AND rating_halves IS NOT NULL
         AND NOT ${pendingMemberSql('member_id')}`,
      [row.id],
    );
    const sealed = row.ratings_sealed === 1;
    // Sealed, the count only; revealed, the club average every member already sees.
    out.ratings = {
      sealed,
      open: sealed && row.reveal_started_at != null,
      voted: voted.n,
      average: sealed || !voted.n ? null : Math.round((voted.avg / 2) * 10) / 10,
    };
  }
  return out;
}

const share = (v) => (v === null || v === undefined ? null : Boolean(v));

/** The room for one member: everything the client draws, with nobody's unshared progress in it. */
export async function room(db, me, now) {
  const currentId = await currentRead(db, me.club_id, now);
  if (!currentId) return { book: null };
  const row = await db.first('SELECT * FROM books WHERE id = ? AND club_id = ?', [currentId, me.club_id]);
  if (!row) return { book: null };
  const gathering = await nextGathering(db, me.club_id, row.id, now);
  const members = await membersOf(db, me.club_id);
  const { mine, me2, where, quiet } = await places(db, me, row, members);
  const on = gathering ? { type: 'gathering', id: gathering.id } : { type: 'book', id: row.id };
  return {
    book: publicBook(row),
    gathering: gathering
      ? {
          id: gathering.id,
          title: gathering.title,
          startsAt: gathering.starts_at ?? null,
          readTo: gathering.read_to ?? null,
          readToPct: Number.isInteger(gathering.read_to_pct) ? gathering.read_to_pct : null,
          canSetGoal: me.role === 'organizer' || gathering.host_member_id === me.id,
        }
      : null,
    me: { pct: mine, share: share(me2?.share_progress) },
    where,
    quiet,
    questionsOn: `${on.type}:${on.id}`,
    questions: await questionsFor(db, on, me, now),
  };
}

export async function handleRoom(request, db, { json, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  if (!path.startsWith('/api/room')) return null;
  const now = clock();
  const live = await handleReveal(request, db, path, now, json);
  if (live) return live;
  const me = await requireMember(db, request, now);
  const fresh = { 'cache-control': 'private, no-store', vary: 'Cookie' };

  if (path === '/api/room' && method === 'GET') return json(await room(db, me, now), 200, fresh);

  const briefFor = path.match(/^\/api\/room\/brief\/([A-Za-z0-9]+)$/);
  if (briefFor && method === 'GET') return json(await brief(db, me, briefFor[1], now), 200, fresh);

  if (path === '/api/room/progress' && method === 'PUT') {
    const body = await readJson(request);
    const currentId = await currentRead(db, me.club_id, now);
    const book = currentId ? await db.first('SELECT * FROM books WHERE id = ? AND club_id = ?', [currentId, me.club_id]) : null;
    if (!book) throw new HttpError(409, 'The club isn’t reading a book right now');
    if ('share' in body) {
      if (typeof body.share !== 'boolean') throw new ValidationError('Say whether your club sees how far you are');
      await db.run('UPDATE members SET share_progress = ? WHERE id = ?', [body.share ? 1 : 0, me.id]);
    }
    if ('pct' in body) {
      const pct = cleanProgress(body.pct);
      const readerId = await readerIdFor(db, me);
      const copy = await readerCopy(db, readerId, book);
      if (copy) {
        // A book you've finished stays Read (its date stays in your log); anything else with a place in it is Reading now.
        const shelf = copy.shelf === 'read' || pct === null ? copy.shelf : 'reading';
        await db.run(
          `UPDATE reader_books SET progress = ?, shelf = ?, started_at = CASE WHEN shelf != 'reading' AND ? = 'reading' THEN ?
             ELSE started_at END, position = CASE WHEN ? = 'want' THEN position END, updated_at = ? WHERE id = ?`,
          [pct, shelf, shelf, now, shelf, now, copy.id],
        );
      } else if (pct !== null) {
        await db.run(
          `INSERT INTO reader_books (id, reader_id, title, authors, year, cover_url, open_library_key, isbn, pages, shelf,
             progress, started_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reading', ?, ?, ?, ?)`,
          [
            randomId(),
            readerId,
            book.title,
            book.authors,
            book.year,
            book.cover_url,
            book.open_library_key,
            book.isbn,
            book.pages,
            pct,
            now,
            now,
            now,
          ],
        );
      }
    }
    return json(await room(db, me, now), 200, fresh);
  }

  if (path === '/api/room/goal' && method === 'PUT') {
    const body = await readJson(request);
    const currentId = await currentRead(db, me.club_id, now);
    const g = await nextGathering(db, me.club_id, currentId, now);
    if (!g) throw new HttpError(409, 'Plan a gathering for this book first');
    if (me.role !== 'organizer' && g.host_member_id !== me.id)
      throw new HttpError(403, 'Only organizers and the host set the reading goal');
    const readTo = text(body.readTo, 'Reading goal', { max: 120 });
    const pct = 'pct' in body ? cleanProgress(body.pct) : null;
    await db.run('UPDATE gatherings SET read_to = ?, read_to_pct = ? WHERE id = ?', [readTo, pct, g.id]);
    return json(await room(db, me, now), 200, fresh);
  }

  return null;
}
