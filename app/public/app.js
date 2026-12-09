// Stoa's browser app. Plain ES modules, served as-is. Each route renders into <main>.

import { doorHeld, holdDoor, verbD } from './door-hold.js';
import { SHELF_ON_CLUB_SITES, holdShelfName, myShelf, shelfPath } from './shelf-name.js';
import {
  h,
  api,
  form,
  field,
  avatar,
  copy,
  copied,
  resizePhoto,
  ApiError,
  titleFor,
  oneTitle,
  countTag,
  setDraftOwner,
  forgetRecent,
  dropDraft,
} from './ui.js';
import {
  loadBrand,
  labels,
  appName,
  appTagline,
  clubLogo,
  clubLookSection,
  clubTile,
  setClubSpace,
  SHARE_LINE,
} from './brand.js';
import { clubsOrFail, yourClubs } from './clubs.js';
import { tabBar, installCard, openSheet, choice, icon, openClubSheet, paths, isClubPage, current } from './mobile.js';
import { cover, byline, curly } from './cover.js';
import { pendingClub } from './pending-club.js';
import { renderMarkdown, autoGrow } from './markdown.js';
import { safePath } from './safe-path.js';
import { wireSiteHeader } from './discover/site-header.js';
import { CLUB_MISSING, bookAddress, collectionAddress, knownPath, oneSitePage, sameSite, shelfMove } from './routes.js';
import { BASE, STATE_HINTED, addressClub, clubHref, innerPath, setPageClub, yourPage } from './base.js';
import { watchLines } from './discover/fit.js';
import { pendingSave, pendingFinished, pendingSaveList, pendingRead, pendingPath } from './pending.js';

// Pages a club's home doesn't draw load when first opened, once each (speed, step 2).
// A page whose module arrives after the reader has moved on (another tap, Back, or the same tab twice) is not drawn:
// its loader throws STALE, which routeTo drops, so only the latest page renders (Vera, #387).
const STALE = new Error('stale');
let routeToken = 0;
const once = (load) => {
  let p = null;
  const get = () => (p ||= load().catch((e) => ((p = null), Promise.reject(e))));
  return () => {
    const token = routeToken;
    return get().then((m) => {
      if (token !== routeToken) throw STALE;
      return m;
    });
  };
};
window.addEventListener('unhandledrejection', (e) => e.reason === STALE && e.preventDefault());
// Leaving for a page the shell doesn't draw: an import the browser cancels on the way out is not an error to show
// (WebKit flashed "Something went wrong", Vera #387). Cleared if the page comes back from the back-forward cache.
let leaving = false;
const leave = () => {
  leaving = true;
  setTimeout(() => (leaving = false), 5000);
};
window.addEventListener('pagehide', () => (leaving = true));
window.addEventListener('pageshow', () => (leaving = false));
document.addEventListener(
  'click',
  (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || a.hasAttribute('data-link') || a.target || a.hasAttribute('download')) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    leave();
  },
  true,
);
let panelSite = [null, null];
const discoverMod = once(() => import('./discover.js').then((m) => (m.setPanelSite(...panelSite), m)));
// A page whose module imports discover.js loads it through discoverMod too, so the book panel there has its site and
// Amazon tag set before anything draws it (Vera, #387). test/lazy-panel.test.js checks the list against the imports.
// Both load side by side; the page gets its module after setPanelSite has run.
const withPanel = (load) => once(() => Promise.all([discoverMod(), load()]).then(([, m]) => m));
const readingMod = withPanel(() => import('./reading.js'));
const rankingsMod = once(() => import('./rankings.js'));
const helpMod = once(() => import('./help.js'));
const forYouMod = withPanel(() => import('./foryou.js'));
const societyMod = withPanel(() => import('./society.js'));
const importMod = once(() => import('./import.js'));
const meMod = withPanel(() => import('./me.js'));
const tasteMod = once(() => import('./taste.js'));
const deleteMod = once(() => import('./delete-account.js'));
// The club's photo or logo controls (C1): Club settings and the organizer's tile badge only.
const clubImageMod = once(() => import('./club-image.js'));
const readFormatMod = once(() => import('./read-format.js'));
// Kept out: organizers only (first-load budget).
const keptOutMod = once(() => import('./kept-out.js'));
const signInWithMod = once(() => import('./sign-in-with.js'));
const welcomeMod = once(() => import('./welcome.js'));
const collectionsMod = withPanel(() => import('./collections-view.js'));
// Home outside a club, the no-club page and the new-club form: with their Discover, reading and Society parts.
const lobbyMod = withPanel(() => import('./lobby.js'));
const readItMod = withPanel(() => import('./read-it.js'));
// A club's pages, and Explore (first-visit weight, Nov 14). A club page's shell preloads club-pages.js (share.js).
const clubMod = once(() => import('./club-pages.js'));
const exploreMod = once(() => import('./explore.js'));
// The signed-out pages and the ways in (welcome, a club's door, save from .com, sign-in, join, setup): a member's first
// page never needs them (first-visit weight, step 10). They get the shell's parts they use once, as they load.
const outMod = once(() => import('./signed-out.js').then((m) => (m.wire(outShell()), m)));
// What they use of the shell, read when they load (everything here is defined by then).
const outShell = () => ({
  discoverMod,
  lobbyMod,
  readItMod,
  main,
  landing,
  config,
  TIMEZONE,
  tellNext,
  render,
  signOut,
  DOOR,
  joined,
  doorTo,
  navigate,
  hosted,
  onSite,
  loadMe,
  route,
  PROVIDER_NAMES,
  providerIcon,
  newPasswordField,
});

const main = document.getElementById('main');
const landing = main.innerHTML; // the signed-out welcome, from index.html
// A member opening a club page on stoareads.app (the server paints an empty first frame for a session, share.js):
// hold the club header's room from the start, so the page doesn't jump down when the header arrives (Vera, #299).
const held = main.querySelector(':scope > .club-first');
if (held) {
  // The server held the room in the first frame (share.js); from here the header's own row holds it.
  held.classList.remove('club-first');
  (document.querySelector('.site-header') || document.querySelector('body > header.hd'))?.after(
    h('nav', { class: 'club-nav club-nav-hold', 'aria-label': 'Club' }),
  );
}
let config = { email: false, private: false, site: null, version: '' };
let currentMember = null;
let inClub = true; // false for an account that hasn't started or joined a club yet
let pickMode = null; // how the club picks its next book: "vote" or "organizer" (shelf.js)
let currentClubName = null;
// Until the router draws the header for the first time, the held club header stays (clubNav). Its first draw comes
// after the session is read; a brand change's redraw before it doesn't count (setHeader).
let routerDrewHeader = false;

const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** A line for the next page to show once ("Your password is changed"), across a navigation (S-A05). */
function tellNext(text) {
  try {
    sessionStorage.setItem('stoa.notice', text);
  } catch {}
}

function takeNotice() {
  try {
    const text = sessionStorage.getItem('stoa.notice');
    sessionStorage.removeItem('stoa.notice');
    return text ? h('p', { class: 'page-notice', role: 'status' }, text) : null;
  } catch {
    return null;
  }
}

// Set once the reader moves within the app. A fresh page load leaves focus alone, so the first Tab
// reaches "Skip to content" and the header (S-J08); after a move, focus goes to the new page.
let moved = false;
let rendersAtRoute = 0;

// The cover credit: one line at the foot of any page that shows a cover, naming the sites its covers
// loaded from (covers come straight from Open Library and Google Books, never from Stoa). A club's
// own site carries no line; Help says it there. Collections pages bring their own.
const coverCredit = h('p', { class: 'muted small cover-credit', hidden: true });
const coverSources = new Set();
const COVER_SITES = { o: ['Open Library', 'https://openlibrary.org'], g: ['Google Books', 'https://books.google.com'] };

function creditCover(img) {
  if (config.home || !main.contains(img) || main.querySelector('.coll .cover-credit')) return;
  let from;
  try {
    const url = new URL(img.currentSrc || img.src, location.href);
    if (url.host === 'covers.openlibrary.org') from = ['o'];
    else if (url.host === 'books.google.com') from = ['g'];
    else if (url.origin === location.origin && url.pathname.startsWith('/api/covers/')) {
      const f = url.searchParams.get('f');
      // A cover found on the spot could be from either site.
      from = f === 'o' || f === 'g' ? [f] : ['o', 'g'];
    }
  } catch {
    return;
  }
  if (!from || from.every((f) => coverSources.has(f))) return;
  from.forEach((f) => coverSources.add(f));
  const links = ['o', 'g']
    .filter((f) => coverSources.has(f))
    .map((f) => h('a', { href: COVER_SITES[f][1], target: '_blank', rel: 'noopener' }, COVER_SITES[f][0]));
  coverCredit.replaceChildren('Covers from ', links[0], ...(links[1] ? [' and ', links[1]] : []), '.');
  coverCredit.hidden = false;
}
// Image loads don't bubble, so this listens on the way down. It sees covers drawn by any module.
document.addEventListener('load', (e) => e.target instanceof HTMLImageElement && creditCover(e.target), true);

function render(...children) {
  renders += 1;
  document.querySelector('.toast.signed-out')?.remove();
  coverSources.clear();
  coverCredit.hidden = true;
  main.replaceChildren(
    ...[takeNotice(), ...children.flat()].filter((c) => c !== null && c !== undefined && c !== false),
    coverCredit,
  );
  if (moved) main.focus({ preventScroll: true });
  // The page's search bars take the longest placeholder that fits whole, once they have their width.
  requestAnimationFrame(() => shell?.fitFields());
  // A link like /shelf#start-vote scrolls to that part of the page.
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (target) {
    target.scrollIntoView({ block: 'start' });
    target.querySelector('textarea, input:not([type=checkbox])')?.focus({ preventScroll: true });
  }
}

/**
 * The account was just deleted (SPEC-DELETE-ACCOUNT step 4): the server ended every session and cleared the session
 * cookie, and this page becomes a signed-out one in place, never by a load that stoareads.com would send to sign-in
 * (Vera, #421). The account's header and tabs go, with the readable hints that say "signed in" and what this browser
 * kept for the reader. On stoareads.com the address becomes the home, so a reload lands there, not on sign-in.
 */
function accountGone() {
  forgetRecent();
  dropDraft();
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  for (const name of ['stoa_state', 'stoa_seen'])
    document.cookie = `${name}=; Path=/; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}`;
  document.documentElement.removeAttribute('data-signed-in');
  history.replaceState(null, '', BASE ? '/' : '/settings/delete');
  setPageClub(null);
  setHeader(null, false);
}
/** The shell's render, for routeTo's scoped one (UX-22). */
const drawPage = render;

async function signOut() {
  // On stoareads.com (one site) signing out is a top-level POST to the site's own /logout, as .com's own pages do: it
  // ends the session server-side, clears every cookie with its own attributes and lands on / with no-store (Vera, Atlas
  // Nov 13; Safari half-applied the fetch). What this browser keeps for the reader goes first.
  if (BASE) {
    forgetRecent();
    dropDraft();
    const f = h('form', { method: 'post', action: '/logout', hidden: true });
    document.body.append(f);
    leave();
    f.submit();
    return new Promise(() => {});
  }
  await api('POST', '/api/logout');
  navigate('/');
}

// Discover's doors (SPEC-DISCOVER-SYSTEM §10.1): the search icon and sheet, the desktop dropdown, the shared links.
// Its code (discover-shell.js and the shared search pieces, about 25 KB) loads once the first page has drawn, not
// before it (first-visit weight, (b)); until then doors() is null and nothing of the search is on the page to use.
// stoareads.app's own nav draws the doors in place, so there it loads before the first page (start()).
let shell = null;
let shellLoad = null;
const shellMod = () => (shellLoad ??= import('./discover-shell.js').then((m) => (shell = m)));
let firstDrawn;
const firstPage = new Promise((ok) => (firstDrawn = ok));
// The page stylesheets a club page's shell leaves out (src/share.js LATER_CSS), each put back just before the sheet that
// follows it in index.html, so the cascade is the same. Asked for once the first page is drawn; every later page waits
// for them (route), so a page that uses them never draws without them.
const LATER_CSS = [
  ['onboarding/onboarding.css', 'discover/menu.css'],
  ['library/library.css', 'discover/menu.css'],
  ['taste/taste.css', 'discover/menu.css'],
  ['library/shelf/shelf.css', 'discover/menu.css'],
  ['collections/collections.css', 'discover/cover-box.css'],
  ['discover/home.css', 'api/brand.css'],
  ['discover/rails.css', 'api/brand.css'],
  ['discover/stoa-grade.css', 'api/brand.css'],
];
let pageCssLoad = null;
const sheet = (f) => document.querySelector(`link[rel="stylesheet"][href$="/${f}"]`);
// The page sheet a link is given in its place: before `before`, or right after `after`.
const addSheet = (f, { before, after } = {}) =>
  new Promise((done) => {
    const base = sheet('styles.css') || sheet('styles-club.css');
    const link = Object.assign(document.createElement('link'), {
      rel: 'stylesheet',
      href: base ? base.getAttribute('href').replace(/styles(-club)?\.css$/, f) : `/${f}`,
      onload: done,
      onerror: done,
    });
    if (after) after.after(link);
    else if (sheet(before) || sheet('api/brand.css')) (sheet(before) || sheet('api/brand.css')).before(link);
    else document.head.append(link);
  });
const pageCss = () =>
  (pageCssLoad ??= Promise.all([
    // A club page drew from styles-club.css (src/share.js CLUB_CSS): the full styles.css goes right after it, so the
    // cascade ends exactly as styles.css alone.
    ...(sheet('styles-club.css') && !sheet('styles.css') ? [addSheet('styles.css', { after: sheet('styles-club.css') })] : []),
    ...LATER_CSS.filter(([f]) => !sheet(f)).map(([f, before]) => addSheet(f, { before })),
  ]));
let firstSettled = false;
firstPage.then(() => ((firstSettled = true), pageCss()));
let doorsOnce;
const doors = () =>
  shell &&
  (doorsOnce ??= shell.discoverDoors({
    go: (path, { replace = false } = {}) => {
      if (!replace) return navigate(path);
      moved = true;
      history.replaceState(null, '', path);
      window.scrollTo(0, 0);
      route();
    },
    site: config.site || '',
  }));

/**
 * One site: on stoareads.com the shell draws only the app's own pages (routes.js oneSitePage). Any other address is
 * one of the site's pages, so it is a full page load there. True when the browser has been sent on its way.
 */
function leavesShell(path) {
  if (!BASE) return false;
  // Only ever within this site: an address on another origin is never followed from here (Forge, app #296).
  const to = sameSite(clubHref(path), location.href);
  if (!to) return true;
  if (oneSitePage(to.pathname)) return false;
  leave();
  location.assign(to.pathname + to.search + to.hash);
  return true;
}

/**
 * Where the shell sends someone to sign in, and where it sorts out what they meant to do once they have: "/" on
 * stoareads.app and a club's own address. On stoareads.com "/" is the site's home, so there it is /login.
 */
const DOOR = BASE ? '/login' : '/';

/**
 * Where a join lands: the club just joined, saying so (?joined). On stoareads.app and a club's own address that is
 * /me?welcome, which the shell turns into the club. stoareads.com serves no /me (it is the site's My Shelf there), so
 * the shell loads /clubs, which opens the club the session is now in (dead-ends walk, .com, Nov 14).
 */
const JOINED = BASE ? '/clubs?joined' : '/me?welcome';
const joined = () => (BASE ? (leave(), location.assign(JOINED)) : navigate(JOINED));

/**
 * One site: the page someone tapped Sign in on, which stoareads.com sends to the door as /login?to=<page>. Only a
 * path on this site (safe-path.js, W3-8), and never "/", which is where signing in goes anyway.
 */
function doorTo() {
  if (!BASE || location.pathname !== DOOR) return null;
  const to = new URLSearchParams(location.search).get('to');
  return safePath(to) && to !== '/' ? to : null;
}

/**
 * One site, signed out: signing in is the site's own light /login page (the site Worker sends /login there), never
 * the shell drawing its sign-in in place, which was slow (Seph, Nov 12). A full page load, carrying the page they were
 * on as ?to= when it is a safe path on this site. Only ever called when BASE: stoareads.app, a club's own address
 * (cltbb.com) and ONE_SITE off keep the shell's sign-in exactly as it is.
 */
function toDoor(here = location.pathname + location.search) {
  // Never from the door itself (/login, /login/link): that would load it again and again (Forge). False: stay here.
  if (location.pathname === DOOR || location.pathname.startsWith(`${DOOR}/`)) return false;
  const to = safePath(here) && here !== '/' && !here.startsWith(DOOR) ? `?to=${encodeURIComponent(here)}` : '';
  location.assign(DOOR + to);
  return true;
}

/**
 * My books' place, kept on its own history entry as the reader routes away from it, so Back returns them to the
 * book they left from (library.js `place()`, stoareads.com #425). The browser can't do it: the list is drawn after
 * its books load. Only the offset and the list's height are kept, and only in this tab's history.
 */
function keepPlace() {
  try {
    const here = innerPath(location.pathname);
    const lib = (shelfMove(here) || here) === '/me/shelf' ? main.querySelector('.lib') : null;
    const place = lib && { y: Math.round(scrollY), h: Math.round(lib.offsetHeight) };
    if (place && place.y > 0 && place.h > 0) history.replaceState({ ...history.state, place }, '');
    else if (lib && history.state?.place) history.replaceState({ ...history.state, place: null }, '');
  } catch {}
}

function navigate(path) {
  // One site: the shell's own moves to "/" (after signing in, say) go to its door; a link to "/" is the site's home.
  if (BASE && path === '/') path = DOOR;
  if (leavesShell(path)) return;
  // One site: a club page's own path is written as its address there (base.js patches history the same way).
  path = clubHref(path);
  // A second tap on the page already on its way: one draw, not two.
  if (routingTo && path.split('#')[0] === routingTo) return;
  moved = true;
  keepPlace();
  history.pushState(null, '', path);
  window.scrollTo(0, 0);
  route();
}

// Links inside the app change the page without reloading it.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  // One site, signed out: a Sign in link (to the door, or to "/", which is the door there) is the light /login page.
  if (BASE && !currentMember && [DOOR, '/'].includes(a.getAttribute('href')) && toDoor()) return;
  if (leavesShell(a.getAttribute('href'))) return;
  navigate(a.getAttribute('href'));
});
// Back and Forward replay pages someone already left: a signed-out Back must not save one for
// whoever signs in next on this device (SP-08f).
let fromHistory = false;
window.addEventListener('popstate', () => {
  // The search sheet's own history entry: Back closes the sheet and leaves the page as it is.
  if (doors()?.popped()) return;
  moved = true;
  fromHistory = true;
  // A sheet belongs to the page it opened on (My books' Add sheet, say): Back leaves both (Vera, #266).
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  route();
});
window.addEventListener('brandchange', () => setHeader(currentMember, inClub, pickMode, currentClubName, true));
// The session ended while a signed-in page was open (SP08-02, ui.js api()): one line that stays in
// view, and signing in again comes back to this page.
window.addEventListener('stoa:signedout', (e) => {
  if (!currentMember) return;
  e.preventDefault();
  if (document.querySelector('.toast.signed-out')) return;
  const here = location.pathname + location.search;
  const again = h(
    'button',
    { type: 'button', onclick: () => (BASE && toDoor(here)) || (pendingPath.put(here), navigate('/')) },
    'Sign in again',
  );
  document.body.append(h('div', { class: 'toast signed-out', role: 'alert' }, h('span', {}, 'You’ve been signed out.'), again));
  // What they tried has already failed, so the way on takes focus (keyboard users needn't Tab past the page).
  again.focus();
});

/** stoareads.app: your Home at /, each club in its own space at /club. A club's own address keeps its
    club at / (mobile.js paths). */
const hosted = () => Boolean(config.site) && !config.home;
// A link to one of stoareads.com's own pages. In one-site mode (BASE) the site is this origin, so the link stays
// relative and never sends a reader over to stoareads.app's address for it (Forge, 00:32 UTC Nov 13).
const onSite = (path) => (BASE ? path : `${config.site}${path}`);

/** .com's header, when the server drew it in place of the app's (one-site mode, src/worker.js oneSiteHeader). */
const oneHeader = () => (BASE ? document.querySelector('body > header.hd:not(.site-header)') : null);
/** The page's header, whichever it is: the club row and its held room go under it. */
const pageHeader = () => document.querySelector('.site-header') || oneHeader();

let oneHeaderWired = false;
/** Wires .com's header once (site-header.js): Your clubs, the phone menu, search and Sign out, with the app's calls. */
function wireOneHeader() {
  if (oneHeaderWired) return;
  oneHeaderWired = true;
  const hd = oneHeader();
  wireSiteHeader(document, {
    // The same call yourClubs makes for this page: one /api/me/clubs per page (Vera on #357). The member is read
    // when the menu opens, never when it was wired: the first wiring can come before /api/me answers (Vera, #368).
    loadClubs: () => clubsOrFail(currentMember),
    switchTo: (c) => api('POST', '/api/me/switch', { memberId: c.memberId }),
    here: '/clubs',
  });
  for (const b of hd.querySelectorAll('[data-signout]')) b.addEventListener('click', signOut);
  // Search in .com's header: wired as soon as its code is in (after the first page draws, start()).
  firstPage
    .then(shellMod)
    .then(() => (doors().adopt(hd), shell.fitFields()))
    .catch(() => {});
}

function setHeader(me, hasClub = true, clubPickMode = null, clubName = null, fromBrand = false) {
  currentMember = me;
  setDraftOwner(me?.id);
  // A brand change can redraw the header after the session is read but before the router has: that redraw has no
  // member yet, so it must leave the held club row alone (UX-02, a one-frame jump on 2 in 24 loads).
  if (!fromBrand) routerDrewHeader = true;
  inClub = hasClub;
  pickMode = clubPickMode;
  currentClubName = clubName;
  const nav = document.querySelector('[data-nav]');
  if (!nav && !oneHeader()) return;
  const here = innerPath(location.pathname);
  const to = paths(hosted());
  const away = config.home?.app || null;
  const link = (href, text, active, cls = null) =>
    h('a', { href, 'data-link': true, class: cls, 'aria-current': active ? 'page' : null }, text);
  // Places, not actions: Home, the club, Discover and My books, then you (IA-juno.md section 3).
  // On stoareads.com in the one-site mode the page wears .com's own header (SPEC-ONE-HEADER Phase 1), drawn by the
  // server from the shared site-header.mjs: it is wired once here, and the app's own nav is not drawn.
  if (!nav) wireOneHeader();
  else {
    nav.replaceChildren(
      ...(me
        ? [
            link(to.home, 'Home', here === to.home),
            // A club's own address: the brand beside it already names the club, so the tab is "Club", as the phone's
            // tab bar says (R3-63, Juno).
            hasClub && config.home
              ? link(to.club, 'Club', isClubPage(here, hosted()), 'nav-club')
              : hosted() && shell
                ? // stoareads.app and the one site: "Clubs" is a place like the others (Juno, SPEC-APP-IDENTITY.md), with
                  // a chevron that opens Your clubs, as on stoareads.com (SPEC-CLUBS-MENU §5). Shown with or without a
                  // club, so the nav never changes shape from one reader to the next.
                  shell.clubsDropdown({
                    href: to.club,
                    current: isClubPage(here, true),
                    // The same call yourClubs made for this page (Vera on #357): one /api/me/clubs per page.
                    load: () => clubsOrFail(me),
                    switchTo: (c) => api('POST', '/api/me/switch', { memberId: c.memberId }),
                    here: BASE ? '/clubs' : '/club',
                    homeOf: BASE ? (c) => `/clubs/${c.clubId}` : undefined,
                    navigate,
                    onPhone: () => openClubSheet(me, { hosted: true, away }),
                  })
                : hasClub
                  ? h(
                      'span',
                      { class: 'nav-club-group' },
                      link(to.club, clubName || labels().home, isClubPage(here, hosted()), 'nav-club'),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'nav-club-switch',
                          'aria-haspopup': 'dialog',
                          'aria-label': 'Your clubs',
                          onclick: () => openClubSheet(me, { hosted: hosted(), away }),
                        },
                        h('span', { 'aria-hidden': 'true' }, '▾'),
                      ),
                    )
                  : link(to.club, 'Clubs', isClubPage(here, hosted()), 'nav-club'),
            // stoareads.app: Discover with its dropdown, as on stoareads.com (§10.1). A club's own address keeps its link.
            hosted() && shell
              ? doors().dropdown(current.isDiscover(here))
              : link('/discover', 'Discover', current.isDiscover(here)),
            link(shelfPath(), myShelf(), current.isMine(here)),
            meMenu(me, here),
          ]
        : []
      ).filter(Boolean),
    );
    // The search icon on every page (§10.1), after the nav.
    if (hosted() && shell && !document.querySelector('.site-header > .hd-s')) nav.after(doors().searchButton());
    // The header's search bar on a wide screen (SPEC-SEARCH-BAR §2), left out on home and Discover, whose own big bar
    // takes its place so a page never shows two.
    if (hosted() && shell && !document.querySelector('.site-header > .hd-q')) nav.after(doors().headerBar());
    document
      .querySelector('.site-header')
      ?.classList.toggle('hd-noq', !hosted() || here === '/' || here === to.home || current.isDiscover(here));
  }
  // SPEC-CLUBS A2: on stoareads.app club pages sit on the page with rules, not cards. A club's own site keeps its look.
  document.documentElement.classList.toggle('club-plain', hosted() && isClubPage(here, true));
  const row = () => !document.querySelector('.club-nav');
  const hadRow = row();
  clubNav(me && hasClub && isClubPage(here, hosted()) ? me : null, here, clubName);
  if (firstSettled && renders === rendersAtRoute && hadRow !== row()) main.replaceChildren(h('div', { class: 'hosted-first' }));
  // R3-62: a brand redraw before the router's has no member yet; on a club's own site the server already drew the
  // phone's tab-bar class for a signed-in reader, so leave it (and the bar) until the router decides.
  if (!(fromBrand && !routerDrewHeader && !me)) tabBar(me, here, { signOut, hosted: hosted() });
  if (hosted()) {
    // The club's look on its own pages only; everywhere else, Stoa's.
    setClubSpace(Boolean(me && hasClub && isClubPage(here, true)));
    // "Clubs" once you're in more than one.
    if (me && hasClub)
      yourClubs(me).then((clubs) => {
        // Only the words: the tab's switcher chevron (mobile.js clubTab) stays.
        if (clubs.length > 1)
          for (const el of document.querySelectorAll('[data-club-tab]'))
            el.replaceChildren('Clubs', ...el.querySelectorAll(':scope > .tab-caret'));
      });
  }
}

// One /api/club for each page drawn: the masthead's count and Home share it (perf, Nov 13). route() forgets it.
let clubRead = null;
function readClub() {
  if (!clubRead) (clubRead = api('GET', '/api/club')).catch(() => (clubRead = null));
  return clubRead;
}

// How many members the open club has, for the masthead's facts line: asked once, and kept in step by Home.
let countFor = null;
let counted = null;
function memberCount(me, known = null) {
  if (known != null || countFor !== me.id) {
    countFor = me.id;
    counted =
      known != null
        ? Promise.resolve(known)
        : readClub().then(
            (r) => r.members.length,
            () => null,
          );
  }
  return counted;
}
const membersLink = (n) => h('a', { href: '/members', 'data-link': true }, `${n} ${n === 1 ? 'member' : 'members'}`);
// C4: the tagline under the name, then the members.
const mastFacts = (n, tagline) => [tagline ? h('span', { class: 'club-mast-tag' }, tagline) : null, n ? membersLink(n) : null];

/**
 * The club's own row, on club pages only: its name (one tap opens Your clubs) and its rooms. On a phone
 * this is how you move around the club; on a wider screen the name sits in the header instead.
 */
function clubNav(me, here, clubName) {
  let row = document.querySelector('.club-nav');
  // A header drawn before the session is read (a brand change, say) must not drop the held room and put it back.
  if (!me) return row?.classList.contains('club-nav-hold') && !routerDrewHeader ? undefined : row?.remove();
  row?.classList.remove('club-nav-hold');
  // The server's held row (share.js clubNavHold) is inert until it is the real one.
  row?.removeAttribute('inert');
  if (!row) {
    row = h('nav', { class: 'club-nav', 'aria-label': 'Club' });
    pageHeader()?.after(row);
  }
  const label = labels();
  const to = paths(hosted());
  const room = (href, text, active) =>
    h('a', { href, 'data-link': true, class: 'club-room', 'aria-current': active ? 'page' : null }, text);
  // On a club's own address there is only this club: its name, with no caret and no list (IA-juno.md).
  // On stoareads.app the row opens with the club's masthead: "Your club", its logo and its name (Juno,
  // SPEC-APP-IDENTITY.md); it still opens Your clubs.
  const masthead = () => [
    // UX-12: the club's own logo where one was uploaded, else its initial; never Stoa's icon. It follows a change made
    // from Club settings or the organizer's badge without a reload (club-image.js).
    clubTile(clubName || label.home, clubLogo() ? '/api/brand/logo.png?scope=club' : null, {
      cls: { img: 'club-mast-logo', letter: 'club-mast-initial' },
      current: true,
    }),
    h(
      'span',
      { class: 'club-mast-text' },
      h('span', { class: 'club-mast-kick' }, 'Your club'),
      h('span', { class: 'club-mast-name' }, clubName || label.home),
    ),
  ];
  // SPEC-CLUBS A2: under the name, one line of facts, linked to the members list. It is a row of its own
  // because a link can't sit inside the masthead's button; its height is kept while the count loads.
  const facts = hosted() && !config.home ? h('p', { class: 'club-mast-facts' }) : null;
  // In two or more clubs, the masthead says it is a switcher, with the same chevron as the header's (Atlas, Nov 13).
  // C14 (Juno's audit): the chevron is its own 44px box beside the name, so a long name that wraps never leaves it
  // alone on a line ("Bourbon ⌄" at 320).
  const mastCaret = (button) => {
    yourClubs(me).then((clubs) => {
      if (clubs.length < 2 || !button.isConnected || button.querySelector('.club-mast-caret')) return;
      button.append(h('span', { class: 'club-mast-caret', 'aria-hidden': 'true' }, icon('caret')));
    });
    return button;
  };
  // C1: an organizer taps the club's tile to change its photo or logo (a small camera badge says so). The badge sits
  // over the tile beside the masthead button, never inside it, since the masthead opens Your clubs.
  const organizer = (me.role ?? me.member?.role) === 'organizer';
  const withBadge = (button) => {
    if (!organizer) return button;
    // Loaded only for organizers, after the page is drawn (the first-load budget).
    const slot = h('span', { hidden: true });
    clubImageMod()
      .then((m) => slot.isConnected && slot.replaceWith(m.tileBadge()))
      .catch(() => {});
    return h('div', { class: 'club-mast-wrap' }, button, slot);
  };
  if (facts)
    Promise.all([
      memberCount(me),
      readClub().then(
        (r) => r.club?.tagline || '',
        () => '',
      ),
    ]).then(([n, tagline]) => (n || tagline) && facts.replaceChildren(...mastFacts(n, tagline).filter(Boolean)));
  // A club's own address shows its name in the header already, so its row is the rooms alone (R3-58).
  const name = config.home
    ? null
    : hosted()
      ? [
          withBadge(
            mastCaret(
              h(
                'button',
                {
                  type: 'button',
                  class: 'club-nav-name club-mast',
                  'aria-haspopup': 'dialog',
                  'aria-label': `Your club, ${clubName || label.home}. Your clubs`,
                  onclick: () => openClubSheet(me, { hosted: true, away: null }),
                },
                ...masthead(),
              ),
            ),
          ),
          facts,
        ]
      : h(
          'button',
          {
            type: 'button',
            class: 'club-nav-name',
            'aria-haspopup': 'dialog',
            onclick: () => openClubSheet(me, { hosted: hosted(), away: null }),
          },
          h('span', {}, clubName || label.home),
          h('span', { class: 'club-nav-caret', 'aria-hidden': 'true' }, '▾'),
        );
  row.replaceChildren(
    h(
      'div',
      { class: 'club-nav-inner' },
      name,
      h(
        'div',
        { class: 'club-rooms' },
        room(to.club, label.home, here === to.club),
        room('/gatherings', label.gatherings, here.startsWith('/gatherings')),
        room('/shelf', label.shelf, /^\/(shelf|books\/|votes|rankings)/.test(here)),
        // About holds the club's description, its members, the invite and Club settings (PLAN §4, PR 2).
        room('/club/about', 'About', here === '/club/about' || here.startsWith('/members') || here === '/club/settings'),
      ),
    ),
  );
}

/** Your avatar in the header opens a small menu about you: your page, settings, help and signing out. */
function meMenu(me, here) {
  const item = (href, text) =>
    h('li', {}, h('a', { href, 'data-link': true, 'aria-current': here === href ? 'page' : null }, text));
  const menu = h(
    'details',
    { class: 'me-menu' },
    h('summary', { class: 'nav-me', 'aria-label': `Me, ${me.name}` }, avatar(me, 28), h('span', { class: 'sr-only' }, 'Me')),
    h(
      'div',
      { class: 'me-menu-panel' },
      h('p', { class: 'me-menu-name' }, h('strong', {}, me.name), h('span', { class: 'muted' }, me.email || '')),
      h(
        'ul',
        {},
        item(yourPage(), 'Your page'),
        item('/settings', 'Settings'),
        item('/help', 'Help and privacy'),
        h(
          'li',
          {},
          h(
            'button',
            {
              type: 'button',
              class: 'link-button',
              onclick: signOut,
            },
            'Sign out',
          ),
        ),
      ),
    ),
  );
  // Close it after choosing something, on Escape, or on a click anywhere else.
  menu.addEventListener('click', (e) => {
    if (e.target.closest('a, button')) menu.open = false;
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  return menu;
}

document.addEventListener('click', (e) => {
  const open = document.querySelector('.me-menu[open]');
  if (open && !open.contains(e.target)) open.open = false;
});

// The first /api/me, asked for alongside config and the brand (start), or the answer the route already had when it moves
// on to another page (/clubs to /club): the next loadMe takes it once, so the page waits one round trip less (perf, Nov 13).
let meAhead = null;
function loadMe() {
  const ahead = meAhead;
  meAhead = null;
  return ahead || readMe();
}
async function readMe() {
  // stoareads.com: every sign-in there sets the stoa_state hint for the session's whole life (src/api.js withSiteState),
  // so without it there is no session to ask about. A new reader's Explore no longer logs a 401 (first-five loop F5).
  // A club's own address (cltbb.com) keeps the same hint since U13, its shell setting it for members signed in before
  // (src/worker.js). stoareads.app still always asks.
  if (STATE_HINTED && !/(?:^|;\s*)stoa_state=in(?:;|$)/.test(document.cookie)) return (setPageClub(null), null);
  try {
    const me = await api('GET', '/api/me');
    // This sign-in cancelled a pending account deletion: one calm line on the page it lands on, shown once.
    if (me?.restored) {
      tellNext('Your account is back. Nothing was erased.');
      api('DELETE', '/api/me/restored').catch(() => {});
    }
    // One site: the club this page is showing, for its links and as the guard on its calls (base.js, ui.js).
    setPageClub(me?.club?.id);
    return me;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return (setPageClub(null), null);
    throw e;
  }
}

// ---- Signing in with Google or GitHub ---------------------------------------------------------

const PROVIDER_NAMES = { google: 'Google', github: 'GitHub' };
const PROVIDER_ICONS = {
  google:
    '<svg viewBox="0 0 48 48" width="18" height="18"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
  github:
    '<svg viewBox="0 0 16 16" width="18" height="18"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>',
};

function providerIcon(provider) {
  const icon = h('span', { class: 'provider-icon', 'aria-hidden': 'true' });
  icon.innerHTML = PROVIDER_ICONS[provider] || '';
  return icon;
}

/** An optional new password, for joining and setup. */

function newPasswordField(
  label = 'Password',
  hint = config.email ? 'Optional. Sign in with your email and this password. At least 8 characters.' : 'At least 8 characters.',
) {
  return field(
    label,
    h('input', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 8, maxlength: 200 }),
    hint,
  );
}

// ---- Signed in --------------------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
/**
 * Joined in the last five days: a "New" tag, so the club knows to say hello. Not for the people who
 * started the club in its first day, or a brand-new club would tag everyone.
 */
const isNew = (m, members = []) => {
  if (!m.joinedAt || Date.now() - m.joinedAt >= 5 * DAY) return false;
  const first = Math.min(...members.map((x) => x.joinedAt || Infinity));
  return !Number.isFinite(first) || m.joinedAt - first > DAY;
};

function memberCard(m, members) {
  return h(
    'li',
    {},
    h(
      'a',
      { href: `/members/${m.id}`, 'data-link': true, class: 'member' },
      avatar(m, 36),
      h(
        'span',
        {},
        h('strong', {}, m.name),
        m.role === 'organizer' ? h('span', { class: 'badge' }, 'Organizer') : null,
        m.invited
          ? h('span', { class: 'badge waiting' }, 'Not signed in yet')
          : isNew(m, members)
            ? h('span', { class: 'badge new' }, 'New')
            : null,
        m.currentlyReading ? h('span', { class: 'muted' }, `Reading ${m.currentlyReading}`) : null,
      ),
    ),
  );
}

function invitePanel(club, { first = false, inline = false, primary = false } = {}) {
  // VA6: no code never shows ".../join/null".
  const code = club.inviteCode || null;
  const link = code ? `${location.origin}/join/${code}` : '';
  // Shown without the scheme, so it reads as an address: stoareads.app/join/abc123.
  const shown = link.replace(/^https?:\/\//, '');
  const status = h('span', { class: 'invite-status', role: 'status' });
  const copyButton = h(
    'button',
    {
      type: 'button',
      // SPEC-CLUBS A3: on stoareads.app Copy is always the secondary button beside the link.
      class: primary && !hosted() ? 'small' : 'secondary small',
      // What it copies, for a screen reader: the link beside it (Juno, #303).
      'aria-describedby': 'invite-link',
      onclick: async () => {
        const ok = await copy(link);
        if (!doorHeld()) return copied(status, ok);
        // Held on a club's own address (door-hold.js): the old feedback, on the button.
        copyButton.textContent = ok ? 'Copied' : 'Copy';
        status.textContent = ok ? '' : 'Select the link and copy it';
        if (ok) setTimeout(() => (copyButton.textContent = 'Copy'), 2000);
      },
    },
    'Copy',
  );
  // On a phone, the share sheet is the quickest way into a group chat.
  const shareButton = shareLink(link, `Join ${club.name}`, `Join ${club.name} on StoaReads`);
  // Inline: just the controls, for the first step of "Get your club going" (setup.js).
  return h(
    inline ? 'div' : 'section',
    { class: inline ? 'invite invite-inline' : first ? 'card invite invite-first' : 'card invite' },
    inline ? null : h('h2', {}, 'Invite your club'),
    inline || !code
      ? null
      : h(
          'p',
          {},
          first
            ? 'It’s just you so far. Send this link to your members, and they can join in a tap. It shows your current book and next date, never the place.'
            : 'Anyone with this link can join, and sees your current book and next date, never the place.',
        ),
    code
      ? h('div', { class: 'invite-line' }, h('code', { id: 'invite-link', title: link }, shown), copyButton, shareButton)
      : h('p', { class: 'muted invite-none' }, 'There’s no invite link right now. Make one to share.'),
    // Right under the link, so "Link copied" shows where the tap was (P2 8); at the end where it's held.
    doorHeld() || !code ? null : status,
    // A hosted Stoa that can't send email can't add anyone by email (they'd get the invite link anyway).
    config.site && !config.email
      ? null
      : h(
          'p',
          { class: 'invite-or' },
          'Or ',
          h('button', { type: 'button', class: 'link-button', onclick: () => addByEmailSheet(club) }, 'add someone by email'),
          config.site ? ': we email them a way in.' : ': they sign in with that address, no link needed.',
        ),
    h(
      'button',
      {
        type: 'button',
        class: 'link-button tap',
        onclick: async () => {
          if (code && !confirm('Make a new invite link? The current one will stop working.')) return;
          await api('POST', '/api/club/invite');
          route();
        },
      },
      'Make a new link',
    ),
    doorHeld() && code ? status : null,
  );
}

/** The share sheet for a link, on a device that has one (phones); null elsewhere, so Copy stands alone. */
function shareLink(url, title, text) {
  if (!navigator.share) return null;
  return h(
    'button',
    { type: 'button', class: 'small', onclick: () => navigator.share({ title, text, url }).catch(() => {}) },
    'Share',
  );
}

/**
 * An organizer adds someone by email. Someone new is in the club right away, and signs in with that
 * address (an emailed link, Google, or the personal link shown here when this Stoa doesn't send
 * email). On a hosted Stoa, someone who already has an account gets the club's invite link instead.
 */
function addByEmailSheet(club) {
  const emailInput = h('input', { type: 'email', name: 'email', autocomplete: 'off', inputmode: 'email', required: true });
  const nameInput = h('input', { type: 'text', name: 'name', autocomplete: 'off', maxlength: 60 });
  const body = h('div', { class: 'add-member' });
  const sheet = openSheet('Add by email', body);
  const linkLine = (url, label, personal) => {
    // C17: Copy then Share, but a personal sign-in link is never offered to a share sheet (Forge).
    const shareButton = personal ? null : shareLink(url, club.name, `${club.name} on StoaReads`);
    const copyButton = h(
      'button',
      {
        type: 'button',
        class: shareButton ? 'secondary small' : 'small',
        onclick: async () => {
          const ok = await copy(url);
          if (!doorHeld()) return copied(status, ok);
          copyButton.textContent = ok ? 'Copied' : 'Select the link and copy it';
        },
      },
      label,
    );
    const status = h('span', { class: 'invite-status', role: 'status' });
    return h(
      'div',
      {},
      h('div', { class: 'invite-line' }, h('code', { title: url }, url.replace(/^https?:\/\//, '')), copyButton, shareButton),
      doorHeld() ? null : status,
    );
  };
  const finish = (...children) =>
    body.replaceChildren(
      ...children.filter(Boolean),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', onclick: () => (sheet.close(), addByEmailSheet(club)) }, 'Add someone else'),
        h('button', { type: 'button', class: 'secondary', onclick: () => sheet.close() }, 'Done'),
      ),
    );
  const done = (added) => {
    // They already have a Stoa account, or (hosted) Stoa couldn't email them: joining is their
    // choice, with the club's invite link.
    if (added.existing || added.invited)
      return finish(
        added.existing
          ? h('p', { class: 'added' }, h('strong', {}, added.email), ' already has a Stoa account.')
          : h('p', { class: 'added' }, 'We couldn’t email ', h('strong', {}, added.email), '.'),
        added.emailed
          ? h('p', {}, 'We emailed them your invite link. They join when they open it.')
          : h('p', {}, 'Send them your invite link. They join when they open it.'),
        added.emailed ? null : linkLine(added.inviteUrl, 'Copy link'),
      );
    const first = added.member.name.split(/\s+/)[0];
    finish(
      h('p', { class: 'added' }, h('strong', {}, added.member.name), ` is in ${club.name}.`),
      added.emailed
        ? h('p', {}, `We emailed ${first} a link to sign in.`)
        : h('p', {}, `Send ${first} this link to sign in. It works once, for a week.`),
      added.url ? linkLine(added.url, 'Copy link', true) : null,
      added.url ? h('p', { class: 'hint' }, 'This link signs them in. Send it only to them.') : null,
      h('p', { class: 'hint' }, `After that, ${first} signs in with ${added.member.email}.`),
    );
  };
  body.append(
    form(
      { class: 'add-member-form' },
      [
        h(
          'p',
          {},
          config.site
            ? 'If they’re new to Stoa, they’re in right away. If they already have an account, we email them your invite link.'
            : 'They’re in the club right away, and sign in with this email address.',
        ),
        field('Email', emailInput),
        field('Name', nameInput, 'Optional. They can change it.'),
        h('div', { class: 'actions' }, h('button', { type: 'submit' }, 'Add to the club')),
      ],
      async (data) => {
        if (!data.email) throw new Error('Type their email address.');
        done(await api('POST', '/api/club/members', { email: data.email, name: data.name }));
        sheet.addEventListener('close', () => route(), { once: true });
      },
    ),
  );
  emailInput.focus();
}

/**
 * The organizers' welcome, for a member's first month, with who else joined lately. Organizers
 * always see it, with a way to change it; with no note yet, they see where to write one.
 */
function welcomeNote(club, me, members, { settingUp = false } = {}) {
  const organizer = me.role === 'organizer';
  const fresh = me.joinedAt && Date.now() - me.joinedAt < 30 * DAY;
  if (!club.welcome) {
    // C5 (Juno's audit): while the setup steps show, the note is their step 4, not a loose line under them.
    return organizer && members.length < 3 && !settingUp
      ? h(
          'p',
          { class: 'welcome-note empty' },
          'Write a few lines for people who join: when you meet, what you read, what to bring. ',
          h('a', { href: '/club/settings#the-club', 'data-link': true }, 'Add a welcome note'),
          '.',
        )
      : null;
  }
  if (!fresh && !organizer) return null;
  const joined = members.filter((m) => m.id !== me.id && isNew(m));
  return h(
    'section',
    { class: 'welcome-note' },
    h('h2', {}, organizer ? 'Your welcome note' : `Welcome to ${club.name}`),
    h('div', { class: 'prose note-md' }, renderMarkdown(club.welcome, h)),
    joined.length ? h('p', { class: 'muted' }, `${listNames(joined.map((m) => m.name))} joined this week.`) : null,
    organizer ? h('a', { href: '/club/settings#the-club', 'data-link': true, class: 'small' }, 'Change it') : null,
  );
}

/** Up-next books as the club reads them (currentRead in books.js): the current read, then the rest in queue order. */
function upNextInOrder(books, currentId) {
  const queued = (b) => Number(b.upNextAt ?? b.createdAt) || 0;
  return books
    .filter((b) => b.status === 'up_next')
    .sort((a, b) => queued(a) - queued(b) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
    .sort((a, b) => (b.id === currentId) - (a.id === currentId));
}

const listNames = (names) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/**
 * Once, right after joining: where the club lives from now on (Juno, PR 3). The address loses its
 * ?joined straight away, so a reload or a later visit doesn't say it again.
 */
function joinedLine(club) {
  if (!new URLSearchParams(location.search).has('joined')) return null;
  history.replaceState(null, '', location.pathname);
  const line = h(
    'p',
    { class: 'first-gathering joined-line', role: 'status' },
    // The tab is "Clubs" on stoareads.com and "Club" on a club's own address (mobile.js tabBar, #297).
    h('span', {}, `You’re in ${club.name}. It’s always under ${hosted() ? 'Clubs' : 'Club'}.`),
    h(
      'button',
      { type: 'button', class: 'link-button first-gathering-close', 'aria-label': 'Dismiss', onclick: () => line.remove() },
      '×',
    ),
  );
  return line;
}

async function porch(session) {
  const me = session.member;
  const shelf = api('GET', '/api/books');
  const gatherings = api('GET', '/api/gatherings');
  // The club's code comes in alongside the club's reads, not before them.
  const parts = clubMod();
  const [
    { club, members, setup, bookOfMonth, bookOfMonthOnHome },
    { books, currentId },
    { votes },
    { upcoming, past },
    talk,
    round,
  ] = await Promise.all([
    readClub(),
    shelf,
    api('GET', '/api/votes'),
    gatherings,
    parts.then(({ roomHome }) =>
      roomHome(session, {
        title: 'Club talk',
        intro: 'Announcements, passages and talk for the whole club.',
        // Passages come from the book the club is reading (I-03: the server's current read).
        passageBook: shelf.then(({ books, currentId }) => books.find((b) => b.id === currentId) || null),
        // The next gathering's first saved discussion question, if the organizer has any.
        question: gatherings.then(({ upcoming }) => upcoming[0]?.questions?.[0] || null),
        // With a place already set, "Quick poll: where should we meet?" isn't offered (lifecycle #7).
        placeSet: gatherings.then(({ upcoming }) => Boolean(upcoming.find((g) => g.status !== 'cancelled')?.place)),
      }),
    ),
    // "Your own pick" (SPEC-CLUBS Part B): while a round is open, it takes the Next book card's place.
    parts.then(({ roundsHere, loadRound }) => (roundsHere(config) ? loadRound() : null)),
  ]);
  const { setupCard, firstGatheringLine, nextGatheringCard, roundCard, noRoundCard } = await parts;
  // The current read first, then later picks in the order they were chosen (I-03).
  const upNext = upNextInOrder(books, currentId);
  const openVotes = votes.filter((v) => v.status !== 'closed');
  const nominated = books.filter((b) => b.status === 'nominated').length;
  const label = labels();
  const alone = me.role === 'organizer' && members.length === 1;
  // The masthead's facts line shows this count on every club page; Home has the fresh one.
  memberCount(me, members.length);
  document.querySelector('.club-mast-facts')?.replaceChildren(...mastFacts(members.length, club.tagline).filter(Boolean));
  // SP-04: while the "Get your club going" steps show, they are the one guide on an empty Porch, so
  // the invite card and the empty sections' own buttons step aside.
  const settingUp = setup?.show === 'steps';
  render(
    joinedLine(club),
    // SPEC-CLUBS A2, stoareads.app: no banner. The masthead above already says "Your club", the name and the facts
    // line (Juno, #202 and #299), so the name stays here for screen readers, then the club's own line. A club's own
    // site keeps its banner.
    hosted()
      ? h(
          'section',
          { class: 'porch-head club-facts' },
          h('h1', { class: 'sr-only' }, club.name),
          // C4: the tagline is in the masthead.
        )
      : h(
          'section',
          { class: 'porch-head beam' },
          h('h1', {}, club.name),
          club.tagline ? h('p', { class: 'lede' }, club.tagline) : null,
          h(
            'p',
            { class: 'panel-facts' },
            // V-014: on a phone the members are this row of faces, not a list further down.
            h(
              'a',
              { href: '/members', 'data-link': true, class: 'panel-members' },
              h(
                'span',
                { class: 'avatar-stack', 'aria-hidden': 'true' },
                members.slice(0, 5).map((m) => avatar(m, 28)),
              ),
              `${members.length} ${members.length === 1 ? 'member' : 'members'}`,
            ),
            upNext[0] ? h('span', {}, 'Reading ', h('em', {}, upNext[0].title)) : null,
          ),
        ),
    h(
      'div',
      { class: 'porch-layout' },
      h(
        'div',
        { class: 'porch-main' },
        // UX-022: while the organizer is alone, inviting people is the only useful next step.
        setupCard(setup, { invite: (primary) => invitePanel(club, { inline: true, primary }), refresh: route }),
        alone && !settingUp ? invitePanel(club, { first: true }) : null,
        welcomeNote(club, me, members, { settingUp }),
        // W3-3: once, for a new member, before their first gathering.
        firstGatheringLine(me, upcoming),
        talk.room?.head,
        // With no gathering ever planned, the setup steps hold "Plan a gathering", so no empty card says it again
        // (C5, Juno's audit).
        settingUp && !setup.steps.gathering && !upcoming.length
          ? null
          : nextGatheringCard(session, upcoming, past, members.length),
        talk.room?.body,
        // C5: no "Stoa's book of the month" line when the club is already reading that very book.
        botmLine(bookOfMonthOnHome === false || settingUp || readingIt(upNext, bookOfMonth) ? null : bookOfMonth),
        installCard(),
        talk,
      ),
      h(
        'aside',
        { class: 'porch-aside' },
        (club.pickMode === 'organizer' ? [] : openVotes).map((v) =>
          h(
            'section',
            { class: 'card vote-callout' },
            h('h2', {}, 'A vote is open'),
            h('p', {}, v.title),
            h('a', { href: `/votes/${v.id}`, 'data-link': true, class: 'button' }, 'Cast your vote'),
          ),
        ),
        round
          ? roundCard(round, { timeZone: club.timezone, organizer: me.role === 'organizer' })
          : (!upNext.length && noRoundCard(club, me)) ||
              h(
                'section',
                { class: 'card up-next' },
                // S-A13: the same word as the "Reading …" line above, so one book isn't called two things.
                h('h2', {}, upNext.length === 1 ? 'Reading' : 'Next book'),
                upNext.length
                  ? h(
                      'ul',
                      { class: 'mini-books' },
                      upNext.map((b, i) =>
                        h(
                          'li',
                          {},
                          h(
                            'a',
                            { href: `/books/${b.id}`, 'data-link': true },
                            cover(b, 'M'),
                            h(
                              'span',
                              {},
                              i === 0 && upNext.length > 1 ? h('span', { class: 'eyebrow' }, 'Reading now') : null,
                              h('strong', {}, b.title),
                              h('span', { class: 'muted' }, byline(b)),
                            ),
                          ),
                        ),
                      ),
                    )
                  : settingUp && !setup.steps.book
                    ? h('p', { class: 'muted' }, 'Nothing picked yet.')
                    : club.pickMode === 'organizer'
                      ? h(
                          'p',
                          { class: 'muted' },
                          'Nothing picked yet. ',
                          me.role === 'organizer'
                            ? [h('a', { href: '/shelf/pick', 'data-link': true }, 'Pick the next book'), '.']
                            : verbD('An organizer picks it from the suggestions.', 'An organizer picks it from the pitches.'),
                        )
                      : h(
                          'p',
                          { class: 'muted' },
                          nominated
                            ? verbD(
                                `${nominated} ${nominated === 1 ? 'book' : 'books'} suggested so far. `,
                                `${nominated} ${nominated === 1 ? 'book is' : 'books are'} nominated. `,
                              )
                            : 'Nothing picked yet. ',
                          h(
                            'a',
                            // Nothing suggested yet: a button to the suggest sheet (lifecycle #1, Juno).
                            {
                              href: nominated ? '/shelf' : '/shelf/nominate',
                              'data-link': true,
                              class: nominated ? null : 'button secondary small',
                            },
                            nominated
                              ? verbD(
                                  `See ${nominated === 1 ? 'it' : 'them'} on the ${label.shelf.toLowerCase()}`,
                                  `Choose one on the ${label.shelf.toLowerCase()}`,
                                )
                              : verbD('Suggest a book', 'Nominate a book'),
                          ),
                          nominated ? '.' : null,
                        ),
              ),
        // P1 #6: no separate Discover link here. The Next book slot above is the action, and Discover is in the nav.
        membersCard(me, members),
      ),
    ),
  );
}

/** How many members the Porch shows before "See all" sends you to the Members page. */
const PORCH_MEMBERS = 6;

/** The Porch's glance at the club: the first few members, and the way to the Members page. */
function membersCard(me, members) {
  const organizer = me.role === 'organizer';
  const more = members.length - PORCH_MEMBERS;
  return h(
    'section',
    { class: 'card members', id: 'members' },
    h('h2', {}, 'Members', countTag(members.length)),
    h(
      'ul',
      { class: 'member-list' },
      members.slice(0, PORCH_MEMBERS).map((m) => memberCard(m, members)),
    ),
    h(
      'p',
      { class: 'members-more' },
      h(
        'a',
        { href: '/members', 'data-link': true },
        organizer ? 'Invite and manage members' : more > 0 ? `See all ${members.length}` : 'See everyone',
      ),
    ),
  );
}

/**
 * The Members page: everyone in the club, for everyone in it. Organizers also invite people here
 * (the invite link, or by email) and manage each member: a sign-in link, their role, removing them.
 */
async function membersPage(signedIn, view = 'both') {
  const roster = view !== 'about';
  const about = view !== 'members';
  const { club, members } = await api('GET', '/api/club');
  const blocks = signedIn.member.role === 'organizer' ? (await api('GET', '/api/blocks')).blocks : [];
  // Everyone, so "New" can tell a newcomer from the people who started the club.
  const me = { ...signedIn, clubMembers: members };
  const organizer = me.member.role === 'organizer';
  // Added by email and never signed in: only organizers see this, so they can send the link again.
  const waiting = members.filter((m) => m.invited);
  const joined = members.filter((m) => !m.invited);
  const groups = [
    rosterGroup(
      'Organizers',
      joined.filter((m) => m.role === 'organizer'),
      me,
      organizer,
    ),
    rosterGroup(
      'Everyone else',
      joined.filter((m) => m.role !== 'organizer'),
      me,
      organizer,
    ),
    rosterGroup(
      'Not signed in yet',
      waiting,
      me,
      organizer,
      config.site
        ? 'Added by email. Send them your invite link if they lost their email.'
        : 'Added by email. Send them a sign-in link if they lost theirs.',
    ),
  ];
  // A long list gets a filter, by name (and email, for organizers).
  const empty = h('p', { class: 'muted roster-empty', hidden: true }, 'No one by that name.');
  const filter =
    members.length > 8
      ? h('input', {
          type: 'search',
          class: 'roster-filter',
          placeholder: organizer ? 'Find by name or email' : 'Find by name',
          'aria-label': 'Find a member',
          oninput: (e) => {
            const q = e.target.value.trim().toLowerCase();
            for (const group of groups.filter(Boolean)) {
              let shown = 0;
              for (const row of group.querySelectorAll('li[data-find]')) {
                row.hidden = Boolean(q) && !row.dataset.find.includes(q);
                if (!row.hidden) shown++;
              }
              group.hidden = shown === 0;
            }
            empty.hidden = groups.some((g) => g && !g.hidden);
          },
        })
      : null;
  // The club's About (PLAN §4, PR 2): what the club is, then its people. Organizers also find the
  // invite and Club settings here; on a club's own address, other clubs are one line at the end.
  const others = config.home?.app ? (await yourClubs(signedIn.member)).filter((c) => !c.current).length : 0;
  render(
    h(
      'section',
      { class: 'narrow members-page about-page' },
      // stoareads.app: the masthead above already shows the name, so the page starts with its content and the
      // heading is for screen readers (Juno, SPEC-CLUBS A2). A club's own site keeps its heading.
      // C4: Members is its own page on stoareads.com.
      !hosted() ? h('h1', {}, club.name) : roster ? h('h1', {}, 'Members') : h('h1', { class: 'sr-only' }, `About ${club.name}`),
      !hosted() && club.tagline ? h('p', { class: 'lede' }, club.tagline) : null,
      about && club.welcome ? h('div', { class: 'prose note-md about-welcome' }, renderMarkdown(club.welcome, h)) : null,
      about && organizer
        ? h(
            'p',
            { class: 'club-settings-link' },
            h('a', { href: '/club/settings', 'data-link': true }, 'Club settings'),
            h('span', { class: 'hint' }, 'The club’s name, welcome note, look, a copy of everything, and deleting the club.'),
          )
        : null,
      roster && organizer ? invitePanel(club, { first: members.length === 1 }) : null,
      !roster
        ? h(
            'section',
            { class: 'about-members' },
            h('h2', { id: 'members' }, 'Members', countTag(members.length)),
            h(
              'p',
              {},
              h('a', { href: '/members', 'data-link': true }, organizer ? 'See everyone, invite and manage' : 'See everyone'),
            ),
          )
        : null,
      roster && !hosted() ? h('h2', { id: 'members' }, 'Members', countTag(members.length)) : null,
      roster
        ? h(
            'p',
            { class: 'muted' },
            organizer
              ? 'Everyone in the club sees this list. Only organizers see emails and can invite or manage.'
              : 'Everyone in the club. Tap a name to see their profile.',
          )
        : null,
      roster ? filter : null,
      roster ? groups : null,
      roster ? empty : null,
      roster && blocks.length ? (await keptOutMod()).keptOut(blocks) : null,
      others
        ? h(
            'p',
            { class: 'about-away' },
            h(
              'a',
              { href: config.home.app },
              `${others === 1 ? 'Your other club is' : `Your ${others} other clubs are`} on ${new URL(config.home.app).host}`,
            ),
          )
        : null,
    ),
  );
}

function rosterGroup(title, members, me, organizer, note) {
  if (!members.length) return null;
  return h(
    'section',
    { class: 'roster-group' },
    h('h3', {}, title, countTag(members.length)),
    note ? h('p', { class: 'hint' }, note) : null,
    h(
      'ul',
      { class: 'member-list roster' },
      members.map((m) => rosterRow(m, me, organizer)),
    ),
  );
}

const monthYear = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

/** An email with soft breaks after the @ and before each dot, so a narrow row wraps it there (Juno, VA13). */
export const emailBreaks = (email) => email.split(/(?<=@)|(?=\.)/).flatMap((part, i) => (i ? [h('wbr'), part] : [part]));

function rosterRow(m, me, organizer) {
  const isMe = m.id === me.member.id;
  // VA13 (Juno): the date never splits ("Nov 2026" stays together) when a narrow row wraps the line.
  const line = m.invited
    ? h('span', { class: 'nowrap' }, `Added ${monthYear(m.joinedAt)}`)
    : m.currentlyReading
      ? `Reading ${m.currentlyReading}`
      : h('span', { class: 'nowrap' }, `Joined ${monthYear(m.joinedAt)}`);
  return h(
    'li',
    { 'data-find': `${m.name} ${organizer ? m.email || '' : ''}`.toLowerCase() },
    h(
      'a',
      { href: `/members/${m.id}`, 'data-link': true, class: 'member' },
      avatar(m, 40),
      h(
        'span',
        {},
        h('strong', {}, m.name),
        isMe ? h('span', { class: 'badge' }, 'You') : null,
        !m.invited && isNew(m, me.clubMembers) ? h('span', { class: 'badge new' }, 'New') : null,
        h('span', { class: 'muted' }, line),
        organizer && m.email ? h('span', { class: 'muted email' }, ...emailBreaks(m.email)) : null,
      ),
    ),
    organizer && !isMe
      ? h(
          'button',
          {
            type: 'button',
            class: 'secondary small manage',
            'aria-label': `Manage ${m.name}`,
            onclick: () => manageSheet(m),
          },
          'Manage',
        )
      : null,
  );
}

/** An organizer's actions for one member: a sign-in link, their role, removing them. */
function manageSheet(member) {
  const status = h('p', { class: 'muted', role: 'status' });
  const organizer = member.role === 'organizer';
  const sheet = openSheet(
    member.name,
    h('p', { class: 'muted manage-who' }, [organizer ? 'Organizer' : 'Member', member.email].filter(Boolean).join(', ')),
    h(
      'ul',
      { class: 'sheet-list' },
      choice({
        icon: icon('person'),
        text: 'See their profile',
        href: `/members/${member.id}`,
      }),
      // On a hosted Stoa (many clubs) an account is its owner's alone: no sign-in links for others.
      config.site
        ? null
        : choice({
            icon: icon('link'),
            text: 'Copy a sign-in link',
            detail: 'For a new phone or a lost email. Works once, for a week.',
            onclick: async () => {
              const { url } = await api('POST', `/api/members/${member.id}/login-link`);
              status.textContent = (await copy(url))
                ? `Copied. Send it to ${member.name}.`
                : `Send ${member.name} this link: ${url}`;
            },
          }),
      choice({
        icon: icon('star'),
        text: organizer ? 'Remove as organizer' : 'Make an organizer',
        detail: organizer ? 'They stay in the club as a member.' : 'They can plan gatherings, invite and manage members.',
        onclick: async () => {
          try {
            await api('PATCH', `/api/members/${member.id}`, { role: organizer ? 'member' : 'organizer' });
            sheet.close();
            route();
          } catch (e) {
            status.textContent = e.message;
          }
        },
      }),
      choice({
        icon: icon('leave'),
        text: 'Remove from club',
        detail: 'Their reviews and posts stay.',
        danger: true,
        onclick: () => removeSheet(member),
      }),
    ),
    status,
  );
}

/** Removing someone: their reviews and posts stay; optionally, they can't come back with that email. */
function removeSheet(member) {
  const sheet = openSheet(
    `Remove ${member.name}?`,
    form(
      { class: 'remove-member', 'data-no-draft': true },
      [
        h('p', {}, `${member.name} is signed out and leaves the club. Their reviews and posts stay, under their name.`),
        member.email
          ? h(
              'label',
              { class: 'check' },
              h('input', { type: 'checkbox', name: 'block', 'aria-describedby': 'remove-block-hint' }),
              ' Don’t let them rejoin with this email',
            )
          : null,
        member.email
          ? h(
              'p',
              { class: 'hint', id: 'remove-block-hint' },
              'If they open an invite link, it says the link doesn’t work. Stoa keeps only a scrambled copy of the address. A second option appears below.',
            )
          : null,
        // SP-11: the block matches an email, so the old link would let them back in under another one.
        member.email
          ? h(
              'div',
              { class: 'remove-new-link', hidden: true },
              h(
                'label',
                { class: 'check' },
                h('input', { type: 'checkbox', name: 'newLink', checked: true, 'aria-describedby': 'remove-link-hint' }),
                ' Make a new invite link too',
              ),
              h(
                'p',
                { class: 'hint', id: 'remove-link-hint' },
                'Recommended, so they can’t rejoin under another email. Send the new link to anyone you still want to invite.',
              ),
            )
          : null,
        h(
          'div',
          { class: 'actions' },
          h('button', { type: 'submit', class: 'danger' }, 'Remove'),
          h('button', { type: 'button', class: 'secondary', onclick: () => sheet.close() }, 'Keep them'),
        ),
      ],
      async (data) => {
        const block = Boolean(data.block);
        const newLink = block && Boolean(data.newLink);
        await api('DELETE', `/api/members/${member.id}`, { block, newLink });
        sheet.close();
        if (newLink) tellNext(`${member.name} was removed. Your club has a new invite link; the old one no longer works.`);
        navigate('/members');
      },
    ),
  );
  // The new-link choice only matters when they're kept out.
  const blockBox = sheet.querySelector('input[name=block]');
  const linkRow = sheet.querySelector('.remove-new-link');
  if (blockBox && linkRow) blockBox.addEventListener('change', () => (linkRow.hidden = !blockBox.checked));
}

async function memberPage(me, id) {
  let member;
  try {
    ({ member } = await api('GET', `/api/members/${encodeURIComponent(id)}`));
  } catch (e) {
    render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, 'Member not found'),
        h('p', {}, h('a', { href: '/members', 'data-link': true }, 'All members')),
      ),
    );
    return;
  }
  const isMe = member.id === me.member.id;
  const organizer = me.member.role === 'organizer';
  const status = h('p', { class: 'muted', role: 'status' });

  const actions = [];
  // The form itself; held on a club's own address (door-hold.js), where it stays /me until Seph's yes.
  if (isMe)
    actions.push(h('a', { href: doorHeld() ? '/me' : '/me/edit', 'data-link': true, class: 'button' }, 'Edit your profile'));
  if (organizer && !isMe)
    actions.push(h('button', { type: 'button', class: 'secondary', onclick: () => manageSheet(member) }, 'Manage'));

  render(
    h(
      'section',
      { class: 'narrow profile' },
      h(
        'div',
        { class: 'profile-head' },
        avatar(member, 96),
        h('div', {}, h('h1', {}, member.name), member.role === 'organizer' ? h('span', { class: 'badge' }, 'Organizer') : null),
      ),
      member.bio ? h('p', { class: 'lede' }, member.bio) : null,
      h(
        'dl',
        { class: 'facts' },
        member.currentlyReading ? [h('dt', {}, 'Currently reading'), h('dd', {}, member.currentlyReading)] : null,
        member.readerHandle
          ? [
              h('dt', {}, 'Reading log'),
              h('dd', {}, h('a', { href: `/@${member.readerHandle}`, 'data-link': true }, `@${member.readerHandle}`)),
            ]
          : null,
        member.topics.length
          ? [
              h('dt', {}, 'Favorite topics'),
              h(
                'dd',
                {},
                h(
                  'ul',
                  { class: 'tags' },
                  member.topics.map((t) => h('li', {}, t)),
                ),
              ),
            ]
          : null,
        member.email ? [h('dt', {}, 'Email'), h('dd', {}, member.email)] : null,
        [
          h('dt', {}, 'Joined'),
          h('dd', {}, new Date(member.joinedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
        ],
      ),
      actions.length ? h('div', { class: 'actions' }, actions) : null,
      status,
    ),
  );
}

function profilePage(me) {
  const m = me.member;
  let photo = m.photo;
  const preview = h('div', { class: 'photo-preview' }, avatar(m, 96));
  // The browser's own file control looks different everywhere ("No f…sen"), so a button stands in.
  const pickLabel = h('span', {}, photo ? 'Change photo' : 'Add a photo');
  const fileInput = h('input', {
    type: 'file',
    accept: 'image/*',
    class: 'sr-only',
    onchange: async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const status = e.target.closest('form').querySelector('.form-status');
      status.textContent = '';
      status.classList.remove('error');
      try {
        photo = await resizePhoto(file);
      } catch (err) {
        status.textContent = err.message;
        status.classList.add('error');
        return;
      }
      preview.replaceChildren(avatar({ ...m, photo }, 96));
      pickLabel.textContent = 'Change photo';
    },
  });

  render(
    h(
      'section',
      { class: 'narrow' },
      h('p', { class: 'eyebrow' }, h('a', { href: yourPage(), 'data-link': true }, BASE ? 'My Shelf' : 'Your page')),
      h('h1', {}, 'Edit your profile'),
      form(
        { class: 'card' },
        [
          h(
            'div',
            { class: 'field photo-field' },
            preview,
            h('label', { class: 'button secondary photo-pick' }, fileInput, pickLabel),
          ),
          field('Name', h('input', { name: 'name', value: m.name, required: true, maxlength: 60 })),
          field(
            'Bio',
            h('textarea', { name: 'bio', maxlength: 500, rows: 3 }, m.bio || ''),
            me.club
              ? 'A line or two: what you like to read, how you found the club.'
              : 'A line or two about what you like to read.',
          ),
          field('Currently reading', h('input', { name: 'currentlyReading', value: m.currentlyReading || '', maxlength: 200 })),
          field(
            'Favorite topics',
            h('input', { name: 'topics', value: m.topics.join(', '), placeholder: 'History, science, biography' }),
            'Separate them with commas.',
          ),
          h('button', { type: 'submit' }, 'Save'),
        ],
        async (data, status) => {
          await api('PATCH', '/api/me', {
            ...data,
            photo,
            topics: data.topics
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
          });
          status.textContent = 'Saved';
        },
      ),
      h(
        'p',
        { class: 'hint' },
        'Your email, email updates, devices and signing out are in ',
        h('a', { href: '/settings', 'data-link': true }, 'Settings'),
        '.',
      ),
    ),
  );
}

// ---- Settings: email, email updates, devices, signing out -------------------------------------

async function settingsPage(me) {
  const organizer = me.club && me.member?.role === 'organizer';
  // UX-043: the club's only organizer can't leave or delete their account until someone else is one.
  // Both before the page is drawn, together, so the reading page card doesn't push Account down as it lands (UX-02).
  // The reading page card comes from its own small module, so Settings doesn't wait for My Shelf's modules
  // (sprint-6 speed-app: 4.9 s to the heading on a throttled phone). It's asked for here, with the page's other
  // reads, rather than with every first load (the first-load budget, test/first-load.test.js).
  const card = import('./reading-page.js');
  // The devices list's read starts with the others, not after the page is drawn (goal 6).
  const devices = api('GET', '/api/me/sessions');
  devices.catch(() => {});
  const [club, reader, { readingPageSection }] = await Promise.all([
    organizer ? api('GET', '/api/club').catch(() => null) : null,
    card.then((m) => m.readingPageReader()),
    card,
  ]);
  const others = club ? club.members.filter((m) => m.id !== me.member.id) : [];
  const lastOrganizer = organizer && others.length > 0 && !others.some((m) => m.role === 'organizer') ? others : null;
  // UX-042: a club's only member deletes the club first, in Club settings.
  const alone = Boolean(organizer && club && others.length === 0);
  render(
    h(
      'section',
      { class: 'narrow settings-page' },
      h('p', { class: 'eyebrow' }, 'Your account'),
      h('h1', {}, 'Settings'),
      // UX-044: the club's own settings live on their own page, under the club's About; this one is yours.
      h(
        'p',
        { class: 'club-settings-link' },
        h('a', { href: '/taste', 'data-link': true }, 'Your taste'),
        h('span', { class: 'hint' }, 'Rate what you’ve read, the subjects you like, the ranking’s dials, and a reset.'),
      ),
      // Your reading page moved here from My books (SPEC-LIBRARY §10.4); My books links to it.
      readingPageSection(me, reader),
      accountSection(me, lastOrganizer, alone),
    ),
  );
  loadDevices(devices);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

/** Organizers: the club's name, welcome note, look and export, apart from their own settings (UX-044). */
async function clubSettingsPage(me) {
  if (me.member?.role !== 'organizer') return navigate('/settings');
  const [theClub, nextBook, look, club, lobby, image, readFormat] = await Promise.all([
    clubSection(),
    nextBookSection(),
    // The club's look is edited only on its own address (Seph, Nov 11): stoareads.com's Club settings leaves it out.
    hosted() ? null : clubLookSection(navigate).catch(() => null),
    api('GET', '/api/club'),
    lobbyMod(),
    hosted() ? clubImageMod().catch(() => null) : null,
    readFormatMod().catch(() => null),
  ]);
  render(
    h(
      'section',
      { class: 'narrow settings-page' },
      // C3: the masthead names the club.
      hosted() ? null : h('p', { class: 'eyebrow' }, me.club.name),
      h('h1', {}, 'Club settings'),
      h(
        'p',
        { class: 'muted' },
        'Only organizers see this page. Your own email, password and sign-ins are in ',
        h('a', { href: '/settings', 'data-link': true }, 'Settings'),
        '.',
      ),
      setupAgain(club.setup),
      theClub,
      // C1 (Seph, 23:53 UTC Nov 23 2026): the club's photo or logo on stoareads.com too. Its colours and fonts stay
      // in the full look editor below, on the club's own address only.
      image ? image.clubImageSection(club.club) : null,
      // Public or private: only on a hosted Stoa's own address, where Explore lists public clubs.
      config.site && !config.home ? whoCanJoinSection(club.club, lobby) : null,
      readFormat ? readFormat.readFormatSection(club.club) : null,
      nextBook,
      look,
      // Only for a club that can ever count: never Books & Bourbon (cltbb.com) or a QA club (club-count-rules.js).
      club.club.countable ? countSection(club.club) : null,
      botmSection(club.club),
      deleteClub(club.club, club.members.length - 1),
    ),
  );
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

/** True when one of the club's up-next books is this book (by its Stoa id, else by its title). */
function readingIt(upNext, book) {
  if (!book?.id) return false;
  const title = (t) =>
    String(t || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return upNext.some((b) => b.pickId === book.id || (book.title && title(b.title) === title(book.title)));
}

/**
 * Stoa's book of the month on club home (SPEC-BOOK-OF-MONTH §4a): one quiet line under the next gathering, in the
 * club's own type. No cover and no card, so it never competes with the club's own read. Null when there's no book this
 * month or the organizer turned it off (bookOfMonthOnHome false; the book step still offers it).
 */
function botmLine(book) {
  if (!book?.id || !book.title) return null;
  return h(
    'p',
    { class: 'botm-line muted small' },
    'Stoa’s book of the month: ',
    h('a', { href: onSite(`/book/${encodeURIComponent(book.id)}/`) }, h('em', {}, curly(book.title))),
  );
}

/** "Show Stoa’s book of the month on club home" (SPEC-BOOK-OF-MONTH §4a): the organizer's switch, on by default. */
function botmSection(club) {
  const status = h('span', { class: 'invite-status', role: 'status' });
  return h(
    'section',
    { class: 'card', id: 'book-of-month', 'aria-labelledby': 'book-of-month-title' },
    h('h2', { id: 'book-of-month-title' }, 'Stoa’s book of the month'),
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: club.showBookOfMonth !== false,
        onchange: async (e) => {
          try {
            await api('PUT', '/api/club/book-of-month', { show: e.target.checked });
            clubRead = null;
            status.classList.remove('invite-status-error');
            status.setAttribute('role', 'status');
            status.textContent = 'Saved.';
          } catch (err) {
            e.target.checked = !e.target.checked;
            status.classList.add('invite-status-error');
            status.setAttribute('role', 'alert');
            status.textContent = err.message;
          }
        },
      }),
      ' Show Stoa’s book of the month on club home',
    ),
    h('p', { class: 'hint' }, 'One line under the next gathering.'),
    status,
  );
}

/** "Let Stoa count our shelf" (SPEC-IN-CLUBS-BATCH §1): the organiser's switch, off until turned on. */
function countSection(club) {
  const status = h('span', { class: 'invite-status', role: 'status' });
  return h(
    'section',
    { class: 'card', id: 'in-clubs', 'aria-labelledby': 'in-clubs-title' },
    h('h2', { id: 'in-clubs-title' }, 'Count our shelf on Stoa'),
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: club.allowCount === true,
        onchange: async (e) => {
          try {
            await api('PUT', '/api/club/count', { allow: e.target.checked });
            status.classList.remove('invite-status-error');
            status.setAttribute('role', 'status');
            status.textContent = 'Saved.';
          } catch (err) {
            e.target.checked = !e.target.checked;
            status.classList.add('invite-status-error');
            status.setAttribute('role', 'alert');
            status.textContent = err.message;
          }
        },
      }),
      ' Let Stoa count our reads (no names)',
    ),
    h(
      'p',
      { class: 'hint' },
      'Book pages can say “In 3+ clubs” once several clubs have read a book. Only books the club has read or is reading count, and only for members who turn on their own switch in Settings. Takes effect within a day.',
    ),
    status,
  );
}

/** After "Hide this" on the Porch's setup steps, a way to bring them back (SP-04). */
function setupAgain(setup) {
  if (!setup?.canShowAgain) return null;
  const status = h('span', { class: 'invite-status', role: 'status' });
  const button = h(
    'button',
    {
      type: 'button',
      class: 'link-button',
      onclick: async () => {
        button.disabled = true;
        status.textContent = '';
        try {
          await api('PUT', '/api/club/setup', { hidden: false });
          navigate(paths(hosted()).club);
        } catch (e) {
          button.disabled = false;
          status.textContent = e.message || 'That didn’t work. Try again.';
        }
      },
    },
    'Show them again',
  );
  // Worded so it's true however the steps were hidden (by the organizer, or after all three were done).
  return h('p', { class: 'setup-again' }, 'The setup steps are hidden on Home. ', button, status);
}

/**
 * Organizers can delete the club, for everyone in it. Confirmed by typing the club's name, after
 * saying plainly what goes and what happens to the other members.
 */
function deleteClub(club, others) {
  const people = others === 1 ? '1 other member' : `${others} other members`;
  return h(
    'details',
    { class: 'card delete-account delete-club', id: 'delete-club', open: location.hash === '#delete-club' },
    h('summary', {}, 'Delete the club'),
    h(
      'p',
      {},
      `This deletes ${club.name} for everyone: its books, votes, gatherings, reviews and talk, and its invite link. It can’t be undone.`,
    ),
    others
      ? h(
          'p',
          { class: 'delete-club-people' },
          config.site
            ? `${club.name} has ${people}. Members who have signed in with a confirmed email are told you deleted it. Everyone keeps their Stoa account and their own books.`
            : `${club.name} has ${people}. Members who have signed in with a confirmed email are told you deleted it. Everyone is signed out, and this Stoa will have no club.`,
        )
      : null,
    h(
      'p',
      { class: 'muted' },
      config.site
        ? 'Your account and your own books stay. Want a copy of the club first? Use Download everything above.'
        : 'You’ll be signed out. Want a copy of the club first? Use Download everything above.',
    ),
    form(
      { 'data-no-draft': true },
      [
        field('Type the club’s name to confirm', h('input', { name: 'confirm', autocomplete: 'off', required: true })),
        h('button', { type: 'submit', class: 'danger' }, others ? 'Delete the club for everyone' : 'Delete the club'),
      ],
      async ({ confirm: name }) => {
        await api('DELETE', '/api/club', { confirm: name });
        location.assign('/');
      },
    ),
  );
}

/**
 * A Markdown note box that grows with its text, with a Preview of how members will see it.
 * Mobile-first: one box at a time, the toggle at the thumb's end of the row.
 */
function noteEditor({ name, value, maxlength }) {
  const box = autoGrow(h('textarea', { name, rows: 5, maxlength, spellcheck: true }, value));
  const preview = h('div', { class: 'note-preview prose note-md', hidden: true, 'aria-live': 'polite' });
  const toggle = h('button', { type: 'button', class: 'link-button', 'aria-pressed': 'false' }, 'Preview');
  toggle.addEventListener('click', () => {
    const showing = preview.hidden;
    if (showing) {
      const parts = renderMarkdown(box.value, h);
      preview.replaceChildren(...(parts.length ? parts : [h('p', { class: 'muted' }, 'Nothing to preview yet.')]));
      preview.style.minHeight = `${box.offsetHeight}px`;
    }
    preview.hidden = !showing;
    box.hidden = showing;
    toggle.textContent = showing ? 'Edit' : 'Preview';
    toggle.setAttribute('aria-pressed', String(showing));
    if (!showing) box.focus();
  });
  return h(
    'div',
    { class: 'note-editor' },
    box,
    preview,
    h(
      'div',
      { class: 'note-editor-bar' },
      h('span', { class: 'hint' }, 'Markdown works: **bold**, *italic*, - lists, [links](https://…)'),
      toggle,
    ),
  );
}

/** Organizers: the club's name, tagline, time zone and welcome note, and a copy of everything. */
async function clubSection() {
  const { club } = await api('GET', '/api/club');
  const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [club.timezone];
  if (!zones.includes(club.timezone)) zones.unshift(club.timezone);
  return h(
    'section',
    { class: 'settings-section the-club', id: 'the-club' },
    h('h2', {}, 'The club'),
    form(
      {},
      [
        field('Name', h('input', { name: 'name', value: club.name, maxlength: 80, required: true })),
        field('Tagline', h('input', { name: 'tagline', value: club.tagline || '', maxlength: 140 }), 'One line under the name.'),
        field(
          'Time zone',
          h(
            'select',
            { name: 'timezone' },
            zones.map((z) => h('option', { value: z, selected: z === club.timezone }, z.replace(/_/g, ' '))),
          ),
          'Dates in emails and calendar files use it.',
        ),
        field(
          'Welcome note',
          noteEditor({ name: 'welcome', value: club.welcome || '', maxlength: 2000 }),
          'New members see it on Home for their first month. When you meet, what you read, what to bring.',
        ),
        h('button', { type: 'submit', class: 'secondary' }, 'Save'),
      ],
      async (data, status) => {
        await api('PATCH', '/api/club', data);
        status.textContent = 'Saved';
      },
    ),
    h(
      'p',
      { class: 'hint export-line' },
      h('a', { href: '/api/club/export', download: '' }, 'Download everything'),
      ': members, books, gatherings, reviews and talk, as a JSON file you can keep or move.',
    ),
  );
}

/** Organizers: whether the club is listed on Explore for anyone to join, or private (invite only). */
function whoCanJoinSection(club, { visibilityChoice }) {
  return h(
    'section',
    { class: 'settings-section who-can-join', id: 'who-can-join' },
    h('h2', {}, 'Who can join'),
    form(
      {},
      [visibilityChoice(club.visibility)],
      async (data, status) => {
        await api('PATCH', '/api/club', { visibility: data.visibility });
        status.textContent = data.visibility === 'public' ? 'Saved. Your club is on Explore.' : 'Saved. Your club is private.';
      },
      true,
    ),
  );
}

/** Organizers: how the club chooses its next book, by vote or by an organizer's pick. */
async function nextBookSection() {
  const { club } = await api('GET', '/api/club');
  const option = (value, title, detail) =>
    h(
      'label',
      { class: 'check pick-mode' },
      h('input', { type: 'radio', name: 'pickMode', value, checked: club.pickMode === value }),
      h('span', {}, h('strong', {}, title), h('span', { class: 'hint' }, detail)),
    );
  return h(
    'section',
    { class: 'settings-section next-book', id: 'next-book' },
    h('h2', {}, 'Choosing the next book'),
    form(
      {},
      [
        h(
          'fieldset',
          { class: 'pick-modes' },
          h('legend', { class: 'sr-only' }, 'How the club chooses its next book'),
          option(
            'vote',
            'Members vote',
            verbD(
              'Anyone suggests books, and an organizer opens a ranked vote.',
              'Anyone nominates books, and an organizer opens a ranked vote.',
            ),
          ),
          option(
            'organizer',
            'An organizer picks',
            verbD(
              'Members suggest books, often at the gathering, and an organizer picks. No voting.',
              'Members pitch books, often at the gathering, and an organizer chooses. No voting.',
            ),
          ),
        ),
      ],
      async (data, status) => {
        await api('PATCH', '/api/club', { pickMode: data.pickMode });
        pickMode = data.pickMode;
        status.textContent = 'Saved';
      },
      true,
    ),
  );
}

const EMAIL_KINDS = {
  gatherings: 'Gathering dates and reminders',
  rsvp: 'A nudge when you haven’t said if you’re coming',
  announcements: 'Announcements from organizers',
  votes: 'New votes on the next book',
};

function emailUpdatesCard(m, clubName) {
  if (!config.email)
    return h(
      'section',
      { class: 'card' },
      h('h2', {}, 'Email updates'),
      h(
        'p',
        { class: 'muted' },
        'This Stoa doesn’t send email yet, so there’s nothing to switch off. Everything is here in the app.',
      ),
    );
  const prefs = m.emailPrefs || {};
  const kinds = h(
    'fieldset',
    { class: 'email-kinds', disabled: m.emailUpdates === false },
    h('legend', { class: 'sr-only' }, 'Which emails'),
    Object.entries(EMAIL_KINDS).map(([kind, label]) =>
      h(
        'label',
        { class: 'check' },
        h('input', { type: 'checkbox', name: `kind-${kind}`, checked: prefs[kind] !== false }),
        ` ${label}`,
      ),
    ),
  );
  return form(
    { class: 'card' },
    [
      h('h2', {}, 'Email updates'),
      h(
        'label',
        { class: 'check' },
        h('input', {
          type: 'checkbox',
          name: 'emailUpdates',
          checked: m.emailUpdates !== false,
          onchange: (e) => (kinds.disabled = !e.target.checked),
        }),
        ' ',
        h('strong', {}, `Email me about ${clubName}`),
      ),
      kinds,
      h(
        'p',
        { class: 'hint' },
        m.email
          ? `They go to ${m.email}. Sign-in links and email confirmations always come, because you asked for them.`
          : 'Add your email above to get them.',
      ),
      h('button', { type: 'submit', class: 'secondary' }, 'Save'),
    ],
    async (data, status) => {
      // With email off the kinds are greyed out (and left out of the form), so keep them as they were.
      await api('PATCH', '/api/me', {
        emailUpdates: Boolean(data.emailUpdates),
        ...(data.emailUpdates
          ? { emailPrefs: Object.fromEntries(Object.keys(EMAIL_KINDS).map((k) => [k, Boolean(data[`kind-${k}`])])) }
          : {}),
      });
      status.textContent = 'Saved';
    },
  );
}

/**
 * "Count books from {club}" (SPEC-IN-CLUBS-BATCH §1): this membership's own switch, off until turned on. A sharing
 * choice, so it sits in Settings by the club's emails (Juno, #469). Only for a club that can ever count (the server's
 * countable): never Books & Bourbon (cltbb.com) or a QA club.
 */
function countBooksCard(m, clubName) {
  const status = h('span', { class: 'invite-status', role: 'status' });
  return h(
    'section',
    { class: 'card', id: 'in-clubs', 'aria-labelledby': 'in-clubs-title' },
    h('h2', { id: 'in-clubs-title' }, 'Count my books on Stoa'),
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: m.countBooks === true,
        onchange: async (e) => {
          try {
            const r = await api('PATCH', '/api/me/club-count', { count: e.target.checked });
            m.countBooks = r.count;
            status.classList.remove('invite-status-error');
            status.setAttribute('role', 'status');
            status.textContent = 'Saved.';
          } catch (err) {
            e.target.checked = !e.target.checked;
            status.classList.add('invite-status-error');
            status.setAttribute('role', 'alert');
            status.textContent = err.message;
          }
        },
      }),
      ` Count books from ${clubName} in Stoa’s “In clubs” lines`,
    ),
    h(
      'p',
      { class: 'hint' },
      'Book pages can say “In 3+ clubs” once several clubs have read a book. Stoa shares only that count, never your name or ratings. Takes effect within a day.',
    ),
    status,
  );
}

function accountSection(me, lastOrganizer, alone) {
  const m = me.member;
  return h(
    'section',
    // Each part is its own h2 under the page's h1 (R3-68), so the old hidden "Your account" heading went.
    { class: 'account', 'aria-label': 'Your account' },
    emailCard(m),
    passwordCard(m),
    me.club ? emailUpdatesCard(m, me.club.name) : null,
    me.club && m.countable ? countBooksCard(m, me.club.name) : null,
    (config.providers || []).some((p) => PROVIDER_NAMES[p])
      ? (() => {
          const slot = h('div', { hidden: true });
          signInWithMod().then((m) => slot.replaceWith(m.signInWithCard({ config, PROVIDER_NAMES, providerIcon }) || ''));
          return slot;
        })()
      : null,
    h(
      'section',
      { class: 'card devices', 'aria-labelledby': 'devices-title' },
      h('h2', { id: 'devices-title' }, 'Where you’re signed in'),
      h('ul', { class: 'device-list', 'data-devices': true }, h('li', { class: 'muted' }, 'Loading…')),
      h('p', { class: 'muted', role: 'status', 'data-devices-status': true }),
      h('p', { class: 'hint' }, 'A device signs out on its own after 90 days away.'),
      anotherDevice(),
    ),
    h(
      'div',
      { class: 'actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'secondary',
          onclick: signOut,
        },
        'Sign out',
      ),
      me.club &&
        !lastOrganizer &&
        !alone &&
        h(
          'button',
          {
            type: 'button',
            class: 'danger',
            onclick: async (e) => {
              const keep = config.site ? ' Your account and your own books stay.' : '';
              if (
                !confirm(`Leave ${me.club.name}? Your reviews and posts stay, and the club’s invite link brings you back.${keep}`)
              )
                return;
              try {
                await api('DELETE', `/api/members/${m.id}`);
                tellNext(`You left ${me.club.name}.`);
                // A full load: this browser may now be in another of your clubs, with its own look.
                location.assign('/');
              } catch (err) {
                e.target.after(h('p', { class: 'form-status error', role: 'status' }, err.message));
              }
            },
          },
          'Leave the club',
        ),
    ),
    lastOrganizer ? handOver(lastOrganizer) : null,
    alone ? h('div', { class: 'hand-over' }, h('p', {}, aloneNote(me))) : null,
    deleteAccount(),
  );
}

/**
 * UX-043: said up front, instead of after a confirm or the delete warning. Choosing an organizer happens on the
 * Members page (Manage), so the note links there and no longer lists every member (Juno, R3-68).
 */
function handOver() {
  return h(
    'div',
    { class: 'hand-over' },
    h(
      'p',
      {},
      'You’re the club’s only organizer. To leave the club, make someone else an organizer first: on the ',
      membersListLink(),
      ', choose Manage next to their name, then Make an organizer. Or, to close the club for everyone, delete it in ',
      h('a', { href: '/club/settings#delete-club', 'data-link': true }, 'Club settings'),
      '.',
    ),
  );
}

/** Erasing your account, tucked away and confirmed, unlike leaving. */
/** The Members page, where each member's Manage (and Make an organizer) is. */
const membersListLink = () => h('a', { href: '/members', 'data-link': true }, 'Members page');

/** UX-042: what the club's only member does first, to leave it or delete their account. */
const aloneNote = (me) => [
  `You’re the only member of ${me.club.name}. To leave it, delete the club first, in `,
  h('a', { href: '/club/settings#delete-club', 'data-link': true }, 'Club settings'),
  '.',
];

/**
 * Deleting your account is its own page now, with four steps (SPEC-DELETE-ACCOUNT, sprint 6): a quiet link at the
 * very bottom of Settings. Leaving a club, handing over and closing a club are all offered there too.
 */
function deleteAccount() {
  return h('p', { class: 'delete-account-link' }, h('a', { href: '/settings/delete', 'data-link': true }, 'Delete my account'));
}

function emailCard(m) {
  const pending = m.pendingEmail
    ? h(
        'p',
        { class: 'pending-email' },
        `Waiting for you to confirm ${m.pendingEmail}. Open the link we sent there. `,
        h(
          'button',
          {
            type: 'button',
            class: 'link-button',
            onclick: async () => {
              await api('DELETE', '/api/me/email/pending');
              route();
            },
          },
          'Cancel',
        ),
      )
    : null;
  // A typed address gets no club email until its owner proves it by opening a link sent there.
  const unconfirmed =
    config.email && m.email && m.emailConfirmed === false && !m.pendingEmail
      ? h(
          'p',
          { class: 'pending-email' },
          'Confirm this address to get reminders. ',
          h(
            'button',
            {
              type: 'button',
              class: 'link-button',
              onclick: async (e) => {
                const button = e.currentTarget;
                button.disabled = true;
                try {
                  await api('POST', '/api/me/email', { email: m.email });
                  // The page comes back with "Waiting for you to confirm …": focus it, so it's announced.
                  await route();
                  const line = document.querySelector('.pending-email');
                  line?.setAttribute('tabindex', '-1');
                  line?.focus();
                } catch (err) {
                  button.disabled = false;
                  button.after(h('span', { class: 'error', role: 'alert' }, ` ${err.message}`));
                }
              },
            },
            'Send the link',
          ),
        )
      : null;
  return form(
    { class: 'card' },
    [
      h('h2', {}, 'Email'),
      field(
        'Email address',
        h('input', { name: 'email', type: 'email', autocomplete: 'email', value: m.email || '' }),
        config.email
          ? 'Only organizers see it. Used for sign-in links and reminders. A new address works once you confirm it.'
          : 'Only organizers see it. Your organizer can use it to find you.',
      ),
      unconfirmed,
      pending,
      h('button', { type: 'submit', class: 'secondary' }, 'Update email'),
    ],
    async ({ email }, status) => {
      const res = await api('POST', '/api/me/email', { email });
      if (res.pendingEmail) {
        status.textContent = `Check ${res.pendingEmail} for a link to confirm it. Until then, we keep using ${res.email || 'no address'}.`;
      } else status.textContent = res.email ? 'Saved' : 'Email removed';
    },
  );
}

/** Set, change or remove your password. Changing one asks for the current one, unless you just signed in. */
function passwordCard(m) {
  const has = m.hasPassword;
  const current = has
    ? field(
        'Current password',
        h('input', { name: 'currentPassword', type: 'password', autocomplete: 'current-password', maxlength: 200 }),
        'Forgot it? Sign out, sign in another way, and you can set a new one here without it for 15 minutes.',
      )
    : null;
  return form(
    { class: 'card password-card', 'aria-labelledby': 'password-title' },
    [
      h('h2', { id: 'password-title' }, 'Password'),
      h(
        'p',
        { class: 'hint' },
        has
          ? 'You can sign in with your email and password.'
          : m.email
            ? 'Optional. Sign in with your email and a password instead of an emailed link.'
            : 'Add your email above first: you sign in with your email and password.',
      ),
      h('input', { type: 'email', name: 'username', autocomplete: 'username', value: m.email || '', hidden: true }),
      current,
      m.email || has ? newPasswordField(has ? 'New password' : 'Password', 'At least 8 characters.') : null,
      h(
        'div',
        { class: 'actions' },
        m.email || has ? h('button', { type: 'submit', class: 'secondary' }, has ? 'Change password' : 'Set password') : null,
        has
          ? h(
              'button',
              {
                type: 'button',
                class: 'link-button',
                onclick: async (e) => {
                  const el = e.target.closest('form');
                  const status = el.querySelector('.form-status');
                  try {
                    await api('DELETE', '/api/me/password', { currentPassword: el.currentPassword?.value || undefined });
                    route();
                  } catch (err) {
                    status.textContent = err.message;
                    status.classList.add('error');
                  }
                },
              },
              'Stop using a password',
            )
          : null,
      ),
    ],
    async ({ password, currentPassword }, status) => {
      if (!password) throw new Error('Type the new password');
      await api('POST', '/api/me/password', { password, currentPassword: currentPassword || undefined });
      status.textContent = has ? 'Password changed. Your other devices are signed out.' : 'Password set.';
      if (!has) setTimeout(route, 1200);
      else loadDevices();
    },
  );
}

function anotherDevice() {
  const out = h('div', { class: 'login-code', 'aria-live': 'polite' });
  return h(
    'div',
    { class: 'another-device' },
    h(
      'button',
      {
        type: 'button',
        onclick: async () => {
          try {
            const { code } = await api('POST', '/api/me/login-code');
            out.replaceChildren(
              h(
                'p',
                {},
                'On your other device, open ',
                h('strong', {}, location.host),
                ', choose “Sign in with a code” and type:',
              ),
              h('p', { class: 'code' }, code),
              h('p', { class: 'muted' }, 'It works once, for the next 10 minutes.'),
            );
            loadDevices();
          } catch (e) {
            out.replaceChildren(h('p', { class: 'form-status error' }, e.message));
          }
        },
      },
      'Sign in on another device',
    ),
    out,
  );
}

async function loadDevices(ahead = null) {
  const list = document.querySelector('[data-devices]');
  const status = document.querySelector('[data-devices-status]');
  if (!list) return;
  let sessions;
  try {
    ({ sessions } = await (ahead || api('GET', '/api/me/sessions')));
  } catch (e) {
    list.replaceChildren(h('li', { class: 'muted' }, e.message));
    return;
  }
  const when = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const others = sessions.filter((s) => !s.current);
  const rows = [
    ...sessions.map((s) =>
      h(
        'li',
        {},
        h(
          'span',
          {},
          h('strong', {}, s.device),
          s.current ? h('span', { class: 'badge' }, 'This device') : null,
          h('span', { class: 'muted' }, s.current ? `Signed in ${when(s.signedInAt)}` : `Last here ${when(s.lastSeenAt)}`),
        ),
        s.current
          ? null
          : h(
              'button',
              {
                type: 'button',
                class: 'secondary small',
                'aria-label': `Sign out ${s.device}`,
                onclick: async () => {
                  await api('DELETE', `/api/me/sessions/${s.id}`);
                  status.textContent = `Signed out ${s.device}.`;
                  loadDevices();
                },
              },
              'Sign out',
            ),
      ),
    ),
    others.length > 1
      ? h(
          'li',
          { class: 'device-all' },
          h(
            'button',
            {
              type: 'button',
              class: 'secondary small',
              onclick: async () => {
                const { ended } = await api('POST', '/api/me/sessions/sign-out-others');
                status.textContent = `Signed out ${ended} other ${ended === 1 ? 'device' : 'devices'}.`;
                loadDevices();
              },
            },
            'Sign out all other devices',
          ),
        )
      : null,
  ];
  list.replaceChildren(...rows.filter(Boolean));
}

// ---- Router -----------------------------------------------------------------------------------

/** The page's own name for its tab title, or null to use the page's heading. */
function pageName(path, me) {
  const label = labels();
  if (!me) return null;
  if (path === '/') return me.club && !hosted() ? label.home : 'Home';
  return (
    {
      '/discover': 'Find a book',
      '/for-you': 'For you',
      '/society': 'The Stoa Society',
      '/me': 'Your page',
      '/me/edit': 'Edit your profile',
      '/me/shelf': myShelf(),
      '/me/import': 'Import your books',
      '/settings': 'Settings',
      '/settings/delete': 'Delete your account',
      '/taste': 'Your taste',
      '/club/settings': 'Club settings',
      '/help': 'Help',
      '/clubs/new': 'Start a club',
      '/clubs/join': 'Join another club',
      '/explore': 'Find a club',
      '/gatherings': label.gatherings,
      '/gatherings/new': 'Plan a gathering',
      '/shelf': label.shelf,
      '/shelf/nominate': 'Suggest a book',
      '/shelf/pick': 'Pick the next book',
      '/shelf/own': 'Pick your book',
      '/rankings': 'Rankings',
      '/members': hosted() ? 'Members' : 'About',
      '/club/about': 'About',
      '/club': label.home,
      '/home': 'Home',
    }[path] || null
  );
}

/** Every page gets its own tab title, page first ("Shelf, Porch Readers"), so tabs, history and
    screen readers can tell pages apart (WCAG 2.4.2). Signed out, the app's name and tagline. */
function setTitle(path, me) {
  // An invite keeps the one the server gave it ("Join Elm Street Readers on Stoa"); a reader's page
  // and a public club's page set their own (S-A10).
  if (path.startsWith('/join/') || path.startsWith('/@') || path.startsWith('/%40') || path.startsWith('/explore/')) return;
  if (!me) {
    // UX-04: the hosted door is the sign-in page at / and /login alike (the router moves /login to /), so its tab
    // says what it is, as .com /sign-in does.
    if (config.site && !config.home && document.querySelector('.hosted-welcome #welcome')) {
      document.title = 'Sign in to StoaReads';
      return;
    }
    // Signed out, home is the app's name and tagline; any other page leads with its heading (S-A05).
    const tagline = appTagline();
    // P2 10: /explore is "Find a club" in the tab whether signed in or out; its h1 says what's on it.
    const heading =
      innerPath(location.pathname) === '/explore'
        ? 'Find a club'
        : location.pathname !== '/' && document.querySelector('main h1')?.textContent.replace(/\u00AD/g, '');
    if (BASE) return void (document.title = oneTitle(heading || ''));
    document.title = heading
      ? titleFor(heading, appName())
      : tagline
        ? `${appName()}, ${tagline.replace(/^A /, 'a ')}`
        : `${appName()}: ${SHARE_LINE}`;
    return;
  }
  const here = innerPath(location.pathname);
  const page = pageName(shelfMove(here) || here, me) ?? document.querySelector('main h1')?.textContent.replace(/\u00AD/g, '');
  if (BASE) {
    // UX-11: on stoareads.com a club's room keeps its club (its home is the club's name alone); every other page names
    // none. The club's row is drawn on its rooms only.
    const club = document.querySelector('.club-nav:not(.club-nav-hold)') && me.club?.name;
    // The club's home is its name alone; / without a club is .com's own home title.
    const home = club ? page === labels().home || page === 'Home' : innerPath(location.pathname) === '/';
    document.title = oneTitle(home ? '' : page, club || '');
    return;
  }
  document.title = titleFor(page, me.club?.name || appName());
}

// The page in flight and the draws since the latest one finished: a page tapped again while it is still on its way is
// not started twice, and an older page that draws over a newer one hands the screen back to it (Vera, #387).
let routingTo = null;
let renders = 0;
let settledRenders = 0;
let settledToken = 0;

async function route() {
  const token = (routeToken += 1);
  clubRead = null; // each page reads the club afresh
  // After the first page, every page has the page stylesheets before it draws (pageCss).
  if (firstSettled) {
    // A move made while the sheets are still coming says it's on its way, past a blink (Juno on #463).
    const main = document.querySelector('main');
    const slow = setTimeout(() => main?.setAttribute('aria-busy', 'true'), 150);
    await pageCss();
    clearTimeout(slow);
    main?.removeAttribute('aria-busy');
    if (token !== routeToken) return; // a newer page was asked for meanwhile
  }
  rendersAtRoute = renders;
  // The browser restores the scroll on Back, except on My books, which sets this itself (reading.js).
  try {
    history.scrollRestoration = 'auto';
  } catch {}
  // The older invite link, /join#<code> (invite.js), opens the same page as /join/<code>.
  const legacy = location.pathname.replace(/\/+$/, '') === '/join' && location.hash.match(/^#([A-Za-z0-9]+)$/);
  if (legacy) history.replaceState(null, '', `/join/${legacy[1]}`);
  // My books moved to My Shelf: an old address takes its new one before anything reads it (routes.js shelfMove). A club's
  // own address too, since Seph's yes (12:17 UTC Nov 14); SHELF_ON_CLUB_SITES false holds it there again.
  const shelfMoved = (SHELF_ON_CLUB_SITES || !config.home) && shelfMove(location.pathname);
  if (shelfMoved) history.replaceState(history.state, '', shelfMoved + location.search + location.hash);
  const address = location.pathname;
  // One site: an address the shell has moved to that isn't one of its own pages is the site's, so load it from there.
  // The address is this page's own, so it is this origin's by construction; only its path, query and hash are used.
  if (BASE && !oneSitePage(address)) return location.replace(address + location.search + location.hash);
  // One site: a club page's address is /clubs/<id>/…; inside the app it is the same page it always was.
  // Either shelf address draws the one shelf page: the pages below know it as /me/shelf.
  const path = shelfMove(innerPath(address)) || innerPath(address);
  const replayed = fromHistory;
  fromHistory = false;
  routingTo = address + location.search;
  try {
    await routeTo(path, replayed, addressClub(address));
  } finally {
    if (token === routeToken) {
      setTitle(path, routedAs);
      // A member who opened another page first gets the club's code once the browser is idle, so the first tap into
      // the club doesn't wait for it (club-pages.js, through clubMod, which keeps it).
      if (routedAs?.club) warmClub();
      routingTo = null;
      settledRenders = renders;
      settledToken = token;
    } else if (renders > settledRenders && routeToken === settledToken) {
      // This older page drew after the newer one had finished: draw the newer one again, from the top, focus on it.
      moved = true;
      window.scrollTo(0, 0);
      route();
    }
  }
}

let routedAs = null;
let warmed = false;
function warmClub() {
  if (warmed) return;
  warmed = true;
  const later = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
  // A STALE refusal here only means another page opened meanwhile; the module is kept all the same.
  later(() => clubMod().catch(() => {}));
}
// The device shelf's step has run on this page load (device-shelf.js).
let shelfAsked = false;

/**
 * "Add the {n} books on this phone to your account?" with Add and Not now (SPEC-FIRST-FIVE §6 rule 4), over only the
 * books the account would add, as compact rows: the first six, then "and {n − 6} more" (Juno, #400). After Add the
 * page stays: Add and Not now give way to a status line with the server's count and "See My books", then Continue
 * goes on to the page the reader signed in for (§3.5). A failed write says so, keeps the books, and offers Try again.
 * Not now says nothing. Chose "Keep my shelf" on an empty account (`asked` false): the same page, kept straight away.
 */
const SHELF_SHOWN = 6;
function askDeviceShelf({ n, books = [], keep, asked = true }) {
  const where = matchMedia('(hover: none) and (pointer: coarse)').matches ? 'phone' : 'computer';
  // Six rows, then "and {n − 6} more"; when only one would be hidden, all of them (Juno, #400).
  const shown = books.length <= SHELF_SHOWN + 1 ? books : books.slice(0, SHELF_SHOWN);
  const rest = n - shown.length;
  const these = n === 1 ? `the book on this ${where}` : `the ${n} books on this ${where}`;
  return new Promise((resolve) => {
    const button = (text, cls, onClick) => {
      const b = h('button', { class: cls, type: 'button' }, text);
      b.addEventListener('click', () => ((b.disabled = true), onClick()));
      return b;
    };
    // One line that changes in place: the buttons, then how it went (role="status", so it is read out).
    const actions = h('p', { class: 'device-shelf-actions', role: 'status' });
    const lede = h('p', { class: 'lede' }, 'Nothing already on your lists changes.');
    const head = h('h1', { id: 'device-shelf-h' }, asked ? `Add ${these} to your account?` : `Adding ${these} to your account`);
    const later = () => button('Not now', 'button secondary', () => resolve(null));
    const run = async () => {
      for (const b of actions.querySelectorAll('button')) b.disabled = true;
      try {
        const got = await keep();
        const k = got.added + got.already;
        // Continue first: the reader goes back to where they were going (§3.5); My books is the side trip.
        const go = button('Continue', 'button', () => resolve(got));
        head.textContent = 'Added to your account';
        lede.remove(); // it answered the question, which is gone (Juno, #400)
        actions.replaceChildren(
          h(
            'span',
            { class: 'device-shelf-said' },
            h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
            k === 1 ? ' Added the book to your account.' : ` Added ${k} books to your account.`,
          ),
          ' ',
          go,
          ' ',
          h('a', { class: 'button secondary', href: shelfPath() }, `See ${myShelf()}`),
        );
        go.focus({ preventScroll: true });
      } catch {
        const again = button('Try again', 'button', run);
        actions.replaceChildren(
          h('span', { class: 'device-shelf-said' }, `Couldn’t add them. They’re still on this ${where}.`),
          ' ',
          again,
          ' ',
          later(),
        );
        again.focus({ preventScroll: true });
      }
    };
    const add = button('Add', 'button', run);
    if (asked) actions.replaceChildren(add, ' ', later());
    render(
      h(
        'section',
        { class: 'narrow save-confirm device-shelf-ask', 'aria-labelledby': 'device-shelf-h' },
        head,
        lede,
        // The one decision first, in reach without scrolling at 375; how it went takes its place (Juno, #400).
        actions,
        books.length
          ? h(
              'ul',
              { class: 'mini-books device-shelf-books' },
              shown.map((b) =>
                h(
                  'li',
                  {},
                  cover({ title: b.title, authors: b.author ? [b.author] : [] }, 'S'),
                  h(
                    'span',
                    {},
                    h('strong', {}, b.title),
                    b.author ? h('span', { class: 'muted' }, b.author) : null,
                    b.loved
                      ? h(
                          'span',
                          { class: 'device-shelf-loved' },
                          h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
                          ' Loved',
                        )
                      : null,
                  ),
                ),
              ),
            )
          : null,
        books.length && rest > 0 ? h('p', { class: 'muted device-shelf-more' }, `and ${rest} more`) : null,
      ),
    );
    // The question reads first: the focus goes to Add without scrolling the heading and the books out of view.
    window.scrollTo(0, 0);
    if (asked) add.focus({ preventScroll: true });
    else run();
  });
}
// The page being reopened after signing in (pendingPath). It can belong to another of the
// person's clubs when they chose a different one on "Which club?" (SP08-03).
let restoring = null;

async function routeTo(path, replayed = false, wantClub = null) {
  const token = routeToken;
  // UX-22: every page this call opens draws through a render scoped to it, so a page the reader has already left (a
  // slow module or fetch, then another tap) never draws over the newer one, and nothing flashes. A draw from the
  // current page goes through as before. Pages in this file that call the shell's render themselves keep the redraw
  // in route() as their backstop.
  const render = (...children) => (token === routeToken ? drawPage(...children) : undefined);
  routedAs = null;
  document.head.querySelector('meta[data-not-found]')?.remove();
  const reopened = restoring === path;
  restoring = null;
  try {
    // /login with no emailed token is not a broken link: in one-site mode it's the shell's door (DOOR), handled below
    // like "/" is elsewhere; on stoareads.app it's "/", the way in (Vera, Nov 12: .com /sign-in sent people here).
    const noToken = !location.hash.slice(1);
    // ?to= is kept for after sign-in, as a signed-out page is (pendingPath checks it with safePath; Juno, #344).
    if (path === '/login' && noToken && !BASE)
      return (
        pendingPath.put(new URLSearchParams(location.search).get('to') || ''),
        history.replaceState(null, '', '/'),
        route()
      );
    if (path === '/login' && !noToken) return await (await outMod()).loginPage();
    // The same landing at its own address, for a sign-in page that isn't the shell (SPEC-LIGHT-SIGN-IN §1): it hands on
    // /login?…#token here unchanged, and loginPage reads the token and clears it from the address.
    if (path === '/login/link') return await (await outMod()).loginPage();
    if (path === '/confirm-email') return await (await outMod()).confirmEmailPage();
    if (path === '/auth') return await (await outMod()).authPage();
    if (path === '/recover') return (await outMod()).recoverPage();
    if (path === '/reset-password') return await (await outMod()).resetPasswordPage();
    const unsubscribe = path.match(/^\/unsubscribe\/([A-Za-z0-9]{32})$/);
    if (unsubscribe) return await (await outMod()).unsubscribePage(unsubscribe[1]);
    if (path === '/unsubscribe') return await (await outMod()).unsubscribeLinkPage();
    if (path === '/help') {
      const session = await loadMe();
      routedAs = session;
      setHeader(session?.member, Boolean(session?.club), session?.club?.pickMode, session?.club?.name);
      return (await helpMod()).helpPage(session, { render, config });
    }
    const join = path.match(/^\/join(?:\/(.*))?$/);
    const me = await loadMe();
    routedAs = me;
    // One site: /clubs alone is your club's home. Straight there, before the header is drawn for /clubs, so the club's
    // room the Worker held from the first paint stays (UX-02).
    // C9: /clubs is Your clubs; ?joined goes on to the club.
    if (BASE && path === '/clubs' && me?.club && !location.search.includes('joined')) {
      setHeader(me.member, false);
      return (await lobbyMod()).yourClubsPage(me, { render, navigate });
    }
    if (BASE && path === '/clubs' && me?.club) {
      // ?joined goes with it: the club's home says once that you've joined.
      history.replaceState(null, '', `/club${location.search}`);
      meAhead = Promise.resolve(me); // the same session: /club needn't ask again
      return route();
    }
    setHeader(me?.member, Boolean(me?.club), me?.club?.pickMode, me?.club?.name);
    // One site, signed in: the books on this phone, kept or asked about once per page load (device-shelf.js). Kept,
    // there are no first-run steps after it; the reader goes on to where they were (SPEC-FIRST-FIVE §3.5).
    if (BASE && me && !shelfAsked && deviceShelfHere()) {
      shelfAsked = true;
      const { deviceShelfStep } = await import('./device-shelf.js');
      // How it went is said on the step's own page, which Continue leaves (askDeviceShelf).
      const shelf = await deviceShelfStep({ api, ask: askDeviceShelf }).catch(() => null);
      if (shelf?.kept && path.startsWith('/welcome')) return (history.replaceState(null, '', '/'), route());
      if (shelf) return route();
    }
    if (BASE && wantClub && wantClub !== me?.club?.id) {
      // One site: the address names a club that isn't the one open here. Signed out, or not one of yours: the door.
      // One of yours: open it, the way the club switcher does, and load the page again in that club's look.
      if (!me) return (replayed || pendingPath.put(location.pathname + location.search), (await outMod()).clubDoor(null));
      const mine = (await yourClubs(me.member)).find((c) => c.clubId === wantClub);
      if (!mine) {
        // The door is no club's page: no club header over it, and the title is its own heading.
        setHeader(me.member, false);
        routedAs = null;
        return (await outMod()).clubDoor(me);
      }
      await api('POST', '/api/me/switch', { memberId: mine.memberId });
      return location.reload();
    }
    // One site: /clubs alone, for someone in no club yet, is the way into one (with a club it went to /club above).
    if (BASE && path === '/clubs' && me) return (await lobbyMod()).noClubPage(me, { render, navigate, config });
    if (join) return await (await outMod()).joinPage(join[1] ?? '', me);
    // A book's page shared from stoareads.com (/book/{slug}) opens there, until the app has book pages of its own.
    const elsewhere = hosted() && bookAddress(path, { site: config.site, signedIn: Boolean(me), inClub: Boolean(me?.club) });
    if (elsewhere) return location.replace(elsewhere);
    // A reader's page, public to anyone (stoareads.app/@ana).
    const reader = decodeURIComponent(path).match(/^\/@([A-Za-z0-9-]{1,40})$/);
    if (reader) return await (await readingMod()).readerPage(reader[1], me, { render, config });
    const save = path.match(/^\/save\/([a-z0-9-]{1,80})$/);
    if (save) return await (await outMod()).savePage(save[1], me);
    // A list kept on stoareads.com (/kept), moved to an account in one go: /save?ids=a,b,c.
    if (path === '/save') return await (await outMod()).saveListPage(new URLSearchParams(location.search).get('ids') || '', me);
    const read = path.match(/^\/read\/([a-z0-9-]{1,80})$/);
    if (read) return await (await outMod()).readPage(read[1], me);
    const finished = path.match(/^\/finished\/([a-z0-9-]{1,80})$/);
    if (finished) return await (await outMod()).finishedPage(finished[1], me);
    // Public clubs, open to anyone to look at (explore.js), on a hosted Stoa's own address.
    // Their sign-in forms are the signed-out pages' (signed-out.js), loaded beside explore.js only for these pages.
    const exploreClub = path.match(/^\/explore\/([A-Za-z0-9]+)$/);
    if (config.site && !config.home && (path === '/explore' || exploreClub)) {
      const [{ signInForms }, explore] = await Promise.all([outMod(), exploreMod()]);
      const pages = { render, navigate, config, signInForms };
      if (!exploreClub) return explore.explorePage(me, pages);
      return await explore.exploreClubPage(me, exploreClub[1], pages);
    }
    if (me && path === DOOR) {
      // Signed in some way that couldn't carry the book along (an emailed link, choosing a club):
      // finish saving it now.
      // Each is put back so the save page knows the reader chose it, and saves without another tap.
      const pending = pendingSave.take();
      if (pending) return (pendingSave.put(pending), navigate(`/save/${pending}`));
      const reading = pendingRead.take();
      if (reading) return navigate(`/read/${reading}`);
      const finishing = pendingFinished.take();
      if (finishing) return (pendingFinished.put(finishing), navigate(`/finished/${finishing}`));
      const keptList = pendingSaveList.take();
      if (keptList) return (pendingSaveList.put(keptList), navigate(`/save?ids=${keptList}`));
      // Signed in from a public club's page by Google or an emailed link: back to it, to join.
      const club = config.site && !config.home ? pendingClub() : null;
      if (club) return navigate(`/explore/${club}`);
      // Opened a page signed out, then signed in: back to that page.
      const next = pendingPath.take();
      if (next) {
        restoring = next.split('?')[0];
        return navigate(next);
      }
      // One site: already signed in, or just signed in, from a page: back to it. Nothing else in mind: the home.
      if (BASE) return location.replace(doorTo() || '/');
    }
    if (!me) {
      // Just deleted (SPEC-DELETE-ACCOUNT step 4): the done page, drawn by a signed-out shell after a full load.
      if (path === '/settings/delete') {
        const done = (await deleteMod()).takeDone();
        if (done) return (await deleteMod()).donePage(done, { render });
      }
      // Addresses a newcomer might type: the sign-up lives on the website (S-A04).
      if (config.site && !config.home && /^\/(signup|sign-up|register|start)$/.test(path)) {
        location.replace(onSite('/start'));
        return;
      }
      const { needsSetup, needsToken } = await api('GET', '/api/setup');
      if (needsSetup) return (await outMod()).setupPage(needsToken);
      // A mistyped or retired address says so; it never quietly becomes the welcome (UX audit, Nov 10).
      // (One site: /clubs alone is a page there, and signed out it is the way in.)
      if (!knownPath(path) && !(BASE && path === '/clubs')) return notFoundPage(null);
      // Discover and the collection pages are open to anyone on stoareads.app, as on stoareads.com: the search icon's
      // sheet leads there (UX audit P0 3). Saving from them goes through sign-in.
      if (hosted() && path === '/discover') return (await discoverMod()).discoverPage(null, { render, navigate, config });
      const open = hosted() && collectionAddress(path);
      if (open) return await (await collectionsMod()).collectionsPage(null, { render, navigate, config }, open);
      // One site: the light /login page, coming back here with ?to= (no page kept on this device for it).
      if (BASE && path !== DOOR && toDoor()) return;
      if (path !== DOOR) {
        if (!replayed) pendingPath.put(path + location.search);
        // One site: "/" is the site's own page there, so the way in is drawn where they are.
        if (!BASE) history.replaceState(null, '', '/');
      }
      return (await outMod()).welcome();
    }
    // Signing in to stoareads.com (src/site-session.js): signed in here now, so on to the hand-off, which
    // checks everything again on the server.
    if (path === '/site-sign-in') {
      // Only the hand-off's own two values go back to it (Forge, #199).
      const q = new URLSearchParams(location.search);
      const back = new URLSearchParams({ state: q.get('state') || '', to: q.get('to') || '/' });
      return location.replace(`/api/session/handoff?${back}`);
    }
    // Right after joining, the club itself, with one line saying where it lives (Juno, PR 3). Every
    // join still lands on /me?welcome, so links from the server and older pages keep working.
    if (path === '/me' && new URLSearchParams(location.search).has('welcome')) {
      history.replaceState(null, '', me.club ? `${paths(hosted()).club}?joined` : yourPage());
      return route();
    }
    if (path === '/me') return await (await meMod()).mePage(me, { render, config });
    if (path === '/me/edit') return profilePage(me);
    if (path === '/settings') return await settingsPage(me);
    // Deleting your account: four steps on its own page (SPEC-DELETE-ACCOUNT, sprint 6).
    if (path === '/settings/delete')
      return await (await deleteMod()).deleteAccountPage(me, { render, navigate, signOut, signedOut: accountGone });
    // Reading preferences became Your taste (SPEC-MYBOOKS-M §M3): the old address, and For you's old #tune, come here.
    if (path === '/settings/reading') {
      history.replaceState(null, '', '/taste');
      return route();
    }
    if (path === '/taste') {
      // Its first read goes with its code, not after it (first-visit weight).
      const ahead = api('GET', '/api/me/taste');
      ahead.catch(() => {});
      return await (await tasteMod()).yourTastePage(me, { render, navigate, config, ahead });
    }
    if (path === '/club/settings') return await clubSettingsPage(me);
    const pages = { render, navigate, config };
    // Back or Forward to My books: the place it kept on that entry (keepPlace). Any other way in starts at the top.
    if (path === '/me/shelf')
      return (await readingMod()).myBooksPage(me, { ...pages, place: replayed ? (history.state?.place ?? null) : null });
    // A new account's first run (SPEC-PRE-SPRINT §I): subjects, then a few ratings, then Home. Both skippable.
    if (path === '/welcome') return (history.replaceState(null, '', '/welcome/subjects'), route());
    if (path === '/welcome/subjects') return (await welcomeMod()).welcomeSubjectsPage(me, pages);
    if (path === '/welcome/rate') return (await welcomeMod()).welcomeRatePage(me, pages);
    if (path === '/welcome/loved') return (await welcomeMod()).welcomeLovedPage(me, pages);
    if (path === '/me/import') return (await importMod()).importPage(me, pages);
    if (path === '/discover') return (await discoverMod()).discoverPage(me, pages);
    // Collection, prize and Best of pages the app has rows for (item 6), on stoareads.app; any other stays on .com.
    const collection = hosted() && collectionAddress(path);
    if (collection) return await (await collectionsMod()).collectionsPage(me, pages, collection);
    if (path === '/for-you' && config.forYou) return (await forYouMod()).forYouPage(me, pages);
    // The Stoa Society is stoareads.app's: not on a club's own address, not on a self-hosted Stoa.
    if (hosted() && path === '/society') return (await societyMod()).societyPage(me, pages);
    const edition = hosted() && path.match(/^\/society\/edition\/(\d{1,4})$/);
    if (edition) return (await societyMod()).societyPage(me, pages, Number(edition[1]));
    const myBook = path.match(/^\/me\/shelf\/([A-Za-z0-9]+)$/);
    if (myBook) return await (await readingMod()).myBookPage(me, myBook[1], pages);
    if (path === '/clubs/new' && config.site && !config.home) return await (await outMod()).newClubPage(me);
    if (path === '/clubs/join' && config.site && !config.home) return (await outMod()).joinAnotherPage(me);
    if (!knownPath(path)) return notFoundPage(me, path === CLUB_MISSING);
    if (!me.club && config.home) {
      // A club's own address shows only that club: an account outside it gets a way in, no lobby.
      setHeader(null);
      if (path !== '/') history.replaceState(null, '', '/');
      return (await outMod()).notInThisClub(me);
    }
    if (!me.club) {
      // No club yet: everything that belongs to a club waits. Home is yours; the Club tab is the way into one.
      if (path === '/club') return (await lobbyMod()).noClubPage(me, pages);
      if (path !== '/') history.replaceState(null, '', '/');
      return (await lobbyMod()).noClubHome(me, pages);
    }
    const to = paths(hosted());
    // Your Home, across your clubs: / on stoareads.app, /home on a club's own address.
    if (path === to.home) return (await lobbyMod()).memberHome(me, pages);
    // The club's own pages load their code here (club-pages.js); the Porch loads it alongside its reads.
    const clubPages = /^\/(gatherings|shelf|books|votes)(\/|$)/.test(path) ? await clubMod() : null;
    if (path === '/gatherings')
      return await clubPages.gatheringsPage(me, { ...pages, memberCount: () => memberCount(me.member) });
    // Only an organizer can plan one (the server refuses anyone else): a member who opens the address goes to the club's
    // gatherings, not to a form that fails on submit (dead-ends walk, Nov 14).
    if (path === '/gatherings/new' && me.member.role !== 'organizer' && !doorHeld())
      return (history.replaceState(null, '', '/gatherings'), route());
    if (path === '/gatherings/new') return await clubPages.newGatheringPage(me, pages);
    const gathering = path.match(/^\/gatherings\/([A-Za-z0-9]+)$/);
    if (gathering)
      return await clubPages.gatheringPage(me, gathering[1], { ...pages, memberCount: () => memberCount(me.member) });
    if (path === '/shelf') return await clubPages.shelfPage(me, pages);
    if (path === '/shelf/nominate') return await clubPages.nominatePage(me, pages);
    if (path === '/shelf/pick') return await clubPages.nominatePage(me, pages, { pick: true });
    if (path === '/shelf/own' && clubPages.roundsHere(config)) return await clubPages.roundPickPage(me, pages);
    if (path === '/rankings') return await (await rankingsMod()).rankingsPage(me, pages);
    const book = path.match(/^\/books\/([A-Za-z0-9]+)$/);
    if (book) return await clubPages.bookPage(me, book[1], pages);
    const vote = path.match(/^\/votes\/([A-Za-z0-9]+)$/);
    if (vote) return await clubPages.votePage(me, vote[1], pages);
    const member = path.match(/^\/members\/([A-Za-z0-9]+)$/);
    if (member) return await memberPage(me, member[1]);
    if (path === '/club/about' || path === '/members')
      return await membersPage(me, hosted() ? (path === '/members' ? 'members' : 'about') : 'both');
    if (path !== to.club) {
      history.replaceState(null, '', to.club);
      setHeader(me.member, true, me.club.pickMode, me.club.name);
    }
    return await porch(me);
  } catch (e) {
    if (e === STALE || leaving) return;
    if (reopened && e instanceof ApiError && e.status === 404 && routedAs?.club) {
      tellNext(
        `That page isn’t in ${routedAs.club.name}. If it’s from another of your clubs, switch clubs from the club’s name at the top of Club and open it again.`,
      );
      return navigate(paths(hosted()).club);
    }
    // A link from another of your clubs, opened here: say so and offer Your clubs, not a bare
    // "Something went wrong" (Vera, #188).
    if (e instanceof ApiError && e.status === 404 && routedAs?.club && isClubPage(path, hosted())) {
      return render(elsewhereLink(routedAs));
    }
    console.error(e);
    // WebKit cancels a pending import before pagehide when the browser itself moves on (reload, a typed address): wait a
    // moment, so a page that is going away never flashes the error first (Vera, #392).
    await new Promise((r) => setTimeout(r, 300));
    if (leaving || token !== routeToken) return;
    // No header was drawn for this page (it failed before setHeader), so the club row held from the first paint goes.
    document.querySelector('.club-nav-hold')?.remove();
    // One next step, never the title twice (Juno, #735).
    const why = e.message === 'Something went wrong' ? 'This page didn’t load.' : e.message;
    render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, 'Something went wrong'),
        h('p', { class: 'lede' }, why),
        h('button', { type: 'button', onclick: () => location.reload() }, 'Try again'),
      ),
    );
  }
}

/**
 * "Page not found", with the way back: Home and Discover (UX audit P0 2). Kept out of search results. Under a club's
 * address (`inClub`, UX-AUDIT-2 VA2) it sits in the club's header and look, and the way back is the club first.
 */
function notFoundPage(me, inClub = false) {
  document.head.append(h('meta', { name: 'robots', content: 'noindex', 'data-not-found': true }));
  const home = me ? paths(hosted()).home : '/';
  const club = inClub && me?.club ? me.club : null;
  return render(
    h(
      'section',
      { class: 'narrow not-here not-found' },
      h('h1', {}, 'Page not found'),
      h(
        'p',
        { class: 'lede' },
        club
          ? `That page isn’t in ${club.name}. The link may be mistyped, or the page may have moved.`
          : 'There’s no page at this address. The link may be mistyped, or the page has moved.',
      ),
      h(
        'div',
        { class: 'actions' },
        club
          ? h('a', { class: 'button', href: paths(hosted()).club, 'data-link': true }, `Open ${club.name}`)
          : h('a', { class: 'button', href: home, 'data-link': true }, me ? 'Go to Home' : 'Go to Stoa'),
        club
          ? h('a', { class: 'button secondary', href: home, 'data-link': true }, 'Stoa home')
          : hosted()
            ? h('a', { class: 'button secondary', href: '/discover', 'data-link': true }, 'Discover books')
            : null,
      ),
    ),
  );
}

function elsewhereLink(me) {
  return h(
    'section',
    { class: 'narrow not-here' },
    h('h1', {}, `That isn’t in ${me.club.name}`),
    h(
      'p',
      { class: 'lede' },
      config.home
        ? 'It may be from another of your clubs, or it was removed.'
        : 'If it’s from another of your clubs, switch to that club and open the link again. It may also have been removed.',
    ),
    h(
      'div',
      { class: 'actions' },
      config.home
        ? null
        : h(
            'button',
            {
              type: 'button',
              'aria-haspopup': 'dialog',
              onclick: () => openClubSheet(me.member, { hosted: hosted(), away: null, then: location.pathname }),
            },
            'Your clubs',
          ),
      h(
        'a',
        { class: config.home ? 'button' : 'button secondary', href: paths(hosted()).club, 'data-link': true },
        `Open ${me.club.name}`,
      ),
    ),
  );
}

/** The light through the colonnade on the club's panel follows the sun: from the left in the
    morning, from the right in the afternoon, and gone after dark (styles.css, .panel::before). */
function setSun(now = new Date()) {
  const hour = now.getHours() + now.getMinutes() / 60;
  const day = hour >= 6 && hour < 20;
  const root = document.documentElement.style;
  // 6am: 62deg, early afternoon: 90deg, 8pm: 124deg.
  root.setProperty('--sun-angle', `${Math.round(day ? 62 + ((hour - 6) / 14) * 62 : 90)}deg`);
  root.setProperty('--sun', day ? '1' : '0');
}

/** Pages that sign in or change the session before they ask who this is: no early /api/me on them. */
const SIGNS_IN = /^\/(login(\/link)?|auth|confirm-email|recover|reset-password|unsubscribe\/|join)/;

async function start() {
  setSun();
  try {
    // Who this is, at the same time (loadMe takes it): not on the sign-in landings, which sign in first.
    if (!SIGNS_IN.test(location.pathname)) (meAhead = readMe()).catch(() => {});
    [config] = await Promise.all([api('GET', '/api/config'), loadBrand()]);
    holdShelfName(config);
    holdDoor(config);
    // The book panel's "Full page" link goes to stoareads.com (none on a club's own address).
    panelSite = [config.home ? null : config.site, config.amazonTag];
    const el = document.querySelector('[data-version]');
    if (el) el.textContent = `v${config.version}`;
  } catch {}
  // stoareads.app's own nav draws Discover's dropdown and search in place, so its code comes first there.
  if (hosted() && !oneHeader()) await shellMod().catch(() => {});
  try {
    await route();
  } finally {
    firstDrawn();
  }
  meAhead = null; // only ever for the first page
  // The pages most opened next load while the browser is idle, so the first tap to them doesn't wait on a chain of
  // modules (Vera, #387: 15 modules, 1.42 s at +150 ms each). Not on Save-Data.
  if (!navigator.connection?.saveData) {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
    idle(() => Promise.all([discoverMod(), readingMod()]).catch(() => {}), { timeout: 4000 });
  }
  // One-line bylines and cover surnames never clip and never ellipsize: fit.js steps them down as pages draw.
  watchLines();
}

start();

// Installable app: the service worker caches Stoa's own files (never club data).
// Not on stoareads.com (one site, steps 1 to 3): nothing is installed from there, and its own pages share the origin.
if (!BASE && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

/**
 * Whether this browser holds a device shelf, or the site's "Keep my shelf" flag, for device-shelf.js to look at. Only
 * then is that module asked for, so a reader with nothing kept doesn't fetch it on every first load. The names are
 * device-shelf.js's KEY and CHOSE (a test keeps them the same).
 */
function deviceShelfHere() {
  try {
    return Boolean(localStorage.getItem('stoa:kept') || sessionStorage.getItem('stoa:keep-shelf'));
  } catch {
    return false;
  }
}
