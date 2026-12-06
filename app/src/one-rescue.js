// One site, the way back (Atlas, 00:32 UTC Nov 13): a browser in the canary that lands on stoareads.app (an old link,
// a home-screen icon, an emailed address) is sent on to the same page on stoareads.com, so nothing strands it here.
//
//   GET stoareads.app/_one?in=1[&back=<path>]   sets stoa_one=1 here (host-only, Secure, HttpOnly, Lax, 7 days)
//   GET stoareads.app/_one?out=1[&back=<path>]  clears it
//
// Either way the answer is a 302 to stoareads.com, at `back` when it is a safe path on that site (public/safe-path.js)
// and its home otherwise: never another origin. stoareads.com's own /_one hops through here (Iris), so one tap puts a
// browser in or out on both addresses.
//
// With ONE_SITE "on" for every browser, and in "canary" while the cookie is set, a page GET to stoareads.app answers
// a 302 to stoareads.com, private and no-store: the same path and query where .com has that page (siteTarget below),
// its home where it has none. A club page goes to its /clubs/<id>/… address there (public/routes.js), the club from
// this address's session, or to /clubs when there is none. Never touched: /api/ (auth callbacks and /api/logout
// included), /site-sign-in, files (served before the Worker runs), anything but GET and HEAD, cltbb.com and every
// other club's own address, and, in canary, any browser without the cookie.

import { readCookie } from './auth.js';
import { oneSiteFlag } from './one-site.js';
import { safePath } from '../public/safe-path.js';
import { oneSitePage, toClubAddress } from '../public/routes.js';

export const APP_ONE_COOKIE = 'stoa_one';
export const APP_ONE_PATH = '/_one';
const WEEK = 7 * 24 * 60 * 60;
const KEEP = /^\/site-sign-in\/?$/;

const host = (u) => {
  try {
    return u ? new URL(u).hostname : '';
  } catch {
    return '';
  }
};
const origin = (u) => {
  try {
    return u ? new URL(u).origin : '';
  } catch {
    return '';
  }
};

/** True only for stoareads.app itself (APP_URL), with stoareads.com (SITE_URL) set. */
const onAppHost = (env, url) => Boolean(host(env.APP_URL) && origin(env.SITE_URL) && url.hostname === host(env.APP_URL));

const away = (to, cookie) => {
  const headers = new Headers({ location: to, 'cache-control': 'private, no-store' });
  if (cookie) headers.append('set-cookie', cookie);
  return new Response(null, { status: 302, headers });
};

/**
 * The answer for a request to stoareads.app that belongs on stoareads.com, or null to go on as before. `member` is
 * called only for a club page, to name the club in its stoareads.com address.
 */
export async function oneRescue(request, env, url, { member = async () => null, owner = async () => null } = {}) {
  if (!onAppHost(env, url) || url.pathname.startsWith('/api/')) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const site = origin(env.SITE_URL);
  if (url.pathname === APP_ONE_PATH) {
    const back = `${site}${safePath(url.searchParams.get('back') || '') || '/'}`;
    if (url.searchParams.get('out') === '1')
      return away(back, `${APP_ONE_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`);
    if (url.searchParams.get('in') === '1' && oneSiteFlag(env) !== 'off')
      return away(back, `${APP_ONE_COOKIE}=1; Path=/; Max-Age=${WEEK}; Secure; HttpOnly; SameSite=Lax`);
    return away(back);
  }
  // canary: only a browser that carries stoa_one. on: every browser, cookie or not (Forge, ONE-SITE-PLAN readiness 03:40).
  const flag = oneSiteFlag(env);
  if (flag === 'off' || (flag === 'canary' && readCookie(request, APP_ONE_COOKIE) !== '1')) return null;
  // The off-mode sign-in handoff from stoareads.com (session/start) finishes here, so it is never sent away: a browser in
  // the canary here but not on .com still signs in (Vera, #360).
  if (KEEP.test(url.pathname)) return null;
  return away(`${site}${await siteTarget(url, member, owner)}`);
}

// stoareads.com's own pages that the app also has an address for (class A): the same path is a real page there.
const SITE_OWN = [/^\/$/, /^\/(discover|society|browse|start)$/, /^\/me\/(books|shelf)$/, /^\/book\/[a-z0-9-]{1,120}$/];

/**
 * Where on stoareads.com an .app address lands (Forge, #360): a club page at its /clubs/<id>/… address (or /clubs),
 * the club named by the item itself for /gatherings/<id>, /votes/<id> and /books/<id> (`owner`, worker.js clubOfItem),
 * an app page .com shows from the shell, or one of .com's own pages, each with its query; anything else at the home,
 * so no one is moved from one address with no way back to another site's 404.
 */
export async function siteTarget(url, member = async () => null, owner = async () => null) {
  const p = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
  if (toClubAddress(p, 'aaaaaaaaaa') !== null) {
    // An emailed link to one gathering, vote or book (notify.js) names its own club, so it lands on that item even
    // with no session here: since one site, people sign in on stoareads.com, so almost no one has one (C, 12:45 UTC
    // Nov 14). Otherwise the club from this address's session, as before.
    const clubId =
      (await owner(p).then(
        (id) => id || null,
        () => null,
      )) ||
      (await member().then(
        (m) => m?.club_id || null,
        () => null,
      ));
    return `${toClubAddress(p, clubId) || '/clubs'}${url.search}`;
  }
  if (oneSitePage(p) || SITE_OWN.some((re) => re.test(p))) return `${p}${url.search}`;
  return '/';
}

const ITEM = { gatherings: 'gatherings', votes: 'votes', books: 'books' };

/**
 * The club an emailed item belongs to, from its own row: /gatherings/<id>, /votes/<id> or /books/<id> on stoareads.app
 * (with or without #before, which the browser keeps). Only these: ids are random and unguessable, and the answer is
 * only an address on stoareads.com, which still asks the reader to sign in and never shows a club they aren't in.
 */
export const clubOfItem = (db) => async (path) => {
  const m = /^\/(gatherings|votes|books)\/([A-Za-z0-9]{1,40})$/.exec(path);
  if (!m) return null;
  const row = await db.first(`SELECT club_id FROM ${ITEM[m[1]]} WHERE id = ?`, [m[2]]);
  return row?.club_id || null;
};
