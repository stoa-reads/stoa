// Explore: clubs that chose to be public, for readers looking for people to read with. Every club is
// private unless an organizer makes it public (Club settings, or when starting it). A private club is
// never listed and can only be joined with its invite link. Only on a hosted Stoa's own address: a
// self-hosted Stoa has one club, and a club's own address (club-sites.js) shows only that club.
//   GET  /api/explore?q=           public clubs, anyone may look: what they read, when they meet next
//   GET  /api/explore/:id          one public club, for its page
//   POST /api/explore/:id/join     signed in: join a public club as yourself -> signed in to it
//
// A public club shows its name, tagline, how many members it has, what it's reading, what it has
// read and when it next meets (and whether that's online). Never who its members are, its welcome
// note, where it meets, its talk or its reviews: those stay for members.

import { currentMember } from './auth.js';
import { enterClub, inClub } from './accounts.js';
import { getClub, isBlocked, pickMode, publicClub, publicMember } from './club.js';
import { coverPath } from './covers.js';
import { currentRead } from './books.js';
import { clientIp, hit, HOUR } from './limits.js';
import { isHosted } from './signup.js';
import { HttpError } from './validate.js';

export const VISIBILITIES = ['private', 'public'];

/** Whether a club is listed on Explore. Every club is private until an organizer says otherwise. */
export const visibility = (club) => (club?.visibility === 'public' ? 'public' : 'private');

/** The column value for a visibility from a request: 'public', or NULL for private. */
export function visibilityValue(value) {
  if (!VISIBILITIES.includes(value)) throw new HttpError(400, 'A club is either public or private');
  return value === 'public' ? 'public' : null;
}

const LIST_LIMIT = 60;
const RECENT_READS = 8;

const book = (b) =>
  b ? { id: b.id, title: b.title, authors: b.authors ? JSON.parse(b.authors) : [], cover: coverPath('book', b) } : null;

/** The clubs the signed-in person belongs to, by club id, with the membership that's theirs there. */
async function yourMemberships(db, me) {
  if (!me) return new Map();
  const rows = me.reader_id
    ? await db.all('SELECT id, club_id FROM members WHERE reader_id = ?', [me.reader_id])
    : [{ id: me.id, club_id: me.club_id }];
  return new Map(rows.filter((r) => r.club_id).map((r) => [r.club_id, r.id]));
}

/** What a public club shows anyone. `full` adds what its own page has room for. */
async function summary(db, club, { now, mine, full = false }) {
  const members = (await db.first('SELECT COUNT(*) AS n FROM members WHERE club_id = ?', [club.id])).n;
  const currentId = await currentRead(db, club.id, now);
  const reading = currentId && (await db.first('SELECT id, title, authors, cover_url FROM books WHERE id = ?', [currentId]));
  const next = await db.first(
    "SELECT starts_at, video_url, place FROM gatherings WHERE club_id = ? AND status = 'set' AND cancelled_at IS NULL AND starts_at > ? ORDER BY starts_at LIMIT 1",
    [club.id, now],
  );
  const met = (
    await db.first("SELECT COUNT(*) AS n FROM gatherings WHERE club_id = ? AND status = 'held' AND cancelled_at IS NULL", [
      club.id,
    ])
  ).n;
  const reads = await db.all(
    `SELECT id, title, authors, cover_url FROM books WHERE club_id = ? AND status = 'read' AND hidden_at IS NULL ORDER BY created_at DESC LIMIT ${full ? RECENT_READS : 3}`,
    [club.id],
  );
  const readCount = (
    await db.first("SELECT COUNT(*) AS n FROM books WHERE club_id = ? AND status = 'read' AND hidden_at IS NULL", [club.id])
  ).n;
  const memberId = mine.get(club.id);
  return {
    id: club.id,
    name: club.name,
    tagline: club.tagline || null,
    timezone: club.timezone,
    members,
    reading: book(reading),
    // When it meets next, and only whether it's online: never the place, which may be someone's home.
    next: next ? { startsAt: next.starts_at, online: Boolean(next.video_url) && !next.place } : null,
    met,
    read: readCount,
    recent: reads.map(book),
    ...(full ? { pickMode: pickMode(club), since: club.created_at } : {}),
    // Signed in and already in it: the membership to open instead of joining.
    ...(memberId ? { you: memberId } : {}),
  };
}

/** Rows grouped by club, in the order the query returned them. */
function byClub(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.club_id)) map.set(r.club_id, []);
    map.get(r.club_id).push(r);
  }
  return map;
}

/**
 * The same as summary() for every club on the list, in five queries however many clubs there are
 * (summary() takes about seven per club, and a list has up to LIST_LIMIT). `clubs` rows carry
 * `members` from the list query. test/explore.test.js checks the two agree.
 */
async function summaries(db, clubs, { now, mine }) {
  if (!clubs.length) return [];
  const ids = clubs.map((c) => c.id);
  const inIds = `(${ids.map(() => '?').join(', ')})`;
  // What each club is reading: as currentRead() in books.js, its book on the next gathering, else
  // the book picked first.
  const viaGathering = byClub(
    await db.all(
      `SELECT g.club_id, b.id, b.title, b.authors, b.cover_url FROM gatherings g JOIN books b ON b.id = g.book_id
       WHERE g.club_id IN ${inIds} AND g.cancelled_at IS NULL AND b.status = 'up_next'
         AND (g.status = 'proposing' OR (g.status = 'set' AND COALESCE(g.ends_at, g.starts_at) > ?))
       ORDER BY g.club_id, g.status = 'proposing', g.starts_at, g.created_at`,
      [...ids, now],
    ),
  );
  const upNext = byClub(
    await db.all(
      `SELECT club_id, id, title, authors, cover_url FROM books WHERE club_id IN ${inIds} AND status = 'up_next'
       ORDER BY club_id, COALESCE(up_next_at, created_at), created_at`,
      ids,
    ),
  );
  const next = byClub(
    await db.all(
      `SELECT club_id, starts_at, video_url, place FROM gatherings
       WHERE club_id IN ${inIds} AND status = 'set' AND cancelled_at IS NULL AND starts_at > ?
       ORDER BY club_id, starts_at`,
      [...ids, now],
    ),
  );
  const met = new Map(
    (
      await db.all(
        `SELECT club_id, COUNT(*) AS n FROM gatherings WHERE club_id IN ${inIds} AND status = 'held' AND cancelled_at IS NULL
         GROUP BY club_id`,
        ids,
      )
    ).map((r) => [r.club_id, r.n]),
  );
  const reads = byClub(
    await db.all(
      `SELECT club_id, id, title, authors, cover_url FROM books WHERE club_id IN ${inIds} AND status = 'read' AND hidden_at IS NULL
       ORDER BY club_id, created_at DESC`,
      ids,
    ),
  );
  return clubs.map((club) => {
    const reading = viaGathering.get(club.id)?.[0] || upNext.get(club.id)?.[0] || null;
    const soon = next.get(club.id)?.[0];
    const read = reads.get(club.id) || [];
    const memberId = mine.get(club.id);
    return {
      id: club.id,
      name: club.name,
      tagline: club.tagline || null,
      timezone: club.timezone,
      members: club.members,
      reading: book(reading),
      next: soon ? { startsAt: soon.starts_at, online: Boolean(soon.video_url) && !soon.place } : null,
      met: met.get(club.id) || 0,
      read: read.length,
      recent: read.slice(0, 3).map(book),
      ...(memberId ? { you: memberId } : {}),
    };
  });
}

export const forTests = { summary, summaries };

/** Handles /api/explore, or returns null when the path isn't it. */
export async function handleExplore(request, db, { json, env = {}, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '/api/explore' && !path.startsWith('/api/explore/')) return null;
  // Only the hosted Stoa's own address has clubs to explore.
  if (!isHosted(env) || env.HOME_CLUB) throw new HttpError(404, 'Not found');
  const method = request.method;
  const now = clock();

  if (path === '/api/explore' && method === 'GET') {
    const me = await currentMember(db, request, now);
    const mine = await yourMemberships(db, me);
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    // Clubs with a gathering coming up first, then the busiest, then the newest.
    const clubs = await db.all(
      `SELECT c.*,
         (SELECT MIN(starts_at) FROM gatherings g WHERE g.club_id = c.id AND g.status = 'set' AND g.cancelled_at IS NULL AND g.starts_at > ?) AS next_at,
         (SELECT COUNT(*) FROM members m WHERE m.club_id = c.id) AS members
       FROM clubs c
       WHERE c.visibility = 'public' ${q ? "AND (c.name LIKE ? ESCAPE '\\' OR c.tagline LIKE ? ESCAPE '\\')" : ''}
       ORDER BY next_at IS NULL, members DESC, c.created_at DESC
       LIMIT ${LIST_LIMIT}`,
      q ? [now, like, like] : [now],
    );
    return json({ clubs: await summaries(db, clubs, { now, mine }) });
  }

  const one = path.match(/^\/api\/explore\/([A-Za-z0-9]+)(\/join)?$/);
  if (!one) throw new HttpError(404, 'Not found');
  const club = await getClub(db, one[1]);
  // A private club answers the same as one that doesn't exist.
  if (!club || visibility(club) !== 'public') throw new HttpError(404, 'This club isn’t public, or no longer exists.');

  if (!one[2] && method === 'GET') {
    const me = await currentMember(db, request, now);
    return json({ club: await summary(db, club, { now, mine: await yourMemberships(db, me), full: true }) });
  }

  if (one[2] && method === 'POST') {
    await hit(db, [{ key: `explore-join:ip:${clientIp(request)}`, max: 30, windowMs: HOUR }], now);
    const me = await currentMember(db, request, now);
    if (!me) throw new HttpError(401, 'Sign in or create an account to join');
    if ((await yourMemberships(db, me)).has(club.id) || (inClub(me) && me.club_id === club.id))
      throw new HttpError(409, 'You’re already in this club.', 'member');
    // An older membership under the same email that isn't linked to this account (see accounts.js).
    if (me.email && (await db.first('SELECT 1 FROM members WHERE club_id = ? AND email = ?', [club.id, me.email])))
      throw new HttpError(409, 'You’re already in this club with that email. Sign out, then sign in to it.');
    // Kept out by an organizer: no invite was used here, so say it plainly (S-A12).
    if (await isBlocked(db, club.id, me.email)) throw new HttpError(403, 'You can’t join this club.');
    const { member, cookie } = await enterClub(db, me, club, 'member', now, request);
    return json(
      { club: publicClub(club, member), member: publicMember(member, member) },
      201,
      cookie ? { 'set-cookie': cookie } : {},
    );
  }

  throw new HttpError(405, 'Method not allowed');
}
