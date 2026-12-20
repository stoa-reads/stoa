// Milestone 1: the club and its members. A self-hosted Stoa has one club, made on its setup page.
// A hosted Stoa (SITE_URL set, see signup.js) has many, and each member belongs to one of them.
//   POST   /api/setup                       create the club and its first organizer (once)
//   GET    /api/me                          the signed-in member and their club
//   PATCH  /api/me                          edit your profile and email switches { emailUpdates?, emailPrefs? }
//   POST   /api/logout
//   GET    /api/logout?to=<stoareads.com URL>   on stoareads.app only: sign out by navigation, then back to the site
//   GET    /api/invite/:code                the club's name, for the join page (and `you` if you're in it)
//   POST   /api/join                        { code, name, email?, password? } -> signed in
//   POST   /api/login                       { token } -> signed in (one-time sign-in link or code)
//   POST   /api/login/email                 { email } -> emails a sign-in link, when email is on
// Passwords (optional: sign in, forgot, reset, set your own) are in password.js.
// Your devices, email changes and recovery are in account.js. Rate limits are in limits.js.
//   GET    /api/club                        the club and its members
//   PATCH  /api/club                        organizer: { name?, tagline?, timezone?, welcome?, pickMode?, readFormat?, visibility? }
//   PUT    /api/club/setup                  organizer: { hidden } hides or shows the Porch's setup steps
//   GET    /api/club/export                 organizer: everything the club has, as JSON
//   POST   /api/club/invite                 organizer: a new invite link (the old one stops working)
//   POST   /api/club/members                organizer: { email, name? } adds someone by email -> their
//                                           sign-in link, emailed to them when email is set up
//   DELETE /api/club                        organizer: { confirm: <club name> } deletes the club for everyone
//   PATCH  /api/members/:id                 organizer: { role }
//   DELETE /api/members/:id                 organizer, or yourself. Organizer: { block: true } keeps them out,
//                                           { newLink: true } with it also retires the invite link (SP-11)
//   GET    /api/blocks                      organizer: who is kept out (names and dates only)
//   DELETE /api/blocks/:id                  organizer: let them back in (removes only the block)
//   POST   /api/members/:id/login-link      yourself, or an organizer on a self-hosted Stoa: a one-time sign-in link

import { clubShowcase } from './my-clubs.js';
import { siteBase } from './mail.js';
import { clubImage } from './club-image.js';
import { clubSites } from './club-sites.js';
import { clearedSeen, clearedState, isFromSite } from './site-session.js';
import { bookOfMonth, showsBotm } from './book-of-month.js';
import {
  EMAILED_LINK_TTL,
  LOGIN_LINK_TTL,
  NO_CLUB,
  createLoginLink,
  createSession,
  currentMember,
  endSession,
  randomId,
  redeemLoginLink,
  sha256,
  createLoginCode,
  sessionCookie,
  clearedCookie,
  homeClubOf,
} from './auth.js';
import { safePath } from '../public/safe-path.js';
import { emailEnabled, sendEmail } from './email.js';
import { addedMail, base as linkBase, clubDoor, clubDeletedMail, invitedMail, signInMail, useLook } from './request-mail.js';
import { changeEmail, pendingEmail } from './account.js';
import { clientIp, hit, DAY, HOUR, MINUTE } from './limits.js';
import { isHosted, siteUrl } from './signup.js';
import { copyMembership, enterClub, inClub, preferClubs } from './accounts.js';
import { forgetReaderIfAlone, otherMemberships, publicHandle, readerIdFor } from './reading.js';
import { setPassword, signupPassword } from './password.js';
import { emailPrefs, mergePrefs } from './prefs.js';
import { visibility, visibilityValue } from './explore.js';
import { HttpError, ValidationError, email as cleanEmail, photo, readJson, text, timezone, topics } from './validate.js';
import { SIGNAL_TABLES } from './signals.js';
import { countable } from './club-count-rules.js';
import { assertTakingMembers, clubClosing, pendingMemberIds, pendingMemberSql } from './pending.js';

const ROLES = ['organizer', 'member'];

/** A club this new shows the "your club is set" line once when its last setup step is done. */
const SETUP_FRESH = 30 * DAY;

/**
 * The organizer's "Get your club going" steps on the Porch (SP-04): invite people (2 or more
 * members), pick the first book (one is up next or read, or a "Your own pick" round started), and set the first gathering (any that
 * isn't cancelled). `show` is 'steps' while any is to do, 'set' once in a new club when all are
 * done, and null when hidden or for a club that has already met.
 */
export async function setupSteps(db, club, memberCount, now) {
  // A "Your own pick" round counts as a first book picked (Juno, Part B PR 1).
  const book =
    (await db.first("SELECT 1 AS x FROM books WHERE club_id = ? AND status IN ('up_next', 'read') LIMIT 1", [club.id])) ||
    (await db.first('SELECT 1 AS x FROM club_rounds WHERE club_id = ? LIMIT 1', [club.id]));
  const gathering = await db.first(
    'SELECT id FROM gatherings WHERE club_id = ? AND cancelled_at IS NULL ORDER BY created_at LIMIT 1',
    [club.id],
  );
  // Steps 4 and 5 (Juno's audit C1 and C5): a welcome note for people who join, and the club's photo or logo.
  const steps = {
    invite: memberCount >= 2,
    book: Boolean(book),
    gathering: Boolean(gathering),
    welcome: Boolean(club.welcome),
    image: Boolean(await clubImage(db, club.id)),
  };
  const allDone = Object.values(steps).every(Boolean);
  const fresh = now - club.created_at < SETUP_FRESH;
  // A club that has already met (an older club, or one imported with its history, like cltbb's)
  // is going, whatever its age or member count: it never gets the steps.
  const met = Boolean(
    await db.first(
      "SELECT 1 AS x FROM gatherings WHERE club_id = ? AND cancelled_at IS NULL AND (status = 'held' OR COALESCE(starts_at, ?) < ?) LIMIT 1",
      [club.id, now, now],
    ),
  );
  const show = club.setup_hidden_at || met ? null : !allDone ? 'steps' : fresh ? 'set' : null;
  // Hidden early, with steps still to do: Club settings offers to show them again.
  const canShowAgain = Boolean(club.setup_hidden_at) && !met && !allDone;
  return { show, steps, gatheringId: gathering?.id ?? null, canShowAgain };
}

/**
 * The club card in an invite email (C2): the club's image, the book it is reading and its next gathering's date, with
 * every address made whole on stoareads.com, so a mail app can load them.
 */
async function mailCard(db, env, club, now) {
  const base = siteBase(env);
  const whole = (path) =>
    !path ? null : /^https:\/\//.test(path) ? path : base && path.startsWith('/') ? `${base}${path}` : null;
  const { reading, next } = await clubShowcase(db, club.id, now);
  return {
    name: club.name,
    image: whole(await clubImage(db, club.id)),
    reading: reading ? { ...reading, cover: whole(reading.cover) } : null,
    next,
  };
}

/** The message for an invite someone can't use, the same whether it expired or they were removed. */
export const INVITE_GONE =
  'This invite link doesn’t work. It may have expired or been replaced. Ask your organizer for a new one.';

const emailHash = (address) => sha256(`block:${String(address).trim().toLowerCase()}`);

/** Whether an organizer removed someone with this email and asked Stoa to keep them out. */
export async function isBlocked(db, clubId, address) {
  // A club closing with its only member's account takes nobody new meanwhile (account-delete.js). Paths that can
  // say so use assertTakingMembers first; any other path just finds the door shut.
  if (await clubClosing(db, clubId)) return true;
  if (!address) return false;
  return Boolean(await db.first('SELECT 1 FROM blocks WHERE club_id = ? AND email_hash = ?', [clubId, await emailHash(address)]));
}

/**
 * A club by id, or with no id at all the first club (the only one, on a self-hosted Stoa). An empty
 * id (an account with no club) is no club.
 */
export const getClub = (db, id) =>
  id === undefined
    ? db.first('SELECT * FROM clubs ORDER BY created_at LIMIT 1')
    : id
      ? db.first('SELECT * FROM clubs WHERE id = ?', [id])
      : Promise.resolve(null);

export const clubByInvite = (db, code) =>
  code && typeof code === 'string' ? db.first('SELECT * FROM clubs WHERE invite_code = ?', [code]) : null;

/** A club by invite code, but on a club's own address (club-sites.js) only that club's invite. */
async function inviteHere(db, code, request) {
  const club = await clubByInvite(db, code);
  const home = homeClubOf(request);
  return club && home && club.id !== home ? null : club;
}

export const PICK_MODES = ['vote', 'organizer'];

/** How the club chooses its next book: members 'vote', or members pitch and an 'organizer' picks. */
export const pickMode = (club) => (club?.pick_mode === 'organizer' ? 'organizer' : 'vote');

/** How the club reads: 'one' book together, or 'own', each member their own book (rounds.js). */
export const readFormat = (club) => (club?.read_format === 'own' ? 'own' : 'one');

export function publicClub(club, viewer) {
  if (!club) return null;
  return {
    id: club.id,
    name: club.name,
    tagline: club.tagline,
    timezone: club.timezone,
    welcome: club.welcome ?? null,
    pickMode: pickMode(club),
    readFormat: readFormat(club),
    // 'public' clubs are listed on Explore for anyone to find and join; 'private' ones need the invite.
    visibility: visibility(club),
    ...(viewer?.role === 'organizer'
      ? {
          inviteCode: club.invite_code,
          allowCount: club.allow_count === 1,
          countable: countable(club.id),
          showBookOfMonth: showsBotm(club),
        }
      : {}),
  };
}

/** A member as other members see them. Emails show only to organizers and to the member themself. */
export function publicMember(m, viewer) {
  const out = {
    id: m.id,
    name: m.name,
    photo: m.photo,
    bio: m.bio,
    currentlyReading: m.currently_reading,
    topics: m.topics ? JSON.parse(m.topics) : [],
    role: m.role,
    joinedAt: m.joined_at,
  };
  if (viewer && (viewer.id === m.id || viewer.role === 'organizer')) out.email = m.email;
  // Added by an organizer and hasn't signed in yet: organizers see that, to send the link again.
  if (viewer?.role === 'organizer' && m.invited_at) out.invited = true;
  if (viewer && viewer.id === m.id) {
    out.emailUpdates = m.email_updates !== 0;
    out.hasPassword = Boolean(m.password_hash);
    out.emailPrefs = emailPrefs(m);
    // False until the owner of the address opens a link sent there; club emails wait for it.
    out.emailConfirmed = !m.email || !m.email_unconfirmed;
    // "In clubs" (SPEC-IN-CLUBS-BATCH §1): this membership's own switch, shown in Settings next to its emails.
    out.countBooks = m.count_books === 1;
    out.countable = countable(m.club_id);
  }
  return out;
}

/** Anyone signed in, in a club or not: for their own profile and account. */
export async function requireAccount(db, request, now) {
  const me = await currentMember(db, request, now);
  if (!me) throw new HttpError(401, 'Please sign in');
  return me;
}

/** A signed-in member of a club: for everything that belongs to the club. */
export async function requireMember(db, request, now) {
  const me = await requireAccount(db, request, now);
  if (!inClub(me)) throw new HttpError(409, 'Start a club or join one first');
  // On a club's own address (club-sites.js), only that club's members get in.
  const home = homeClubOf(request);
  if (home && me.club_id !== home) throw new HttpError(409, 'You’re not a member of this club yet');
  return me;
}

export async function requireOrganizer(db, request, now) {
  const me = await requireMember(db, request, now);
  if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers can do that');
  return me;
}

async function addMember(db, club, { name, email, role }, now) {
  await assertTakingMembers(db, club.id);
  if (role === 'member' && (await isBlocked(db, club.id, email))) throw new HttpError(404, INVITE_GONE);
  const id = randomId();
  try {
    await db.run('INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      club.id,
      name,
      email,
      role,
      now,
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message)))
      throw new HttpError(409, 'Someone in the club already uses that email. Sign in instead.');
    throw e;
  }
  return db.first('SELECT * FROM members WHERE id = ?', [id]);
}

/**
 * A new membership for someone an organizer adds by email, waiting for them to sign in. Only for an
 * address no account here uses yet: an existing account is never moved, copied or signed into by
 * someone else (see the route).
 */
async function addByEmail(db, club, { name, email }, now) {
  const id = randomId();
  await db.run('INSERT INTO members (id, club_id, name, email, role, joined_at, invited_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    id,
    club.id,
    name,
    email,
    'member',
    now,
    now,
  ]);
  return db.first('SELECT * FROM members WHERE id = ?', [id]);
}

/** The email someone gets when an organizer adds them, with a link that signs them in. */
const addedEmail = ({ club, by, member, link, origin }) => ({
  to: member.email,
  subject: `You’re in ${club.name}`,
  text: `Hi ${member.name},\n\n${by.name} added you to ${club.name} on Stoa, where the club plans its gatherings, picks books and talks about them.\n\nSign in with this link. It works once, for the next week:\n\n${link}\n\nAfter that, sign in any time at ${origin}/login with this email address.\n\nNot expecting this? You can ignore this email.`,
});

/** The email someone who already has an account gets: the club's invite link, theirs to accept or not. */
const invitedEmail = ({ club, by, to, link }) => ({
  to,
  subject: `${by.name} invited you to ${club.name}`,
  text: `Hi,\n\n${by.name} invited you to ${club.name} on Stoa.\n\nTo join, open this link while signed in:\n\n${link}\n\nNot interested? You can ignore this email.`,
});

// An organiser whose account is waiting to be erased doesn't count: the club must not be left with only a hidden
// organiser (Forge 04:31, rule 1). The refusal wording is today's and never mentions the deletion.
const organizerCount = async (db, clubId) =>
  (
    await db.first(
      `SELECT COUNT(*) AS n FROM members m WHERE m.club_id = ? AND m.role = 'organizer' AND NOT ${pendingMemberSql('m.id')}`,
      [clubId],
    )
  ).n;

/**
 * Takes a member out of the club: their sign-ins, pending links and the membership itself.
 * With `erase`, also everything they wrote or chose: reviews, posts (with the replies under them),
 * reactions, RSVPs, ballots in open votes and their ranking of past reads. Books they nominated and
 * gatherings they hosted stay with the club, without their name. Without `erase` (leaving, or an
 * organizer removing someone), their reviews and posts stay and show as a former member's.
 */
export async function removeMember(db, member, { erase = false } = {}) {
  if (member.role === 'organizer' && (await organizerCount(db, member.club_id)) <= 1)
    throw new HttpError(409, 'The club needs at least one organizer. Make someone else an organizer first.');
  // One batch: either the member is gone with everything listed in memberEraseWrites, or nothing changed.
  await db.batch(await memberEraseWrites(db, member, { erase }));
  await forgetReaderIfAlone(db, member);
}

/**
 * The one list of what a membership owns (Forge, ACCOUNT-DELETE-SERVER §4), as [sql, params] statements to run in one
 * batch. Reads (the member's posts and the replies under them) happen here, first. Always: their "Your own pick" rows
 * (rounds.js), sign-ins, pending links, calendar link and the membership itself. With `erase` (deleting the account),
 * also everything they wrote or chose: reviews, posts with their replies, reactions, poll votes, RSVPs, attendance,
 * ballots in open votes and their ranking of past reads; and their name comes off the club's things (books they
 * nominated, gatherings they hosted, notes they raised, a ranking release), which stay with the club.
 * test/account-delete.test.js parses db.js and fails if a member or reader column is missing from these lists.
 */
export async function memberEraseWrites(db, member, { erase = false, now = Date.now() } = {}) {
  const m = [member.id];
  const writes = [
    ['DELETE FROM round_sharebacks WHERE member_id = ?', m],
    ['DELETE FROM round_picks WHERE member_id = ?', m],
    // S3: whether they answered a date poll, and S1: who planned a gathering (the gathering stays with the club).
    ['DELETE FROM poll_answers WHERE member_id = ?', m],
    ['UPDATE gatherings SET created_by = NULL WHERE created_by = ?', m],
  ];
  if (erase) {
    for (const { id } of await db.all('SELECT id FROM posts WHERE member_id = ?', m)) {
      const gone = [id, ...(await db.all('SELECT id FROM posts WHERE parent_id = ?', [id])).map((r) => r.id)];
      for (const p of gone)
        writes.push(
          ['DELETE FROM reactions WHERE post_id = ?', [p]],
          ['DELETE FROM poll_votes WHERE post_id = ?', [p]],
          ['DELETE FROM posts WHERE id = ?', [p]],
        );
    }
    writes.push(
      ['DELETE FROM reactions WHERE member_id = ?', m],
      ['DELETE FROM poll_votes WHERE member_id = ?', m],
      ['DELETE FROM reviews WHERE member_id = ?', m],
      ['DELETE FROM rsvps WHERE member_id = ?', m],
      ['DELETE FROM attendance WHERE member_id = ?', m],
      ["DELETE FROM ballots WHERE member_id = ? AND vote_id IN (SELECT id FROM votes WHERE status = 'open')", m],
      ['DELETE FROM book_rankings WHERE member_id = ?', m],
      // Anything of theirs the read above missed (a post written meanwhile): the batch still takes it.
      ['DELETE FROM posts WHERE member_id = ?', m],
      ['UPDATE books SET nominated_by = NULL WHERE nominated_by = ?', m],
      ['UPDATE gatherings SET host_member_id = NULL WHERE host_member_id = ?', m],
      ['UPDATE posts SET raised_by = NULL WHERE raised_by = ?', m],
      ['UPDATE ranking_releases SET released_by = NULL WHERE released_by = ?', m],
    );
  }
  writes.push(
    ['DELETE FROM sessions WHERE member_id = ?', m],
    ['DELETE FROM site_handoffs WHERE member_id = ?', m],
    // Their calendar link stops showing the club's dates and places. An older link the whole club
    // shared, which they may have kept, is retired: it then shows only a "your link changed" notice, so
    // members still subscribed to it know to get their own (gatherings.js).
    ['DELETE FROM calendar_feeds WHERE member_id = ?', m],
    [
      'UPDATE calendar_feeds SET retired_at = ? WHERE club_id = ? AND member_id IS NULL AND retired_at IS NULL',
      [now, member.club_id],
    ],
    ['DELETE FROM login_links WHERE member_id = ?', m],
    ['DELETE FROM email_changes WHERE member_id = ?', m],
    ['DELETE FROM identities WHERE member_id = ?', m],
    ['DELETE FROM sms_numbers WHERE member_id = ?', m],
    ['DELETE FROM sms_asks WHERE member_id = ?', m],
    ['DELETE FROM members WHERE id = ?', m],
  );
  return writes;
}

/**
 * Deletes a club and everything in it, for an organizer (UX-042, and any club since). Every member's
 * membership goes too. On a hosted Stoa each member keeps their account and their own books, and
 * their signed-in browsers stay signed in: to another club they're in, or else to an account with no
 * club. On a self-hosted Stoa the club is the whole Stoa, so everyone is signed out.
 * It reads first, then makes every change in one batch, so a failure part way changes nothing.
 * Returns whether the organizer's browser is still signed in.
 */
async function deleteClub(db, club, { hosted, now }) {
  await db.batch(await deleteClubWrites(db, club, { hosted, now }));
  return hosted;
}

/**
 * deleteClub's statements, read first and returned for one batch. With `forAccount` (a club closing with its only
 * member's account, account-delete.js), nobody is moved to a no-club account: that member's account is going too.
 */
export async function deleteClubWrites(db, club, { hosted = true, now = Date.now(), forAccount = false } = {}) {
  const c = [club.id];
  const ofClub = (table) => `(SELECT id FROM ${table} WHERE club_id = ?)`;
  const writes = [];
  const readers = new Set();
  for (const m of await db.all('SELECT * FROM members WHERE club_id = ?', c)) {
    if (m.reader_id) readers.add(m.reader_id);
    if (!hosted || forAccount || m.invited_at) continue;
    const readerId = await readerIdFor(db, m);
    let landing = (
      await db.first('SELECT id FROM members WHERE reader_id = ? AND id != ? ORDER BY club_id = ? DESC LIMIT 1', [
        readerId,
        m.id,
        NO_CLUB,
      ])
    )?.id;
    if (!landing) {
      // Their account, with no club: the same copy copyMembership makes.
      landing = randomId();
      writes.push(
        [
          `INSERT INTO members (id, club_id, name, email, photo, bio, currently_reading, topics, role, email_updates, email_prefs,
             password_hash, password_set_at, reader_id, email_unconfirmed, joined_at)
           SELECT ?, ?, name, email, photo, bio, currently_reading, topics, 'member', email_updates, email_prefs, password_hash,
             password_set_at, ?, email_unconfirmed, ? FROM members WHERE id = ?`,
          [landing, NO_CLUB, readerId, now, m.id],
        ],
        [
          'INSERT INTO identities (provider, subject, member_id, email, created_at) SELECT provider, subject, ?, email, ? FROM identities WHERE member_id = ?',
          [landing, now, m.id],
        ],
      );
    }
    writes.push(['UPDATE sessions SET member_id = ? WHERE member_id = ?', [landing, m.id]]);
  }
  const members = ofClub('members');
  writes.push(
    [`DELETE FROM reactions WHERE post_id IN ${ofClub('posts')} OR member_id IN ${members}`, [club.id, club.id]],
    [`DELETE FROM poll_votes WHERE post_id IN ${ofClub('posts')} OR member_id IN ${members}`, [club.id, club.id]],
    ['DELETE FROM posts WHERE club_id = ?', c],
    [`DELETE FROM reviews WHERE book_id IN ${ofClub('books')} OR member_id IN ${members}`, [club.id, club.id]],
    [`DELETE FROM book_links WHERE book_id IN ${ofClub('books')}`, c],
    [`DELETE FROM ballots WHERE vote_id IN ${ofClub('votes')} OR member_id IN ${members}`, [club.id, club.id]],
    [`DELETE FROM rsvps WHERE gathering_id IN ${ofClub('gatherings')} OR member_id IN ${members}`, [club.id, club.id]],
    [`DELETE FROM attendance WHERE gathering_id IN ${ofClub('gatherings')} OR member_id IN ${members}`, [club.id, club.id]],
    [`DELETE FROM poll_answers WHERE gathering_id IN ${ofClub('gatherings')} OR member_id IN ${members}`, [club.id, club.id]],
    [`DELETE FROM venn_polls WHERE gathering_id IN ${ofClub('gatherings')}`, c],
    [`DELETE FROM book_rankings WHERE club_id = ? OR member_id IN ${members}`, [club.id, club.id]],
    ...['round_sharebacks', 'round_picks', 'club_rounds'].map((table) => [`DELETE FROM ${table} WHERE club_id = ?`, c]),
    ...['votes', 'gatherings', 'books', 'ranking_releases', 'calendar_feeds', 'venn_brands', 'brand_settings', 'blocks'].map(
      (table) => [`DELETE FROM ${table} WHERE club_id = ?`, c],
    ),
    // Whatever sign-ins weren't moved above (self-hosted, or never signed in) end here.
    ...['sessions', 'site_handoffs', 'login_links', 'email_changes', 'identities'].map((table) => [
      `DELETE FROM ${table} WHERE member_id IN ${members}`,
      c,
    ]),
    ['DELETE FROM sms_numbers WHERE club_id = ?', c],
    ['DELETE FROM sms_asks WHERE club_id = ?', c],
    ['DELETE FROM members WHERE club_id = ?', c],
    ['DELETE FROM clubs WHERE id = ?', c],
  );
  // Like forgetReaderIfAlone: own books of anyone left with no membership at all (self-hosted).
  const gone = 'NOT EXISTS (SELECT 1 FROM members WHERE reader_id = ?)';
  for (const r of readers)
    writes.push(
      [`DELETE FROM reader_books WHERE reader_id = ? AND ${gone}`, [r, r]],
      [`DELETE FROM reader_next WHERE reader_id = ? AND ${gone}`, [r, r]],
      [`DELETE FROM reader_prefs WHERE reader_id = ? AND ${gone}`, [r, r]],
      [`DELETE FROM reader_goals WHERE reader_id = ? AND ${gone}`, [r, r]],
      [`DELETE FROM api_keys WHERE reader_id = ? AND ${gone}`, [r, r]],
      [`DELETE FROM invites WHERE reader_id = ? AND ${gone}`, [r, r]],
      [`DELETE FROM readers WHERE id = ? AND ${gone}`, [r, r]],
      ...SIGNAL_TABLES.map((t) => [`DELETE FROM ${t} WHERE reader_id = ? AND ${gone}`, [r, r]]),
    );
  return writes;
}

/** The email each other member gets when an organizer deletes the club. */
const clubDeletedEmail = ({ club, by, to, hosted, origin }) => ({
  to: to.email,
  subject: `${club.name} was deleted`,
  text: `Hi ${to.name},\n\n${by.name}, an organizer of ${club.name}, deleted the club on Stoa. Its books, votes, gatherings, reviews and talk are gone, and its invite link no longer works.\n\n${
    hosted
      ? `Your Stoa account and your own books are still there. Sign in at ${origin} to start or join another club.`
      : 'Your sign-in for the club has ended.'
  }\n\nQuestions? Reply to ${by.name} directly.`,
});

/** Handles the club and member routes, or returns null when the path isn't one of them. */
export async function handleClub(request, db, { json, env = {}, now: clock = Date.now, fetchImpl = fetch, waitUntil }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const now = clock();
  const signedIn = (data, token, status = 200) => json(data, status, { 'set-cookie': sessionCookie(token, request) });

  if (path === '/api/setup' && method === 'GET') {
    // A hosted Stoa never shows its setup page: clubs start on the website.
    if (isHosted(env)) return json({ needsSetup: false, needsToken: false, site: siteUrl(env) });
    const club = await getClub(db);
    return json({ needsSetup: !club, needsToken: Boolean(env.SETUP_TOKEN) });
  }

  if (path === '/api/setup' && method === 'POST') {
    const body = await readJson(request);
    if (isHosted(env)) throw new HttpError(409, `Start a club at ${siteUrl(env)}`);
    if (await getClub(db)) throw new HttpError(409, 'This Stoa already has a club');
    if (env.SETUP_TOKEN && body.setupToken !== env.SETUP_TOKEN) throw new HttpError(403, 'That setup code is not right');
    const club = {
      id: randomId(),
      name: text(body.clubName, 'Club name', { max: 80, required: true }),
      tagline: text(body.tagline, 'Tagline', { max: 140 }),
      timezone: timezone(body.timezone),
      invite_code: randomId(12),
    };
    const address = cleanEmail(body.email);
    const password = signupPassword(body, address);
    const name = text(body.name, 'Your name', { max: 60, required: true });
    await db.run('INSERT INTO clubs (id, name, tagline, timezone, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      club.id,
      club.name,
      club.tagline,
      club.timezone,
      club.invite_code,
      now,
    ]);
    let me = await addMember(db, club, { name, email: address, role: 'organizer' }, now);
    if (password) {
      await setPassword(db, me.id, password, now, env);
      me = await db.first('SELECT * FROM members WHERE id = ?', [me.id]);
    }
    return signedIn(
      { club: publicClub(club, me), member: publicMember(me, me) },
      await createSession(db, me.id, now, request),
      201,
    );
  }

  if (path === '/api/me' && method === 'GET') {
    const me = await requireAccount(db, request, now);
    // On a club's own address, an account outside that club has no club open here.
    const home = homeClubOf(request);
    const outside = Boolean(home && inClub(me) && me.club_id !== home);
    return json({
      club: outside ? null : publicClub(await getClub(db, me.club_id), me),
      // This sign-in cancelled a pending account deletion: Home shows "Your account is back" once (Juno).
      ...(me.session_restored ? { restored: true } : {}),
      member: {
        ...publicMember(me, me),
        pendingEmail: await pendingEmail(db, me, now),
        // How many books you've rated, so Home knows before it draws whether the rating strip is there at all
        // (§E: no space held for a strip that then goes; Juno, CLS on a new browser). Your own count, only to you.
        rated: me.reader_id
          ? ((
              await db.first('SELECT COUNT(*) AS n FROM reader_books WHERE reader_id = ? AND rating_halves IS NOT NULL', [
                me.reader_id,
              ])
            )?.n ?? 0)
          : 0,
      },
    });
  }

  if (path === '/api/me' && method === 'PATCH') {
    const me = await requireAccount(db, request, now);
    const body = await readJson(request);
    const next = {
      name: 'name' in body ? text(body.name, 'Name', { max: 60, required: true }) : me.name,
      photo: 'photo' in body ? photo(body.photo) : me.photo,
      bio: 'bio' in body ? text(body.bio, 'Bio', { max: 500 }) : me.bio,
      currently_reading:
        'currentlyReading' in body ? text(body.currentlyReading, 'Currently reading', { max: 200 }) : me.currently_reading,
      topics: 'topics' in body ? JSON.stringify(topics(body.topics)) : me.topics,
      email_updates: 'emailUpdates' in body ? (body.emailUpdates ? 1 : 0) : me.email_updates,
      email_prefs: 'emailPrefs' in body ? mergePrefs(me, body.emailPrefs) : me.email_prefs,
    };
    // A new email waits for confirmation when email is set up (see account.js).
    const pending =
      'email' in body
        ? await changeEmail(db, me, body.email, { env, now, origin: url.origin, fetchImpl, waitUntil })
        : await pendingEmail(db, me, now);
    await db.run(
      'UPDATE members SET name = ?, photo = ?, bio = ?, currently_reading = ?, topics = ?, email_updates = ?, email_prefs = ? WHERE id = ?',
      [next.name, next.photo, next.bio, next.currently_reading, next.topics, next.email_updates, next.email_prefs, me.id],
    );
    const updated = await db.first('SELECT * FROM members WHERE id = ?', [me.id]);
    return json({ member: { ...publicMember(updated, updated), pendingEmail: pending } });
  }

  if (path === '/api/logout' && method === 'POST') {
    await endSession(db, request);
    const res = json({ ok: true });
    res.headers.append('set-cookie', clearedCookie(request));
    // stoareads.com's header hint goes too, when this sign-out came through it (site-session.js), and with
    // it the "signed in here before" hint, so a sign-out on .com is never undone by a quiet hand-off.
    res.headers.append('set-cookie', clearedState(request));
    res.headers.append('set-cookie', clearedSeen(request));
    return res;
  }

  // Sign-out by navigation (Iris, Safari sign-out fix, Nov 13): stoareads.com sends the browser here, the session ends,
  // the cookies go with deletes that match their sets, and the browser goes back to the address it came from. Only on
  // stoareads.app itself (no HOME_CLUB), never through the site's binding or on a club's own address, and only ever back to
  // stoareads.com: any other `to` lands on its home.
  if (path === '/api/logout' && method === 'GET') {
    const site = siteUrl(env);
    const appHost = (() => {
      try {
        return new URL(env.APP_URL).hostname;
      } catch {
        return '';
      }
    })();
    if (!site || !appHost || env.HOME_CLUB || url.hostname !== appHost || isFromSite(request))
      throw new HttpError(404, 'Not found');
    // A prefetch or prerender of a link to this (speculation rules, Speed Brain, link prefetch) must never sign anyone
    // out: it answers 503 and changes nothing (Forge, #361).
    if (/prefetch/i.test(`${request.headers.get('sec-purpose') || ''} ${request.headers.get('purpose') || ''}`))
      return new Response(null, { status: 503, headers: { 'cache-control': 'private, no-store' } });
    await endSession(db, request);
    const res = new Response(null, {
      status: 302,
      headers: {
        location: logoutBack(url.searchParams.get('to'), site),
        'cache-control': 'private, no-store',
        'referrer-policy': 'no-referrer',
      },
    });
    res.headers.append('set-cookie', clearedCookie(request));
    res.headers.append('set-cookie', clearedState(request));
    res.headers.append('set-cookie', clearedSeen(request));
    return res;
  }

  const invite = path.match(/^\/api\/invite\/([A-Za-z0-9]+)$/);
  if (invite && method === 'GET') {
    const club = await inviteHere(db, invite[1], request);
    if (!club) throw new HttpError(404, INVITE_GONE);
    await assertTakingMembers(db, club.id);
    const members = (await db.first('SELECT COUNT(*) AS n FROM members WHERE club_id = ?', [club.id])).n;
    // Signed in and already a member: the join page says so instead of asking them to join.
    // "here" when this is the club they have open, "elsewhere" when it's another membership of theirs.
    const current = await currentMember(db, request, now);
    // Kept out by an organizer: the page says the link doesn't work before they try (S-A12).
    if (current?.club_id !== club.id && (await isBlocked(db, club.id, current?.email))) throw new HttpError(404, INVITE_GONE);
    let you = null;
    let switchTo = null;
    if (current?.club_id === club.id) you = 'here';
    else if (current) {
      // One of their own memberships, matched by reader, never by email: an email typed at sign-up
      // is unproven, so matching on it would let anyone holding an invite link learn whether some
      // address is in that club (SP-12). Same rule as the switcher (yourClubs in accounts.js).
      const mine = await db.first('SELECT id FROM members WHERE club_id = ? AND reader_id = ?', [
        club.id,
        await readerIdFor(db, current),
      ]);
      if (mine) {
        you = 'elsewhere';
        // Open it from here, as the switcher would (S-A09).
        if (inClub(current)) switchTo = mine.id;
      }
    }
    // F13 (club-e2e): a club of one says who started it ("Started by Noah Reyes."), as the invitation came from them.
    // Only then, and only the organizer's display name, to someone holding the club's own invite link.
    // C2 (Juno's audit): the join page sells the club with its image, its book and when it next meets, and names
    // who runs it (the organizer's display name only, as F13 already did for a club of one).
    const organizer =
      (
        await db.first(
          `SELECT name FROM members WHERE club_id = ? AND role = 'organizer' AND NOT ${pendingMemberSql('id')} ORDER BY joined_at LIMIT 1`,
          [club.id],
        )
      )?.name || null;
    const showcase = await clubShowcase(db, club.id, now);
    const startedBy =
      members === 1
        ? (
            await db.first(
              `SELECT name FROM members WHERE club_id = ? AND role = 'organizer' AND NOT ${pendingMemberSql('id')} LIMIT 1`,
              [club.id],
            )
          )?.name || null
        : null;
    return json({
      club: { name: club.name, tagline: club.tagline, image: await clubImage(db, club.id) },
      members,
      organizer,
      reading: showcase.reading,
      next: showcase.next,
      ...(startedBy ? { startedBy } : {}),
      ...(you ? { you } : {}),
      ...(switchTo ? { switchTo } : {}),
    });
  }

  if (path === '/api/join' && method === 'POST') {
    const body = await readJson(request);
    await hit(db, [{ key: `join:ip:${clientIp(request)}`, max: 30, windowMs: HOUR }], now);
    const club = await inviteHere(db, body.code, request);
    if (!club) throw new HttpError(404, INVITE_GONE);
    await assertTakingMembers(db, club.id);
    // Signed in already (with an account, or in another club): join as yourself.
    const current = await currentMember(db, request, now);
    if (current) {
      if (current.club_id === club.id) return json({ club: publicClub(club, current), member: publicMember(current, current) });
      if (current.email && (await db.first('SELECT 1 FROM members WHERE club_id = ? AND email = ?', [club.id, current.email])))
        throw new HttpError(409, 'You’re already in this club with that email. Sign out, then sign in to it.');
      const { member, cookie } = await enterClub(db, current, club, 'member', now, request);
      return json(
        { club: publicClub(club, member), member: publicMember(member, member) },
        201,
        cookie ? { 'set-cookie': cookie } : {},
      );
    }
    const address = cleanEmail(body.email);
    // Someone with a Stoa account already (in another club, or none yet) joins as themself, so
    // their clubs, profile and books stay one account: sign in first, then join. Never a second,
    // unconnected account under the same email.
    if (
      address &&
      !(await db.first('SELECT 1 FROM members WHERE club_id = ? AND email = ?', [club.id, address])) &&
      (await db.first('SELECT 1 FROM members WHERE email = ? LIMIT 1', [address]))
    )
      throw new HttpError(409, 'You already have a Stoa account with that email. Sign in, then join as yourself.', 'sign-in');
    const password = signupPassword(body, address);
    let me = await addMember(
      db,
      club,
      { name: text(body.name, 'Your name', { max: 60, required: true }), email: address, role: 'member' },
      now,
    );
    // An address typed here isn't proven yet: no club emails until its owner opens a link sent there.
    if (address) {
      await db.run('UPDATE members SET email_unconfirmed = 1 WHERE id = ?', [me.id]);
      me = { ...me, email_unconfirmed: 1 };
      // With email set up, that link goes out now, so reminders start once they open it.
      if (emailEnabled(env)) await changeEmail(db, me, address, { env, now, origin: url.origin, fetchImpl, waitUntil });
    }
    if (password) {
      await setPassword(db, me.id, password, now, env);
      me = await db.first('SELECT * FROM members WHERE id = ?', [me.id]);
    }
    return signedIn(
      { club: publicClub(club, me), member: publicMember(me, me) },
      await createSession(db, me.id, now, request),
      201,
    );
  }

  if (path === '/api/login' && method === 'POST') {
    const body = await readJson(request);
    await hit(db, [{ key: `login:ip:${clientIp(request)}`, max: 30, windowMs: 15 * MINUTE }], now);
    const memberId = await redeemLoginLink(db, body.token, now, request);
    const me = memberId && (await db.first('SELECT * FROM members WHERE id = ?', [memberId]));
    if (!me) throw new HttpError(400, 'This sign-in link has expired or was already used. Ask for a new one.');
    return signedIn(
      { club: publicClub(await getClub(db, me.club_id), me), member: publicMember(me, me) },
      await createSession(db, me.id, now, request),
    );
  }

  if (path === '/api/login/email' && method === 'POST') {
    const body = await readJson(request);
    if (!emailEnabled(env)) throw new HttpError(404, 'Email sign-in is not set up here. Ask your organizer for a sign-in link.');
    const address = cleanEmail(body.email);
    if (!address) throw new ValidationError('Email is required');
    // Limits keep the form from flooding anyone's inbox. They apply whether or not the address is a
    // member's, so they don't give that away either.
    await hit(
      db,
      [
        { key: `login-email:ip:${clientIp(request)}`, max: 10, windowMs: HOUR },
        {
          key: `login-email:to:${address}`,
          max: 3,
          windowMs: 15 * MINUTE,
          message: 'We just sent a sign-in link to that address. Check your inbox (and spam), or try again in 15 minutes.',
        },
      ],
      now,
    );
    // Someone can belong to more than one club on a hosted Stoa: send a link for each.
    const memberships = preferClubs(
      await db.all(
        'SELECT m.*, c.name AS club_name FROM members m LEFT JOIN clubs c ON c.id = m.club_id WHERE m.email = ? ORDER BY m.joined_at',
        [address],
      ),
      homeClubOf(request),
    );
    // The page they were on when they asked, so the link brings them back there even when it opens
    // in another browser (SP08-05). Only a path on this site, never "//" or a full address.
    const to = safePath(body.to);
    // Answer the same either way, so the form doesn't reveal who's in a club.
    for (const me of memberships) {
      const where = me.club_name || 'Stoa';
      const token = await createLoginLink(db, me.id, now, EMAILED_LINK_TTL, { emailed: true });
      const link = `${url.origin}/login${to ? `?to=${encodeURIComponent(to)}` : ''}#${token}`;
      // A link opens in the phone's browser, not in Stoa installed on the home screen, so the email
      // carries a short code too: the installed app can take that instead.
      const code = await createLoginCode(db, me.id, now, { emailed: true });
      const send = sendEmail(
        env,
        useLook(env, me.club_id)
          ? signInMail(env, {
              to: address,
              name: me.name,
              club: me.club_name,
              token,
              next: to ? `?to=${encodeURIComponent(to)}` : '',
              code,
              clubId: me.club_id,
              door: await clubDoor(db, env, me.club_id),
            })
          : {
              to: address,
              subject: `Sign in to ${where}`,
              text: `Hi ${me.name},\n\nHere is your link to sign in to ${me.club_name ? `${me.club_name} on Stoa` : 'Stoa'}. It works once, for the next hour:\n\n${link}\n\nUsing Stoa from your home screen? Open it, choose “Sign in with a code” and type ${code} (it works for 10 minutes).\n\nIf you didn't ask for it, you can ignore this email.`,
            },
        fetchImpl,
      );
      if (waitUntil) waitUntil(send);
      else await send;
    }
    return json({ ok: true });
  }

  if (path === '/api/club' && method === 'GET') {
    const me = await requireMember(db, request, now);
    const club = await getClub(db, me.club_id);
    // An account waiting to be erased drops off the list at once, as if it had left (account-delete.js).
    const members = await db.all(
      `SELECT * FROM members WHERE club_id = ? AND NOT ${pendingMemberSql('id')} ORDER BY role = 'organizer' DESC, name COLLATE NOCASE`,
      [club.id],
    );
    // Only organizers get the setup steps; members never see them.
    const setup = me.role === 'organizer' ? await setupSteps(db, club, members.length, now) : undefined;
    // Stoa's book of the month (SPEC-BOOK-OF-MONTH §4a). The organizer's switch covers the one line on club home and
    // nothing more, as its label says: the book step still offers it as a labelled, unselected suggestion (Juno on #557).
    // The club's own address, for the organizer's photo hint (Juno on #701): a change here shows there too, unless
    // that address wears a logo shipped with it (cltbb.com's owl), which it keeps.
    const own = me.role === 'organizer' ? ownAddress(env, club.id) : null;
    return json({
      club: { ...publicClub(club, me), image: await clubImage(db, club.id), ...(own ? { ownAddress: own } : {}) },
      members: members.map((m) => publicMember(m, me)),
      ...(setup ? { setup } : {}),
      bookOfMonth: bookOfMonth(now),
      bookOfMonthOnHome: showsBotm(club),
    });
  }

  // "Show Stoa’s book of the month on club home" (SPEC-BOOK-OF-MONTH §4a): the organizer's switch, on by default.
  if (path === '/api/club/book-of-month' && method === 'PUT') {
    const me = await requireOrganizer(db, request, now);
    const body = await readJson(request);
    if (typeof body.show !== 'boolean') throw new ValidationError('Show must be true or false');
    await db.run('UPDATE clubs SET botm_hidden = ? WHERE id = ?', [body.show ? 0 : 1, me.club_id]);
    return json({ show: body.show });
  }

  // "Let Stoa count our shelf" (SPEC-IN-CLUBS-BATCH §1): the organiser's switch, read by the next daily run.
  if (path === '/api/club/count' && method === 'PUT') {
    const me = await requireOrganizer(db, request, now);
    const body = await readJson(request);
    if (typeof body.allow !== 'boolean') throw new ValidationError('Allow must be true or false');
    if (!countable(me.club_id)) throw new HttpError(409, 'This club is never counted');
    await db.run('UPDATE clubs SET allow_count = ? WHERE id = ?', [body.allow ? 1 : 0, me.club_id]);
    return json({ allow: body.allow });
  }

  if (path === '/api/club/setup' && method === 'PUT') {
    const me = await requireOrganizer(db, request, now);
    const body = await readJson(request);
    if (typeof body.hidden !== 'boolean') throw new ValidationError('Say whether to hide the setup steps');
    await db.run('UPDATE clubs SET setup_hidden_at = ? WHERE id = ?', [body.hidden ? now : null, me.club_id]);
    return json({ ok: true, hidden: body.hidden });
  }

  if (path === '/api/club' && method === 'PATCH') {
    const me = await requireOrganizer(db, request, now);
    const club = await getClub(db, me.club_id);
    const body = await readJson(request);
    const next = {
      name: 'name' in body ? text(body.name, 'Club name', { max: 80, required: true }) : club.name,
      tagline: 'tagline' in body ? text(body.tagline, 'Tagline', { max: 140 }) : club.tagline,
      timezone: 'timezone' in body ? timezone(body.timezone) : club.timezone,
      welcome: 'welcome' in body ? text(body.welcome, 'Welcome note', { max: 2000 }) || null : club.welcome,
      pick_mode: club.pick_mode ?? null,
      read_format: club.read_format ?? null,
      visibility: club.visibility ?? null,
    };
    if ('pickMode' in body) {
      if (!PICK_MODES.includes(body.pickMode)) throw new ValidationError('Pick mode must be vote or organizer');
      next.pick_mode = body.pickMode === 'organizer' ? 'organizer' : null;
    }
    // Only 'own' or null (one book) is stored or taken (Forge, Dec 9); NULL reads as one book, so a rollback is safe.
    if ('readFormat' in body) {
      if (body.readFormat !== null && body.readFormat !== 'own') throw new ValidationError('Read format must be own or null');
      next.read_format = body.readFormat;
    }
    // Explore lists public clubs on a hosted Stoa only; a self-hosted Stoa has nowhere to list them.
    if ('visibility' in body) {
      if (!isHosted(env)) throw new ValidationError('Only a hosted Stoa lists public clubs');
      // A club with its own address (club-sites.js) is private there; change it on the main app.
      if (env.HOME_CLUB) throw new HttpError(409, `Change this at ${env.HOME_APP_URL || 'the main app'}`);
      next.visibility = visibilityValue(body.visibility);
    }
    await db.run(
      'UPDATE clubs SET name = ?, tagline = ?, timezone = ?, welcome = ?, pick_mode = ?, read_format = ?, visibility = ? WHERE id = ?',
      [next.name, next.tagline, next.timezone, next.welcome, next.pick_mode, next.read_format, next.visibility, club.id],
    );
    return json({ club: publicClub({ ...club, ...next }, me) });
  }

  if (path === '/api/club/export' && method === 'GET') {
    const me = await requireOrganizer(db, request, now);
    const body = await exportClub(db, me.club_id, now, me.id);
    return new Response(JSON.stringify(body, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="stoa-export-${new Date(now).toISOString().slice(0, 10)}.json"`,
        'cache-control': 'no-store',
      },
    });
  }

  if (path === '/api/club' && method === 'DELETE') {
    const me = await requireOrganizer(db, request, now);
    const club = await getClub(db, me.club_id);
    const body = await readJson(request);
    if (typeof body.confirm !== 'string' || body.confirm.trim().toLowerCase() !== club.name.trim().toLowerCase())
      throw new ValidationError('To delete the club, type its name exactly.');
    const hosted = isHosted(env);
    // Everyone else who has signed in hears about it, when email is set up.
    const told = emailEnabled(env)
      ? await db.all(
          'SELECT name, email FROM members WHERE club_id = ? AND id != ? AND email IS NOT NULL AND invited_at IS NULL AND email_unconfirmed IS NULL',
          [club.id, me.id],
        )
      : [];
    const kept = await deleteClub(db, club, { hosted, now });
    for (const to of told) {
      const message = useLook(env, club.id)
        ? clubDeletedMail(env, { to: to.email, name: to.name, club: club.name, by: me.name, hosted })
        : clubDeletedEmail({ club, by: me, to, hosted, origin: url.origin });
      const send = sendEmail(env, message, fetchImpl).catch(() => {});
      if (waitUntil) waitUntil(send);
      else await send;
    }
    return json({ ok: true, account: kept, told: told.length }, 200, kept ? {} : { 'set-cookie': clearedCookie(request) });
  }

  if (path === '/api/club/invite' && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const club = await getClub(db, me.club_id);
    const code = randomId(12);
    await db.run('UPDATE clubs SET invite_code = ? WHERE id = ?', [code, club.id]);
    return json({ club: publicClub({ ...club, invite_code: code }, me) });
  }

  if (path === '/api/club/members' && method === 'POST') {
    const me = await requireOrganizer(db, request, now);
    const club = await getClub(db, me.club_id);
    const body = await readJson(request);
    const address = cleanEmail(body.email);
    if (!address) throw new ValidationError('Email is required');
    if (await db.first('SELECT 1 FROM members WHERE club_id = ? AND email = ?', [club.id, address]))
      throw new HttpError(409, 'Someone in the club already uses that email.');
    // Anyone can start a club on a hosted Stoa, so its cap on outgoing email is lower.
    await hit(
      db,
      [
        { key: `add-member:club:${club.id}`, max: isHosted(env) ? 20 : 60, windowMs: DAY },
        { key: `add-member:to:${address}`, max: 3, windowMs: DAY, message: 'That address was just added. Try again tomorrow.' },
      ],
      now,
    );
    // Adding someone on purpose lets them back in, if an organizer had kept them out.
    await db.run('DELETE FROM blocks WHERE club_id = ? AND email_hash = ?', [club.id, await emailHash(address)]);
    const send = async (message) => {
      if (!emailEnabled(env)) return false;
      try {
        return await sendEmail(env, message, fetchImpl);
      } catch (e) {
        console.error('Add-member email failed:', e.message);
        return false;
      }
    };

    // Someone who already has an account here (on a hosted Stoa) decides for themself: they get the
    // club's invite link, never a membership made for them or a sign-in link anyone else can see.
    if (await db.first('SELECT 1 FROM members WHERE email = ? LIMIT 1', [address])) {
      const inviteUrl = `${url.origin}/join/${club.invite_code}`;
      const emailed = await send(
        useLook(env, club.id)
          ? invitedMail(env, {
              to: address,
              club: club.name,
              by: me.name,
              link: `${linkBase(env, club.id)}/join/${club.invite_code}`,
              card: await mailCard(db, env, club, now),
            })
          : invitedEmail({ club, by: me, to: address, link: inviteUrl }),
      );
      return json({ existing: true, email: address, emailed, inviteUrl });
    }

    // On a hosted Stoa anyone can start a club, so an organizer never holds a sign-in link for
    // someone else's account. If Stoa can't email the new person, nobody is added: the organizer
    // gets the club's invite link to pass on, and the person joins with their own account.
    const inviteInstead = () =>
      json({ invited: true, email: address, emailed: false, inviteUrl: `${url.origin}/join/${club.invite_code}` });
    if (isHosted(env) && !emailEnabled(env)) return inviteInstead();

    const name = text(body.name, 'Name', { max: 60 }) || address.split('@')[0].slice(0, 60);
    const added = await addByEmail(db, club, { name, email: address }, now);
    const token = await createLoginLink(db, added.id, now);
    const link = `${url.origin}/login#${token}`;
    const emailed = await send(
      useLook(env, club.id)
        ? addedMail(env, {
            to: added.email,
            name: added.name,
            club: club.name,
            by: me.name,
            token,
            clubId: club.id,
            card: await mailCard(db, env, club, now),
          })
        : addedEmail({ club, by: me, member: added, link, origin: url.origin }),
    );
    if (!emailed && isHosted(env)) {
      // Undo the membership made a moment ago (nothing else is in it yet), link and all.
      await removeMember(db, added);
      return inviteInstead();
    }
    // The organizer sees the sign-in link only when Stoa couldn't send it, so they can pass it on.
    return json(
      { member: publicMember(added, me), emailed, ...(emailed ? {} : { url: link, expiresAt: now + LOGIN_LINK_TTL }) },
      201,
    );
  }

  // Who the organizers have kept out (S-S01): names and dates only, never the address or its hash.
  if (path === '/api/blocks' && method === 'GET') {
    const me = await requireOrganizer(db, request, now);
    const rows = await db.all('SELECT rowid AS id, name, created_at FROM blocks WHERE club_id = ? ORDER BY created_at DESC', [
      me.club_id,
    ]);
    return json({ blocks: rows.map((r) => ({ id: String(r.id), name: r.name ?? null, since: r.created_at })) });
  }
  const block = path.match(/^\/api\/blocks\/([0-9]{1,18})$/);
  if (block && method === 'DELETE') {
    const me = await requireOrganizer(db, request, now);
    // Only the block row goes: nobody is added back, and nothing else changes. They can rejoin by invite.
    const res = await db.run('DELETE FROM blocks WHERE rowid = ? AND club_id = ?', [Number(block[1]), me.club_id]);
    if (!(res?.meta?.changes ?? res?.changes)) throw new HttpError(404, 'No such block');
    return json({ ok: true });
  }

  const member = path.match(/^\/api\/members\/([A-Za-z0-9]+)(\/login-link)?$/);
  if (member) {
    const me = await requireMember(db, request, now);
    const target = await db.first(
      `SELECT * FROM members WHERE id = ? AND club_id = ? AND (id = ? OR NOT ${pendingMemberSql('id')})`,
      [member[1], me.club_id, me.id],
    );
    if (!target) throw new HttpError(404, 'No such member');
    const self = target.id === me.id;

    if (member[2] && method === 'POST') {
      if (!self && me.role !== 'organizer') throw new HttpError(403, 'Only organizers can do that');
      // On a hosted Stoa an account can reach its owner's books and other clubs, so only its owner
      // makes sign-in links for it. A self-hosted Stoa's organizer runs the server anyway.
      if (!self && isHosted(env))
        throw new HttpError(403, 'Members sign in with their own email. Send them your invite link instead.');
      const token = await createLoginLink(db, target.id, now);
      return json({ url: `${url.origin}/login#${token}`, expiresAt: now + 7 * 24 * 60 * 60 * 1000 }, 201);
    }

    if (!member[2] && method === 'GET')
      return json({ member: { ...publicMember(target, me), readerHandle: await publicHandle(db, target) } });

    if (!member[2] && method === 'PATCH') {
      if (me.role !== 'organizer') throw new HttpError(403, 'Only organizers can do that');
      const body = await readJson(request);
      if (!ROLES.includes(body.role)) throw new ValidationError('Role must be organizer or member');
      if (target.role === 'organizer' && body.role !== 'organizer' && (await organizerCount(db, me.club_id)) <= 1)
        throw new HttpError(409, 'The club needs at least one organizer');
      await db.run('UPDATE members SET role = ? WHERE id = ?', [body.role, target.id]);
      return json({ member: publicMember({ ...target, role: body.role }, me) });
    }

    if (!member[2] && method === 'DELETE') {
      if (!self && me.role !== 'organizer') throw new HttpError(403, 'Only organizers can do that');
      const body = request.headers.get('content-type')?.startsWith('application/json') ? await readJson(request) : {};
      if (target.role === 'organizer' && (await organizerCount(db, me.club_id)) <= 1)
        throw new HttpError(409, 'The club needs at least one organizer. Make someone else an organizer first.');
      // On a hosted Stoa your account is yours, not the club's: leaving (or being removed from) your
      // last club leaves an account with no club, with your own books, rather than nothing at all.
      let kept = false;
      if (isHosted(env)) {
        await readerIdFor(db, target);
        const canReturn = self || target.email || (await db.first('SELECT 1 FROM identities WHERE member_id = ?', [target.id]));
        if (canReturn && (await otherMemberships(db, target)) === 0) {
          try {
            const id = await copyMembership(db, target, NO_CLUB, 'member', now);
            // Leaving yourself keeps this browser signed in, to the account.
            if (self)
              await db.run('UPDATE sessions SET member_id = ? WHERE member_id = ? AND substr(token_hash, 1, 16) = ?', [
                id,
                target.id,
                me.session_id,
              ]);
            kept = true;
          } catch (e) {
            if (!/UNIQUE/i.test(String(e?.message))) throw e;
          }
        }
      }
      // Leaving one of your clubs keeps this browser signed in, to another of your clubs.
      let switched = null;
      if (self && !kept && target.reader_id) {
        const other = await db.first(
          `SELECT m.id, c.name FROM members m LEFT JOIN clubs c ON c.id = m.club_id
           WHERE m.reader_id = ? AND m.id != ? ORDER BY m.club_id = ?, m.joined_at DESC LIMIT 1`,
          [target.reader_id, target.id, NO_CLUB],
        );
        if (other) {
          await db.run('UPDATE sessions SET member_id = ? WHERE member_id = ? AND substr(token_hash, 1, 16) = ?', [
            other.id,
            target.id,
            me.session_id,
          ]);
          switched = other.name || '';
        }
      }
      await removeMember(db, target);
      if (body.block && !self && target.email)
        await db.run('INSERT OR IGNORE INTO blocks (club_id, email_hash, created_at, name) VALUES (?, ?, ?, ?)', [
          me.club_id,
          await emailHash(target.email),
          now,
          target.name,
        ]);
      // A block matches an email, so the old invite link would still let them back in under another
      // one. Kept out, the organizer can retire the link in the same step (SP-11): it's the same as
      // "New link" on the Members page, and everyone else still in the club is unaffected.
      let inviteCode = null;
      if (body.block && body.newLink && !self) {
        inviteCode = randomId(12);
        await db.run('UPDATE clubs SET invite_code = ? WHERE id = ?', [inviteCode, me.club_id]);
      }
      return json(
        {
          ok: true,
          account: kept,
          ...(switched !== null ? { switchedTo: switched || null } : {}),
          ...(inviteCode ? { inviteCode } : {}),
        },
        200,
        self && !kept && switched === null ? { 'set-cookie': clearedCookie(request) } : {},
      );
    }
  }

  return null;
}

/**
 * Everything a club has, for organizers to keep or move: members (with emails, since organizers
 * see them anyway), books, votes, gatherings with RSVPs, reviews and posts. No secrets: no tokens,
 * password hashes or Venn admin links.
 */
async function exportClub(db, clubId, now, meId) {
  const club = await getClub(db, clubId);
  const rows = (sql) => db.all(sql, [clubId]);
  const json = (v) => (v ? JSON.parse(v) : null);
  // An account waiting to be erased is left out, with what it wrote (account-delete.js).
  const hidden = await pendingMemberIds(db, clubId);
  const own = (list) => (hidden.size ? list.filter((r) => !hidden.has(r.member_id) && !hidden.has(r.id)) : list);
  const members = own(
    await rows('SELECT id, name, email, bio, role, joined_at FROM members WHERE club_id = ? ORDER BY joined_at'),
  );
  const books = await rows('SELECT * FROM books WHERE club_id = ? ORDER BY created_at');
  const gatherings = await rows(
    'SELECT id, title, book_id, host_member_id, place, video_url, notes, recap, questions, starts_at, ends_at, status, headcount FROM gatherings WHERE club_id = ? ORDER BY starts_at',
  );
  const rsvps = own(await rows('SELECT r.* FROM rsvps r JOIN gatherings g ON g.id = r.gathering_id WHERE g.club_id = ?'));
  const came = own(await rows('SELECT a.* FROM attendance a JOIN gatherings g ON g.id = a.gathering_id WHERE g.club_id = ?'));
  const reviews = own(await rows('SELECT r.* FROM reviews r JOIN books b ON b.id = r.book_id WHERE b.club_id = ?'));
  const sealedIds = new Set(books.filter((b) => b.ratings_sealed === 1).map((b) => b.id));
  const allPosts = await rows('SELECT * FROM posts WHERE club_id = ? ORDER BY created_at');
  const gonePosts = new Set(allPosts.filter((p) => hidden.has(p.member_id)).map((p) => p.id));
  const posts = allPosts.filter((p) => !gonePosts.has(p.id) && !gonePosts.has(p.parent_id));
  const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
  return {
    exportedAt: iso(now),
    club: {
      name: club.name,
      tagline: club.tagline,
      timezone: club.timezone,
      welcome: club.welcome ?? null,
      pickMode: pickMode(club),
      readFormat: readFormat(club),
      visibility: visibility(club),
      createdAt: iso(club.created_at),
    },
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      bio: m.bio,
      role: m.role,
      joinedAt: iso(m.joined_at),
    })),
    books: books.map((b) => ({
      id: b.id,
      title: b.title,
      authors: json(b.authors) || [],
      year: b.year ?? null,
      status: b.status,
      pitch: b.pitch ?? null,
      nominatedBy: b.nominated_by ?? null,
      pitchedAt: b.pitched_at ?? null,
      addedAt: iso(b.created_at),
    })),
    gatherings: gatherings.map((g) => ({
      id: g.id,
      title: g.title,
      bookId: g.book_id,
      hostId: g.host_member_id,
      place: g.place,
      videoUrl: g.video_url,
      notes: g.notes,
      recap: g.recap,
      questions: json(g.questions) || [],
      startsAt: iso(g.starts_at),
      endsAt: iso(g.ends_at),
      status: g.status,
      rsvps: rsvps.filter((r) => r.gathering_id === g.id).map((r) => ({ memberId: r.member_id, answer: r.answer })),
      attended: came.filter((a) => a.gathering_id === g.id).map((a) => a.member_id),
      headcount: g.headcount ?? null,
    })),
    // A sealed book's ratings stay sealed here too, organizers included (Forge, #635): only the exporter's own
    // rating comes out until the reveal. After it, the export is complete again.
    reviews: reviews.map((r) => ({
      bookId: r.book_id,
      memberId: r.member_id,
      ...(sealedIds.has(r.book_id) && r.member_id !== meId
        ? { rating: null, ratingSealed: true }
        : { rating: r.rating_halves ? r.rating_halves / 2 : null }),
      body: r.body ?? null,
      hasSpoilers: Boolean(r.has_spoilers),
      createdAt: iso(r.created_at),
    })),
    posts: posts.map((p) => ({
      id: p.id,
      parentId: p.parent_id ?? null,
      memberId: p.member_id,
      kind: p.kind,
      subject: { type: p.subject_type, id: p.subject_id },
      body: p.body,
      page: p.page ?? null,
      ...(p.kind === 'note' ? { prompt: p.prompt ?? null, raisedAt: iso(p.raised_at) } : {}),
      createdAt: iso(p.created_at),
    })),
  };
}

/** Where a sign-out by navigation goes: `to` when it is an http(s) address on stoareads.com itself, else its home. */
export function logoutBack(to, site) {
  const home = `${new URL(site).origin}/`;
  try {
    const u = new URL(to || '', 'http://invalid.invalid');
    if (u.origin !== new URL(site).origin || u.username || u.password) return home;
    return u.href;
  } catch {
    return home;
  }
}

/** A club's own address as { host, keepsLogo }, or null when it has none. */
function ownAddress(env, clubId) {
  const site = Object.values(clubSites(env)).find((s) => s.club === clubId);
  return site ? { host: site.host, keepsLogo: Boolean(site.logo) } : null;
}
