// Accounts before clubs, on a hosted Stoa (SITE_URL set, see signup.js). Signing up makes an
// account that belongs to no club yet; starting a club or opening an invite link comes after, in
// the app. An account with no club is a members row whose club_id is NO_CLUB (''), so sessions,
// passwords, Google sign-in and settings all work for it as they do for any member. Club routes
// refuse it (requireMember in club.js), and the app shows it a welcome with ways into a club.
//
//   OPTIONS /api/accounts    CORS preflight from the website
//   POST    /api/accounts    { name, email, password?, intent? } -> { signInUrl }  (the website's sign-up form)
//   POST    /api/me/clubs    signed in: { clubName, tagline?, timezone, visibility? } -> your new club, signed in as its organizer
//   GET     /api/me/clubs    signed in: the clubs you belong to, to switch between
//   POST    /api/me/switch   signed in: { memberId } -> this browser opens that club instead
//
// "Continue with Google" makes an account too: see the signin intent in oauth.js.

import { clubImages } from './club-image.js';
import { NO_CLUB, createLoginLink, createSession, randomId, sessionCookie, sha256 } from './auth.js';
import { emailEnabled } from './email.js';
import { requireAccount, publicClub, publicMember, isBlocked, INVITE_GONE } from './club.js';
import { clientIp, hit, DAY, HOUR, MINUTE } from './limits.js';
import { setPassword, signupPassword } from './password.js';
import { corsHeaders, foreignOrigin, isHosted } from './signup.js';
import { readerIdFor } from './reading.js';
import { assertTakingMembers } from './pending.js';
import { savableBook, savablePick } from './picks.js';
import { visibilityValue } from './explore.js';
import { HttpError, email as cleanEmail, readJson, text, timezone } from './validate.js';
import { isOneSite } from './one-site.js';
import { inviteForNewAccount } from './invites.js';
import { sendWelcome } from './welcome-mail.js';

/** A club id as the app makes them, for the public club someone signs up to join. */
const CLUB_ID = /^[A-Za-z0-9]{6,40}$/;

const SIGNUPS_PER_HOUR = 5;
const TAKEN_PER_HOUR = 10; // "you already have an account" answers, per IP (SP08-07)

export const inClub = (member) => Boolean(member?.club_id);

/**
 * Of the memberships one email or account opens, the ones to offer: an account with no club only
 * when there's no club membership to open instead, and only the home club's on a club's own address.
 */
export function preferClubs(rows, home = null) {
  // On a club's own address (club-sites.js), its membership is the one to open.
  const here = home && rows.find((r) => r.club_id === home);
  if (here) return [here];
  const clubs = rows.filter(inClub);
  return clubs.length ? clubs : rows.slice(0, 1);
}

/** Makes an account that belongs to no club yet. Returns the new members row. */
export async function createAccount(db, { name, email }, now) {
  const id = randomId();
  await db.run('INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES (?, ?, ?, ?, ?, ?)', [
    id,
    NO_CLUB,
    name,
    email,
    'member',
    now,
  ]);
  return db.first('SELECT * FROM members WHERE id = ?', [id]);
}

/** Whether any account or membership already uses this email. */
export const emailInUse = async (db, address) =>
  Boolean(address && (await db.first('SELECT 1 FROM members WHERE email = ? LIMIT 1', [address])));

/**
 * Puts a signed-in person into a club. An account with no club moves in whole (its sessions,
 * password and linked Google account come along). Someone already in another club gets a new
 * membership with the same profile, password and linked accounts, and this browser switches to it.
 * Returns the membership and, when it's a new one, the cookie for it.
 */
export async function enterClub(db, me, club, role, now, request) {
  await assertTakingMembers(db, club.id);
  if (role === 'member' && (await isBlocked(db, club.id, me.email))) throw new HttpError(404, INVITE_GONE);
  if (!inClub(me)) {
    await db.run('UPDATE members SET club_id = ?, role = ?, joined_at = ? WHERE id = ?', [club.id, role, now, me.id]);
    return { member: await db.first('SELECT * FROM members WHERE id = ?', [me.id]), cookie: null };
  }
  const id = await copyMembership(db, me, club.id, role, now);
  // This browser moves to the new membership; its old session ends.
  await db.run('DELETE FROM sessions WHERE member_id = ? AND substr(token_hash, 1, 16) = ?', [me.id, me.session_id]);
  const token = await createSession(db, id, now, request, { authedAt: me.session_authed_at ?? null });
  return { member: await db.first('SELECT * FROM members WHERE id = ?', [id]), cookie: sessionCookie(token, request) };
}

/**
 * A new membership for the same person in another club (or in no club, with NO_CLUB): the same
 * profile, password, linked Google or GitHub accounts and own books. Returns its id.
 */
export async function copyMembership(db, me, clubId, role, now) {
  const readerId = await readerIdFor(db, me);
  const id = randomId();
  await db.run(
    `INSERT INTO members (id, club_id, name, email, photo, bio, currently_reading, topics, role, email_updates, email_prefs,
       password_hash, password_set_at, reader_id, email_unconfirmed, joined_at)
     SELECT ?, ?, name, email, photo, bio, currently_reading, topics, ?, email_updates, email_prefs, password_hash, password_set_at, ?,
       email_unconfirmed, ?
     FROM members WHERE id = ?`,
    [id, clubId, role, readerId, now, me.id],
  );
  const identities = await db.all('SELECT provider, subject, email FROM identities WHERE member_id = ?', [me.id]);
  for (const i of identities)
    await db.run('INSERT INTO identities (provider, subject, member_id, email, created_at) VALUES (?, ?, ?, ?, ?)', [
      i.provider,
      i.subject,
      id,
      i.email,
      now,
    ]);
  return id;
}

/**
 * The clubs a signed-in person can switch between: memberships of the same reader (made from this
 * account, or joined through a shared Google or GitHub sign-in). Never matched by email alone,
 * because joining a club doesn't prove you own the address (see reading.js).
 */
export async function yourClubs(db, me, now = null) {
  if (!inClub(me)) return [];
  const readerId = await readerIdFor(db, me);
  const rows = await db.all(
    `SELECT m.id, m.role, m.club_id, m.joined_at, c.name AS club, c.timezone FROM members m JOIN clubs c ON c.id = m.club_id
     WHERE m.reader_id = ? AND m.club_id != ? ORDER BY c.name COLLATE NOCASE`,
    [readerId, NO_CLUB],
  );
  // Each club's next set gathering, for the switcher and Home (app UX sprint, PR 2). Only these clubs,
  // which are all this reader's own memberships, and only the date: no title, place or who's going.
  const next = new Map();
  if (now != null && rows.length) {
    const found = await db.all(
      `SELECT id, club_id, starts_at FROM gatherings
       WHERE club_id IN (${rows.map(() => '?').join(', ')}) AND status = 'set' AND starts_at > ?
       ORDER BY starts_at, id`,
      [...rows.map((r) => r.club_id), now],
    );
    // The first per club; its id makes the Home line one tap to the gathering (PR 7).
    for (const f of found) if (!next.has(f.club_id)) next.set(f.club_id, f);
  }
  // Each club's photo or logo, where its organizer set one (club-image.js, C1): the switcher and Your clubs show it.
  const images = await clubImages(
    db,
    rows.map((r) => r.club_id),
  );
  return rows.map((r) => ({
    memberId: r.id,
    image: images.get(r.club_id) ?? null,
    // The club's id: its address on stoareads.com (/clubs/<id>). Not a secret; joining needs the invite code.
    clubId: r.club_id,
    club: r.club,
    role: r.role,
    current: r.id === me.id,
    joinedAt: r.joined_at,
    ...(now != null
      ? {
          next: next.get(r.club_id)?.starts_at ?? null,
          nextId: next.get(r.club_id)?.id ?? null,
          timezone: r.timezone || null,
        }
      : {}),
  }));
}

const RSVP_WINDOW = 14 * DAY;

/**
 * Today across your clubs (app UX sprint, PR 5): open votes you haven't cast and gatherings in the
 * next two weeks you haven't answered, in every club this reader belongs to and no other. Each item
 * names its membership, so one tap can switch club and open it. Reading now comes from your own books.
 */
export async function today(db, me, now) {
  const readerId = await readerIdFor(db, me);
  const mine = inClub(me)
    ? await db.all(
        `SELECT m.id, m.club_id, c.name AS club, c.timezone FROM members m JOIN clubs c ON c.id = m.club_id
         WHERE m.reader_id = ? AND m.club_id != ?`,
        [readerId, NO_CLUB],
      )
    : [];
  const reading = await db.all(
    "SELECT id, title FROM reader_books WHERE reader_id = ? AND shelf = 'reading' ORDER BY updated_at DESC LIMIT 3",
    [readerId],
  );
  if (!mine.length) return { items: [], reading };
  const byClub = new Map(mine.map((m) => [m.club_id, m]));
  const clubs = mine.map((m) => m.club_id);
  const members = mine.map((m) => m.id);
  const q = (list) => list.map(() => '?').join(', ');
  const [votes, gatherings] = await Promise.all([
    db.all(
      `SELECT v.id, v.club_id, v.title, v.closes_at FROM votes v
       WHERE v.club_id IN (${q(clubs)}) AND v.status = 'open' AND (v.closes_at IS NULL OR v.closes_at > ?)
         AND NOT EXISTS (SELECT 1 FROM ballots b WHERE b.vote_id = v.id AND b.member_id IN (${q(members)}))`,
      [...clubs, now, ...members],
    ),
    db.all(
      `SELECT g.id, g.club_id, g.title, g.starts_at FROM gatherings g
       WHERE g.club_id IN (${q(clubs)}) AND g.status = 'set' AND g.starts_at > ? AND g.starts_at <= ?
         AND NOT EXISTS (SELECT 1 FROM rsvps r WHERE r.gathering_id = g.id AND r.member_id IN (${q(members)}))`,
      [...clubs, now, now + RSVP_WINDOW, ...members],
    ),
  ]);
  const about = (row) => {
    const m = byClub.get(row.club_id);
    return { club: m.club, memberId: m.id, current: m.id === me.id, timezone: m.timezone || null };
  };
  const items = [
    ...votes.map((v) => ({ kind: 'vote', id: v.id, title: v.title, closesAt: v.closes_at, path: `/votes/${v.id}`, ...about(v) })),
    ...gatherings.map((g) => ({
      kind: 'rsvp',
      id: g.id,
      title: g.title,
      startsAt: g.starts_at,
      path: `/gatherings/${g.id}`,
      ...about(g),
    })),
  ].sort((a, b) => (a.closesAt ?? a.startsAt ?? Infinity) - (b.closesAt ?? b.startsAt ?? Infinity));
  return { items, reading };
}

/** Handles /api/accounts and /api/me/clubs, or returns null when the path isn't one of them. */
export async function handleAccounts(request, db, ctx) {
  const { json, env = {}, now: clock = Date.now, fetchImpl = fetch, waitUntil } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;

  if (path === '/api/accounts') {
    if (!isHosted(env)) throw new HttpError(404, 'Not found');
    const headers = corsHeaders(request, env);
    if (method === 'OPTIONS') return headers ? new Response(null, { status: 204, headers }) : new Response(null, { status: 403 });
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    if (foreignOrigin(request, env)) throw new HttpError(403, 'Sign up on the StoaReads website');
    const reply = (data, status = 200) => json(data, status, headers ?? {});
    try {
      return await signUp(request, db, { env, now: clock(), url, reply, fetchImpl, waitUntil });
    } catch (e) {
      // Errors need the CORS headers too, or the website can't show what went wrong.
      if (e instanceof HttpError || e?.name === 'ValidationError')
        return reply({ error: e.message, ...(e.signIn ? { signIn: e.signIn } : {}) }, e instanceof HttpError ? e.status : 400);
      throw e;
    }
  }

  if (path === '/api/me/today' && method === 'GET') {
    const now = clock();
    const me = await requireAccount(db, request, now);
    return json(await today(db, me, now));
  }

  if (path === '/api/me/clubs' && method === 'GET') {
    const me = await requireAccount(db, request, clock());
    return json({ clubs: await yourClubs(db, me, clock()) });
  }

  if (path === '/api/me/switch' && method === 'POST') {
    const now = clock();
    const me = await requireAccount(db, request, now);
    await hit(db, [{ key: `switch:ip:${clientIp(request)}`, max: 60, windowMs: 15 * MINUTE }], now);
    const body = await readJson(request);
    const target = (await yourClubs(db, me)).find((c) => c.memberId === body.memberId);
    if (!target) throw new HttpError(404, 'That club isn’t one of yours');
    if (target.current) return json({ ok: true });
    // This browser moves to the other membership; its old session ends, as when joining a club.
    await db.run('DELETE FROM sessions WHERE member_id = ? AND substr(token_hash, 1, 16) = ?', [me.id, me.session_id]);
    const token = await createSession(db, target.memberId, now, request, { authedAt: me.session_authed_at ?? null });
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(token, request) });
  }

  if (path === '/api/me/clubs' && method === 'POST') {
    if (!isHosted(env)) throw new HttpError(404, 'This Stoa has one club');
    // A club's own address opens that club only; new clubs start on the Stoa's own address.
    if (env.HOME_CLUB) throw new HttpError(409, `Start a club at ${env.HOME_APP_URL || 'the main app'}`);
    const now = clock();
    const me = await requireAccount(db, request, now);
    const body = await readJson(request);
    const club = {
      id: randomId(),
      name: text(body.clubName, 'Club name', { max: 80, required: true }),
      tagline: text(body.tagline, 'Tagline', { max: 140 }),
      timezone: timezone(body.timezone),
      invite_code: randomId(12),
      // Private unless the organizer chose public (explore.js).
      visibility: body.visibility === undefined ? null : visibilityValue(body.visibility),
    };
    await hit(
      db,
      [
        {
          key: `new-club:${me.email || me.id}`,
          max: 5,
          windowMs: DAY,
          message: 'That is a lot of new clubs. Try again tomorrow.',
        },
      ],
      now,
    );
    await db.run(
      'INSERT INTO clubs (id, name, tagline, timezone, invite_code, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [club.id, club.name, club.tagline, club.timezone, club.invite_code, club.visibility, now],
    );
    const { member, cookie } = await enterClub(db, me, club, 'organizer', now, request);
    return json(
      { club: publicClub(club, member), member: publicMember(member, member) },
      201,
      cookie ? { 'set-cookie': cookie } : {},
    );
  }

  return null;
}

async function signUp(request, db, { env, now, url, reply, fetchImpl, waitUntil }) {
  const body = await readJson(request);
  // A field people never see. Bots fill it in; pretend it worked and do nothing.
  if (body.website) return reply({ signInUrl: null }, 201);

  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown';
  const ipHash = await sha256(`signup:${ip}`);
  const recent = await db.first('SELECT COUNT(*) AS n FROM signups WHERE ip_hash = ? AND created_at > ?', [ipHash, now - HOUR]);
  if (recent.n >= SIGNUPS_PER_HOUR) throw new HttpError(429, 'That is a lot of new accounts. Please try again in an hour.');

  const name = text(body.name, 'Your name', { max: 60, required: true });
  const address = cleanEmail(body.email);
  if (!address) throw new HttpError(400, 'Your email is required, so you can always sign back in');
  const password = signupPassword(body, address);
  const appUrl = (env.APP_URL || url.origin).replace(/\/+$/, '');
  // One site (one-site.js): signed up on stoareads.com in the mode, the browser carries on there. Emailed links keep
  // APP_URL until the move itself (plan step 4).
  const here = isOneSite(request) ? url.origin : appUrl;
  // "Start a club" on the website: after signing in, open the start-a-club form straight away.
  // "Save" on a book on the website: after signing in, save it (the app's /save/:id).
  // "Read with a club" on a book: after signing in, start a club with it (the app's /read/:id).
  const save = savableBook(body.save);
  const read = !save && savablePick(body.read);
  // "I've read it" on a book (WS-36): after signing in, the app's /finished/:id marks it read.
  const finished = !save && !read && savableBook(body.finished);
  // "Create an account" on a public club's page: after signing in, back to that club to join (S-A07).
  const club = !save && !read && !finished && typeof body.club === 'string' && CLUB_ID.test(body.club) ? body.club : null;
  const start = !save && !read && !finished && !club && body.intent === 'start';
  // "Join the Stoa Society" on stoareads.com/society: after signing in, the app's /society (SPEC-SOCIETY.md §3).
  const society = !save && !read && !finished && !club && !start && body.society === true;
  if (await emailInUse(db, address)) {
    // SP08-07: this answer says the email has an account, so it gets its own limit per IP; the
    // sign-up limit above counts only new accounts. Honest sign-ups never reach this line.
    await hit(db, [{ key: `signup-taken:ip:${ipHash}`, max: TAKEN_PER_HOUR, windowMs: HOUR }], now);
    const taken = new HttpError(409, 'You already have a Stoa account with that email. Sign in instead.');
    // The "Sign in" link keeps what they came to do (I-06): each of these pages signs in and carries on.
    taken.signIn = save
      ? `${here}/save/${save}`
      : finished
        ? `${here}/finished/${finished}`
        : read
          ? `${here}/read/${read}`
          : club
            ? `${here}/explore/${club}`
            : start
              ? `${here}/clubs/new`
              : society
                ? `${here}/society`
                : here;
    throw taken;
  }

  // Invite-only (invites.js): a new account takes one invite, held before the account is made so two sign-ups can't
  // share it. An email that already has an account never gets here, so it never uses one up.
  const pass = await inviteForNewAccount(db, env, body.invite, now);
  let me;
  try {
    me = await createAccount(db, { name, email: address }, now);
  } catch (e) {
    await pass.release();
    throw e;
  }
  await pass.done(me.id);
  // Typed, not proven: only the welcome email goes there until its owner opens a link from it.
  await db.run('UPDATE members SET email_unconfirmed = 1 WHERE id = ?', [me.id]);
  if (password) await setPassword(db, me.id, password, now, env);
  await db.run('INSERT INTO signups (ip_hash, created_at) VALUES (?, ?)', [ipHash, now]);
  await db.run('DELETE FROM signups WHERE created_at < ?', [now - 24 * HOUR]);

  const next = save
    ? `?save=${save}`
    : finished
      ? `?finished=${finished}`
      : read
        ? `?read=${read}`
        : club
          ? `?club=${club}`
          : start
            ? '?next=start'
            : society
              ? '?to=%2Fsociety'
              : '';
  const signInUrl = `${here}/login${next}#${await createLoginLink(db, me.id, now)}`;
  if (emailEnabled(env)) {
    // The emailed link carries the same intent, for someone who opens it later (QA1-09). The welcome email is the
    // overview of Stoa (welcome-mail.js), with that link as its button.
    const token = await createLoginLink(db, me.id, now, undefined, { emailed: true });
    await sendWelcome(env, { to: address, name, token, next, link: `${appUrl}/login${next}#${token}` }, { fetchImpl, waitUntil });
  }
  return reply({ signInUrl }, 201);
}
