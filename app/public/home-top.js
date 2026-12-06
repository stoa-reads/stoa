// The cover-led top of Home (SPEC-HOME, UX audit P0 3): the hero, Stoa's best, Ways in cards and the lead eight
// Genre tiles (SPEC-GENRES-SWITCH §2), drawn by the shared home.mjs (public/discover/, copied from stoareads-website) from the rows .com's build
// writes (site/home-rows.json, copied to public/collections/ by scripts/collections-sync.js). This file is the app's
// side: the parts home.mjs takes, which of the day's homes to show, and the app's links. The rails below come from
// stoareads-website's shared module when it has them; nothing here draws a book tile of its own.

import { asset } from './base.js';
import { hero, bestRail, wayCards, genreTiles, homeRails, featureBand } from './discover/home.mjs';
import { check } from './collections/collections.mjs';
import { searchField, getLists, setLists, getFeature } from './discover/discover-parts.mjs';
import { FEATURE } from './discover-best.js';
import { PARTS, saveReadLinks } from './collections-page.js';
import { coverSrc } from './discover/cover-box.js';
import { namesOf, watchMore } from './discover/fit.js';
import { bylineForms } from './onboarding/onboarding.js';
import { curlHtml } from './discover/typo.js';
import { followLinks } from './discover-shell.js';

export const VALUE_LINE = 'Where great minds meet.';
export const EXAMPLES = ['books on better decisions', 'Robert Caro', 'where to start with the Stoics'];
const RANKED_MAX = 12;

const I_SEARCH =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
/** .com's search form (reading-room.mjs SEARCH: the one shared field, SPEC-SEARCH-BAR §2), sent to the app's own results. */
const SEARCH = `<form class="big-q sf" role="search" action="/discover" method="get">${searchField({ id: 'dh-q', icon: I_SEARCH })}</form>`;

/** The parts home.mjs takes, in the app: the never-blank cover box of the app's collection pages. */
export const HOME_PARTS = {
  cover: (r, { width = 56, eager = false } = {}) =>
    PARTS.cover({ src: coverSrc(r.cover || ''), title: r.title, by: r.by || '', subject: r.subject || null, width, eager }),
  forms: (by) => bylineForms(namesOf(by)),
  search: SEARCH,
  // The rails' actions: Want to read and I've read it, which work in place for a signed-in reader (saveReadInPlace).
  acts: (r) => saveReadLinks(r),
  // Today's book has no Buy in the app yet: its rows carry no direct Amazon link, and Buy never opens a search.
  buy: () => '',
};

/** The rails' sections from the day's home: rows by id, as .com's build deduped them (each book once). */
export function railsInput(data, home) {
  const row = (id) => (id ? data.rows[id] || null : null);
  const rows = (ids) => (ids || []).map(row).filter(Boolean);
  return {
    lead: row(home?.lead),
    awards: rows(home?.awards),
    path: home?.path
      ? { href: home.path.href, steps: home.path.steps.map((st) => ({ stage: st.stage, row: row(st.id) })) }
      : null,
    recent: rows(home?.recent),
    start: rows(home?.start),
  };
}

/** The UTC day's home, as stoareads.com's Worker picks it (worker/site.js todaysHome): day number mod the count. */
export const todaysHome = (data, now = Date.now()) =>
  data.homes.length ? data.homes[Math.floor(now / 86400000) % data.homes.length] : null;

/** No book twice (reading-room.mjs dedupe): Today's book claims its book first, then Stoa's best takes the rest. */
export function bestRows(data, home) {
  const seen = new Set(home?.lead ? [home.lead] : []);
  const out = [];
  for (const id of home?.ranked || []) {
    if (out.length >= RANKED_MAX) break;
    if (seen.has(id) || !data.rows[id]) continue;
    seen.add(id);
    out.push(data.rows[id]);
  }
  return out;
}

/**
 * Ways in's tiles: the Best of lists when the home rows carry a fan for each of them (.com's home-rows.json from site
 * #679 on), else the classic ways, so no tile is drawn without its covers while the app's rows are older.
 */
export function listWayCards(fans, { skip = [] } = {}) {
  const lists = getLists();
  if (lists.every((l) => fans.get(l.href)?.length)) return wayCards(fans, HOME_PARTS, { skip });
  const keep = lists.map((l) => ({ slug: l.href.slice('/best/'.length), label: l.label, gloss: l.gloss, n: l.n }));
  setLists(null);
  try {
    return wayCards(fans, HOME_PARTS, { skip });
  } finally {
    setLists(keep);
  }
}

/**
 * Best of the year up front (site #713): the band .com draws at the top of Home and Discover, from the first eight books
 * of its /best/<year> page (discover-best.js FEATURE, written by the sync), or '' when .com features nothing. The header
 * and the menus know it through setFeature (discover-shell.js, src/one-header.js).
 */
export function featureHtml(feature = FEATURE) {
  const f = getFeature();
  if (!f || !feature?.rows || feature.href !== f.href) return '';
  return curlHtml(featureBand(feature.rows, HOME_PARTS, { href: f.href, title: f.label, dek: feature.dek }));
}

/** The markup, as two strings: the hero, and the sections under the reader's own blocks. */
export function homeHtml(data, now = Date.now()) {
  const home = todaysHome(data, now);
  const ranked = bestRows(data, home);
  const fans = new Map(Object.entries(data.fans || {}));
  const genreTops = new Map(Object.entries(data.genres || {}));
  const head2 = (id, title) => `<div class="sec-h"><h2 class="sh" id="${id}">${title}</h2></div>`;
  // The band first, as on .com; Ways in then leaves out the tile the band already shows (Discover keeps all of them).
  const feature = featureHtml();
  return {
    hero: curlHtml(hero({ title: VALUE_LINE, examples: EXAMPLES, fan: ranked.slice(0, 5) }, HOME_PARTS)),
    rest: curlHtml(
      `${feature}${bestRail(ranked, HOME_PARTS, { href: data.links?.ranked || '/discover?ranked=1' })}` +
        `<section class="w sec dh-sec" aria-labelledby="wy">${head2('wy', 'Ways in')}${listWayCards(fans, { skip: feature ? [getFeature().href] : [] })}</section>` +
        `<section class="w sec dh-sec" aria-labelledby="sj">${head2('sj', 'Genres')}${genreTiles(genreTops, HOME_PARTS)}</section>` +
        // Today's book, Award winners, the path, Recently published and Start here: the shared rails, as on .com.
        homeRails(railsInput(data, home), HOME_PARTS, { prizes: data.prizes || [], links: data.links || {} }),
    ),
  };
}

/** Each genre's tile book from the rows' "genres" (site #446), as { genreId: row }; only well-formed rows. */
const genreTops = (d) => {
  // A title, and a cover token or none (the same token rule as rows.json).
  const out = {};
  for (const [id, r] of Object.entries((d && typeof d.genres === 'object' && d.genres) || {}))
    if (r && typeof r.title === 'string' && (!r.cover || /^(?:[1-9]\d{0,9}|g[12]:[A-Za-z0-9_-]{6,20})$/.test(r.cover)))
      out[id] = r;
  return out;
};

let rowsLoaded = null;
/** home-rows.json, fetched once a visit (Home and Discover's Genres share it). */
const loadRows = () =>
  (rowsLoaded ??= fetch(asset('/collections/home-rows.json'))
    .then((r) => {
      if (!r.ok) throw new Error('Home didn’t load.');
      return r.json();
    })
    .catch((e) => {
      rowsLoaded = null;
      throw e;
    }));

/**
 * Each genre's tile book, for Discover's Genres. Without it the tiles draw with their typeset box, so a failed fetch
 * never blanks the block.
 */
export const loadGenreTops = () => loadRows().then(genreTops, () => ({}));

let loaded = null;
/** The rows, fetched once a visit and checked as .com checks them, with the genre tiles' books. */
export const loadHome = () =>
  (loaded ??= loadRows()
    .then((rows) => ({ ...check(rows), genres: genreTops(rows) }))
    .catch((e) => {
      loaded = null;
      throw e;
    }));

const box = (cls) => {
  const el = document.createElement('div');
  el.className = cls;
  return el;
};

/**
 * Home's two cover-led parts as elements, filled when the rows arrive: `hero` goes first, `rest` after the reader's
 * own blocks (SPEC-HOME §1). The search goes to the app's results; every other link follows the app's mapping.
 */
export function homeTop({ navigate, me = null }) {
  const top = box('dh-home dh-top');
  const rest = box('dh-home dh-rest dh-rails');
  // The hero draws at once, so nothing under it moves; Stoa's best #1 to #5 join it on a wide screen when they arrive.
  top.innerHTML = curlHtml(hero({ title: VALUE_LINE, examples: EXAMPLES }, HOME_PARTS));
  top.querySelector('form.big-q').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = e.currentTarget.q.value.trim().slice(0, 100);
    navigate(q ? `/discover?q=${encodeURIComponent(q)}` : '/discover');
  });
  followLinks(top);
  requestAnimationFrame(() => watchMore(top));
  loadHome()
    .then((data) => {
      const html = homeHtml(data);
      const fan = new DOMParser().parseFromString(html.hero, 'text/html').querySelector('.dh-hfan');
      if (fan) top.querySelector('.dh-hero')?.append(document.adoptNode(fan));
      rest.innerHTML = html.rest;
      followLinks(top);
      // Want to read and I've read it on the rails work in place: their handler goes on ahead of the shared links.
      import('./collections-view.js')
        .then(({ saveReadInPlace }) => saveReadInPlace(rest, new Map(Object.entries(data.rows)), { me, navigate }))
        .catch(() => {})
        .finally(() => followLinks(rest));
    })
    // Without the rows, the hero's search and the Discover tab still lead everywhere the cards do.
    .catch(() => rest.remove());
  return { top, rest };
}
