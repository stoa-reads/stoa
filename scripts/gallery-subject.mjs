// The Gallery Subject template (DESIGN-C §2 Subject opener and Listing tools; IA.md §5). Built only with
// STOA_GALLERY=1. Theo's 12 subjects live at /subject/<slug>. Until his subjects-v2 data lands with the
// flip PR, today's homes map onto the 12 here (his subject-map.tsv: whole-subject merges only).
//
// Static hosting can't read a query string, so every refine state is a pre-built path, as on today's
// shelves (scripts/subjects.mjs): /subject/<s>/f/<show>/<published>/<long>/<sort>, defaults left out,
// /page/<n> after it. Only states with results are built; an option that would come back empty is
// plain text, so no link leads to an empty page. Every filtered page is noindex.

import { coverHtml, bookCard, bookActs, cardParts, gradeHtml } from './gallery.mjs';
import { COVER_CREDIT } from './covers.mjs';
import { SUBJECTS_V2 } from '../shared/discover/subjects.mjs';
import { pager } from '../shared/collections/collections.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Theo's 13, in order (WS-19 decision 2b), with the glosses Juno's components use. */
export { SUBJECTS_V2 };

/**
 * A subject's address (/subject/<slug>) where it differs from its data id. WS-24: "Lives" became
 * "Biography and memoir"; the id stays 'lives' in the data (Theo), only the label and the address changed.
 */
/**
 * Old subject pages that Genres v2 retired (G3, SWITCH-READINESS §3.3), by address, with the genre page that took each
 * in. Added only once the new pages were live and checked (WS-57; Vera, 06:10 UTC Nov 12): no page is built at a
 * retired address, every link to one goes straight to its genre, and the address answers 301 there.
 */
export const RETIRED = { nature: 'science', design: 'arts-and-literature' };
const live = (slug) => RETIRED[slug] || slug;
export const slugOf = (id) => live(SUBJECTS_V2.find((s) => s.id === id)?.slug || id);

/** Today's home → Theo's subject (subject-map.tsv). Anything not listed keeps its id. */
export const SUBJECT_OF = { biography: 'lives', thinking: 'mind', religion: 'philosophy', stoics: 'philosophy', craft: 'arts', travel: 'nature' };
export const subjectOf = (id) => SUBJECT_OF[id] || id;

export const PER_PAGE = 20;
export const LONG_PAGES = 400; // a long read: the same band as bookLength() on the book pages

/** Refine groups: [path value, label]. The first of each is the default and never in a path. */
export const SHOW = [
  ['', 'All'],
  ['ranked', 'Ranked only'],
];
export const PUBLISHED = [
  ['', 'Any time'],
  ['since-2000', 'Since 2000'],
  ['1900s', '1900 to 1999'],
  ['before-1900', 'Before 1900'],
];
export const LENGTH = [
  ['', 'Any length'],
  ['long', 'Long reads only'],
];
export const SORT = [
  ['', 'Stoa rank'],
  ['new', 'Newest'],
  ['az', 'A to Z'],
];
const GROUPS = [
  ['show', 'Show', SHOW],
  ['published', 'Published', PUBLISHED],
  ['length', 'Length', LENGTH],
];
const KEYS = ['show', 'published', 'length', 'sort'];

/** The path of a refine state and page. Defaults are left out; page 1 has no /page/1. */
export function subjectPath(slug, state = {}, page = 1) {
  const f = KEYS.map((k) => state[k]).filter(Boolean);
  // A slug starting with "/" is a whole base path, so a rule collection (/collection/<slug>) can use the same listing.
  return `${String(slug).startsWith('/') ? slug : `/subject/${slug}`}${f.length ? `/f/${f.join('/')}` : ''}${page > 1 ? `/page/${page}` : ''}`;
}

function matches(r, { show, published, length }) {
  if (show === 'picks' && !r.pick) return false;
  if (show === 'ranked' && !r.order) return false;
  if (published === 'since-2000' && !(r.year >= 2000)) return false;
  if (published === '1900s' && !(r.year >= 1900 && r.year <= 1999)) return false;
  if (published === 'before-1900' && !(r.year != null && r.year < 1900)) return false;
  if (length === 'long' && !(r.pages > LONG_PAGES)) return false;
  return true;
}

const sortTitle = (t) => String(t).replace(/^(the|a|an)\s+/i, '').toLowerCase();
const byTitle = (a, b) => sortTitle(a.title).localeCompare(sortTitle(b.title), 'en');
const byNewest = (a, b) => (b.year ?? -1e9) - (a.year ?? -1e9) || (b.month || 0) - (a.month || 0) || byTitle(a, b);
/** Best first: the ranking's order (an order only, never a score), then picks, then newest. */
const byBest = (a, b) => (a.order || Infinity) - (b.order || Infinity) || (b.pick ? 1 : 0) - (a.pick ? 1 : 0) || byNewest(a, b);
const SORTER = { '': byBest, new: byNewest, az: byTitle };

/** Every refine state with results, its rows sorted. */
export function subjectStates(rows) {
  const out = new Map();
  for (const [show] of SHOW)
    for (const [published] of PUBLISHED)
      for (const [length] of LENGTH)
        for (const [sort] of SORT) {
          const state = { show, published, length, sort };
          const hits = rows.filter((r) => matches(r, state)).sort(SORTER[sort]);
          if (hits.length) out.set(subjectPath('_', state), { state, rows: hits });
        }
  return out;
}

const count = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;

/** A cover tile (DESIGN-C §2): cover, title, author. Shelves only ever hold books with a cover. */
const tile = (r, priority = false) => bookCard({ id: r.id, href: r.path, title: r.title, by: r.by, coverSrc: r.coverSrc, subject: r.subject, saveHref: r.saveHref, proof: r.proof, priority });

/**
 * The tile grid. A listing that opens in List (a genre page, listView 'list') ships no hidden grid: with fewer than
 * FEW_AT books there's no Grid button, so none at all; otherwise an empty grid and each row's measured card text
 * as JSON, which gallery.js turns into the same cards from the rows when the reader picks Grid (Juno, page-size fix:
 * about 20 KB a page). Other listings open in Grid on a wide screen and keep their tiles in the page.
 */
function grid(s, shown, few, draw) {
  if (s.listView !== 'list') return `<ul class="grid" role="list">${shown.map(draw).join('')}</ul>`;
  if (few) return '';
  const data = shown.map((r) => {
    const c = cardParts({ title: r.title, by: r.by, proof: r.proof });
    return [r.id, c.t, c.tc, c.by, c.p, c.pc, r.by || '', r.proof || ''];
  });
  return `<ul class="grid" role="list" data-from-rows></ul><script type="application/json" class="grid-tiles">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

/** A book row (DESIGN-C §2): cover, title (covers the row), author and year, grade, why line, ranking slot, Save. The why
 * line (B5, UX audit Nov 28; Juno's mock 10) is a pick's own line from BOOKS.md, over its proof line. Without one, the
 * proof line is the analysis' fuller line where it fits (richProof, Juno's ruling on #733): one line, never two. */
function row(r, n = null) {
  // Stoa rank (4b, Juno's mock 10): in the genre's own order with nothing refined, a ranked row leads with its place.
  if (n) return row(r).replace('<li class="row">', `<li class="row row-rk"><span class="rk-n" aria-label="Number ${n.toLocaleString('en-US')}">${n.toLocaleString('en-US')}</span>`);
  return `<li class="row">${coverHtml({ src: r.coverSrc, title: r.title, by: r.by, subject: r.subject, width: 56 })}<div><a class="row-t" href="${esc(r.path)}">${esc(r.title)}</a><p class="by">${esc([r.by, r.year].filter((x) => x != null && x !== '').join(', '))}</p>${gradeHtml(r)}${r.why ? `<p class="why">${esc(r.why)}</p>${r.rank || ''}` : (r.rank && r.rich) || r.rank || ''}</div>${bookActs(r)}</li>`;
}

/** Facet links: the current option is marked, an option with no results is plain text. */
function facets(slug, state, has, idPrefix) {
  return GROUPS.map(([key, legend, values]) => {
    const opts = values.map(([v, label]) => {
      const next = { ...state, [key]: v };
      const href = subjectPath(slug, next);
      if (state[key] === v) return `<li><a class="opt" href="${href}#list" aria-current="true">${esc(label)}</a></li>`;
      return has(next) ? `<li><a class="opt" href="${href}#list">${esc(label)}</a></li>` : `<li><span class="opt off">${esc(label)}</span></li>`;
    });
    return `<nav class="fgroup" aria-labelledby="${idPrefix}-${key}"><h3 id="${idPrefix}-${key}">${legend}</h3><ul role="list">${opts.join('')}</ul></nav>`;
  }).join('') + (/^[a-z0-9-]+$/.test(String(slug)) ? gradeSlot(idPrefix, slug) : '');
}

/**
 * The Grade group's place in a genre page's Refine: its links go to All books filtered to this
 * genre and grade (/browse?subject=<genre>&grade=N), so no page is built per grade. scripts/browse-first.mjs fills it
 * after the index is built, with each grade's count there (none at 0); a slug that isn't a genre's gets nothing.
 */
export const gradeSlot = (idPrefix, slug) => `<!--grade:${idPrefix}:${slug}-->`;

function sortLinks(slug, state, has) {
  return SORT.map(([v, label]) => {
    const next = { ...state, sort: v };
    if (state.sort === v) return `<li><a class="opt" href="${subjectPath(slug, next)}#list" aria-current="true">${esc(label)}</a></li>`;
    return has(next) ? `<li><a class="opt" href="${subjectPath(slug, next)}#list">${esc(label)}</a></li>` : '';
  }).join('');
}

function chips(slug, state, has) {
  const on = GROUPS.filter(([key]) => state[key]).map(([key, , values]) => [key, values.find(([v]) => v === state[key])[1]]);
  if (!on.length) return '';
  const chip = ([key, label]) => {
    const next = { ...state, [key]: '' };
    return has(next) ? `<li><a class="chip" href="${subjectPath(slug, next)}#list">${esc(label)} <span aria-hidden="true">×</span><span class="vh">: remove</span></a></li>` : '';
  };
  return `<ul class="chips" role="list">${on.map(chip).join('')}<li><a class="lnk" href="${subjectPath(slug, { sort: state.sort })}#list">Clear all</a></li></ul>`;
}

/** A heading with a word too long for the hero size beside a 320 px phone's gutters ("entrepreneurship"; Juno, §3.1). */
export const longWord = (t) => String(t).split(/\s+/).some((w) => w.length >= 13);

/** The sub-genre line (SPEC-GENRES-SWITCH §3): plain links on one wrapped line, each with its count; the current one is text.
    On phones it is one scroller, placed by site/sub-row.js. */
function subLine(subs) {
  if (!subs?.length) return '';
  const n = (x) => (x.n != null ? ` <span class="n">${x.n.toLocaleString('en-US')}</span>` : '');
  return `<nav class="g-subs" aria-label="Sub-genres"><ul role="list">${subs.map((x) => `<li>${x.current ? `<strong aria-current="page">${esc(x.label)}${n(x)}</strong>` : `<a href="${esc(x.href)}">${esc(x.label)}${n(x)}</a>`}</li>`).join('')}</ul></nav>`;
}

/** The heading over a genre's shelved books (SPEC-GENRES-SWITCH §3.1, §5). */
export const PICKS_HEAD = 'Stoa’s picks';

/** The line under "More in <genre>" (§3.1, Juno draft 2): it says what the order is, and never "ranked" or "best". */
export const moreNote = (rows) => `Not yet on Stoa’s shelf. ${rows.some((r) => r.ranked) ? 'Ranked books first, then newest first.' : 'Newest first.'}`;

/**
 * "More in <genre>" (§3.1): books of the genre not on the shelf, in the engine's order as given (never re-sorted),
 * as rows without a proof line. The refine state filters them; sort does not touch them.
 */
function morePart(s, state, more) {
  const rows = (more || []).filter((r) => matches(r, state));
  if (!rows.length) return '';
  return `<section class="more" aria-labelledby="more-title"><h2 class="part-h" id="more-title">More in ${esc(s.label)}</h2><p class="part-n">${esc(moreNote(rows))}</p><ul class="rows more-rows" role="list">${rows.map(row).join('')}</ul></section>`;
}

// The pager lives with the shared collection renderers (queue #6); the listings here use the same one.
export { pager };

/**
 * One listing page's <main>. `s` is { id, label, gloss }, `all` the subject's rows (unfiltered),
 * `listing` one state's { state, rows }, `spot` an optional pick { coverSrc, title, by, year, why, path }.
 *
 * A genre page (SPEC-GENRES-SWITCH §3) is the same page with more on `s`: `parent` { label, href } for the
 * "in <genre>" line over a sub-genre's heading, `subs` [{ label, href, n, current }] for the sub-genre line,
 * `fewAt` for where the refine tools stop, `listHead` for the heading over the list ("Stoa's picks", in the list
 * column above the count bar), `othersLabel` for the closing list.
 */
/**
 * The page's closing list. A genre page (othersLabel) draws the other genres as Discover's genre tiles without covers,
 * 56 px tall, an odd last tile across both columns (R3-2, Juno); a plain subject page keeps its text tiles.
 */
function othersPart(s, others) {
  const href = (o) => esc(o.href || `/subject/${o.slug || o.id}`);
  if (!s.othersLabel)
    return `<section class="sec" aria-labelledby="others-title"><div class="sec-h"><h2 id="others-title">Other subjects</h2></div><ul class="subj" role="list">${others.map((o) => `<li><a href="${href(o)}">${esc(o.label)}</a></li>`).join('')}</ul></section>`;
  return `<section class="sec og" aria-labelledby="others-title"><div class="sec-h"><h2 id="others-title">${esc(s.othersLabel)}</h2></div><ul class="og-l" role="list">${others.map((o) => `<li><a class="og-t" href="${href(o)}">${esc(o.label)}</a></li>`).join('')}</ul></section>`;
}

/**
 * Recent standouts (so recent books show on genre pages): on a genre page's first,
 * unfiltered page, a row of the page's ranked books first published since RECENT_FROM that people we cite recommend,
 * in the genre's order, up to RECENT_MAX, never the spotlight's book. Fewer than RECENT_MIN and the row is not drawn.
 */
export const RECENT_TITLE = 'Recent standouts';
export const RECENT_FROM = 2020;
export const RECENT_MAX = 8;
export const RECENT_MIN = 3;
export const RECENT_DEK = `Published since ${RECENT_FROM}, recommended by people Stoa cites.`;
export function recentStandouts(picks, { recommenders = () => 0, skip = null } = {}) {
  return picks
    .filter((r) => r.id !== skip && r.order > 0 && Number(r.year) >= RECENT_FROM && recommenders(r.id) >= 1)
    .sort((a, b) => a.order - b.order)
    .slice(0, RECENT_MAX);
}
function recentPart(recent) {
  if (recent.length < RECENT_MIN) return '';
  return `
        <section class="sec rcs" aria-labelledby="rcs-title"${recent.length > 5 ? ' data-rail' : ''}>
          <div class="sec-h"><h2 id="rcs-title">${RECENT_TITLE}</h2></div>
          <p class="rcs-d">${RECENT_DEK}</p>
          <ul class="rail${recent.length <= 5 ? ' few' : ''}" role="list">${recent.map((r) => tile(r)).join('')}</ul>
        </section>`;
}

export function subjectMain({ s, all, listing, page, has, spot = null, others = [], recent = [] }) {
  const { state, rows } = listing;
  const pages = Math.ceil(rows.length / PER_PAGE);
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const base = subjectPath(s.slug || s.id, state);
  const strip = all.filter((r) => r.coverSrc).slice(0, 5);
  const few = all.length < (s.fewAt || 8);
  const none = !rows.length && Boolean(s.more?.length); // a genre with no picks leads with "More in <genre>" (§3.1) // under 8 results: facets and sort are hidden (DESIGN-C §2)
  const refined = KEYS.some((k) => state[k]);
  const spotted = Boolean(spot && !refined && page === 1);
  const bar = few
    ? `<div class="lst-bar"><p class="count" role="status">${count(rows.length)}</p></div>`
    : `<div class="lst-bar"><p class="count" role="status">${count(rows.length)}${pages > 1 ? `<span class="pg">, page ${page} of ${pages}</span>` : ''}</p><button class="btn ghost rf-open" type="button" data-sheet="sheet-refine">Refine</button><nav class="sel" aria-label="Sort"><span>Sort</span><ul class="sorts" role="list">${sortLinks(s.slug || s.id, state, has)}</ul></nav><div class="view" role="group" aria-label="View" data-pending><button type="button" data-view="grid" aria-pressed="${s.listView !== 'list'}">Grid</button><button type="button" data-view="list" aria-pressed="${s.listView === 'list'}">List</button></div></div>`;
  return `    <main id="main">
      <section class="band"><div class="w opener">
        <div>${s.parent ? `<p class="g-in">in <a href="${esc(s.parent.href)}">${esc(s.parent.short || s.parent.label)}</a></p>` : ''}<h1 id="title"${longWord(s.label) ? ' class="long"' : ''}>${esc(s.label)}</h1>${s.gloss ? `<p class="lede">${esc(s.gloss)}</p>` : ''}${s.rule ? `<p class="rule">${esc(s.rule)}</p>` : ''}${subLine(s.subs)}</div>${
          strip.length >= 3 ? `\n        <div class="strip" aria-hidden="true">${strip.map((r) => coverHtml({ src: r.coverSrc, title: r.title, by: r.by, width: 160 }).replace(/alt="[^"]*"/, 'alt=""')).join('')}</div>` : ''
        }
      </div></section>${
        // A classic script that places the phone sub-genre row before it first paints (Vera B, VB-65). It follows the
        // opener, not the row, so the parser never stops halfway through the opener's grid (VB-66).
        s.subs?.some((x) => x.current) ? '<script src="/sub-row.js"></script>' : ''}
      <div class="w sec">${
        spotted
          ? `
        <div class="spot">${coverHtml({ src: spot.coverSrc, title: spot.title, by: spot.by, width: 240, priority: true })}<div><p class="spot-t"><a href="${esc(spot.path)}">${esc(spot.title)}</a></p><p class="by">${esc([spot.by, spot.year].filter(Boolean).join(', '))}</p>${gradeHtml(spot)}${spot.why ? `<p class="why">${esc(spot.why)}</p>` : ''}${spot.proof ? `<p class="proof">${esc(spot.proof)}</p>` : ''}${spot.saveHref ? bookActs(spot) : ''}</div></div>`
          : ''
      }${!refined && page === 1 ? recentPart(recent) : ''}
        <div class="lst${few ? ' bare' : ''}" id="list" data-view="${s.listView || (few ? 'grid' : 'auto')}">${
          few
            ? ''
            : `
          <aside class="facets" aria-label="Refine"><p class="facets-h">Refine</p>${facets(s.slug || s.id, state, has, 'fd')}</aside>`
        }
          <div>
            ${
              none
                ? ''
                : `${s.listHead ? `<h2 class="part-h">${esc(s.listHead)}</h2>` : `<h2 class="vh">${esc(s.label)} books</h2>`}${bar}${chips(s.slug || s.id, state, has)}
            ${grid(s, shown, few, (r, i) => tile(r, !spotted && page === 1 && i < 2 && s.listView !== 'list'))}
            <ul class="rows" role="list">${shown.map((r, i) => row(r, !refined && r.order ? (page - 1) * PER_PAGE + i + 1 : null)).join('')}</ul>
            ${pager(base, page, pages)}`
            }${page >= pages ? morePart(s, state, s.more) : ''}
          </div>
        </div>${
          few
            ? ''
            : `
        <dialog class="rf-sheet" id="sheet-refine" aria-label="Refine"><h2>Refine</h2><nav class="rf-sort" aria-label="Sort"><h3>Sort</h3><ul role="list">${sortLinks(s.slug || s.id, state, has)}</ul></nav>${facets(s.slug || s.id, state, has, 'fs')}<button class="btn" type="button" data-close>Show ${count(rows.length)}</button></dialog>`
        }${
          others.length
            ? `
        ${othersPart(s, others)}`
            : ''
        }
        ${COVER_CREDIT}
      </div>
    </main>
`;
}
