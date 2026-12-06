// Cloudflare Worker entry. Static files in public/ are served before the Worker runs; /api/* always
// comes here. The database is a D1 binding called DB (see wrangler.toml).

import { handleApi } from './api.js';
import { createDb, d1Adapter } from './db.js';
import { runNotifications } from './notify.js';
import { runJobs } from './jobs.js';
import { runGatheringPolls } from './gatherings.js';
import { JOBS } from './schedule.js';
import { currentMember, readCookie, SESSION_COOKIE } from './auth.js';
import { clubHoldAt, clubMemberAt, markOwnClub, ownHoldPath, shareFor, withShare } from './share.js';
import { clubSiteFor, envForSite } from './club-sites.js';
import { holdSerif } from './serif-hold.js';
import { securityHeaders } from './security-headers.js';
import { CLUB_PAGE, CLUB_BRAND_LINK, stoaShell } from './brand.js';
import { markFromSite, stateHintFor } from './site-session.js';
import {
  CLUB_NOT_FOUND_HEADER,
  IMMUTABLE,
  ONE_SITE_HEADER,
  ONE_SITE_PREFIX,
  markOneSite,
  oneSiteAsset,
  oneSiteShell,
} from './one-site.js';
// The version in this build's file addresses on stoareads.com: a hash of public/ (scripts/asset-version.js).
import { ASSET_VERSION } from './asset-version.js';
import { CLUB_MISSING, bookAddress, clubMissing, fromClubAddress, knownPath, oneSitePage, shelfMove } from '../public/routes.js';
import { SHELF_ON_CLUB_SITES } from '../public/shelf-name.js';
import { siteUrl } from './signup.js';
import { clubOfItem, oneRescue } from './one-rescue.js';
import { stripSecrets } from './secret-params.js';
import { withOneHeader } from './one-header.js';
import { inviteOnly } from './invites.js';

// A reader's page (/@handle) is shared by link, never listed by search engines: the header as well as share.js's meta
// tag, for crawlers and preview fetchers that skip the meta (Forge on #699).
const robotsFor = (path, headers) => {
  if (/^\/(?:@|%40)/.test(path)) headers.set('x-robots-tag', 'noindex, nofollow');
};

// The app shell comes back from Worker code, and Cloudflare applies public/_headers only to assets it
// serves itself, so the page that runs everything gets its CSP and the rest here, every time.
function secured(response, env) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders(env))) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

let db;

/**
 * A request from stoareads.com's Worker, through the service binding (main.js SiteGateway). Only /api/
 * comes this way, and api.js lets through only the routes on the site's list (site-session.js
 * siteAllowed). The request is passed on as it came, so the visitor's address and cookies are theirs.
 */
export async function siteGateway(request, env, ctx) {
  db ??= createDb(d1Adapter(env.DB));
  const url = new URL(request.url);
  markFromSite(request);
  // One site (one-site.js): the only place the mode is ever set, from the site Worker's header and ONE_SITE not off.
  const one = markOneSite(request, env);
  if (!url.pathname.startsWith('/api/')) return one ? oneSitePageOrFile(request, env, url) : notFound();
  return handleApi(request, db, { env, waitUntil: (p) => ctx.waitUntil(p) });
}

const notFound = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });

/**
 * One site, pages and files (one-site.js): the shell for one of the app's own pages, a file of the app's from under
 * /_app/, and 404 for everything else, which is the site's own to answer. Only reached with the mark.
 */
async function oneSitePageOrFile(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return notFound();
  if (url.pathname.startsWith(`${ONE_SITE_PREFIX}/`)) {
    const found = oneSiteAsset(url.pathname, ASSET_VERSION);
    if (!found) return notFound();
    const asset = await env.ASSETS.fetch(
      new Request(new URL(found.file, url), { method: request.method, headers: request.headers }),
    );
    // A missing file falls back to the shell on some set-ups: only a real file of another type is passed on.
    if (asset.status !== 304 && (!asset.ok || /text\/html/i.test(asset.headers.get('content-type') || ''))) return notFound();
    if (!found.immutable && !found.stale) return secured(asset, env);
    // This deploy's address: it never changes, and it is the same for everyone. Another deploy's: never kept (one-site.js).
    const headers = new Headers(asset.headers);
    headers.set('cache-control', found.immutable ? IMMUTABLE : 'private, no-store');
    if (found.stale) headers.delete('etag');
    headers.delete('set-cookie');
    return secured(new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers }), env);
  }
  // My books is now My Shelf: an old book address through stoareads.com takes its new one, query kept. The shelf
  // itself is the site's own page, and so is its move.
  const moved = shelfMove(url.pathname);
  if (moved && oneSitePage(moved))
    return secured(new Response(null, { status: 301, headers: { location: moved + url.search } }), env);
  if (!oneSitePage(url.pathname)) return notFound();
  const shell = await env.ASSETS.fetch(new URL('/', url));
  if (!shell.ok) return notFound();
  let html = await shell.text();
  const signedIn = Boolean(readCookie(request, SESSION_COOKIE));
  // A live member opening one of a club's pages gets the club header's room from the first paint, as on stoareads.app
  // (share.js clubNameAt), here by the page's address inside /clubs/<id>.
  // An address under /clubs/<id>/ that is no club page: the club's own "Page not found", as a 404 (UX-AUDIT-2 VA2).
  const missing = clubMissing(url.pathname);
  const club = fromClubAddress(url.pathname) ?? (missing ? { clubId: missing, path: CLUB_MISSING } : null);
  // /clubs?joined opens the member's club (app.js routeTo), so it gets that club's room and look from the first paint
  // (UX-02). /clubs alone is Your clubs (C9), which is no one club's page: no club room.
  const yourClub = club && !club.clubId && club.path === '/clubs' && url.searchParams.has('joined');
  let clubMember = false;
  try {
    // The first paint's head (share.js routeHead): /clubs is Your clubs for a member in a club, the way into one
    // otherwise; Explore says "Clubs" when no club is open. Read beside the others, so neither waits.
    const clubsHere = signedIn && !yourClub && url.pathname.replace(/\/+$/, '') === '/clubs';
    const exploreHere = url.pathname.replace(/\/+$/, '') === '/explore';
    const [card, hold, inClub, openClubs] = await Promise.all([
      shareFor(db, request.url, env),
      signedIn && (club?.clubId || yourClub)
        ? clubHoldAt(db, request, yourClub ? '/club' : club.path, Date.now(), club.clubId || null)
        : null,
      clubsHere ? clubMemberAt(db, request, '/club') : false,
      exploreHere ? db.first("SELECT 1 AS n FROM clubs WHERE visibility = 'public' LIMIT 1", []).then(Boolean, () => true) : true,
    ]);
    clubMember = hold !== null;
    html = withShare(html, card, env, {
      signedIn,
      clubMember,
      clubName: hold?.name || '',
      clubLogo: Boolean(hold?.logo),
      clubLabels: hold?.labels,
      path: url.pathname,
      openClub: hold?.club ?? null,
      heads: true,
      inClub,
      openClubs,
    });
  } catch (e) {
    console.error(e);
  }
  // .com's header on the app's pages (SPEC-ONE-HEADER Phase 1): one header on the one site.
  html = withOneHeader(html, url.pathname, { signedIn, inviteOnly: inviteOnly(env) });
  // A club's page wears the club's look from the first paint, as on stoareads.app (SPEC-APP-IDENTITY.md). The look is
  // the signed-in member's open club's, from the session: the id in the address chooses nothing here.
  if (club?.clubId || (yourClub && clubMember))
    html = html
      .replace('<link rel="stylesheet" href="/api/brand.css" />', (m) => `${m}\n    ${CLUB_BRAND_LINK}`)
      .replace('<main id="main"', '<main id="main" class="club-space"');
  const headers = new Headers(shell.headers);
  headers.delete('etag');
  // The shell differs by who is signed in, and stoareads.com is shared with the site's own cached pages: never stored.
  headers.set('cache-control', 'private, no-store');
  robotsFor(url.pathname, headers);
  if (missing) headers.set(CLUB_NOT_FOUND_HEADER, '1');
  return secured(
    new Response(request.method === 'HEAD' ? null : oneSiteShell(html, ASSET_VERSION), { status: missing ? 404 : 200, headers }),
    env,
  );
}

const siteHost = (env) => {
  try {
    return env.SITE_URL ? new URL(env.SITE_URL).hostname : '';
  } catch {
    return '';
  }
};

export default {
  async fetch(request, env, ctx) {
    db ??= createDb(d1Adapter(env.DB));
    // The one-site header means something only through SiteGateway. Here it is dropped, so a request straight to
    // stoareads.app, a club's own address or workers.dev can never carry it further (Forge, one-site step 1).
    if (request.headers.has(ONE_SITE_HEADER)) {
      const headers = new Headers(request.headers);
      headers.delete(ONE_SITE_HEADER);
      request = new Request(request, { headers });
    }
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      // stoareads.com reaches the API only through SiteGateway. A request for its address here means a
      // binding pointed at the default entrypoint: answer nothing (Forge, #199).
      if (siteHost(env) && [siteHost(env), `www.${siteHost(env)}`].includes(url.hostname))
        return new Response('Not found', { status: 404 });
      return handleApi(request, db, { env, waitUntil: (p) => ctx.waitUntil(p) });
    }
    // A password, code or token in a page's address is dropped before anything else reads it, the rescue included
    // (secret-params.js).
    const bare = stripSecrets(request, url);
    if (bare) return secured(bare, env);
    // One site: a canary browser that lands on stoareads.app goes on to stoareads.com, and /_one puts it in or out
    // (one-rescue.js). Nothing changes without the cookie, or on a club's own address.
    const rescue = await oneRescue(request, env, url, {
      member: () => currentMember(db, request, Date.now()),
      owner: clubOfItem(db),
    });
    if (rescue) return rescue;
    // My books is now My Shelf (SPEC-MY-SHELF-AND-CLUBS §1): an old address answers 301 to its new one, query kept, after the
    // rescue, on every address this Worker serves. A relative Location, so it lands on whichever site asked.
    // A club's own address moves too since the owner's yes (12:17 UTC Nov 14); SHELF_ON_CLUB_SITES false holds it again.
    const moved =
      (request.method === 'GET' || request.method === 'HEAD') &&
      (SHELF_ON_CLUB_SITES || !clubSiteFor(env, request.url)) &&
      shelfMove(url.pathname);
    if (moved) return secured(new Response(null, { status: 301, headers: { location: moved + url.search } }), env);
    // App routes without a file of their own get the app shell, and so does / (wrangler.toml,
    // run_worker_first), so every page's link preview can say what it is (share.js).
    const shell = await env.ASSETS.fetch(new URL('/', url));
    if (request.method !== 'GET' || !shell.ok) return secured(shell, env);
    try {
      const siteEnv = envForSite(env, clubSiteFor(env, request.url));
      // A book's page shared from stoareads.com opens there (public/routes.js); on stoareads.app only.
      const book = stoaShell(siteEnv, null) && bookAddress(url.pathname, { site: siteUrl(siteEnv) || '' });
      if (book) return secured(Response.redirect(book, 302), env);
      // The two reads don't depend on each other, so neither waits for the other (Forge, #303).
      const [card, hold] = await Promise.all([
        shareFor(db, request.url, siteEnv),
        clubHoldAt(db, request, ownHoldPath(siteEnv, url.pathname), Date.now(), siteEnv.HOME_CLUB || null),
      ]);
      let html = withShare(await shell.clone().text(), card, siteEnv, {
        signedIn: Boolean(readCookie(request, SESSION_COOKIE)),
        clubMember: hold !== null,
        clubName: hold?.name || '',
        clubLogo: Boolean(hold?.logo),
        clubLabels: hold?.labels,
        clubBody: hold?.body || null,
        path: url.pathname,
      });
      // On stoareads.app the app wears Stoa's look and the club's pages wear the club's (Juno,
      // SPEC-APP-IDENTITY.md): chosen here from the address, so the first paint is already right.
      if (stoaShell(siteEnv, null) && CLUB_PAGE.test(url.pathname))
        html = html
          .replace('<link rel="stylesheet" href="/api/brand.css" />', (m) => `${m}\n    ${CLUB_BRAND_LINK}`)
          .replace('<main id="main"', '<main id="main" class="club-space"');
      const headers = new Headers(shell.headers);
      headers.delete('etag');
      // The shell differs by who is asking (a live member's club header room), so no shared cache may keep it.
      headers.set('cache-control', 'private, no-cache');
      robotsFor(url.pathname, headers);
      // U13: a club's own address keeps stoa_state in step with the session (site-session.js stateHintFor), and says so
      // in the shell, so the app skips /api/me there with no one signed in, as on stoareads.com (app.js readMe).
      if (siteEnv.HOME_CLUB) {
        html = html.replace('  </head>', () => `    <meta name="stoa-hint" content="state" />\n  </head>`);
        const hint = stateHintFor(request);
        if (hint) headers.append('set-cookie', hint);
      }
      // An address the app has no page for is a real 404; the shell still draws "Page not found" with a way back.
      return secured(new Response(html, { status: knownPath(url.pathname) ? 200 : 404, headers }), env);
    } catch (e) {
      console.error(e);
      // A failed read still keeps a club's own address on the full Literata (serif-hold.js, Forge #439).
      let siteEnv = env;
      try {
        siteEnv = envForSite(env, clubSiteFor(env, request.url));
      } catch {
        // Keep the Worker's own settings.
      }
      const html = markOwnClub(holdSerif(await shell.clone().text(), siteEnv), siteEnv);
      // It differs by address now, so the same headers as the shell above (Forge, #439).
      const headers = new Headers(shell.headers);
      headers.delete('etag');
      headers.set('cache-control', 'private, no-cache');
      robotsFor(url.pathname, headers);
      return secured(new Response(html, { status: knownPath(url.pathname) ? 200 : 404, headers }), env);
    }
  },

  // Cron trigger (wrangler.toml): reminders and other email updates, then any scheduled job that is due
  // (schedule.js). Each runs on its own, so a failing job never holds up reminders.
  async scheduled(event, env, ctx) {
    db ??= createDb(d1Adapter(env.DB));
    // Date polls first (S2: deadlines, "No date found"), so the emails after them see the new state.
    ctx.waitUntil(
      runGatheringPolls(db, { env, now: event.scheduledTime }).then(() =>
        runNotifications(db, { env, now: event.scheduledTime }),
      ),
    );
    ctx.waitUntil(runJobs(db, JOBS, { env, now: event.scheduledTime }));
  },
};
