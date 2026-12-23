// Stoa's JSON API: one web-standard Request -> Response handler, run by the Node server
// (server.js) and the Cloudflare Worker (src/worker.js). Routes are added milestone by milestone;
// see docs/PRODUCT_PLAN.md.

import { inviteOnly } from './invites.js';
import { SECURITY_HEADERS } from './security-headers.js';
import { DEFAULT_VENN_URL } from './venn.js';
import { emailEnabled } from './email.js';
import { handleClub } from './club.js';
import { clubGuard } from './club-guard.js';
import { handleAccount } from './account.js';
import { handleBooks } from './books.js';
import { handleRankings } from './rankings.js';
import { amazonSettings } from './amazon.js';
import { handleGatherings } from './gatherings.js';
import { handleTalk } from './talk.js';
import { handleRoom } from './room.js';
import { handleBrand } from './brand.js';
import { handleSignup, siteUrl } from './signup.js';
import { handleInvites } from './invites.js';
import { handlePostBooks } from './x-post-books.js';
import { handleXRead } from './x-read.js';
import { handleXAutopilot } from './x-autopilot.js';
import { xApiKeyPresent } from './x-api.js';
import { handleNewsletter } from './newsletter.js';
import { enabledProviders, handleOAuth } from './oauth.js';
import { SESSION_COOKIE, clearedCookie, readCookie, sha256 } from './auth.js';
import { handlePassword } from './password.js';
import { handleAccounts } from './accounts.js';
import { handleExplore } from './explore.js';
import { handleReading } from './reading.js';
import { devApiEnabled, handleDevApi } from './dev-api.js';
import { handleEmbed } from './embed.js';
import { handleCovers } from './covers.js';
import { handleCoverIsbn } from './cover-isbn.js';
import { handlePicks } from './picks.js';
import { handleCatalog } from './catalog.js';
import { handleClubCounts } from './club-counts-job.js';
import { handleAsk } from './ask.js';
import { handleInterpret } from './interpret.js';
import { handleSearchRerank } from './search-rerank.js';
import { handleMeaning } from './meaning.js';
import { handleQuestions } from './questions.js';
import { forYouEnabled, handleForYou } from './foryou.js';
import { handlePicker } from './picker.js';
import { handleRounds } from './rounds.js';
import { handleMyClubs } from './my-clubs.js';
import { handlePush, pushEnabled } from './push.js';
import { handleSms, smsEnabled } from './sms.js';
import { handleDeviceShelf } from './device-shelf.js';
import { handleSociety } from './society.js';
import { handleSignals } from './signals.js';
import { aiEnabled } from './ai.js';
import { jevKeyPresent } from './jev.js';
import { runDiagnostics } from './diagnostics.js';
import { ytKeyPresent } from './youtube.js';
import { lastRun } from './jobs.js';
import { lastKeyHealth } from './key-health.js';
import { isHosted } from './signup.js';
import { clubSiteFor, envForSite, openHomeClub } from './club-sites.js';
import { HttpError, ValidationError } from './validate.js';
import { clearedState, handleSiteSession, isFromSite, siteAllowed, STATE_COOKIE, stateCookie } from './site-session.js';
import { isOneSite, oneSiteAllowed, oneSiteOriginOk, oneSitePrivate } from './one-site.js';

export const VERSION = '0.1.0';

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...headers },
  });
}

export const error = (message, status = 400, code = null) => json({ error: message, ...(code ? { code } : {}) }, status);

/** Which optional features this server has switched on. Safe to show to anyone. */
export function config(env = {}) {
  return {
    name: 'Stoa',
    version: VERSION,
    venn: (env.VENN_URL || DEFAULT_VENN_URL).replace(/\/+$/, ''),
    email: emailEnabled(env),
    // Phone notifications (push.js): the server's public VAPID key, or false when they're off. Public by design.
    push: pushEnabled(env) ? env.VAPID_PUBLIC_KEY : false,
    sms: smsEnabled(env),
    // True when the person running this Stoa can sign organizers back in from /recover.
    recovery: Boolean(env.RECOVERY_TOKEN || env.SETUP_TOKEN),
    // True when book links carry an Amazon Associates tag, so the app can say so next to them.
    amazonAffiliate: Boolean(amazonSettings(env).tag),
    // The tag, for the links the app builds in the browser (Discover's "Search Amazon"). Public.
    amazonTag: amazonSettings(env).tag,
    // A private club shows signed-out visitors a members-only door instead of the Stoa welcome.
    private: env.PRIVATE === true || env.PRIVATE === 'true',
    // A few lines about a private club for its signed-out page, from the ABOUT variable. Public text.
    about: typeof env.ABOUT === 'string' && env.ABOUT.trim() ? env.ABOUT.trim().slice(0, 2000) : null,
    // A hosted Stoa (stoareads.app) hosts many clubs, started from this website.
    site: siteUrl(env),
    // Invite-only Stoa (src/invites.js): sign-up prompts say how to get in instead of offering an account.
    inviteOnly: Boolean(siteUrl(env)) && inviteOnly(env),
    // Sign in with Google or GitHub, for each one this Stoa has keys for.
    providers: enabledProviders(env),
    // Ask for a book (ask.js): on when this hosted Stoa has a Claude key. Never the key itself.
    ask: aiEnabled(env),
    // Discussion questions drafted for organizers (questions.js): on under the same rule.
    questions: aiEnabled(env),
    // For you (foryou.js): the picks ordered for you by rules, no model. On unless FOR_YOU says otherwise.
    // SPEC-SHELF-v3: the new shelf on My books, for everyone only when this says so. Off unless SHELF3 is "on".
    shelf3: env.SHELF3 === 'on',
    forYou: forYouEnabled(env),
    // Settings › Developer keys and the developer API (dev-api.js): on only when DEV_API is "on".
    devApi: devApiEnabled(env),
    // True when this hosted Stoa has the OpenRouter secret for Jev (jev.js). Presence only.
    jev: jevKeyPresent(env),
    // True when this hosted Stoa has the YouTube key (youtube.js), and the xAI key for the X pilot.
    // Presence only.
    yt: ytKeyPresent(env),
    xai: isHosted(env) && typeof env.XAI_API_KEY === 'string' && env.XAI_API_KEY.length > 0,
    // On a club's own address (club-sites.js): the one club it opens, and where the person's other
    // clubs are. Null on the Stoa's own address.
    home: env.HOME_CLUB ? { app: env.HOME_APP_URL ? env.HOME_APP_URL.replace(/\/+$/, '') : null } : null,
  };
}

/**
 * @param {Request} request
 * @param {{ run: Function, all: Function, first: Function, migrate: Function }} db
 * @param {{ env?: object, now?: () => number, fetchImpl?: typeof fetch, waitUntil?: (p: Promise) => void }} ctx
 */
export async function handleApi(request, db, ctx = {}) {
  const response = await withLapsedSession(await route(request, db, ctx), request, db);
  // One site: everything stoareads.com gets in that mode is the member's own, so never cached (one-site.js).
  if (isOneSite(request)) return oneSitePrivate(withSiteState(response, request));
  // A club's own address keeps the same hint, so its pages skip /api/me with no one signed in (U13).
  return ctx.env && (ctx.env.HOME_CLUB || clubSiteFor(ctx.env, request.url)) ? withSiteState(response, request) : response;
}

/**
 * A lapsed session (the owner's P1, 16:00 UTC Nov 15): a browser that still sends a session cookie the app no longer has
 * (the session ended on another device, was swept, or its member was erased) was drawn signed in for good. The page
 * shells read only whether the cookie is there (worker.js), so the header kept its Clubs menu, which then said "We
 * couldn't load your clubs", and My Shelf couldn't read its books. Now any 401 on a request whose session cookie names no
 * session clears that cookie and the site's stoa_state hint, so the next page draws signed out with Sign in. A 401 for
 * any other reason (a wrong password, say, while the session is fine) clears nothing: the extra read runs only on a 401
 * that carried a cookie.
 */
async function withLapsedSession(response, request, db) {
  if (response.status !== 401) return response;
  const token = readCookie(request, SESSION_COOKIE);
  // Only the hint is left (its session cookie went some other way): nothing to look up, the hint goes (P0, Nov 15).
  if (!token) {
    if (readCookie(request, STATE_COOKIE) === null) return response;
    const headers = new Headers(response.headers);
    headers.append('set-cookie', clearedState(request));
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  // Fails closed: a read that errors clears nothing, and the 401 goes on as it was.
  let live;
  try {
    live = await db.first('SELECT 1 AS ok FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ?', [
      await sha256(token),
    ]);
  } catch {
    return response;
  }
  if (live) return response;
  const headers = new Headers(response.headers);
  headers.append('set-cookie', clearedCookie(request));
  if (readCookie(request, STATE_COOKIE) !== null) headers.append('set-cookie', clearedState(request));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * One site, and a club's own address (U13): any answer that signs this browser in on stoareads.com (password, emailed link, code, Google, a new
 * account) also sets stoa_state=in, the site's own pages' "draw signed in" hint (site-session.js stateCookie), as the
 * old hand-off claim did. Canary run 2 (Vera, 11:07 UTC Nov 12) found the site's pages signed out without it. A UI
 * hint only: the session cookie is still what every route checks. Sign-out clears it (club.js).
 */
function withSiteState(response, request) {
  const cookies = response.headers.getSetCookie();
  const signsIn = cookies.some(
    (c) => c.startsWith(`${SESSION_COOKIE}=`) && !c.startsWith(`${SESSION_COOKIE}=;`) && !/Max-Age=0\b/.test(c),
  );
  if (!signsIn || cookies.some((c) => c.startsWith(`${STATE_COOKIE}=`))) return response;
  const headers = new Headers(response.headers);
  headers.append('set-cookie', stateCookie(request));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function route(request, db, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method;

  try {
    // A club's own address (cltbb.com on stoareads.app's Worker): that club's door and settings.
    const site = clubSiteFor(ctx.env, request.url);
    if (site) {
      ctx = { ...ctx, env: envForSite(ctx.env, site) };
      if (path !== '/api/health' && path !== '/api/config' && path !== '/api/diagnostics/ai')
        await openHomeClub(db, request, site.club);
    }
    // stoareads.com, through the SiteGateway binding: only its short list of routes (R3), never a club's
    // own address (R8).
    if (isFromSite(request)) {
      // One site (one-site.js): the whole API except the routes refused by name, and only from the site's own pages.
      const one = isOneSite(request);
      if (site || (one ? !oneSiteAllowed(path, method) : !siteAllowed(method, path))) return error('Not found', 404);
      if (one && !oneSiteOriginOk(request)) return error('Not allowed', 403);
    }
    // The developer API and its keys (dev-api.js): on Stoa's own address only, never a club's own. /api/v1 reads only a
    // Bearer key, never the cookie, and stoareads.com's binding can't reach it (one-site.js refuses it).
    if (path === '/api/v1' || path.startsWith('/api/v1/') || path === '/api/me/keys' || path.startsWith('/api/me/keys/')) {
      if (site || ctx.env?.HOME_CLUB) return error('Not found', 404);
      const dev = await handleDevApi(request, db, { ...ctx, json });
      if (dev) return dev;
    }
    // Embeds (embed.js): public data only, no key and no cookie, for any site to show. Stoa's own address only.
    if (path === '/api/embed' || path.startsWith('/api/embed/')) {
      if (site || ctx.env?.HOME_CLUB) return error('Not found', 404);
      const embed = await handleEmbed(request, db, { ...ctx, json });
      if (embed) return embed;
    }
    // The owner's newsletter job (newsletter.js): a GitHub identity token only, never the cookie. Stoa's own address only.
    if (path.startsWith('/api/newsletter/')) {
      if (site || ctx.env?.HOME_CLUB) return error('Not found', 404);
      const newsletter = await handleNewsletter(request, db, { ...ctx, json });
      if (newsletter) return newsletter;
    }
    // The page's club id, when it sends one, must be the session's open club (club-guard.js): before any route.
    const refused = await clubGuard(request, db, path);
    if (refused) return error(refused.message, refused.status, refused.code);
    const siteSession = await handleSiteSession(request, db, ctx);
    if (siteSession) return siteSession;
    if (path === '/api/health' && method === 'GET') {
      // For uptime monitors: 503 when the database can't answer, and when the timer (reminders,
      // clean-up) last ran, so a stuck one shows. Nothing private.
      try {
        await db.migrate();
        await db.first('SELECT 1 AS ok');
      } catch (e) {
        console.error('Health check: database unavailable:', e?.message || e);
        return json({ ok: false, version: VERSION, database: false }, 503);
      }
      const cron = await db.first("SELECT value FROM stoa_meta WHERE key = 'cron:last'").catch(() => null);
      return json({
        ok: true,
        version: VERSION,
        database: true,
        timerLastRanAt: cron ? Number(cron.value) : null,
        // The scheduled jobs' last runs (jobs.js): when and how they ended. No counts or contents.
        jobs: { youtube: await lastRun(db, 'youtube'), youtubeKey: await lastRun(db, 'youtube-key') },
        // The daily model-key check (key-health.js): each provider's status only, never a key or an amount.
        modelKeys: await lastKeyHealth(db),
        // Whether the Google Books key is set (cover-isbn.js): yes or no only, never any of its value.
        googleBooksKey: Boolean(ctx.env?.GOOGLE_BOOKS_API_KEY),
        // Whether the X API token is set (never its value), so a missing secret shows before a read fails.
        xApiKey: xApiKeyPresent(ctx.env || {}),
      });
    }
    if (path === '/api/config' && method === 'GET') return json(config(ctx.env));
    if (path === '/api/diagnostics/ai' && method === 'GET') {
      // A live check of each model provider, off unless AI_DIAGNOSTICS is "on" (diagnostics.js).
      const out = await runDiagnostics(ctx.env, {
        now: ctx.now ? ctx.now() : Date.now(),
        fetchImpl: ctx.fetchImpl,
        origin: url.origin,
      });
      if (!out) return error('Not found', 404);
      return json(out.body, out.status);
    }
    // Book covers are images, public like the books' titles on a public page; ids are random.
    const covers = await handleCovers(request, db, ctx);
    if (covers) return covers;
    // Google Books by exact ISBN-13, for the catalog's covers: public, read-only, cached, capped (cover-isbn.js).
    const coverIsbn = await handleCoverIsbn(request, db, ctx);
    if (coverIsbn) return coverIsbn;
    const signup = await handleSignup(request, db, { ...ctx, json });
    if (signup) return signup;
    const brand = await handleBrand(request, db, { ...ctx, json });
    if (brand) return brand;
    const oauth = await handleOAuth(request, db, { ...ctx, json });
    if (oauth) return oauth;
    const invites = await handleInvites(request, db, { ...ctx, json });
    if (invites) return invites;
    // One-off read of x-post-books leads, behind a bearer token; removed with the job.
    const postBooks = await handlePostBooks(request, db, { ...ctx, json });
    if (postBooks) return postBooks;
    const xRead = await handleXRead(request, db, { ...ctx, json });
    if (xRead) return xRead;
    const xAutopilot = await handleXAutopilot(request, db, { ...ctx, json });
    if (xAutopilot) return xAutopilot;
    const accounts = await handleAccounts(request, db, { ...ctx, json });
    if (accounts) return accounts;
    const explore = await handleExplore(request, db, { ...ctx, json });
    if (explore) return explore;
    const password = await handlePassword(request, db, { ...ctx, json });
    if (password) return password;
    const account = await handleAccount(request, db, { ...ctx, json });
    if (account) return account;
    const interpret = await handleInterpret(request, db, { ...ctx, json });
    if (interpret) return interpret;
    const searchRerank = await handleSearchRerank(request, db, { ...ctx, json });
    if (searchRerank) return searchRerank;
    const meaning = await handleMeaning(request, db, { ...ctx, json });
    if (meaning) return meaning;
    const ask = await handleAsk(request, db, { ...ctx, json });
    if (ask) return ask;
    const catalog = await handleCatalog(request, db, { ...ctx, json });
    if (catalog) return catalog;
    const picks = await handlePicks(request, db, { ...ctx, json });
    if (picks) return picks;
    const clubCountLabels = await handleClubCounts(request, db, { ...ctx, json });
    if (clubCountLabels) return clubCountLabels;
    const forYou = await handleForYou(request, db, { ...ctx, json });
    if (forYou) return forYou;
    const picker = await handlePicker(request, db, { ...ctx, json });
    if (picker) return picker;
    const push = await handlePush(request, db, { ...ctx, json });
    if (push) return push;
    const sms = await handleSms(request, db, { ...ctx, json });
    if (sms) return sms;
    const deviceShelf = await handleDeviceShelf(request, db, { ...ctx, json });
    if (deviceShelf) return deviceShelf;
    const society = await handleSociety(request, db, { ...ctx, json });
    if (society) return society;
    const signals = await handleSignals(request, db, { ...ctx, json });
    if (signals) return signals;
    const reading = await handleReading(request, db, { ...ctx, json });
    if (reading) return reading;
    const myClubs = await handleMyClubs(request, db, { ...ctx, json });
    if (myClubs) return myClubs;
    const rounds = await handleRounds(request, db, { ...ctx, json });
    if (rounds) return rounds;
    const club = await handleClub(request, db, { ...ctx, json });
    if (club) return club;
    const books = await handleBooks(request, db, { ...ctx, json });
    if (books) return books;
    const rankings = await handleRankings(request, db, { ...ctx, json });
    if (rankings) return rankings;
    const questions = await handleQuestions(request, db, { ...ctx, json });
    if (questions) return questions;
    const gatherings = await handleGatherings(request, db, { ...ctx, json });
    if (gatherings) return gatherings;
    const readingRoom = await handleRoom(request, db, { ...ctx, json });
    if (readingRoom) return readingRoom;
    const talk = await handleTalk(request, db, { ...ctx, json });
    if (talk) return talk;
    return error('Not found', 404);
  } catch (e) {
    if (e instanceof ValidationError) return error(e.message, 400);
    if (e instanceof HttpError) return error(e.message, e.status, e.code);
    console.error(e);
    return error('Something went wrong on our side', 500);
  }
}
