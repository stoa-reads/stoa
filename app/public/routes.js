// Where an address goes in the app (UX-AUDIT-2026-11-10 P0 2): a book link opens the book, a known page keeps its
// sign-in round trip, and anything else is a real "Page not found" instead of quietly becoming Home. The Worker uses
// the same list to answer an unknown address with a 404 status (src/worker.js), so this module imports only data.

import { HAVE } from './collections-have.js';

/**
 * The page an address names, when the app has its rows: { kind, slug, page }, else null (the link stays on .com).
 * /collection/<id>, /collection/<id>/page/<n>, /prize/<slug>, /best/<year>. Here, not in collections-page.js, so the
 * shell can route to a collection without loading the collection code first (first-visit weight, speed audit).
 */
export function collectionAddress(path) {
  const m = /^\/(collection|prize|best)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/page\/([1-9]\d{0,3}))?\/?$/.exec(path);
  if (!m || !HAVE[m[1]]?.includes(m[2])) return null;
  if (m[3] && m[1] !== 'collection') return null;
  return { kind: m[1], slug: m[2], page: m[3] ? Number(m[3]) : 1 };
}

/** The collection, prize and Best of pages the app draws. */
const collectionPage = (p) => Boolean(collectionAddress(p));

/** Every page the app draws, signed in or out. A path not listed here is not found. */
const KNOWN = [
  /^\/$/,
  /^\/home$/,
  /^\/(login|confirm-email|auth|recover|reset-password|help|site-sign-in|save|explore)$/,
  /^\/login\/link$/,
  /^\/unsubscribe\/[A-Za-z0-9]{32}$/,
  // The emailed link keeps the token after #, so it never reaches a server log (SPEC-CLUB-EMAILS §1).
  /^\/unsubscribe$/,
  /^\/join(\/.*)?$/,
  /^\/@[A-Za-z0-9-]{1,40}$/,
  /^\/(save|read|finished)\/[a-z0-9-]{1,80}$/,
  /^\/explore\/[A-Za-z0-9]+$/,
  /^\/(signup|sign-up|register|start)$/,
  /^\/me(\/edit|\/books|\/shelf|\/import)?$/,
  /^\/me\/(books|shelf)\/[A-Za-z0-9]+$/,
  /^\/settings(\/reading|\/delete)?$/,
  /^\/taste$/,
  /^\/welcome(\/subjects|\/rate|\/loved)?$/,
  /^\/(discover|for-you|society)$/,
  /^\/society\/edition\/\d{1,4}$/,
  /^\/clubs\/(new|join)$/,
  /^\/club(\/settings|\/about|\/year)?$/,
  /^\/(gatherings|shelf|rankings|members)$/,
  /^\/gatherings\/(new|[A-Za-z0-9]+)$/,
  /^\/shelf\/(nominate|pick|own)$/,
  /^\/(books|votes|members)\/[A-Za-z0-9]+$/,
];

/** Whether the app has a page at this address (trailing slash ignored). */
/**
 * My books is now My Shelf (SPEC-MY-SHELF-AND-CLUBS §1): /me/books and /me/books/<id> moved to /me/shelf and
 * /me/shelf/<id>. The new address for an old one, or null. The Worker answers it with a 301 and the shell follows it
 * too, so old links and bookmarks keep working.
 */
export function shelfMove(path) {
  const m = /^\/me\/books(\/[A-Za-z0-9]+)?\/?$/.exec(path);
  return m ? `/me/shelf${m[1] || ''}` : null;
}

export function knownPath(path) {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return KNOWN.some((re) => re.test(p)) || collectionPage(p);
}

/**
 * A book's own page, for a link shared from stoareads.com or typed: /book/{slug}, the website's address, always;
 * /books/{slug} too when it can't be a club's book: a slug with a hyphen (club ids have none), or a signed-in reader
 * with no club. A signed-out /books/{id} may be a club's, so it keeps its sign-in round trip.
 * Returns the stoareads.com address to open, or null. `site` is stoareads.com's origin.
 */
export function bookAddress(path, { site = '', signedIn = false, inClub = false } = {}) {
  if (!site) return null;
  const p = path.replace(/\/+$/, '');
  const slug = /^\/book\/([a-z0-9-]{1,120})$/.exec(p)?.[1] ?? /^\/books\/([a-z0-9-]{1,120})$/.exec(p)?.[1];
  if (!slug) return null;
  if (p.startsWith('/books/') && !slug.includes('-') && (!signedIn || inClub)) return null;
  return `${site.replace(/\/$/, '')}/book/${slug}`;
}

/**
 * One site (sprint-4/ONE-SITE-PLAN.md, class B): the app's own pages that stoareads.com shows from the app's shell in
 * one-site mode. Every other address on stoareads.com belongs to the site's own pages (or, from PR C, a club), so the
 * Worker answers 404 for it through the binding and the shell leaves it with a full page load.
 */
const ONE_SITE_PAGES = [
  /^\/(login|signup|recover|reset-password|confirm-email|auth|help|save)$/,
  // The emailed sign-in link's landing, which a light /login hands on to with its query and #token (SPEC-LIGHT-SIGN-IN §1).
  /^\/login\/link$/,
  /^\/join(\/.*)?$/,
  /^\/unsubscribe(\/|$)/,
  /^\/settings(\/|$)/,
  /^\/welcome(\/|$)/,
  /^\/me\/(edit|import)$/,
  // A book of yours that isn't on Stoa's shelf, linked from .com's My books (Iris, 00:33 UTC Nov 13).
  /^\/me\/(books|shelf)\/[A-Za-z0-9]+$/,
  /^\/@/,
  /^\/(save|read|finished)\//,
  /^\/explore(\/|$)/,
  // For you, the app's own page behind FOR_YOU: .com has none of its own (canary run 2, Forge 11:12 UTC Nov 12).
  /^\/for-you$/,
];

/** Whether stoareads.com shows this address from the app's shell in one-site mode: listed above and a real page. */
export function oneSitePage(path) {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (p === '/clubs' || p.startsWith('/clubs/')) return fromClubAddress(p) !== null || clubMissing(p) !== null;
  return ONE_SITE_PAGES.some((re) => re.test(p)) && knownPath(p);
}

// ---- Club addresses on stoareads.com (sprint-4/SPEC-CLUBS.md §A7) -----------------------------------------------------
//
// On stoareads.app and a club's own address a club's pages are /club, /shelf, /gatherings/<id> and so on, and the
// session says which club. On stoareads.com those addresses belong to the site (/books/<x> is a subject shelf), so
// there every club page lives under /clubs/<club id>/…. The id in the address never chooses the club on the server:
// the session still does, and the page sends the id with each club call as a guard (src/api.js clubGuard).
//
//   /club            /clubs/<id>                /gatherings/<gid>  /clubs/<id>/gatherings/<gid>
//   /club/about      /clubs/<id>/about          /shelf, /shelf/…   /clubs/<id>/shelf, …/shelf/…
//   /club/settings   /clubs/<id>/settings       /books/<bid>       /clubs/<id>/books/<bid>
//   /members, /…/<m> /clubs/<id>/members, …/<m> /votes/<vid>       /clubs/<id>/votes/<vid>
//   /rankings        /clubs/<id>/ranking
//   /club/year       /clubs/<id>/year
//
// /clubs alone opens your club. The fixed words new, join and open can't be ids: an id is exactly 10 characters.

const CLUB_ID = /^[A-Za-z0-9]{10}$/;
/** The app's own club paths, as [inside the app, after /clubs/<id>]. */
const CLUB_INNER = [
  [/^\/club$/, () => ''],
  [/^\/club\/(about|settings|year)$/, (m) => `/${m[1]}`],
  [/^\/rankings$/, () => '/ranking'],
  [/^\/(gatherings|shelf|members)$/, (m) => `/${m[1]}`],
  [/^\/gatherings\/(new|[A-Za-z0-9]+)$/, (m) => `/gatherings/${m[1]}`],
  [/^\/shelf\/(nominate|pick|own)$/, (m) => `/shelf/${m[1]}`],
  [/^\/(books|votes|members)\/([A-Za-z0-9]+)$/, (m) => `/${m[1]}/${m[2]}`],
];
const CLUB_OUTER = [
  [/^$/, () => '/club'],
  [/^\/(about|settings|year)$/, (m) => `/club/${m[1]}`],
  [/^\/ranking$/, () => '/rankings'],
  [/^\/(gatherings|shelf|members)$/, (m) => `/${m[1]}`],
  [/^\/gatherings\/(new|[A-Za-z0-9]+)$/, (m) => `/gatherings/${m[1]}`],
  [/^\/shelf\/(nominate|pick|own)$/, (m) => `/shelf/${m[1]}`],
  [/^\/(books|votes|members)\/([A-Za-z0-9]+)$/, (m) => `/${m[1]}/${m[2]}`],
];
const mapped = (table, text) => {
  for (const [re, to] of table) {
    const m = re.exec(text);
    if (m) return to(m);
  }
  return null;
};

/** A club page's address on stoareads.com, from the app's own path and the club's id; null when it isn't a club page. */
export function toClubAddress(path, clubId) {
  if (!CLUB_ID.test(clubId || '')) return null;
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const inner = mapped(CLUB_INNER, p);
  return inner === null ? null : `/clubs/${clubId}${inner}`;
}

/**
 * What a /clubs… address on stoareads.com means: { clubId, path } with the app's own path, where clubId is null for
 * the addresses that belong to no one club (/clubs, /clubs/new, /clubs/join, /clubs/open). Null when it is no page.
 */
export function fromClubAddress(address) {
  const p = address.length > 1 ? address.replace(/\/+$/, '') : address;
  if (p === '/clubs') return { clubId: null, path: '/clubs' };
  if (p === '/clubs/new' || p === '/clubs/join') return { clubId: null, path: p };
  if (p === '/clubs/open') return { clubId: null, path: '/explore' };
  const m = /^\/clubs\/([A-Za-z0-9]{10})(\/.*)?$/.exec(p);
  if (!m) return null;
  const path = mapped(CLUB_OUTER, m[2] || '');
  return path === null ? null : { clubId: m[1], path };
}

/**
 * Inside the app, the club's own "Page not found": what an address under /clubs/<id>/ that is no page of the club's
 * opens (Vera A, UX-AUDIT-2 VA2). It was the site's, so it went to stoareads.app and on to stoareads.com's Home.
 * Not a known path, so the shell draws its "Page not found" in the club's header and look; the Worker answers 404.
 */
export const CLUB_MISSING = '/club/not-found';

/** The club id of an address under /clubs/<id>/ that is no page of the club's, or null. Only the id is ever kept. */
export function clubMissing(address) {
  const p = address.length > 1 ? address.replace(/\/+$/, '') : address;
  if (fromClubAddress(p) !== null) return null;
  return /^\/clubs\/([A-Za-z0-9]{10})\/./.exec(p)?.[1] ?? null;
}

/**
 * Where a move inside the shell would land, as a URL, or null when it is on another origin: the shell only ever
 * follows an address on its own site (Forge, app #296). `here` is the page's own address.
 */
export function sameSite(path, here) {
  try {
    const to = new URL(path, here);
    return to.origin === new URL(here).origin ? to : null;
  } catch {
    return null;
  }
}
