// Your account: where you're signed in, signing in on another device, your email address, and
// getting back in when email isn't set up.
//   GET    /api/me/sessions                 your devices, this one first
//   DELETE /api/me/sessions/:id             sign out one device
//   POST   /api/me/sessions/sign-out-others sign out everywhere but here
//   POST   /api/me/login-code               a 10-minute code for signing in on another device
//   POST   /api/me/email                    { email } -> confirm by email (or changed at once without email)
//   DELETE /api/me/email/pending            forget an unconfirmed new address
//   POST   /api/email/confirm               { token } -> the new address is yours
//   DELETE /api/me                          { confirm: 'delete' } -> erase your account and what you wrote
// Unsubscribing from club email by link (no sign-in) is in prefs.js, under /api/unsubscribe.
//   POST   /api/recover                     { recoveryToken, email } -> a sign-in link (server owner only)

import {
  clearedCookie,
  claimAccounts,
  confirmEmail,
  createLoginCode,
  createLoginLink,
  currentMember,
  endOtherSessions,
  endSessionById,
  listSessions,
  NO_CLUB,
  randomId,
  sha256,
} from './auth.js';
import { emailEnabled, sendEmail } from './email.js';
import { confirmMail, emailChangingMail, useLook } from './request-mail.js';
import { handleUnsubscribe } from './prefs.js';
import {
  deletionPreview,
  graceDays,
  reauthWithPassword,
  recentlyConfirmed,
  requestDeletion,
  REAUTH_WINDOW,
} from './account-delete.js';
import { clientIp, hit, HOUR, MINUTE } from './limits.js';
import { HttpError, ValidationError, email as cleanEmail, readJson, text } from './validate.js';

export const EMAIL_CONFIRM_TTL = 24 * HOUR;

/** The address waiting to be confirmed, or null. */
export async function pendingEmail(db, member, now) {
  const row = await db.first(
    'SELECT email FROM email_changes WHERE member_id = ? AND expires_at > ? ORDER BY expires_at DESC LIMIT 1',
    [member.id, now],
  );
  return row?.email ?? null;
}

async function emailTaken(db, member, address) {
  return Boolean(
    await db.first('SELECT 1 FROM members WHERE club_id = ? AND email = ? AND id != ?', [member.club_id, address, member.id]),
  );
}

/**
 * Changes a member's email. With email set up, a new address only takes effect once its owner opens
 * the link sent there, so a typo can't lock anyone out. Without email it changes at once. Removing
 * the address always works at once. Returns the address now waiting for confirmation, or null.
 */
export async function changeEmail(db, member, value, { env, now, origin, fetchImpl, waitUntil }) {
  const address = cleanEmail(value);
  // Sending your current address again re-sends the link that proves it, while it's unproven.
  const reconfirm = Boolean(address && address === member.email && member.email_unconfirmed && emailEnabled(env));
  if (address === member.email && !reconfirm) return pendingEmail(db, member, now);
  if (address && (await emailTaken(db, member, address))) throw new HttpError(409, 'Someone in the club already uses that email');
  if (!address || !emailEnabled(env)) {
    // An address nobody has proven yet gets no club email until its owner opens a link sent there.
    await db.run('UPDATE members SET email = ?, email_unconfirmed = ? WHERE id = ?', [address, address ? 1 : null, member.id]);
    await db.run('DELETE FROM email_changes WHERE member_id = ?', [member.id]);
    return null;
  }

  await hit(
    db,
    [
      {
        key: `email-change:${member.id}`,
        max: 5,
        windowMs: HOUR,
        message: 'That is a lot of new addresses. Try again in an hour.',
      },
    ],
    now,
  );
  const token = randomId(32);
  await db.run('DELETE FROM email_changes WHERE member_id = ?', [member.id]);
  await db.run('INSERT INTO email_changes (token_hash, member_id, email, expires_at) VALUES (?, ?, ?, ?)', [
    await sha256(token),
    member.id,
    address,
    now + EMAIL_CONFIRM_TTL,
  ]);
  const club = (await db.first('SELECT name FROM clubs WHERE id = ?', [member.club_id])) || { name: 'your Stoa account' };
  const appUrl = (env.APP_URL || origin).replace(/\/+$/, '');
  const look = useLook(env, member.club_id);
  const emails = [
    sendEmail(
      env,
      look
        ? confirmMail(env, { to: address, name: member.name, token, clubId: member.club_id })
        : {
            to: address,
            subject: `Confirm your email for ${club.name}`,
            text: reconfirm
              ? `Hi ${member.name},\n\nOpen this link within a day to confirm this address, so reminders from ${club.name} on Stoa reach you:\n\n${appUrl}/confirm-email#${token}\n\nIf you didn't ask for this, ignore this email and you won't hear from us again.`
              : `Hi ${member.name},\n\nTo use this address for ${club.name} on Stoa, open this link within a day:\n\n${appUrl}/confirm-email#${token}\n\nIf you didn't ask for this, ignore this email and nothing changes.`,
          },
      fetchImpl,
    ),
  ];
  // Tell the old address too, so a change nobody asked for doesn't go unnoticed.
  if (member.email && !reconfirm)
    emails.push(
      sendEmail(
        env,
        look
          ? emailChangingMail(env, {
              to: member.email,
              name: member.name,
              address,
              clubId: member.club_id,
              inAClub: Boolean(member.club_id) && member.club_id !== NO_CLUB,
            })
          : {
              to: member.email,
              subject: `Your email for ${club.name} is changing`,
              text: `Hi ${member.name},\n\nSomeone signed in as you asked to change your email for ${club.name} to ${address}. It changes once that address is confirmed.\n\nIf this wasn't you, sign in at ${appUrl}, sign out your other devices from your profile, and tell your organizer.`,
            },
        fetchImpl,
      ),
    );
  const send = Promise.all(emails).catch((e) => console.error('Could not send the email confirmation:', e.message));
  if (waitUntil) waitUntil(send);
  else await send;
  return address;
}

async function requireMember(db, request, now) {
  const me = await currentMember(db, request, now);
  if (!me) throw new HttpError(401, 'Please sign in');
  return me;
}

/** Constant-time comparison for the recovery token. */
async function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** Handles the account routes, or returns null when the path isn't one of them. */
export async function handleAccount(request, db, ctx) {
  const { json, env = {}, now: clock = Date.now, fetchImpl = fetch, waitUntil } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const now = clock();

  const unsubscribe = await handleUnsubscribe(request, db, { json });
  if (unsubscribe) return unsubscribe;

  if (path === '/api/me' && method === 'DELETE') {
    const me = await requireMember(db, request, now);
    const body = await readJson(request);
    await hit(db, [{ key: `account-delete:${me.reader_id || me.id}`, max: 5, windowMs: HOUR }], now);
    // Every club the account is in, after the checks in account-delete.js; nothing changes on a 403 or 409.
    const done = await requestDeletion(db, me, body, { env, now });
    return json(done.body, done.status, done.status === 200 ? { 'set-cookie': clearedCookie(request) } : {});
  }

  // The dry run for the delete screen (Juno's step 2): this person's own counts and memberships, nothing written.
  if (path === '/api/me/delete-preview' && method === 'GET') {
    const me = await requireMember(db, request, now);
    const preview = await deletionPreview(db, me);
    return json({ ...preview, graceDays: graceDays(env), confirmed: await recentlyConfirmed(db, me, now) }, 200, {
      'cache-control': 'private, no-store',
    });
  }

  // "Confirm it's you" with a password (Juno's step 3): this session counts as fresh for 10 minutes.
  if (path === '/api/me/reauth' && method === 'POST') {
    const me = await requireMember(db, request, now);
    await hit(db, [{ key: `reauth:${me.reader_id || me.id}`, max: 10, windowMs: HOUR }], now);
    const body = await readJson(request);
    await reauthWithPassword(db, me, body.password, now);
    return json({ ok: true, until: now + REAUTH_WINDOW });
  }

  // The "Your account is back" banner was seen: it shows once, on the session whose sign-in cancelled a deletion.
  if (path === '/api/me/restored' && method === 'DELETE') {
    const me = await requireMember(db, request, now);
    await db.run('UPDATE sessions SET restored = NULL WHERE member_id = ? AND substr(token_hash, 1, 16) = ?', [
      me.id,
      me.session_id,
    ]);
    return json({ ok: true });
  }

  if (path === '/api/me/sessions' && method === 'GET') {
    const me = await requireMember(db, request, now);
    return json({ sessions: await listSessions(db, me, now) });
  }

  if (path === '/api/me/sessions/sign-out-others' && method === 'POST') {
    const me = await requireMember(db, request, now);
    return json({ ended: await endOtherSessions(db, me) });
  }

  const session = path.match(/^\/api\/me\/sessions\/([0-9a-f]{16})$/);
  if (session && method === 'DELETE') {
    const me = await requireMember(db, request, now);
    if (session[1] === me.session_id) throw new HttpError(400, 'To sign out of this device, use Sign out');
    if (!(await endSessionById(db, me.id, session[1]))) throw new HttpError(404, 'That device is already signed out');
    return json({ ok: true });
  }

  if (path === '/api/me/login-code' && method === 'POST') {
    const me = await requireMember(db, request, now);
    await hit(db, [{ key: `login-code:${me.id}`, max: 10, windowMs: HOUR }], now);
    return json({ code: await createLoginCode(db, me.id, now), expiresAt: now + 10 * MINUTE }, 201);
  }

  if (path === '/api/me/email' && method === 'POST') {
    const me = await requireMember(db, request, now);
    const body = await readJson(request);
    const pending = await changeEmail(db, me, body.email, { env, now, origin: url.origin, fetchImpl, waitUntil });
    const updated = await db.first('SELECT email FROM members WHERE id = ?', [me.id]);
    return json({ email: updated.email, pendingEmail: pending });
  }

  if (path === '/api/me/email/pending' && method === 'DELETE') {
    const me = await requireMember(db, request, now);
    await db.run('DELETE FROM email_changes WHERE member_id = ?', [me.id]);
    return json({ ok: true });
  }

  if (path === '/api/email/confirm' && method === 'POST') {
    const body = await readJson(request);
    await hit(db, [{ key: `email-confirm:ip:${clientIp(request)}`, max: 20, windowMs: HOUR }], now);
    const token = typeof body.token === 'string' ? body.token : '';
    const hash = await sha256(token);
    const change = token && (await db.first('SELECT * FROM email_changes WHERE token_hash = ?', [hash]));
    if (!change || change.expires_at <= now)
      throw new HttpError(400, 'This link has expired or was already used. Change your email again from your profile.');
    const member = await db.first('SELECT * FROM members WHERE id = ?', [change.member_id]);
    if (!member) throw new HttpError(400, 'This link has expired or was already used.');
    // A proven account moving to a new address: only that account's own browser can finish the move,
    // so a stranger can't change their email to someone else's and have them confirm it (SP-08). The
    // link keeps working once they sign in.
    const here = await currentMember(db, request, now);
    if (!member.email_unconfirmed && here?.id !== member.id)
      throw new HttpError(401, 'Sign in to the account this email is for, and we’ll finish confirming it.');
    await db.run('DELETE FROM email_changes WHERE member_id = ?', [change.member_id]);
    if (await emailTaken(db, member, change.email)) throw new HttpError(409, 'Someone in the club already uses that email');
    // An account nobody has proven yet (they joined with this address): its owner takes it back,
    // ending the password and sessions whoever typed it set up, unless this browser is theirs (SP-08).
    if (member.email_unconfirmed) await claimAccounts(db, [member.id], request, now);
    await db.run('UPDATE members SET email = ?, email_unconfirmed = NULL WHERE id = ?', [change.email, member.id]);
    await confirmEmail(db, member.id, { request, now });
    return json({ email: change.email });
  }

  if (path === '/api/recover' && method === 'POST') {
    // For the person who runs this Stoa, when an organizer can't get back in and email isn't set up.
    const secret = env.RECOVERY_TOKEN || env.SETUP_TOKEN;
    if (!secret) throw new HttpError(404, 'Not found');
    await hit(db, [{ key: `recover:ip:${clientIp(request)}`, max: 5, windowMs: HOUR }], now);
    const body = await readJson(request);
    if (!(await sameSecret(body.recoveryToken, secret))) throw new HttpError(403, 'That recovery code is not right');
    const address = cleanEmail(body.email);
    const name = text(body.name, 'Name', { max: 60 });
    if (!address && !name) throw new ValidationError('Give the email or name of the member to sign in as');
    const matches = address
      ? await db.all(
          'SELECT m.id, m.name, c.name AS club FROM members m LEFT JOIN clubs c ON c.id = m.club_id WHERE m.email = ?',
          [address],
        )
      : await db.all(
          "SELECT m.id, m.name, c.name AS club FROM members m JOIN clubs c ON c.id = m.club_id WHERE m.name = ? COLLATE NOCASE AND m.role = 'organizer'",
          [name],
        );
    if (!matches.length) throw new HttpError(404, address ? 'No member has that email' : 'No organizer has that name');
    const links = [];
    for (const m of matches)
      links.push({
        name: m.name,
        club: m.club || 'No club yet',
        url: `${url.origin}/login#${await createLoginLink(db, m.id, now, HOUR)}`,
      });
    return json({ links }, 201);
  }

  return null;
}
