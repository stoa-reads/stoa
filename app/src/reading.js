// Your own books, club or no club: what you want to read next, what you're reading, and a log of
// what you've read with a rating and as much or as little as you want to write about each one. It
// is a public page at /@your-handle by default (23:19 UTC Nov 23 2026: "public is the default"), or
// private, which still lets people who share a club with you see it. Ratings are only ever yours (WS-36),
// and what you wrote shows to others only when you turn on "Show what I wrote" (share_notes).
//
//   GET    /api/me/books                    your books, and your page's handle and visibility
//   POST   /api/me/books                    add one { title, authors?, year?, coverUrl?, openLibraryKey?, isbn?, pages?,
//                                           shelf?: 'want' | 'reading' | 'read' | 'dnf', rating?, note?, finishedOn? }
//   PATCH  /api/me/books/:id                { shelf?, rating?, note?, finishedOn?, favourite?, progress? } favourite: read
//                                           books only; finishedOn 'YYYY-MM-DD', or 'YYYY' when only the year is known;
//                                           progress 0-100 or null: how far in you are (a Want to read book moves to
//                                           Reading now). It shows to a club only when you choose to share it (room.js).
//   DELETE /api/me/books/:id
//   PUT    /api/me/books/order              { ids } the order of your want-to-read list, first is next
//   PUT    /api/me/books/mode               { mode: 'list' | 'shelf' } how My Shelf is drawn, for every device
//   POST   /api/me/books/import             { books: [...] } up to 100 at a time, from a Goodreads or StoryGraph
//                                           export read in the browser. Books already here are skipped.
//   PATCH  /api/me/reader                   { public?, handle?, shareNotes?, noticeSeen? }
//   PUT    /api/me/goal                     { year, target } your reading goal for that year (1-365); target null removes it
//   GET    /api/readers/:handle             a reader's page: anyone when it's public; when it's private, them and
//                                           people who share a club with them
//
// Books belong to the person, not to one club membership. Each members row carries a reader_id: a
// new account's own id, copied to every membership made from it (accounts.js enterClub), and found
// through a shared Google or GitHub sign-in for memberships made before reader ids existed. Stoa
// never links memberships by email alone, because joining a club doesn't prove you own the address.
//
// A yearly reading goal is the one number here: only the target is stored, and progress
// is the Read books finished that year, counted by the page. Progress (how far in, 0-100) came with the club reading
// room: one number per book, set here or in a club's room. Still no page counts kept
// and no streaks.

import { NO_CLUB, currentMember, randomId } from './auth.js';
import { requireAccount } from './club.js';
import { cleanBook } from './books.js';
import { coverPath } from './covers.js';
import { amazonSettings, amazonUrl } from './amazon.js';
import { matchCatalog } from './catalog.js';
import { DOOR_AUDIT4 } from '../public/door-hold.js';
import { HttpError, ValidationError, readJson, text } from './validate.js';
import { forgetSignals } from './signals.js';

// 'dnf' is Did not finish (app UX sprint, PR 4): put down on purpose, kept for the record.
export const SHELVES = ['want', 'reading', 'read', 'dnf'];
// How My Shelf is drawn with shelf v3 (PUT /api/me/books/mode): as a shelf, or as today's list ("Show as a list").
export const SHELF_MODES = ['list', 'shelf'];
const MAX_BOOKS = 3000;
const NOTE_MAX = 10000;
const IMPORT_BATCH = 100;
const HANDLE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

/** The reader a membership belongs to, settled on first use. */
export async function readerIdFor(db, member) {
  if (member.reader_id) return member.reader_id;
  const shared = await db.first(
    `SELECT m.reader_id FROM identities i
       JOIN identities j ON j.provider = i.provider AND j.subject = i.subject AND j.member_id != i.member_id
       JOIN members m ON m.id = j.member_id
     WHERE i.member_id = ? AND m.reader_id IS NOT NULL LIMIT 1`,
    [member.id],
  );
  const id = shared?.reader_id || member.id;
  await db.run('UPDATE members SET reader_id = ? WHERE id = ?', [id, member.id]);
  member.reader_id = id;
  return id;
}

/** Other memberships that belong to the same reader as this one. */
export const otherMemberships = async (db, member) =>
  member.reader_id
    ? (await db.first('SELECT COUNT(*) AS n FROM members WHERE reader_id = ? AND id != ?', [member.reader_id, member.id])).n
    : 0;

/** Erases a reader's books and page once the last membership that could reach them is gone. */
export async function forgetReaderIfAlone(db, member) {
  if (!member.reader_id) return;
  if (await db.first('SELECT 1 FROM members WHERE reader_id = ? LIMIT 1', [member.reader_id])) return;
  await db.run('DELETE FROM reader_books WHERE reader_id = ?', [member.reader_id]);
  await db.run('DELETE FROM reader_next WHERE reader_id = ?', [member.reader_id]);
  await db.run('DELETE FROM reader_prefs WHERE reader_id = ?', [member.reader_id]);
  await db.run('DELETE FROM reader_goals WHERE reader_id = ?', [member.reader_id]);
  await db.run('DELETE FROM api_keys WHERE reader_id = ?', [member.reader_id]);
  await db.run('DELETE FROM invites WHERE reader_id = ?', [member.reader_id]);
  await db.run('UPDATE invites SET used_by = NULL WHERE used_by = ?', [member.reader_id]);
  await db.run('DELETE FROM readers WHERE id = ?', [member.reader_id]);
  await db.batch(forgetSignals(member.reader_id));
}

/**
 * A member's page handle, for the club's member page. The one asking shares that club, so a private page is theirs to
 * see too. None while the account waits to be erased.
 */
export async function publicHandle(db, member) {
  if (!member.reader_id) return null;
  const r = await db.first(
    'SELECT handle FROM readers WHERE id = ? AND NOT EXISTS (SELECT 1 FROM account_deletions WHERE account_deletions.reader_id = readers.id)',
    [member.reader_id],
  );
  return r?.handle ?? null;
}

/** True when two readers are members of at least one club together. An account with no club (NO_CLUB) is no club. */
export async function shareAClub(db, readerA, readerB) {
  if (!readerA || !readerB) return false;
  return Boolean(
    await db.first(
      `SELECT 1 FROM members a JOIN members b ON b.club_id = a.club_id
        WHERE a.reader_id = ? AND b.reader_id = ? AND a.club_id != ? LIMIT 1`,
      [readerA, readerB, NO_CLUB],
    ),
  );
}

/**
 * Whether a member's page starts public. On since stoareads.com's My Shelf shows the
 * one-time "Your shelf is now public" notice (site #707, checked live by Vera), so nobody's shelf turns public without
 * them being told (Juno on #699). The env var PUBLIC_SHELVES ('on' | 'off') overrides it, for tests and a quick switch.
 */
export const PUBLIC_DEFAULT = true;
export const publicDefault = (env = {}) =>
  env.PUBLIC_SHELVES === 'on' ? true : env.PUBLIC_SHELVES === 'off' ? false : PUBLIC_DEFAULT;

async function readerRow(db, readerId, env = {}) {
  return (
    (await db.first('SELECT * FROM readers WHERE id = ?', [readerId])) ?? {
      id: readerId,
      handle: null,
      public: publicDefault(env) ? 1 : 0,
      share_notes: 0,
      fresh: true,
    }
  );
}

/**
 * Your page, made the first time you open My Shelf or Settings: public by default with a handle from your name, and
 * what you wrote kept to you until you choose to show it. A page that already exists keeps the choice it has. Nothing
 * is made for an account waiting to be erased.
 *
 * `make` is true only on the two reads that tell the member: stoareads.com's My Shelf (GET /api/me/books?page=1, where
 * the one-time notice is drawn) and Settings (GET /api/me/reader, the card that says who can see it). Every other
 * caller of /api/me/books (Discover, the delete-account page, imports...) reads without writing, so no shelf turns
 * public on a visit that doesn't say so (Forge on #704).
 */
async function ensureReader(db, me, readerId, now, env = {}, make = true) {
  const row = await readerRow(db, readerId, env);
  if (!row.fresh) return row;
  row.handle = await suggestHandle(db, me.name, readerId);
  if (!make || !publicDefault(env)) return row; // nothing is made until a page that says so, or the member's choice
  if (await db.first('SELECT 1 FROM account_deletions WHERE reader_id = ?', [readerId])) return row;
  try {
    // public_notice 1: My Shelf says once "Your shelf is now public. Choose who can see it" (Juno on #699).
    await db.run(
      'INSERT INTO readers (id, handle, public, share_notes, public_notice, updated_at) VALUES (?, ?, 1, 0, 1, ?) ON CONFLICT (id) DO NOTHING',
      [readerId, row.handle, now],
    );
  } catch {
    return row; // the handle was taken a moment ago: the page is made on the next visit
  }
  return (await db.first('SELECT * FROM readers WHERE id = ?', [readerId])) ?? row;
}

/** A handle from a name: "Ana Lima" -> "ana-lima", made unique with a number when it's taken. */
export async function suggestHandle(db, name, readerId) {
  const base =
    String(name || '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24)
      .replace(/-+$/, '') || 'reader';
  const start = base.length < 3 ? `${base}-reads` : base;
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? start : `${start}-${i + 1}`;
    const taken = await db.first('SELECT id FROM readers WHERE handle = ?', [candidate]);
    if (!taken || taken.id === readerId) return candidate;
  }
  return `${start}-${randomId(4).toLowerCase()}`;
}

function cleanHandle(value) {
  const v = String(value ?? '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();
  if (!HANDLE.test(v) || v.includes('--'))
    throw new ValidationError('Your page name can use 3 to 30 letters, numbers and single dashes');
  return v;
}

function rating(value) {
  if (value === undefined || value === null || value === '' || value === 0) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0.5 || n > 5 || Math.round(n * 2) !== n * 2)
    throw new ValidationError('Rating must be from 0.5 to 5 stars, in halves');
  return n * 2;
}

function day(value, now) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)))
    throw new ValidationError('The date you finished must look like 2026-11-01');
  // A day or so ahead is fine (time zones); next year isn't.
  if (Date.parse(`${value}T00:00:00Z`) > now + 2 * 864e5) throw new ValidationError('That date hasn’t happened yet');
  if (value < '1900-01-01') throw new ValidationError('That date is too long ago');
  return value;
}

/**
 * A finish date from My books' date editor (SPEC-PRE-SPRINT §G.3): a day, or just a year ('2019') when the month
 * isn't known, kept as 1 January with finished_year_only set. Returns [day, yearOnly].
 */
function finish(value, now) {
  if (typeof value === 'string' && /^\d{4}$/.test(value)) {
    if (Number(value) > new Date(now + 2 * 864e5).getUTCFullYear()) throw new ValidationError('That date hasn’t happened yet');
    if (value < '1900') throw new ValidationError('That date is too long ago');
    return [`${value}-01-01`, 1];
  }
  return [day(value, now), null];
}

function shelf(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (!SHELVES.includes(value)) throw new ValidationError('Shelf must be want, reading, read or dnf');
  return value;
}

const today = (now) => new Date(now).toISOString().slice(0, 10);

export function publicEntry(b, amazon = amazonSettings()) {
  const book = {
    id: b.id,
    title: b.title,
    authors: b.authors ? JSON.parse(b.authors) : [],
    year: b.year,
    coverUrl: b.cover_url,
    cover: coverPath('mine', b),
    openLibraryKey: b.open_library_key,
    isbn: b.isbn,
    pages: b.pages,
    shelf: b.shelf,
    rating: b.rating_halves ? b.rating_halves / 2 : null,
    note: b.note ?? null,
    finishedOn: b.finished_on ?? null,
    finishedYearOnly: Boolean(b.finished_on && b.finished_year_only),
    favourite: Boolean(b.favourite),
    startedAt: b.started_at ?? null,
    progress: Number.isInteger(b.progress) ? b.progress : null,
    addedAt: b.created_at,
    updatedAt: b.updated_at,
  };
  book.amazonUrl = amazonUrl(book, amazon);
  return book;
}

/** Want-to-read in your order, then reading, then the log newest first. */
const ORDER = `ORDER BY CASE shelf WHEN 'reading' THEN 0 WHEN 'want' THEN 1 WHEN 'read' THEN 2 ELSE 3 END,
  CASE WHEN shelf = 'want' THEN position END, finished_on DESC, updated_at DESC`;

const booksOf = (db, readerId) => db.all(`SELECT * FROM reader_books WHERE reader_id = ? ${ORDER}`, [readerId]);

function readerInfo(row, origin) {
  return {
    handle: row.handle ?? null,
    public: Boolean(row.public),
    shareNotes: Boolean(row.share_notes),
    // True until the member has seen "Your shelf is now public" or made any choice about their page.
    notice: Boolean(row.public_notice),
    url: row.handle ? `${origin}/@${row.handle}` : null,
  };
}

/** The years a goal may be set for: last year, this year and next (in UTC; a reader near New Year may be either side). */
export function goalYears(now) {
  const y = new Date(now).getUTCFullYear();
  return [y - 1, y, y + 1];
}

/** A reader's goals for the years around now, as { year, target } newest first; [] when none is set. */
async function goalsOf(db, readerId, now) {
  const years = goalYears(now);
  const rows = await db.all(
    'SELECT year, target FROM reader_goals WHERE reader_id = ? AND year BETWEEN ? AND ? ORDER BY year DESC',
    [readerId, years[0], years[2]],
  );
  return rows.map((r) => ({ year: r.year, target: r.target }));
}

/** Handles /api/me/books, /api/me/reader, /api/me/goal and /api/readers/:handle, or returns null. */
export async function handleReading(request, db, { json, env = {}, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const now = clock();
  const amazon = amazonSettings(env);
  // A club's own address (cltbb.com) keeps its imports' own titles and no Stoa link until the owner's yes (DOOR_AUDIT4, F2).
  const stoaMatch = env.HOME_CLUB && !DOOR_AUDIT4 ? () => null : matchCatalog;
  const show = (b) => publicEntry(b, amazon);

  if (path === '/api/me/books' && method === 'GET') {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    // ?page=1: My Shelf itself, which shows the "Your shelf is now public" notice; other readers of the list never write.
    const row = await ensureReader(db, me, readerId, now, env, url.searchParams.get('page') === '1');
    const prefs = await db.first('SELECT shelf_mode FROM reader_prefs WHERE reader_id = ?', [readerId]);
    return json({
      reader: { ...readerInfo(row, url.origin), saved: !row.fresh },
      // stoa: Stoa's own catalog id for the book when its ISBN or short title finds one, for "See this book on Stoa" on
      // the private book page (personal sweep F2), and Stoa's clean title with it, so a book imported before F2 shows
      // "Deep Work" and its real cover (Juno). Display only: the stored title is never rewritten.
      books: (await booksOf(db, readerId)).map((b) => {
        const entry = show(b);
        const ours = stoaMatch({ title: b.title, authors: entry.authors, isbn: b.isbn });
        return ours ? { ...entry, title: ours.title, stoa: ours.id } : entry;
      }),
      // The reading goals set for last year, this year and next; the page picks its own year and counts Read books.
      goals: await goalsOf(db, readerId, now),
      // null until the reader picks "Show as a list" or "Show as a shelf"; the page then keeps its own device choice.
      shelfMode: SHELF_MODES.includes(prefs?.shelf_mode) ? prefs.shelf_mode : null,
    });
  }

  if (path === '/api/me/books' && method === 'POST') {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    const body = await readJson(request);
    const book = cleanBook(body);
    const where = shelf(body.shelf, 'want');
    const r = rating(body.rating);
    const note = text(body.note, 'What you thought', { max: NOTE_MAX });
    // finishedOn: null on purpose (the rate strip, SPEC-PRE-SPRINT §E) puts a book on Read with no date; left out, today.
    const finished = where === 'read' ? (body.finishedOn === null ? null : (day(body.finishedOn, now) ?? today(now))) : null;

    // The same book again moves it rather than adding a second copy.
    const same = book.open_library_key
      ? await db.first('SELECT * FROM reader_books WHERE reader_id = ? AND open_library_key = ?', [
          readerId,
          book.open_library_key,
        ])
      : await db.first('SELECT * FROM reader_books WHERE reader_id = ? AND lower(title) = lower(?) AND authors = ?', [
          readerId,
          book.title,
          book.authors,
        ]);
    if (same) {
      if (body.shelf && same.shelf !== where) await move(db, same, where, now, finished);
      // A rating sent with it is kept (L0: it used to be dropped), and only ever on a book that is now on Read.
      if ('rating' in body && (body.shelf ? where : same.shelf) === 'read')
        await db.run('UPDATE reader_books SET rating_halves = ?, updated_at = ? WHERE id = ?', [r, now, same.id]);
      // `was` and `wasRating`: where it was and what it had, so a caller's Undo puts it back as it was, never deletes it.
      return json({
        book: show(await db.first('SELECT * FROM reader_books WHERE id = ?', [same.id])),
        existing: true,
        was: same.shelf,
        wasRating: show(same).rating ?? null,
      });
    }

    const count = (await db.first('SELECT COUNT(*) AS n FROM reader_books WHERE reader_id = ?', [readerId])).n;
    if (count >= MAX_BOOKS) throw new HttpError(409, `You can keep up to ${MAX_BOOKS} books here`);
    const id = randomId();
    await db.run(
      `INSERT INTO reader_books (id, reader_id, title, authors, year, cover_url, open_library_key, isbn, pages, shelf,
         position, rating_halves, note, finished_on, started_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        readerId,
        book.title,
        book.authors,
        book.year,
        book.cover_url,
        book.open_library_key,
        book.isbn,
        book.pages,
        where,
        where === 'want' ? await lastPosition(db, readerId) : null,
        r,
        note,
        finished,
        where === 'reading' ? now : null,
        now,
        now,
      ],
    );
    return json({ book: show(await db.first('SELECT * FROM reader_books WHERE id = ?', [id])) }, 201);
  }

  if (path === '/api/me/books/import' && method === 'POST') {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    const { books } = await readJson(request);
    if (!Array.isArray(books) || books.length > IMPORT_BATCH)
      throw new ValidationError(`Send up to ${IMPORT_BATCH} books at a time`);
    const existing = await db.all('SELECT title, authors, isbn FROM reader_books WHERE reader_id = ?', [readerId]);
    if (existing.length + books.length > MAX_BOOKS) throw new HttpError(409, `You can keep up to ${MAX_BOOKS} books here`);
    const key = (title, authors) => `${String(title).toLowerCase().trim()}|${authors}`;
    const seen = new Set(existing.map((b) => key(b.title, b.authors)));
    const isbns = new Set(existing.map((b) => b.isbn).filter(Boolean));
    // A book imported before F2 kept its file's title ("Deep Work: Rules for…"); the same book now arrives as Stoa's
    // ("Deep Work"). Stoa's id for each shelf book catches it, so it's never added twice.
    const stoaIds = new Set(
      existing
        .map((b) => matchCatalog({ title: b.title, authors: b.authors ? JSON.parse(b.authors) : [], isbn: b.isbn })?.id)
        .filter(Boolean),
    );
    let position = await lastPosition(db, readerId);
    const rows = [];
    let skipped = 0;
    for (const body of books) {
      let book, where, r, note, finished, ours;
      try {
        // Stoa's own record when the file's book is one (catalog.js matchCatalog), so stoareads.com's shelf knows it,
        // with its page and cover (personal sweep F2). Only an ISBN match is sure enough to store Stoa's title and
        // authors; a title-and-surname match keeps the file's own, and the shelf shows Stoa's at display time (Forge).
        const exact = stoaMatch({ isbn: body?.isbn });
        ours = exact || stoaMatch(body);
        book = cleanBook({
          title: exact?.title ?? body?.title,
          authors: exact?.authors ?? body?.authors,
          year: body?.year ?? exact?.year,
          isbn: body?.isbn,
          pages: body?.pages,
        });
        where = shelf(body.shelf, 'want');
        r = rating(body.rating);
        note = text(body.note, 'What you thought', { max: NOTE_MAX });
        finished = where === 'read' ? day(body.finishedOn, now) : null;
      } catch {
        skipped++;
        continue;
      }
      const k = key(book.title, book.authors);
      if (seen.has(k) || (book.isbn && isbns.has(book.isbn)) || (ours && stoaIds.has(ours.id))) {
        skipped++;
        continue;
      }
      seen.add(k);
      if (book.isbn) isbns.add(book.isbn);
      if (ours) stoaIds.add(ours.id);
      rows.push({
        id: randomId(),
        title: book.title,
        authors: book.authors,
        year: book.year,
        isbn: book.isbn,
        pages: book.pages,
        shelf: where,
        position: where === 'want' ? position++ : null,
        rating: r,
        note,
        finished,
      });
    }
    // One statement for the whole batch: hosted databases cap the queries a single request may make.
    if (rows.length)
      await db.run(
        `INSERT INTO reader_books (id, reader_id, title, authors, year, isbn, pages, shelf, position, rating_halves, note,
           finished_on, created_at, updated_at)
         SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.title'), json_extract(value, '$.authors'),
           json_extract(value, '$.year'), json_extract(value, '$.isbn'), json_extract(value, '$.pages'),
           json_extract(value, '$.shelf'), json_extract(value, '$.position'), json_extract(value, '$.rating'),
           json_extract(value, '$.note'), json_extract(value, '$.finished'), ?, ?
         FROM json_each(?)`,
        [readerId, now, now, JSON.stringify(rows)],
      );
    return json({ added: rows.length, skipped });
  }

  if (path === '/api/me/books/mode' && method === 'PUT') {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    const { mode } = await readJson(request);
    if (!SHELF_MODES.includes(mode)) throw new ValidationError("Send mode 'list' or 'shelf'");
    await db.run(
      'INSERT INTO reader_prefs (reader_id, shelf_mode, updated_at) VALUES (?, ?, ?) ON CONFLICT(reader_id) DO UPDATE SET shelf_mode = excluded.shelf_mode, updated_at = excluded.updated_at',
      [readerId, mode, now],
    );
    return json({ shelfMode: mode });
  }

  if (path === '/api/me/books/order' && method === 'PUT') {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    const { ids } = await readJson(request);
    if (!Array.isArray(ids) || ids.length > MAX_BOOKS || ids.some((i) => typeof i !== 'string'))
      throw new ValidationError('Send the list of book ids in your order');
    const want = await db.all("SELECT id FROM reader_books WHERE reader_id = ? AND shelf = 'want'", [readerId]);
    const known = new Set(want.map((b) => b.id));
    const order = [...new Set(ids)].filter((i) => known.has(i));
    // Books the list didn't mention keep their place after the ones it did.
    const rest = want.map((b) => b.id).filter((i) => !order.includes(i));
    let n = 0;
    for (const id of [...order, ...rest])
      await db.run('UPDATE reader_books SET position = ? WHERE id = ? AND reader_id = ?', [n++, id, readerId]);
    return json({ books: (await booksOf(db, readerId)).map(show) });
  }

  const one = path.match(/^\/api\/me\/books\/([A-Za-z0-9]+)$/);
  if (one && (method === 'PATCH' || method === 'DELETE')) {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    const book = await db.first('SELECT * FROM reader_books WHERE id = ? AND reader_id = ?', [one[1], readerId]);
    if (!book) throw new HttpError(404, 'That book isn’t in your books');
    if (method === 'DELETE') {
      await db.run('DELETE FROM reader_books WHERE id = ?', [book.id]);
      return json({ ok: true });
    }
    const body = await readJson(request);
    const pct = 'progress' in body ? progress(body.progress) : undefined;
    // Saying how far in you are means you've started: a Want to read book goes to Reading now.
    const where = shelf(body.shelf, pct && book.shelf === 'want' ? 'reading' : book.shelf);
    const [finishedDay, yearOnly] = 'finishedOn' in body ? finish(body.finishedOn, now) : [null, null];
    if (where !== book.shelf) await move(db, book, where, now, where === 'read' ? (finishedDay ?? today(now)) : null, yearOnly);
    const next = {
      rating_halves: 'rating' in body ? rating(body.rating) : book.rating_halves,
      note: 'note' in body ? text(body.note, 'What you thought', { max: NOTE_MAX }) : book.note,
    };
    await db.run('UPDATE reader_books SET rating_halves = ?, note = ?, updated_at = ? WHERE id = ?', [
      next.rating_halves,
      next.note,
      now,
      book.id,
    ]);
    // A favourite is a read book you'd hand to a friend; leaving Read takes it off (move, below).
    if ('favourite' in body) {
      if (where !== 'read' && body.favourite) throw new ValidationError('Only books you’ve read can be favorites');
      await db.run('UPDATE reader_books SET favourite = ? WHERE id = ?', [
        body.favourite && where === 'read' ? 1 : null,
        book.id,
      ]);
    }
    if (pct !== undefined) await db.run('UPDATE reader_books SET progress = ?, updated_at = ? WHERE id = ?', [pct, now, book.id]);
    if ('finishedOn' in body && where === 'read' && where === book.shelf)
      await db.run('UPDATE reader_books SET finished_on = ?, finished_year_only = ? WHERE id = ?', [
        finishedDay ?? today(now),
        finishedDay ? yearOnly : null,
        book.id,
      ]);
    return json({ book: show(await db.first('SELECT * FROM reader_books WHERE id = ?', [book.id])) });
  }

  // Settings › Your reading page, drawn with the page instead of after it (UX-02): who can see your books and the page's
  // address, the same as /api/me/books gives, without the books.
  if (path === '/api/me/reader' && method === 'GET') {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    const row = await ensureReader(db, me, readerId, now, env);
    // Only the caller's own reader: never stored on the way (Forge).
    return json({ reader: { ...readerInfo(row, url.origin), saved: !row.fresh } }, 200, {
      'cache-control': 'private, no-store',
      vary: 'Cookie',
    });
  }

  if (path === '/api/me/reader' && method === 'PATCH') {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    const body = await readJson(request);
    const row = await readerRow(db, readerId, env);
    const handle = 'handle' in body ? cleanHandle(body.handle) : (row.handle ?? (await suggestHandle(db, me.name, readerId)));
    const taken = await db.first('SELECT id FROM readers WHERE handle = ? AND id != ?', [handle, readerId]);
    if (taken) throw new HttpError(409, `Someone already uses @${handle}. Try another.`);
    const isPublic = 'public' in body ? (body.public ? 1 : 0) : row.public ? 1 : 0;
    const shareNotes = 'shareNotes' in body ? (body.shareNotes ? 1 : 0) : row.share_notes ? 1 : 0;
    // Any choice here, or { noticeSeen: true } from My Shelf's notice, means the member knows: the notice goes.
    await db.run(
      `INSERT INTO readers (id, handle, public, share_notes, public_notice, updated_at) VALUES (?, ?, ?, ?, 0, ?)
       ON CONFLICT (id) DO UPDATE SET handle = excluded.handle, public = excluded.public, share_notes = excluded.share_notes,
         public_notice = 0, updated_at = excluded.updated_at`,
      [readerId, handle, isPublic, shareNotes, now],
    );
    return json({
      reader: { ...readerInfo({ handle, public: isPublic, share_notes: shareNotes }, url.origin), saved: true },
    });
  }

  // Your reading goal for a year: set, change, or remove it (target null). Only the number is kept.
  if (path === '/api/me/goal' && method === 'PUT') {
    const me = await requireAccount(db, request, now);
    const readerId = await readerIdFor(db, me);
    const body = await readJson(request);
    const year = Number(body.year);
    if (!goalYears(now).includes(year)) throw new ValidationError('Pick this year, last year or next year.');
    if (body.target === null) {
      await db.run('DELETE FROM reader_goals WHERE reader_id = ? AND year = ?', [readerId, year]);
      return json({ goal: null, goals: await goalsOf(db, readerId, now) });
    }
    const target = Number(body.target);
    if (!Number.isInteger(target) || target < 1 || target > 365)
      throw new ValidationError('A goal is a whole number of books, from 1 to 365.');
    await db.run(
      `INSERT INTO reader_goals (reader_id, year, target, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (reader_id, year) DO UPDATE SET target = excluded.target, updated_at = excluded.updated_at`,
      [readerId, year, target, now],
    );
    return json({ goal: { year, target }, goals: await goalsOf(db, readerId, now) });
  }

  const page = path.match(/^\/api\/readers\/([A-Za-z0-9-]{1,40})$/);
  if (page && method === 'GET') {
    const viewer = await currentMember(db, request, now);
    const row = await db.first('SELECT * FROM readers WHERE handle = ?', [page[1].toLowerCase()]);
    const viewerReader = row && viewer ? await readerIdFor(db, viewer) : null;
    const own = Boolean(row && viewerReader === row.id);
    // A private Stoa shows reader pages only to people signed in to it.
    // An account waiting to be erased has no page meanwhile, as if it were gone (account-delete.js).
    const waiting = row && !own && (await db.first('SELECT 1 FROM account_deletions WHERE reader_id = ?', [row.id]));
    const publicSeen = row && row.public && (viewer || !(env.PRIVATE === true || env.PRIVATE === 'true'));
    // A private page is still open to people who share a club with its reader.
    const clubSeen = row && !own && !publicSeen && !waiting && (await shareAClub(db, viewerReader, row.id));
    const visible = row && !waiting && (own || publicSeen || clubSeen);
    if (!visible) throw new HttpError(404, 'There’s no public reader page here by that name');
    const person = await db.first(
      'SELECT name, photo, bio, topics FROM members WHERE reader_id = ? ORDER BY (id = reader_id) DESC, joined_at DESC LIMIT 1',
      [row.id],
    );
    if (!person) throw new HttpError(404, 'There’s no public reader page here by that name');
    const notes = own || Boolean(row.share_notes);
    return json(
      {
        reader: {
          handle: row.handle,
          public: Boolean(row.public),
          own,
          // 'club' when the page is private and you see it because you share a club with its reader.
          seenAs: own ? 'own' : clubSeen ? 'club' : 'public',
          name: person.name,
          photo: person.photo,
          bio: person.bio,
          topics: person.topics ? JSON.parse(person.topics) : [],
        },
        // The reader's goals (UX audit row 5): public with the page, so whoever sees the shelf sees the goal.
        goals: await goalsOf(db, row.id, now),
        // Did not finish is for you: a public page shows what you read, are reading and want to read.
        // A rating is only ever yours (WS-36): others see that you read a book, never what you gave it.
        books: (await booksOf(db, row.id))
          .filter((b) => own || b.shelf !== 'dnf')
          .map(show)
          // What you read, not when you added it or last touched it (Forge on #699).
          .map((b) =>
            own ? b : { ...b, rating: null, startedAt: null, addedAt: null, updatedAt: null, note: notes ? b.note : null },
          ),
      },
      200,
      { 'cache-control': 'private, no-store', vary: 'Cookie' },
    );
  }

  return null;
}

async function lastPosition(db, readerId) {
  const r = await db.first("SELECT MAX(position) AS p FROM reader_books WHERE reader_id = ? AND shelf = 'want'", [readerId]);
  return r?.p === null || r?.p === undefined ? 0 : r.p + 1;
}

/** How far into a book, a whole percentage from 0 to 100, or null to clear it. */
export function progress(value) {
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new ValidationError('Progress goes from 0 to 100');
  return Math.round(n);
}

/** Moves a book to another shelf: the end of the want list, or into the log on the day finished. */
async function move(db, book, where, now, finishedOn, yearOnly = null) {
  await db.run(
    'UPDATE reader_books SET shelf = ?, position = ?, finished_on = ?, finished_year_only = ?, favourite = CASE WHEN ? THEN favourite END, started_at = ?, progress = CASE WHEN ? THEN NULL ELSE progress END, updated_at = ? WHERE id = ?',
    [
      where,
      where === 'want' ? await lastPosition(db, book.reader_id) : null,
      where === 'read' ? finishedOn : null,
      where === 'read' ? yearOnly : null,
      where === 'read' ? 1 : 0,
      where === 'reading' ? now : null,
      // Back on Want to read, it hasn't been started: its progress goes.
      where === 'want' ? 1 : 0,
      now,
      book.id,
    ],
  );
}
