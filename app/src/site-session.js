// One sign-in across stoareads.app and stoareads.com (WS-25; Forge's R1-R9 in
// com-sprint-2/SECURITY-AUTH-forge.md). stoareads.com reaches this Worker only through a service binding
// to the SiteGateway entrypoint (src/main.js), which forwards a short allow-list (siteAllowed). There it
// gets its own first-party session for the same member: a second row in `sessions`, linked to the
// stoareads.app session that made it, so signing out on either side ends both.
//
//   .com   GET  /api/session/start?to=/book/x   sets stoa_handoff (a nonce, 5 min), 302 -> .app handoff
//   .app   GET  /api/session/handoff?state=&to=  needs an app session; stores the code's hash with the
//                                                nonce's hash, then 302 -> .com/session#code=<code>
//   .com   POST /api/session/claim {code}        same-origin from /session, so the Lax nonce comes along;
//                                                burns the code, checks the nonce, signs this browser in
//
// The code travels only in a fragment and a same-origin POST body: never a query, a log or a Referer.
// The nonce binds it to the browser that started (no login CSRF). `to` is checked at both ends and the
// stored one is used.

import {
  createSession,
  currentMember,
  EXPIRED,
  randomId,
  readCookie,
  sha256,
  sessionCookie,
  SESSION_COOKIE,
  SESSION_LIFETIME,
} from './auth.js';
import { clientIp, hit, HOUR } from './limits.js';
import { safePath } from '../public/safe-path.js';
import { siteUrl } from './signup.js';
import { HttpError, readJson } from './validate.js';

export const HANDOFF_COOKIE = 'stoa_handoff';
/** Not a secret and no identity: tells .com's pages to draw the signed-in header before /api/me answers. */
export const STATE_COOKIE = 'stoa_state';
export const HANDOFF_TTL = 60 * 1000;
const NONCE_TTL = 5 * 60; // seconds, for the cookie
const SECRET = /^[abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789]{32}$/; // randomId(32)
const PER_HOUR = 20;

// A request that came in through the SiteGateway entrypoint (stoareads.com), for this request only.
const fromSite = new WeakSet();
export const markFromSite = (request) => fromSite.add(request);
export const isFromSite = (request) => fromSite.has(request);

/** What stoareads.com may reach here (R3). Everything else under /api/ is a 404 there. */
export function siteAllowed(method, path) {
  if (path === '/api/session/start') return method === 'GET';
  if (path === '/api/session/claim') return method === 'POST';
  if (path === '/api/me') return method === 'GET';
  if (path === '/api/me/books') return method === 'GET' || method === 'POST';
  // PUT: Next up's drag-to-reorder in My books on stoareads.com (L4, the shared library module). Checked before the
  // id pattern below, which "order" would otherwise match.
  if (path === '/api/me/books/order') return method === 'PUT';
  // PUT: "Show as a list" / "Show as a shelf" in My Shelf's ⋯ on stoareads.com, kept on the account so the choice
  // follows the reader to every device. Only { mode: 'list' | 'shelf' }; checked before the id pattern, as order is.
  if (path === '/api/me/books/mode') return method === 'PUT';
  // PUT: the yearly reading goal on My Shelf (UX audit row 5): { year, target } only, the member's own.
  if (path === '/api/me/goal') return method === 'PUT';
  // GET: the For you rail in My books on stoareads.com, ranked by the engine only (foryou.js, no model). The old
  // /api/me/books/next, which sent a reader's titles to Claude, is gone (M0): no member data goes to any model.
  if (path === '/api/me/for-you') return method === 'GET';
  // PATCH: "I've read it" on stoareads.com moves a book already on a list to Read, and sets or clears its rating (WS-36).
  if (/^\/api\/me\/books\/[A-Za-z0-9]+$/.test(path)) return method === 'DELETE' || method === 'PATCH';
  // GET and PATCH: "Your taste" on stoareads.com reads and sets the reader's more/less subjects and ranking dials. The
  // answer through the binding is only { more, less, tune } (signals.js); reset, club sharing and signals stay app-only.
  if (path === '/api/me/taste') return method === 'GET' || method === 'PATCH';
  if (path === '/api/logout') return method === 'POST';
  // POST: the shared ask box on stoareads.com (Iris's ask-box.js), so a signed-in reader's typed ask counts against
  // their own account as well as their address (ask.js). It sends the model only the words and our list (M0).
  if (path === '/api/picks/ask') return method === 'POST';
  return false;
}

const secure = (request) => (request && new URL(request.url).protocol === 'https:' ? '; Secure' : '');
const handoffCookie = (nonce, request) =>
  `${HANDOFF_COOKIE}=${nonce}; Path=/api/session; HttpOnly; SameSite=Lax; Max-Age=${NONCE_TTL}${secure(request)}`;
const clearedHandoff = (request) =>
  `${HANDOFF_COOKIE}=; Path=/api/session; HttpOnly; SameSite=Lax; Max-Age=0; ${EXPIRED}${secure(request)}`;
export const stateCookie = (request) =>
  `${STATE_COOKIE}=in; Path=/; SameSite=Lax; Max-Age=${SESSION_LIFETIME / 1000}${secure(request)}`;
export const clearedState = (request) => `${STATE_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0; ${EXPIRED}${secure(request)}`;

/**
 * U13: on a club's own address (cltbb.com) the app shell keeps stoa_state in step with the session cookie, so the app
 * can skip /api/me when nobody is signed in, as it does on stoareads.com. A member who signed in before this has the
 * session and no hint yet: the next page they open sets it, so they are never drawn signed out. A hint left behind
 * after the session cookie went is cleared. The set-cookie to add, or null. A UI hint only, as on .com.
 */
export function stateHintFor(request) {
  const session = Boolean(readCookie(request, SESSION_COOKIE));
  const hint = readCookie(request, STATE_COOKIE);
  if (session && hint !== 'in') return stateCookie(request);
  if (!session && hint !== null) return clearedState(request);
  return null;
}
/**
 * Not a secret and no identity either: "this browser has signed in on stoareads.com before". With it, a .com
 * page that finds itself signed out tries one quiet hand-off (start with quiet=1), so a member who is signed
 * in on stoareads.app doesn't see "Sign in" on stoareads.com. Only an explicit sign-out on .com clears it.
 */
export const SEEN_COOKIE = 'stoa_seen';
export const seenCookie = (request) =>
  `${SEEN_COOKIE}=1; Path=/; SameSite=Lax; Max-Age=${SESSION_LIFETIME / 1000}${secure(request)}`;
export const clearedSeen = (request) => `${SEEN_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0; ${EXPIRED}${secure(request)}`;

/** Never cached, never sent on as a Referer (R5, R6). */
const PRIVATE = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' };

function respond(status, { location = null, cookies = [], body = null } = {}, json = false) {
  const headers = new Headers(PRIVATE);
  if (location) headers.set('location', location);
  for (const c of cookies) headers.append('set-cookie', c);
  if (json) headers.set('content-type', 'application/json; charset=utf-8');
  return new Response(json ? JSON.stringify(body) : null, { status, headers });
}

/** Equal strings, compared without stopping at the first difference. */
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Handles /api/session/*, or returns null when the path isn't one of them. */
export async function handleSiteSession(request, db, { env = {}, now: clock = Date.now }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (!path.startsWith('/api/session/')) return null;
  const method = request.method;
  const now = clock();
  const site = siteUrl(env);
  const viaSite = isFromSite(request);
  const ip = clientIp(request);

  // .com: start. Only through the binding (R2), and only a top-level GET.
  if (path === '/api/session/start' && method === 'GET' && viaSite) {
    const to = safePath(url.searchParams.get('to') || '') || '/';
    const isQuiet = url.searchParams.get('quiet') === '1';
    const quiet = isQuiet ? '&quiet=1' : '';
    if (isQuiet) {
      // Quiet tries have their own count, so they never use up a visitor's own Sign in taps (Forge, #217), and
      // over it the page just comes back as it was, signed out, never "Too many tries".
      try {
        await hit(db, [{ key: `site-start-quiet:ip:${ip}`, max: PER_HOUR, windowMs: HOUR }], now);
      } catch (e) {
        if (e instanceof HttpError && e.status === 429 && site) return respond(302, { location: `${site}${to}` });
        throw e;
      }
    } else await hit(db, [{ key: `site-start:ip:${ip}`, max: PER_HOUR, windowMs: HOUR }], now);
    const nonce = randomId(32);
    const app = (env.APP_URL || '').replace(/\/+$/, '');
    if (!app) throw new HttpError(404, 'Not found');
    return respond(302, {
      location: `${app}/api/session/handoff?state=${nonce}&to=${encodeURIComponent(to)}${quiet}`,
      cookies: [handoffCookie(nonce, request)],
    });
  }

  // .app: hand-off. Never through the binding, never on a club's own address (R8), only for a member
  // signed in here.
  if (path === '/api/session/handoff' && method === 'GET' && !viaSite && site && !env.HOME_CLUB) {
    const state = url.searchParams.get('state') || '';
    const to = safePath(url.searchParams.get('to') || '') || '/';
    if (!SECRET.test(state)) return respond(302, { location: `${site}/?signin=failed` });
    const me = await currentMember(db, request, now);
    // A quiet try from a .com page (site.js, on a browser that has signed in there before): not signed in
    // here either, so straight back to the page, still signed out, with no sign-in screen in the way.
    if (!me && url.searchParams.get('quiet') === '1') return respond(302, { location: `${site}${to}` });
    if (!me) {
      // Sign in here first. The app keeps /site-sign-in as the page to reopen (pendingPath) and, once
      // signed in by any way, sends the browser back to this hand-off with the same state and `to`.
      return respond(302, { location: `/site-sign-in?state=${state}&to=${encodeURIComponent(to)}` });
    }
    const code = randomId(32);
    await db.run(
      'INSERT INTO site_handoffs (code_hash, state_hash, member_id, parent, to_path, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      [await sha256(code), await sha256(state), me.id, await sha256(readCookie(request, SESSION_COOKIE)), to, now + HANDOFF_TTL],
    );
    return respond(302, { location: `${site}/session#code=${code}` });
  }

  // .com: claim. Same-origin JSON only, through the binding only.
  if (path === '/api/session/claim' && method === 'POST' && viaSite) {
    const origin = request.headers.get('origin');
    if (origin !== url.origin) throw new HttpError(403, 'Not allowed');
    await hit(db, [{ key: `site-claim:ip:${ip}`, max: PER_HOUR, windowMs: HOUR }], now);
    const failed = () =>
      respond(400, { cookies: [clearedHandoff(request)], body: { error: 'That sign-in didn’t work. Please try again.' } }, true);
    let body;
    try {
      body = await readJson(request);
    } catch {
      return failed();
    }
    const code = body?.code;
    if (typeof code !== 'string' || !SECRET.test(code)) return failed();
    const hash = await sha256(code);
    const row = await db.first('SELECT * FROM site_handoffs WHERE code_hash = ?', [hash]);
    if (!row) return failed();
    // Used once, whatever happens next.
    await db.run('DELETE FROM site_handoffs WHERE code_hash = ?', [hash]);
    const nonce = readCookie(request, HANDOFF_COOKIE);
    if (row.expires_at <= now || !nonce || !same(await sha256(nonce), row.state_hash)) return failed();
    // The app session that made the code must still be there: signed out since, nothing to share.
    const parent = await db.first('SELECT member_id, reauth_at FROM sessions WHERE token_hash = ?', [row.parent]);
    if (!parent || parent.member_id !== row.member_id) return failed();
    // A sign-in this browser already had on stoareads.com is replaced, not left behind (Forge, #199).
    const old = readCookie(request, SESSION_COOKIE);
    if (old) await db.run('DELETE FROM sessions WHERE token_hash = ? AND parent IS NOT NULL', [await sha256(old)]);
    const token = await createSession(db, row.member_id, now, request, { authedAt: parent.reauth_at ?? null });
    await db.run('UPDATE sessions SET parent = ? WHERE token_hash = ?', [row.parent, await sha256(token)]);
    return respond(
      200,
      {
        cookies: [sessionCookie(token, request), stateCookie(request), seenCookie(request), clearedHandoff(request)],
        body: { to: safePath(row.to_path) || '/' },
      },
      true,
    );
  }

  throw new HttpError(404, 'Not found');
}
