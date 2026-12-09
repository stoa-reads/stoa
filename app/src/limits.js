// Rate limits for the actions people could abuse: asking for sign-in emails (to flood someone's
// inbox), trying sign-in links and codes, joining with an invite link, and confirming new emails.
// Each attempt is a row in rate_limits under a hashed key, so addresses and IPs aren't stored as-is.

import { SESSION_IDLE, SESSION_LIFETIME, sha256 } from './auth.js';
import { HttpError } from './validate.js';

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** The visitor's address: Cloudflare's header, or the first proxy hop on the Node server. */
export function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
  );
}

/** Whole seconds until an attempt made at `oldest` leaves a `windowMs` window: at least 1, at most the window. */
export const retryAfterSeconds = (oldest, windowMs, now) =>
  Math.min(Math.ceil(windowMs / 1000), Math.max(1, Math.ceil(((Number(oldest) || now) + windowMs - now) / 1000)));

/**
 * Counts an attempt under each limit's key, or throws a 429 when any already had `max` attempts in its
 * last `windowMs`. All are checked before any is counted, so a refused attempt doesn't count.
 * @param {{ key: string, max: number, windowMs: number, message?: string }[]} limits
 */
export async function hit(db, limits, now) {
  for (const limit of limits) {
    const hashed = await sha256(`limit:${limit.key}`);
    const recent = await db.first('SELECT COUNT(*) AS n FROM rate_limits WHERE key = ? AND created_at > ?', [
      hashed,
      now - limit.windowMs,
    ]);
    if (recent.n >= limit.max) {
      const wait = limit.windowMs >= HOUR ? 'in an hour' : 'in a few minutes';
      const refused = new HttpError(429, limit.message || `Too many tries. Please try again ${wait}.`);
      // Seconds until the oldest attempt in the window ages out, for a Retry-After header where one is sent.
      const oldest = await db.first('SELECT MIN(created_at) AS t FROM rate_limits WHERE key = ? AND created_at > ?', [
        hashed,
        now - limit.windowMs,
      ]);
      refused.retryAfter = retryAfterSeconds(oldest?.t, limit.windowMs, now);
      throw refused;
    }
  }
  for (const limit of limits)
    await db.run('INSERT INTO rate_limits (key, created_at) VALUES (?, ?)', [await sha256(`limit:${limit.key}`), now]);
}

/** Clears out old attempts, expired sessions, sign-in links, Google/GitHub sign-ins and email confirmations. Run by the timer. */
export async function sweep(db, now) {
  await db.run('DELETE FROM rate_limits WHERE created_at < ?', [now - DAY]);
  await db.run('DELETE FROM login_links WHERE expires_at < ?', [now]);
  await db.run('DELETE FROM email_changes WHERE expires_at < ?', [now]);
  await db.run('DELETE FROM auth_states WHERE expires_at < ?', [now]);
  await db.run('DELETE FROM site_handoffs WHERE expires_at < ?', [now]);
  // Recommendation events (signals.js EVENT_DAYS) are kept 180 days.
  await db.run('DELETE FROM reader_events WHERE created_at < ?', [now - 180 * DAY]);
  await db.run('DELETE FROM sessions WHERE last_seen_at < ? OR created_at < ?', [now - SESSION_IDLE, now - SESSION_LIFETIME]);
}
