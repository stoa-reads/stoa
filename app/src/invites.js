// Invite-only Stoa (modelled on Hardcover's invites). On a hosted Stoa with INVITE_ONLY
// "on", a new account needs an invite: a member's one-time Stoa invite link, or a club's invite link (an organizer
// inviting people into their club is an invite too, so club links keep working exactly as before). Existing members
// are never affected: signing in never asks for an invite.
//
// Each account (reader) can make INVITES_EACH invites. An invite counts from when it is made until it is cancelled;
// a used one keeps counting. The admins (the INVITE_ADMIN_HASHES secret: SHA-256 hashes of their lowercase
// emails) have no limit.
//
//   GET    /api/me/invites          your invites: { unlimited, each, left, invites: [{ code, url, note, createdAt, usedAt, usedBy }] }
//   POST   /api/me/invites          { note? } -> { invite }   a new one-time link (409 when none are left)
//   DELETE /api/me/invites/:code    cancels one nobody has used yet; it stops working at once and counts again
//   GET    /api/stoa-invite/:code   public: { inviter: { name } } for a link that still works, else 404
//
// The invite page (stoareads.com/invite/<code>) shows who invited you and the sign-up form, which sends the code
// with the new account (accounts.js) or through Google (oauth.js, intent=signup&invite=<code>).

import { randomId, sha256 } from './auth.js';
import { requireAccount } from './club.js';
import { readerIdFor } from './reading.js';
import { clientIp, hit, DAY, HOUR } from './limits.js';
import { isHosted, siteUrl } from './signup.js';
import { HttpError, readJson, text } from './validate.js';

export const INVITES_EACH = 10;
/** An invite code: 12 letters and digits, the same shape as a club's invite_code. */
export const INVITE_CODE = /^[A-Za-z0-9]{12}$/;
export const INVITE_ONLY_MESSAGE = 'Stoa is invite-only for now. Ask a member for an invite link.';
export const INVITE_GONE_MESSAGE = 'This invite link has been used or cancelled. Ask the person who sent it for a new one.';

const HEADERS = { 'cache-control': 'private, no-store' };

/** Whether new accounts need an invite: a hosted Stoa with INVITE_ONLY "on". Anything else is off. */
export const inviteOnly = (env = {}) =>
  isHosted(env) && typeof env.INVITE_ONLY === 'string' && env.INVITE_ONLY.trim().toLowerCase() === 'on';

/** The admins' email hashes (comma or space separated, lowercase hex SHA-256): the INVITE_ADMIN_HASHES secret, plus
 *  INVITE_ADMINS if a deploy still sets it as a var. An unsalted hash can confirm a guessed address, so the list is a
 *  secret, never in the public repo. Neither set: no admins. */
const adminHashes = (env = {}) =>
  new Set(
    `${env.INVITE_ADMIN_HASHES || ''} ${env.INVITE_ADMINS || ''}`
      .split(/[\s,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[0-9a-f]{64}$/.test(s)),
  );

/** Whether this account is an invite admin: any of its memberships' emails hashes to one on the list. */
export async function isInviteAdmin(db, env, readerId) {
  const admins = adminHashes(env);
  if (!admins.size) return false;
  const rows = await db.all('SELECT DISTINCT email FROM members WHERE (reader_id = ? OR id = ?) AND email IS NOT NULL', [
    readerId,
    readerId,
  ]);
  for (const r of rows) if (admins.has(await sha256(String(r.email).trim().toLowerCase()))) return true;
  return false;
}

/** Rows changed by a run(), on D1 ({ meta: { changes } }) and node:sqlite ({ changes }). */
const changed = (res) => Number(res?.meta?.changes ?? res?.changes ?? 0);

/** The address an invite opens. */
export const inviteUrl = (env, origin, code) => `${siteUrl(env) || origin}/invite/${code}`;

/** An invite that still works, with its inviter's name, or null. The inviter must still have an account. */
export async function openInvite(db, code) {
  if (typeof code !== 'string' || !INVITE_CODE.test(code)) return null;
  // The inviter's name from any of their memberships (they share one profile); none left means the account is gone.
  const row = await db.first(
    `SELECT i.code, i.reader_id,
       (SELECT m.name FROM members m WHERE m.reader_id = i.reader_id OR m.id = i.reader_id
         ORDER BY m.joined_at LIMIT 1) AS inviter_name
     FROM invites i WHERE i.code = ? AND i.used_at IS NULL AND i.revoked_at IS NULL`,
    [code],
  );
  return row?.inviter_name ? row : null;
}

/**
 * Holds an invite for a new account about to be made: marks it used now, so two sign-ups can't both take it. Throws
 * a 403 that says why when there is no code or it no longer works. Returns a `done(memberId)` to record who joined,
 * and a `release()` to give it back when making the account failed.
 */
export async function claimInvite(db, code, now) {
  if (code === undefined || code === null || code === '') throw new HttpError(403, INVITE_ONLY_MESSAGE);
  const open = await openInvite(db, code);
  if (!open) throw new HttpError(403, INVITE_GONE_MESSAGE);
  const res = await db.run('UPDATE invites SET used_at = ? WHERE code = ? AND used_at IS NULL AND revoked_at IS NULL', [
    now,
    code,
  ]);
  if (!changed(res)) throw new HttpError(403, INVITE_GONE_MESSAGE);
  return {
    done: (memberId) => db.run('UPDATE invites SET used_by = ? WHERE code = ?', [memberId, code]),
    release: () => db.run('UPDATE invites SET used_at = NULL, used_by = NULL WHERE code = ? AND used_by IS NULL', [code]),
  };
}

/**
 * For the places that make a new account: nothing to do when Stoa isn't invite-only (returns a no-op claim), else the
 * claim above. Club invite links never come through here: they are invites in their own right.
 */
export async function inviteForNewAccount(db, env, code, now) {
  if (!inviteOnly(env)) return { done: async () => {}, release: async () => {} };
  return claimInvite(db, code, now);
}

function inviteInfo(row, env, origin, names) {
  return {
    code: row.code,
    url: inviteUrl(env, origin, row.code),
    note: row.note || null,
    createdAt: row.created_at,
    usedAt: row.used_at ?? null,
    // Who joined with it: their name only, while they still have an account.
    usedBy: row.used_by && names.has(row.used_by) ? { name: names.get(row.used_by) } : null,
  };
}

async function summary(db, env, origin, readerId) {
  const rows = await db.all('SELECT * FROM invites WHERE reader_id = ? AND revoked_at IS NULL ORDER BY created_at DESC', [
    readerId,
  ]);
  const ids = rows.map((r) => r.used_by).filter(Boolean);
  const names = new Map();
  if (ids.length) {
    const found = await db.all(`SELECT id, name FROM members WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    for (const f of found) names.set(f.id, f.name);
  }
  const unlimited = await isInviteAdmin(db, env, readerId);
  return {
    unlimited,
    each: INVITES_EACH,
    left: unlimited ? null : Math.max(0, INVITES_EACH - rows.length),
    inviteOnly: inviteOnly(env),
    invites: rows.map((r) => inviteInfo(r, env, origin, names)),
  };
}

/** Handles /api/me/invites and /api/stoa-invite/:code on a hosted, invite-only Stoa, or returns null. */
export async function handleInvites(request, db, { json, env = {}, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const mine = path === '/api/me/invites' || path.startsWith('/api/me/invites/');
  const lookup = path.startsWith('/api/stoa-invite/');
  if (!mine && !lookup) return null;
  // Only a hosted Stoa that is invite-only (INVITE_ONLY on) has invites: with the flag off, nothing here exists yet.
  if (!isHosted(env) || !inviteOnly(env)) return json({ error: 'Not found' }, 404);
  const now = clock();
  const method = request.method;

  if (lookup) {
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    await hit(db, [{ key: `stoa-invite:ip:${clientIp(request)}`, max: 60, windowMs: HOUR }], now);
    const open = await openInvite(db, decodeURIComponent(path.slice('/api/stoa-invite/'.length)));
    if (!open) return json({ error: INVITE_GONE_MESSAGE }, 404, HEADERS);
    return json({ inviter: { name: open.inviter_name } }, 200, HEADERS);
  }

  const me = await requireAccount(db, request, now);
  const readerId = await readerIdFor(db, me);

  if (path === '/api/me/invites' && method === 'GET') return json(await summary(db, env, url.origin, readerId), 200, HEADERS);

  if (path === '/api/me/invites' && method === 'POST') {
    const body = await readJson(request);
    const note = text(body.note, 'Who it’s for', { max: 60 });
    await hit(
      db,
      [{ key: `invite-make:${readerId}`, max: 30, windowMs: DAY, message: 'That’s a lot of invites today. Try again tomorrow.' }],
      now,
    );
    if (!(await isInviteAdmin(db, env, readerId))) {
      const { n } = await db.first('SELECT COUNT(*) AS n FROM invites WHERE reader_id = ? AND revoked_at IS NULL', [readerId]);
      if (n >= INVITES_EACH)
        throw new HttpError(409, `You’ve used all ${INVITES_EACH} of your invites. Cancel one nobody has used to make another.`);
    }
    const code = randomId(12);
    await db.run('INSERT INTO invites (code, reader_id, note, created_at) VALUES (?, ?, ?, ?)', [
      code,
      readerId,
      note || null,
      now,
    ]);
    const row = await db.first('SELECT * FROM invites WHERE code = ?', [code]);
    const all = await summary(db, env, url.origin, readerId);
    return json({ invite: inviteInfo(row, env, url.origin, new Map()), left: all.left, unlimited: all.unlimited }, 201, HEADERS);
  }

  const one = /^\/api\/me\/invites\/([A-Za-z0-9]{12})$/.exec(path);
  if (one && method === 'DELETE') {
    const res = await db.run(
      'UPDATE invites SET revoked_at = ? WHERE code = ? AND reader_id = ? AND used_at IS NULL AND revoked_at IS NULL',
      [now, one[1], readerId],
    );
    if (!changed(res)) throw new HttpError(404, 'That invite was already used or cancelled');
    return json(await summary(db, env, url.origin, readerId), 200, HEADERS);
  }

  throw new HttpError(405, 'Method not allowed');
}
