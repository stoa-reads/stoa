// Optional passwords. Every other way in still works (emailed links, codes, Google and GitHub); a
// password is one more, for people who'd rather type one than open an email.
//
//   POST   /api/login/password          { email, password } -> signed in, or { choose } for several clubs
//   POST   /api/password/forgot         { email } -> emails a reset link, when email is on
//   POST   /api/password/reset          { token, password } -> new password, other devices signed out
//   POST   /api/password/reset/check    { token } -> { ok } while the link still works (it isn't used up)
//   POST   /api/me/password             { password, currentPassword? } -> set or change yours
//   DELETE /api/me/password             { currentPassword? } -> stop using a password
// Joining, setup and the website's "Start a club" form take an optional `password` too.
//
// Passwords are stored as PBKDF2-SHA256 hashes with a random salt, made with WebCrypto so the same
// code runs on Cloudflare Workers and Node. 100,000 rounds is the most Workers allows, and the
// default. PASSWORD_ROUNDS can lower it (to no less than 20,000) for a Worker on the free plan's
// 10 ms of CPU. The rounds are saved with each hash, so changing them later doesn't break old passwords.
// A password belongs to the person, not to one club: setting, changing or resetting it changes every
// membership of the same reader (and, from an emailed reset link, every membership with that email).

import { preferClubs } from './accounts.js';
import { NO_CLUB, confirmEmail, createSession, currentMember, homeClubOf, randomId, sessionCookie, sha256 } from './auth.js';
import { emailEnabled, sendEmail } from './email.js';
import { passwordChangedMail, resetMail, useLook } from './request-mail.js';
import { clientIp, hit, HOUR, MINUTE } from './limits.js';
import { createChoice } from './oauth.js';
import { readerIdFor } from './reading.js';
import { HttpError, ValidationError, email as cleanEmail, readJson } from './validate.js';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;
export const ITERATIONS = 100_000;
const MIN_ROUNDS = 20_000;

/** How many PBKDF2 rounds new hashes use: PASSWORD_ROUNDS when set, within limits. */
export function rounds(env = {}) {
  const n = Number.parseInt(env.PASSWORD_ROUNDS, 10);
  return Number.isFinite(n) ? Math.min(ITERATIONS, Math.max(MIN_ROUNDS, n)) : ITERATIONS;
}
export const RESET_TTL = HOUR;
// Changing or removing a password asks for the current one, unless you signed in this recently
// (say, from a sign-in link because you forgot it).
export const RECENT_SIGN_IN = 15 * MINUTE;

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

/** A stored hash for a password: "pbkdf2-sha256$<rounds>$<salt>$<hash>". */
export async function hashPassword(password, iterations = ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(await derive(password, salt, iterations))}`;
}

/** True when the password matches the stored hash. Compares in constant time. */
export async function verifyPassword(password, stored) {
  const [scheme, rounds, salt, hash] = String(stored || '').split('$');
  const iterations = Number(rounds);
  if (scheme !== 'pbkdf2-sha256' || !Number.isInteger(iterations) || iterations < 1 || iterations > ITERATIONS || !salt || !hash)
    return false;
  const expected = unb64(hash);
  const actual = await derive(password, unb64(salt), iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

// Checked against when no member matches, so a wrong email takes as long as a wrong password.
const decoys = new Map();
function decoyHash(env) {
  const n = rounds(env);
  if (!decoys.has(n)) decoys.set(n, hashPassword(randomId(32), n));
  return decoys.get(n);
}

/** A new password from a form, or null when none was given. Throws when it's too short or too long. */
export function newPassword(value, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ValidationError('Choose a password');
    return null;
  }
  if (typeof value !== 'string') throw new ValidationError('Password must be text');
  if ([...value].length < PASSWORD_MIN) throw new ValidationError(`Use at least ${PASSWORD_MIN} characters for your password`);
  if (value.length > PASSWORD_MAX) throw new ValidationError(`Use ${PASSWORD_MAX} characters or fewer for your password`);
  if (!value.trim()) throw new ValidationError('A password of only spaces is too easy to guess');
  return value;
}

/**
 * The memberships one password covers: the member's own and every other of the same reader. With
 * `email`, also those with that address, for a reset link, which proves the person owns it. Never by
 * email otherwise: joining a club with an address doesn't prove it's yours (see accounts.js).
 */
export async function sameAccount(db, member, { email = null } = {}) {
  const readerId = await readerIdFor(db, member);
  const rows = await db.all(
    email
      ? 'SELECT id FROM members WHERE id = ? OR reader_id = ? OR email = ?'
      : 'SELECT id FROM members WHERE id = ? OR reader_id = ?',
    email ? [member.id, readerId, email] : [member.id, readerId],
  );
  return rows.map((r) => r.id);
}

/** Sets (or, with null, removes) the password of each of these memberships. */
export async function setPassword(db, memberIds, password, now, env) {
  const hash = password ? await hashPassword(password, rounds(env)) : null;
  for (const id of [].concat(memberIds))
    await db.run('UPDATE members SET password_hash = ?, password_set_at = ? WHERE id = ?', [hash, password ? now : null, id]);
}

/** For sign-up forms: a checked password, which needs an email to sign in with. */
export function signupPassword(body, address) {
  const password = newPassword(body.password);
  if (password && !address) throw new ValidationError('Add your email too, so you can sign in with your password');
  return password;
}

const resetHash = (token) => sha256(`reset:${token}`);

async function notifyChanged(db, env, member, account, appUrl, fetchImpl, waitUntil) {
  if (!emailEnabled(env) || !member.email) return;
  // "Tell your organizer" only to someone who has one (S-A05).
  const marks = account.map(() => '?').join(', ');
  const inAClub = account.length
    ? await db.first(`SELECT 1 FROM members WHERE id IN (${marks}) AND club_id != ?`, [...account, NO_CLUB])
    : null;
  const send = sendEmail(
    env,
    useLook(env, member.club_id)
      ? passwordChangedMail(env, { to: member.email, name: member.name, inAClub: Boolean(inAClub), clubId: member.club_id })
      : {
          to: member.email,
          subject: 'Your Stoa password changed',
          text: `Hi ${member.name},\n\nThe password for your Stoa account changed, and your other devices were signed out.\n\nIf this wasn't you, ask for a sign-in link at ${appUrl}, set a new password in Settings${inAClub ? ', and tell your organizer' : ''}.`,
        },
    fetchImpl,
  ).catch((e) => console.error('Could not send the password notice:', e.message));
  if (waitUntil) waitUntil(send);
  else await send;
}

async function requireCurrent(db, me, current, now) {
  if (!me.password_hash) return;
  if (me.session_started_at && now - me.session_started_at < RECENT_SIGN_IN) return;
  await hit(db, [{ key: `password-current:${me.id}`, max: 10, windowMs: HOUR }], now);
  if (typeof current !== 'string' || !(await verifyPassword(current, me.password_hash)))
    throw new HttpError(
      403,
      'Your current password is not right. Forgot it? Sign out, sign in with an emailed link or code, and set a new one within 15 minutes.',
    );
}

/** Ends every session of these memberships except, when given, the one with this id. */
async function endSessions(db, memberIds, keepSessionId) {
  for (const id of memberIds) {
    const rows = await db.all('SELECT token_hash FROM sessions WHERE member_id = ?', [id]);
    for (const { token_hash } of rows)
      if (token_hash.slice(0, 16) !== keepSessionId) await db.run('DELETE FROM sessions WHERE token_hash = ?', [token_hash]);
  }
}

/** Handles the password routes, or returns null when the path isn't one of them. */
export async function handlePassword(request, db, ctx) {
  const { json, env = {}, now: clock = Date.now, fetchImpl = fetch, waitUntil } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const appUrl = (env.APP_URL || url.origin).replace(/\/+$/, '');
  const now = clock();
  const signedIn = async (memberId) =>
    json({ ok: true }, 200, { 'set-cookie': sessionCookie(await createSession(db, memberId, now, request), request) });

  if (path === '/api/login/password' && method === 'POST') {
    const body = await readJson(request);
    const address = cleanEmail(body.email);
    if (!address) throw new ValidationError('Email is required');
    if (typeof body.password !== 'string' || !body.password) throw new ValidationError('Password is required');
    if (body.password.length > PASSWORD_MAX) throw new HttpError(401, 'That email and password don’t match');
    // Guessing is slow: a handful of tries per address, and a few more per visitor.
    await hit(
      db,
      [
        { key: `login-password:ip:${clientIp(request)}`, max: 20, windowMs: 15 * MINUTE },
        {
          key: `login-password:to:${address}`,
          max: 8,
          windowMs: 15 * MINUTE,
          message: 'Too many tries for that email. Wait 15 minutes, or sign in with an emailed link instead.',
        },
      ],
      now,
    );
    const rows = await db.all(
      'SELECT id, club_id, password_hash FROM members WHERE email = ? AND password_hash IS NOT NULL ORDER BY joined_at',
      [address],
    );
    const found = [];
    for (const m of rows) if (await verifyPassword(body.password, m.password_hash)) found.push(m);
    if (!rows.length) await verifyPassword(body.password, await decoyHash(env));
    if (!found.length) throw new HttpError(401, 'That email and password don’t match');
    const matched = preferClubs(found, homeClubOf(request)).map((m) => m.id);
    if (matched.length === 1) return signedIn(matched[0]);
    // The same password in more than one club on a hosted Stoa: choose which to open.
    return json({ choose: await createChoice(db, matched, now) });
  }

  if (path === '/api/password/forgot' && method === 'POST') {
    const body = await readJson(request);
    if (!emailEnabled(env))
      throw new HttpError(404, 'Password reset by email is not set up here. Ask your organizer for a sign-in link.');
    const address = cleanEmail(body.email);
    if (!address) throw new ValidationError('Email is required');
    await hit(
      db,
      [
        { key: `password-forgot:ip:${clientIp(request)}`, max: 10, windowMs: HOUR },
        {
          key: `password-forgot:to:${address}`,
          max: 3,
          windowMs: 15 * MINUTE,
          message: 'We just sent a reset link to that address. Check your inbox (and spam), or try again in 15 minutes.',
        },
      ],
      now,
    );
    const memberships = preferClubs(
      await db.all(
        'SELECT m.*, c.name AS club_name FROM members m LEFT JOIN clubs c ON c.id = m.club_id WHERE m.email = ? ORDER BY m.joined_at',
        [address],
      ),
    );
    // Answer the same either way, so the form doesn't reveal who's in a club. One email per person:
    // the link resets the password of every membership with this address (see /api/password/reset).
    const me = memberships[0];
    if (me) {
      const token = randomId(32);
      await db.run('INSERT INTO login_links (token_hash, member_id, expires_at) VALUES (?, ?, ?)', [
        await resetHash(token),
        me.id,
        now + RESET_TTL,
      ]);
      const verb = memberships.some((m) => m.password_hash) ? 'reset your password' : 'choose a password';
      const send = sendEmail(
        env,
        useLook(env, me.club_id)
          ? resetMail(env, { to: address, name: me.name, token, choose: verb === 'choose a password', clubId: me.club_id })
          : {
              to: address,
              subject: 'Reset your Stoa password',
              text: `Hi ${me.name},\n\nTo ${verb} for Stoa, open this link within the hour:\n\n${appUrl}/reset-password#${token}\n\nIt works for every club you're in with this email. If you didn't ask for this, ignore this email and nothing changes.`,
            },
        fetchImpl,
      ).catch((e) => console.error('Could not send the reset email:', e.message));
      if (waitUntil) waitUntil(send);
      else await send;
    }
    return json({ ok: true });
  }

  // The reset page asks first, so a used or expired link says so before anyone types (S-A05).
  if (path === '/api/password/reset/check' && method === 'POST') {
    const body = await readJson(request);
    await hit(db, [{ key: `password-reset:ip:${clientIp(request)}`, max: 20, windowMs: HOUR }], now);
    const token = typeof body.token === 'string' && body.token.length <= 64 ? body.token : '';
    const link = token && (await db.first('SELECT expires_at FROM login_links WHERE token_hash = ?', [await resetHash(token)]));
    if (!link || link.expires_at <= now)
      throw new HttpError(400, 'This reset link has expired or was already used. Ask for a new one.');
    return json({ ok: true });
  }

  if (path === '/api/password/reset' && method === 'POST') {
    const body = await readJson(request);
    await hit(db, [{ key: `password-reset:ip:${clientIp(request)}`, max: 20, windowMs: HOUR }], now);
    const password = newPassword(body.password, { required: true });
    const token = typeof body.token === 'string' && body.token.length <= 64 ? body.token : '';
    const hash = token && (await resetHash(token));
    const link = hash && (await db.first('SELECT member_id, expires_at FROM login_links WHERE token_hash = ?', [hash]));
    if (link) await db.run('DELETE FROM login_links WHERE token_hash = ?', [hash]);
    const member = link && link.expires_at > now && (await db.first('SELECT * FROM members WHERE id = ?', [link.member_id]));
    if (!member) throw new HttpError(400, 'This reset link has expired or was already used. Ask for a new one.');
    // The reset link reached this address, so it's proven. Confirm first: it clears anything someone
    // else set up on an unconfirmed address, and the new password below is the owner's.
    await confirmEmail(db, member.id, { request, now });
    const account = await sameAccount(db, member, { email: member.email });
    await setPassword(db, account, password, now, env);
    await endSessions(db, account, null);
    // Any other reset links for these memberships stop working too.
    for (const id of account) {
      const others = await db.all('SELECT token_hash FROM login_links WHERE member_id = ?', [id]);
      for (const { token_hash } of others) await db.run('DELETE FROM login_links WHERE token_hash = ?', [token_hash]);
    }
    await notifyChanged(db, env, member, account, appUrl, fetchImpl, waitUntil);
    return signedIn(member.id);
  }

  if (path === '/api/me/password' && (method === 'POST' || method === 'DELETE')) {
    const me = await currentMember(db, request, now);
    if (!me) throw new HttpError(401, 'Please sign in');
    const body = await readJson(request);
    await requireCurrent(db, me, body.currentPassword, now);
    const account = await sameAccount(db, me);
    if (method === 'DELETE') {
      await setPassword(db, account, null, now, env);
      return json({ hasPassword: false });
    }
    if (!me.email) throw new ValidationError('Add your email first: you sign in with your email and password');
    const password = newPassword(body.password, { required: true });
    await setPassword(db, account, password, now, env);
    // Whoever might have known the old one is signed out everywhere else, in every club.
    if (me.password_hash) {
      await endSessions(db, account, me.session_id);
      await notifyChanged(db, env, me, account, appUrl, fetchImpl, waitUntil);
    }
    return json({ hasPassword: true });
  }

  return null;
}
