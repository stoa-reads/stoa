// Deleting an account. The account is every membership linked to one reader. Deleting it takes the person out of every
// club they're in. With the 7-day grace (DELETE_GRACE_DAYS, 7 unless set to "0"), a request hides the account at
// once and signs it out everywhere, and nothing is erased until the daily job runs on day 7. Any sign-in before then
// cancels it. With 0 (tests only), the erase runs inside the request.
//
// Rules that keep other people's data safe:
//   - The only organiser of a club that has other members can't delete until someone else looks after it (409, and
//     nothing changes). Account deletion never promotes anyone and never deletes a club other people are in.
//   - A club where the person is the only member closes with the account only when its id was sent in
//     `deleteClubs`, so they saw it named. It takes no new members while the deletion is pending.
//   - Memberships are matched by reader_id or a shared Google or GitHub sign-in, never by email alone.
//   - Nothing is emailed, and nothing about the person goes to a log, a model or analytics (counts only).
import { deleteClubWrites, memberEraseWrites } from './club.js';
import { forgetSignals } from './signals.js';
import { verifyPassword } from './password.js';
import { HttpError, ValidationError } from './validate.js';
import { DAY, MINUTE } from './limits.js';

export const DEFAULT_GRACE_DAYS = 7;
/** How long a sign-in counts as fresh for deleting the account (Forge §3). */
export const REAUTH_WINDOW = 10 * MINUTE;
/** A pending account still blocked after this long is counted apart in job_runs, for Forge to raise with Atlas. */
export const BLOCKED_ALERT = 30 * DAY;
const NO_CLUB = '';

/** 7, or 0 when DELETE_GRACE_DAYS is exactly "0". Any other value is 7: the grace can't be shortened by a typo. */
export function graceDays(env = {}) {
  const v = env.DELETE_GRACE_DAYS;
  return v === 0 || v === '0' ? 0 : DEFAULT_GRACE_DAYS;
}

export { assertTakingMembers, clubClosing, NOT_TAKING, pendingMemberIds, pendingMemberSql, readerPending } from './pending.js';

// ---- The account and its plan ---------------------------------------------------------------------------------

/**
 * Every membership of the account `me` belongs to: the ones linked by reader_id, plus any linked to them only through
 * a shared Google or GitHub sign-in that nobody has linked yet (the rule sign-in uses). Reads only: `links` lists the
 * memberships to link, which the delete writes in its own batch. `unlinked` counts other memberships with the same
 * email that aren't provably the same person; they are left alone (Forge §1).
 */
export async function accountOf(db, me) {
  const shared = me.reader_id
    ? null
    : await db.first(
        `SELECT m.reader_id FROM identities i
           JOIN identities j ON j.provider = i.provider AND j.subject = i.subject AND j.member_id != i.member_id
           JOIN members m ON m.id = j.member_id
         WHERE i.member_id = ? AND m.reader_id IS NOT NULL LIMIT 1`,
        [me.id],
      );
  const readerId = me.reader_id || shared?.reader_id || me.id;
  const byId = new Map((await db.all('SELECT * FROM members WHERE reader_id = ?', [readerId])).map((m) => [m.id, m]));
  const links = [];
  if (!byId.has(me.id)) {
    byId.set(me.id, { ...(await db.first('SELECT * FROM members WHERE id = ?', [me.id])), reader_id: readerId });
    links.push(me.id);
  }
  for (let round = 0; round < 5; round++) {
    const ids = [...byId.keys()];
    const loose = await db.all(
      `SELECT DISTINCT o.* FROM identities i
         JOIN identities j ON j.provider = i.provider AND j.subject = i.subject AND j.member_id != i.member_id
         JOIN members o ON o.id = j.member_id
       WHERE i.member_id IN (${ids.map(() => '?').join(', ')}) AND o.reader_id IS NULL`,
      ids,
    );
    const fresh = loose.filter((o) => !byId.has(o.id));
    if (!fresh.length) break;
    for (const o of fresh) {
      byId.set(o.id, { ...o, reader_id: readerId });
      links.push(o.id);
    }
  }
  const memberships = [...byId.values()].sort((x, y) => x.joined_at - y.joined_at);
  const mine = memberships.map((m) => m.id);
  const emails = [...new Set(memberships.map((m) => m.email).filter(Boolean))];
  let unlinked = 0;
  for (const address of emails)
    unlinked += (
      await db.first(`SELECT COUNT(*) AS n FROM members WHERE email = ? AND id NOT IN (${mine.map(() => '?').join(', ')})`, [
        address,
        ...mine,
      ])
    ).n;
  return { readerId, memberships, unlinked, links };
}

/** The statements that link `links` to the reader, first in the delete's batch. */
const linkWrites = (readerId, links) => links.map((id) => ['UPDATE members SET reader_id = ? WHERE id = ?', [readerId, id]]);

const count = async (db, sql, params) => (await db.first(sql, params)).n;

/**
 * What deleting would do in each club: the person's own counts there and whether anything blocks it. Every other
 * membership counts as a member, pending or not, so a club closing with this account never takes another pending
 * person's data before their own 7 days are up (Forge, #421 review). Pending people don't count as organisers
 * (Forge 04:31, rule 1).
 */
async function clubPlan(db, m, readerId) {
  const club = await db.first('SELECT id, name FROM clubs WHERE id = ?', [m.club_id]);
  if (!club) return null;
  const notPendingOther = `id != ? AND (reader_id IS NULL OR reader_id NOT IN (SELECT reader_id FROM account_deletions WHERE reader_id != ?))`;
  const others = await count(db, 'SELECT COUNT(*) AS n FROM members WHERE club_id = ? AND id != ?', [club.id, m.id]);
  const otherOrganisers = await count(
    db,
    `SELECT COUNT(*) AS n FROM members WHERE club_id = ? AND role = 'organizer' AND ${notPendingOther}`,
    [club.id, m.id, readerId],
  );
  const blocker = others === 0 ? 'only-member' : m.role === 'organizer' && otherOrganisers === 0 ? 'only-organiser' : null;
  const id = [m.id];
  return {
    clubId: club.id,
    // Their own membership there, for "Leave this club instead" and switching to choose an organiser.
    memberId: m.id,
    name: club.name,
    role: m.role,
    members: others + 1,
    blocker,
    counts: {
      reviews: await count(db, 'SELECT COUNT(*) AS n FROM reviews WHERE member_id = ?', id),
      posts: await count(db, 'SELECT COUNT(*) AS n FROM posts WHERE member_id = ?', id),
      openVotes: await count(
        db,
        "SELECT COUNT(*) AS n FROM ballots WHERE member_id = ? AND vote_id IN (SELECT id FROM votes WHERE status = 'open')",
        id,
      ),
      rsvps: await count(db, 'SELECT COUNT(*) AS n FROM rsvps WHERE member_id = ?', id),
      picks: await count(db, 'SELECT COUNT(*) AS n FROM round_picks WHERE member_id = ? AND skipped = 0', id),
      sharebacks: await count(db, 'SELECT COUNT(*) AS n FROM round_sharebacks WHERE member_id = ?', id),
    },
  };
}

/** The dry run behind Juno's step 2: the person's own rows and memberships only, and nothing is written. */
export async function deletionPreview(db, me) {
  const { readerId, memberships, unlinked } = await accountOf(db, me);
  const clubs = [];
  for (const m of memberships) {
    if (m.club_id === NO_CLUB) continue;
    const plan = await clubPlan(db, m, readerId);
    if (plan) clubs.push(plan);
  }
  const reader = await db.first('SELECT public FROM readers WHERE id = ?', [readerId]);
  return {
    clubs,
    books: await count(db, 'SELECT COUNT(*) AS n FROM reader_books WHERE reader_id = ?', [readerId]),
    publicPage: Boolean(reader?.public),
    hasPassword: memberships.some((m) => m.password_hash),
    unlinked,
    graceDays: null, // filled in by the route
  };
}

/** Clubs that block the deletion: an open only-organiser blocker, or an only-member club not named in deleteClubs. */
function blockersOf(plans, deleteClubs) {
  return plans.filter((c) => c.blocker === 'only-organiser' || (c.blocker === 'only-member' && !deleteClubs.includes(c.clubId)));
}

const blockedBody = (blocking) => ({
  error: 'Something needs sorting out before this account can be deleted.',
  blockers: blocking.map((c) => ({ clubId: c.clubId, name: c.name, blocker: c.blocker, members: c.members })),
});

// ---- The erase ------------------------------------------------------------------------------------------------

/**
 * Erases the account now, in one batch: every membership's content and sign-ins, the reader's own books, page and
 * signals, the clubs it closes, and the pending row. Re-checks blockers first; returns { erased: false, blocking }
 * without writing anything when one is open.
 */
export async function eraseAccount(db, readerId, deleteClubs, { now = Date.now() } = {}) {
  const memberships = await db.all('SELECT * FROM members WHERE reader_id = ?', [readerId]);
  const plans = [];
  for (const m of memberships) if (m.club_id !== NO_CLUB) plans.push(await clubPlan(db, m, readerId));
  const live = plans.filter(Boolean);
  const blocking = blockersOf(live, deleteClubs);
  if (blocking.length) return { erased: false, blocking };
  const closing = new Set(live.filter((c) => c.blocker === 'only-member').map((c) => c.clubId));
  const writes = [];
  for (const m of memberships) {
    if (closing.has(m.club_id)) continue; // the club's own delete below takes the membership with it
    writes.push(...(await memberEraseWrites(db, m, { erase: true, now })));
  }
  for (const clubId of closing) writes.push(...(await deleteClubWrites(db, { id: clubId }, { now, forAccount: true })));
  writes.push(...readerEraseWrites(readerId));
  await db.batch(writes);
  return { erased: true, memberships: memberships.length, clubs: live.length, closed: closing.size };
}

/** The reader's own things, once: books, next list, page and handle, signals, and the pending row. */
export const readerEraseWrites = (readerId) => [
  ['DELETE FROM reader_books WHERE reader_id = ?', [readerId]],
  ['DELETE FROM reader_next WHERE reader_id = ?', [readerId]],
  ['DELETE FROM reader_prefs WHERE reader_id = ?', [readerId]],
  ['DELETE FROM reader_goals WHERE reader_id = ?', [readerId]],
  ['DELETE FROM api_keys WHERE reader_id = ?', [readerId]],
  // Invites they made go; one they joined with forgets who used it (it still counts for whoever sent it).
  ['DELETE FROM invites WHERE reader_id = ?', [readerId]],
  ['DELETE FROM push_devices WHERE reader_id = ?', [readerId]],
  ['UPDATE invites SET used_by = NULL WHERE used_by = ?', [readerId]],
  ['DELETE FROM readers WHERE id = ?', [readerId]],
  ...forgetSignals(readerId),
  ['DELETE FROM account_deletions WHERE reader_id = ?', [readerId]],
];

// ---- The request ----------------------------------------------------------------------------------------------

/**
 * Whether this session signed in, or re-entered its password, within the last 10 minutes (Forge §3). A browser that
 * only switched clubs or handed its sign-in to the site keeps its old time, so switching can't freshen a stolen cookie.
 */
export async function recentlyConfirmed(db, me, now) {
  const at = me.session_authed_at;
  return Boolean(at && now - at <= REAUTH_WINDOW);
}

/** Password re-entry for the delete screen: marks this session as confirmed for 10 minutes. */
export async function reauthWithPassword(db, me, password, now) {
  if (typeof password !== 'string' || !password) throw new ValidationError('Enter your password');
  const { memberships } = await accountOf(db, me);
  let ok = false;
  for (const m of memberships) if (m.password_hash && (await verifyPassword(password, m.password_hash))) ok = true;
  if (!ok) throw new HttpError(403, 'That password isn’t right.');
  await db.run('UPDATE sessions SET reauth_at = ? WHERE member_id = ? AND substr(token_hash, 1, 16) = ?', [
    now,
    me.id,
    me.session_id,
  ]);
  me.session_authed_at = now;
}

/**
 * DELETE /api/me. Checks the confirmation, the fresh sign-in and every blocker before anything is written. With the
 * grace, one batch adds the pending row and ends every session of the account; without it, erases now.
 * Returns { status, body }.
 */
export async function requestDeletion(db, me, body, { env = {}, now = Date.now() } = {}) {
  if (body.confirm !== 'delete') throw new ValidationError('To delete your account, send { "confirm": "delete" }');
  const deleteClubs = Array.isArray(body.deleteClubs) ? body.deleteClubs.filter((x) => typeof x === 'string').slice(0, 50) : [];
  if (!(await recentlyConfirmed(db, me, now)))
    return { status: 403, body: { error: 'Please confirm it’s you first.', reauth: true } };
  const { readerId, memberships, unlinked, links } = await accountOf(db, me);
  const plans = [];
  for (const m of memberships) if (m.club_id !== NO_CLUB) plans.push(await clubPlan(db, m, readerId));
  const live = plans.filter(Boolean);
  const blocking = blockersOf(live, deleteClubs);
  if (blocking.length) return { status: 409, body: blockedBody(blocking) };
  const closing = live.filter((c) => c.blocker === 'only-member').map((c) => c.clubId);
  const grace = graceDays(env);
  if (grace === 0) {
    if (links.length) await db.batch(linkWrites(readerId, links));
    const done = await eraseAccount(db, readerId, closing, { now });
    if (!done.erased) return { status: 409, body: blockedBody(done.blocking) };
    console.log(JSON.stringify({ event: 'account-deleted', memberships: done.memberships, clubs: done.clubs }));
    return { status: 200, body: { ok: true, erased: true, clubs: live.length, unlinked } };
  }
  const dueAt = now + grace * DAY;
  const ids = memberships.map((m) => m.id);
  const marks = ids.map(() => '?').join(', ');
  await db.batch([
    ...linkWrites(readerId, links),
    [
      'INSERT OR REPLACE INTO account_deletions (reader_id, requested_at, due_at, delete_clubs) VALUES (?, ?, ?, ?)',
      [readerId, now, dueAt, JSON.stringify(closing)],
    ],
    // Signed out everywhere, this browser included, and every way back in that doesn't prove it's them again.
    ...['sessions', 'site_handoffs', 'login_links'].map((t) => [`DELETE FROM ${t} WHERE member_id IN (${marks})`, ids]),
  ]);
  console.log(JSON.stringify({ event: 'account-deletion-requested', memberships: ids.length, clubs: live.length }));
  return { status: 200, body: { ok: true, erased: false, dueAt, clubs: live.length, unlinked } };
}

// Cancel on sign-in lives in auth.js createSession, so every sign-in path is covered (Forge 04:31, rule 3).

// ---- The daily job (registered in schedule.js only after SRE and Forge review) ---------------------------------

/**
 * Erases every account whose 7 days are up, re-checking blockers at run time. A blocked account stays pending and is
 * retried the next day; it is never erased by promoting someone or by closing a club others are in. Counts only.
 */
/** At most this many erases a run (Forge, SRE review): one invocation's D1 writes stay bounded; the rest go tomorrow. */
export const ERASE_PER_RUN = 25;
/** And at most this many rows looked at a run, blocked ones included: a bound on the reads too (Forge). */
export const EXAMINE_PER_RUN = 200;

export async function runAccountErasure(db, { now = Date.now(), limit = ERASE_PER_RUN, examine = EXAMINE_PER_RUN } = {}) {
  const due = await db.all('SELECT * FROM account_deletions WHERE due_at <= ? ORDER BY due_at', [now]);
  let erased = 0;
  let blocked = 0;
  let blockedOver30d = 0;
  let failed = 0;
  let deferred = 0;
  let examined = 0;
  for (const row of due) {
    // The cap counts erase attempts (the writes), oldest due first. A blocked account only reads, so a long-blocked
    // one at the head of the queue never holds back the accounts behind it.
    if (erased + failed >= limit || examined >= examine) {
      deferred++;
      continue;
    }
    examined++;
    let clubs;
    try {
      clubs = JSON.parse(row.delete_clubs || '[]');
    } catch {
      clubs = []; // an unreadable list closes no club: the only-member blocker then keeps the account pending
    }
    try {
      const done = await eraseAccount(db, row.reader_id, clubs, { now });
      if (done.erased) erased++;
      else {
        blocked++;
        if (now - row.due_at > BLOCKED_ALERT) blockedOver30d++;
      }
    } catch {
      failed++; // the batch changed nothing; tomorrow tries again
    }
  }
  const pending = (await db.first('SELECT COUNT(*) AS n FROM account_deletions')).n;
  return { status: failed ? 'error' : 'ok', erased, blocked, blocked_over_30d: blockedOver30d, failed, deferred, pending };
}
