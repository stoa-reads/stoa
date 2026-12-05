// Reading Room. Discover at /
// first, built only with STOA_READING_ROOM=1. The other pages keep the Gallery look until the rollout reaches them.
// This file only lays out what scripts/books.mjs hands it: every book, reason and trust line comes from the data,
// and a section with nothing to show is left out.

import { readFileSync } from 'node:fs';
import { brandTitle } from './page-title.mjs';
import { signinOn, moreLikeLink } from './gallery.mjs';
import { siteHeader } from '../shared/discover/site-header.mjs';
import { siteFooter } from '../shared/discover/site-footer.mjs';
import { INVITE_LINE, inviteOnlyOn, setBest, getFeature, setFeature, bestGloss, waysIn, subjectList, genreList, discoverMenu, searchSheet, searchField, ALL_LISTS, allListsOn } from '../shared/discover/discover-parts.mjs';
import { coverBox, toneOf, firstAuthor } from './cover-tone.mjs';
import * as DH from '../shared/discover/home.mjs';
import { ALL_GENRES_HREF } from '../shared/discover/genres.mjs';
import { bylineForms } from '../shared/onboarding/onboarding.js';
import { namesOf } from '../shared/discover/fit.js';
import { BOTM_LABEL, BOTM_PATH, BOTM_INTRO, monthLabel } from './botm.mjs';
import { gradeOf, gradesOn } from './grade.mjs';
import { stoaGrade } from '../shared/discover/stoa-grade.mjs';
import { tileProofInfo, tileProofClass, tileByline, tileTitle, tileTitleClass, rowProofInfo, rowFullProof, bestProof, bestRowProof } from './tile-proof.mjs';
export { firstAuthor };

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The switch. false: / is the Gallery Home, as today. true: / is Discover in the Reading Room look. Flipping back is
 * this one line and a rebuild. STOA_READING_ROOM=1 or =0 overrides it for one build (Juno's and Vera's gate).
 */
export const READING_ROOM = true;
export const readingRoomOn = (env = process.env) =>
  env.STOA_READING_ROOM === '1' ? true : env.STOA_READING_ROOM === '0' ? false : READING_ROOM;

const SITE = 'https://stoareads.com';
// One site (ONE_SITE on since Nov 13; R3-39, Vera B VB-21): the app's pages live on this site, so its links are this
// site's own paths, with no hop through stoareads.app's forward. The page modules read the empty meta the same way.
const APP = '';

export const VALUE_LINE = 'Where great minds meet.'; // the tagline
export const EXAMPLES = ['books on better decisions', 'Robert Caro', 'where to start with the Stoics'];
export const RANKED_MAX = 12; // the Stoa's best rail (SPEC-HOME §3)

/**
 * Home v2 (HOME-DISCOVER-V2 §v2.2, Juno; audience is the tech industry), behind STOA_HOME_V2=on
 * until Juno and Vera pass it. The H1 stays the tagline; this line sits under it. Try leads with tech asks. The first
 * rail is the verified tech picks (the Recommended in tech list) and Stoa's best moves below Ways in.
 */
export const homeV2 = (env = process.env) => env.STOA_HOME_V2 !== 'off'; // on by default (Juno, #693); STOA_HOME_V2=off restores the old home
export const HOME_V2_LEDE = 'Books the best builders learn from.';
export const HOME_V2_EXAMPLES = ['first-time manager', 'how to think about AI', 'books on startups'];
export const FOUNDERS_TITLE = 'What tech builders recommend'; // Juno, #693: the leads include product people and engineers
/**
 * Home v2's topic chips (HOME-DISCOVER-V2 §v2.2, Juno): "What are you working on?", then one row of topics, Startups by
 * default. A tap re-tunes the two rails under it in place: What tech builders recommend puts the topic's books first, and
 * Stoa's best becomes Best in {topic}. `scope` is the genres (and genre/sub-genre pairs) a topic's books come from, as
 * data/catalog/genres.json names them; All has none. A topic is offered only when its Best in row holds at least
 * TOPIC_MIN books, so a tap never leaves a thin row.
 */
export const TOPIC_PROMPT = 'What are you working on?';
export const TOPIC_DEFAULT = 'startups';
export const TOPIC_MIN = 8;
export const HOME_TOPICS = [
  { id: 'startups', label: 'Startups', scope: [['startups'], ['biography-and-memoir', 'founders-and-builders']], href: '/subject/startups' },
  { id: 'product', label: 'Product', scope: [['product-and-design']], href: '/subject/product-and-design' },
  { id: 'engineering-and-ai', label: 'Engineering and AI', scope: [['ai-and-computing']], href: '/subject/technology' },
  { id: 'leadership', label: 'Leadership', scope: [['leadership']], href: '/subject/leadership' },
  { id: 'investing', label: 'Investing', scope: [['economics', 'investing-and-markets']], href: '/subject/economics/investing-and-markets' },
  { id: 'strategy', label: 'Strategy', scope: [['strategy']], href: '/subject/business' },
  { id: 'mind', label: 'Mind', scope: [['psychology']], href: '/subject/psychology' },
  { id: 'history', label: 'History', scope: [['history']], href: '/subject/history' },
  { id: 'all', label: 'All', scope: null, href: null },
];
export const topicPath = (id) => `/home-topic/${id}.json`;
/** A topic's rail titles: the tech rail keeps its name; Stoa's best reads "Best in Startups" (All: Stoa's best). */
export const topicBestTitle = (t) => (t.scope ? `Best in ${t.label}` : 'Stoa’s best');
export const RAIL_MAX = 5;
export const START_MAX = 10;

export const I_SEARCH =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_SAVE =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 4h10v16l-5-3.5L7 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

/**
 * The one trust line a card shows (PEOPLE-AND-LISTS §4, Juno 16:50 UTC Nov 22): the strongest single proof. Recommenders
 * first: the verified people behind the book's Recommended by section (`people`, newest source first), else the ones
 * the ranking counts; one reads "Recommended by Patrick Collison", two name both, more read "… and 5 more". A prize
 * line only when no one recommends it (prizes weigh 0 in the mix); else its length; never "Editorial pick".
 */
const VERB = { winner: 'Won', finalist: 'Finalist for', shortlist: 'Shortlisted for', longlist: 'Longlisted for' };
const STRENGTH = { winner: 0, finalist: 1, shortlist: 1, longlist: 2 };
// The names are the proof (Juno, #687): one reads "Recommended by Patrick Collison", two "… by A and B", more "… by A
// and 5 more", the newest source first. A tile or row too narrow for the names says "Recommended by N people"
// (tile-proof.mjs); never a bare surname with a count.
export const recommendedLine = (names) =>
  !names.length ? '' : `Recommended by ${names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} more`}`;
export function trustLine({ recognition = [], basis = [], pick = false, pages = null, people = null }) {
  // cited: a prize or a named recommender with a source, the only proof a Stoa Society pick may carry (Theo).
  // people: the verified recommenders (People on), the only names a card may show, even when there are none (Vera A,
  // #687: a held show's guest has no Recommended by section, so no card names them). null (People off): the basis.
  const names = people ? [...new Set(people.filter(Boolean))] : [...new Set(basis.filter((e) => e?.kind === 'recommendation' && e.name).map((e) => e.name))];
  if (names.length) return { text: recommendedLine(names), ev: true, cited: true };
  const r = recognition
    .filter((x) => x && VERB[x.status] && x.prize && x.year && x.url)
    .sort((a, b) => STRENGTH[a.status] - STRENGTH[b.status] || b.year - a.year)[0];
  if (r) return { text: `${VERB[r.status]} the ${r.prize}, ${r.year}`, ev: true, cited: true };
  // No "Editorial pick": our own say-so is not evidence (WS-29, SPEC-SHELL §3). No counted evidence, no proof line.
  const n = Number(pages);
  if (Number.isInteger(n) && n > 0) return { text: `${n < 250 ? 'Short' : n <= 450 ? 'Medium' : 'Long'}, ${n.toLocaleString('en-US')} pages`, ev: false };
  return null;
}

/** Vera's same-book check (WS-53): which book a card is and the proof line it shows (empty: none). */
const hook = (r) => ` data-book-id="${esc(r.id)}" data-proof="${r.trust?.ev ? esc(r.trust.text) : ''}"`;
const trust = (t) => (t ? `<p class="tr${t.ev ? '' : ' n'}">${esc(t.text)}</p>` : '');
const byline = (r) => [r.by, r.year].filter(Boolean).map(esc).join(', ');
/**
 * A row's one-line byline (Juno on #367): the fullest form drawn, and the §7.2a ladder in data-forms for fit.js to
 * step down when it doesn't fit, so it is never cut. The year stays on every form.
 */
const bylineLine = (r) => {
  const forms = bylineForms(namesOf(r.by)).map((f) => [f, r.year].filter(Boolean).join(', '));
  const attr = forms.length > 1 ? ` data-forms="${esc(JSON.stringify(forms))}"` : '';
  return `<p class="by" title="${byline(r)}"${attr}>${byline(r)}</p>`;
};

/**
 * A cover in a 2:3 box: the title and author block (SPEC §4 cover fallback) always drawn underneath, the image on
 * top. site.js takes away an image that fails to load, so a dead cover looks the same as no cover (Juno, gate round 1).
 * Width and height hold the box, so nothing shifts.
 */
export function cover(r, { width = 184, priority = false, eager = false } = {}) {
  return coverBox({ src: r.coverSrc, title: r.title, by: r.by, tone: toneOf(r), width, priority, eager });
}

/** Save: the app's save link (site.js saves in place when signed in here). A book the app can't save shows none. */
/** The rail card's save icon (PL18b): the same bookmark, its stroke from .ri-save in reading-room.css. */
const I_SAVE_S = '<svg class="ri-save" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v16l-5-3.5L7 20z"/></svg>';

function save(r, cls = 'sv-s', { icon = false } = {}) {
  if (!r.saveHref) return '';
  const name = String(r.title).split(':')[0].trim();
  return `<a class="${cls}" href="${esc(r.saveHref)}" aria-label="Want to read ${esc(name)}">${icon ? I_SAVE_S : I_SAVE}<span>Want to read</span></a>`;
}

/** The one status control (F3): Want to read, which status.js turns into the book's state on My Shelf. */
const saveRead = (r) => { const ml = moreLikeLink(r); return r.saveHref || ml ? `<div class="sv-ri">${save(r)}${ml}</div>` : ''; };

// My Shelf leaves the serif heading face to load in its turn (font-display: swap), so the member's books and the
// catalogue files go first on a slow phone (speed-app, sprint 6; Juno OKs the heading's swap).
// A page of S7 rows (lists, likes, Best of) sets every title in Public Sans 600 above the fold, so it preloads that
// face too and a title has its own widths at first paint (VB-62: "Chatter: The Voice…" wrapped 4 lines, then 3).
const ROW_PAGES = /^\/(list|like|best)(\/|$)/;
export function readingRoomHead({ title: name, description, path, image, extra = '', botm = '' }) {
  const url = SITE + path;
  const title = brandTitle(name);
  return `<!doctype html>
<html lang="en" class="rr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="theme-color" content="#fbfbf9" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#111215" media="(prefers-color-scheme: dark)" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="StoaReads" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${SITE}${image.src}" />
    <meta property="og:image:alt" content="${esc(image.alt)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="${url}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${SITE}${image.src}" />
    <meta name="stoa-app" content="${APP}" />
    <link rel="canonical" href="${url}" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png" />
    <link rel="preconnect" href="https://covers.openlibrary.org" />
    <link rel="preconnect" href="https://archive.org" />
    <link rel="dns-prefetch" href="https://books.google.com" />
${path === '/me/shelf' ? '' : '    <link rel="preload" href="/fonts/newsreader-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin />\n'}    <link rel="preload" href="/fonts/public-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />
${ROW_PAGES.test(path) ? '    <link rel="preload" href="/fonts/public-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin />\n' : ''}${botm ? `    <meta name="stoa-botm" content="${esc(botm)}" />\n` : ''}${signinOn() ? '    <script src="/session-state.js"></script>\n' : ''}${signinOn() && path === '/me/shelf' ? '    <script src="/shelf-early.js" async></script>\n' : ''}${path === '/browse' ? '    <script src="/search-early.js" async fetchpriority="high"></script>\n' : ''}    <link rel="stylesheet" href="/css/reading-room.css" />
    <link rel="stylesheet" href="/css/menu.css" />
    <script type="module" src="/site.js"></script>${extra}
  </head>
`;
}

/**
 * The desktop Discover panel (SPEC-DISCOVER-SYSTEM §3): the shared Ways in on the left, the 13 subjects in two columns
 * on the right, then Open Discover. The same pieces as home, the search sheet and /discover (§2).
 */
export const setBestLink = setBest;

/**
 * The featured Best of (near the year's end, Best of the year leads;
 * Juno's placement): data/home-feature.json turns it on for one year. The build calls setHomeFeature after the year's
 * list is known; Home and Discover then draw featureHtml at their top, the header adds the nav link, the menus put it
 * first in Ways in, and Home's Ways in drops its tile. Off in the file, or a year with too few books, and nothing shows.
 */
export function readHomeFeature(file = new URL('../data/home-feature.json', import.meta.url)) {
  try {
    const f = JSON.parse(readFileSync(file, 'utf8'));
    return f?.on && Number.isInteger(f.year) ? { year: f.year, dek: String(f.dek || '') } : null;
  } catch {
    return null;
  }
}
let FEATURE_DEK = '';
let FEATURE_ROWS = [];
/** `rows` are the year's own Best of page rows (bestYears, argmax order), so the band shows what the page ranks, year-end
 * picks included as their cited proof line (#705); without them the band falls back to the page's Ways in fan. */
export function setHomeFeature(cfg, best, rows = []) {
  const on = cfg && best && Number(best.year) === cfg.year && best.n >= DH.FEATURE_MIN;
  FEATURE_DEK = on ? cfg.dek : '';
  FEATURE_ROWS = on ? rows : [];
  return setFeature(on ? { href: best.href, label: best.label || `Best of ${best.year}` } : null);
}
/** The band's html from the year's rows (else the page's fans), or '' when no feature is on. Each card shows its proof line
 * alone, as its book page does (WS-53), never the list's "and N more". */
export function featureHtml(fans, parts) {
  const f = getFeature();
  if (!f) return '';
  return DH.featureBand((FEATURE_ROWS.length ? FEATURE_ROWS : fans?.get(f.href) || []).map((r) => homeView({ ...r, trust: r.plainTrust || r.trust }, 'tile')), parts, { href: f.href, title: f.label, dek: FEATURE_DEK });
}
export { bestGloss };
export { discoverMenu };

const I_MENU =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_CLOSE =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_CARET =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * Header (SPEC §4, IA §1): the shared header (shared/discover/site-header.mjs, SPEC-ONE-HEADER §1) in this page's body,
 * after the skip link. menu.css loads in the head (readingRoomHead, roomShell, oldShell), so the header paints styled (R3-76). Signed in and in the one-site mode, Clubs comes first, as in the app's header
 *.
 */
export function readingRoomHeader({ current = 'discover', signin = signinOn(), tab } = {}) {
  return `  <body class="dh-rails">
    <a class="skip" href="#main">Skip to the books</a>
${siteHeader({ current, app: APP, signin, ...(tab === undefined ? {} : { tab }) })}`;
}

/**
 * One shell on every template (WS-52a, SPEC-SHELL §1): a Gallery page keeps its body but takes the Reading Room
 * header and footer (no navy band, same marks, same account links), with shell.css after gallery.css to style them.
 */
export function roomShell(html, name = '') {
  const top = html.indexOf('  <body>\n    <a class="skip" href="#main">Skip to the page</a>\n    <header class="hd">');
  const dialogEnd = html.indexOf('    </dialog>\n', top);
  const foot = html.lastIndexOf('    <footer class="ft">');
  if (top < 0 || dialogEnd < 0 || foot < 0) return html;
  const head = html
    .slice(0, top)
    .replace('<html lang="en" class="no-js">', '<html lang="en" class="no-js gx">')
    .replace('    <link rel="stylesheet" href="/css/gallery.css" />\n', '    <link rel="stylesheet" href="/css/gallery.css" />\n    <link rel="stylesheet" href="/css/shell.css" />\n    <link rel="stylesheet" href="/css/menu.css" />\n')
    .replace('content="#0f1b3d" media="(prefers-color-scheme: light)"', 'content="#fbfbf9" media="(prefers-color-scheme: light)"')
    .replace('content="#161b2c" media="(prefers-color-scheme: dark)"', 'content="#111215" media="(prefers-color-scheme: dark)"');
  const body = html.slice(dialogEnd + '    </dialog>\n'.length, foot);
  return `${head}${readingRoomHeader({ current: underDiscover(name) ? 'under' : 'page' })}${body}${readingRoomFooter()}`;
}

/** Polish PL3 (Juno): a book, genre, collection, list or author page is under Discover, so its header marks Discover. */
export function underDiscover(name) {
  return /^site\/(book|subject|collection|lists?|author|best|browse|search)\//.test(name);
}

/** The same for the pages still on the first site's header (/start, /kept, /changelog, /open-source). */
export function oldShell(html) {
  const top = html.indexOf('  <body>\n    <a class="skip" href="#main">Skip to content</a>\n    <header class="site-header');
  const headerEnd = html.indexOf('\n    </header>\n', top);
  const foot = html.lastIndexOf('    <footer class="site-footer">');
  if (top < 0 || headerEnd < 0 || foot < 0) return html;
  const head = html.slice(0, top).replace('<html lang="en" class="no-js">', '<html lang="en" class="no-js gx">').replace(/(\n    <link rel="stylesheet" href="\/css\/[a-z-]+\.css" \/>)(?![\s\S]*<link rel="stylesheet")/, '$1\n    <link rel="stylesheet" href="/css/shell.css" />\n    <link rel="stylesheet" href="/css/menu.css" />');
  const body = html.slice(headerEnd + '\n    </header>\n'.length, foot);
  return `${head}${readingRoomHeader({ current: 'page' })}${body}${readingRoomFooter()}`;
}

/** Footer (SPEC-SHELL §4): the wordmark and the tagline, "Where great minds meet.", then About, Privacy, Terms, Contact. */
/**
 * My books (SPEC-LIBRARY L4): an empty shell. site.js mounts the shared library module in [data-library] for a member
 * signed in here; the member's books come from /api/me/books, never from this page. Signed out, it says only how in.
 */
/**
 * My books. `longTitles`: the main titles Theo checked and found no established short form for (short-titles.tsv), which
 * the shelf alone may set on its widest spine, 84 px in six lines (Juno, #381). Data, never run (CSP-safe).
 */
/**
 * For you's one tile as a template (Discover's row and My Shelf's, R3-34): the rails' own railTile with the rails' own
 * actions, marked __ID__, __PATH__, __FROM__, __TITLE__, __T__, __BY__ and __LEAD__ for site/discover-for-you.js to
 * fill, and the cover's place marked for this site's cover box. Empty when the host has no actions.
 */
export function forYouTileTpl(parts = null) {
  return parts?.acts
    ? DH.railTile(
        { id: '__ID__', path: '__PATH__', title: '__TITLE__', by: '__BY__', proof: '', saveHref: '/save/__ID__?from=__FROM__', tile: { t: '__T__', by: [[false, '__BY__', true]], p: '__LEAD__' } },
        { ...parts, acts: (r) => parts.acts(r, { icon: true }), cover: () => '<span data-fy-cover></span>' }, // icon: PL18's tooltips (Iris)
      )
    : '';
}

/**
 * For you's tiles before it is the reader's own (Juno, Nov 29): Stoa's best in the shipped ranking's order, as the rail
 * card For you draws, for site/discover-for-you.js to show when the reader has told Stoa nothing yet or turned personal
 * picks off. No member data. Without "More like this", as For you's own tiles, so nothing moves when it turns ready.
 */
export function forYouBestTiles(rows = [], parts = homeParts(), n = 10) {
  return rows
    .slice(0, n)
    .map((r) => DH.railTile(homeView(r, 'tile'), parts))
    .join('')
    .replace(/<a class="ml-a" [^>]*>More like this<\/a>/g, '');
}

export function myBooksMain(longTitles = [], start = []) {
  // R3-10 (Juno): signed out, the page doesn't end at the button. "Start with these" is Stoa's best as the real rail
  // card; its Want to read is the app's /save/, which sends a visitor to sign-up and back. No member's shelf is drawn.
  // Its head is the signed-in shelf's section size (lib-h, 20/22 px), under the 28 px h1 at every width (Vera).
  // Its cover credit sits in the rail, signed-out only, so the build names the sources in place (not in a .wrap of its own).
  const parts = homeParts();
  const rail = start.length
    ? `
        <section class="sec lib-start" aria-labelledby="lst">${head2('lst', 'Start with these', { href: '/discover?ranked=1', label: 'See all' }).replace('<h2 class="sh"', '<h2 class="sh lib-h"')}<ul class="rail">${start
          .slice(0, RAIL_MAX)
          .map((r) => DH.railTile(homeView(r, 'tile'), parts))
          .join('')}</ul><p class="cover-credit">Covers from <a href="https://openlibrary.org">Open Library</a>.</p></section>`
    : '';
  // R3-34: For you on the signed-in shelf draws this tile, the one card everywhere (Juno).
  const fyTpl = forYouTileTpl(parts);
  const long = longTitles.length ? `\n      <script type="application/json" id="sh-long">${JSON.stringify(longTitles).replace(/</g, '\\u003c')}</script>` : '';
  return `    <main id="main" class="w lib-page">${long}
      <div class="lib-slot" data-library data-signed-in-only></div>${fyTpl ? `
      <template class="fy-tile">${fyTpl}</template>` : ''}
      <div class="lib-out" data-signed-out-only>
        <h1 class="lib-h1">My Shelf</h1>
        <p class="lib-line">Every book you want to read, are reading and have finished, on one shelf.</p>
        <p class="lib-line">Rate them in a tap, and the picks for you get sharper.</p>
${
          // Invite-only Stoa (Juno, Dec 2): the prompt's button is Sign in, with how a new reader gets in under it.
          inviteOnlyOn()
            ? `
        <p class="lib-go"><a class="lib-join" href="/api/session/start?to=%2Fme%2Fshelf" data-session-signin>Sign in</a></p>
        <p class="lib-line lib-have lib-invite">${INVITE_LINE}</p>`
            : `
        <p class="lib-go"><a class="lib-join" href="/start?to=%2Fme%2Fshelf">Create free account</a></p>
        <p class="lib-line lib-have">Already have an account? <a href="/api/session/start?to=%2Fme%2Fshelf" data-session-signin>Sign in</a></p>`
        }${rail}
      </div>
    </main>
`;
}

/**
 * Your taste (SPEC-MYBOOKS-M §M3): an empty shell. site.js mounts the shared page in [data-taste] for a member signed in
 * here; the member's taste comes from /api/me/taste, never from this page. Signed out, it says only how in.
 */
export function tasteMain() {
  return `    <main id="main" class="w tst-page">
      <div class="tst-slot" data-taste data-signed-in-only></div>
      <div class="tst-out" data-signed-out-only>
        <h1 class="tst-h1">Your taste</h1>
        <p class="tst-line"><a href="/api/session/start?to=%2Ftaste" data-session-signin>Sign in</a> or <a href="/start">create a free account</a>.</p>
      </div>
    </main>
`;
}

export function readingRoomFooter() {
  return `${siteFooter({ grades: gradesOn() })}  </body>
</html>
`;
}

const head2 = DH.head2;


/**
 * One book row (SPEC-SHELL §7.3): numeral (when ranked), cover, the text column clamped, and the actions in their own
 * column on desktop (under the text on a phone), top-aligned with the title. Highly ranked and the Society preview.
 * `note` is one muted line of fact under the title (UX-15: "Not yet on Stoa’s shelf" on a list's plain rows).
 * `cite` (trusted html, people.mjs citeLink) takes the proof slot on a person's page: the source, linked (PEOPLE §2).
 */
/**
 * A row's proof: the short form (rowProofInfo) by default; the full line with `fullProof: true`; and with
 * `fullProof: 'fit'` the full line, stepped down under 600 px only where it doesn't fit (proofLine, R3-9).
 */
const rowProof = (text, fullProof) => (fullProof ? text : rowProofInfo(text).text);
/**
 * R3-9: the full line from 600 px up; under 600, where it won't fit the row's 2 lines, the R3-1 chain's form, drawn
 * only when it differs. The other form is display:none, so one line is read.
 */
const proofLine = (text) => {
  const narrow = rowFullProof(text);
  if (narrow === text) return `<p class="tr"><span>${esc(text)}</span></p>`;
  if (!narrow) return `<p class="tr pf-wide"><span>${esc(text)}</span></p>`;
  return `<p class="tr"><span class="pf-w">${esc(text)}</span><span class="pf-n">${esc(narrow)}</span></p>`;
};
/** A row's Stoa grade (SPEC-STOA-GRADE): the tier it carries (rows.json), else the build's; null when there is none. */
export const gradeFor = (r) => r.grade ?? gradeOf(r.id);
/** The grade on its own line under the byline, or nothing at all. */
export const gradeLine = (r) => {
  const g = stoaGrade(gradeFor(r));
  return g ? `<p class="stg-l">${g}</p>` : '';
};

/**
 * A Best of row's proof line, measured: `w` from 600 px, `n` under it ('' when only the wide line is shown). rows.json
 * carries it as `tr` (collection-rows.mjs bestTr), so the app draws the same line without the glyph tables.
 */
export function bestLine(text, usual = rowProof(text, false)) {
  if (!usual) return { n: '', w: '' };
  const w = bestRowProof(text, usual);
  return { n: bestProof(text), w };
}

export function bookRow(r, { n = null, priority = false, fullProof = false, best = false } = {}) {
  const fit = fullProof === 'fit' && r.trust?.ev;
  // Best of under 372: the rank moves inline before the title (.n-in), so the title keeps its width (Juno, round 3).
  // Its proof line runs through strict lead-fit for the phone's narrow column (bestProof); from 600 the row's usual line
  // comes back, so a desktop reader keeps the fuller fact. Only one of the two is ever shown (or read out).
  const usual = !r.trust?.ev || fit ? '' : rowProof(r.trust.text, fullProof);
  const { n: narrow, w: wide } = best && usual ? bestLine(r.trust.text, usual) : { n: usual, w: usual };
  const line = fit
    ? proofLine(r.trust.text)
    : !wide
      ? ''
      : narrow === wide
        ? `<p class="tr"><span>${esc(wide)}</span></p>`
        : `<p class="tr${narrow ? '' : ' tr-wide'}">${narrow ? `<span class="tr-n">${esc(narrow)}</span>` : ''}<span class="tr-w">${esc(wide)}</span></p>`;
  return `<li class="brow"${hook(r)}>${n == null ? '' : `<span class="n" aria-hidden="true">${n}</span>`}<a class="cv-a" href="${esc(r.path)}" tabindex="-1" aria-hidden="true">${cover(r, { width: 80, priority })}</a><div class="rt"><h3 title="${esc(r.title)}">${n == null ? '' : `<span class="n-in" aria-hidden="true">${n} </span>`}<a class="t-a" href="${esc(r.path)}">${esc(r.title)}</a></h3>${bylineLine(r)}${gradeLine(r)}${
    r.why ? `<p class="why">${esc(r.why)}</p>` : ''
  }${r.note ? `<p class="tr nt"><span>${esc(r.note)}</span></p>` : ''}${r.cite ? `<p class="tr pp-c">${r.cite}</p>` : line}</div>${saveRead(r)}</li>`;
}

/**
 * No book twice (SPEC §5): each section takes only what earlier sections didn't, in page order. Returns the
 * sections' rows, each cut to its size.
 */
export function dedupe(sections) {
  const seen = new Set();
  return sections.map(({ rows, max }) => {
    const out = [];
    for (const r of rows) {
      if (out.length >= max) break;
      if (!r || seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
    }
    return out;
  });
}

/**
 * Discover's <main> (SPEC §5, IA §3). Rows are { id, title, by, year, why, coverSrc, path, trust, saveHref }.
 * - lead: Today's book (a pick with a verified cover, chosen by the day), with `buy` (an anchor) and `buyNote`.
 * - topics: the 12 ({ label, href }). path: { href, line, steps: [{ stage, row }] }.
 * - ranked, start, recent, awards: candidate rows in their own order; prizes: chips ({ name, href }).
 */
/** The home's parts for shared/discover/home.mjs: this site's cover box, byline ladder and search form. */
const SEARCH = `<form class="big-q sf" role="search" action="/browse" method="get">${searchField({ id: 'q', icon: I_SEARCH })}</form>`;
export const homeParts = () => ({
  cover: (r, o) => cover(r, o),
  forms: (by) => bylineForms(namesOf(by)),
  search: SEARCH,
  // A rail card's actions are icons with a tooltip (polish PL18b); rows keep their words.
  acts: (r, o = {}) => (r.saveHref ? save(r, 'sv-s', o) : '') + moreLikeLink(r),
  buy: (r) => (r.buy ? `<p class="buy-l">${r.buy}</p>${r.buyNote ? `<p class="buy-n">${r.buyNote}</p>` : ''}` : ''),
});

const classOf = (attr) => attr.match(/class="([^"]*)"/)?.[1] || '';
/**
 * What the shared rails need measured, once, here (tile-proof.mjs's tables and Theo's files): a tile's title, proof and
 * byline, or Today's book's title and short proof. home-rows.json carries the same fields for the app.
 */
export function homeFields(r, kind) {
  if (kind === 'tile') {
    const t = tileTitle(r.title);
    const pi = r.trust?.ev ? tileProofInfo(r.trust.text, r.proofLines ? { lines: r.proofLines } : {}) : null;
    return { tile: { t: t.text, tc: classOf(tileTitleClass(t)), p: pi ? pi.text : null, pc: pi ? classOf(tileProofClass(pi)) : '', by: tileByline(r.by).parts } };
  }
  if (kind === 'today') return { today: { t: tileTitle(r.title).text, p: r.trust?.ev ? rowProofInfo(r.trust.text).text : null } };
  return {};
}
/** A build row as the shared renderer reads it: its counted proof (or null) and the measured fields. */
const homeView = (r, kind) => ({ ...r, proof: r.trust?.ev ? r.trust.text : null, ...homeFields(r, kind), ...(gradeFor(r) ? { grade: gradeFor(r) } : {}) });

/**
 * Stoa’s book of the month as Home and Discover draw it (SPEC-BOOK-OF-MONTH §3a, §3b): Today's book's one row as is,
 * under its h2 with Past months. `r` is a build row; `r.out` (the publisher's date, "Out March 3, 2026") takes the proof
 * slot of a book not yet published. data-botm-month lets site.js hide a section left over from an earlier month.
 */
export function botmSection(r, month, { id = 'bm', cls = 'w sec' } = {}) {
  if (!r) return '';
  const v = homeView(r, 'today');
  if (r.out) v.today = { ...v.today, p: r.out };
  return `
      <section class="${cls} bm-r" aria-labelledby="${id}" data-botm-month="${esc(month)}">${head2(id, BOTM_LABEL, { href: BOTM_PATH, label: 'Past months' })}<ul class="rank one">${DH.todayRow(v, homeParts())}</ul></section>`;
}

/**
 * Home's hero feature (R3-96, Juno's HOME-HERO-BOTM): the book of the month as one card in the hero's right column,
 * where the cover fan was. A lead-in, a large real cover, title, author, the tools and Past months. No blurb and no
 * proof line: nothing is written for it. The Buy's disclosure goes under the hero (homeAfterHero), once.
 */
export function botmCard(r, month, parts) {
  if (!r) return '';
  const t = tileTitle(r.title).text;
  const acts = parts.acts(r);
  const lead = `${BOTM_LABEL} for ${monthLabel(month).split(' ')[0]}`;
  return `<section class="dh-bmc bm-r" aria-labelledby="bm" data-botm-month="${esc(month)}"><div class="dh-bmb" data-book-id="${esc(r.id)}"><div class="dh-bmt"><h2 class="dh-bml" id="bm">${esc(lead)}</h2><a class="cv-a" href="${esc(r.path)}" tabindex="-1" aria-hidden="true">${parts.cover(r, { width: 120, eager: true, priority: true })}</a><h3 title="${esc(r.title)}"><a class="t-a" href="${esc(r.path)}">${esc(t)}</a></h3>${r.by ? `<p class="by">${esc(r.by)}</p>` : ''}${r.out ? `<p class="tr"><span>${esc(r.out)}</span></p>` : ''}${acts ? `<div class="sv-ri">${acts}</div>` : ''}<div class="dh-bmf">${r.buy ? `<p class="buy-l">${r.buy}</p>` : ''}<p class="dh-bmp"><a href="${esc(BOTM_PATH)}">Past months</a></p></div></div></div></section>`;
}

/**
 * Today's book as one quiet line under the hero (R3-96): "Today's book: Title, Author →", the whole line one link to
 * its page. No cover, no tools. data-td-line styles it; the classes keep the section the home's one Today's book.
 * The arrow sits behind a no-break space so it never wraps onto a line alone (R3-102, Juno).
 */
export function todayLine(r) {
  if (!r) return '';
  const t = tileTitle(r.title).text;
  const by = firstAuthor(r.by) || '';
  return `
      <section class="w sec td-r" data-td-line aria-labelledby="td"><p><span class="td-k" id="td">Today’s book:</span> <a class="t-a" href="${esc(r.path)}"><span class="td-t">${esc(t)}</span>${by ? `<span class="td-by">, ${esc(by)}</span>` : ''}<span class="td-ar" aria-hidden="true">&nbsp;→</span></a></p></section>`;
}

/** Today's book in the hero's card slot, the same size as the pick's card (no pick this month, R3-96). */
export function todayCard(r, parts, { lcp = true, alt = false } = {}) {
  if (!r) return '';
  const t = tileTitle(r.title).text;
  const acts = parts.acts(r);
  const id = alt ? 'td-c' : 'td';
  return `<section class="dh-bmc td-r${alt ? ' dh-td-alt' : ''}" aria-labelledby="${id}"><div class="dh-bmb" data-book-id="${esc(r.id)}"><div class="dh-bmt"><h2 class="dh-bml" id="${id}">Today’s book</h2><a class="cv-a" href="${esc(r.path)}" tabindex="-1" aria-hidden="true">${parts.cover(r, lcp ? { width: 120, eager: true, priority: true } : { width: 120 })}</a><h3 title="${esc(r.title)}"><a class="t-a" href="${esc(r.path)}">${esc(t)}</a></h3>${r.by ? `<p class="by">${esc(r.by)}</p>` : ''}${acts ? `<div class="sv-ri">${acts}</div>` : ''}${r.buy ? `<div class="dh-bmf"><p class="buy-l">${r.buy}</p></div>` : ''}</div></div></section>`;
}

/** Home's Your clubs frame (R3-92): site/my-clubs.js swaps it for the strip; CSS shows it only signed in with data-ycrh. */
export const HOME_CLUB_HOLD = `
      <section class="w sec ycr ycr-hold" data-ycr-hold aria-hidden="true"><h2 class="sh">Your clubs</h2></section>`;

/**
 * One S7 result row drawn at build time, the same markup search.js roomRow() draws (cover 64, title as h2, "Author,
 * year", one line in the proof slot, Want to read and I've read it). `line` is the row's one fact: here the month.
 */
export function s7Row(r, line) {
  const by = [r.by, r.year].filter(Boolean).join(', ');
  return `<li class="rs-row find-item" data-id="${esc(r.id)}"><a class="rs-cv" href="${esc(r.path)}" tabindex="-1" aria-hidden="true">${cover(r, { width: 64 })}</a><div class="rs-tx"><h2><a class="t-a" href="${esc(r.path)}">${esc(r.title)}</a></h2>${by ? `<p class="by">${esc(by)}</p>` : ''}</div><div class="rs-tr">${line ? `<p class="tr n">${esc(line)}</p>` : ''}</div>${r.saveHref || moreLikeLink(r) ? `<div class="rs-sv sv-ri">${save(r, 'sv-s', { icon: true })}${moreLikeLink(r)}</div>` : ''}</li>`;
}

/** /book-of-the-month (§3d): h1, the one intro line, then every month so far as S7 rows, newest first. */
export function botmArchiveMain(items) {
  return `    <main id="main">
      <section class="w rs bm-a" aria-labelledby="bm-t">
        <h1 id="bm-t">${esc(BOTM_LABEL)}</h1>
        <p class="bm-l">${esc(BOTM_INTRO)}</p>
        <ol class="rs-list">${items.map(({ row, label }) => s7Row(row, label)).join('')}</ol>
      </section>
    </main>
`;
}

/** "What are you working on?" and its chips (v2.2): toggle buttons, the chosen one pressed. home-topics.js swaps the rails. */
export function topicChips(topics, topic, lead = null) {
  const li = topics.map((t) => `<li><button type="button" class="dh-tpc" data-topic="${esc(t.id)}" aria-pressed="${t.id === topic.id}">${esc(t.label)}</button></li>`).join('');
  return `
      <section class="w dh-tp" aria-labelledby="tp" data-home-topics="${esc(topic.id)}"${lead ? ` data-lead="${esc(lead)}"` : ''}><h2 class="dh-tpq" id="tp">${esc(TOPIC_PROMPT)}</h2><ul class="dh-tpl" role="list">${li}</ul></section>`;
}

/**
 * /home-topic/<id>.json, one a topic: its two rails as the tiles Home draws (title, See all and each tile's id and HTML).
 * One file serves every day's home, so each rail carries one book more than it shows: home-topics.js drops the day's
 * Today's book (the section's data-lead) and keeps the first RANKED_MAX, as discoverRows does on the page itself.
 */
export function homeTopicFiles(input) {
  const parts = homeParts();
  const out = {};
  for (const t of input.homeTopics || []) {
    const [fi, sb] = dedupe([
      { rows: t.founders, max: RANKED_MAX + 1 },
      { rows: t.ranked, max: RANKED_MAX + 1 },
    ]);
    const items = (rows) => rows.map((r, i) => ({ id: r.id, html: DH.railTile(homeView(r, 'tile'), parts, { eager: i < 3 }) }));
    out[`site${topicPath(t.id)}`] = `${JSON.stringify({
      topic: t.id,
      max: RANKED_MAX,
      fi: { title: FOUNDERS_TITLE, href: input.links?.founders || '', items: items(fi) },
      sb: { title: topicBestTitle(t), href: t.href || input.links?.ranked || '/discover?ranked=1', items: items(sb) },
    })}\n`;
  }
  return out;
}

/** The rows the home draws, each book once (dedupe), in the order its sections claim them. site/home-rows.json is these. */
export function discoverRows({ lead = null, ranked = [], path = null, start = [], recent = [], awards = [], founders = [] }) {
  const steps = path?.steps || [];
  const [leadRows, founderRows, rankRows] = dedupe([
    { rows: [lead], max: 1 },
    { rows: founders, max: RANKED_MAX },
    { rows: ranked, max: RANKED_MAX },
  ]);
  // The path's stages, one book each and aligned by stage: a stage whose first book the lead or Stoa's best already
  // shows takes its next book (its alts), so the path stays whole when the ranking lifts a step book into Stoa's best.
  const seen = new Set([...leadRows, ...founderRows, ...rankRows].map((r) => r.id));
  const pathRows = steps.map((s) => {
    const r = (s.alts || [s.row]).find((x) => x && !seen.has(x.id)) || null;
    if (r) seen.add(r.id);
    return r;
  });
  const [startRows, recentRows, awardRows] = dedupe([
    { rows: [...seen].map((id) => ({ id })), max: Infinity },
    { rows: start, max: START_MAX },
    { rows: recent, max: RAIL_MAX },
    { rows: awards, max: RAIL_MAX },
  ]).slice(1);
  return { leadRows, founderRows, rankRows, pathRows, startRows, recentRows, awardRows };
}

export function discoverMain(input) {
  const { path = null, prizes = [], links = {}, fans = new Map(), tops = new Map(), genreTops = new Map() } = input;
  const steps = path?.steps || [];
  // Topic chips (v2.2): the chosen topic's books fill the tech rail and Best in {topic}; every other topic's rows are in
  // /home-topic/<id>.json for the swap (homeTopicFiles).
  const topics = input.v2 ? input.homeTopics || [] : [];
  const topic = topics.find((t) => t.id === TOPIC_DEFAULT) || topics[0] || null;
  const { leadRows, founderRows, rankRows, pathRows, startRows, recentRows, awardRows } = discoverRows(topic ? { ...input, founders: topic.founders, ranked: topic.ranked } : input);
  const v2 = Boolean(input.v2 && founderRows.length);
  const out = [];
  const parts = homeParts();
  // UX-06 (Rhea's conditions): Home is what's good now, so Genres shows the first 4 lead genres in genres-v2 order, then
  // "All 19 genres" to Discover's full block. Discover keeps all eight tiles and the eleven more.
  // SPEC-HOME (Juno, 23:30 Nov 9): covers carry the page. The hero (on a wide screen with Stoa's best #1 to #5 fanned
  // on the right), then Stoa's best as a cover rail, Ways in as cover cards and all 13 subjects as cover tiles.
  // R3-96 (Juno's HOME-HERO-BOTM): one feature, not three. Stoa's book of the month is the hero's
  // right column, where the cover fan was; Today's book is one quiet line under the hero (it is in the top nav too).
  // With no pick this month, Today's book takes the card slot at the same size and there is no line. A page left over
  // from an earlier month must not move after first paint (Vera B, #633 P2): the hero also carries Today's book's card,
  // hidden, and session-state.js marks html[data-botm-stale] in <head> (from the stoa-botm meta), so CSS shows that card
  // in the slot and drops the pick, the line and the disclosure before anything is drawn. The column is never empty.
  const lead = leadRows[0] ? homeView(leadRows[0], 'today') : null;
  const side = input.botm ? botmCard(input.botm, input.botmMonth, parts) + (lead ? todayCard({ ...lead, buy: '' }, parts, { lcp: false, alt: true }) : '') : todayCard(lead, parts);
  out.push(`
      ${DH.hero(v2 ? { title: VALUE_LINE, lede: HOME_V2_LEDE, examples: HOME_V2_EXAMPLES, side } : { title: VALUE_LINE, examples: EXAMPLES, side }, parts)}`);
  if (input.botm && lead) out.push(todayLine(lead));
  // Amazon's disclosure once per page, as quiet fine print at the foot of Home (not under Today's book).
  const note = input.botm?.buy ? input.botm.buyNote : !input.botm ? lead?.buyNote : '';
  // Your clubs (R3-92, R3-96): a member's clubs right after the hero block (Today's line).
  if (signinOn()) out.push(HOME_CLUB_HOLD);
  // Signed in with under five ratings: "Rate books you've read" first, between the hero and Stoa's best (SPEC-PRE-SPRINT
  // §E; .com has no Next up). An empty slot that only site.js fills, and only signed in; it holds its room while due.
  if (signinOn()) out.push(`
      <div class="w rn" data-rate-nudge data-signed-in-only></div>`);
  const feature = featureHtml(fans, parts);
  if (feature) out.push(`
      ${feature}`);
  const best = (lcp) => DH.bestRail(rankRows.map((r) => homeView(r, 'tile')), parts, { href: (topic?.href) || links.ranked || '/discover?ranked=1', lcp, ...(topic ? { title: topicBestTitle(topic) } : {}) });
  const ways = `
      <section class="w sec dh-sec" aria-labelledby="wy">${head2('wy', 'Ways in', allListsOn() ? ALL_LISTS : null)}${DH.wayCards(fans, parts, { row: true, counts: input.wayCounts || null, skip: [...(v2 ? [links.founders] : []), ...(feature ? [getFeature().href] : [])] })}</section>`;
  // v2: the tech builders rail first, then Ways in, then Stoa's best.
  if (v2)
    out.push(`${topic && topics.length > 1 ? topicChips(topics, topic, leadRows[0]?.id) : ''}
      ${DH.bestRail(founderRows.map((r) => homeView(r, 'tile')), parts, { href: links.founders, title: FOUNDERS_TITLE, id: 'fi', lcp: !side })}${ways}
      ${best(false)}`);
  else out.push(`
      ${best(!side)}${ways}`);
  out.push(`
      <section class="w sec dh-sec" aria-labelledby="sj">${head2('sj', 'Genres', { href: ALL_GENRES_HREF, label: 'See all' })}${DH.genreTiles(genreTops, parts, { row: true })}</section>`);
  // Today's book, compact (SPEC-PRE-SPRINT A), after the subjects, then the rails: shared/discover/home.mjs draws them
  // for both sites from the fields the build measured here (homeFields), so the app never measures text again.
  // v2 (HOME-DISCOVER-V2): Award winners, the Stoic path, Recently published and Start here leave Home; they are Ways in
  // lists and Discover's sorts. That also keeps the page under its 100 KiB budget with the founders rail (#686).
  if (!v2) out.push(
    DH.homeRails(
      {
        lead: null, // Today's book is in the hero block (R3-96)
        awards: awardRows.map((r) => homeView(r, 'tile')),
        path: path ? { href: path.href, steps: steps.map((st, i) => ({ stage: st.stage, row: pathRows[i] ? homeView(pathRows[i]) : null })) } : null,
        recent: recentRows.map((r) => homeView(r, 'tile')),
        start: startRows.map((r) => homeView(r, 'tile')),
      },
      parts,
      { prizes, links },
    ),
  );
  out.push(`
      <section class="w sec" aria-label="Keep a reading list"${signinOn() ? ' data-signed-out-only' : ''}><div class="invite"><p>Keep a reading list. Save books here and they're waiting in the Stoa app too.</p>${inviteOnlyOn() ? '<a class="sv" href="/api/session/start?to=%2F" data-session-signin>Sign in</a>' : '<a class="sv" href="/start">Create free account</a>'}</div></section>`);
  if (note) out.push(`
      <p class="w dh-disc buy-n">${note}</p>`);
  return `    <main id="main" class="dh-home">${out.join('')}
    </main>
`;
}
