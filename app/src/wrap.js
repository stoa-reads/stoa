// The wrap-up (the owner 15:33Z Dec 20: "show ratings live during the meeting to show how people rated the book, and
// publish that live, including quotes and comments"). One page per gathering about a book, /gatherings/:id?wrap,
// built on what the club already has: the club ratings (sealed until the reveal, books.js SEAL, reveal.js), each
// member's words on the book (their club review) and quotes from it (posts of kind 'quote'). Members add a line and a
// quote during the meeting; the page asks every few seconds, so every screen at the table shows them as they come in.
// Whoever runs the gathering (organizers and its host) can leave a line out and publishes the wrap-up to the club.
//
//   GET  /api/wrap/:gatheringId            the wrap-up: ratings (sealed: counts only), lines, quotes, your own
//   PUT  /api/wrap/:gatheringId/take       { body } your one line on the book (your club review's words; your laurels stay)
//   PUT  /api/wrap/:gatheringId/out        runner: { id, out: true | false } leave a line or quote out, or put it back
//   POST /api/wrap/:gatheringId/publish    runner: { on: true | false } publish it to the club, or take it back down
//   Quotes are added with POST /api/posts { on: 'gathering:<id>', kind: 'quote', body, page } (talk.js).
//
// Privacy: members of this club only; nothing here leaves the club or goes to any model. While a book is sealed nobody,
// runners included, gets anyone else's rating, the average or the spread: only how many have voted, and their own.
// Members who haven't signed in yet (pending) are never listed. A left-out line is gone for members; runners see it dimmed.

import { requireMember } from './club.js';
import { publicBook, isSealed } from './books.js';
import { pendingMemberSql } from './pending.js';
import { myPct } from './progress.js';
import { HttpError, ValidationError, readJson, text } from './validate.js';
import { randomId } from './auth.js';
import { average } from './talk.js';

/** The longest line on the book the wrap-up takes. A longer review from the book page shows in full. */
export const TAKE_MAX = 280;

const takeKey = (memberId) => `take:${memberId}`;
const outList = (g) => {
  try {
    const v = JSON.parse(g.wrap_out || '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};
const canRun = (me, g) => me.role === 'organizer' || g.host_member_id === me.id;
const person = (r) => ({ id: r.member_id, name: r.name, photo: r.photo ?? null });

async function gatheringFor(db, me, id) {
  const g = await db.first('SELECT * FROM gatherings WHERE id = ? AND club_id = ?', [id, me.club_id]);
  if (!g) throw new HttpError(404, 'No such gathering');
  if (!g.book_id) throw new HttpError(409, 'This gathering isn’t about a book');
  const book = await db.first('SELECT * FROM books WHERE id = ? AND club_id = ?', [g.book_id, me.club_id]);
  if (!book) throw new HttpError(409, 'This gathering isn’t about a book');
  return { g, book };
}

export async function wrapUp(db, me, gatheringId, now) {
  const { g, book } = await gatheringFor(db, me, gatheringId);
  const runner = canRun(me, g);
  const out = new Set(outList(g));
  const sealed = isSealed(book);
  const members = await db.first(`SELECT COUNT(*) AS n FROM members WHERE club_id = ? AND NOT ${pendingMemberSql('id')}`, [
    me.club_id,
  ]);
  const reviews = await db.all(
    `SELECT r.member_id, r.rating_halves, r.body, r.created_at, m.name, m.photo FROM reviews r
       JOIN members m ON m.id = r.member_id AND m.club_id = ?
     WHERE r.book_id = ? AND NOT ${pendingMemberSql('r.member_id')}`,
    [me.club_id, book.id],
  );
  const rated = reviews.filter((r) => r.rating_halves !== null);
  const mineRow = reviews.find((r) => r.member_id === me.id);

  const ratings = {
    sealed,
    open: sealed && book.reveal_started_at != null,
    voted: rated.length,
    members: members.n,
    mine: mineRow?.rating_halves ? mineRow.rating_halves / 2 : null,
  };
  if (!sealed) {
    ratings.revealedAt = book.ratings_revealed_at ?? null;
    ratings.average = average(rated.map((r) => r.rating_halves));
    // How many gave each whole number of laurels (a half rounds up: 3.5 counts with the 4s), 5 first.
    ratings.spread = [5, 4, 3, 2, 1].map((n) => ({
      laurels: n,
      count: rated.filter((r) => Math.ceil(r.rating_halves / 2) === n).length,
    }));
  }

  // Each member's line: their laurels once revealed (yours always) and their words. Revealed, highest first, ties by
  // name (the ratings no longer change); sealed, in the order they came in, so a poll only ever adds at the end.
  const lines = reviews
    .filter((r) => r.rating_halves !== null || r.body)
    .filter((r) => runner || r.member_id === me.id || !out.has(takeKey(r.member_id)))
    .map((r) => ({
      id: takeKey(r.member_id),
      member: person(r),
      rating: !sealed || r.member_id === me.id ? (r.rating_halves ? r.rating_halves / 2 : null) : null,
      body: r.body || null,
      mine: r.member_id === me.id,
      ...(runner ? { out: out.has(takeKey(r.member_id)) } : {}),
      at: r.created_at,
    }))
    .sort((a, b) =>
      sealed
        ? a.at - b.at || a.member.name.localeCompare(b.member.name)
        : (b.rating ?? 0) - (a.rating ?? 0) || a.member.name.localeCompare(b.member.name),
    )
    // eslint-disable-next-line no-unused-vars
    .map(({ at, ...l }) => l);
  // Before the reveal, a line with no words would only say who voted: the count above already does.
  const shownLines = sealed ? lines.filter((l) => l.body) : lines;

  const quotes = await db.all(
    `SELECT p.id, p.member_id, p.body, p.page, p.created_at, m.name, m.photo FROM posts p
       JOIN members m ON m.id = p.member_id AND m.club_id = p.club_id
     WHERE p.club_id = ? AND p.kind = 'quote' AND p.parent_id IS NULL AND NOT ${pendingMemberSql('p.member_id')}
       AND ((p.subject_type = 'gathering' AND p.subject_id = ?) OR (p.subject_type = 'book' AND p.subject_id = ?))
     ORDER BY p.created_at`,
    [me.club_id, g.id, book.id],
  );

  return {
    gathering: {
      id: g.id,
      title: g.title ?? null,
      startsAt: g.starts_at ?? null,
      endsAt: g.ends_at ?? null,
      place: g.place ?? null,
      status: g.status,
      publishedAt: g.wrap_published_at ?? null,
    },
    book: publicBook(book),
    canRun: runner,
    me: { pct: await myPct(db, me, book), take: mineRow?.body ?? null },
    ratings,
    lines: shownLines,
    quotes: quotes
      .filter((q) => runner || q.member_id === me.id || !out.has(q.id))
      .map((q) => ({
        id: q.id,
        member: person(q),
        body: q.body,
        page: q.page ?? null,
        mine: q.member_id === me.id,
        ...(runner ? { out: out.has(q.id) } : {}),
      })),
    takeMax: TAKE_MAX,
    now,
  };
}

export async function handleWrap(request, db, { json, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const m = path.match(/^\/api\/wrap\/([A-Za-z0-9]+)(?:\/(take|out|publish))?$/);
  if (!m) return null;
  const now = clock();
  const method = request.method;
  const me = await requireMember(db, request, now);
  const fresh = { 'cache-control': 'private, no-store', vary: 'Cookie' };
  const [, id, action] = m;

  if (!action && method === 'GET') return json(await wrapUp(db, me, id, now), 200, fresh);

  if (action === 'take' && method === 'PUT') {
    const { book } = await gatheringFor(db, me, id);
    const body = await readJson(request);
    const words = text(body.body, 'Your line', { max: TAKE_MAX });
    const existing = await db.first('SELECT id, rating_halves FROM reviews WHERE book_id = ? AND member_id = ?', [
      book.id,
      me.id,
    ]);
    if (existing) {
      // Your laurels stay; with no laurels and no words there's nothing left to keep.
      if (!words && existing.rating_halves === null) await db.run('DELETE FROM reviews WHERE id = ?', [existing.id]);
      else await db.run('UPDATE reviews SET body = ?, updated_at = ? WHERE id = ?', [words, now, existing.id]);
    } else if (words) {
      await db.run(
        'INSERT INTO reviews (id, book_id, member_id, rating_halves, body, has_spoilers, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, 0, ?, ?)',
        [randomId(), book.id, me.id, words, now, now],
      );
    }
    return json(await wrapUp(db, me, id, now), 200, fresh);
  }

  if ((action === 'out' && method === 'PUT') || (action === 'publish' && method === 'POST')) {
    const { g, book } = await gatheringFor(db, me, id);
    if (!canRun(me, g)) throw new HttpError(403, 'Only organizers and the host run the wrap-up');
    const body = await readJson(request);
    if (typeof (action === 'out' ? body.out : body.on) !== 'boolean') throw new ValidationError('Say yes or no');
    if (action === 'publish') {
      await db.run('UPDATE gatherings SET wrap_published_at = ? WHERE id = ?', [
        body.on ? (g.wrap_published_at ?? now) : null,
        g.id,
      ]);
    } else {
      const key = String(body.id || '');
      // Only a line or quote that belongs to this wrap-up can be left out.
      const known = key.startsWith('take:')
        ? await db.first('SELECT 1 AS ok FROM reviews WHERE book_id = ? AND member_id = ?', [book.id, key.slice(5)])
        : await db.first(
            `SELECT 1 AS ok FROM posts WHERE id = ? AND club_id = ? AND kind = 'quote'
               AND ((subject_type = 'gathering' AND subject_id = ?) OR (subject_type = 'book' AND subject_id = ?))`,
            [key, me.club_id, g.id, book.id],
          );
      if (!known) throw new HttpError(404, 'That isn’t in this wrap-up');
      const list = new Set(outList(g));
      if (body.out) list.add(key);
      else list.delete(key);
      await db.run('UPDATE gatherings SET wrap_out = ? WHERE id = ?', [JSON.stringify([...list]), g.id]);
    }
    return json(await wrapUp(db, me, id, now), 200, fresh);
  }

  return null;
}
