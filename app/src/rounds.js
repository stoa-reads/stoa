// "Your own pick" (SPEC-CLUBS Part B): a round where every member reads a book of their own choice, then the club
// meets and each shares what they read. Data model and rules: stoa-research/reports/sprint-6/PART-B-DATA-MODEL.md,
// with Forge's must-haves (PART-B-DATA-MODEL-FORGE.md).
//
//   GET    /api/club/round                 member: the open round, as roundView builds it for the asking member, or null
//   GET    /api/club/rounds                member: the rounds the club has met for, newest first, shown picks only (B7)
//   POST   /api/club/rounds                organiser: { theme?, gatheringId? } starts a round (ends the open one first)
//   POST   /api/club/rounds/:id/end        organiser: ends the round now
//   PUT    /api/club/rounds/:id/pick       member: { book: { workId? | mineId? | title, authors?, cover? } } or { skip: true }
//   PATCH  /api/club/rounds/:id/pick       member: { shown: true|false } or { promptDone: true }
//   DELETE /api/club/rounds/:id/pick       member: their pick and their share-back for the round, really deleted
//   GET    /api/club/round?gathering=:gid  member: the club's latest round for that gathering, open or ended, or null
//   PUT    /api/club/rounds/:id/shareback  member: { body } what they'd tell the club, once the club has met (B6)
//   DELETE /api/club/rounds/:id/shareback  member: their share-back, really deleted
//   PUT    /api/club/rounds/:id/rating     member: { rating: 1-5 } their laurels for their own pick (owner, Dec 9)
//   DELETE /api/club/rounds/:id/rating     member: takes their rating off
//
// Who sees what is decided here, in roundView, and nowhere else. A pick shows to the club only while its member has
// switched it on; a hidden pick is absent (no row, no name, no gap) and only raises the count. No route takes a member
// id: a member writes their own row only. Nothing here posts, emails, notifies, logs a body or calls a model.

import { pendingMemberSql } from './pending.js';
import { requireMember, requireOrganizer } from './club.js';
import { catalogBook } from './catalog.js';
import { openLibraryCover, pickCoverPath, pickCovers, OPEN_LIBRARY_COVER, GOOGLE_COVER } from './covers.js';
import { pickById } from './picks.js';
import { DAY, HOUR, hit } from './limits.js';
import { randomId } from './auth.js';
import { HttpError, ValidationError, readJson } from './validate.js';

export const THEME_MAX = 60;
export const TITLE_MAX = 200;
export const AUTHORS_MAX = 200;
/** A round ends on its own this long after its gathering's date (B9). */
export const ROUND_AFTER = 7 * DAY;
/** Writes to picks (and later share-backs) per member per hour, the switch included (Forge). */
export const ROUND_WRITES = 30;
/** A share-back is the member's own words, at most this many code points (B6). */
export const SHAREBACK_MAX = 600;
/** Whole laurels a member gives their own pick, as on My Shelf. */
export const RATING_MIN = 1;
export const RATING_MAX = 5;
/** How many past rounds "Our shelf" lists (B7). */
export const SHELF_ROUNDS = 24;

// Per-member answers: never kept by a browser cache or the edge.
const PRIVATE = { 'cache-control': 'private, no-store', vary: 'Cookie' };

const OL_ID = /^[0-9]{1,12}$/;
const GB_ID = /^[A-Za-z0-9_-]{12}$/;
const GB_URL = (id) => `https://books.google.com/books/content?id=${id}&printsec=frontcover&img=1&zoom=1`;

/** Length in code points, so a title in any script gets the same allowance. */
const points = (s) => [...s].length;

/** Trimmed plain text of at most `max` code points, or null when blank. Too long is a 400, never cut short. */
export function capped(value, field, max, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ValidationError(`${field} is required`);
    return null;
  }
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  const v = value.trim();
  if (!v) {
    if (required) throw new ValidationError(`${field} is required`);
    return null;
  }
  if (points(v) > max) throw new ValidationError(`${field} must be ${max} characters or fewer`);
  return v;
}

/**
 * A cover address Stoa builds itself from a cover id, never one passed through (Forge must-have 3):
 * { openLibrary: "<digits>" } or { google: "<12-character volume id>" }. Anything else, a URL included, is null.
 */
export function rebuiltCover(cover) {
  if (!cover || typeof cover !== 'object' || Array.isArray(cover)) return null;
  if (typeof cover.openLibrary === 'string' && OL_ID.test(cover.openLibrary)) return openLibraryCover(cover.openLibrary);
  if (typeof cover.google === 'string' && GB_ID.test(cover.google)) return GB_URL(cover.google);
  return null;
}

/** The cover id inside an address Stoa already stores (a reader's own book), rebuilt the same way, or null. */
function coverFromStored(url) {
  if (typeof url !== 'string') return null;
  if (OPEN_LIBRARY_COVER.test(url)) {
    const m = url.match(/^https:\/\/covers\.openlibrary\.org\/b\/id\/([0-9]{1,12})-[SML]\.jpg$/);
    return m ? openLibraryCover(m[1]) : null;
  }
  if (GOOGLE_COVER.test(url)) {
    const id = new URL(url).searchParams.get('id');
    return GB_ID.test(id) ? GB_URL(id) : null;
  }
  return null;
}

const authorList = (value) => {
  if (value === undefined || value === null || value === '') return [];
  const list = Array.isArray(value) ? value : [value];
  if (!list.every((a) => typeof a === 'string')) throw new ValidationError('Authors must be text');
  return list.map((a) => a.trim()).filter(Boolean);
};

/** NFKC, lower-cased, spaces collapsed: "Meditations" and "meditations " are one tile. */
const fold = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const firstName = (name) =>
  String(name || '')
    .trim()
    .split(/\s+/)[0] || '';

/** A round is open until it's ended, or 7 days after its gathering's date. */
export const isOpen = (round, gathering, now) =>
  round.ended_at == null && !(gathering?.starts_at != null && now > gathering.starts_at + ROUND_AFTER);

async function gatheringOf(db, round) {
  if (!round.gathering_id) return null;
  return db.first('SELECT id, title, starts_at, ends_at, status FROM gatherings WHERE id = ? AND club_id = ?', [
    round.gathering_id,
    round.club_id,
  ]);
}

/**
 * Whether the club has met, so share-backs open (B6): the gathering has ended (its end time, else its start; Juno,
 * #425), or, with no dated gathering
 * ("Set a date later", or one that was cancelled), the organiser has ended the round (Forge, question 1).
 */
export const shareOpen = (round, gathering, now) =>
  gathering?.starts_at != null && gathering.status !== 'cancelled'
    ? now >= (gathering.ends_at ?? gathering.starts_at)
    : round.ended_at != null;

/** The club's open round, or null. */
export async function openRound(db, clubId, now) {
  const round = await db.first(
    'SELECT * FROM club_rounds WHERE club_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1',
    [clubId],
  );
  if (!round) return null;
  const gathering = await gatheringOf(db, round);
  return isOpen(round, gathering, now) ? { round, gathering } : null;
}

/**
 * A round by id, only for a member of its club: another club's round, or none, is a 404 (never 403), so round ids
 * can't be probed (Forge must-have 1). With `write`, it must also still be open.
 */
async function scopedRound(db, me, id, now, { write = false } = {}) {
  const round = await db.first('SELECT * FROM club_rounds WHERE id = ?', [id]);
  if (!round || round.club_id !== me.club_id) throw new HttpError(404, 'That round isn’t here');
  const gathering = await gatheringOf(db, round);
  if (write && !isOpen(round, gathering, now)) throw new HttpError(409, 'This round has ended');
  return { round, gathering };
}

function bookOut(row, covers) {
  const authors = row.authors ? JSON.parse(row.authors) : [];
  const book = { title: row.title, authors };
  if (row.work_id) {
    book.workId = row.work_id;
    if (pickById.has(row.work_id)) book.cover = pickCoverPath(row.work_id, covers);
  } else if (row.cover_url) book.coverUrl = row.cover_url;
  return book;
}

const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/**
 * The shown picks of a round as tiles: one per book, with the first names of whoever picked it, sorted by title then
 * name. Skipped and hidden picks are left out here and nowhere else (data model §2).
 */
function tilesOf(rows, covers) {
  const tiles = new Map();
  for (const r of rows) {
    if (r.skipped || !r.shown) continue;
    const key = r.work_id ? `w:${r.work_id}` : `f:${fold(r.title)}|${fold(r.authors ? JSON.parse(r.authors).join(', ') : '')}`;
    if (!tiles.has(key)) tiles.set(key, { book: bookOut(r, covers), names: [] });
    tiles.get(key).names.push(firstName(r.name));
  }
  return [...tiles.values()]
    .map((t) => ({ ...t, names: t.names.sort(byName) }))
    .sort((a, b) => byName(a.book.title, b.book.title) || byName(a.names[0], b.names[0]));
}

/**
 * "Our shelf" (B7): the rounds the club has met for (shareOpen), newest first, each with its date and shown picks.
 * Rounds with no shown pick are left out. Read afresh on every request, so a pick switched off leaves the shelf too.
 */
export async function shelfRounds(db, clubId, now) {
  const rounds = await db.all(
    `SELECT r.id, r.theme, r.gathering_id, r.started_at, r.ended_at, g.id AS g_id, g.starts_at, g.ends_at, g.status
       FROM club_rounds r LEFT JOIN gatherings g ON g.id = r.gathering_id AND g.club_id = r.club_id
      WHERE r.club_id = ? ORDER BY r.started_at DESC LIMIT ?`,
    [clubId, SHELF_ROUNDS * 2],
  );
  const met = rounds
    .map((r) => ({ r, gathering: r.g_id ? { id: r.g_id, starts_at: r.starts_at, ends_at: r.ends_at, status: r.status } : null }))
    .filter(({ r, gathering }) => shareOpen(r, gathering, now))
    .slice(0, SHELF_ROUNDS);
  if (!met.length) return [];
  const marks = met.map(() => '?').join(', ');
  const rows = await db.all(
    `SELECT p.round_id, p.member_id, p.skipped, p.shown, p.work_id, p.title, p.authors, p.cover_url, m.name
       FROM round_picks p JOIN members m ON m.id = p.member_id
      WHERE p.club_id = ? AND m.club_id = ? AND p.shown = 1 AND p.skipped = 0 AND p.round_id IN (${marks})
        AND NOT ${pendingMemberSql('m.id')}`,
    [clubId, clubId, ...met.map(({ r }) => r.id)],
  );
  const covers = await pickCovers(db);
  return met
    .map(({ r, gathering }) => {
      const usable = gathering && gathering.status !== 'cancelled' && gathering.starts_at != null;
      return {
        id: r.id,
        theme: r.theme,
        gathering: usable ? { id: gathering.id } : null,
        date: usable ? gathering.starts_at : r.ended_at,
        picks: tilesOf(
          rows.filter((p) => p.round_id === r.id),
          covers,
        ),
      };
    })
    .filter((r) => r.picks.length);
}

/**
 * The one place that decides what a member sees of a round (data model §2). Each call reads the rows afresh, so a
 * pick switched off is gone from everyone else's view on their next request.
 */
export async function roundView(db, me, { round, gathering }, now = Date.now()) {
  const rows = await db.all(
    `SELECT p.member_id, p.skipped, p.shown, p.work_id, p.title, p.authors, p.cover_url, p.prompt_done, p.rating, m.name
       FROM round_picks p JOIN members m ON m.id = p.member_id
      WHERE p.round_id = ? AND p.club_id = ? AND m.club_id = ? AND NOT ${pendingMemberSql('m.id')}`,
    [round.id, round.club_id, round.club_id],
  );
  const members = (
    await db.first(
      `SELECT COUNT(*) AS n FROM members WHERE club_id = ? AND invited_at IS NULL AND NOT ${pendingMemberSql('id')}`,
      [round.club_id],
    )
  ).n;
  const covers = await pickCovers(db);
  const own = rows.find((r) => r.member_id === me.id) || null;
  // Every pick that isn't "Sit this one out", hidden ones included: only the total goes up (B4).
  const picked = rows.filter((r) => !r.skipped).length;
  // Share-backs show only beside a pick that is shown now, checked on every request (Forge, question 1). The member
  // always sees their own, so hiding the pick never looks like losing the words.
  const shown = new Map(rows.filter((r) => !r.skipped && r.shown).map((r) => [r.member_id, r]));
  const said = await db.all(
    'SELECT member_id, body, created_at, edited_at FROM round_sharebacks WHERE round_id = ? AND club_id = ? ORDER BY created_at, member_id',
    [round.id, round.club_id],
  );
  const ownWords = said.find((s) => s.member_id === me.id) || null;
  const met = shareOpen(round, gathering, now);
  // A rating shows to the club beside a shown pick once the club has met, as words do; before that, only to its member.
  const ratingOf = (r) => (met && r.rating != null ? r.rating : null);
  const sharebacks = said
    .filter((s) => shown.has(s.member_id))
    .map((s) => {
      const r = shown.get(s.member_id);
      return {
        book: bookOut(r, covers),
        name: firstName(r.name),
        body: s.body,
        rating: ratingOf(r),
        mine: s.member_id === me.id,
        edited: s.edited_at != null,
      };
    });
  // Rated with no words yet: still on "What we read", so the club's ranking has every rated pick.
  const worded = new Set(said.map((s) => s.member_id));
  for (const r of shown.values()) {
    if (worded.has(r.member_id) || ratingOf(r) == null) continue;
    sharebacks.push({
      book: bookOut(r, covers),
      name: firstName(r.name),
      body: null,
      rating: r.rating,
      mine: r.member_id === me.id,
      edited: false,
    });
  }
  // Ranked by each reader's laurels, highest first; unrated words keep their order after (stable sort).
  sharebacks.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const picks = tilesOf(rows, covers);
  return {
    id: round.id,
    theme: round.theme,
    gathering: gathering ? { id: gathering.id, title: gathering.title, startsAt: gathering.starts_at } : null,
    count: { picked, members },
    mine: own
      ? own.skipped
        ? { skipped: true }
        : {
            skipped: false,
            shown: Boolean(own.shown),
            promptDone: Boolean(own.prompt_done),
            book: bookOut(own, covers),
            shareback: ownWords ? ownWords.body : null,
            rating: own.rating ?? null,
          }
      : null,
    picks,
    shareOpen: met,
    sharebacks,
  };
}

/** The book a member picked, checked and filled in on the server (Forge must-haves 3 and 4). */
async function pickedBook(db, me, book) {
  if (!book || typeof book !== 'object' || Array.isArray(book)) throw new ValidationError('Choose a book');
  if (book.workId !== undefined && book.workId !== null) {
    // One of Stoa's books: its facts come from Stoa, whatever the request said.
    const known = typeof book.workId === 'string' ? pickById.get(book.workId) || catalogBook(book.workId) : null;
    if (!known) throw new ValidationError('That isn’t one of Stoa’s books');
    return { work_id: known.id, title: known.title, authors: known.authors, cover_url: null };
  }
  if (book.mineId !== undefined && book.mineId !== null) {
    // A book from the member's own list: their own row only.
    const row =
      typeof book.mineId === 'string' && me.reader_id
        ? await db.first('SELECT title, authors, cover_url FROM reader_books WHERE id = ? AND reader_id = ?', [
            book.mineId,
            me.reader_id,
          ])
        : null;
    if (!row) throw new ValidationError('That book isn’t on your list');
    const title = capped(row.title, 'Title', TITLE_MAX, { required: true });
    const authors = authorList(row.authors ? JSON.parse(row.authors) : []);
    if (points(authors.join(', ')) > AUTHORS_MAX) throw new ValidationError(`Authors must be ${AUTHORS_MAX} characters or fewer`);
    return { work_id: null, title, authors, cover_url: coverFromStored(row.cover_url) };
  }
  const title = capped(book.title, 'Title', TITLE_MAX, { required: true });
  const authors = authorList(book.authors);
  if (points(authors.join(', ')) > AUTHORS_MAX) throw new ValidationError(`Authors must be ${AUTHORS_MAX} characters or fewer`);
  return { work_id: null, title, authors, cover_url: rebuiltCover(book.cover) };
}

/**
 * Sets a member's pick, or "Sit this one out", in an open round: PUT /api/club/rounds/:id/pick, and "Make this my pick
 * for {club}" from a member's other clubs (my-clubs.js). `me` is that club's membership; `round` is already scoped
 * to it and open. The caller has counted the write.
 */
export async function putPick(db, me, round, body, now) {
  const mine = await db.first('SELECT * FROM round_picks WHERE round_id = ? AND member_id = ?', [round.id, me.id]);
  const skip = body.skip === true;
  const book = skip ? null : await pickedBook(db, me, body.book);
  const sameBook =
    mine &&
    !mine.skipped &&
    book &&
    mine.work_id === book.work_id &&
    mine.title === book.title &&
    mine.authors === JSON.stringify(book.authors);
  const writes = [];
  // A share-back is about the book it was written for: a different book (or sitting out) takes it away.
  if (mine && !sameBook) writes.push(['DELETE FROM round_sharebacks WHERE round_id = ? AND member_id = ?', [round.id, me.id]]);
  writes.push([
    `INSERT INTO round_picks (round_id, club_id, member_id, skipped, shown, work_id, title, authors, cover_url, prompt_done,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?, ?)
     ON CONFLICT(round_id, member_id) DO UPDATE SET skipped = excluded.skipped,
       shown = CASE WHEN excluded.skipped = 0 AND ? THEN round_picks.shown ELSE 0 END,
       work_id = excluded.work_id, title = excluded.title, authors = excluded.authors, cover_url = excluded.cover_url,
       prompt_done = CASE WHEN ? THEN round_picks.prompt_done ELSE 0 END,
       rating = CASE WHEN ? THEN round_picks.rating ELSE NULL END, updated_at = excluded.updated_at`,
    [
      round.id,
      round.club_id,
      me.id,
      skip ? 1 : 0,
      book?.work_id ?? null,
      book?.title ?? null,
      book ? JSON.stringify(book.authors) : null,
      book?.cover_url ?? null,
      now,
      now,
      // A different book (or sitting out) is hidden again until the member switches it on (Forge, #416).
      sameBook ? 1 : 0,
      sameBook ? 1 : 0,
      // A rating is of the book it was given to: a different book (or sitting out) takes it away.
      sameBook ? 1 : 0,
    ],
  ]);
  await db.batch(writes);
}

const ROUTES = [
  ['round', /^\/api\/club\/round$/],
  ['rounds', /^\/api\/club\/rounds$/],
  ['end', /^\/api\/club\/rounds\/([^/]+)\/end$/],
  ['pick', /^\/api\/club\/rounds\/([^/]+)\/pick$/],
  ['shareback', /^\/api\/club\/rounds\/([^/]+)\/shareback$/],
  ['rating', /^\/api\/club\/rounds\/([^/]+)\/rating$/],
];

export async function handleRounds(request, db, { json, now: clock = Date.now }) {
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
  try {
    return await route(request, db, { json, now: clock(), name, id });
  } catch (e) {
    if (e instanceof ValidationError || e instanceof HttpError) throw e;
    // Error paths stay quiet (Forge must-have 6): the route and the error's class, never the request or the error text.
    console.error(`rounds ${request.method} ${name}: ${e?.constructor?.name || 'Error'}`);
    throw new HttpError(500, 'Something went wrong on our side');
  }
}

async function route(request, db, { json, now, name, id }) {
  const method = request.method;

  if (name === 'round') {
    if (method !== 'GET') throw new HttpError(405, 'Use GET');
    const me = await requireMember(db, request, now);
    const gid = new URL(request.url).searchParams.get('gathering');
    if (gid !== null) {
      // A gathering's own page: its latest round, open or ended, in the member's club only.
      const round = await db.first(
        'SELECT * FROM club_rounds WHERE club_id = ? AND gathering_id = ? ORDER BY started_at DESC LIMIT 1',
        [me.club_id, gid],
      );
      const found = round ? { round, gathering: await gatheringOf(db, round) } : null;
      return json({ round: found ? await roundView(db, me, found, now) : null }, 200, PRIVATE);
    }
    const open = await openRound(db, me.club_id, now);
    return json({ round: open ? await roundView(db, me, open, now) : null }, 200, PRIVATE);
  }

  if (name === 'rounds' && method === 'GET') {
    const me = await requireMember(db, request, now);
    return json({ rounds: await shelfRounds(db, me.club_id, now) }, 200, PRIVATE);
  }

  if (name === 'rounds') {
    if (method !== 'POST') throw new HttpError(405, 'Use GET or POST');
    const me = await requireOrganizer(db, request, now);
    const body = await readJson(request);
    const theme = capped(body.theme, 'Theme', THEME_MAX);
    let gathering = null;
    if (body.gatheringId !== undefined && body.gatheringId !== null && body.gatheringId !== '') {
      gathering =
        typeof body.gatheringId === 'string'
          ? await db.first(
              "SELECT id, title, starts_at, status FROM gatherings WHERE id = ? AND club_id = ? AND status != 'cancelled'",
              [body.gatheringId, me.club_id],
            )
          : null;
      if (!gathering) throw new ValidationError('Choose one of the club’s gatherings, or set a date later');
    }
    const round = {
      id: randomId(),
      club_id: me.club_id,
      theme,
      gathering_id: gathering?.id ?? null,
      started_at: now,
      ended_at: null,
    };
    // Ending the open round and starting this one happen together, and the database holds one open round per club,
    // so two organisers pressing Start at once can't leave two (Forge must-have 2).
    try {
      await db.batch([
        ['UPDATE club_rounds SET ended_at = ? WHERE club_id = ? AND ended_at IS NULL', [now, me.club_id]],
        [
          'INSERT INTO club_rounds (id, club_id, theme, gathering_id, started_at) VALUES (?, ?, ?, ?, ?)',
          [round.id, round.club_id, round.theme, round.gathering_id, round.started_at],
        ],
      ]);
    } catch (e) {
      if (/UNIQUE|constraint/i.test(String(e?.message))) throw new HttpError(409, 'A round was just started. Reload to see it.');
      throw e;
    }
    return json({ round: await roundView(db, me, { round, gathering }, now) }, 201, PRIVATE);
  }

  if (name === 'end') {
    if (method !== 'POST') throw new HttpError(405, 'Use POST');
    const me = await requireOrganizer(db, request, now);
    const { round } = await scopedRound(db, me, id, now);
    await db.run('UPDATE club_rounds SET ended_at = ? WHERE id = ? AND club_id = ? AND ended_at IS NULL', [
      now,
      round.id,
      round.club_id,
    ]);
    return json({ ok: true }, 200, PRIVATE);
  }

  if (name === 'shareback') {
    if (!['PUT', 'DELETE'].includes(method)) throw new HttpError(405, 'Use PUT or DELETE');
    const me = await requireMember(db, request, now);
    // Not only while the round is open: a member can edit or delete their words at any time (B6).
    const found = await scopedRound(db, me, id, now);
    const { round, gathering } = found;
    const body = method === 'DELETE' ? {} : await readJson(request);
    await hit(db, [{ key: `round-writes:${me.id}`, max: ROUND_WRITES, windowMs: HOUR }], now);
    if (method === 'DELETE') {
      await db.run('DELETE FROM round_sharebacks WHERE round_id = ? AND member_id = ?', [round.id, me.id]);
      return json({ round: await roundView(db, me, found, now) }, 200, PRIVATE);
    }
    const words = capped(body.body, 'What you’d tell the club', SHAREBACK_MAX, { required: true });
    const mine = await db.first('SELECT skipped, shown FROM round_picks WHERE round_id = ? AND member_id = ?', [round.id, me.id]);
    if (!mine || mine.skipped) throw new HttpError(409, 'Pick your book first');
    if (!mine.shown) throw new HttpError(409, 'Show your pick to the club first');
    if (!shareOpen(round, gathering, now)) throw new HttpError(409, 'Share once the club has met');
    await db.batch([
      [
        `INSERT INTO round_sharebacks (round_id, club_id, member_id, body, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(round_id, member_id) DO UPDATE SET body = excluded.body, edited_at = ?`,
        [round.id, round.club_id, me.id, words, now, now],
      ],
      ['UPDATE round_picks SET prompt_done = 1, updated_at = ? WHERE round_id = ? AND member_id = ?', [now, round.id, me.id]],
    ]);
    return json({ round: await roundView(db, me, found, now) }, 200, PRIVATE);
  }

  if (name === 'rating') {
    if (!['PUT', 'DELETE'].includes(method)) throw new HttpError(405, 'Use PUT or DELETE');
    const me = await requireMember(db, request, now);
    // Like words, a rating can be given, changed or taken off at any time, the round ended or not.
    const found = await scopedRound(db, me, id, now);
    const { round } = found;
    const body = method === 'DELETE' ? {} : await readJson(request);
    await hit(db, [{ key: `round-writes:${me.id}`, max: ROUND_WRITES, windowMs: HOUR }], now);
    let rating = null;
    if (method === 'PUT') {
      rating = body.rating;
      if (!Number.isInteger(rating) || rating < RATING_MIN || rating > RATING_MAX)
        throw new ValidationError(`Rating must be a whole number from ${RATING_MIN} to ${RATING_MAX}`);
    }
    const mine = await db.first('SELECT skipped FROM round_picks WHERE round_id = ? AND member_id = ?', [round.id, me.id]);
    if (!mine || mine.skipped) throw new HttpError(409, 'Pick your book first');
    await db.run('UPDATE round_picks SET rating = ?, updated_at = ? WHERE round_id = ? AND member_id = ?', [
      rating,
      now,
      round.id,
      me.id,
    ]);
    return json({ round: await roundView(db, me, found, now) }, 200, PRIVATE);
  }

  // name === 'pick'
  if (!['PUT', 'PATCH', 'DELETE'].includes(method)) throw new HttpError(405, 'Use PUT, PATCH or DELETE');
  const me = await requireMember(db, request, now);
  const open = await scopedRound(db, me, id, now, { write: true });
  const { round } = open;
  const body = method === 'DELETE' ? {} : await readJson(request);
  await hit(db, [{ key: `round-writes:${me.id}`, max: ROUND_WRITES, windowMs: HOUR }], now);
  const mine = await db.first('SELECT * FROM round_picks WHERE round_id = ? AND member_id = ?', [round.id, me.id]);

  if (method === 'DELETE') {
    await db.batch([
      ['DELETE FROM round_sharebacks WHERE round_id = ? AND member_id = ?', [round.id, me.id]],
      ['DELETE FROM round_picks WHERE round_id = ? AND member_id = ?', [round.id, me.id]],
    ]);
    return json({ round: await roundView(db, me, open, now) }, 200, PRIVATE);
  }

  if (method === 'PUT') {
    await putPick(db, me, round, body, now);
    return json({ round: await roundView(db, me, open, now) }, 200, PRIVATE);
  }

  // PATCH
  if (!mine || mine.skipped) throw new HttpError(409, 'Pick your book first');
  const keys = Object.keys(body);
  if (keys.length === 1 && keys[0] === 'shown' && typeof body.shown === 'boolean') {
    await db.run('UPDATE round_picks SET shown = ?, updated_at = ? WHERE round_id = ? AND member_id = ?', [
      body.shown ? 1 : 0,
      now,
      round.id,
      me.id,
    ]);
  } else if (keys.length === 1 && keys[0] === 'promptDone' && body.promptDone === true) {
    await db.run('UPDATE round_picks SET prompt_done = 1, updated_at = ? WHERE round_id = ? AND member_id = ?', [
      now,
      round.id,
      me.id,
    ]);
  } else throw new ValidationError('Send { shown: true or false } or { promptDone: true }');
  return json({ round: await roundView(db, me, open, now) }, 200, PRIVATE);
}
