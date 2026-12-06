// One site (sprint-4/ONE-SITE-PLAN.md): what changes for the shell when stoareads.com serves it. Everywhere else BASE is
// empty and every function here gives back what it was given, so stoareads.app and a club's own address are as before.
//
//   files   under one prefix, /_app, which the Worker writes into the shell as <meta name="stoa-base">
//   clubs   under /clubs/<club id>/… (routes.js), because /books/… and the rest belong to the site there

import { CLUB_MISSING, clubMissing, fromClubAddress, toClubAddress } from './routes.js';

/** '' on stoareads.app and a club's own address; '/_app' when stoareads.com serves the shell. */
export const BASE = (typeof document !== 'undefined' && document.querySelector?.('meta[name="stoa-base"]')?.content) || '';

/**
 * Whether this address keeps the stoa_state sign-in hint for the session's whole life: stoareads.com (src/api.js
 * withSiteState), and a club's own address, whose shell says so (U13, src/worker.js). stoareads.app doesn't, so it asks.
 */
export const STATE_HINTED =
  Boolean(BASE) || (typeof document !== 'undefined' && document.querySelector?.('meta[name="stoa-hint"]')?.content === 'state');

/**
 * "Your page": /me on stoareads.app and a club's own address. stoareads.com has no /me (it isn't one of the shell's
 * pages there), so there it is My Shelf (dead-ends walk, Nov 14). Editing the profile is /me/edit on every site.
 */
export const yourPage = () => (BASE ? '/me/shelf' : '/me');

/** A file of the app's own, by its root path: asset('/search/books.json'). */
export const asset = (path) => `${BASE}${path}`;

let clubId = null;
/** The club this page is showing (the signed-in member's open club), or null. Set as each page loads who is signed in. */
export function setPageClub(id) {
  clubId = id || null;
}
export const pageClub = () => clubId;

/**
 * A link as it should be written on this site. On stoareads.com a club page's own path (/shelf, /books/abc) becomes
 * its address under /clubs/<id>; everything else, and everything on stoareads.app, is returned unchanged.
 */
export function clubHref(href, id = clubId) {
  if (!BASE || typeof href !== 'string' || !href.startsWith('/') || href.startsWith('//')) return href;
  const cut = href.search(/[?#]/);
  const path = cut < 0 ? href : href.slice(0, cut);
  const address = toClubAddress(path, id);
  return address === null ? href : address + (cut < 0 ? '' : href.slice(cut));
}

/** The app's own path for an address: /clubs/<id>/shelf is /shelf. Unchanged off stoareads.com and for other pages. */
export function innerPath(pathname) {
  if (!BASE) return pathname;
  return fromClubAddress(pathname)?.path ?? (clubMissing(pathname) ? CLUB_MISSING : pathname);
}
/** The club id an address names, or null. */
export const addressClub = (pathname) => (BASE ? (fromClubAddress(pathname)?.clubId ?? clubMissing(pathname) ?? null) : null);

// Every move the shell makes goes through history: on stoareads.com a club page's path is written as its address there.
if (BASE && typeof history !== 'undefined') {
  for (const fn of ['pushState', 'replaceState']) {
    const original = history[fn].bind(history);
    history[fn] = (state, unused, url) => original(state, unused, typeof url === 'string' ? clubHref(url) : url);
  }
}
