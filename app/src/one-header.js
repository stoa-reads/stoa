// One header on stoareads.com (SPEC-ONE-HEADER Phase 1, Juno and Atlas, Nov 13): in the one-site mode the app's pages
// wear .com's header and phone menu, drawn here from the same pure render .com's own pages use (the synced
// public/discover/site-header.mjs, never a copy by hand). It replaces the app's header in the shell before the first
// paint, with <html data-one> (the Clubs chevron) and data-signed-in from the session cookie, so nothing moves when
// the page's script runs. stoareads.app and every club's own address keep the app's header: this runs only in the mode.

import { siteHeader } from '../public/discover/site-header.mjs';
import { setBest, setFeature, setInviteOnly, setLists, setPeopleWay } from '../public/discover/discover-parts.mjs';
import { BEST, LISTS, FEATURE } from '../public/discover-best.js';
import { siteFooter } from '../public/discover/site-footer.mjs';

// People (site #666): .com's header and phone menu list People once the site builds its pages; the app's copy matches.
setPeopleWay(true);
// The menu's Ways in as .com's (site #679): Best of the year and the Best of lists, from the synced discover-best.js.
// Without setBest here the header drawn on the server left out "Best of 2026" (Vera A, Nov 23).
setBest(BEST);
setLists(LISTS);
// Best of the year up front (site #713): its nav link and phone menu row, and first in the menus' Ways in.
setFeature(FEATURE);

const APP_HEADER = /[ \t]*<header class="site-header hd">[\s\S]*?<\/header>\n?/;
// The app's own footer, replaced by .com's (UX-14, .com #520): About, Help, Privacy, Terms and Contact, so a signed-out
// reader keeps a path to /help on every page (WS-57).
const APP_FOOTER = /[ \t]*<footer class="site-footer">[\s\S]*?<\/footer>\n?/;
const MENU_CSS = '<link rel="stylesheet" href="/discover/menu.css" />';
// One type system on stoareads.com (SPEC-TYPE-SYSTEM, Juno, Nov 14): the app's pages there are set in .com's pair,
// Newsreader 500 for display and Public Sans 400 and 600 for text and controls (styles.css, :root[data-one]), so the
// app's Literata and Inter are neither preloaded nor used. The header's wordmark is an SVG (.com #556), so Newsreader
// 600 is gone. All three are fetched with the page, so nothing swaps in after the first paint. A club's own address never gets here.
const FONTS = ['newsreader-latin-500-normal', 'public-sans-latin-400-normal', 'public-sans-latin-600-normal']
  .map((f) => `\n    <link rel="preload" href="/fonts/${f}.woff2" as="font" type="font/woff2" crossorigin />`)
  .join('');
const escape = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
export const APP_FONT_PRELOADS = ['inter', 'literata-text'].map(
  (f) => `<link rel="preload" href="/fonts/${f}.woff2" as="font" type="font/woff2" crossorigin />`,
);

/** A club invite, /join/<code>: no bottom bar there, signed in or out (signed out it is .com's own join page). */
export const INVITE = /^\/join\/[^/]+\/?$/;

/** The header's arguments for an app page on stoareads.com (SPEC-ONE-HEADER §5; ONE-HEADER-INTERFACE.md). */
export function oneHeaderArgs(path, { inviteOnly = false } = {}) {
  const own = /^\/login(\/link)?\/?$/.test(path) ? 'login' : /^\/start\/?$/.test(path) ? 'start' : '';
  // Invite-only Stoa (src/invites.js): no Create free account anywhere. siteHeader drops it itself while setInviteOnly is
  // on (withOneHeader), as on .com's own pages, so `page` stays '' on every other page and the bottom bar stays: 'start'
  // here once dropped the bar from every app page, clubs included. /login takes 'join': no Sign in either.
  const page = own === 'login' && inviteOnly ? 'join' : own;
  // Clubs is the current place on a club's pages and the clubs list, in the header as in the bottom bar (Dec 9 audit).
  const clubs = /^\/(clubs?|explore|gatherings|shelf|books|votes|rankings|members)(\/|$)/.test(path);
  const current = /^\/me\/(books|shelf)(\/|$)/.test(path)
    ? 'mybooks'
    : /^\/taste\/?$/.test(path)
      ? 'taste'
      : clubs
        ? 'clubs'
        : '';
  // The bottom bar's current place: Clubs on a club's pages and the clubs list, My Shelf on yours.
  const tab = current === 'mybooks' ? 'shelf' : clubs ? 'clubs' : '';
  // '' : Settings (still "Account" until Phase 2) is this site's own /settings.
  return { current, app: '', page, signin: true, tab };
}

// The cross-document fade's opt-in, as public/discover/site-header.css has it (test/one-header.test.js keeps them
// equal), inline at the top of the head (R3-113). Left to site-header.css alone, Chrome never faded into an app page:
// its first style update came before that sheet was active whenever app.js was still loading, read the opt-in as
// off, and aborted the transition ("ViewTransition opt-in disabled"). Inline, the opt-in holds from the first update.
export const VT_OPT_IN =
  '<style>@supports not (hanging-punctuation:first){@view-transition{navigation:auto}}' +
  '@media (prefers-reduced-motion:reduce){@view-transition{navigation:none}}</style>';

/** The shell with .com's header and footer in place of the app's, or unchanged when it has no app header to replace. */
export function withOneHeader(html, path, { signedIn = false, inviteOnly = false } = {}) {
  if (!APP_HEADER.test(html)) return html;
  setInviteOnly(inviteOnly);
  return (
    APP_FONT_PRELOADS.reduce((out, link) => out.replace(new RegExp(`[ \\t]*${escape(link)}\\n?`), ''), html)
      .replace(APP_HEADER, siteHeader(oneHeaderArgs(path, { inviteOnly })))
      // "How Stoa grades" after About, as .com's own footer has it since site #729 (club walk 11-28 N3).
      .replace(APP_FOOTER, siteFooter({ grades: true }))
      .replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    ${VT_OPT_IN}`)
      .replace(/<html lang="en">/, `<html lang="en" data-one${signedIn ? ' data-signed-in' : ''}>`)
      // Every page here but the ways in (sign in, sign-up) carries .com's bottom bar now, signed in or out, so
      // has-tabs (the room the app's pages keep above a tab bar) goes on every one of them.
      .replace('<body>', oneHeaderArgs(path).page || INVITE.test(path) ? '<body>' : '<body class="has-tabs">')
      // An invite is a way in too: the bar stays in the page, hidden, so joining and moving on shows it (Vera, 748).
      .replace('<nav class="nb"', INVITE.test(path) ? '<nav class="nb" hidden' : '<nav class="nb"')
      .replace(
        MENU_CSS,
        `${MENU_CSS}\n    <link rel="stylesheet" href="/discover/site-header.css" />\n    <link rel="stylesheet" href="/discover/site-footer.css" />${FONTS}`,
      )
  );
}
