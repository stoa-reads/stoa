// stoareads.com's header and phone menu, one source for both sites (SPEC-ONE-HEADER §1, Juno, Nov 13): .com's pages
// draw it through readingRoomHeader (scripts/reading-room.mjs), and in the one-site mode the app's shell pages on
// stoareads.com draw the same string from their synced copy (stoareads-app scripts/discover-sync.js). A pure render: no
// DOM, no fetch. Its styles are site-header.css (base) and menu.css (dropdowns, phone menu, Your clubs, the field); its
// behaviour is site-header.js. What it reads from its host is in reports/sprint-5/ONE-HEADER-INTERFACE.md. Edit here,
// never the copies; site-header.fixture.html is one render both sites' tests compare against.
import { discoverMenu, inviteOnlyOn, getFeature, genreList, searchField, searchSheet, WORDMARK, WORDMARK_USE } from './discover-parts.mjs';

const I_SEARCH =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_MENU =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_CLOSE =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_CARET =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * The header (SPEC §4, IA §1): logo, then Discover with its panel (to /discover, as the phone's tab), Browse, Clubs (signed in, your clubs; signed out, Find a club at /explore: Juno, P1 #1), a featured Best of and Today's book, in the bottom bar's order (Juno, Dec 9 audit); search, the account
 * links and the phone menu, with the search sheet. Today's book (/today, the UTC day's book) takes The Stoa Society's
 * place: the Society is parked, linked from nowhere, and may come back as a newsletter. `current` marks the page's own link ('discover', 'browse', 'society',
 * 'mybooks', 'taste' or ''). Browse is its own link from Dec 2 (so Discover and Browse each do one job): 'browse' marks
 * Browse only (/browse and /browse/people, the whole catalog). 'list' (/discover itself, People, Best of) and 'under' (a book, genre,
 * collection, list or author page) mark Discover, as everything under Discover is Discover's (Juno, polish PL3). 'nf'
 * (the 404) marks nothing; on 'discover' (Home), 'list' and Browse the header's field steps aside on a wide screen, as
 * before (Juno; SPEC-RR-SEARCH.md §1). `app` is the origin Account and the old Sign in point at
 * ('' for this host). `page`: 'login' leaves out Sign in, 'start' leaves out Create free account (SPEC-ONE-HEADER §5), 'join' leaves out
 * both, as the invite page is its own way in (SPEC-LIGHT-JOIN).
 * `signin`: the signed-in-aware header (Sign in, My Shelf, Clubs and Sign out by data-signed-in); false is the plain
 * signed-out header of a build without sign-in.
 */
export function siteHeader({ current = 'discover', app = '', page = '', signin = true, tab = TAB_OF[current] || '' } = {}) {
  const here = (k) => (current === k || (k === 'discover' && (current === 'list' || current === 'under')) ? ' aria-current="page"' : '');
  // Invite-only Stoa: a member's ten invites are one tap from the account rows, not only Settings' first card (Seph, Dec 9).
  const inv = inviteOnlyOn() ? `<a href="${app}/settings#invites"%s>Invite friends</a>` : '';
  // Developer keys for the Stoa SDK (Settings' keys card, DEV_API) sit under Account too (Seph, Dec 9). The link lands on
  // the card's heading, never its field, so a phone's keyboard stays down on arrival (app.js focuses a hash target's input).
  const keys = `<a href="${app}/settings#keys-h"%s>Developer keys</a>`;
  const account = signin
    ? `<a class="hd-a" href="/api/session/start?to=%2F" data-session-signin data-signed-out-only>Sign in</a>
        <a class="hd-join" href="/start" data-signed-out-only>Create free account</a>
        <a class="hd-a" href="/me/shelf" data-signed-in-only${here('mybooks')}>My Shelf</a>
        <a class="hd-a hd-taste" href="/taste" data-signed-in-only${here('taste')}>Your taste</a>
        <span class="hd-dm hd-am" data-signed-in-only><button class="hd-a hd-am-b" type="button" aria-expanded="false" aria-controls="am">Account<span class="hd-dm-b" aria-hidden="true">${I_CARET}</span></button><div class="dm am" id="am" hidden><a class="am-taste" href="/taste">Your taste</a>${inv.replace('%s', '')}${keys.replace('%s', '')}<a href="${app}/settings">Settings</a><button type="button" data-signout>Sign out</button></div></span>`
    : `<a class="hd-a" href="${app}/login">Sign in</a>
        <a class="hd-join" href="/start">Create free account</a>`;
  // The phone menu's account rows (§3): My Shelf or Sign in as a main row; Create free account, Settings and Sign out
  // below a hairline, quieter. On a wide screen Settings and Sign out sit under one Account menu (UX-13, Juno); Your
  // taste stays a top-level link, one click.
  // The account link leads the phone menu (Juno on #736): under 390 the top line gives its room to Discover.
  const pmFirst = signin
    ? `          <a class="pm-a" href="/me/shelf" data-signed-in-only${here('mybooks')}>My Shelf</a>
          <a class="pm-a" href="/api/session/start?to=%2F" data-session-signin data-signed-out-only>Sign in</a>
`
    : `          <a class="pm-a" href="${app}/login">Sign in</a>
`;
  const pmAccount = signin
    ? `<a class="pm-a" href="/taste" data-signed-in-only${here('taste')}>Your taste</a>
          <div class="pm-ft"><a class="pm-join" href="/start" data-signed-out-only>Create free account</a>${inv.replace('%s', ' data-signed-in-only')}${keys.replace('%s', ' data-signed-in-only')}<a href="${app}/settings" data-signed-in-only>Settings</a><button type="button" data-signout data-signed-in-only>Sign out</button></div>`
    : `<div class="pm-ft"><a href="/start">Create free account</a></div>`;
  // A featured Best of (discover-parts setFeature) is a top-level link before Today's book, and a phone menu row.
  const f = getFeature();
  const fNav = f ? `<a href="${f.href}"${here('feature')}>${f.label}</a>` : '';
  const fPm = f ? `\n          <a class="pm-a" href="${f.href}"${here('feature')}>${f.label}</a>` : '';
  const html = `    <header class="hd${['discover', 'browse', 'list', 'nf'].includes(current) ? ' hd-noq' : ''}">
      <div class="hd-in">
        <a class="logo" href="/" aria-label="StoaReads">${WORDMARK}</a>
        <a class="hd-dz" href="/discover"${current === 'list' ? ' aria-current="page"' : ''}>Discover</a>
        <nav class="hd-nav" aria-label="Main"><span class="hd-dm"><a href="/discover"${current === 'list' || current === 'under' ? ' aria-current="page"' : ''}>Discover</a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="dm" aria-label="Discover menu">${I_CARET}</button><div class="dm" id="dm" hidden>${discoverMenu('dm')}<a class="dm-open dm-td" href="/today">Today’s book</a></div></span><a href="/browse"${here('browse')}>Browse</a>${signin ? `<a href="/explore" data-signed-out-only${here('clubs')}>Clubs</a><span class="hd-dm hd-cm" data-signed-in-only><a href="/clubs"${here('clubs')}>Clubs</a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="cm" aria-label="Your clubs" data-one-only>${I_CARET}</button><div class="dm cm" id="cm" hidden></div></span>` : ''}${fNav}<a class="hd-td" href="/today">Today’s book</a></nav>
        <form class="hd-q sf sf-hd" role="search" action="/browse" method="get">${searchField({ id: 'hq', icon: I_SEARCH })}</form>
        ${account}
        <a class="hd-s" href="/browse" aria-label="Search books" aria-controls="ss">${I_SEARCH}</a>
        <button class="hd-m" type="button" aria-expanded="false" aria-controls="pm" aria-label="Menu">${I_MENU}</button>
      </div>
      <dialog class="pm" id="pm" aria-label="Menu">
        <div class="pm-bar"><a class="logo" href="/" aria-label="StoaReads">${WORDMARK_USE}</a><button class="pm-x" type="button" aria-label="Close menu">${I_CLOSE}</button></div>
        <nav class="pm-nav" aria-label="Menu">
${pmFirst}${signin ? `          <div class="pm-cl" data-signed-in-only><a class="pm-a" href="/clubs">Clubs</a><button class="pm-cb" type="button" aria-expanded="false" aria-controls="pmc" aria-label="Your clubs" data-one-only></button></div><div class="pm-cm cm" id="pmc" hidden></div>\n          <a class="pm-a" href="/explore" data-signed-out-only>Clubs</a>\n` : ''}          <a class="pm-a" href="/discover"${here('discover')}>Discover</a>
          <details class="pm-d"><summary>Genres</summary>${genreList()}</details>
          <a class="pm-a" href="/browse"${here('browse')}>Browse</a>${fPm}
          <a class="pm-a" href="/today">Today’s book</a>
          ${pmAccount}
        </nav>
      </dialog>
${searchSheet({ icons: { search: I_SEARCH, close: I_CLOSE } })}    </header>
`;
  // Invite-only: no Create free account anywhere in the header, as on /start; Sign in stays.
  const head = inviteOnlyOn() ? dropFor(html, 'start') : html;
  // Sign in, Create free account and an invite are ways in with one job each: no bar on them.
  return dropFor(page ? head : head + tabBar({ tab, app, signin }), page);
}

// ---- The bottom bar (phones and tablets under 900 px) -----------------------------------------------------------
// One bar on every stoareads.com page, the site's and the app's alike, as the club app has on a phone:
// five places in a fixed order that never changes shape. Signed out, Clubs finds a club and the last tab signs in;
// signed in, Clubs is your clubs and the last tab is My Shelf. Both states are in the markup and <html data-signed-in>
// picks one before the first paint, so nothing moves. Its styles are site-header.css (.nb).
const tbIcon = (paths) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>`;
// The app's own line icons (stoareads-app public/mobile.js ICONS), so the bar reads the same on both.
const TB_ICONS = {
  home: ['M4 11 12 4.5 20 11', 'M6.5 9.5V20h11V9.5', 'M10.5 20v-5h3v5'],
  compass: ['M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18', 'M15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5z'],
  browse: ['M4 4.5h6.5V11H4z', 'M13.5 4.5H20V11h-6.5z', 'M4 13.5h6.5V20H4z', 'M13.5 13.5H20V20h-6.5z'],
  people: ['M13 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0', 'M3 20c1-4 3.5-6 7-6s6 2 7 6', 'M15.5 5.2a3 3 0 0 1 0 5.6', 'M18 14.5c1.6.8 2.6 2.7 3 5.5'],
  book: ['M6 4h10a2 2 0 0 1 2 2v14H8a2 2 0 0 1-2-2z', 'M6 18a2 2 0 0 1 2-2h10'],
  person: ['M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0', 'M5 20c1-4 4-6 7-6s6 2 7 6'],
};
/** The tab a header `current` marks when the host names none: My Shelf, Browse (its own place from Dec 2), and Discover for everything under it. */
export const TAB_OF = { mybooks: 'shelf', browse: 'browse', list: 'discover', under: 'discover', clubs: 'clubs' };

/**
 * The bar's markup. `tab` is the current place: 'home', 'discover', 'browse' (the full catalog, /browse), 'clubs',
 * 'shelf' or '' for none.
 */
export function tabBar({ tab = '', app = '', signin = true } = {}) {
  const cur = (k) => (k && tab === k ? ' aria-current="page"' : '');
  const a = (href, k, icon, label, extra = '') => `<a class="nb-a" href="${href}"${extra}${cur(k)}>${tbIcon(TB_ICONS[icon])}<span>${label}</span></a>`;
  const clubs = signin
    ? `${a('/clubs', 'clubs', 'people', 'Clubs', ' data-signed-in-only')}${a('/explore', 'clubs', 'people', 'Clubs', ' data-signed-out-only')}`
    : a('/explore', 'clubs', 'people', 'Clubs');
  const last = signin
    ? `${a('/me/shelf', 'shelf', 'book', 'My Shelf', ' data-signed-in-only')}${a('/api/session/start?to=%2F', '', 'person', 'Sign in', ' data-session-signin data-signed-out-only')}`
    : a(`${app}/login`, '', 'person', 'Sign in');
  return `    <nav class="nb" aria-label="Places">${a('/', 'home', 'home', 'Home')}${a('/discover', 'discover', 'compass', 'Discover')}${a('/browse', 'browse', 'browse', 'Browse')}${clubs}${last}</nav>
`;
}

/** SPEC-ONE-HEADER §5: no Sign in on /login itself, no Create free account on /start. Whole elements only. */
function dropFor(html, page) {
  if (page === 'join') return dropFor(dropFor(html, 'login'), 'start');
  if (page === 'login') return html.replace(/\n\s*<a class="hd-a" href="[^"]*"(?: data-session-signin data-signed-out-only)?>Sign in<\/a>/, '').replace(/\n\s*<a class="pm-a" href="[^"]*"(?: data-session-signin data-signed-out-only)?>Sign in<\/a>/, '');
  if (page === 'start') return html.replace(/\n\s*<a class="hd-join" href="\/start"(?: data-signed-out-only)?>Create free account<\/a>/, '').replace(/<a (?:class="pm-join" )?href="\/start"(?: data-signed-out-only)?>Create free account<\/a>/, '');
  return html;
}
