// What a reader tells Stoa about books, for recommendations (stoa-research discovery-loop/rec/SIGNALS.md).
// Each signal is its own kind and means only what it says: a book being shown isn't interest, an
// open isn't satisfaction, finishing a book isn't liking it, and a club's pick isn't everyone's.
//
//   POST   /api/me/signals            { events: [{ kind: 'shown'|'opened'|'saved', book, surface?, recId? }] }
//   DELETE /api/me/signals/saved/:book  take back the newest save of that book (Undo)
//   PUT    /api/me/opinions/:book     { opinion: 'like'|'dislike', reasons? }   replaces any earlier one
//   DELETE /api/me/opinions/:book     no opinion again (the row is deleted)
//   PUT    /api/me/dismissals/:book   { reason, topic? }   "not for me", with why
//   DELETE /api/me/dismissals/:book   undo it (the row is deleted)
//   GET    /api/me/taste              everything here that Stoa holds about you
//   PATCH  /api/me/taste              { more?, less?, explore?, personalize?, tune?: { era?, depth?, length? } }
//   POST   /api/me/taste/reset        deletes your events, opinions, dismissals and more/less topics;
//                                     keeps your personalise and explore switches and club sharing
//   PATCH  /api/me/club-taste         { share } whether your leanings may shape this club's picks
//
// Your own books and ratings (reading.js) are signals too, read where they are, never copied here.
// A club's profile (clubProfile) uses only what the club can already see, plus the leanings of
// members who chose to share them, and only once at least three have. It never returns anything
// about one member, so nothing private can reach an explanation shown to the group.

import { randomId } from './auth.js';
import { requireAccount } from './club.js';
import { DAY, hit } from './limits.js';
import { pickById } from './picks.js';
import { readerIdFor } from './reading.js';
import { isFromSite } from './site-session.js';
import { isOneSite } from './one-site.js';
import { countable } from './club-count-rules.js';
import { HttpError, ValidationError, readJson, text } from './validate.js';
import { GENRE_IDS, genresFromSubjects, subjectsFromGenres } from './genre-taste.js';

/** The catalog's subjects (stoareads-website scripts/catalog.mjs CATALOG_SUBJECTS). */
export const SUBJECTS = [
  'history',
  'science',
  'biography',
  'philosophy',
  'thinking',
  'economics',
  'politics',
  'technology',
  'health',
  'nature',
  'craft',
  'religion',
  'arts',
  'society',
  'travel',
  // WS-46: the 13th subject (SPEC-PRE-SPRINT §I.2), so it can be picked.
  'business',
];
export const EVENT_KINDS = ['shown', 'opened', 'saved'];
export const DISMISS_REASONS = [
  'read_already',
  'not_now',
  'not_interested_topic',
  'not_interested_book',
  'too_long',
  'too_academic',
  'too_light',
];
export const OPINION_REASONS = ['writing', 'ideas', 'research', 'too_long', 'too_academic', 'too_light', 'biased', 'outdated'];
const STYLE_REASONS = new Set(['too_long', 'too_academic', 'too_light']);
/** The reasons a recommendation shown to a whole club may give. Nothing here is about one member. */
export const GROUP_REASON_CODES = [
  'club_read_similar',
  'club_nominated_topic',
  'members_lean_topic',
  'public_evidence',
  'new_release',
  'fits_constraints',
  'matches_request', // fits what the club asked for
  'stoa_pick', // on one of Stoa's hand-picked shelves
];
/** Personal leanings shape a club's picks only once this many members share them. */
export const MIN_SHARING = 3;
/** How long events are kept (limits.js sweep deletes older ones). */
export const EVENT_DAYS = 180;
export const EXPOSURE_DAYS = 90;
export const SNOOZE_DAYS = 30;
const MAX_EVENTS = 50;
const SURFACE = /^[a-z][a-z0-9-]{0,39}$/;

// Starting weights (Rhea tunes them in the engine; these only say how strong each kind is).
export const WEIGHTS = {
  saved: 0.5,
  reading: 0.6,
  completed: 0.3,
  like: 1,
  dislike: -1,
  softLike: 0.6,
  softDislike: -0.6,
  more: 1,
  less: -1,
  dismissTopic: -0.5,
  dismissBook: -0.1,
  clubSelected: 0.5,
  clubNominated: 0.2,
};

/**
 * A book's key everywhere: w:<catalog work id>, p:<hand-picked id>, or t:<title>|<first author>
 * for a book that's only on someone's own list. The app never makes up a w: id.
 */
const REF = /^(?:[wp]:[a-z0-9][a-z0-9-]{0,99}|t:[a-z0-9-]{1,120}\|[a-z0-9-]{0,80})$/;
// A malformed escape in the path ("%E0%A4%A") is a bad key, not a server error (Sage, #170).
const decoded = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

export function bookRef(value) {
  if (typeof value !== 'string' || !REF.test(value)) throw new ValidationError('That isn’t a book Stoa knows');
  return value;
}

const slug = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);

/**
 * A looser key for matching a reader's own entry to a catalog work: the title before any subtitle, and the first
 * author's surname. "Christopher R. Browning" and "Christopher Browning" agree; so do "SPQR" and "SPQR: A History".
 */
export function looseRef(title, authors) {
  let first = '';
  try {
    const list = typeof authors === 'string' ? JSON.parse(authors) : authors;
    first = Array.isArray(list) ? list[0] || '' : '';
  } catch {}
  const main = slug(String(title || '').split(/[:(]/)[0]);
  const surname = slug(first).split('-').filter(Boolean).at(-1) || '';
  return main && surname ? `l:${main}|${surname}` : null;
}

/** The t: key for a book known only by its title and authors (a reader's own list, a club's shelf). */
export function titleRef(title, authors) {
  let first = '';
  try {
    const list = typeof authors === 'string' ? JSON.parse(authors) : authors;
    first = Array.isArray(list) ? list[0] || '' : '';
  } catch {}
  return `t:${slug(title) || 'untitled'}|${slug(first).slice(0, 80)}`;
}

function subject(value, field = 'Topic') {
  if (!SUBJECTS.includes(value)) throw new ValidationError(`${field} must be one of Stoa’s subjects`);
  return value;
}

function subjects(value, field) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > SUBJECTS.length) throw new ValidationError(`${field} must be a list of subjects`);
  return [...new Set(value.map((v) => subject(v, field)))];
}

function genres(value, field) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > GENRE_IDS.length) throw new ValidationError(`${field} must be a list of genres`);
  for (const v of value) if (!GENRE_IDS.includes(v)) throw new ValidationError(`${field} must be one of Stoa’s genres`);
  return GENRE_IDS.filter((g) => value.includes(g));
}

const parse = (s, fallback) => {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
};

const TASTE_SQL = 'SELECT * FROM reader_taste WHERE reader_id = ?';

/** The ranking dials (L6): era, depth and length, each an integer from -2 to 2; 0 is Stoa's own order. */
export const TUNE_KEYS = ['era', 'depth', 'length'];
export const NO_TUNE = Object.freeze({ era: 0, depth: 0, length: 0 });

/** A stored tune, read leniently: anything unknown or out of range counts as 0. */
export function readTune(text) {
  const raw = parse(text, null);
  const out = { ...NO_TUNE };
  if (raw && typeof raw === 'object')
    for (const k of TUNE_KEYS) if (Number.isInteger(raw[k]) && Math.abs(raw[k]) <= 2) out[k] = raw[k];
  return out;
}

/** A tune sent by the reader, checked strictly: only the three keys, integers from -2 to 2. Partial is fine. */
export function checkTune(body, current = NO_TUNE) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('Send the dials as an object');
  const next = { ...current };
  for (const [k, v] of Object.entries(body)) {
    if (!TUNE_KEYS.includes(k)) throw new ValidationError(`There is no dial called ${String(k).slice(0, 20)}`);
    if (!Number.isInteger(v) || v < -2 || v > 2) throw new ValidationError(`${k} must be a whole number from -2 to 2`);
    next[k] = v;
  }
  return next;
}

/** True once the reader has chosen genres (either column set), not only subjects. */
const genresChosen = (row) => row?.more_genres != null || row?.less_genres != null;

async function taste(db, readerId, row) {
  if (row === undefined) row = await db.first(TASTE_SQL, [readerId]);
  const more = parse(row?.more, []);
  const less = parse(row?.less, []);
  // Genres the reader chose, else the ones their subjects stand for (display only; Less wins a tie).
  const chosen = genresChosen(row);
  const lessGenres = chosen ? parse(row?.less_genres, []) : genresFromSubjects(less);
  const moreGenres = chosen ? parse(row?.more_genres, []) : genresFromSubjects(more).filter((g) => !lessGenres.includes(g));
  return {
    more,
    less,
    moreGenres,
    lessGenres,
    explore: Boolean(row?.explore),
    personalize: row ? Boolean(row.personalize) : true,
    tune: readTune(row?.tune),
  };
}

/**
 * A book key's real title and first author, where Stoa has them: a pick from BOOKS.md, or a book
 * on the reader's own list. Null otherwise (a catalog id the app can't look up): the page then
 * shows the key's words, never a guessed author (DR-3).
 */
async function bookNames(db, readerId) {
  const own = new Map();
  for (const b of await db.all('SELECT title, authors FROM reader_books WHERE reader_id = ?', [readerId]))
    own.set(titleRef(b.title, b.authors), { title: b.title, author: parse(b.authors, [])[0] || '' });
  return (ref) => {
    const pick = ref.startsWith('p:') ? pickById.get(ref.slice(2)) : null;
    const book = pick ? { title: pick.title, author: pick.authors[0] || '' } : own.get(ref);
    return book ? (book.author ? `${book.title}, ${book.author}` : book.title) : null;
  };
}

/** Everything of a reader's in this module's tables. Erased with their books (reading.js). */
export const SIGNAL_TABLES = ['reader_events', 'reader_opinions', 'reader_dismissals', 'reader_taste'];
export const forgetSignals = (readerId) => SIGNAL_TABLES.map((t) => [`DELETE FROM ${t} WHERE reader_id = ?`, [readerId]]);

/**
 * What the engine knows of one reader. Pure reads, no model calls. `topicOf(ref)` (the engine's,
 * from the catalog) turns books into subjects; without it only the stated topics count.
 */
export async function readerProfile(db, readerId, { now = Date.now(), topicOf = () => null } = {}) {
  // All five reads in one go: on D1 that is one round trip, not five in a row (Forge, WS-9).
  const [tasteRows, own, opinions, dismissals, events] = await db.readMany([
    [TASTE_SQL, [readerId]],
    ['SELECT title, authors, shelf, rating_halves FROM reader_books WHERE reader_id = ?', [readerId]],
    ['SELECT book_ref, opinion, reasons FROM reader_opinions WHERE reader_id = ?', [readerId]],
    ['SELECT book_ref, reason, topic, until FROM reader_dismissals WHERE reader_id = ?', [readerId]],
    [
      `SELECT book_ref, kind, COUNT(*) AS n, MAX(created_at) AS last FROM reader_events
        WHERE reader_id = ? AND created_at > ? AND kind IN ('shown', 'opened') GROUP BY book_ref, kind`,
      [readerId, now - EXPOSURE_DAYS * DAY],
    ],
  ]);
  const t = await taste(db, readerId, tasteRows[0] ?? null);
  const topics = Object.fromEntries(SUBJECTS.map((s) => [s, 0]));
  const authors = {};
  const books = new Map(); // ref -> weight, from shelves, ratings and opinions
  const exclude = new Set();
  const snoozed = [];
  const style = {};
  const add = (ref, w) => books.set(ref, (books.get(ref) || 0) + w);

  const opinionOf = new Map(opinions.map((o) => [o.book_ref, o]));
  for (const b of own) {
    const ref = titleRef(b.title, b.authors);
    exclude.add(ref);
    // Did not finish: not offered again, but no signal either way until the engine has a weight for
    // it (any engine change goes through argmax-books first).
    if (b.shelf === 'dnf') continue;
    add(ref, b.shelf === 'want' ? WEIGHTS.saved : b.shelf === 'reading' ? WEIGHTS.reading : WEIGHTS.completed);
    // An opinion, when there is one, says more than stars do.
    if (!opinionOf.has(ref) && b.rating_halves) {
      if (b.rating_halves >= 8) add(ref, WEIGHTS.softLike);
      else if (b.rating_halves <= 4) add(ref, WEIGHTS.softDislike);
    }
  }
  for (const o of opinions) {
    add(o.book_ref, o.opinion === 'like' ? WEIGHTS.like : WEIGHTS.dislike);
    for (const r of parse(o.reasons, [])) if (STYLE_REASONS.has(r)) style[r] = (style[r] || 0) + 1;
    const first = o.book_ref.startsWith('t:') ? o.book_ref.split('|')[1] : null;
    if (first) authors[first] = (authors[first] || 0) + (o.opinion === 'like' ? 1 : -1);
  }
  for (const d of dismissals) {
    if (d.reason === 'not_now') {
      if (d.until > now) snoozed.push({ book: d.book_ref, until: d.until });
      continue;
    }
    if (STYLE_REASONS.has(d.reason)) {
      style[d.reason] = (style[d.reason] || 0) + 1;
      continue;
    }
    exclude.add(d.book_ref);
    if (d.reason === 'not_interested_topic' && d.topic) topics[d.topic] += WEIGHTS.dismissTopic;
    if (d.reason === 'not_interested_book') add(d.book_ref, WEIGHTS.dismissBook);
  }
  for (const [ref, w] of books) {
    const s = topicOf(ref);
    if (SUBJECTS.includes(s)) topics[s] += w;
  }
  for (const s of t.more) topics[s] += WEIGHTS.more;
  for (const s of t.less) topics[s] += WEIGHTS.less;
  for (const s of SUBJECTS) if (!topics[s]) delete topics[s];

  // Exposure only: shown and opened never raise a topic or a book.
  const exposure = {};
  for (const e of events) {
    const x = (exposure[e.book_ref] ??= { shown: 0, opened: 0, lastShown: null });
    x[e.kind] = e.n;
    if (e.kind === 'shown') x.lastShown = e.last;
  }
  return {
    personalize: t.personalize,
    explore: t.explore,
    // The reader's own asks, as they set them: For you's tuned order reads these (L6). Never sent to a model.
    more: t.more,
    less: t.less,
    // The genres the reader chose on the genre dials (G4), or null when they never chose any: For you's tuned order
    // then ranks by genre (engine 36). The display genres taste() derives from subjects never reach the ranking.
    genres: genresChosen(tasteRows[0]) ? { more: t.moreGenres, less: t.lessGenres } : null,
    tune: t.tune,
    topics,
    authors,
    books: Object.fromEntries(books),
    exclude: [...exclude],
    snoozed,
    style,
    exposure,
  };
}

/**
 * A club's leanings, as aggregates only. What the club can already see (its picks, nominations and
 * shelf) always counts; members' own leanings count only for those who shared them, only once
 * MIN_SHARING have, and each member's are scaled to the same size first, so one busy member weighs
 * no more than anyone else: at most 1/N of any topic, N being the members who shared.
 */
export async function clubProfile(db, clubId, { now = Date.now(), topicOf = () => null } = {}) {
  const topics = {};
  const bump = (s, w) => SUBJECTS.includes(s) && (topics[s] = (topics[s] || 0) + w);
  const exclude = new Set();
  const selected = [];
  const nominatedTopics = new Set();
  const books = await db.all('SELECT title, authors, status, nominated_by FROM books WHERE club_id = ?', [clubId]);
  const nominations = new Set(); // one per nominator and topic, however many books they pitch
  for (const b of books) {
    const ref = titleRef(b.title, b.authors);
    const s = topicOf(ref);
    if (b.status === 'nominated') {
      if (s) nominatedTopics.add(s);
      const key = `${b.nominated_by || ''}|${s}`;
      if (!nominations.has(key)) {
        nominations.add(key);
        bump(s, WEIGHTS.clubNominated);
      }
      continue;
    }
    exclude.add(ref);
    selected.push(ref);
    bump(s, WEIGHTS.clubSelected);
  }

  const members = await db.all('SELECT reader_id, share_taste FROM members WHERE club_id = ?', [clubId]);
  const sharing = [...new Set(members.filter((m) => m.share_taste && m.reader_id).map((m) => m.reader_id))];
  const leanings = [];
  for (const r of sharing) {
    const p = await readerProfile(db, r, { now, topicOf });
    if (!p.personalize) continue;
    const size = Object.values(p.topics).reduce((a, v) => a + Math.abs(v), 0);
    if (size) leanings.push(Object.fromEntries(Object.entries(p.topics).map(([s, v]) => [s, v / size])));
  }
  const shared = leanings.length >= MIN_SHARING;
  if (shared)
    for (const l of leanings) for (const [s, v] of Object.entries(l)) topics[s] = (topics[s] || 0) + v / leanings.length;

  const reasonCodes = ['fits_constraints', 'public_evidence', 'new_release'];
  if (selected.length) reasonCodes.push('club_read_similar');
  if (nominatedTopics.size) reasonCodes.push('club_nominated_topic');
  if (shared) reasonCodes.push('members_lean_topic');
  return {
    topics,
    exclude: [...exclude],
    selected,
    nominatedTopics: [...nominatedTopics],
    members: members.length,
    sharedMembers: shared ? leanings.length : `fewer than ${MIN_SHARING}`,
    reasonCodes,
  };
}

/** True when an explanation meant for a whole club uses only group-safe reasons. */
export const groupSafe = (reasons) =>
  Array.isArray(reasons) && reasons.every((r) => GROUP_REASON_CODES.includes(typeof r === 'string' ? r : r?.code));

export async function handleSignals(request, db, { json, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const one = path.match(/^\/api\/me\/(opinions|dismissals)\/([^/]+)$/);
  const unsave = path.match(/^\/api\/me\/signals\/saved\/([^/]+)$/);
  if (
    !one &&
    !unsave &&
    !['/api/me/signals', '/api/me/taste', '/api/me/taste/reset', '/api/me/club-taste', '/api/me/club-count'].includes(path)
  )
    return null;
  const now = clock();
  const me = await requireAccount(db, request, now);
  const readerId = await readerIdFor(db, me);

  if (path === '/api/me/signals' && method === 'POST') {
    const body = await readJson(request);
    if (!Array.isArray(body.events) || !body.events.length || body.events.length > MAX_EVENTS)
      throw new ValidationError(`Send 1 to ${MAX_EVENTS} events`);
    const events = body.events.map((e) => {
      if (!e || !EVENT_KINDS.includes(e.kind)) throw new ValidationError('Each event is shown, opened or saved');
      const surface = e.surface ?? null;
      if (surface !== null && (typeof surface !== 'string' || !SURFACE.test(surface)))
        throw new ValidationError('Surface must be a short name');
      return [e.kind, bookRef(e.book), surface, text(e.recId, 'Recommendation id', { max: 64 })];
    });
    // Personalisation off: nothing new is kept.
    if (!(await taste(db, readerId)).personalize) return json({ recorded: 0 });
    await hit(db, [{ key: `signals:${readerId}`, max: 120, windowMs: 60 * 60 * 1000 }], now);
    await db.batch(
      events.map(([kind, ref, surface, recId]) => [
        'INSERT INTO reader_events (id, reader_id, book_ref, kind, surface, rec_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [randomId(16), readerId, ref, kind, surface, recId, now],
      ]),
    );
    return json({ recorded: events.length });
  }

  // Undo right after a save (Vera, #165): the save didn't happen, so its event goes too. Only the
  // newest one, so an earlier save of the same book still counts.
  if (unsave) {
    if (method !== 'DELETE') return null;
    const ref = bookRef(decoded(unsave[1]));
    await db.run(
      `DELETE FROM reader_events WHERE id = (SELECT id FROM reader_events WHERE reader_id = ? AND book_ref = ? AND kind = 'saved'
        ORDER BY created_at DESC, rowid DESC LIMIT 1)`,
      [readerId, ref],
    );
    return json({ ok: true });
  }

  if (one) {
    const ref = bookRef(decoded(one[2]));
    const table = one[1] === 'opinions' ? 'reader_opinions' : 'reader_dismissals';
    if (method === 'DELETE') {
      await db.run(`DELETE FROM ${table} WHERE reader_id = ? AND book_ref = ?`, [readerId, ref]);
      return json({ ok: true });
    }
    if (method !== 'PUT') return null;
    const body = await readJson(request);
    if (table === 'reader_opinions') {
      if (!['like', 'dislike'].includes(body.opinion)) throw new ValidationError('Opinion must be like or dislike');
      const reasons = body.reasons ?? [];
      if (!Array.isArray(reasons) || reasons.some((r) => !OPINION_REASONS.includes(r)))
        throw new ValidationError('Unknown reason');
      await db.run(
        `INSERT INTO reader_opinions (reader_id, book_ref, opinion, reasons, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(reader_id, book_ref) DO UPDATE SET opinion = excluded.opinion, reasons = excluded.reasons,
           updated_at = excluded.updated_at`,
        [readerId, ref, body.opinion, JSON.stringify([...new Set(reasons)]), now],
      );
      return json({ book: ref, opinion: body.opinion, reasons: [...new Set(reasons)] });
    }
    if (!DISMISS_REASONS.includes(body.reason)) throw new ValidationError('Choose why it isn’t for you');
    const topic = body.reason === 'not_interested_topic' ? subject(body.topic) : null;
    const until = body.reason === 'not_now' ? now + SNOOZE_DAYS * DAY : null;
    await db.run(
      `INSERT INTO reader_dismissals (reader_id, book_ref, reason, topic, until, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(reader_id, book_ref) DO UPDATE SET reason = excluded.reason, topic = excluded.topic,
         until = excluded.until, created_at = excluded.created_at`,
      [readerId, ref, body.reason, topic, until, now],
    );
    return json({ book: ref, reason: body.reason, topic, until });
  }

  // Through stoareads.com's binding, Your taste sees and sets only the subjects and dials: opinions, dismissals,
  // event counts, the switches and club sharing never cross it (siteAllowed).
  // In one-site mode stoareads.com is the member's own app, so nothing is trimmed (one-site.js).
  const site = isFromSite(request) && !isOneSite(request);
  // .com's Your taste: subjects, the dials and "Beyond your usual" (website #390, #395). Never personalize, opinions or events.
  const siteTaste = ({ more, less, moreGenres, lessGenres, tune, explore }) => ({
    more,
    less,
    moreGenres,
    lessGenres,
    tune,
    explore,
  });
  const SITE_FIELDS = ['more', 'less', 'moreGenres', 'lessGenres', 'tune', 'explore'];

  if (path === '/api/me/taste' && method === 'GET') {
    if (site) return json(siteTaste(await taste(db, readerId)));
    const events = await db.all('SELECT kind, COUNT(*) AS n FROM reader_events WHERE reader_id = ? GROUP BY kind ORDER BY kind', [
      readerId,
    ]);
    const name = await bookNames(db, readerId);
    return json({
      ...(await taste(db, readerId)),
      opinions: (
        await db.all('SELECT book_ref, opinion, reasons, updated_at FROM reader_opinions WHERE reader_id = ?', [readerId])
      ).map((o) => ({
        book: o.book_ref,
        name: name(o.book_ref),
        opinion: o.opinion,
        reasons: parse(o.reasons, []),
        updatedAt: o.updated_at,
      })),
      dismissals: (
        await db.all('SELECT book_ref, reason, topic, until, created_at FROM reader_dismissals WHERE reader_id = ?', [readerId])
      ).map((d) => ({
        book: d.book_ref,
        name: name(d.book_ref),
        reason: d.reason,
        topic: d.topic,
        until: d.until,
        at: d.created_at,
      })),
      events: Object.fromEntries(events.map((e) => [e.kind, e.n])),
      shareWithClub: Boolean(me.share_taste),
      countBooks: me.count_books === 1,
      countable: countable(me.club_id),
    });
  }

  if (path === '/api/me/taste' && method === 'PATCH') {
    const body = await readJson(request);
    if (site && Object.keys(body).some((k) => !SITE_FIELDS.includes(k)))
      throw new ValidationError('From stoareads.com, only more, less, moreGenres, lessGenres, tune and explore can be changed');
    const row = await db.first(TASTE_SQL, [readerId]);
    const t = await taste(db, readerId, row);
    const byGenre = body.moreGenres !== undefined || body.lessGenres !== undefined;
    if (byGenre && (body.more !== undefined || body.less !== undefined))
      throw new ValidationError('Send subjects or genres, not both');
    let more, less, moreGenres, lessGenres;
    if (byGenre) {
      // A genre is never in both. Both lists sent: they must not overlap. One sent: it wins over the stored other.
      moreGenres = genres(body.moreGenres, 'More') ?? t.moreGenres;
      lessGenres = genres(body.lessGenres, 'Less') ?? t.lessGenres;
      if (body.moreGenres !== undefined && body.lessGenres !== undefined) {
        if (moreGenres.some((g) => lessGenres.includes(g))) throw new ValidationError('A genre can’t be in both More and Less');
      } else if (body.lessGenres === undefined) lessGenres = lessGenres.filter((g) => !moreGenres.includes(g));
      else moreGenres = moreGenres.filter((g) => !lessGenres.includes(g));
      // The ranking still reads subjects: the reader's genre choice is stored as the subjects it stands for too.
      ({ more, less } = subjectsFromGenres(moreGenres, lessGenres));
    } else if (body.more === undefined && body.less === undefined) {
      ({ more, less, moreGenres, lessGenres } = t); // only the dials or switches: the lists stay as stored
    } else {
      // A subject is never in both: the list just sent wins, and "less" wins when both were sent.
      more = subjects(body.more, 'More') ?? t.more;
      less = subjects(body.less, 'Less') ?? t.less;
      if (body.less === undefined) less = less.filter((s) => !more.includes(s));
      else more = more.filter((s) => !less.includes(s));
      // Subjects sent the old way: genres go back to being shown from them (as taste() reads an unchosen row).
      lessGenres = genresFromSubjects(less);
      moreGenres = genresFromSubjects(more).filter((g) => !lessGenres.includes(g));
    }
    for (const k of ['explore', 'personalize'])
      if (body[k] !== undefined && typeof body[k] !== 'boolean') throw new ValidationError(`${k} must be true or false`);
    const next = {
      more,
      less,
      moreGenres,
      lessGenres,
      explore: body.explore ?? t.explore,
      personalize: body.personalize ?? t.personalize,
      tune: body.tune === undefined ? t.tune : checkTune(body.tune, t.tune),
    };
    await db.run(
      `INSERT INTO reader_taste (reader_id, more, less, more_genres, less_genres, explore, personalize, tune, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(reader_id) DO UPDATE SET more = excluded.more, less = excluded.less, more_genres = excluded.more_genres,
         less_genres = excluded.less_genres, explore = excluded.explore, personalize = excluded.personalize,
         tune = excluded.tune, updated_at = excluded.updated_at`,
      [
        readerId,
        JSON.stringify(next.more),
        JSON.stringify(next.less),
        // Genre columns: set by a genre choice, kept by a dials-only change, cleared by subjects sent the old way.
        ...(byGenre
          ? [JSON.stringify(next.moreGenres), JSON.stringify(next.lessGenres)]
          : body.more === undefined && body.less === undefined
            ? [row?.more_genres ?? null, row?.less_genres ?? null]
            : [null, null]),
        next.explore ? 1 : 0,
        next.personalize ? 1 : 0,
        JSON.stringify({ v: 1, ...next.tune }),
        now,
      ],
    );
    return json(site ? siteTaste(next) : next);
  }

  if (path === '/api/me/taste/reset' && method === 'POST') {
    // What Stoa learned goes; the reader's switches (personalise, explore) stay as they set them.
    await db.batch([
      ...forgetSignals(readerId).filter(([sql]) => !sql.includes('reader_taste')),
      [
        "UPDATE reader_taste SET more = '[]', less = '[]', more_genres = NULL, less_genres = NULL, tune = NULL, updated_at = ? WHERE reader_id = ?",
        [now, readerId],
      ],
    ]);
    return json({ ok: true });
  }

  // "Count books from this club" (SPEC-IN-CLUBS-BATCH §1): this membership's own switch, read by the next daily run.
  if (path === '/api/me/club-count' && method === 'PATCH') {
    if (!me.club_id) throw new HttpError(409, 'Join a club first');
    const body = await readJson(request);
    if (typeof body.count !== 'boolean') throw new ValidationError('Count must be true or false');
    if (!countable(me.club_id)) throw new HttpError(409, 'This club is never counted');
    await db.run('UPDATE members SET count_books = ? WHERE id = ?', [body.count ? 1 : 0, me.id]);
    return json({ count: body.count });
  }

  if (path === '/api/me/club-taste' && method === 'PATCH') {
    if (!me.club_id) throw new HttpError(409, 'Join a club first');
    const body = await readJson(request);
    if (typeof body.share !== 'boolean') throw new ValidationError('Share must be true or false');
    await db.run('UPDATE members SET share_taste = ? WHERE id = ?', [body.share ? 1 : 0, me.id]);
    return json({ share: body.share });
  }
  return null;
}
