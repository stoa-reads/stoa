// One site, step 1, the .com half (sprint-4/ONE-SITE-PLAN.md; Forge reviews). stoareads.com becomes the one address:
// in the mode, the app's own pages, club pages, the app's files and the whole API reach the app over the service
// binding this Worker already has (env.APP, the app's SiteGateway). With ONE_SITE "off", the default, every address
// answers exactly as it did before this file.
//
//   ONE_SITE = off | canary | on   (wrangler.toml [vars]; any other value is off)
//
// canary: the mode applies only to a browser that carries stoa_one=1, which /_one?in=1 sets (and /_one?out=1 clears).
// The cookie is not a secret and grants nothing: it only chooses the routing, and the app still checks every request
// against the session. on: the mode for everyone.
//
// The path rule (every address has one owner):
//   A  the site's own pages: everything not below. Never forwarded.
//   B  the app's own pages (sign-in, settings, welcome, profiles…): the app's shell. The app's own 404 decides which
//      addresses are real pages (stoareads-app public/routes.js oneSitePage); a 404 falls back to the site.
//   C  club pages, /clubs and /clubs/… (and the shell's /club): the app's shell. Without the mode they get a 302 to stoareads.app.
//   D  the app's files, /_app/…: from the app. Nothing else on the site lives under that prefix.
//   E  /api/…: the whole API in the mode (the app refuses by name what stoareads.com may not reach); the short
//      allow-list without it (site.js allowed()).
//
// The app learns the mode from x-stoa-one-site, which only this Worker can send: any copy a visitor sends is deleted
// before forwarding, in every mode. The visitor's own address (cf-connecting-ip), cookies, Origin and URL go along,
// so the app's rate limits, sessions and origin checks see the visitor, not this Worker.

export const ONE_SITE_HEADER = 'x-stoa-one-site';
export const CANARY_COOKIE = 'stoa_one';
/** The app's session cookie (stoareads-app src/auth.js). Only its presence is read here, never its value. */
export const SESSION_COOKIE = 'stoa_session';
/** On every /api answer in the mode, so the page knows it (site.js: Clubs in the header). Never read by the app. */
export const ONE_SITE_MARK = 'x-stoa-one';
/**
 * On the app's 404 for a club's own "Page not found" (UX-AUDIT-2 VA2, app #493): an address under /clubs/<id>/ that is
 * no club page. That page is the app's, so it is passed on as a 404; any other 404 from the app is the site's address.
 */
export const CLUB_NOT_FOUND_HEADER = 'x-stoa-club-not-found';
export const CANARY_PATH = '/_one';
export const ONE_OFF_COOKIE = 'stoa_one_off';
/** The readable mirror of stoa_one (session-state.js keeps .app links on this site while it is set). Grants nothing. */
export const ONE_ON_COOKIE = 'stoa_one_on';
/** "This browser has signed in on stoareads.com before" (stoareads-app site-session.js SEEN_COOKIE). Presence only. */
export const SEEN_COOKIE = 'stoa_seen';
/** The app's origin, for the canary's hop through its /_one. */
const APP_ORIGIN = 'https://stoareads.app';
/** Where club pages go without the mode: the same as site/_redirects' /clubs rules (catalog-redirects.mjs APP_CLUBS). */
export const APP_CLUBS = 'https://stoareads.app/';

/** The flag as this Worker reads it: 'off' unless it says canary or on. */
export function oneSiteFlag(env = {}) {
  const v = typeof env?.ONE_SITE === 'string' ? env.ONE_SITE.trim().toLowerCase() : '';
  return v === 'canary' || v === 'on' ? v : 'off';
}

/** Class B: the app's own pages, as the app lists them (ONE_SITE_PAGES). Exact under /me: /me/shelf is the site's. */
const APP_PAGES = [
  /^\/(login|signup|recover|reset-password|confirm-email|auth|help|save)$/,
  // The emailed sign-in link's landing, which the light sign-in page hands on to with its query and #token.
  /^\/login\/link$/,
  /^\/join(\/.*)?$/,
  /^\/unsubscribe(\/.+)?$/, // /unsubscribe#<token> from the new emails, and the old /unsubscribe/<token>
  /^\/settings(\/.*)?$/,
  /^\/welcome(\/.*)?$/,
  /^\/me\/(edit|import)$/,
  // A book on the member's list that isn't on Stoa's shelf (my-books.js bookHref): the app's page for it. Its old
  // address, /me/books/<id>, 301s here first (site.js).
  /^\/me\/shelf\/[A-Za-z0-9]+$/,
  /^\/@[^/]+$/,
  /^\/(save|read|finished)\/.+$/,
  /^\/explore(\/.*)?$/,
  // For you (the app's routes.js lists discover|for-you|society; only for-you is the app's, Forge on canary run 2).
  /^\/for-you$/,
];

/** The class of an address (trailing slashes ignored): 'B', 'C', 'D', 'E', or null for the site's own (A). */
export function pathClass(path) {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (p === '/api' || p.startsWith('/api/')) return 'E';
  if (p === '/_app' || p.startsWith('/_app/')) return 'D';
  // /club and /club/…: the app shell's own name for the club you're in (UX-01: Start the club lands there), the
  // same pages as /clubs.
  if (p === '/clubs' || p.startsWith('/clubs/') || p === '/club' || p.startsWith('/club/')) return 'C';
  if (APP_PAGES.some((re) => re.test(p))) return 'B';
  return null;
}

const cookie = (request, name) => {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
};

/**
 * The app's pages a signed-out visitor still opens in the mode: the steps of signing in or up that land from an email
 * or Google, unsubscribing, a club's invite (/join/<code>: the invitee sees the club first, Juno), and the public pages (Help, a reader's page, Explore's public clubs).
 */
const OPEN_SIGNED_OUT = [
  /^\/(login\/link|auth|confirm-email|recover|reset-password|help)$/,
  /^\/unsubscribe(\/.+)?$/, // /unsubscribe#<token> from the new emails, and the old /unsubscribe/<token>
  /^\/join(\/.*)?$/,
  /^\/@[^/]+$/,
  /^\/explore(\/.*)?$/,
];

/**
 * In the mode, where a signed-out visit to one of the app's pages (classes B and C) goes instead of the app's shell,
 * or null. That shell is heavy (its modules, then /api/me's 401) only to draw its own sign-in, so it goes to the light
 * one with the way back (Forge: a sign-in stalled here): /login?to=<the page>, or /start for /signup.
 * Only GET and HEAD with no session cookie; the pages above still open. /clubs/join is the signed-in "Join another
 * club", not an invite, so it takes the door too (Vera, 21:07 Nov 12). The page itself is sitePath-safe already
 * (the request's own path), and only its path and query go along.
 */
export function signedOutDoor(request, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const cls = pathClass(path);
  if (cls !== 'B' && cls !== 'C') return null;
  if (cookie(request, SESSION_COOKIE)) return null;
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (OPEN_SIGNED_OUT.some((re) => re.test(p))) return null;
  if (p === '/signup') return '/start';
  // /clubs alone, signed out, is the public clubs (UX-AUDIT-2 R3-7): its sign-in wall had no way on to a club, so
  // Clubs went to sign-in and back. Explore has Start a club and Join with an invite link. /clubs/<id>/… and
  // /clubs/new and /clubs/join still take the door, so the way back to a named club is kept.
  if (p === '/clubs') return '/explore';
  const u = new URL(request.url);
  // The way back, with its query re-encoded: the book page's "/save/<id>?from=/book/<id>" carries a bare "/" in its
  // query, which the sign-in's safePath (like the app's) refuses, so the reader landed on Home with the book unsaved
  // (first-five loop F1). Only "/" in the query is written as %2F (safePath decodes it back); the rest is untouched.
  const back = u.pathname + u.search.replace(/\//g, '%2F');
  // "Want to read" or "I've read it" from a browser that has never signed in here (no stoa_seen): most likely a new
  // reader, so the sign-up that says what it's for, with Sign in one tap away and ?to= kept either way (first-five
  // loop F1). A browser that has signed in before gets Sign in, as today.
  if (/^\/(save|finished)\/[a-z0-9-]{1,80}$/.test(p) && cookie(request, SEEN_COOKIE) === null)
    return `/start?to=${encodeURIComponent(back)}`;
  return `/login?to=${encodeURIComponent(back)}`;
}

/** Is this request in the mode? off: never. on: always. canary: only with stoa_one=1. */
export function inOneSite(request, env) {
  const flag = oneSiteFlag(env);
  if (flag === 'on') return true;
  return flag === 'canary' && cookie(request, CANARY_COOKIE) === '1';
}

/**
 * The cookies a sign-out on this site clears, each with the attributes it was set with (the app's auth.js
 * sessionCookie, site-session.js stateCookie and seenCookie, all Secure on https), so no browser keeps one because the
 * clearing line didn't match (Atlas, Vera: Safari kept a half sign-out). Max-Age=0 and an Expires in the past.
 */
const GONE = 'Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
export const signedOutCookies = (request) => {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return [
    `stoa_session=; Path=/; HttpOnly; SameSite=Lax; ${GONE}${secure}`,
    `stoa_state=; Path=/; SameSite=Lax; ${GONE}${secure}`,
    `stoa_seen=; Path=/; SameSite=Lax; ${GONE}${secure}`,
  ];
};

/**
 * POST /logout, a top-level navigation (Sign out's own form; no fetch, no keepalive). The app ends the session
 * server-side (its POST /api/logout, the visitor's own cookies), then every hint and the session cookie are cleared
 * here with their own attributes, and the browser lands on this site's home, with no-store. Never a navigation to
 * stoareads.app (Atlas; form-action 'self' would refuse it anyway, Forge and Vera): the app ends any paired session
 * itself, server-side, from the same call. Same-origin only (Origin or Sec-Fetch-Site); anything else is
 * a 403 that changes nothing. A failed app call still clears this browser: the member asked to be signed out here.
 */
export async function logoutAnswer(request, env, one) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  // Same-origin only. Sec-Fetch-Site decides when the browser sends it; only without it does Origin, and then an Origin of
  // "null" is no answer either way (Forge, app #367: the app's pages send no Referer, so their form POST carries
  // Origin: null, with Sec-Fetch-Site: same-origin).
  const foreign = site ? site !== 'same-origin' : Boolean(origin) && origin !== 'null' && origin !== url.origin;
  if (foreign) return new Response(null, { status: 403, headers: { 'cache-control': 'private, no-store' } });
  if (env.APP) {
    const sent = new Headers(request.headers);
    for (const h of ['content-type', 'content-length']) sent.delete(h);
    // Checked same-origin above: the app hears this site's own origin, never "null", which its check would refuse.
    if (origin === 'null') sent.set('origin', url.origin);
    const asked = new Request(new URL('/api/logout', url), { method: 'POST', headers: sent });
    await env.APP.fetch(toApp(asked, one)).catch(() => null);
  }
  const headers = new Headers({ 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' });
  for (const c of signedOutCookies(request)) headers.append('set-cookie', c);
  headers.set('location', '/');
  return new Response(null, { status: 303, headers });
}

/**
 * What a sign-in form may never leave in an address (Vera, Forge, Atlas, Nov 13): the fields of the light sign-in and
 * /start forms, and the app's one-time sign-in words. A native submit before the page's module ran used to GET
 * /login?email=…&password=….
 */
export const CREDENTIAL_PARAMS = ['password', 'email', 'code', 'token', 'name', 'website'];
const HELD = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' };

/**
 * POST /si/held, where every sign-in form posts if the browser ever submits it natively (a tap before the module wired
 * it). The body is never read and never goes to the app: a 303 back to the page, /start for the create forms
 * (?new=1, exactly), /login for the others. No cookie, nothing kept, nothing logged.
 */
export function heldAnswer(url) {
  return new Response(null, { status: 303, headers: { ...HELD, location: url.search === '?new=1' ? '/start' : '/login' } });
}

/**
 * A GET of a sign-in page whose address carries any CREDENTIAL_PARAMS: a 303 to the same path without them (the rest,
 * such as ?to= or ?new=1, kept as they were), no-store, no-referrer. Null when there is nothing to take out. The values
 * are never read beyond their names, echoed or logged.
 */
export function scrubbedSignIn(url, path = url.pathname) {
  const q = new URLSearchParams(url.search);
  if (!CREDENTIAL_PARAMS.some((k) => q.has(k))) return null;
  for (const k of CREDENTIAL_PARAMS) q.delete(k);
  const rest = q.toString();
  return new Response(null, { status: 303, headers: { ...HELD, location: `${path}${rest ? `?${rest}` : ''}` } });
}

/**
 * The mirror kept in step with stoa_one on every answer the Worker gives. Browsers already in the canary before the
 * mirror existed (Vera, #482): a request that carries stoa_one=1 but no stoa_one_on gets the mirror set on whatever this site answers, with the same attributes and week as /_one?in=1 sets
 * it, so the page keeps the app's links here from the next load without a fresh /_one?in=1. Only while this browser
 * is in the mode (inOneSite: the canary's stoa_one, or the flag "on"), never on /_one itself (which sets or clears it), and never twice: once set, the request carries it.
 */
export function withMirror(request, env, res) {
  if (!res || new URL(request.url).pathname === CANARY_PATH) return res;
  // In the mode by either road (inOneSite): the canary's stoa_one, or the flag "on" for everyone (Forge: testing the
  // canary alone would clear every mirror once the flag is on, and the page's link rewrite would stop).
  const inMode = inOneSite(request, env);
  const mirror = cookie(request, ONE_ON_COOKIE);
  // Set: in the mode without the mirror. Cleared: a mirror that outlived stoa_one or the mode (Forge), which would
  // otherwise send Save and I've read it to paths this site 404s without the mode. Otherwise nothing.
  const set = inMode && mirror === null ? `${ONE_ON_COOKIE}=1; Path=/; Max-Age=604800; Secure; SameSite=Lax`
    : !inMode && mirror !== null ? `${ONE_ON_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Lax` : null;
  if (!set) return res;
  // A shared-cacheable answer (the light sign-in page, the app's default /api/brand.css) stays exactly as it is: a cookie
  // never rides on it and its caching is never changed. A signed-in page's /api/me, or any other answer that isn't
  // public, carries it.
  const cc0 = res.headers.get('cache-control') || '';
  if (/\bpublic\b/.test(cc0)) return res;
  const headers = new Headers(res.headers);
  headers.append('set-cookie', set);
  // Never into a shared cache: an answer that sets a cookie is this browser's own.
  if (!/\b(private|no-store)\b/.test(cc0)) headers.set('cache-control', 'private, no-store');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * The request the app sees: the visitor's own (URL, method, body, cookies, Origin, cf-connecting-ip), with any
 * x-stoa-one-site a visitor sent removed, and ours set only in the mode.
 */
export function toApp(request, one) {
  const headers = new Headers(request.headers);
  headers.delete(ONE_SITE_HEADER);
  if (one) headers.set(ONE_SITE_HEADER, '1');
  return new Request(request, { headers });
}

/**
 * /_one?in=1 puts this browser in the canary, /_one?out=1 takes it out; either way it lands on the home. Only while
 * the flag is canary: otherwise the address is a plain 404 (null here). The cookie is host-only, Secure, HttpOnly and
 * Lax, and lasts a week.
 */
export function canaryAnswer(request, env) {
  if (oneSiteFlag(env) !== 'canary' || (request.method !== 'GET' && request.method !== 'HEAD')) return null;
  const url = new URL(request.url);
  const q = url.searchParams;
  const set = q.get('in') === '1' ? `${CANARY_COOKIE}=1; Path=/; Max-Age=604800` : q.get('out') === '1' ? `${CANARY_COOKIE}=; Path=/; Max-Age=0` : null;
  if (!set) return null;
  // On stoareads.com the answer then hops through the app's own /_one (app #360), which sets or clears the app's
  // host-only stoa_one and answers with a fixed 302 to https://stoareads.com/: so a link that still reaches
  // stoareads.app comes straight back here. Never with a back= or any address of ours: a fixed
  // URL each way. Anywhere else (previews, local) it lands on this site's home, as before.
  const hop = url.hostname === 'stoareads.com' ? `${APP_ORIGIN}/_one?${q.get('in') === '1' ? 'in' : 'out'}=1` : '/';
  const headers = new Headers({ location: hop, 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' });
  headers.append('set-cookie', `${set}; Secure; HttpOnly; SameSite=Lax`);
  // Leaving: the page's own note of the mode (localStorage stoa.one, from the last /api answer) would show Clubs for one
  // more load. This short, readable cookie tells session-state.js to drop it before the home draws. It says nothing else.
  if (q.get('in') !== '1') headers.append('set-cookie', `${ONE_OFF_COOKIE}=1; Path=/; Max-Age=60; Secure; SameSite=Lax`);
  // The readable mirror, set and cleared with stoa_one (Forge): the page reads it before it draws, signed in or out.
  headers.append('set-cookie', q.get('in') === '1' ? `${ONE_ON_COOKIE}=1; Path=/; Max-Age=604800; Secure; SameSite=Lax` : `${ONE_ON_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Lax`);
  return new Response(null, { status: 302, headers });
}
