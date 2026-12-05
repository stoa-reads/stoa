// The Gallery Search and browse page at /browse (DESIGN-C §2, IA.md: one page for both; WS-19, Iris PR 4).
// Built only with STOA_GALLERY=1. The search itself is site/search.js, unchanged in how it finds and
// ranks: this page gives it the Gallery markup (data-gallery), so rows show covers and links go to
// Gallery routes. With an empty field, and without JavaScript, the page offers the 12 subjects instead.

import { gradesOn } from './grade.mjs';
import { COVER_CREDIT } from './covers.mjs';
import { readBuyConfig, searchFallbackHtml } from './buy.mjs';
import { waysIn, subjectList, genreList, DISCOVER_ORDER, searchField, topicItems, ALL_LISTS, allListsOn, PATHS_WAY, pathsWayOn } from '../shared/discover/discover-parts.mjs';
import { wayCards, subjectTiles, genreTiles } from '../shared/discover/home.mjs';
import { GENRES, ALL_GENRES_LABEL, genreFrom } from '../shared/discover/genres.mjs';
import { askBox } from '../shared/discover/ask-box.mjs';
import { signinOn } from './gallery.mjs';
import { peopleCards, likedLinks, likeFind } from '../shared/collections/collections.mjs';
import { COM_PARTS } from './collection-rows.mjs';
import { botmSection, forYouTileTpl, forYouBestTiles } from './reading-room.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const books = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;

/**
 * The hero search field (DESIGN-C §2 "Search and browse field"): white, 52px, placeholder with the live
 * count, a plain GET to /browse so it works without scripts. Home uses it too.
 */
export const heroSearch = ({ count, id = 'browse-q', value = '' }) =>
  `<form class="hs" action="/browse" method="get" role="search"><label class="vh" for="${id}">Search books</label><input id="${id}" name="q" type="search" maxlength="100" autocomplete="off" enterkeyhint="search" placeholder="Search books" value="${esc(value)}" /><button class="btn" type="submit">Search</button></form>`;

/**
 * The page's <main>. `count` is every searchable book, `subjects` the 12 with their shelf counts
 * ([{ id, label, n }], the same numbers the subject pages show), `map` old subject ids to new
 * (gallery-subject.mjs SUBJECT_OF), for links search.js builds from the index's ids. Both go out keyed by each
 * subject's address (its slug), since search.js links to /subject/<map[id] || id> (WS-24: lives is at
 * /subject/biography-and-memoir).
 */
export function browseMain({ count, subjects, map = {} }) {
  const shown = subjects.filter((s) => s.n > 0);
  const slug = (id) => subjects.find((s) => s.id === id)?.slug || id;
  const toSlug = {
    ...Object.fromEntries(Object.entries(map).map(([from, to]) => [from, slug(to)])),
    ...Object.fromEntries(subjects.filter((s) => s.slug && s.slug !== s.id).map((s) => [s.id, s.slug])),
  };
  return `    <main id="main" data-search data-gallery data-subjects="${esc(JSON.stringify(toSlug))}" data-labels="${esc(JSON.stringify(Object.fromEntries(subjects.map((s) => [s.slug || s.id, s.label]))))}">
      <section class="band"><div class="w opener brw-op">
        <div><h1 id="title">Search and browse</h1><p class="lede">Find a book by title, author or subject.</p></div>
        ${heroSearch({ count })}
      </div></section>
      <div class="w sec brw">
        <div class="find-tools"></div>
        <p class="find-status" role="status" aria-live="polite">${books(count).replace(' book', ' nonfiction book')}. Search by title, author or subject, or start with a subject.</p>
        <noscript><p class="find-noscript">Search needs JavaScript. Every book on a shelf is also on its subject’s page below.</p></noscript>
        <div class="lst bare" data-view="list"><div><ul class="rows find-list" role="list" hidden></ul></div></div>
        <div class="find-none" hidden></div>
        ${searchFallbackHtml(readBuyConfig())}
        <section class="find-browse" aria-labelledby="browse-title">
          <div class="sec-h"><h2 id="browse-title">Browse by subject</h2></div>
          <ul class="subj subj-n" role="list">${shown.map((s) => `<li><a href="/subject/${esc(s.slug || s.id)}">${esc(s.label)}<span>${books(s.n)}</span></a></li>`).join('')}</ul>
        </section>
        ${COVER_CREDIT.replace('<p class="cover-credit">', '<p class="cover-credit" hidden>')}
      </div>
    </main>
`;
}

const I_SEARCH =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

/**
 * /browse in the Reading Room look (com-sprint-2 SPEC-RR-SEARCH.md, Juno; built with STOA_READING_ROOM on). The same
 * search.js and index as the Gallery page: data-rr only changes how it draws. The search field, then the title line
 * ("All books" until a query, which search.js names), the quiet filters, the list, Show more, and the Amazon line.
 * The topics row shows only when we list nothing for a query, and without JavaScript. No band, boxes or tiles.
 */
// Discover's subject order puts the mission first (DIRECTION §3, §12): Business and Technology lead.
export { DISCOVER_ORDER };
// Quick starts (DIRECTION §3): presets over the same filters, as text tabs. Award winners keeps its own page until the
// index carries recognition; the modern Stoic path is a link to its page, not a tab.
export const QUICK_STARTS = [
  { key: 'best', label: 'Stoa’s best', href: '/discover?ranked=1' },
  { key: 'recent', label: 'Recently published', href: '/discover?published=5y' },
  { key: 'awards', label: 'Award winners', href: '/collection/prizes' },
  { key: 'path', label: 'A modern Stoic path', href: '/collection/modern-stoic-path' },
];
const ONE_TAP = ['business', 'technology', 'economics'];

/**
 * /discover as the full page of the Discover system (SPEC-DISCOVER-SYSTEM §7): Ways in, all 13 subjects, then the
 * other collections (The Stoics stays here until sub-topics ship, WS-57). Shown on /discover itself; a Ways in view
 * of the same page (/discover?ranked=1 and the like) goes straight to its books, so the block steps aside before
 * the first paint (site/browse-q.js sets html.d-view).
 */
/**
 * Discover's list parts (SPEC-LIST-PAGES §3): From people as tiles when there are two or more (one person is a Ways in
 * tile instead, DZ-6), and If you liked as ruled rows, the one text-link pattern (PL19), its field behind "Start from
 * another book" (UX-05).
 */
function peoplePart({ people = [] }) {
  return people.length > 1 ? `\n          <section class="dz-s dh-sec" aria-labelledby="dz-p"><h2 class="sh" id="dz-p">From people</h2>${peopleCards(people, COM_PARTS)}</section>` : '';
}
function likedPart({ liked = [] }) {
  return liked.length ? `\n          <section class="dz-s dh-sec" id="liked" aria-labelledby="dz-l"><h2 class="sh" id="dz-l">If you liked</h2>${likedLinks(liked)}<details class="lp-more"><summary>Start from another book</summary>${likeFind()}</details></section>` : '';
}

/**
 * Read with others (PROPOSAL-CLUBS-CONNECTED P1 #1, SPEC-MY-SHELF-AND-CLUBS §3d): Discover's door into clubs, the band
 * that closes the page (DZ-1, D10), like Home's invitation: the line, then Find a club as a secondary button and Start a
 * club as a text link (PL19). Signed out, Start a club is the sign-up on the way to /clubs/new; signed in, /clubs/new
 * itself. A member already in a club sees one link, "Start another club" (site.js sets data-in-a-club from /api/me/clubs).
 */
export const READ_WITH_OTHERS = { title: 'Read with others', line: 'A club picks a book, or everyone brings their own, then you meet.' };
export function readWithOthers() {
  return `
      <section class="w sec dz-club" aria-labelledby="dz-r" data-with-others><div class="invite"><div><h2 class="sh" id="dz-r">${READ_WITH_OTHERS.title}</h2><p class="dz-club-l">${READ_WITH_OTHERS.line}</p></div><p class="dz-club-a"><a class="dz-btn2 dz-club-find" href="/explore">Find a club</a><a class="dz-club-new" href="/start?to=%2Fclubs%2Fnew" data-signed-out-only>Start a club</a><a class="dz-club-new" href="/clubs/new" data-signed-in-only>Start a club</a><a class="dz-club-more" href="/clubs/new" data-signed-in-only>Start another club</a></p></div></section>`;
}

/**
 * For you (DZ-3, Juno): the frame site/discover-for-you.js fills for a signed-in reader, under the search block. CSS
 * shows it, with a skeleton, only on a signed-in page whose last visit drew the row (reading-room.css .fy). Its one
 * tile is the rails' own railTile with the rails' own actions, marked __ID__, __PATH__, __FROM__, __TITLE__, __T__,
 * __BY__ and __LEAD__ for the script to fill, and the cover's place marked for this site's cover box.
 */
/**
 * Your clubs (R3-23): the strip's frame, which site/my-clubs.js swaps for the strip. CSS shows it only on a signed-in
 * page whose last visit drew the strip (session-state.js data-ycr and --ycr-h), as tall as the strip was then.
 */
export const CLUB_HOLD = `
          <section class="dz-s ycr ycr-hold" data-ycr-hold aria-hidden="true"><h2 class="sh">Your clubs</h2></section>`;

export function forYouSlot(parts = null, best = []) {
  const tile = forYouTileTpl(parts);
  const bestTiles = tile && best.length ? forYouBestTiles(best, parts) : '';
  const sk = '<li class="card fy-sk" aria-hidden="true"><span class="fy-sk-c"></span><span class="fy-sk-t"></span><span class="fy-sk-b"></span><span></span><span></span></li>'.repeat(6);
  return `
          <section class="dz-s dh-sec fy" id="for-you" aria-labelledby="dz-f" data-for-you${gradesOn() ? ' data-graded' : ''}><div class="sec-h"><h2 class="sh" id="dz-f">For you</h2><a href="/for-you">See all</a></div><p class="fy-sub" hidden>Start with Stoa’s best. Mark a few books as read and this list becomes yours.</p><ul class="rail fy-rail" aria-busy="true">${sk}</ul><p class="fy-tune"><a href="/taste">Tune what you see</a></p>${tile ? `<template class="fy-tile">${tile}</template>` : ''}${bestTiles ? `<template class="fy-best">${bestTiles}</template>` : ''}</section>`;
}
/** D1 (DZ-1): the full list gets its name, its order in one line, and the way to read how it is ranked. */
export const ALL_RANKED = { title: 'All books, ranked', line: 'Every book on Stoa’s shelf, best evidence first.' };

/** Ways in's head: "All lists" (/best) beside it once a topic list ships (Juno, Nov 23), and "Reading paths" before it once
 * paths are built (Juno, Nov 29); the plain heading before. */
const wayHead = (id, title) => {
  const links = [...(pathsWayOn() ? [PATHS_WAY] : []), ...(allListsOn() ? [ALL_LISTS] : [])].map((l) => `<a href="${l.href}">${l.label}</a>`);
  if (!links.length) return `<h2 class="sh" id="${id}">${title}</h2>`;
  return `<div class="sec-h"><h2 class="sh" id="${id}">${title}</h2>${links.length > 1 ? `<span class="sec-hl">${links.join('')}</span>` : links[0]}</div>`;
};

function discoverParts(home, asks = []) {
  // DZ-1 (Juno, DISCOVER-REVIEW.md): Ways in (10 tiles with counts), Genres (all 19 as tiles), From people, If you
  // liked, Ask Stoa, then the full list's own head. Read with others closes the page, after the list.
  return `
        <div class="dz-all${home ? ' dh-home' : ''}" id="dz-all">${home?.feature || ''}${home?.ways?.botm ? botmSection(home.ways.botm, home.ways.botm.month, { id: 'dz-bm', cls: 'dz-s dh-sec' }) : ''}${home ? CLUB_HOLD : ''}${forYouSlot(home?.parts, home?.forYouBest || [])}
          <section class="dz-s${home ? ' dh-sec' : ''}" aria-labelledby="dz-w">${wayHead('dz-w', 'Ways in')}${home ? wayCards(home.fans, home.parts, { cls: 'dz-ways', extra: home.ways?.extra || [], counts: home.ways?.counts || new Map() }) : waysIn()}</section>${
            home && topicItems().length ? `\n          <section class="dz-s dh-sec" aria-labelledby="dz-t"><h2 class="sh" id="dz-t">By topic</h2>${wayCards(home.fans, home.parts, { cls: 'dz-ways', items: topicItems(), counts: home.ways?.counts || new Map() })}</section>` : ''
          }
          <section class="dz-s${home ? ' dh-sec' : ''}" id="genres" aria-labelledby="dz-j"><h2 class="sh" id="dz-j">Genres</h2>${genreTiles(home?.genreTops || new Map(), home?.parts || {}, { all: true, allTop: home?.allTop || null })}</section>${home?.lists ? peoplePart(home.lists) + likedPart(home.lists) : ''}${
  asks.length ? `\n          <section class="dz-s dz-ask" aria-labelledby="ask-h">${askBox(asks, { fine: true, heading: true, label: 'Ask Stoa', signIn: signinOn() })}</section>` : ''
}
          <section class="dz-s dz-rank" aria-labelledby="dz-a"><h2 class="sh" id="dz-a">${ALL_RANKED.title}</h2><p class="dz-rank-l">${ALL_RANKED.line} <a href="/about/ranking">How we rank</a></p></section>
        </div>`;
}

/**
 * Browse's two views ("decouple discover from browse ... browse is the full catalog with granular search
 * and filtering, including people"): Books at /browse and People at /browse/people. Plain links, so they work without
 * scripts; data-carry-q lets the page's script carry a typed query across (browse-q.js, browse-people.js).
 */
export const BROWSE_TABS = [
  ['books', '/browse', 'Books'],
  ['people', '/browse/people', 'People'],
];
export const browseTabs = (on) =>
  `<nav class="bw-tabs" aria-label="Browse">${BROWSE_TABS.map(([k, href, label]) => `<a href="${href}" data-carry-q${k === on ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;

export function roomBrowseMain({ count, subjects, map = {}, discover = false, best = null, home = null, asks = [] }) {
  const rank = (s) => (DISCOVER_ORDER.indexOf(s.id) + 1 || 99);
  const shown = subjects.filter((s) => s.n > 0).sort((a, b) => (discover ? rank(a) - rank(b) : 0));
  const slug = (id) => subjects.find((s) => s.id === id)?.slug || id;
  const toSlug = {
    ...Object.fromEntries(Object.entries(map).map(([from, to]) => [from, slug(to)])),
    ...Object.fromEntries(subjects.filter((s) => s.slug && s.slug !== s.id).map((s) => [s.id, s.slug])),
  };
  // The topic list a reader browses is the 19 genres (SPEC-GENRES-SWITCH §2), by their short names. The Topic filter
  // is the same 19 in the same order (R3-53, Juno): data-genres is [id, slug, short] each, and data-genre-from reads an
  // old subject link (subject=lives) as its genres. data-subjects and data-labels still name the 13 subjects for the
  // rest of search's subject words.
  const topics = `<ul class="topics">${GENRES.map((g) => `<li><a href="${esc(g.href)}">${esc(g.short)}</a></li>`).join('')}</ul>`;
  const genreData = ` data-genres="${esc(JSON.stringify(GENRES.map((g) => [g.id, g.slug, g.short])))}" data-genre-from="${esc(JSON.stringify(genreFrom({ subjects, aliases: map })))}"`;
  return `    <main id="main" data-search data-gallery data-rr${discover ? ' data-discover' : ''} data-subjects="${esc(JSON.stringify(toSlug))}" data-labels="${esc(JSON.stringify(Object.fromEntries(shown.map((s) => [s.slug || s.id, s.label]))))}"${genreData}>
      <section class="w rs" aria-labelledby="rs-t">${discover ? `
        <div class="rs-head rs-top"><h1 id="rs-t">Discover</h1><p class="rs-n find-status" role="status" aria-live="polite"></p></div>` : ''}
${discover ? '' : `        ${browseTabs('books')}
`}        <form class="big-q sf" role="search" action="${discover ? '/discover' : '/browse'}" method="get">${searchField({ id: 'q', icon: I_SEARCH })}</form>${discover ? `\n        <nav class="qs" aria-label="Quick starts"><ul>${QUICK_STARTS.map((q) => `<li><a href="${q.href}" data-qs="${q.key}">${esc(q.label)}</a></li>`).join('')}</ul></nav>` : ''}
${discover ? '' : `        <div class="rs-head"><h1 id="rs-t">All books</h1><p class="rs-n find-status" role="status" aria-live="polite"></p></div>`}${
          discover
            ? `\n        <p class="qs-subs">${ONE_TAP.map((id) => shown.find((s) => s.id === id)).filter(Boolean).map((s) => `<a href="/discover?subject=${esc(s.slug || s.id)}">${esc(s.label)}</a>`).join('')}<a href="#all-subjects">${esc(ALL_GENRES_LABEL)}</a></p>`
            : ''
        }
${discover && best ? `\n        <p class="qs-best" data-for="recent" hidden><a href="${esc(best.href)}">See the ${esc(best.label)}</a></p>` : ''}
${discover ? discoverParts(home, asks) : ''}
        <div class="find-tools"></div>
        <ol class="rs-list find-list" role="list" hidden></ol>
        <div class="find-none" hidden></div>
        ${searchFallbackHtml(readBuyConfig())}
        <div class="rs-topics find-browse"${discover ? ' id="all-subjects"' : ' hidden'}><p>${discover ? 'Browse by genre' : 'Or browse a genre'}</p>${topics}</div>
        <noscript><p class="rs-nojs">Search needs JavaScript. Every book on a shelf is on its topic’s page.</p><div class="rs-topics">${topics}</div></noscript>
        ${discover ? '' : COVER_CREDIT.replace('<p class="cover-credit">', '<p class="cover-credit" hidden>')}
      </section>${discover ? readWithOthers() : ''}
    </main>
`;
}
