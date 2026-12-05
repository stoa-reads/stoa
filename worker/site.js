// The stoareads.com Worker.
// The site is still static files. This runs first only for /, /society, /api/*, /session and the per-day pages
// under /_home/* and /_society/* (wrangler.toml
// run_worker_first); every other request is served straight from ./site without it.
//
//   /         the UTC day's home from site/_home (Today's book turns over at midnight without a deploy).
//   /society  this week's edition from site/_society (it turns over each Monday, 00:00 UTC, without a deploy).
//
//   /api/*    a short allow-list goes to the app's SiteGateway entrypoint over a service binding
//             (env.APP), where stoareads.com gets its own first-party session for the same member.
//             The app checks the same list again. Anything else is a 404 here (R3).
//   /session  the static page that finishes a sign-in, sent with no-store, no-referrer, no-transform
//             (so Cloudflare injects no analytics beacon) and a CSP that runs only our own script.

import { RATE_SLOT, ratingsDue } from './rate-due.js';
import { SHELF3, markShelf3 } from './shelf3-flag.js';
import SUBJECT_RULES from './subject-rules.js';
import BOOK_RULES from './book-rules.js';
import { BROWSE_CSP } from './browse-csp.js';
import { browseFirst } from './browse-first.js';
import { JOIN_GONE, JOIN_TEMPLATE, fillJoin, joinCodeOf } from './join.js';
import { INVITE_GONE, INVITE_TEMPLATE, LANDING_DIR, fillInvite, inviteCodeOf } from './invite.js';
import { APP_CLUBS, CANARY_PATH, CLUB_NOT_FOUND_HEADER, ONE_SITE_HEADER, ONE_SITE_MARK, canaryAnswer, heldAnswer, inOneSite, logoutAnswer, scrubbedSignIn, pathClass, signedOutDoor, toApp, withMirror, signedOutCookies, SESSION_COOKIE } from './one-site.js';

/** What stoareads.com may reach on the app (R3). Kept in step with siteAllowed in stoareads-app. */
export function allowed(method, path) {
  if (path === '/api/session/start') return method === 'GET';
  if (path === '/api/session/claim') return method === 'POST';
  if (path === '/api/me') return method === 'GET';
  if (path === '/api/me/books') return method === 'GET' || method === 'POST';
  // My books on this site (SPEC-LIBRARY L4): Next up's order.
  if (path === '/api/me/books/order') return method === 'PUT';
  // My Shelf's "Show as a list" / "Show as a shelf", kept on the account (app #460). PUT only; checked before the id
  // pattern below, which "mode" would otherwise match.
  if (path === '/api/me/books/mode') return method === 'PUT';
  // My Shelf's yearly reading goal (UX audit row 5): { year, target }, the member's own, PUT only.
  if (path === '/api/me/goal') return method === 'PUT';
  // No member data to any model (M0): the app's Next read is gone, and nothing here may reach it. Refused before the
  // id pattern below, which "next" would otherwise match.
  if (path === '/api/me/books/next') return false;
  // For you (M0): the app's engine-ranked picks, read only. No model sees member data on the app's side either.
  if (path === '/api/me/for-you') return method === 'GET';
  // Your taste (M3): the reader's own subjects, dials and explore switch. GET is cut to those fields below (TASTE_FIELDS); the app's
  // reset, club sharing and its list of what it learned stay on the app.
  if (path === '/api/me/taste') return method === 'GET' || method === 'PATCH';
  // PATCH: "I've read it" moves a book already on a list to Read, and sets or clears its rating (WS-36).
  if (/^\/api\/me\/books\/[A-Za-z0-9]+$/.test(path)) return method === 'DELETE' || method === 'PATCH';
  if (path === '/api/logout') return method === 'POST';
  // The ask box on Discover (Atlas, 09:00 UTC Nov 12; Forge reviews): only the typed words, to the app's existing
  // endpoint (app #320), whose spend cap and limits hold; it needs the visitor's cf-connecting-ip, which goes along.
  if (path === '/api/picks/ask') return method === 'POST';
  return false;
}

const PRIVATE = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' };

/**
 * What Your taste on this site reads of the app's /api/me/taste: the subjects, dials and explore switch it sets,
 * nothing else. The
 * app's answer also holds the reader's opinions, dismissals and event counts; those never leave through this site.
 */
// moreGenres and lessGenres: the 19 genres (G4, app #342), which the app's .com allow-list takes too.
export const TASTE_FIELDS = ['more', 'less', 'moreGenres', 'lessGenres', 'tune', 'explore'];
export function tasteOnly(body) {
  const out = {};
  for (const k of TASTE_FIELDS) if (body && Object.hasOwn(body, k)) out[k] = body[k];
  return out;
}

export const SESSION_HEADERS = {
  'cache-control': 'private, no-store, no-transform',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-robots-tag': 'noindex',
};

/**
 * site/_headers' /* block. Cloudflare applies _headers only to assets it serves itself, not to a Response the Worker
 * builds, so the pages this Worker serves at / set them here (Forge on #292). test/site-worker.test.mjs keeps the two
 * the same, value for value.
 */
export const SITE_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; img-src 'self' data: https://covers.openlibrary.org https://archive.org https://*.us.archive.org https://books.google.com; font-src 'self'; connect-src 'self' https://stoareads.app https://cloudflareinsights.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

/**
 * /browse's headers when the Worker draws the page: SITE_HEADERS with the CSP that also runs /browse's three inline
 * head scripts by their hashes (worker/browse-csp.js, written by scripts/browse-inline.mjs with site/_headers' /browse
 * rule, Forge's condition 1).
 */
export const BROWSE_HEADERS = { ...SITE_HEADERS, 'content-security-policy': BROWSE_CSP };

/**
 * A speculative fetch (Cloudflare Speed Brain's Speculation-Rules on every page, or any browser prefetch or prerender)
 * must never start a sign-in or reach the account routes: GET /api/session/start sets state cookies and redirects, so
 * a cancelled tap would start a hand-off in the background and race the real one (Vera's live pass, Forge, Nov 9).
 * Chrome marks these with Sec-Purpose (or the older Purpose) containing "prefetch"; a 503 makes it drop the
 * speculation and fetch again, for real, on the click.
 */
export const speculative = (request) => /\bprefetch\b/i.test(`${request.headers.get('sec-purpose') || ''} ${request.headers.get('purpose') || ''}`);
const notSpeculated = () => new Response(null, { status: 503, headers: { ...PRIVATE } });

/**
 * In the mode, the app's default theme (/api/brand.css, no query) may keep its own public caching: only for GET or
 * HEAD, only when the app's answer says `public` in cache-control and sets no cookie (Forge, sprint-4/ONE-SITE-LAG.md).
 * A club's theme (?scope=club or any other query) and every other /api answer stay private, no-store.
 */
export function publicBrand(request, url, res) {
  if (url.pathname !== '/api/brand.css' || url.search !== '' || request.url.includes('?') || (request.method !== 'GET' && request.method !== 'HEAD')) return false;
  if ((res.status !== 200 && res.status !== 304) || res.headers.has('set-cookie')) return false;
  return /(?:^|,)\s*public\s*(?:,|$)/i.test(res.headers.get('cache-control') || '');
}

/**
 * A page of this site's own address, or null: one leading slash, no scheme, no host, no backslash, no control
 * character, at most 512 characters.
 */
export function sitePath(to) {
  if (typeof to !== 'string' || to.length > 512 || !to.startsWith('/') || to.startsWith('//')) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(to)) return null;
  return to;
}

/**
 * In the mode, the site's own Sign in links (/api/session/start?to=…, the two-site hand-off) go to the one sign-in
 * page here, /login?to=…, which brings the member back to the page they were on (Atlas, canary run 3). A quiet try
 * (session-state.js, quiet=1) has nothing to hand off in the mode, where the session is already this site's: it goes
 * straight back to the page, signed out. Without the mode this never runs: the app's hand-off answers, as before.
 */
export function oneSiteSignIn(url) {
  const to = sitePath(url.searchParams.get('to')) || '/';
  const quiet = url.searchParams.get('quiet') === '1';
  const location = quiet ? to : to === '/' ? '/login' : `/login?to=${encodeURIComponent(to)}`;
  return new Response(null, { status: 302, headers: { ...PRIVATE, location } });
}

/** The addresses that show the light sign-in page in the mode. */
export const LIGHT_SIGN_IN = new Set(['/login', '/start', '/sign-in']);

/**
 * Without the mode: the site's own sign-in hand-off, the one the header's Sign in uses, with only a safe ?to=; new=1
 * (Create free account) is the site's /start. Never the app's /login, which with no #token shows an expired-link page
 * (Vera, live after #465).
 */
export function offSignIn(url) {
  if (url.searchParams.get('new') === '1') return '/start';
  const to = sitePath(url.searchParams.get('to') ?? url.searchParams.get('next')) || '/';
  return `/api/session/start?to=${encodeURIComponent(to)}`;
}

/** The light page, from its built file, with the site's headers and its own two font hints for Early Hints. */
async function lightSignIn(env, url, request) {
  const page = await env.ASSETS.fetch(new Request(new URL('/sign-in', url), { headers: { accept: 'text/html' } }));
  if (!page.ok) return env.ASSETS.fetch(request);
  let html = await page.text();
  // Invite-only: the create form says so and points to Sign in (client.mjs), as the app would refuse it anyway.
  if (inviteOnlySite(env)) html = html.replace('<body>', '<body data-invite-only="1">');
  const headers = withSite(page.headers);
  // A sign-in page sends no Referer anywhere (Atlas, Nov 13).
  headers.set('referrer-policy', 'no-referrer');
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'public, max-age=0, must-revalidate');
  headers.delete('content-length');
  const hints = hintsFrom(html, { image: false });
  if (hints) headers.set('link', hints);
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}

/**
 * The light club invite page (SPEC-LIGHT-JOIN): /join/<code>, signed out in the mode. The club block is filled here
 * from the app's GET /api/invite/<code> (its name, member count and tagline, nothing else), so the page never moves;
 * a link that doesn't work gets the honest page with no form. Private and never cached: an invite names a club. Any
 * other answer from the app (or none) is null, and the app's own page answers, as before.
 */
async function lightJoin(env, url, request, code) {
  const ask = new Request(new URL(`/api/invite/${code}`, url), { method: 'GET', headers: { accept: 'application/json', cookie: request.headers.get('cookie') || '' } });
  const res = await env.APP.fetch(toApp(ask, true)).catch(() => null);
  if (!res || (res.status !== 200 && res.status !== 404)) return null;
  const invite = res.status === 200 ? await res.json().catch(() => null) : null;
  if (res.status === 200 && !invite?.club?.name) return null;
  const page = await env.ASSETS.fetch(new Request(new URL(invite ? JOIN_TEMPLATE : JOIN_GONE, url), { headers: { accept: 'text/html' } }));
  if (!page.ok) return null;
  const tpl = await page.text();
  const html = invite ? fillJoin(tpl, code, invite) : tpl;
  const headers = withSite(page.headers);
  for (const [k, v] of Object.entries(PRIVATE)) headers.set(k, v);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('x-robots-tag', 'noindex');
  headers.delete('content-length');
  headers.delete('etag');
  const hints = hintsFrom(html, { image: false });
  if (hints) headers.set('link', hints);
  return new Response(request.method === 'HEAD' ? null : html, { status: invite ? 200 : 404, headers });
}

/**
 * A member's invite (invite-only Stoa): /invite/<code>, signed out in the mode. Who sent it comes from the app's public
 * GET /api/stoa-invite/<code> (a name, nothing else); a link that no longer works gets the honest page with no form.
 * Private, never cached, never indexed. Any other answer from the app (or none) is null: the site's 404 answers.
 */
async function lightInvite(env, url, request, code) {
  const ask = new Request(new URL(`/api/stoa-invite/${code}`, url), { method: 'GET', headers: { accept: 'application/json' } });
  const res = await env.APP.fetch(toApp(ask, true)).catch(() => null);
  if (!res || (res.status !== 200 && res.status !== 404)) return null;
  const invite = res.status === 200 ? await res.json().catch(() => null) : null;
  if (res.status === 200 && !invite?.inviter?.name) return null;
  const page = await env.ASSETS.fetch(new Request(new URL(invite ? INVITE_TEMPLATE : INVITE_GONE, url), { headers: { accept: 'text/html' } }));
  if (!page.ok) return null;
  const tpl = await page.text();
  const html = invite ? fillInvite(tpl, code, invite) : tpl;
  const headers = withSite(page.headers);
  for (const [k, v] of Object.entries(PRIVATE)) headers.set(k, v);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('x-robots-tag', 'noindex');
  headers.set('referrer-policy', 'no-referrer');
  headers.delete('content-length');
  headers.delete('etag');
  const hints = hintsFrom(html, { image: false });
  if (hints) headers.set('link', hints);
  return new Response(request.method === 'HEAD' ? null : html, { status: invite ? 200 : 404, headers });
}

const notFound = () =>
  new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { ...PRIVATE, 'content-type': 'application/json; charset=utf-8' } });

const site = {
  async route(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    // My books is My Shelf (SPEC-MY-SHELF-AND-CLUBS §1): the old addresses 301 there for good, the query kept. A book on
    // the list keeps its id (/me/books/<id> to /me/shelf/<id>, the app's page for it); anything else under it goes to
    // the shelf itself. The location is always this site's own path, never anything the request named.
    // A bare /me (old app links and emails, until app #431) is My Shelf too (dead-ends walk, Nov 14).
    if (path === '/me') return moved(`/me/shelf${url.search}`, 301);
    if (path === '/me/books' || path.startsWith('/me/books/')) {
      const id = /^\/me\/books\/([A-Za-z0-9]+)$/.exec(path)?.[1];
      return moved(`/me/shelf${id ? `/${id}` : ''}${url.search}`, 301);
    }

    // /browse?q=…'s first screen, drawn here while BROWSE_SSR is "on" (browse-first.js); otherwise, and for anything it
    // doesn't draw, the static page exactly as before.
    // The fallback is the static page with /browse's six headers set here, in case _headers doesn't reach it through
    // the Worker (as / and /society do, Forge on #631); the asset's own Link, ETag and cache headers are kept.
    if (url.pathname === '/browse') {
      const drawn = await browseFirst(request, env, { headers: BROWSE_HEADERS });
      if (drawn) return drawn;
      const page = await env.ASSETS.fetch(request);
      return new Response(request.method === 'HEAD' ? null : page.body, { status: page.status, statusText: page.statusText, headers: withBrowse(page.headers) });
    }

    // Shelf v3 on My Shelf (SPEC-MY-SHELF-AND-CLUBS §2): only while SHELF3 is true, the page's slot is marked so the
    // browser draws the new shelf. Off (the default), the page is served exactly as before.
    if (SHELF3 && path === '/me/shelf' && (request.method === 'GET' || request.method === 'HEAD')) {
      return markShelf3(await env.ASSETS.fetch(request), request.method);
    }

    // One site (one-site.js): which owner the address has, and whether this request is in the mode. Off: never.
    const cls = pathClass(path);
    const one = cls !== null && inOneSite(request, env);

    // Nothing under /api/ or /session is fetched ahead of a tap: each is a sign-in step or a member's own data. In the
    // mode the same holds for every address that goes to the app (classes B to E).
    if ((path.startsWith('/api/') || path === '/session' || path.startsWith('/session/') || one) && speculative(request)) return notSpeculated();

    // The canary switch: only while ONE_SITE is "canary"; otherwise the site's 404, as before.
    if (path === CANARY_PATH) {
      const answer = canaryAnswer(request, env);
      if (answer) return answer;
      const r = await env.ASSETS.fetch(new Request(new URL('/404', url), { headers: { accept: 'text/html' } }));
      return new Response(request.method === 'HEAD' ? null : r.body, { status: 404, headers: withSite(r.headers) });
    }

    // Sign out, as a top-level POST from the page's own form (logoutAnswer). Any other method is the site's 404.
    if (path === '/logout' && request.method === 'POST') return logoutAnswer(request, env, inOneSite(request, env));

    // A sign-in form submitted natively, before its module ran (heldAnswer): back to the page, the body never read,
    // never to the app, in the mode or out of it.
    if (path === '/si/held' && request.method === 'POST') return heldAnswer(url);
    // A sign-in page's address with a password, email, code or token in it: the same page without them (scrubbedSignIn).
    if (LIGHT_SIGN_IN.has(path) && (request.method === 'GET' || request.method === 'HEAD')) {
      const scrubbed = scrubbedSignIn(url, path);
      if (scrubbed) return scrubbed;
      // R3-13 (Juno): /login/, /start/ and /sign-in/ are the same pages without the slash, for good, the query kept.
      if (url.pathname !== path) return moved(`${path}${url.search}`, 301);
    }

    if (path === '/session' || path.startsWith('/session/')) {
      const page = await env.ASSETS.fetch(new Request(new URL('/session', url), { headers: { accept: 'text/html' } }));
      const headers = new Headers(page.headers);
      for (const [k, v] of Object.entries(SESSION_HEADERS)) headers.set(k, v);
      headers.delete('etag');
      return new Response(page.body, { status: page.status, headers });
    }

    if (path === '/api/session/start' && one && (request.method === 'GET' || request.method === 'HEAD')) return oneSiteSignIn(url);

    // A member's invite link (invite-only Stoa). Signed out in the mode: who sent it and the sign-up form. Signed in,
    // there is nothing to accept: Home. Out of the mode, with INVITE_ONLY off, or when the app can't say, the site's 404.
    const inviteCode = (request.method === 'GET' || request.method === 'HEAD') && inviteOnlySite(env) ? inviteCodeOf(path) : null;
    if (inviteCode) {
      if (!signedOut(request)) return new Response(null, { status: 302, headers: { ...PRIVATE, location: '/' } });
      const page = env.APP && inOneSite(request, env) ? await lightInvite(env, url, request, inviteCode).catch(() => null) : null;
      if (page) return page;
    }

    // The light sign-in page (#464, SPEC-LIGHT-SIGN-IN; Forge reviews). In the mode, exactly /login and /start (and
    // /sign-in, where it lives) answer with it: the same bytes for everyone, its own public caching, its own font hints.
    // Every other shell page, /login/link included, stays on the shell. Without the mode its forms have no /api, so
    // /sign-in goes to the site's own sign-in hand-off (offSignIn).
    if (LIGHT_SIGN_IN.has(path) && (request.method === 'GET' || request.method === 'HEAD')) {
      if (inOneSite(request, env)) return lightSignIn(env, url, request);
      if (path === '/sign-in') return moved(offSignIn(url), 302, { 'cache-control': 'private, no-store' });
      // /start out of the mode is the static sign-up form: it sends no Referer either (Atlas), like the light page.
      if (path === '/start') {
        const res = await env.ASSETS.fetch(request);
        const headers = new Headers(res.headers);
        headers.set('referrer-policy', 'no-referrer');
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      }
    }

    if (path.startsWith('/api/') && one) {
      // In the mode the app gets the whole API and refuses by name what the site may not reach (its one-site.js), and
      // the taste trimming ends: the site is then the member's own app. Every answer stays private, no-store here.
      if (!env.APP) return notFound();
      const res = await env.APP.fetch(toApp(request, true));
      // The one exception (Forge, ONE-SITE-LAG.md): the default theme, GET or HEAD /api/brand.css with no query, keeps
      // the app's own public caching when the app says public and sets no cookie. Every other answer is private.
      if (publicBrand(request, url, res)) return res;
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(PRIVATE)) headers.set(k, v);
      // Tells the page it is in the mode, so the header can show Clubs (club pages are here only in the mode). Not a
      // secret and it grants nothing: the canary cookie or the flag already decide it.
      headers.set(ONE_SITE_MARK, '1');
      // A session cookie the app no longer knows (its /api/me answers 401) is cleared here, with the hints, so the
      // light sign-in and signedOutDoor see a signed-out visitor from the next request, not a dead cookie (Atlas).
      if (path === '/api/me' && res.status === 401 && /(?:^|;\s*)stoa_session=/.test(request.headers.get('cookie') || ''))
        for (const c of signedOutCookies(request)) headers.append('set-cookie', c);
      return new Response(res.body, { status: res.status, headers });
    }

    if (path.startsWith('/api/')) {
      if (!env.APP || !allowed(request.method, path)) return notFound();
      // The app sees the visitor's own request: its cookies for stoareads.com, its Origin and its address. A one-site
      // header a visitor sent never goes along (toApp).
      let out;
      if (path === '/api/me/taste' && request.method === 'PATCH') {
        // Your taste here sets subjects and dials only (Forge, #390): any other key is dropped before the app sees it.
        const sent = await request.json().catch(() => null);
        if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return new Response(null, { status: 400, headers: PRIVATE });
        const headers = new Headers(request.headers);
        headers.delete('content-length');
        headers.delete(ONE_SITE_HEADER);
        out = new Request(request, { body: JSON.stringify(tasteOnly(sent)), headers });
      } else out = toApp(request, false);
      const res = await env.APP.fetch(out);
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(PRIVATE)) headers.set(k, v);
      // Out of the mode no answer may say it is in (Forge, #472): the mark is only ever this Worker's.
      headers.delete(ONE_SITE_MARK);
      if (path === '/api/me/taste' && res.ok && (headers.get('content-type') || '').includes('application/json')) {
        // A body that isn't JSON is refused, not passed on whole.
        const body = await res.json().catch(() => null);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return new Response(null, { status: 502, headers: PRIVATE });
        headers.delete('content-length');
        headers.delete('etag');
        return new Response(JSON.stringify(tasteOnly(body)), { status: res.status, headers });
      }
      if (path === '/api/me/taste' && res.ok) return new Response(null, { status: 502, headers: PRIVATE });
      return new Response(res.body, { status: res.status, headers });
    }

    // Classes B to D: the app's pages, club pages and the app's files. In the mode the app answers, with its own
    // security headers, CSP and caching passed through (its shell is private, no-store); its 404 means the address is
    // the site's, so the site answers it. Without the mode, exactly what the static site answered before: its 404
    // page, and for club pages the 301 to stoareads.app (site/_redirects).
    if (cls === 'B' || cls === 'C' || cls === 'D') {
      // The shell's old /club (UX-01): in the mode the club pages live at /clubs, which the app answers; /club itself
      // is not the app's address here, so it goes to /clubs (signed out, the door below takes it from there). An address
      // that names a club, /club/<club id>/…, keeps it: /clubs/<club id>/…, so after sign-in the reader lands in that
      // club, not on /clubs (Vera, Atlas, Nov 13). The id is only ever the app's 10-letter shape; nothing else is echoed.
      if (one && env.APP && (path === '/club' || path === '/club/' || path.startsWith('/club/'))) {
        const named = /^\/club\/([A-Za-z0-9]{10})((?:\/[A-Za-z0-9._~-]+)*)\/?$/.exec(path);
        const to = named ? `/clubs/${named[1]}${named[2]}${url.search}` : '/clubs';
        return new Response(null, { status: 302, headers: { ...PRIVATE, location: to } });
      }
      // /explore/ with a slash is /explore (UX-AUDIT-2 R3-7): one address for the public clubs, signed in or out. The
      // query goes along; nothing else is echoed.
      if (one && env.APP && /^\/explore\/+$/.test(url.pathname)) {
        return new Response(null, { status: 301, headers: { ...PRIVATE, location: `/explore${url.search}` } });
      }
      // Signed out in the mode: the light sign-in, not the app's shell drawing its own (signedOutDoor).
      const door = one && env.APP ? signedOutDoor(request, path) : null;
      if (door) return new Response(null, { status: 302, headers: { ...PRIVATE, location: door } });
      // An invite, signed out: the light page with the club on it (lightJoin), else the app's own page below.
      const code = one && env.APP && (request.method === 'GET' || request.method === 'HEAD') && !new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=`).test(request.headers.get('cookie') || '') ? joinCodeOf(path) : null;
      if (code) {
        const page = await lightJoin(env, url, request, code).catch(() => null);
        if (page) return page;
      }
      if (one && env.APP) {
        // The mode fails soft (Forge on #449): a throw or a 5xx from the app is answered by the site, as a 404 is.
        const res = await env.APP.fetch(toApp(request, true)).catch(() => null);
        if (res && res.status !== 404 && res.status < 500) return res;
        // A club's own "Page not found" (UX-AUDIT-2 VA2): the app marks it, so it stays the app's 404 here, never the
        // move to stoareads.app below (which ended on stoareads.com's Home). The marker goes no further.
        if (res && res.status === 404 && cls === 'C' && res.headers.get(CLUB_NOT_FOUND_HEADER) === '1') {
          const headers = new Headers(res.headers);
          headers.delete(CLUB_NOT_FOUND_HEADER);
          return new Response(request.method === 'HEAD' ? null : res.body, { status: 404, headers });
        }
      }
      const page = await env.ASSETS.fetch(request);
      if (cls === 'C' && !(page.status >= 300 && page.status < 400)) return moved(APP_CLUBS, 302); // never a 301: browsers keep those, and the mode serves clubs here
      return new Response(request.method === 'HEAD' ? null : page.body, { status: page.status, statusText: page.statusText, headers: withSite(page.headers) });
    }

    // Today's book turns over at 00:00 UTC with no deploy (Atlas, WS-45/52): the build renders one home per
    // candidate (site/_home/NN.txt, the count in n.txt) and / serves the UTC day's, by the same day number as
    // spotlightIndex. Those files are never served on their own address.
    // The 404 carries the six headers too (Vera's Low on #292).
    if (path.startsWith('/_home') || path.startsWith('/_society') || path.startsWith(LANDING_DIR) || path.startsWith(INVITE_TEMPLATE) || path === JOIN_TEMPLATE || path.startsWith(`${JOIN_TEMPLATE}/`)) {
      const r = await env.ASSETS.fetch(new Request(new URL('/404', url), { headers: { accept: 'text/html' } }));
      return new Response(request.method === 'HEAD' ? null : r.body, { status: 404, headers: withSite(r.headers) });
    }
    // The header's "Today's book": the UTC day's book, the one / leads with. 302 and a short cache,
    // as it turns over at midnight; any failure goes to / (Home shows it too).
    if ((path === '/today' || path === '/today/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const now = Date.now();
      const to = await todaysBook(env, url, now).catch(() => null);
      // Never kept past 00:00 UTC, when the pick turns over (Juno): at most 5 minutes, and never across midnight.
      const left = Math.floor((86400000 - (now % 86400000)) / 1000);
      return moved(to || '/', 302, { 'cache-control': `public, max-age=${Math.max(0, Math.min(300, left - 1))}` });
    }
    // Discover's Today's book tile fans the UTC day's book (Juno): the static page carries day 0's between <!--tf-->
    // marks and this swaps in the day's from _home/dfan.json, the same list and day number as /today. Any failure
    // serves the static page as it is.
    if (path === '/discover' && (request.method === 'GET' || request.method === 'HEAD')) {
      // A fresh request, URL and accept only (Forge): a browser's If-None-Match for yesterday's page must not get the
      // static page's 304, which would keep day 0's fan.
      const page = await env.ASSETS.fetch(new Request(url, { method: 'GET', headers: { accept: 'text/html' } }));
      if (!page.ok || !(page.headers.get('content-type') || '').includes('text/html')) return page;
      const text = await page.text();
      const html = await todaysDiscover(env, url, text, Date.now()).catch(() => null);
      const headers = withSite(page.headers);
      headers.delete('content-length');
      if (html) {
        headers.set('cache-control', 'public, max-age=0, must-revalidate');
        headers.delete('etag');
      }
      return new Response(request.method === 'HEAD' ? null : html ?? text, { status: 200, headers });
    }
    // Invite-only: a signed-out visit to / gets the landing page (scripts/landing.mjs), the UTC day's, so
    // it names the same Today's book as Home. Signed in, or with INVITE_ONLY off, Home as before.
    if (path === '/' && (request.method === 'GET' || request.method === 'HEAD') && inviteOnlySite(env) && signedOut(request)) {
      const page = await todaysLanding(env, url, Date.now()).catch(() => null);
      if (page) return request.method === 'HEAD' ? new Response(null, { status: 200, headers: page.headers }) : page;
    }
    if ((path === '/' || path === '/society') && (request.method === 'GET' || request.method === 'HEAD')) {
      // Any failure reading the per-day pages falls back to the static page, never a 500 (Forge on #292).
      const day = await (path === '/' ? todaysHome(env, url, Date.now(), request) : thisWeeksSociety(env, url, Date.now(), request)).catch(() => null);
      if (day) return request.method === 'HEAD' ? new Response(null, { status: 200, headers: day.headers }) : day;
      // The fallback is the static page, with the same six headers in case _headers doesn't reach it through here.
      const page = await env.ASSETS.fetch(request);
      return new Response(request.method === 'HEAD' ? null : page.body, { status: page.status, statusText: page.statusText, headers: withSite(page.headers) });
    }

    // Genres v2 (Vera on #438): a genre's paging and filter pages follow its picks, so a /subject address that was a
    // page can stop being one (history's page 5, business's filters). A missing one goes to the nearest page above it
    // that exists, never a 404. 302, not 301: the page can come back when a genre grows.
    // The Worker runs first here, so it does what _headers and _redirects would (Forge on #438): this build's /subject
    // rules first, then the page with the site's headers and the /subject font preloads.
    if (path.startsWith('/subject/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const rule = subjectRule(path);
      if (rule) return moved(rule[0], rule[1]);
      const page = await env.ASSETS.fetch(request);
      if (page.status !== 404) return subjectPage(page, request);
      const to = await nearestSubjectPage(env, url, path).catch(() => null);
      if (to) return moved(to, 302, { 'cache-control': 'public, max-age=300' });
      return subjectPage(page, request);
    }

    // Catalog pages (Forge, 20:18 UTC Nov 22): the /book/<id> redirects left site/_redirects for worker/book-rules.js,
    // past Cloudflare's 2,000 static rules. The page first, with what site/_headers gives /book/*; only a missing one
    // looks up its address (with or without the trailing slash), and an address with no rule gets the site's 404.
    if (path.startsWith('/book/') && (request.method === 'GET' || request.method === 'HEAD')) {
      // Every /book redirect is public (BOOK_MOVED), so the one-site cookie never rides on it and makes it private.
      const page = await env.ASSETS.fetch(request);
      if (page.status >= 300 && page.status < 400) {
        // An old address with a trailing slash goes to its rule in one hop, not through the assets' slash redirect
        // first; only when the address without the slash has no page, so a rule still never shadows one.
        const slashed = url.pathname.endsWith('/') ? bookRule(path) : null;
        if (slashed && (await env.ASSETS.fetch(new Request(new URL(path, url), { method: 'HEAD' }))).status === 404) return moved(slashed[0], slashed[1], BOOK_MOVED);
        return bookPage(page, request, BOOK_MOVED);
      }
      if (page.status !== 404) return bookPage(page, request);
      const rule = bookRule(path);
      if (rule) return moved(rule[0], rule[1], BOOK_MOVED);
      return bookPage(page, request);
    }

    return env.ASSETS.fetch(request);
  },
};

export default {
  async fetch(request, env) {
    return withMirror(request, env, await site.route(request, env));
  },
};

/** The UTC day's home: candidate (days since 1970-01-01, UTC) mod n, as spotlightIndex picks. Null when there are none. */
export async function todaysHome(env, url, now = Date.now(), request = null) {
  const count = await env.ASSETS.fetch(new Request(new URL('/_home/n.txt', url)));
  const n = count.ok ? parseInt(await count.text(), 10) : 0;
  if (!(n > 0)) return null;
  const i = Math.floor(now / 86400000) % n;
  const signedIn = !!request && request.method === 'GET' && /(?:^|;\s*)stoa_state=in(?:;|$)/.test(request.headers.get('cookie') || '');
  const due = signedIn ? await ratingsDue(env, url, request) : false;
  return dayPage(env, url, `/_home/${String(i).padStart(2, '0')}.txt`, { signedIn, due });
}

/** Whether stoareads.com is invite-only (INVITE_ONLY "on", with the app's own switch): the landing page and invite-only sign-up. */
export const inviteOnlySite = (env = {}) => typeof env.INVITE_ONLY === 'string' && env.INVITE_ONLY.trim().toLowerCase() === 'on';

/** No session cookie and no signed-in hint: a signed-out visitor. Only presence is read, never a value. */
export const signedOut = (request) => !/(?:^|;\s*)stoa_(?:session=[^;]|state=in(?:;|$))/.test(request.headers.get('cookie') || '');

/** The UTC day's landing page (site/_welcome/NN.txt, by the same day number as todaysHome), or null. */
export async function todaysLanding(env, url, now = Date.now()) {
  const count = await env.ASSETS.fetch(new Request(new URL(`${LANDING_DIR}/n.txt`, url)));
  const n = count.ok ? parseInt(await count.text(), 10) : 0;
  if (!(n > 0)) return null;
  const page = await dayPage(env, url, `${LANDING_DIR}/${String(Math.floor(now / 86400000) % n).padStart(2, '0')}.txt`);
  // The same address serves a member their own Home: the landing may be revalidated, never handed to a member.
  page?.headers.append('vary', 'Cookie');
  return page;
}

/** Discover with the UTC day's Today's book fan (site/_home/dfan.json, one fan a candidate); null when it can't. */
export async function todaysDiscover(env, url, html, now = Date.now()) {
  const at = html.indexOf('<!--tf-->');
  const end = html.indexOf('<!--/tf-->', at);
  if (at < 0 || end < 0) return null;
  const res = await env.ASSETS.fetch(new Request(new URL('/_home/dfan.json', url)));
  if (!res.ok) return null;
  const fans = await res.json();
  if (!Array.isArray(fans) || !fans.length) return null;
  const fan = fans[Math.floor(now / 86400000) % fans.length];
  return typeof fan === 'string' ? `${html.slice(0, at + 9)}${fan}${html.slice(end)}` : null;
}

/** The UTC day's book's path (site/_home/today.txt, one line a candidate, the same day number as todaysHome). */
export async function todaysBook(env, url, now = Date.now()) {
  const res = await env.ASSETS.fetch(new Request(new URL('/_home/today.txt', url)));
  if (!res.ok) return null;
  const lines = (await res.text()).split('\n').filter(Boolean);
  if (!lines.length) return null;
  const path = lines[Math.floor(now / 86400000) % lines.length];
  return /^\/book\/[a-z0-9-]+\/?$/.test(path) ? path : null;
}

/**
 * This week's Society edition: the last whose week (YYYY-MM-DD, UTC) has started, else the first, as releasedEditions.
 * Everyone gets the preview (two picks and the join panel). A signed-in member gets the whole edition (R3-49): the app's
 * members-only GET /api/society answers for their session, checked here on the server, and only a 200 opens it. That
 * page is theirs alone: private, no-store, varied on the cookie, so no cache keeps it or hands it to anyone else.
 */
export async function thisWeeksSociety(env, url, now = Date.now(), request = null) {
  const list = await env.ASSETS.fetch(new Request(new URL('/_society/weeks.txt', url)));
  const weeks = list.ok ? (await list.text()).split('\n').filter((w) => /^\d{4}-\d\d-\d\d$/.test(w)) : [];
  if (!weeks.length) return null;
  const today = new Date(now).toISOString().slice(0, 10);
  const week = weeks.filter((w) => w <= today).at(-1) || weeks[0];
  const signedIn = !!request && request.method === 'GET' && /(?:^|;\s*)stoa_(?:state=in|session=)/.test(request.headers.get('cookie') || '');
  if (signedIn && (await societyMember(env, url, request))) {
    const whole = await dayPage(env, url, `/_society/m-${week}.txt`, { signedIn: true });
    if (whole) return whole;
  }
  const page = await dayPage(env, url, `/_society/${week}.txt`, { signedIn });
  if (!signedIn) page?.headers.append('vary', 'Cookie'); // the same address serves members their own page
  return page;
}

const SOCIETY_WAIT = 1500; // not exported: workerd takes only functions and objects from the main module
/** Whether the app says this session is a member's: its GET /api/society answers 200. Anything else, or no answer in time, is no. */
export async function societyMember(env, url, request, wait = SOCIETY_WAIT) {
  if (!env.APP) return false;
  let timer;
  const stop = new AbortController();
  try {
    const res = await Promise.race([
      env.APP.fetch(new Request(new URL('/api/society', url), { method: 'GET', headers: request.headers, signal: stop.signal })),
      new Promise((resolve) => (timer = setTimeout(() => resolve(null), wait))),
    ]);
    return res?.status === 200;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

/**
 * Early Hints: a page's own head hints, as a Link header, so Cloudflare can send them as
 * a 103 before the page. Only what the page itself declares: its preconnects, its first-cover image preload and its
 * font preloads, in that order, each once. Public and the same for every visitor (Forge: never per-member).
 */
export function hintsFrom(html, { image = true } = {}) {
  const head = String(html).slice(0, Math.max(0, String(html).indexOf('</head>')));
  const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null;
  const out = [];
  const add = (v) => !out.includes(v) && out.push(v);
  const tags = head.match(/<link\s[^>]*>/g) || [];
  for (const t of tags) if (attr(t, 'rel') === 'preconnect' && /^https:\/\/[a-z0-9.-]+$/.test(attr(t, 'href') || '')) add(`<${attr(t, 'href')}>; rel=preconnect`);
  for (const t of image ? tags : [])
    if (attr(t, 'rel') === 'preload' && attr(t, 'as') === 'image' && /^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-[SML]\.jpg(\?default=false)?$/.test(attr(t, 'href') || ''))
      add(`<${attr(t, 'href')}>; rel=preload; as=image; fetchpriority=high`);
  for (const t of tags)
    if (attr(t, 'rel') === 'preload' && attr(t, 'as') === 'font' && /^\/fonts\/[a-z0-9-]+\.woff2$/.test(attr(t, 'href') || ''))
      add(`<${attr(t, 'href')}>; rel=preload; as=font; type="font/woff2"; crossorigin`);
  return out.join(', ');
}

const withSite = (from) => {
  const headers = new Headers(from);
  for (const [k, v] of Object.entries(SITE_HEADERS)) headers.set(k, v);
  return headers;
};

/** withSite for /browse: the same six headers, with /browse's CSP (BROWSE_HEADERS). */
const withBrowse = (from) => {
  const headers = new Headers(from);
  for (const [k, v] of Object.entries(BROWSE_HEADERS)) headers.set(k, v);
  return headers;
};

async function dayPage(env, url, file, { signedIn = false, due = false } = {}) {
  const page = await env.ASSETS.fetch(new Request(new URL(file, url)));
  if (!page.ok) return null;
  const headers = withSite(page.headers);
  headers.set('content-type', 'text/html; charset=utf-8');
  // The page changes at midnight UTC, so no cache may keep it: revalidate every time, as static HTML is served.
  headers.set('cache-control', 'public, max-age=0, must-revalidate');
  headers.delete('etag');
  headers.delete('content-length');
  let html = await page.text();
  // A signed-in home is that member's own page: never kept by any cache (Forge, R5). The strip's slot is marked due
  // only for a member under five ratings, so its room is in the page from the first paint.
  if (signedIn) {
    headers.set('cache-control', 'private, no-store');
    headers.append('vary', 'Cookie');
  }
  if (due) html = html.replace(RATE_SLOT, RATE_SLOT.replace('></div>', ' data-due></div>'));
  // These pages turn over by date and Cloudflare keeps a page's hints per address, so a 103 sent after the rollover
  // could still name yesterday's cover: a wasted fetch racing the real LCP. Their cover preload stays in the HTML
  // only (Forge, after #352); a book's cover never changes by date, so hintsFrom keeps it by default.
  const link = hintsFrom(html, { image: false });
  if (link) headers.set('link', link);
  return new Response(html, { status: 200, headers });
}

/** The nearest page above a missing /subject address: drop its last part until a page answers (at most five tries). */
export async function nearestSubjectPage(env, url, path) {
  const parts = path.split('/');
  let tries = 0;
  for (let n = parts.length - 1; n >= 3 && tries < 5; n--) {
    const up = parts.slice(0, n).join('/');
    if (/\/(page|f)$/.test(up)) continue; // /page and /f are never pages themselves
    tries++;
    const r = await env.ASSETS.fetch(new Request(new URL(up, url), { method: 'HEAD' }));
    if (r.status < 400) return up;
  }
  return null;
}

/** site/_headers' Link for /subject pages: the /* block's preconnects, then the /subject/* block's font preloads. */
export const SUBJECT_HEADERS = {
  link: '<https://covers.openlibrary.org>; rel=preconnect, <https://archive.org>; rel=preconnect, </fonts/newsreader-latin-500-normal.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin, </fonts/public-sans-latin-400-normal.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin, </fonts/public-sans-latin-600-normal.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin',
};

/** site/_headers' Link for /book pages: the /* block's preconnects, then the /book/* block's font preloads. */
export const BOOK_HEADERS = {
  link: '<https://covers.openlibrary.org>; rel=preconnect, <https://archive.org>; rel=preconnect, </fonts/newsreader-latin-500-normal.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin, </fonts/public-sans-latin-400-normal.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin, </fonts/public-sans-latin-600-normal.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin',
};

/** The caching on every /book redirect: shared caches may keep it an hour (an address's rule can change with the catalog). */
export const BOOK_MOVED = { 'cache-control': 'public, max-age=3600' };

const bookPage = (page, request, extra = {}) => {
  const headers = withSite(page.headers);
  headers.set('link', BOOK_HEADERS.link);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(request.method === 'HEAD' ? null : page.body, { status: page.status, statusText: page.statusText, headers });
};

/** A /book/<id> address's rule from worker/book-rules.js, read with or without a trailing slash; null when it has none. */
export function bookRule(path, rules = BOOK_RULES) {
  const key = path.length > 6 && path.endsWith('/') ? path.slice(0, -1) : path;
  return Object.hasOwn(rules, key) ? rules[key] : null;
}

const subjectPage = (page, request) => {
  const headers = withSite(page.headers);
  headers.set('link', SUBJECT_HEADERS.link);
  return new Response(request.method === 'HEAD' ? null : page.body, { status: page.status, statusText: page.statusText, headers });
};

const moved = (to, status, extra = {}) => {
  const headers = withSite();
  headers.set('location', to);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(null, { status, headers });
};

/** A /subject rule from site/_redirects, as Cloudflare reads them: an exact rule first, then the first /* rule. */
export function subjectRule(path, rules = SUBJECT_RULES) {
  for (const [from, to, status] of rules) if (!from.endsWith('/*') && from === path) return [to, status];
  for (const [from, to, status] of rules) {
    if (!from.endsWith('/*')) continue;
    const base = from.slice(0, -2);
    if (path.startsWith(`${base}/`)) return [to.replace(':splat', path.slice(base.length + 1)), status];
  }
  return null;
}
