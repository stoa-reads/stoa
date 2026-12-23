// Passwords are optional (password.js). People join with the club's invite link and stay
// signed in with a session cookie. On a new device they sign in with something that works once:
//   - a link emailed to them (when email is set up), good for an hour
//   - a link an organizer copies for them, good for a week
//   - a short code from a device where they're already signed in, good for 10 minutes
// Sessions end after 90 days without a visit, or a year after sign-in. Session, sign-in and email
// confirmation tokens are stored only as SHA-256 hashes.

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = 'stoa_session';
// The club_id of an account that belongs to no club yet (accounts.js).
export const NO_CLUB = '';
export const SESSION_IDLE = 90 * DAY;
export const SESSION_LIFETIME = 365 * DAY;
const SESSION_MAX_AGE = SESSION_LIFETIME / 1000; // in seconds, for the cookie
export const LOGIN_LINK_TTL = 7 * DAY; // links organizers copy for members
export const EMAILED_LINK_TTL = 60 * 60 * 1000; // links emailed on request
export const LOGIN_CODE_TTL = 10 * 60 * 1000; // codes for signing in on another device

// On a club's own address (club-sites.js) the club that address opens, for this request only.
const homeClubs = new WeakMap();
export const setHomeClub = (request, clubId) => homeClubs.set(request, clubId);
/** The club this request's address belongs to, or null on the Stoa's own address. */
export const homeClubOf = (request) => homeClubs.get(request) ?? null;

const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A random id from an unambiguous alphabet. 10 characters for ids, 32 for secrets. */
export function randomId(length = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      // A mangled cookie is skipped, never a server error on every request; a later cookie of the
      // same name still counts (Vera, #171).
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        continue;
      }
    }
  }
  return null;
}

export function sessionCookie(token, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}${secure}`;
}

/** A delete that clears a cookie only when it names the same cookie its set did (Safari is strict about it). */
export const EXPIRED = 'Expires=Thu, 01 Jan 1970 00:00:00 GMT';

/** Deletes the session cookie: the same Path, HttpOnly, SameSite and Secure as sessionCookie, with Max-Age=0. */
export function clearedCookie(request) {
  const secure = request && new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; ${EXPIRED}${secure}`;
}

/** A short name for the browser a request came from, such as "Safari on iPhone". */
export function deviceName(request) {
  const ua = request?.headers?.get('user-agent') || '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\/|FxiOS/.test(ua)
      ? 'Firefox'
      : /Chrome\/|CriOS/.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : null;
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux|CrOS/.test(ua)
              ? 'Linux'
              : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser || os || 'Unknown device';
}

/**
 * Starts a session for a member and returns the cookie token. `authedAt` is when the person last proved it's them
 * (sessions.reauth_at, for deleting the account within 10 minutes; account-delete.js): now for a real sign-in, the
 * old session's time when a signed-in browser only moves to another membership or hands its sign-in to the site.
 */
export async function createSession(db, memberId, now, request, { authedAt = now } = {}) {
  const token = randomId(32);
  // A sign-in to an account waiting to be erased cancels the deletion (account-delete.js; Forge 04:31, rule 3), in
  // the same batch as the session, which carries the one "Your account is back" banner. Every sign-in path comes
  // here, and nothing before sign-in differs for a pending account, so pending can't be probed.
  const pending = await db.first(
    'SELECT d.reader_id FROM members m JOIN account_deletions d ON d.reader_id = m.reader_id WHERE m.id = ?',
    [memberId],
  );
  await db.batch([
    [
      'INSERT INTO sessions (token_hash, member_id, created_at, last_seen_at, device, reauth_at, restored) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [await sha256(token), memberId, now, now, deviceName(request), authedAt ?? null, pending ? 1 : null],
    ],
    ...(pending ? [['DELETE FROM account_deletions WHERE reader_id = ?', [pending.reader_id]]] : []),
  ]);
  if (pending) console.log(JSON.stringify({ event: 'account-deletion-cancelled' }));
  // Someone an organizer added by email has now signed in: they're no longer waiting (club.js).
  await db.run('UPDATE members SET invited_at = NULL WHERE id = ? AND invited_at IS NOT NULL', [memberId]);
  return token;
}

export const sessionAlive = (s, now) => now - s.last_seen_at < SESSION_IDLE && now - s.created_at < SESSION_LIFETIME;

/**
 * Whether this request's session is alive and its member is in a club: for the app shell's first paint only
 * (share.js holds the club header's room for such a member). Reads one row and changes nothing; it is no
 * substitute for currentMember, which every API call still goes through.
 */
export async function sessionInClub(db, request, now) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return false;
  const s = await db.first(
    'SELECT s.created_at, s.last_seen_at, m.club_id FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ?',
    [await sha256(token)],
  );
  return Boolean(s && s.club_id && sessionAlive(s, now));
}

/**
 * The same check, with the open club's name, for the first paint's held masthead (UX-02: a name that wraps must hold
 * its own height). Null when sessionInClub would be false; '' when `clubId` names a club other than the open one.
 * Reads one row and changes nothing.
 */
/**
 * The open club's name and whether it has an uploaded logo (src/brand.js hasLogoImage), for the first paint's held
 * masthead (UX-12), or null with no live session in a club. Another club in the address gets an empty name.
 */
export async function sessionClubHold(db, request, now, clubId = null) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const s = await db.first(
    `SELECT s.created_at, s.last_seen_at, m.club_id, c.name,
       (json_extract(b.overrides, '$.logo.image') GLOB 'data:image/png;base64,*'
        OR json_extract(b.overrides, '$.logo.image') GLOB 'data:image/jpeg;base64,*'
        OR json_extract(b.overrides, '$.logo.image') GLOB 'data:image/webp;base64,*') AS logo,
       json_extract(b.overrides, '$.labels') AS labels,
       json_extract(b.overrides, '$.type.body') AS body
     FROM sessions s JOIN members m ON m.id = s.member_id LEFT JOIN clubs c ON c.id = m.club_id
     LEFT JOIN brand_settings b ON b.club_id = m.club_id WHERE s.token_hash = ?`,
    [await sha256(token)],
  );
  if (!(s && s.club_id && sessionAlive(s, now))) return null;
  // An address that names another club (one site, /clubs/<id>): the app switches to it, so this name would be the
  // wrong one for a moment. Hold the room by height instead (Juno, #397).
  if (clubId && clubId !== s.club_id) return { name: '', logo: false, club: s.club_id, labels: {} };
  // With the club's own body face when it chose one (src/brand.js type.body): share.js preloads its italic on Home.
  const body = typeof s.body === 'string' && s.body ? { body: s.body } : {};
  return {
    name: String(s.name || ''),
    logo: s.logo === 1 || s.logo === true,
    club: s.club_id,
    labels: roomLabels(s.labels),
    ...body,
  };
}

/** The club's own room labels as its Brand settings stored them (src/brand.js), or {} when none or unreadable. */
function roomLabels(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string' && v.trim()));
  } catch {
    return {};
  }
}

/** The open club's name for the held masthead, or null (sessionClubHold without the logo). */
export async function sessionClubName(db, request, now, clubId = null) {
  return (await sessionClubHold(db, request, now, clubId))?.name ?? null;
}

/** The signed-in member for a request, or null. `session_id` names the session they're using. */
export async function currentMember(db, request, now) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256(token);
  const member = await db.first(
    'SELECT m.*, s.created_at AS session_created_at, s.last_seen_at, s.reauth_at AS session_authed_at, s.restored AS session_restored FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ?',
    [hash],
  );
  if (!member) return null;
  if (!sessionAlive({ created_at: member.session_created_at, last_seen_at: member.last_seen_at }, now)) {
    await db.run('DELETE FROM sessions WHERE token_hash = ?', [hash]);
    await db.run('DELETE FROM push_devices WHERE session_id = ?', [sessionId(hash)]);
    return null;
  }
  // Touch the session at most once an hour.
  if (now - member.last_seen_at > 60 * 60 * 1000)
    await db.run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', [now, hash]);
  delete member.last_seen_at;
  // When this session signed in, so a recent sign-in can change a forgotten password.
  member.session_started_at = member.session_created_at;
  delete member.session_created_at;
  member.session_id = sessionId(hash);
  return member;
}

// Sessions are named to their member by the start of the token's hash, never the token itself.
const sessionId = (hash) => hash.slice(0, 16);

/** A member's devices: where they're signed in, newest first. */
export async function listSessions(db, member, now) {
  const rows = await db.all('SELECT token_hash, device, created_at, last_seen_at FROM sessions WHERE member_id = ?', [member.id]);
  return rows
    .filter((s) => sessionAlive(s, now))
    .map((s) => ({
      id: sessionId(s.token_hash),
      device: s.device || 'Unknown device',
      signedInAt: s.created_at,
      lastSeenAt: s.last_seen_at,
      current: sessionId(s.token_hash) === member.session_id,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt - a.lastSeenAt);
}

/**
 * Ends a session and any session linked to it (WS-25): a stoareads.com session made from this one, or
 * the stoareads.app session this one was made from, and so on along the links. Signing out on either
 * site signs out of both.
 */
export async function endLinked(db, tokenHash) {
  const seen = new Set();
  const todo = [tokenHash];
  while (todo.length) {
    const hash = todo.pop();
    if (!hash || seen.has(hash)) continue;
    seen.add(hash);
    const row = await db.first('SELECT parent FROM sessions WHERE token_hash = ?', [hash]);
    if (row?.parent) todo.push(row.parent);
    for (const child of await db.all('SELECT token_hash FROM sessions WHERE parent = ?', [hash])) todo.push(child.token_hash);
  }
  for (const hash of seen) await db.run('DELETE FROM sessions WHERE token_hash = ?', [hash]);
}

/** Signs a member out of one of their sessions. Returns false when there's no such session. */
export async function endSessionById(db, memberId, id) {
  if (!/^[0-9a-f]{16}$/.test(id)) return false;
  const row = await db.first('SELECT token_hash FROM sessions WHERE member_id = ? AND substr(token_hash, 1, 16) = ?', [
    memberId,
    id,
  ]);
  if (!row) return false;
  await endLinked(db, row.token_hash);
  return true;
}

/** Signs a member out everywhere but the session they're using (or everywhere, without one). */
export async function endOtherSessions(db, member) {
  const rows = await db.all('SELECT token_hash, parent FROM sessions WHERE member_id = ?', [member.id]);
  const here = rows.find((r) => sessionId(r.token_hash) === member.session_id);
  // This browser's other site keeps its sign-in: the session linked to this one either way (WS-25).
  const mine = (r) => r === here || (here && (r.parent === here.token_hash || r.token_hash === here.parent));
  let ended = 0;
  for (const r of rows) {
    const { token_hash } = r;
    if (mine(r)) continue;
    await db.run('DELETE FROM sessions WHERE token_hash = ?', [token_hash]);
    ended++;
  }
  return ended;
}

export async function endSession(db, request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await endLinked(db, await sha256(token));
}

/** A one-time sign-in token for a member, valid for a week unless `ttl` says otherwise. */
export async function createLoginLink(db, memberId, now, ttl = LOGIN_LINK_TTL, { emailed = false } = {}) {
  const token = randomId(32);
  await db.run('INSERT INTO login_links (token_hash, member_id, expires_at, emailed) VALUES (?, ?, ?, ?)', [
    await sha256(token),
    memberId,
    now + ttl,
    emailed ? 1 : null,
  ]);
  return token;
}

/**
 * Marks a member's email as confirmed: its owner opened a link sent there. The same person's other
 * memberships with that address are confirmed too.
 *
 * Until then, whoever typed the address set the account's password and sign-ins, and that may not
 * have been its owner (SP-08). So when the owner first proves the address, from a browser that isn't
 * already signed in to that account, Stoa takes back everything the typist left: the password, other
 * sessions, linked sign-in providers, and pending sign-in links and email changes. Someone who signed
 * up and then opens their own welcome email in the same browser keeps their password.
 */
export async function confirmEmail(db, memberId, { request = null, now = Date.now(), claim = true } = {}) {
  const m = await db.first('SELECT email, reader_id FROM members WHERE id = ?', [memberId]);
  if (!m?.email) return;
  const where = 'email = ? AND (id = ? OR reader_id = ?)';
  const args = [m.email, memberId, m.reader_id ?? memberId];
  if (claim) {
    const unproven = await db.all(`SELECT id FROM members WHERE ${where} AND email_unconfirmed IS NOT NULL`, args);
    await claimAccounts(
      db,
      unproven.map((r) => r.id),
      request,
      now,
    );
  }
  await db.run(`UPDATE members SET email_unconfirmed = NULL WHERE ${where}`, args);
}

/**
 * The owner of an address has just proven it for these unconfirmed memberships: end whatever access
 * someone else set up before they did. Skipped when this browser is already signed in to one of them,
 * because then the person proving the address is the one who set it up.
 */
export async function claimAccounts(db, ids, request, now) {
  if (!ids.length) return;
  const here = request ? await currentMember(db, request, now) : null;
  if (here && ids.includes(here.id)) return;
  for (const id of ids) {
    await db.run('UPDATE members SET password_hash = NULL, password_set_at = NULL WHERE id = ?', [id]);
    await db.run('DELETE FROM sessions WHERE member_id = ?', [id]);
    await db.run('DELETE FROM identities WHERE member_id = ?', [id]);
    await db.run('DELETE FROM login_links WHERE member_id = ?', [id]);
    await db.run('DELETE FROM email_changes WHERE member_id = ?', [id]);
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A short one-time code, like "K7QM-2XPA", for typing into another device. Valid for 10 minutes. */
export async function createLoginCode(db, memberId, now, { emailed = false } = {}) {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let code = '';
  for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  await db.run('INSERT INTO login_links (token_hash, member_id, expires_at, emailed) VALUES (?, ?, ?, ?)', [
    await sha256(`code:${code}`),
    memberId,
    now + LOGIN_CODE_TTL,
    emailed ? 1 : null,
  ]);
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** The hash a sign-in token or code is stored under. Codes are forgiving about case, spaces and dashes. */
async function loginHash(token) {
  const code = token.replace(/[\s-]/g, '').toUpperCase();
  if (code.length === 8 && [...code].every((c) => CODE_ALPHABET.includes(c))) return sha256(`code:${code}`);
  return sha256(token);
}

/** Uses up a sign-in token or code and returns its member id, or null if it's unknown, used or expired. */
export async function redeemLoginLink(db, token, now, request = null) {
  if (typeof token !== 'string' || !token || token.length > 64) return null;
  const hash = await loginHash(token.trim());
  const link = await db.first('SELECT member_id, expires_at, emailed FROM login_links WHERE token_hash = ?', [hash]);
  if (!link) return null;
  await db.run('DELETE FROM login_links WHERE token_hash = ?', [hash]);
  if (link.expires_at <= now) return null;
  // A link that only went to the member's inbox proves they own the address.
  if (link.emailed) await confirmEmail(db, link.member_id, { request, now });
  return link.member_id;
}
