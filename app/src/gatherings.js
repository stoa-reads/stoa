// Milestone 3: gatherings, scheduled with Venn (see src/venn.js and docs/PRODUCT_PLAN.md, section 5).
//   GET    /api/gatherings                      upcoming and past gatherings, and the club's calendar feed link
//   POST   /api/gatherings                      organizer: propose times (a Venn poll) or set a date straight away
//   GET    /api/gatherings/:id                  details, RSVPs and the Venn poll's progress
//   PATCH  /api/gatherings/:id                  organizer: book, host, place, notes, questions, repeat
//   DELETE /api/gatherings/:id                  organizer (also deletes the Venn poll)
//   POST   /api/gatherings/:id/sync             fetch the Venn poll now
//   POST   /api/gatherings/:id/finalize         organizer: { start } picks the date, in Stoa and in Venn
//   PUT    /api/gatherings/:id/rsvp             { answer: going | maybe | no }, once the date is set
//   PUT    /api/gatherings/:id/attendance       organizer, after it's held: { memberIds, headcount } (who came)
//   GET    /api/gatherings/:id/event.ics        the gathering for a calendar app
//   GET    /api/calendar/:token                 the club's calendar feed (.ics), one secret link per member
//   POST   /api/venn/webhook/:id                Venn's signed webhook for a gathering's poll

import { pendingMemberSql } from './pending.js';
import { randomId } from './auth.js';
import { getClub, requireMember, requireOrganizer } from './club.js';
import { forgetSubject } from './talk.js';
import { createVennClient, verifyVennWebhook, VennError } from './venn.js';
import { ensureVennBrand, siteOf } from './venn-brand.js';
import { loadBrand } from './brand.js';
import { HttpError, ValidationError, readJson, text } from './validate.js';
import { coverPath } from './covers.js';
import { currentRead } from './books.js';
import { pickQuestions, pickFree } from './picks.js';
import { cleanRepeat, nextStartAfter, settleRepeat } from './repeat.js';
import { DEADLINE_ON_CLUB_SITES, cleanClose, futureRanked, rankOptions, runPollDeadlines } from './poll-deadline.js';
import { clubSiteUrl } from './club-sites.js';
import { MAX_DAYS, partOf, usualStartMs } from '../public/day-parts.js';
import { clubMinute } from '../public/times.js';

/** "2026-11-17": the day a time falls on, on the club's clock. */
const clubDay = (ms, timeZone) => clubMinute(ms, timeZone).slice(0, 10);

const ANSWERS = ['going', 'maybe', 'no'];
const MINUTE = 60_000;
const SYNC_EVERY = 60_000; // fetch a proposing poll at most once a minute when someone looks
const DEFAULT_LENGTH = 120; // minutes

/**
 * The club's Venn template, or null. A template is decoration: whatever goes wrong while making or
 * updating it (a timeout, an odd error from fetch), the poll is still made in Venn's own look and the
 * gathering page still loads, rather than the request failing with a 500.
 */
async function vennBrandOrNull(db, venn, opts) {
  try {
    return await ensureVennBrand(db, venn, opts);
  } catch (e) {
    console.error('Venn brand template skipped', e?.message);
    return null;
  }
}

// ---- Best time --------------------------------------------------------------------------------

/**
 * The best option from a Venn poll's answers: most "yes", then most "if needed", then earliest. With `now`, a time
 * that has started never counts (SPEC-SCHEDULING-VENN S2).
 * Each participant's `availability` maps an option's start (ms, as a string) to 2 (yes) or 1 (if needed).
 */
export function bestOption(options, participants, now = -Infinity) {
  return rankOptions(options, participants, now)[0] ?? null;
}

// ---- Calendar files ---------------------------------------------------------------------------

const icsDate = (ms) =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const icsText = (s) =>
  String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/[,;]/g, (c) => `\\${c}`);

/**
 * All-day dates for `days` days from today in a time zone, as iCalendar DATE values (the end date
 * is the day after the last, as RFC 5545 asks).
 */
export function allDays(now, timeZone, days) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    parts = new Date(now).toISOString().slice(0, 10);
  }
  const [y, m, d] = parts.split('-').map(Number);
  const day = (offset) => new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10).replace(/-/g, '');
  return { start: day(0), end: day(days) };
}

/** Folds lines to 75 octets as RFC 5545 asks (approximated by characters). */
const fold = (line) => line.match(/.{1,74}/gu).join('\r\n ');

export function icsCalendar(name, events, now) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Stoa//stoareads.app//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(name)}`,
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@stoareads.app`,
      `DTSTAMP:${icsDate(now)}`,
      ...(e.all_day
        ? [`DTSTART;VALUE=DATE:${e.all_day.start}`, `DTEND;VALUE=DATE:${e.all_day.end}`]
        : [`DTSTART:${icsDate(e.starts_at)}`, `DTEND:${icsDate(e.ends_at || e.starts_at + DEFAULT_LENGTH * MINUTE)}`]),
      `SUMMARY:${icsText(e.summary)}`,
    );
    if (e.place) lines.push(`LOCATION:${icsText(e.place)}`);
    const description = [e.book_title ? `Reading: ${e.book_title}` : null, e.video_url, e.notes, e.url]
      .filter(Boolean)
      .join('\n\n');
    if (description) lines.push(`DESCRIPTION:${icsText(description)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// ---- Shape ----------------------------------------------------------------------------------

const SELECT = `SELECT g.*, b.title AS book_title, b.authors AS book_authors, b.cover_url AS book_cover, b.pick_id AS book_pick_id, h.name AS host_name,
  v.venn_id, v.admin_token, v.webhook_secret, v.best_time, v.responses, v.final_start, v.synced_at, v.brand_id,
  v.options AS poll_options, v.deadline, v.ranked, v.layout AS poll_layout, v.length_minutes AS poll_length, v.host_answered,
  cl.timezone AS club_timezone
  FROM gatherings g
  LEFT JOIN clubs cl ON cl.id = g.club_id
  LEFT JOIN books b ON b.id = g.book_id
  LEFT JOIN members h ON h.id = g.host_member_id AND NOT ${pendingMemberSql('h.id')}
  LEFT JOIN venn_polls v ON v.gathering_id = g.id`;

function publicGathering(g, me, venn, extra = {}, now = Date.now()) {
  const out = {
    id: g.id,
    title: g.title,
    book: g.book_id
      ? {
          id: g.book_id,
          title: g.book_title,
          authors: g.book_authors ? JSON.parse(g.book_authors) : [],
          coverUrl: g.book_cover,
          cover: coverPath('book', { id: g.book_id, cover_url: g.book_cover }),
          // A Stoa pick's reviewed questions, the ones on its stoareads.com page (SP-02).
          stoaQuestions: pickQuestions(g.book_pick_id),
          // W2-2: where to read a public-domain pick for free.
          freeUrl: pickFree(g.book_pick_id),
        }
      : null,
    host: g.host_member_id ? { id: g.host_member_id, name: g.host_name } : null,
    place: g.place,
    videoUrl: g.video_url,
    notes: g.notes,
    questions: g.questions ? JSON.parse(g.questions) : [],
    startsAt: g.starts_at,
    endsAt: g.ends_at,
    status: g.status,
    recap: g.recap ?? null,
    headcount: g.headcount ?? null,
    cancelledAt: g.cancelled_at ?? null,
    undatedAt: g.undated_at ?? null,
    autoSetAt: g.auto_set_at ?? null,
    repeat: g.repeat ?? null,
    createdAt: g.created_at,
    ...extra,
  };
  if (g.venn_id) {
    out.venn = {
      pollUrl: venn.pollUrl(g.venn_id),
      responses: g.responses,
      // A time that has started is never the best one (S2), even before the next read of the poll.
      bestTime: futureRanked({ ranked: g.ranked ?? (g.best_time ? `[${g.best_time}]` : '[]') }, now)[0] ?? null,
      answersCloseAt: g.deadline ?? null,
      syncedAt: g.synced_at,
      webhook: Boolean(g.webhook_secret),
      // Made from the club's template: answered on the gathering's page rather than on Venn.
      framed: Boolean(g.brand_id),
      // S5: a poll by parts of the day; the page names each option "Tue, Nov 17, evening" and asks for the time.
      ...(g.poll_layout === 'parts' ? { layout: 'parts', lengthMinutes: g.poll_length || DEFAULT_LENGTH } : {}),
    };
    if (me.role === 'organizer') {
      out.venn.organizerUrl = venn.organizerUrl(g.venn_id, g.admin_token);
      // S7: the times can still change while nobody but the organizer has answered (Venn says 409 after that).
      if (g.status === 'proposing' && (g.responses ?? 0) <= (g.host_answered ?? 0)) {
        out.venn.canChangeTimes = true;
        try {
          out.venn.options = JSON.parse(g.poll_options || '[]');
        } catch {
          out.venn.options = [];
        }
      }
    }
    // In the club's look on the gathering's page, with the member's name filled in (src/venn-brand.js).
    if (extra.embeddable) out.venn.embedUrl = venn.embedUrl(g.venn_id, { name: me.name });
  }
  delete out.embeddable;
  return out;
}

/** S4: every proposed time still to come, ranked by the answers, with the times nobody picked after, earliest first. */
export function everyTime(g, now) {
  let options = [];
  try {
    options = JSON.parse(g.poll_options || '[]');
  } catch {}
  const ranked = futureRanked(g, now);
  const seen = new Set(ranked.map((o) => o.start));
  const rest = (Array.isArray(options) ? options : [])
    .filter((o) => o.start > now && !seen.has(o.start))
    .sort((a, b) => a.start - b.start)
    .map((o) => ({ start: o.start, end: o.end, yes: 0, ifNeeded: 0 }));
  return [...ranked, ...rest];
}

function cleanQuestions(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError('Questions must be a list');
  const out = value.map((q) => text(q, 'Question', { max: 300 })).filter(Boolean);
  if (out.length > 20) throw new ValidationError('Add up to 20 questions');
  return out;
}

function cleanUrl(value, field) {
  const v = text(value, field, { max: 500 });
  if (!v) return null;
  let url;
  try {
    url = new URL(v);
  } catch {
    throw new ValidationError(`${field} must be a link`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ValidationError(`${field} must be a web link`);
  return url.href;
}

function cleanOptions(value, now) {
  if (!Array.isArray(value) || !value.length) throw new ValidationError('Propose at least one time');
  if (value.length > 40) throw new ValidationError('Propose up to 40 times');
  const out = value.map((o) => ({ start: Number(o?.start), end: Number(o?.end) }));
  for (const o of out) {
    if (!Number.isInteger(o.start) || !Number.isInteger(o.end) || o.start % MINUTE || o.end % MINUTE || o.end <= o.start)
      throw new ValidationError('Each proposed time needs a start and an end, on the minute');
    if (o.start < now) throw new ValidationError('Proposed times must be in the future');
    if (o.end - o.start > 24 * 60 * MINUTE) throw new ValidationError('A gathering can last up to a day');
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * S5: a poll by parts of the day. Every option is the same part (evenings, say) of a different day, in club time.
 * Returns `{ layout, lengthMinutes }`, both null for a poll of exact times.
 */
function cleanLayout(options, layout, durationMinutes, timeZone) {
  if (layout === 'parts') {
    const parts = new Set(options.map((o) => partOf(o, timeZone)));
    if (parts.size !== 1 || parts.has(null))
      throw new ValidationError('Each day needs the same part of the day: mornings, afternoons or evenings');
    if (new Set(options.map((o) => clubDay(o.start, timeZone))).size !== options.length)
      throw new ValidationError('Pick each day once');
    if (options.length > MAX_DAYS) throw new ValidationError(`Pick up to ${MAX_DAYS} days`);
    const lengthMinutes = Number(durationMinutes) || DEFAULT_LENGTH;
    if (!Number.isInteger(lengthMinutes) || lengthMinutes < 15 || lengthMinutes > 24 * 60)
      throw new ValidationError('A gathering lasts 15 minutes to a day');
    return { layout: 'parts', lengthMinutes };
  }
  if (layout != null && layout !== 'times') throw new ValidationError('Unknown kind of poll');
  return { layout: null, lengthMinutes: null };
}

/**
 * S6: the organizer's own answer, sent with the poll (Venn's hostAnswers): each option's start (ms, as a string) to 2
 * (yes) or 1 (if needed); a time they can't make is left out. Null when they marked nothing, so Venn records no answer.
 */
function cleanHostAvailability(value, options) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('Your answers didn’t come through');
  const starts = new Set(options.map((o) => String(o.start)));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (!starts.has(k) || (v !== 1 && v !== 2)) throw new ValidationError('Your answers didn’t come through');
    out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** What Venn is told about a poll, on create and on S7's change of times (Venn's PUT takes the same body). */
function vennPollFields({ title, club, options, organizer, place, book, layout, brand, deadline, env }) {
  return {
    // The template's bar carries the club's name; on Venn's own look the title has to.
    title: brand ? title : `${club.name}: ${title}`,
    timezone: club.timezone,
    options,
    extra: {
      organizer,
      ...(place ? { location: place } : {}),
      description: book ? `We're reading ${book.title}.` : undefined,
      emoji: '📚',
      ...(layout ? { layout } : {}),
      ...(brand ? { brand } : {}),
      // Venn closes answers itself only for an app key (venn.day has sign-in); Stoa's pass keeps the deadline
      // either way (poll-deadline.js).
      ...(deadline && env.VENN_APP_KEY ? { deadline } : {}),
    },
    appKey: deadline ? env.VENN_APP_KEY : undefined,
  };
}

// ---- State changes ---------------------------------------------------------------------------

/** Sets the gathering's date. The book it's about moves to "up next" if it was only nominated. */
async function setDate(db, g, start, end, now = Date.now()) {
  await db.run("UPDATE gatherings SET starts_at = ?, ends_at = ?, status = 'set' WHERE id = ?", [start, end, g.id]);
  if (g.book_id)
    await db.run("UPDATE books SET status = 'up_next', up_next_at = ? WHERE id = ? AND status = 'nominated'", [now, g.book_id]);
}

/** Applies what Venn says about a poll: the response count, the best time so far, and a picked date. */
async function applyPoll(db, g, poll, now) {
  const options =
    poll.options || (poll.slots || []).map((s) => ({ start: s, end: s + (poll.durationMinutes || DEFAULT_LENGTH) * MINUTE }));
  const participants = poll.participants || [];
  const ranked = rankOptions(options, participants, now);
  const best = ranked[0] ?? null;
  const responses = poll.responses ?? participants.length;
  await matchAnswerNames(db, g, participants, now);
  await db.run(
    'UPDATE venn_polls SET best_time = ?, responses = ?, final_start = ?, synced_at = ?, options = ?, ranked = ? WHERE gathering_id = ?',
    [
      best ? JSON.stringify(best) : null,
      responses,
      poll.finalStart ?? null,
      now,
      JSON.stringify(options.map((o) => ({ start: o.start, end: o.end }))),
      JSON.stringify(ranked),
      g.id,
    ],
  );
  if (poll.finalStart != null && g.poll_layout === 'parts') {
    // S5: Venn's pick is a part of a day. Stoa keeps the time chosen inside it (the organizer's, or the part's usual
    // start), and moves only when Venn's pick is another day.
    const part = partOf(
      options.find((o) => o.start === poll.finalStart) ?? { start: poll.finalStart, end: poll.finalEnd ?? poll.finalStart },
      g.club_timezone,
    );
    const day = (ms) => clubDay(ms, g.club_timezone);
    if (part && (g.status === 'proposing' || g.starts_at == null || day(g.starts_at) !== day(poll.finalStart))) {
      const start = usualStartMs({ start: poll.finalStart }, part, g.club_timezone);
      await setDate(db, g, start, start + (g.poll_length || DEFAULT_LENGTH) * MINUTE, now);
    }
  } else if (poll.finalStart != null && (g.status === 'proposing' || g.starts_at !== poll.finalStart)) {
    const option = options.find((o) => o.start === poll.finalStart);
    const end = poll.finalEnd ?? option?.end ?? poll.finalStart + DEFAULT_LENGTH * MINUTE;
    await setDate(db, g, poll.finalStart, end, now);
  }
}

async function syncPoll(db, g, venn, now) {
  if (!g.venn_id) return;
  let poll;
  try {
    poll = await venn.getPoll(g.venn_id, g.admin_token);
  } catch (e) {
    // Venn being unreachable shouldn't break the page; the last known state is shown instead. Any failure to read it
    // counts, workerd's plain "Network connection lost" Error included (Vera, #479).
    console.error('Venn sync failed', e?.name || 'Error', e?.message);
    await db.run('UPDATE venn_polls SET synced_at = ? WHERE gathering_id = ?', [now, g.id]);
    return;
  }
  await applyPoll(db, g, poll, now);
}

/**
 * S3: members who answered on Venn itself, by link, can only be known by name. A name counts only when exactly one
 * member of the club has it, exactly; otherwise nobody is marked, so the worst case is one reminder too many.
 */
async function matchAnswerNames(db, g, participants, now) {
  const names = [...new Set(participants.map((p) => (typeof p?.name === 'string' ? p.name.trim() : '')).filter(Boolean))];
  if (!names.length || g.status !== 'proposing') return;
  const members = await db.all(`SELECT id, name FROM members WHERE club_id = ? AND NOT ${pendingMemberSql('id')}`, [g.club_id]);
  const byName = new Map();
  for (const m of members) {
    const k = (m.name || '').trim();
    byName.set(k, byName.has(k) ? null : m.id);
  }
  for (const n of names) {
    const id = byName.get(n);
    if (id)
      await db.run("INSERT OR IGNORE INTO poll_answers (gathering_id, member_id, answered_at, how) VALUES (?, ?, ?, 'name')", [
        g.id,
        id,
        now,
      ]);
  }
}

/** A repeat from a request, as a validation error when it isn't one Stoa knows. */
function repeatFrom(value) {
  try {
    return cleanRepeat(value);
  } catch (e) {
    throw new ValidationError(e.message);
  }
}

const changes = (result) => result?.changes ?? result?.meta?.changes ?? 0;

/**
 * Gatherings whose time has passed are marked held, and their book joins the Painted Wall, unless
 * another gathering for the same book is still to come ("part one", then "part two"): then the book
 * stays up next until the last of them (I-04).
 */
export async function markHeld(db, clubId, now) {
  const done = await db.all(
    "SELECT * FROM gatherings WHERE club_id = ? AND status = 'set' AND COALESCE(ends_at, starts_at) < ? ORDER BY starts_at",
    [clubId, now],
  );
  for (const g of done) {
    // Only the request that moves it to held carries on its series, so two at once can't make two.
    if (!changes(await db.run("UPDATE gatherings SET status = 'held' WHERE id = ? AND status = 'set'", [g.id]))) continue;
    const later =
      g.book_id &&
      (await db.first(
        `SELECT 1 FROM gatherings WHERE book_id = ? AND id != ? AND cancelled_at IS NULL
           AND (status = 'proposing' OR (status = 'set' AND starts_at > ?)) LIMIT 1`,
        [g.book_id, g.id, g.starts_at],
      ));
    if (g.book_id && !later) await db.run("UPDATE books SET status = 'read' WHERE id = ?", [g.book_id]);
    await continueSeries(db, g, now);
  }
}

/**
 * The next gathering in a repeating series: the same place, host, video link and length, at the same
 * local time. It's about the club's up-next book when there is one. Notes and questions start empty.
 */
async function continueSeries(db, g, now) {
  if (!g.repeat || !g.starts_at) return null;
  const club = await db.first('SELECT timezone FROM clubs WHERE id = ?', [g.club_id]);
  const timeZone = club?.timezone || 'UTC';
  const repeat = settleRepeat(g.repeat, g.starts_at, timeZone);
  const start = nextStartAfter(g.starts_at, repeat, timeZone, now);
  const length = g.ends_at && g.ends_at > g.starts_at ? g.ends_at - g.starts_at : DEFAULT_LENGTH * MINUTE;
  const book = await db.first(
    "SELECT id, title FROM books WHERE club_id = ? AND status = 'up_next' AND id != ? ORDER BY COALESCE(up_next_at, created_at), created_at LIMIT 1",
    [g.club_id, g.book_id || ''],
  );
  // A title about the last book doesn't fit the next one.
  const title = book ? book.title : g.book_id ? 'Our next gathering' : g.title;
  const id = randomId();
  await db.run(
    'INSERT INTO gatherings (id, club_id, book_id, title, host_member_id, place, video_url, notes, questions, starts_at, ends_at, status, created_at, repeat) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)',
    [
      id,
      g.club_id,
      book?.id ?? null,
      title,
      g.host_member_id,
      g.place,
      g.video_url,
      '[]',
      start,
      start + length,
      'set',
      now,
      repeat,
    ],
  );
  return id;
}

/** This member's own calendar feed token, made the first time they ask for it. */
/** Whether you've rated a gathering's book, and whether the club's ratings of it are sealed until the reveal. */
async function myBookRating(db, bookId, memberId) {
  const row = await db.first(
    'SELECT b.ratings_sealed AS sealed, r.rating_halves AS halves FROM books b LEFT JOIN reviews r ON r.book_id = b.id AND r.member_id = ? WHERE b.id = ?',
    [memberId, bookId],
  );
  return { myRated: Boolean(row?.halves), bookSealed: row?.sealed === 1 };
}

async function calendarToken(db, me) {
  const row = await db.first('SELECT token FROM calendar_feeds WHERE club_id = ? AND member_id = ?', [me.club_id, me.id]);
  if (row) return row.token;
  const token = randomId(24);
  await db.run('INSERT INTO calendar_feeds (token, club_id, member_id) VALUES (?, ?, ?)', [token, me.club_id, me.id]);
  return token;
}

// ---- Routes ---------------------------------------------------------------------------------

export async function handleGatherings(request, db, { json, env = {}, now: clock = Date.now, fetchImpl = fetch }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const now = clock();
  const venn = createVennClient({ baseUrl: env.VENN_URL, fetchImpl });
  const load = (id, clubId) => db.first(`${SELECT} WHERE g.id = ? AND g.club_id = ?`, [id, clubId]);

  // Venn's webhook: no session, the signature proves it's from Venn.
  const hook = path.match(/^\/api\/venn\/webhook\/([A-Za-z0-9]+)$/);
  if (hook && method === 'POST') {
    const g = await db.first(`${SELECT} WHERE g.id = ?`, [hook[1]]);
    const rawBody = await request.text();
    const ok =
      g?.webhook_secret &&
      (await verifyVennWebhook({
        secret: g.webhook_secret,
        timestamp: request.headers.get('x-venn-timestamp'),
        signature: request.headers.get('x-venn-signature'),
        rawBody,
        now,
      }));
    if (!ok) throw new HttpError(401, 'Bad signature');
    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new ValidationError('Bad JSON');
    }
    if (event.poll?.id !== g.venn_id) throw new HttpError(400, 'Wrong poll');
    // The webhook says something changed; the poll itself is the source of truth.
    if (event.event !== 'test') await syncPoll(db, g, venn, now);
    return json({ ok: true });
  }

  const feed = path.match(/^\/api\/calendar\/([A-Za-z0-9]+)(?:\.ics)?$/);
  if (feed && method === 'GET') {
    // A member's link works while they're still in the club; an older club-wide link has no member.
    const row = await db.first(
      `SELECT f.club_id, f.retired_at FROM calendar_feeds f
       WHERE f.token = ? AND (f.member_id IS NULL OR EXISTS (SELECT 1 FROM members m WHERE m.id = f.member_id AND m.club_id = f.club_id))`,
      [feed[1]],
    );
    if (!row) throw new HttpError(404, 'No such calendar');
    const club = await getClub(db, row.club_id);
    if (row.retired_at) {
      // A retired club-wide link: still a valid calendar, so subscribers see why it went quiet, but
      // with no gatherings, places or links in it.
      const notice = {
        id: `calendar-link-changed-${row.club_id}`,
        // All day, from the day the calendar app last checked, for three days: easy to notice, not loud.
        all_day: allDays(now, club.timezone || 'UTC', 3),
        summary: `${club.name}: your calendar link changed`,
        notes: `Open Gatherings on ${url.origin} and subscribe to your own link instead of this one.`,
        url: `${url.origin}/gatherings`,
      };
      return new Response(icsCalendar(club.name, [notice], now), {
        headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    const rows = await db.all(
      `${SELECT} WHERE g.club_id = ? AND g.starts_at IS NOT NULL AND g.status != 'cancelled' ORDER BY g.starts_at`,
      [row.club_id],
    );
    const body = icsCalendar(
      club.name,
      rows.map((g) => ({ ...g, summary: `${club.name}: ${g.title}`, url: `${url.origin}/gatherings/${g.id}` })),
      now,
    );
    return new Response(body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' } });
  }

  if (path === '/api/gatherings' && method === 'GET') {
    const me = await requireMember(db, request, now);
    await markHeld(db, me.club_id, now);
    const rows = await db.all(`${SELECT} WHERE g.club_id = ? ORDER BY COALESCE(g.starts_at, g.created_at) DESC`, [me.club_id]);
    // How many are going, and how many answered at all, so the porch card can say both (I-07).
    const counts = await db.all(
      `SELECT r.gathering_id, SUM(r.answer = 'going') AS going, COUNT(*) AS replied FROM rsvps r JOIN gatherings g ON g.id = r.gathering_id WHERE g.club_id = ? AND NOT ${pendingMemberSql('r.member_id')} GROUP BY r.gathering_id`,
      [me.club_id],
    );
    const going = new Map(counts.map((c) => [c.gathering_id, Number(c.going)]));
    const replied = new Map(counts.map((c) => [c.gathering_id, Number(c.replied)]));
    const cameCounts = await db.all(
      `SELECT a.gathering_id, COUNT(*) AS n FROM attendance a JOIN gatherings g ON g.id = a.gathering_id WHERE g.club_id = ? AND NOT ${pendingMemberSql('a.member_id')} GROUP BY a.gathering_id`,
      [me.club_id],
    );
    const came = new Map(cameCounts.map((c) => [c.gathering_id, c.n]));
    // The signed-in member's own answers, so the porch card can show and change them in place.
    const mine = await db.all('SELECT gathering_id, answer FROM rsvps WHERE member_id = ?', [me.id]);
    const myRsvp = new Map(mine.map((r) => [r.gathering_id, r.answer]));
    // The list counts answers as the gathering's page does: the larger of Venn's count and Stoa's own record, capped at
    // the club (C, Nov 14). A club's own address keeps Venn's count, as its page does, until the owner's yes.
    const answeredCounts =
      DEADLINE_ON_CLUB_SITES || !clubSiteUrl(env, me.club_id)
        ? await db.all(
            `SELECT pa.gathering_id, COUNT(*) AS n FROM poll_answers pa JOIN gatherings g ON g.id = pa.gathering_id
             WHERE g.club_id = ? AND g.status = 'proposing' AND NOT ${pendingMemberSql('pa.member_id')} GROUP BY pa.gathering_id`,
            [me.club_id],
          )
        : [];
    const stoaAnswered = new Map(answeredCounts.map((c) => [c.gathering_id, Number(c.n)]));
    const clubSize = stoaAnswered.size
      ? Number(
          (await db.first(`SELECT COUNT(*) AS n FROM members WHERE club_id = ? AND NOT ${pendingMemberSql('id')}`, [me.club_id]))
            .n,
        )
      : 0;
    const list = rows.map((g) =>
      publicGathering(
        g,
        me,
        venn,
        {
          going: going.get(g.id) || 0,
          replied: replied.get(g.id) || 0,
          myRsvp: myRsvp.get(g.id) ?? null,
          // For a gathering that's been held: how many came, if anyone recorded it.
          came: g.status === 'held' ? (g.headcount ?? came.get(g.id) ?? null) : null,
        },
        now,
      ),
    );
    for (const g of list) {
      if (g.venn && stoaAnswered.has(g.id))
        g.venn.responses = Math.min(clubSize, Math.max(g.venn.responses ?? 0, stoaAnswered.get(g.id)));
      // F2 (club-e2e): the members Stoa can match, the one count the page's "Not answered yet" agrees with. The client
      // uses it outside the audit-2 hold; held club addresses keep the larger count above.
      if (g.venn && g.status === 'proposing' && (DEADLINE_ON_CLUB_SITES || !clubSiteUrl(env, me.club_id)))
        g.venn.matched = stoaAnswered.get(g.id) ?? 0;
    }
    return json({
      // A cancelled gathering stays in its place, marked, so nobody wonders where it went.
      upcoming: list
        .filter((g) => g.status === 'proposing' || g.status === 'set' || (g.status === 'cancelled' && (g.startsAt ?? 0) > now))
        .reverse(),
      past: list.filter((g) => g.status === 'held'),
      // S2: polls that ended without a date in the last two weeks, for the organizer's Plan again.
      undated: list.filter((g) => g.status === 'undated' && (g.undatedAt ?? 0) > now - 14 * 24 * 60 * MINUTE),
      calendarUrl: `${url.origin}/api/calendar/${await calendarToken(db, me)}.ics`,
    });
  }

  if (path === '/api/gatherings' && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const club = await getClub(db, me.club_id);
    const body = await readJson(request);
    let book = null;
    if (body.bookId) {
      book = await db.first('SELECT id, title FROM books WHERE id = ? AND club_id = ?', [body.bookId, me.club_id]);
      if (!book) throw new ValidationError('That book is not on the shelf');
    }
    let hostId = body.hostMemberId || me.id;
    if (!(await db.first('SELECT id FROM members WHERE id = ? AND club_id = ?', [hostId, me.club_id])))
      throw new ValidationError('No such host');
    // A "Your own pick" round started with "Set a date later" (rounds.js) meets at the next gathering planned without a
    // book: it takes the round's theme as its title and the round is linked to it, so "What we're sharing" and the
    // share-backs reach its page (club lifecycle e2e, Nov 14).
    const openRound = book
      ? null
      : await db.first(
          'SELECT id, theme FROM club_rounds WHERE club_id = ? AND ended_at IS NULL AND gathering_id IS NULL ORDER BY started_at DESC LIMIT 1',
          [me.club_id],
        );
    const g = {
      id: randomId(),
      title: text(body.title, 'Title', { max: 120 }) || (book ? book.title : openRound?.theme || 'Our next gathering'),
      place: text(body.place, 'Place', { max: 200 }),
      video_url: cleanUrl(body.videoUrl, 'Video link'),
      notes: text(body.notes, 'Notes', { max: 2000 }),
      questions: JSON.stringify(cleanQuestions(body.questions)),
      repeat: repeatFrom(body.repeat),
    };

    let fixed = null;
    let options = null;
    if (body.startsAt !== undefined && body.startsAt !== null) {
      const start = Number(body.startsAt);
      const minutes = Number(body.durationMinutes) || DEFAULT_LENGTH;
      if (!Number.isInteger(start) || start < now) throw new ValidationError('The date must be in the future');
      if (!Number.isInteger(minutes) || minutes < 15 || minutes > 24 * 60)
        throw new ValidationError('A gathering lasts 15 minutes to a day');
      fixed = { start, end: start + minutes * MINUTE };
    } else options = cleanOptions(body.options, now);

    const { layout, lengthMinutes } = options
      ? cleanLayout(options, body.layout, body.durationMinutes, club.timezone)
      : { layout: null, lengthMinutes: null };
    const hostAvailability = options ? cleanHostAvailability(body.hostAvailability, options) : null;
    // S8: "Plan the next one" links the new poll to the last one's (Venn's seriesOf). Only a poll of this club's.
    const seriesOf =
      options && body.nextOf
        ? ((
            await db.first(
              'SELECT v.venn_id FROM venn_polls v JOIN gatherings g ON g.id = v.gathering_id WHERE g.id = ? AND g.club_id = ?',
              [String(body.nextOf), me.club_id],
            )
          )?.venn_id ?? null)
        : null;

    // S2: every poll closes. On a club's own address the field waits for the owner (DEADLINE_ON_CLUB_SITES), so its polls
    // close only when their times have all started.
    let deadline = null;
    if (options && (DEADLINE_ON_CLUB_SITES || !clubSiteUrl(env, me.club_id))) {
      deadline = cleanClose(body.answersCloseAt, options, now);
      if (deadline?.error) throw new ValidationError(deadline.error);
    }

    // Create the Venn poll first, so a Venn failure leaves nothing half-made in Stoa. It's made from
    // the club's brand template when Venn will make one, so it can sit on the gathering's page.
    let poll = null;
    let brandId = null;
    if (options) {
      const { brand } = await loadBrand(db, env, me.club_id);
      brandId = (await vennBrandOrNull(db, venn, { env, brand, club, origin: url.origin, now }))?.id ?? null;
      const make = (withBrand) => {
        const fields = vennPollFields({
          title: g.title,
          club,
          options,
          organizer: me.name,
          place: g.place,
          book,
          layout,
          brand: withBrand,
          deadline,
          env,
        });
        return venn.createPoll({
          ...fields,
          extra: {
            ...fields.extra,
            ...(seriesOf ? { seriesOf } : {}),
            ...(hostAvailability ? { hostAnswers: true, hostAvailability } : {}),
          },
        });
      };
      try {
        try {
          poll = await make(brandId);
        } catch (e) {
          // A template Venn no longer has: make the poll in Venn's own look rather than not at all.
          if (!brandId || !(e instanceof VennError) || e.status >= 500) throw e;
          // Forgotten, so the next poll gets a new one (src/venn-brand.js).
          await db.run('DELETE FROM venn_brands WHERE club_id = ? AND venn_id = ?', [me.club_id, brandId]);
          brandId = null;
          poll = await make(null);
        }
      } catch (e) {
        // The form already has a way out when Venn is down, so the error names it (F2).
        const instead = 'Or choose “I already know the date” and set it yourself.';
        if (e instanceof VennError) throw new HttpError(502, `Venn couldn't make the poll: ${e.message} ${instead}`);
        throw new HttpError(502, `Venn isn't answering right now. Try again in a moment. ${instead}`);
      }
    }

    await db.run(
      'INSERT INTO gatherings (id, club_id, book_id, title, host_member_id, place, video_url, notes, questions, starts_at, ends_at, status, created_at, repeat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        g.id,
        me.club_id,
        book?.id ?? null,
        g.title,
        hostId,
        g.place,
        g.video_url,
        g.notes,
        g.questions,
        fixed?.start ?? null,
        fixed?.end ?? null,
        fixed ? 'set' : 'proposing',
        now,
        g.repeat,
      ],
    );
    // S1: the "Pick your dates" email says who is finding a date.
    await db.run('UPDATE gatherings SET created_by = ? WHERE id = ?', [me.id, g.id]);
    if (fixed && book)
      await db.run("UPDATE books SET status = 'up_next', up_next_at = ? WHERE id = ? AND status = 'nominated'", [now, book.id]);
    if (openRound)
      await db.run('UPDATE club_rounds SET gathering_id = ? WHERE id = ? AND gathering_id IS NULL', [g.id, openRound.id]);

    if (poll) {
      let secret = null;
      // Venn only sends webhooks to public https addresses; elsewhere (local development) Stoa
      // fetches the poll instead.
      if (url.protocol === 'https:') {
        try {
          secret = await venn.setWebhook(poll.id, poll.adminToken, `${url.origin}/api/venn/webhook/${g.id}`);
        } catch (e) {
          console.error('Venn webhook not set', e.message);
        }
      }
      await db.run(
        'INSERT INTO venn_polls (gathering_id, venn_id, admin_token, webhook_secret, best_time, responses, synced_at, brand_id, options, deadline, ranked, layout, length_minutes, host_answered) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          g.id,
          poll.id,
          poll.adminToken,
          secret,
          hostAvailability ? 1 : 0,
          now,
          brandId,
          JSON.stringify(options),
          deadline,
          '[]',
          layout,
          lengthMinutes,
          hostAvailability ? 1 : 0,
        ],
      );
      // S6: the organizer has answered, so they're counted and left off "Not answered yet" (S3).
      if (hostAvailability)
        await db.run("INSERT OR IGNORE INTO poll_answers (gathering_id, member_id, answered_at, how) VALUES (?, ?, ?, 'host')", [
          g.id,
          me.id,
          now,
        ]);
    }
    return json(
      { gathering: publicGathering(await load(g.id, me.club_id), me, venn, { embeddable: Boolean(brandId) }, now) },
      201,
    );
  }

  const match = path.match(
    /^\/api\/gatherings\/([A-Za-z0-9]+)(\/sync|\/answered|\/finalize|\/rsvp|\/attendance|\/event\.ics|\/cancel|\/restore)?$/,
  );
  if (!match) return null;
  const me = await requireMember(db, request, now);
  let g = await load(match[1], me.club_id);
  if (!g) throw new HttpError(404, 'No such gathering');
  const action = match[2];

  /**
   * Whether the poll can be shown on this page: made from the club's template, still open, and the
   * template lists this site (added, with the club's latest look, if it doesn't yet).
   */
  const embeddable = async () => {
    if (!g.brand_id || g.status !== 'proposing') return false;
    const { brand, club } = await loadBrand(db, env, me.club_id);
    const vb = await vennBrandOrNull(db, venn, { env, brand, club, origin: url.origin, now });
    return Boolean(vb && vb.id === g.brand_id && vb.sites.includes(siteOf(url.origin)));
  };

  const detail = async () => {
    g = await load(g.id, me.club_id);
    const rsvps = await db.all(
      `SELECT r.member_id, r.answer, m.name, m.photo FROM rsvps r JOIN members m ON m.id = r.member_id WHERE r.gathering_id = ? AND NOT ${pendingMemberSql('m.id')} ORDER BY m.name COLLATE NOCASE`,
      [g.id],
    );
    const person = (r) => ({ id: r.member_id, name: r.name, photo: r.photo });
    // Everyone in the club is invited. For a gathering that's over, that means those who had joined by then.
    const invited =
      g.status === 'set' || g.status === 'held'
        ? await db.all(
            `SELECT id AS member_id, name, photo FROM members WHERE club_id = ? AND joined_at <= ? AND NOT ${pendingMemberSql('id')} ORDER BY name COLLATE NOCASE`,
            [me.club_id, g.status === 'held' ? (g.ends_at ?? g.starts_at ?? now) : now],
          )
        : [];
    const answered = new Set(rsvps.map((r) => r.member_id));
    const attended = await db.all(
      `SELECT a.member_id, m.name, m.photo FROM attendance a JOIN members m ON m.id = a.member_id WHERE a.gathering_id = ? AND NOT ${pendingMemberSql('m.id')} ORDER BY m.name COLLATE NOCASE`,
      [g.id],
    );
    // S3: "{n} of {members} have answered" and, for organizers, who hasn't. A club's own address waits for the owner.
    let pollAnswers;
    if (g.status === 'proposing' && g.venn_id && (DEADLINE_ON_CLUB_SITES || !clubSiteUrl(env, me.club_id))) {
      const everyone = await db.all(
        `SELECT m.id AS member_id, m.name, m.photo, pa.member_id AS answered FROM members m
         LEFT JOIN poll_answers pa ON pa.member_id = m.id AND pa.gathering_id = ?
         WHERE m.club_id = ? AND NOT ${pendingMemberSql('m.id')} ORDER BY m.name COLLATE NOCASE`,
        [g.id, me.club_id],
      );
      const done = everyone.filter((r) => r.answered);
      pollAnswers = {
        // Venn's own count can be ahead of Stoa's (answers by link with names Stoa can't match), so the line uses the
        // larger, never more than the club (S4, Juno): the ranked rows and this count read the same.
        answered: Math.min(everyone.length, Math.max(done.length, g.responses ?? 0)),
        members: everyone.length,
        // F2 (club-e2e): only the members Stoa can match, so the count never disagrees with "Not answered yet".
        matched: done.length,
        mine: done.some((r) => r.member_id === me.id),
        ...(me.role === 'organizer' ? { waiting: everyone.filter((r) => !r.answered).map(person) } : {}),
      };
    }
    // S4: every time still to come, best first, then the ones nobody has picked. A club's own address waits for the owner.
    const pollRanked = pollAnswers ? everyTime(g, now) : null;
    return json({
      gathering: publicGathering(
        g,
        me,
        venn,
        {
          rsvps: rsvps.map((r) => ({ member: person(r), answer: r.answer })),
          noReply: invited.filter((m) => !answered.has(m.member_id)).map(person),
          attended: attended.map(person),
          myRsvp: rsvps.find((r) => r.member_id === me.id)?.answer ?? null,
          // "Rate the book before we meet" on the page's steps (owner, Dec 20): whether you have, and if it's sealed.
          ...(g.book_id ? await myBookRating(db, g.book_id, me.id) : {}),
          ...(pollAnswers ? { pollAnswers } : {}),
          ...(pollRanked ? { pollRanked } : {}),
          ...(await clubReading(db, g, now)),
          embeddable: await embeddable(),
        },
        now,
      ),
    });
  };

  if (!action && method === 'GET') {
    if (g.status === 'proposing' && g.venn_id && (!g.synced_at || now - g.synced_at > SYNC_EVERY))
      await syncPoll(db, g, venn, now);
    await markHeld(db, me.club_id, now);
    return detail();
  }

  if (action === '/sync' && method === 'POST') {
    await syncPoll(db, g, venn, now);
    return detail();
  }

  // S3: the framed poll said this member answered. Only (gathering, member) is kept; Venn is never told who they are.
  if (action === '/answered' && method === 'POST') {
    if (g.status === 'proposing')
      await db.run("INSERT OR IGNORE INTO poll_answers (gathering_id, member_id, answered_at, how) VALUES (?, ?, ?, 'frame')", [
        g.id,
        me.id,
        now,
      ]);
    return detail();
  }

  if (action === '/event.ics' && method === 'GET') {
    if (!g.starts_at) throw new HttpError(404, 'This gathering has no date yet');
    const club = await getClub(db, g.club_id);
    const body = icsCalendar(
      club.name,
      [{ ...g, summary: `${club.name}: ${g.title}`, url: `${url.origin}/gatherings/${g.id}` }],
      now,
    );
    return new Response(body, {
      headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="gathering.ics"' },
    });
  }

  if (action === '/rsvp' && method === 'PUT') {
    if (g.status !== 'set')
      throw new HttpError(
        409,
        g.status === 'proposing'
          ? 'RSVPs open once the date is set'
          : g.status === 'cancelled'
            ? 'This gathering was cancelled'
            : 'This gathering has passed',
      );
    const body = await readJson(request);
    if (!ANSWERS.includes(body.answer)) throw new ValidationError('Answer going, maybe or no');
    await db.run(
      'INSERT INTO rsvps (gathering_id, member_id, answer, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (gathering_id, member_id) DO UPDATE SET answer = excluded.answer, updated_at = excluded.updated_at',
      [g.id, me.id, body.answer, now],
    );
    return detail();
  }

  if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers can do that');

  if (action === '/attendance' && method === 'PUT') {
    if (g.status !== 'held') throw new HttpError(409, 'Record who came once the gathering is over');
    const body = await readJson(request);
    const ids = [...new Set(Array.isArray(body.memberIds) ? body.memberIds.map(String) : [])];
    if (ids.length > 500) throw new ValidationError('That’s more people than the club has');
    const known = ids.length
      ? await db.all(`SELECT id FROM members WHERE club_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [me.club_id, ...ids])
      : [];
    if (known.length !== ids.length) throw new ValidationError('Someone on that list isn’t in the club');
    let headcount = null;
    if (body.headcount !== undefined && body.headcount !== null && body.headcount !== '') {
      headcount = Number(body.headcount);
      if (!Number.isInteger(headcount) || headcount < 0 || headcount > 1000)
        throw new ValidationError('How many came should be a whole number');
      if (headcount < ids.length) throw new ValidationError(`You ticked ${ids.length}, so at least ${ids.length} came`);
    }
    await db.run('DELETE FROM attendance WHERE gathering_id = ?', [g.id]);
    for (const id of ids) await db.run('INSERT INTO attendance (gathering_id, member_id) VALUES (?, ?)', [g.id, id]);
    await db.run('UPDATE gatherings SET headcount = ? WHERE id = ?', [headcount, g.id]);
    return detail();
  }

  if (action === '/finalize' && method === 'POST') {
    const body = await readJson(request);
    const start = Number(body.start);
    if (!Number.isInteger(start)) throw new ValidationError('Pick a time');
    if (start <= now) throw new ValidationError('That time has passed. Pick another.');
    // S5: on a poll by parts of the day, `start` is the part Venn knows and `at` the time the organizer chose in it.
    let at = null;
    if (g.poll_layout === 'parts' && body.at !== undefined && body.at !== null) {
      at = Number(body.at);
      if (!Number.isInteger(at) || at % MINUTE) throw new ValidationError('Pick a time');
      if (at <= now) throw new ValidationError('That time has passed. Pick another.');
      // Forge (#489): a time on another day would be moved back to the part's usual start by the next sync.
      if (clubDay(at, g.club_timezone) !== clubDay(start, g.club_timezone)) throw new ValidationError('Pick a time on that day');
    }
    if (g.venn_id) {
      try {
        await venn.finalize(g.venn_id, g.admin_token, start);
      } catch (e) {
        if (e instanceof VennError) throw new HttpError(e.status === 400 ? 400 : 502, `Venn: ${e.message}`);
        throw new HttpError(502, "Venn isn't answering right now. Try again in a moment.");
      }
      await syncPoll(db, g, venn, now);
      g = await load(g.id, me.club_id);
      if (g.poll_layout === 'parts') {
        const part = partOf(
          JSON.parse(g.poll_options || '[]').find((o) => o.start === start) ?? { start, end: start },
          g.club_timezone,
        );
        const when = at ?? (part ? usualStartMs({ start }, part, g.club_timezone) : start);
        await setDate(db, g, when, when + (g.poll_length || DEFAULT_LENGTH) * MINUTE, now);
      } else if (g.status === 'proposing') {
        // Venn accepted the date but the poll didn't come back with it; set it from the request.
        const best = g.best_time ? JSON.parse(g.best_time) : null;
        await setDate(db, g, start, best?.start === start ? best.end : start + DEFAULT_LENGTH * MINUTE, now);
      }
    } else {
      const length = g.ends_at && g.starts_at ? g.ends_at - g.starts_at : DEFAULT_LENGTH * MINUTE;
      await setDate(db, g, start, start + length, now);
    }
    return detail();
  }

  if (!action && method === 'PATCH') {
    const body = await readJson(request);
    const next = {
      title: 'title' in body ? text(body.title, 'Title', { max: 120, required: true }) : g.title,
      place: 'place' in body ? text(body.place, 'Place', { max: 200 }) : g.place,
      video_url: 'videoUrl' in body ? cleanUrl(body.videoUrl, 'Video link') : g.video_url,
      notes: 'notes' in body ? text(body.notes, 'Notes', { max: 2000 }) : g.notes,
      recap: 'recap' in body ? text(body.recap, 'Recap', { max: 5000 }) : g.recap,
      questions: 'questions' in body ? JSON.stringify(cleanQuestions(body.questions)) : g.questions,
      book_id: g.book_id,
      host_member_id: g.host_member_id,
      // The form offers one "monthly" and one "quarterly", so saving a "last Tuesday" series keeps it last.
      repeat:
        'repeat' in body
          ? repeatFrom(body.repeat) && g.repeat === `${repeatFrom(body.repeat)}_last`
            ? g.repeat
            : repeatFrom(body.repeat)
          : (g.repeat ?? null),
    };
    if ('bookId' in body) {
      if (body.bookId && !(await db.first('SELECT id FROM books WHERE id = ? AND club_id = ?', [body.bookId, me.club_id])))
        throw new ValidationError('That book is not on the shelf');
      next.book_id = body.bookId || null;
      // The book for a gathering still to come is the club's next read.
      if (next.book_id && (g.status === 'proposing' || g.status === 'set'))
        await db.run("UPDATE books SET status = 'up_next', up_next_at = ? WHERE id = ? AND status = 'nominated'", [
          now,
          next.book_id,
        ]);
    }
    if ('hostMemberId' in body) {
      if (
        body.hostMemberId &&
        !(await db.first('SELECT id FROM members WHERE id = ? AND club_id = ?', [body.hostMemberId, me.club_id]))
      )
        throw new ValidationError('No such host');
      next.host_member_id = body.hostMemberId || null;
    }
    // S7: new times for the poll, until someone other than the organizer answers. Venn is changed first, so a refusal
    // leaves Stoa as it was.
    if ('options' in body) {
      if (g.status !== 'proposing' || !g.venn_id) throw new ValidationError('Only a date poll’s times can change');
      const options = cleanOptions(body.options, now);
      const { layout, lengthMinutes } = cleanLayout(options, g.poll_layout ?? 'times', g.poll_length, g.club_timezone);
      const club = await getClub(db, me.club_id);
      const book = next.book_id ? await db.first('SELECT title FROM books WHERE id = ?', [next.book_id]) : null;
      const deadline = g.deadline && g.deadline > now + 60 * MINUTE ? g.deadline : null;
      try {
        await venn.updatePoll(
          g.venn_id,
          g.admin_token,
          vennPollFields({
            title: next.title,
            club,
            options,
            organizer: me.name,
            place: next.place,
            book,
            layout,
            brand: g.brand_id,
            deadline,
            env,
          }),
        );
      } catch (e) {
        if (e instanceof VennError && e.status === 409)
          throw new HttpError(409, 'People have answered, so the times can’t change. Cancel and plan again if you need to.');
        if (e instanceof VennError) throw new HttpError(e.status === 400 ? 400 : 502, `Venn: ${e.message}`);
        throw new HttpError(502, "Venn isn't answering right now. Try again in a moment.");
      }
      await db.run('UPDATE venn_polls SET options = ?, ranked = ?, best_time = NULL, length_minutes = ? WHERE gathering_id = ?', [
        JSON.stringify(options),
        '[]',
        lengthMinutes,
        g.id,
      ]);
      await syncPoll(db, await load(g.id, me.club_id), venn, now);
    }
    await db.run(
      'UPDATE gatherings SET title = ?, place = ?, video_url = ?, notes = ?, recap = ?, questions = ?, book_id = ?, host_member_id = ?, repeat = ? WHERE id = ?',
      [
        next.title,
        next.place,
        next.video_url,
        next.notes,
        next.recap,
        next.questions,
        next.book_id,
        next.host_member_id,
        next.repeat,
        g.id,
      ],
    );
    // A new date or time for a gathering that already has one. Reminders follow the new date.
    if ('startsAt' in body) {
      if (g.status === 'proposing') throw new ValidationError('Pick the date in the poll first');
      if (g.status === 'cancelled') throw new ValidationError('This gathering was cancelled');
      const start = Number(body.startsAt);
      const end =
        'endsAt' in body
          ? Number(body.endsAt)
          : start + (g.ends_at && g.starts_at ? g.ends_at - g.starts_at : DEFAULT_LENGTH * MINUTE);
      if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start)
        throw new ValidationError('Pick a start before the end');
      if (end - start > 24 * 60 * MINUTE) throw new ValidationError('A gathering can last up to a day');
      if (end > now) await setDate(db, g, start, end, now);
      else await db.run('UPDATE gatherings SET starts_at = ?, ends_at = ? WHERE id = ?', [start, end, g.id]);
      // The organizer chose it now, so it no longer reads as set by Stoa.
      if (g.auto_set_at) await db.run('UPDATE gatherings SET auto_set_at = NULL WHERE id = ?', [g.id]);
    }
    return detail();
  }

  if (action === '/cancel' && method === 'POST') {
    if (g.status === 'held') throw new HttpError(409, 'This gathering has already happened');
    if (g.status !== 'cancelled') {
      if (g.venn_id && g.status === 'proposing') {
        try {
          await venn.deletePoll(g.venn_id, g.admin_token);
        } catch (e) {
          console.error('Venn poll not deleted', e.message);
        }
      }
      const cancelled = await db.run(
        "UPDATE gatherings SET status = 'cancelled', cancelled_at = ?, repeat = NULL WHERE id = ? AND status != 'cancelled'",
        [now, g.id],
      );
      // Cancelling one of a series skips it: the series carries on with the next one. Only the
      // request that cancelled it does, so cancelling twice at once can't make two.
      if (changes(cancelled) && g.repeat && g.starts_at)
        await continueSeries(db, { ...g, book_id: null }, Math.max(now, g.starts_at));
    }
    return detail();
  }

  if (action === '/restore' && method === 'POST') {
    if (g.status !== 'cancelled') throw new HttpError(409, 'This gathering is not cancelled');
    if (!g.starts_at) throw new HttpError(409, 'Plan it again with new dates instead');
    await db.run('UPDATE gatherings SET status = ?, cancelled_at = NULL WHERE id = ?', [
      (g.ends_at ?? g.starts_at) < now ? 'held' : 'set',
      g.id,
    ]);
    return detail();
  }

  if (!action && method === 'DELETE') {
    if (g.venn_id) {
      try {
        await venn.deletePoll(g.venn_id, g.admin_token);
      } catch (e) {
        console.error('Venn poll not deleted', e.message);
      }
    }
    await forgetSubject(db, 'gathering', g.id);
    await db.run('DELETE FROM rsvps WHERE gathering_id = ?', [g.id]);
    await db.run('DELETE FROM attendance WHERE gathering_id = ?', [g.id]);
    await db.run('DELETE FROM poll_answers WHERE gathering_id = ?', [g.id]);
    await db.run('DELETE FROM venn_polls WHERE gathering_id = ?', [g.id]);
    // A "Your own pick" round it led to stays, with "Set a date later" (rounds.js); its picks stay with the round.
    await db.run('UPDATE club_rounds SET gathering_id = NULL WHERE gathering_id = ?', [g.id]);
    await db.run('DELETE FROM gatherings WHERE id = ?', [g.id]);
    return json({ ok: true });
  }

  return null;
}

/**
 * The timer's pass over open date polls (poll-deadline.js), with the Venn reads and the date-setting it needs.
 * Called from the 15-minute cron, whether or not email is set up.
 */
export async function runGatheringPolls(db, { env = {}, now = Date.now(), fetchImpl = fetch } = {}) {
  const venn = createVennClient({ baseUrl: env.VENN_URL, fetchImpl });
  const full = (id) => db.first(`${SELECT} WHERE g.id = ?`, [id]);
  return runPollDeadlines(db, {
    now,
    held: (row) => !DEADLINE_ON_CLUB_SITES && Boolean(clubSiteUrl(env, row.club_id)),
    syncPoll: async (row) => {
      const g = await full(row.id);
      if (g) await syncPoll(db, g, venn, now);
    },
    pick: async (row, best) => {
      const g = await full(row.id);
      if (!g || g.status !== 'proposing') return;
      await venn.finalize(g.venn_id, g.admin_token, best.start);
      await syncPoll(db, g, venn, now);
      const after = await full(row.id);
      if (after?.status === 'proposing') {
        // S5: a part of a day gets the part's usual start (7 PM for an evening), for the gathering's length.
        const part = after.poll_layout === 'parts' ? partOf(best, after.club_timezone) : null;
        const start = part ? usualStartMs(best, part, after.club_timezone) : best.start;
        await setDate(db, after, start, part ? start + (after.poll_length || DEFAULT_LENGTH) * MINUTE : best.end, now);
      }
      await db.run("UPDATE gatherings SET auto_set_at = ? WHERE id = ? AND status = 'set'", [now, row.id]);
    },
  }).catch((e) => {
    console.error('Poll pass failed:', e?.message || e);
    return [];
  });
}

/**
 * C7 (Juno's audit): a gathering with no book of its own still says what the club is reading, while it's ahead.
 * { clubReading: { id, title, authors, cover } } or nothing.
 */
async function clubReading(db, g, now) {
  if (g.book_id || !['proposing', 'set'].includes(g.status)) return {};
  const id = await currentRead(db, g.club_id, now);
  const b = id
    ? await db.first('SELECT id, title, authors, cover_url FROM books WHERE id = ? AND club_id = ?', [id, g.club_id])
    : null;
  return b
    ? {
        clubReading: {
          id: b.id,
          title: b.title,
          authors: b.authors ? JSON.parse(b.authors) : [],
          cover: coverPath('book', { id: b.id, cover_url: b.cover_url }),
        },
      }
    : {};
}
