// Milestone 4: reviews and talk. Everything here is private to the club.
//   GET    /api/books/:id/reviews        the club's average, every member's take, and yours
//   PUT    /api/books/:id/review         { rating: 0.5..5 in halves, or null, body?, hasSpoilers? }
//   DELETE /api/books/:id/review         remove your review
//   DELETE /api/reviews/:id              organizer: remove someone's review
//   POST   /api/books/:id/reveal         organizer: reveal a sealed book's ratings and its place in the ranking
//   While a book is sealed (books.js SEAL), nobody, organizers included, gets anyone else's rating of it or its
//   average: only how many have rated and their own. Words still show; stars wait for the reveal.
//   GET    /api/wall                     the Painted Wall: books read, newest first, with averages, notes and Amazon links
//   GET    /api/notes?on=book:<id>|gathering:<id>
//                                        notes on the wall: ideas and answers to the gathering's questions,
//                                        often from members who can't be there. A book's wall gathers the
//                                        notes from every gathering about it.
//   GET    /api/posts?on=club|book:<id>|gathering:<id>[&with=club]
//                                        a thread: posts, one level of replies, reactions. On a book, each post says
//                                        where its writer was (atPct, only when they share their progress with the
//                                        club) and whether it's from further in than you (ahead), for the room's fold.
//                                        with=club folds the club's own talk into a book's stream (Club Home, C1).
//   POST   /api/posts                    { on, body, kind?: comment|quote|announcement|note, page?, prompt?, parentId?, bookId? }
//   PATCH  /api/posts/:id                the author edits { body, page }; organizers { pinned }; organizers
//                                        and the gathering's host mark a note { raised } at the table
//   DELETE /api/posts/:id                the author or an organizer; replies go with it
//   PUT    /api/posts/:id/reactions      { emoji, on: true|false }
//   PUT    /api/posts/:id/upvote         a question for the gathering: { on: true | false }, one vote each (room.js)
//   PUT    /api/posts/:id/vote           a quick poll: { choice: option index, or null to take it back }
//                                        Polls are posts { kind: 'poll', body: question, options: [2..6], closesAt? }.
//                                        Counts show once you've answered, or once the poll closes.

import { pendingMemberIds, pendingMemberSql } from './pending.js';
import { randomId } from './auth.js';
import { requireMember, requireOrganizer } from './club.js';
import { publicBook, isSealed } from './books.js';
import { HttpError, ValidationError, readJson, text } from './validate.js';
import { myPct } from './progress.js';

export const REACTIONS = ['👍', '❤️', '😂', '🤔', '📚'];
const KINDS = ['comment', 'quote', 'announcement', 'note', 'poll', 'question'];
// A question for the gathering (the reading room): short, on a book or a gathering, voted up with one tap. Its votes
// are reactions under their own key, which the reaction bar never shows.
const VOTE = 'vote';
const QUESTION_MAX = 300;
const POLL_MAX_DAYS = 60;
const DAY = 24 * 60 * 60 * 1000;

/** A poll's options and close time from a request: 2 to 6 different options, closing in the future. */
function cleanPoll(body, now) {
  const raw = Array.isArray(body.options) ? body.options : [];
  const options = raw.map((o, i) => text(o, `Option ${i + 1}`, { max: 100 })).filter(Boolean);
  if (options.length < 2) throw new ValidationError('A poll needs at least two options');
  if (options.length > 6) throw new ValidationError('A poll can have up to six options');
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length)
    throw new ValidationError('Each option needs to be different');
  let closesAt = null;
  if (body.closesAt !== undefined && body.closesAt !== null && body.closesAt !== '') {
    closesAt = Number(body.closesAt);
    if (!Number.isFinite(closesAt) || closesAt <= now) throw new ValidationError('A poll closes some time after now');
    if (closesAt > now + POLL_MAX_DAYS * DAY) throw new ValidationError(`A poll can stay open for up to ${POLL_MAX_DAYS} days`);
    closesAt = Math.round(closesAt);
  }
  return { options, closesAt };
}

/** What a member sees of a poll: counts only after they've answered or it has closed. */
function publicPoll(poll, votes, me, now) {
  const mine = votes.find((v) => v.member_id === me.id);
  const closed = poll.closesAt !== null && poll.closesAt <= now;
  const show = closed || Boolean(mine);
  return {
    options: poll.options.map((text, i) => ({ text, count: show ? votes.filter((v) => v.choice === i).length : null })),
    closesAt: poll.closesAt,
    closed,
    answered: votes.length,
    myChoice: mine ? mine.choice : null,
  };
}

const author = (r) => ({ id: r.member_id, name: r.name, photo: r.photo, role: r.role });

/** Club average from half-star ratings stored as 1..10. Null when nobody has rated. */
export function average(halves) {
  const rated = halves.filter((n) => Number.isInteger(n));
  if (!rated.length) return null;
  return Math.round((rated.reduce((a, b) => a + b, 0) / rated.length / 2) * 10) / 10;
}

export function ratingHalves(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value) * 2;
  if (!Number.isInteger(n) || n < 1 || n > 10) throw new ValidationError('Ratings go from half a star to five stars, in halves');
  return n;
}

function publicReview(r) {
  return {
    id: r.id,
    rating: r.rating_halves ? r.rating_halves / 2 : null,
    body: r.body,
    hasSpoilers: Boolean(r.has_spoilers),
    member: author(r),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function reviewsFor(db, book, me) {
  const rows = await db.all(
    `SELECT r.*, m.name, m.photo, m.role FROM reviews r JOIN members m ON m.id = r.member_id
     WHERE r.book_id = ? AND NOT ${pendingMemberSql('r.member_id')} ORDER BY r.updated_at DESC, m.name COLLATE NOCASE`,
    [book.id],
  );
  const sealed = isSealed(book);
  // Sealed: everyone else's rating is left out on the server, so no screen can show it early.
  const reviews = rows.map((r) => {
    const review = publicReview(r);
    return sealed && r.member_id !== me.id ? { ...review, rating: null } : review;
  });
  return {
    sealed,
    revealedAt: book.ratings_revealed_at ?? null,
    average: sealed ? null : average(rows.map((r) => r.rating_halves)),
    ratings: rows.filter((r) => r.rating_halves).length,
    mine: reviews.find((r) => r.member.id === me.id) || null,
    // Words only: a review with no words and a sealed rating has nothing to show yet.
    reviews: sealed ? reviews.filter((r) => r.member.id === me.id || r.body) : reviews,
  };
}

async function bookIn(db, id, clubId) {
  const book = await db.first('SELECT * FROM books WHERE id = ? AND club_id = ?', [id, clubId]);
  if (!book) throw new HttpError(404, 'No such book');
  return book;
}

/** "club", "book:<id>" or "gathering:<id>", checked against the club. */
async function subject(db, on, clubId) {
  if (on === 'club') return { type: 'club', id: clubId };
  const m = /^(book|gathering):([A-Za-z0-9]+)$/.exec(on || '');
  if (!m) throw new ValidationError('Say which thread: club, book:<id> or gathering:<id>');
  const table = m[1] === 'book' ? 'books' : 'gatherings';
  const row = await db.first(`SELECT id FROM ${table} WHERE id = ? AND club_id = ?`, [m[2], clubId]);
  if (!row) throw new HttpError(404, `No such ${m[1]}`);
  return { type: m[1], id: m[2] };
}

const POST_SELECT = `SELECT p.*, m.name, m.photo, m.role, m.share_progress AS author_shares, rb.name AS raised_by_name, bk.title AS book_title FROM posts p
  LEFT JOIN members m ON m.id = p.member_id LEFT JOIN members rb ON rb.id = p.raised_by
  LEFT JOIN books bk ON bk.id = p.book_id AND bk.club_id = p.club_id`;

async function publicPosts(db, rows, me, now = Date.now(), { place = null } = {}) {
  if (!rows.length) return [];
  // An account waiting to be erased is hidden as if it had left: its posts, the replies under them, its reactions
  // and poll votes, and its name on a note it raised (account-delete.js).
  const hidden = await pendingMemberIds(db, me.club_id);
  if (hidden.size) {
    const gonePosts = new Set(rows.filter((p) => hidden.has(p.member_id)).map((p) => p.id));
    rows = rows
      .filter((p) => !gonePosts.has(p.id) && !gonePosts.has(p.parent_id))
      .map((p) => (hidden.has(p.raised_by) ? { ...p, raised_by_name: null } : p));
    if (!rows.length) return [];
  }
  const ids = rows.map((p) => p.id);
  const marks = ids.map(() => '?').join(',');
  const reactions = (await db.all(`SELECT post_id, member_id, emoji FROM reactions WHERE post_id IN (${marks})`, ids)).filter(
    (r) => !hidden.has(r.member_id),
  );
  const pollIds = rows.filter((p) => p.kind === 'poll').map((p) => p.id);
  let pollVotes = pollIds.length
    ? await db.all(
        `SELECT post_id, member_id, choice FROM poll_votes WHERE post_id IN (${pollIds.map(() => '?').join(',')})`,
        pollIds,
      )
    : [];
  pollVotes = pollVotes.filter((v) => !hidden.has(v.member_id));
  return rows.map((p) => {
    const mine = reactions.filter((r) => r.post_id === p.id);
    return {
      id: p.id,
      kind: p.kind,
      body: p.body,
      page: p.page,
      ...(p.kind === 'quote' && p.book_id && p.book_title ? { book: { id: p.book_id, title: p.book_title } } : {}),
      pinned: Boolean(p.pinned),
      parentId: p.parent_id,
      member: p.name ? author(p) : null,
      // Where its writer was in the book: shown only when they share their progress with the club, or it's yours.
      atPct: Number.isInteger(p.at_pct) && (p.author_shares === 1 || p.member_id === me.id) ? p.at_pct : null,
      // From further in than you are: the room folds it until you choose to see it. Never your own. For a writer who
      // doesn't share, the answer must not depend on their place (Forge, #722: moving your own place would find it), so
      // their posts on the book stay folded until you've finished it.
      ahead:
        place !== null &&
        p.member_id !== me.id &&
        (p.author_shares === 1 ? Number.isInteger(p.at_pct) && p.at_pct > place : place < 100),
      createdAt: p.created_at,
      editedAt: p.edited_at,
      ...(p.kind === 'note' || p.kind === 'question'
        ? {
            prompt: p.prompt ?? null,
            raised: p.raised_at ? { at: p.raised_at, by: p.raised_by_name ?? null } : null,
          }
        : {}),
      ...(p.kind === 'poll' && p.poll
        ? {
            poll: publicPoll(
              JSON.parse(p.poll),
              pollVotes.filter((v) => v.post_id === p.id),
              me,
              now,
            ),
          }
        : {}),
      reactions: REACTIONS.map((emoji) => ({
        emoji,
        count: mine.filter((r) => r.emoji === emoji).length,
        mine: mine.some((r) => r.emoji === emoji && r.member_id === me.id),
      })).filter((r) => r.count),
    };
  });
}

/** The thread for a subject: top-level posts (pinned first, then oldest first) with their replies. Notes live on the wall instead. */
export async function thread(db, on, me, now = Date.now(), { withClub = false } = {}) {
  const subjects = [[on.type, on.id], ...(withClub && on.type !== 'club' ? [['club', me.club_id]] : [])];
  const rows = await db.all(
    `${POST_SELECT} WHERE p.club_id = ? AND (${subjects.map(() => '(p.subject_type = ? AND p.subject_id = ?)').join(' OR ')})
       AND p.kind NOT IN ('note', 'question') ORDER BY p.created_at`,
    [me.club_id, ...subjects.flat()],
  );
  // On a book, your own place in it decides which posts are from further in.
  const place = on.type === 'book' ? await myPct(db, me, await db.first('SELECT * FROM books WHERE id = ?', [on.id])) : null;
  const all = await publicPosts(db, rows, me, now, { place });
  const top = all.filter((p) => !p.parentId).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.createdAt - b.createdAt);
  return top.map((p) => ({ ...p, replies: all.filter((r) => r.parentId === p.id) }));
}

/**
 * The questions for a gathering (or, with none planned, for the book), most votes first, raised ones last. A
 * gathering's list also holds the questions asked on its book before it was planned, and its older notes.
 */
export async function questionsFor(db, on, me, now = Date.now()) {
  const subjects = [[on.type, on.id]];
  if (on.type === 'gathering') {
    const g = await db.first('SELECT book_id FROM gatherings WHERE id = ? AND club_id = ?', [on.id, me.club_id]);
    if (g?.book_id) subjects.push(['book', g.book_id]);
  }
  const rows = await db.all(
    `${POST_SELECT} WHERE p.club_id = ? AND p.parent_id IS NULL AND (p.kind = 'question' OR (p.kind = 'note' AND p.subject_type = 'gathering'))
       AND (${subjects.map(() => '(p.subject_type = ? AND p.subject_id = ?)').join(' OR ')}) ORDER BY p.created_at`,
    [me.club_id, ...subjects.flat()],
  );
  const posts = await publicPosts(db, rows, me, now);
  if (!posts.length) return [];
  const ids = posts.map((p) => p.id);
  const hidden = await pendingMemberIds(db, me.club_id);
  const votes = (
    await db.all(`SELECT post_id, member_id FROM reactions WHERE emoji = ? AND post_id IN (${ids.map(() => '?').join(',')})`, [
      VOTE,
      ...ids,
    ])
  ).filter((v) => !hidden.has(v.member_id));
  return posts
    .map((p) => ({
      id: p.id,
      kind: p.kind,
      body: p.body,
      member: p.member,
      createdAt: p.createdAt,
      raised: p.raised ?? null,
      votes: votes.filter((v) => v.post_id === p.id).length,
      voted: votes.some((v) => v.post_id === p.id && v.member_id === me.id),
    }))
    .sort((a, b) => Number(Boolean(a.raised)) - Number(Boolean(b.raised)) || b.votes - a.votes || a.createdAt - b.createdAt);
}

/** Removes a book's or gathering's reviews and talk, for when the book or gathering itself goes. */
export async function forgetSubject(db, type, id) {
  const posts = await db.all('SELECT id FROM posts WHERE subject_type = ? AND subject_id = ?', [type, id]);
  for (const p of posts) {
    await db.run('DELETE FROM reactions WHERE post_id = ?', [p.id]);
    await db.run('DELETE FROM poll_votes WHERE post_id = ?', [p.id]);
  }
  await db.run('DELETE FROM posts WHERE subject_type = ? AND subject_id = ?', [type, id]);
  if (type === 'book') await db.run('DELETE FROM reviews WHERE book_id = ?', [id]);
}

const NOTE_MAX = 600;

/** Whether `me` hosts the gathering a note is on, or a gathering about the book it's on. */
async function hostsNote(db, post, me) {
  const column = post.subject_type === 'gathering' ? 'id' : 'book_id';
  return Boolean(
    await db.first(`SELECT 1 FROM gatherings WHERE ${column} = ? AND club_id = ? AND host_member_id = ? LIMIT 1`, [
      post.subject_id,
      me.club_id,
      me.id,
    ]),
  );
}

/**
 * The notes on a gathering's or a book's wall, newest first, with replies. Each says whether its
 * author couldn't come (their RSVP was "Can't go"), so the table knows whose voice it carries. A
 * book's wall also shows the notes left on its gatherings, and the latest gathering's questions.
 */
export async function wallNotes(db, on, me) {
  let gatherings;
  if (on.type === 'gathering') {
    gatherings = await db.all('SELECT id, title, questions, host_member_id, starts_at, status FROM gatherings WHERE id = ?', [
      on.id,
    ]);
  } else {
    gatherings = await db.all(
      `SELECT id, title, questions, host_member_id, starts_at, status FROM gatherings
       WHERE club_id = ? AND book_id = ? AND status != 'cancelled' ORDER BY COALESCE(starts_at, created_at) DESC`,
      [me.club_id, on.id],
    );
  }
  const subjects = [[on.type, on.id], ...(on.type === 'book' ? gatherings.map((g) => ['gathering', g.id]) : [])];
  const where = subjects.map(() => '(p.subject_type = ? AND p.subject_id = ?)').join(' OR ');
  const rows = await db.all(
    `${POST_SELECT} WHERE p.club_id = ? AND (p.kind IN ('note', 'question') AND (${where}) OR p.parent_id IN (
       SELECT n.id FROM posts n WHERE n.club_id = ? AND n.kind IN ('note', 'question') AND (${where.replaceAll('p.', 'n.')})))
     ORDER BY p.created_at`,
    [me.club_id, ...subjects.flat(), me.club_id, ...subjects.flat()],
  );
  const gIds = gatherings.map((g) => g.id);
  const away = new Set(
    gIds.length
      ? (
          await db.all(
            `SELECT gathering_id, member_id FROM rsvps WHERE answer = 'no' AND gathering_id IN (${gIds.map(() => '?').join(',')})`,
            gIds,
          )
        ).map((r) => `${r.gathering_id}:${r.member_id}`)
      : [],
  );
  const byId = new Map(gatherings.map((g) => [g.id, g]));
  const all = await publicPosts(db, rows, me);
  const raw = new Map(rows.map((r) => [r.id, r]));
  const notes = all
    .filter((p) => !p.parentId)
    .map((p) => {
      const r = raw.get(p.id);
      const g = r.subject_type === 'gathering' ? byId.get(r.subject_id) : null;
      return {
        ...p,
        gathering: g && on.type === 'book' ? { id: g.id, title: g.title } : null,
        away: Boolean(g && away.has(`${g.id}:${r.member_id}`)),
        replies: all.filter((x) => x.parentId === p.id),
      };
    })
    .reverse();
  const latest = gatherings[0];
  return {
    notes,
    prompts: latest?.questions ? JSON.parse(latest.questions) : [],
    canRaise: me.role === 'organizer' || gatherings.some((g) => g.host_member_id === me.id),
  };
}

export async function handleTalk(request, db, { json, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const now = clock();

  // ---- Reviews ----
  const reviews = path.match(/^\/api\/books\/([A-Za-z0-9]+)\/(reviews|review)$/);
  if (reviews) {
    const me = await requireMember(db, request, now);
    const book = await bookIn(db, reviews[1], me.club_id);
    if (reviews[2] === 'reviews' && method === 'GET') return json(await reviewsFor(db, book, me));
    if (reviews[2] === 'review' && method === 'PUT') {
      const body = await readJson(request);
      const rating = ratingHalves(body.rating);
      const words = text(body.body, 'Review', { max: 4000 });
      if (!rating && !words) throw new ValidationError('Give a rating, a few words, or both');
      const existing = await db.first('SELECT id FROM reviews WHERE book_id = ? AND member_id = ?', [book.id, me.id]);
      if (existing) {
        await db.run('UPDATE reviews SET rating_halves = ?, body = ?, has_spoilers = ?, updated_at = ? WHERE id = ?', [
          rating,
          words,
          body.hasSpoilers ? 1 : 0,
          now,
          existing.id,
        ]);
      } else {
        await db.run(
          'INSERT INTO reviews (id, book_id, member_id, rating_halves, body, has_spoilers, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [randomId(), book.id, me.id, rating, words, body.hasSpoilers ? 1 : 0, now, now],
        );
      }
      return json(await reviewsFor(db, book, me));
    }
    if (reviews[2] === 'review' && method === 'DELETE') {
      await db.run('DELETE FROM reviews WHERE book_id = ? AND member_id = ?', [book.id, me.id]);
      return json(await reviewsFor(db, book, me));
    }
  }

  // ---- The reveal: a sealed book's ratings and its place in the ranking, all at once ----
  const reveal = path.match(/^\/api\/books\/([A-Za-z0-9]+)\/reveal$/);
  if (reveal && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const book = await bookIn(db, reveal[1], me.club_id);
    if (!isSealed(book)) throw new HttpError(409, 'This book’s ratings are already showing');
    await db.run('UPDATE books SET ratings_sealed = 0, ratings_revealed_at = ? WHERE id = ?', [now, book.id]);
    return json(await reviewsFor(db, { ...book, ratings_sealed: 0, ratings_revealed_at: now }, me));
  }

  const review = path.match(/^\/api\/reviews\/([A-Za-z0-9]+)$/);
  if (review && method === 'DELETE') {
    const me = await requireMember(db, request, now);
    const row = await db.first(
      'SELECT r.id, r.member_id FROM reviews r JOIN books b ON b.id = r.book_id WHERE r.id = ? AND b.club_id = ?',
      [review[1], me.club_id],
    );
    if (!row) throw new HttpError(404, 'No such review');
    if (row.member_id !== me.id && me.role !== 'organizer')
      throw new HttpError(403, 'Only organizers can remove someone else’s review');
    await db.run('DELETE FROM reviews WHERE id = ?', [row.id]);
    return json({ ok: true });
  }

  // ---- The Painted Wall ----
  if (path === '/api/wall' && method === 'GET') {
    const me = await requireMember(db, request, now);
    const books = await db.all(
      `SELECT b.*, nm.name AS nominator_name, l.amazon_url AS amazon_link,
              (SELECT MAX(g.starts_at) FROM gatherings g WHERE g.book_id = b.id AND g.status != 'proposing') AS met_at,
              (SELECT AVG(r.rating_halves) FROM reviews r WHERE r.book_id = b.id AND r.rating_halves IS NOT NULL
                 AND NOT ${pendingMemberSql('r.member_id')}) AS avg_halves,
              (SELECT COUNT(r.rating_halves) FROM reviews r WHERE r.book_id = b.id AND NOT ${pendingMemberSql('r.member_id')}) AS ratings,
              (SELECT COUNT(*) FROM posts p WHERE p.kind = 'note' AND NOT ${pendingMemberSql('p.member_id')} AND (
                 (p.subject_type = 'book' AND p.subject_id = b.id) OR
                 (p.subject_type = 'gathering' AND p.subject_id IN (SELECT g.id FROM gatherings g WHERE g.book_id = b.id)))) AS notes
       FROM books b LEFT JOIN members nm ON nm.id = b.nominated_by AND NOT ${pendingMemberSql('nm.id')} LEFT JOIN book_links l ON l.book_id = b.id
       WHERE b.club_id = ? AND b.status = 'read' AND b.hidden_at IS NULL
       ORDER BY COALESCE(met_at, b.created_at) DESC`,
      [me.club_id],
    );
    return json({
      books: books.map((b) => ({
        ...publicBook(b),
        metAt: b.met_at ?? null,
        // A sealed book's average would give its ratings away (one rating is its own average).
        average: isSealed(b) || b.avg_halves == null ? null : Math.round((b.avg_halves / 2) * 10) / 10,
        ratings: b.ratings,
        notes: b.notes,
      })),
    });
  }

  // ---- Notes on the wall ----
  if (path === '/api/notes' && method === 'GET') {
    const me = await requireMember(db, request, now);
    const on = await subject(db, url.searchParams.get('on'), me.club_id);
    if (on.type === 'club') throw new ValidationError('Notes go on a book or a gathering');
    return json(await wallNotes(db, on, me));
  }

  // ---- Threads ----
  if (path === '/api/posts' && method === 'GET') {
    const me = await requireMember(db, request, now);
    const on = await subject(db, url.searchParams.get('on'), me.club_id);
    const withClub = url.searchParams.get('with') === 'club';
    const place = on.type === 'book' ? await myPct(db, me, await db.first('SELECT * FROM books WHERE id = ?', [on.id])) : null;
    return json({ posts: await thread(db, on, me, now, { withClub }), place });
  }

  if (path === '/api/posts' && method === 'POST') {
    const me = await requireMember(db, request, now);
    const body = await readJson(request);
    const kind = body.kind ?? 'comment';
    if (!KINDS.includes(kind))
      throw new ValidationError('A post is a comment, a quote, an announcement, a poll or a question for the gathering');
    if (kind === 'announcement' && me.role !== 'organizer') throw new HttpError(403, 'Only organizers post announcements');
    let on;
    let parentId = null;
    if (kind === 'note' && body.parentId) throw new ValidationError('Reply to a note with a comment');
    if (kind === 'question' && body.parentId) throw new ValidationError('A question for the gathering starts on its own');
    if (body.parentId) {
      const parent = await db.first('SELECT * FROM posts WHERE id = ? AND club_id = ?', [String(body.parentId), me.club_id]);
      if (!parent) throw new HttpError(404, 'That post is gone');
      if (parent.parent_id) throw new ValidationError('Reply to the first post in the conversation');
      on = { type: parent.subject_type, id: parent.subject_id };
      parentId = parent.id;
      if (kind === 'announcement') throw new ValidationError('Announcements start their own conversation');
      if (kind === 'poll') throw new ValidationError('A poll starts its own conversation');
    } else {
      on = await subject(db, body.on, me.club_id);
      if (kind === 'note' && on.type === 'club') throw new ValidationError('Notes go on a book or a gathering');
      if (kind === 'question' && on.type === 'club') throw new ValidationError('Questions go on a book or a gathering');
    }
    const label =
      kind === 'quote' ? 'Quote' : kind === 'note' ? 'Note' : kind === 'poll' || kind === 'question' ? 'Question' : 'Post';
    const words = text(body.body, label, {
      max: kind === 'note' ? NOTE_MAX : kind === 'poll' || kind === 'question' ? QUESTION_MAX : 4000,
      required: true,
    });
    const poll = kind === 'poll' ? JSON.stringify(cleanPoll(body, now)) : null;
    const page = kind === 'quote' ? text(body.page, 'Page', { max: 20 }) : null;
    // A passage on the porch names the book it comes from.
    let bookId = null;
    if (kind === 'quote' && on.type === 'club' && !parentId && body.bookId) {
      const book = await db.first('SELECT id FROM books WHERE id = ? AND club_id = ?', [String(body.bookId), me.club_id]);
      if (!book) throw new ValidationError('That book isn’t on the club’s shelf');
      bookId = book.id;
    }
    const prompt = kind === 'note' ? text(body.prompt, 'Question', { max: 300 }) : null;
    // Where you are in the book as you write, so the room can fold this post for anyone not as far in.
    const aboutBook =
      on.type === 'book'
        ? on.id
        : on.type === 'gathering'
          ? (await db.first('SELECT book_id FROM gatherings WHERE id = ?', [on.id]))?.book_id
          : null;
    const atPct = aboutBook
      ? await myPct(db, me, await db.first('SELECT * FROM books WHERE id = ? AND club_id = ?', [aboutBook, me.club_id]))
      : null;
    const id = randomId();
    await db.run(
      `INSERT INTO posts (id, club_id, kind, subject_type, subject_id, parent_id, member_id, body, page, prompt, poll, book_id, pinned, at_pct, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        me.club_id,
        kind,
        on.type,
        on.id,
        parentId,
        me.id,
        words,
        page,
        prompt,
        poll,
        bookId,
        kind === 'announcement' ? 1 : 0,
        atPct,
        now,
      ],
    );
    const [post] = await publicPosts(db, [await db.first(`${POST_SELECT} WHERE p.id = ?`, [id])], me, now);
    return json({ post: { ...post, replies: [] } }, 201);
  }

  const postMatch = path.match(/^\/api\/posts\/([A-Za-z0-9]+)(\/reactions|\/vote|\/upvote)?$/);
  if (postMatch) {
    const me = await requireMember(db, request, now);
    const post = await db.first('SELECT * FROM posts WHERE id = ? AND club_id = ?', [postMatch[1], me.club_id]);
    if (!post) throw new HttpError(404, 'That post is gone');
    const mine = post.member_id === me.id;
    const organizer = me.role === 'organizer';

    if (postMatch[2] === '/vote' && method === 'PUT') {
      if (post.kind !== 'poll' || !post.poll) throw new ValidationError('That post isn’t a poll');
      const poll = JSON.parse(post.poll);
      if (poll.closesAt !== null && poll.closesAt <= now) throw new HttpError(409, 'This poll has closed');
      const body = await readJson(request);
      if (body.choice === null || body.choice === undefined) {
        await db.run('DELETE FROM poll_votes WHERE post_id = ? AND member_id = ?', [post.id, me.id]);
      } else {
        const choice = Number(body.choice);
        if (!Number.isInteger(choice) || choice < 0 || choice >= poll.options.length)
          throw new ValidationError('Pick one of the options');
        await db.run(
          `INSERT INTO poll_votes (post_id, member_id, choice, created_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (post_id, member_id) DO UPDATE SET choice = excluded.choice, created_at = excluded.created_at`,
          [post.id, me.id, choice, now],
        );
      }
      const [updated] = await publicPosts(db, [await db.first(`${POST_SELECT} WHERE p.id = ?`, [post.id])], me, now);
      return json({ post: updated });
    }

    if (postMatch[2] === '/upvote' && method === 'PUT') {
      if (post.kind !== 'question' && post.kind !== 'note')
        throw new ValidationError('Only questions for the gathering get votes');
      const body = await readJson(request);
      if (body.on === false) {
        await db.run('DELETE FROM reactions WHERE post_id = ? AND member_id = ? AND emoji = ?', [post.id, me.id, VOTE]);
      } else {
        await db.run('INSERT OR IGNORE INTO reactions (post_id, member_id, emoji) VALUES (?, ?, ?)', [post.id, me.id, VOTE]);
      }
      const n = await db.first('SELECT COUNT(*) AS n FROM reactions WHERE post_id = ? AND emoji = ?', [post.id, VOTE]);
      return json({ votes: n.n, voted: body.on !== false });
    }

    if (postMatch[2] === '/reactions' && method === 'PUT') {
      const body = await readJson(request);
      if (!REACTIONS.includes(body.emoji)) throw new ValidationError(`React with one of ${REACTIONS.join(' ')}`);
      if (body.on === false) {
        await db.run('DELETE FROM reactions WHERE post_id = ? AND member_id = ? AND emoji = ?', [post.id, me.id, body.emoji]);
      } else {
        await db.run('INSERT OR IGNORE INTO reactions (post_id, member_id, emoji) VALUES (?, ?, ?)', [
          post.id,
          me.id,
          body.emoji,
        ]);
      }
      const [updated] = await publicPosts(db, [await db.first(`${POST_SELECT} WHERE p.id = ?`, [post.id])], me);
      return json({ post: updated });
    }

    if (!postMatch[2] && method === 'PATCH') {
      const body = await readJson(request);
      let words = post.body;
      let page = post.page;
      let pinned = post.pinned;
      let edited = post.edited_at;
      let raisedAt = post.raised_at ?? null;
      let raisedBy = post.raised_by ?? null;
      if ('body' in body || 'page' in body) {
        if (!mine) throw new HttpError(403, 'Only the person who wrote it can edit it');
        if ('body' in body)
          words = text(body.body, post.kind === 'note' ? 'Note' : 'Post', {
            max: post.kind === 'note' ? NOTE_MAX : post.kind === 'question' ? QUESTION_MAX : 4000,
            required: true,
          });
        if ('page' in body && post.kind === 'quote') page = text(body.page, 'Page', { max: 20 });
        edited = now;
      }
      if ('pinned' in body) {
        if (!organizer) throw new HttpError(403, 'Only organizers pin posts');
        if (post.parent_id) throw new ValidationError('Only the first post in a conversation can be pinned');
        pinned = body.pinned ? 1 : 0;
      }
      if ('raised' in body) {
        if (post.kind !== 'note' && post.kind !== 'question') throw new ValidationError('Only notes for the table can be raised');
        if (!organizer && !(await hostsNote(db, post, me))) throw new HttpError(403, 'Only organizers and the host mark notes');
        raisedAt = body.raised ? (raisedAt ?? now) : null;
        raisedBy = body.raised ? (raisedBy ?? me.id) : null;
      }
      await db.run('UPDATE posts SET body = ?, page = ?, pinned = ?, edited_at = ?, raised_at = ?, raised_by = ? WHERE id = ?', [
        words,
        page,
        pinned,
        edited,
        raisedAt,
        raisedBy,
        post.id,
      ]);
      const [updated] = await publicPosts(db, [await db.first(`${POST_SELECT} WHERE p.id = ?`, [post.id])], me);
      return json({ post: updated });
    }

    if (!postMatch[2] && method === 'DELETE') {
      if (!mine && !organizer) throw new HttpError(403, 'Only the person who wrote it or an organizer can remove it');
      const gone = [post.id, ...(await db.all('SELECT id FROM posts WHERE parent_id = ?', [post.id])).map((r) => r.id)];
      for (const id of gone) {
        await db.run('DELETE FROM reactions WHERE post_id = ?', [id]);
        await db.run('DELETE FROM poll_votes WHERE post_id = ?', [id]);
        await db.run('DELETE FROM posts WHERE id = ?', [id]);
      }
      return json({ ok: true });
    }
  }

  return null;
}
