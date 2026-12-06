// Discover's three doors in the app shell (SPEC-DISCOVER-SYSTEM §10.1): the search icon and its sheet on every page,
// the desktop Discover dropdown, and Ways in plus Subjects for /discover and home. The pieces themselves are the shared
// ones in public/discover/ (copied from stoareads-website, never edited here); this file only places them and maps
// their links into the app.
//
// Links (Juno, 18:04 UTC Nov 9): Stoa's best and New and worth reading open the app's /discover with filters; genres and subjects (/subject/) open on stoareads.com;
// /browse?q= is the app's /discover?q=. Award winners, Best of, the Stoic path, Long reads, More collections and book
// pages open on stoareads.com in the same tab, until the app serves them (queue item 6). Back returns to Discover
// where you were.

import {
  discoverMenu,
  fillSheet,
  searchField,
  searchSheet,
  setBest,
  setFeature,
  setLists,
  setPeopleWay,
  subjectList,
  waysIn,
  moreCollections,
  topicItems,
  getFeature,
} from './discover/discover-parts.mjs';
import { genreTiles } from './discover/home.mjs';
import { wireClubsMenu } from './discover/clubs-menu.js';
import { fitPlaceholders, wireFields, wirePanel } from './discover/search-field.js';
import { BEST, LISTS, FEATURE } from './discover-best.js';
import { collectionAddress } from './routes.js';

/** The app's copy of .com's topics file, for Go to (synced, public/discover/). */
export const TOPICS_URL = '/discover/related-topics.json';

/** The lists the app serves itself (public/collections/rows/collection/), which Go to can name with their counts. */
export const SHEET_LIST_ROWS = ['the-stoics', 'modern-stoic-path', 'start-here'];
/** How many books a list holds, as .com counts it: its rows, or every stage's rows for a list read in order. */
export const listCount = (j) =>
  Array.isArray(j?.rows) ? j.rows.length : Array.isArray(j?.stages) ? j.stages.reduce((n, s) => n + (s.rows?.length || 0), 0) : 0;
let counting = null;
const listCounts = () =>
  (counting ||= Promise.all(
    SHEET_LIST_ROWS.map((id) =>
      fetch(`/collections/rows/collection/${id}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => [id, listCount(j)])
        .catch(() => [id, 0]),
    ),
  ).then((pairs) => Object.fromEntries(pairs)));
/** Each list row of the sheet whose count the app knows gets it (data-n); the rest stay without, so Go to skips them. */
export function fillListCounts(d, counts) {
  for (const a of d.querySelectorAll('.ss-lists a[href^="/collection/"]')) {
    const n = counts[a.getAttribute('href').slice('/collection/'.length)];
    if (Number.isInteger(n) && n > 0) a.setAttribute('data-n', String(n));
  }
}

setBest(BEST);
// Best of the year up front (site #713): the nav link, first in the menus' Ways in, and the band on Home and Discover.
setFeature(FEATURE);
// The Best of lists (site #679): the menus' and the sheet's Ways in, as .com's.
setLists(LISTS);
// People (site #666): the site builds its People pages, so the menus list People as .com's do. appHref sends /people
// to stoareads.com, like every page the app doesn't draw (Forge, Nov 22).
setPeopleWay(true);

const I_SEARCH =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_CLOSE =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const I_CARET =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// A dropdown panel kept on the page: shifted right by however far it runs off the left edge (with a 16 px gutter).
const GUTTER = 16;
function onPage(panel) {
  panel.style.translate = '';
  const off = GUTTER - panel.getBoundingClientRect().left;
  if (off > 0) panel.style.translate = `${off}px 0`;
}

/**
 * The header's "Clubs" with its chevron (SPEC-CLUBS-MENU §1, §5), as stoareads.com draws it: "Clubs" stays a link into
 * the club you're in, and the chevron opens "Your clubs", the shared list (clubs-menu.js), under it from 900 px. Below
 * that the chevron opens the app's own sheet (`onPhone`, openClubSheet). `load` and `switchTo` are the app's calls;
 * links in the list route inside the app (`navigate`); a switch loads `here` in full.
 */
export function clubsDropdown({ href, current = false, load, switchTo, here, homeOf, navigate, onPhone }) {
  const wrap = document.createElement('span');
  wrap.className = 'hd-dm hd-cm';
  wrap.innerHTML = `<a href="${href}" class="nav-club" data-link data-club-tab${current ? ' aria-current="page"' : ''}>Clubs</a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="cm" aria-label="Your clubs">${I_CARET}</button><div class="dm cm" id="cm" hidden></div>`;
  const b = wrap.querySelector('.hd-dm-b');
  const panel = wrap.querySelector('.cm');
  const wide = () => matchMedia('(min-width: 900px)').matches;
  // Under 900 px the app's sheet, not the panel: this runs before the shared list's own click.
  b.addEventListener(
    'click',
    (e) => {
      if (wide()) return;
      e.stopImmediatePropagation();
      onPhone();
    },
    { capture: true },
  );
  const menu = wireClubsMenu(b, panel, { load, switchTo, here, homeOf, id: 'cm' });
  panel.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    menu.close();
    navigate(a.getAttribute('href'));
  });
  return wrap;
}

// Genres v2 (.com #438): /subject/<slug> is now a genre's page on stoareads.com (picks first, then more; old subject
// addresses redirect there), which the app doesn't draw yet. So every /subject/ link opens there in the same tab, and
// the app's old-subject filter stays in Discover's own filter row (Juno, 07:40 UTC Nov 12; WS-57).

/**
 * Where a shared link goes in the app: an app path (string starting with "/") or an absolute stoareads.com address.
 * `site` is stoareads.com's origin (config.site).
 */
export function appHref(href, site = '') {
  const u = new URL(href, 'https://x.invalid');
  if (u.origin !== 'https://x.invalid') return href; // already absolute
  if (u.pathname === '/browse') return `/discover${u.search}`;
  // "All genres" is /discover#genres: the hash is kept, so the app's Discover opens at its Genres block.
  if (u.pathname === '/discover') return `/discover${u.search}${u.hash}`;
  if (u.pathname === '/for-you' || u.pathname === '/society') return u.pathname;
  // The collection, prize and Best of pages the app draws itself (item 6); any other stays on stoareads.com.
  if (collectionAddress(u.pathname)) return `${u.pathname}${u.hash}`;
  // Save and "I've read it" are the app's own pages.
  if (/^\/(?:save|finished)\/[a-z0-9-]{1,80}$/.test(u.pathname)) return `${u.pathname}${u.search}`;
  return `${site.replace(/\/$/, '')}${u.pathname}${u.search}${u.hash}`;
}

/** Best of the year from the app's copy of the index: the ranked books published this year, once there are five. */
export function bestFromIndex(core, books, now = new Date()) {
  const year = now.getUTCFullYear();
  const n = books.filter((b) => core.rank?.[b.i] && Number(String(b.pub || b.year).slice(0, 4)) === year).length;
  return n >= 5 ? { href: `/best/${year}`, label: `Best of ${year}`, year, n } : null;
}

/** §2.1 Ways in and §2.2 Subjects, exactly as the shared module draws them. */
export const waysInHtml = (opts) => waysIn(opts);
export const subjectsHtml = (opts) => subjectList(opts);

const SCROLL_KEY = 'stoa.discover.back';

/**
 * Wire the doors once. `go(path, { replace })` routes inside the app; `site` is stoareads.com. Returns { searchButton(), dropdown(), sheetOpen() }.
 */
export function discoverDoors({ go, site = '' }) {
  siteBase = site;
  // The shared field's behaviour on every bar (search-field.js): the placeholder that fits, clear, and "/" to search.
  // "/" with no bar on show opens the sheet. Pages draw their bars later; the app fits and binds them after each draw.
  wireFields(document, { open: () => openIcon(document.querySelector('.hd-s')) });
  let dialog = null;
  let panel = null;
  const wide = () => matchMedia('(min-width: 900px)').matches;
  const warm = () => import('./discover/search.js').then((m) => m.sheetFind('', 0)).catch(() => {});

  // A tap on any shared link: the app's own page, or stoareads.com in the same tab (keeping where you were).
  const follow = (e, from) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    const to = appHref(a.getAttribute('href'), site);
    e.preventDefault();
    // Full-screen search owns a history entry: the page it led to takes that entry's place, so Back goes where you
    // were before the search. The panel under a bar owns none.
    const owned = from === dialog && dialog?.open && Boolean(history.state?.ss);
    if (from === dialog && dialog?.open) panel.close({ byBack: true });
    if (to.startsWith('/')) {
      go(to, { replace: owned });
    } else {
      if (owned) history.replaceState(null, '', location.pathname + location.search);
      try {
        sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ path: location.pathname + location.search, y: scrollY }));
      } catch {}
      location.assign(to);
    }
  };

  // The shared sheet markup (searchSheet), the same <dialog> stoareads.com's header draws, run by the same
  // wirePanel (search-field.js): on a phone every bar opens it full screen; on a wide screen it hangs under the bar.
  // The app's router owns Back (history hooks), so the sheet never adds its own popstate listener.
  function mount() {
    if (dialog) return dialog;
    const t = document.createElement('template');
    // Try's three lines and Browse's counts are tokens .com's build fills (fillSheet); the app fills them here, with
    // Try's fallback searches until the app serves the first-prompts bank (SPEC-SEARCH-BAR §3), and no counts.
    t.innerHTML = fillSheet(searchSheet({ icons: { search: I_SEARCH, close: I_CLOSE } }), { icon: I_SEARCH });
    dialog = t.content.querySelector('dialog');
    // In the header, as on stoareads.com: menu.css scopes some of the sheet's rules to it (.hd).
    // On stoareads.com in the one-site mode the header is .com's, drawn with its own unfilled sheet: this one takes
    // its place (same markup, tokens filled), so there is one #ss.
    const host = document.querySelector('.site-header') || document.querySelector('body > header.hd') || document.body;
    host.querySelector(':scope > dialog#ss')?.remove();
    host.append(dialog);
    // Real addresses on every link, the results' too, so a new tab or a long-press opens the right page (Vera, #239).
    realHrefs(dialog);
    new MutationObserver(() => realHrefs(dialog)).observe(dialog, { childList: true, subtree: true });
    const input = dialog.querySelector('#ssq');
    dialog.querySelector('.ss-f').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim().slice(0, 100);
      if (!q) return;
      const owned = Boolean(history.state?.ss);
      panel.close({ byBack: true });
      go(`/discover?q=${encodeURIComponent(q)}`, { replace: owned });
    });
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog && !dialog.classList.contains('ss-under')) {
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return panel.close();
      }
      follow(e, dialog);
    });
    panel = wirePanel(document, dialog, {
      // Go to's topics (SPEC-SEARCH-BAR §4) from the app's own copy of .com's /related-topics.json: same origin, so the
      // app's CSP holds, and no reader data goes anywhere.
      // The lists Go to names ("stoic" finds The Stoics, WS-57) need their counts, which .com's build fills: the app
      // counts the lists it serves itself, before the sheet reads them.
      load: () =>
        Promise.all([import('./discover/search-sheet.js'), listCounts()]).then(([m, counts]) => ({
          ...m,
          wireSheet: (d, o = {}) => {
            fillListCounts(d, counts);
            return m.wireSheet(d, { ...o, topicsUrl: TOPICS_URL });
          },
        })),
      warm,
      history: {
        push: () => history.pushState({ ...(history.state || {}), ss: 1 }, ''),
        back: () => {
          skipPop = true;
          history.back();
        },
      },
    });
    // The panel under the header bar grows leftward (Juno on #324, SPEC-SEARCH-BAR §3): when it is wider than its
    // bar, its right edge lines up with the bar's and it stays inside the page margins. wirePanel places it from the
    // bar's left edge; this moves it after each placing. Page bars (home, Discover) are as wide as their panel.
    const align = () => {
      if (!dialog.open || !dialog.classList.contains('ss-under')) return;
      const bar = document.activeElement?.closest?.('.sf');
      if (!bar || dialog.contains(bar)) return;
      const r = bar.getBoundingClientRect();
      const w = parseFloat(dialog.style.getPropertyValue('--ss-w')) || 520;
      if (w <= Math.round(r.width)) return;
      const edge = Math.max(16, Math.round(document.querySelector('.site-header .brand')?.getBoundingClientRect().left ?? 16));
      const left = `${Math.max(edge, Math.round(r.right - w))}px`;
      if (dialog.style.getPropertyValue('--ss-left') !== left) dialog.style.setProperty('--ss-left', left);
    };
    new MutationObserver(align).observe(dialog, { attributes: true, attributeFilter: ['style', 'open'] });
    // Only once the dialog exists may the icons point at it (axe aria-valid-attr-value; Vera, #239).
    for (const b of document.querySelectorAll('.hd-s')) b.setAttribute('aria-controls', 'ss');
    return dialog;
  }

  // The header's icon: on a wide screen the bar on show takes the caret (its panel opens under it); otherwise, and
  // on a phone, full-screen search with the page's query selected (search-field.js, Juno #434).
  function openIcon(from) {
    mount();
    if (dialog.open) return;
    const bar =
      wide() && [...document.querySelectorAll('.sf input[name="q"]')].find((i) => i.offsetParent && !dialog.contains(i));
    if (bar) return bar.focus();
    panel.openFull((new URLSearchParams(location.search).get('q') || '').trim(), from || null, true);
  }

  binder = () => {
    mount();
    for (const i of document.querySelectorAll('.sf input[name="q"]')) panel.bind(i);
  };

  return (active = {
    /** The header's search icon (§10.1): a link to /discover without script, the sheet with it. */
    searchButton() {
      const a = document.createElement('a');
      a.className = 'hd-s';
      a.href = '/discover';
      a.setAttribute('aria-label', 'Search books');
      a.innerHTML = I_SEARCH;
      a.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        openIcon(a);
      });
      a.addEventListener('pointerenter', warm, { once: true });
      a.addEventListener('touchstart', warm, { once: true, passive: true });
      return a;
    },
    /**
     * .com's own header, drawn by the server in the one-site mode (SPEC-ONE-HEADER Phase 1): its search icon and its
     * bar get the same behaviour as the app's own (the sheet, the panel under the bar, the app's search).
     */
    adopt(hd) {
      const s = hd.querySelector('.hd-s');
      if (s) {
        s.removeAttribute('aria-controls');
        s.addEventListener('click', (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          openIcon(s);
        });
        s.addEventListener('pointerenter', warm, { once: true });
        s.addEventListener('touchstart', warm, { once: true, passive: true });
      }
      hd.querySelector('.hd-q')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = e.currentTarget.querySelector('input').value.trim().slice(0, 100);
        if (q) go(`/discover?q=${encodeURIComponent(q)}`);
      });
      mount();
      binder();
    },
    /** The desktop header's "Discover" with its dropdown (§3, §10.1). */
    dropdown(current = false) {
      const wrap = document.createElement('span');
      wrap.className = 'hd-dm';
      wrap.innerHTML = `<a href="/discover"${current ? ' aria-current="page"' : ''}>Discover</a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="dm" aria-label="Discover menu">${I_CARET}</button><div class="dm" id="dm" hidden>${discoverMenu('dm')}</div>`;
      realHrefs(wrap);
      const b = wrap.querySelector('.hd-dm-b');
      const p = wrap.querySelector('.dm');
      const close = (focus) => {
        if (p.hidden) return;
        p.hidden = true;
        b.setAttribute('aria-expanded', 'false');
        if (focus) b.focus();
      };
      b.addEventListener('click', () => {
        if (!p.hidden) return close(false);
        p.hidden = false;
        b.setAttribute('aria-expanded', 'true');
        onPage(p);
        p.querySelector('a')?.focus({ preventScroll: true, focusVisible: false });
      });
      wrap.addEventListener('keydown', (e) => e.key === 'Escape' && close(true));
      document.addEventListener('pointerdown', (e) => !p.hidden && !wrap.contains(e.target) && close(false));
      p.addEventListener('focusout', (e) => e.relatedTarget && !wrap.contains(e.relatedTarget) && close(false));
      wrap.addEventListener('click', (e) => {
        if (!e.target.closest('a[href]')) return;
        close(false);
        follow(e, wrap);
      });
      return wrap;
    },
    /** Follow shared links inside any container (Discover's Ways in and Subjects, home's). */
    links(el) {
      realHrefs(el);
      el.addEventListener('click', (e) => follow(e, el));
      return el;
    },
    /** The sheet is open and owns the last history entry. The router ignores the pop that closes it. */
    popped() {
      if (skipPop) {
        skipPop = false;
        return true;
      }
      if (dialog?.open && !dialog.classList.contains('ss-under')) {
        panel.close({ byBack: true });
        return true;
      }
      // The panel under a bar owns no entry: Back goes on, and the panel closes with the page it hung from.
      if (dialog?.open) panel.close();
      return false;
    },
    /** The header's search bar (SPEC-SEARCH-BAR §2): wide screens, every page but home and Discover. */
    headerBar() {
      const f = document.createElement('form');
      f.className = 'hd-q sf sf-hd';
      f.setAttribute('role', 'search');
      f.action = '/discover';
      f.method = 'get';
      f.innerHTML = searchField({ id: 'hq', icon: I_SEARCH });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = f.querySelector('input').value.trim().slice(0, 100);
        if (q) go(`/discover?q=${encodeURIComponent(q)}`);
      });
      return f;
    },
  });
}

/** After a page draws its bars: each gets the longest placeholder that fits whole and the shared search behaviour. */
export const fitFields = () => {
  if (typeof document === 'undefined') return;
  fitPlaceholders(document);
  binder();
};
let binder = () => {};

let skipPop = false;
let siteBase = '';

/** Each shared link's href becomes where it really goes: an app path, or the full stoareads.com address. */
function realHrefs(el) {
  for (const a of el.querySelectorAll('a[href^="/"]')) {
    const to = appHref(a.getAttribute('href'), siteBase);
    if (to !== a.getAttribute('href')) a.setAttribute('href', to);
  }
}
let active = null;

/** Make shared links in this container follow the app's mapping (a no-op before the header has wired the doors). */
export const followLinks = (el) => (active ? active.links(el) : el);

/** After a page draws: back from stoareads.com, the place you left. */
export function restoreScroll() {
  try {
    const at = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || 'null');
    if (!at || at.path !== location.pathname + location.search) return;
    sessionStorage.removeItem(SCROLL_KEY);
    requestAnimationFrame(() => scrollTo(0, at.y));
  } catch {}
}

// Recent searches are forgotten by every sign-out, in ui.js api() (SP-08f).
export { RECENT_KEY, forgetRecent } from './ui.js';

const FOR_YOU =
  '<li><a href="/for-you"><span class="wi-l">For you</span><span class="wi-d">Picked from what you’ve read and rated.</span></a></li>';

/**
 * Discover's "By topic" (site #698, Seph 13:18 UTC Nov 23): .com's topic lists in Ways in's own list style, then
 * "All lists" (stoareads.com/best). Nothing until a topic list ships.
 */
const escT = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export function byTopic(id = 'dd') {
  const items = topicItems();
  if (!items.length) return '';
  const li = [...items, { href: '/best', label: 'All lists', gloss: 'Every list, by topic and by year.' }]
    .map(
      (w) =>
        `<li><a href="${escT(w.href)}"><span class="wi-l">${escT(w.label)}</span><span class="wi-d">${escT(w.gloss)}</span></a></li>`,
    )
    .join('');
  return `<h2 class="sh" id="${id}-t">By topic</h2><ul class="wi">${li}</ul>`;
}

/**
 * Discover's Ways in: For you first when asked, and, while the band shows Best of the year, without that list's own
 * entry, as Home's Ways in (Juno on #706). Every other way stays.
 */
export function discoverWays({ forYou = false, band = false } = {}) {
  const f = band ? getFeature() : null;
  const all = f
    ? waysIn()
        .replace(`<li><a href="${escT(f.href)}">`, '<li hidden><a href="">')
        .replace(/<li hidden>[\s\S]*?<\/li>/, '')
    : waysIn();
  return forYou ? all.replace(/^<ul class="wi">/, `<ul class="wi">${FOR_YOU}`) : all;
}

/**
 * Ways in, the Genres block and (on /discover) More collections, as one section for a page (§7, §10.1). The Genres
 * block is .com's (SPEC-GENRES-SWITCH §2): the lead eight as tiles, then the other eleven as links, under id "genres",
 * where "All genres" lands. Its tiles' covers arrive with home-rows.json "genres"; until then each shows its typeset
 * box. `forYou` puts For you first in Ways in (§10.2); `society` adds the Stoa Society as one quiet line at the end
 * (WS-57, Juno on app #239). `band` is the Best of the year band's html (home-top.js featureHtml), drawn first. The
 * links follow the app's mapping.
 */
export function doorsSection({ more = false, forYou = false, society = false, id = 'dd', band = '' } = {}) {
  const el = document.createElement('section');
  el.className = 'discover-doors';
  el.setAttribute('aria-label', 'Discover');
  const ways = discoverWays({ forYou, band: Boolean(band) });
  // Discover: the Best of the year band first, as on .com (site #713), drawn with the section so nothing moves.
  el.innerHTML = `${band ? `<div class="dh-home dd-bf">${band}</div>` : ''}<h2 class="sh" id="${id}-w">Ways in</h2>${ways}${more ? byTopic(id) : ''}<div class="dh-home dd-gn" id="genres"><h2 class="sh" id="${id}-s">Genres</h2>${genreTiles(new Map(), {}, { more: true })}</div>${
    more ? `<h2 class="sh" id="${id}-c">More collections</h2>${moreCollections()}` : ''
  }${society ? '<p class="dd-soc"><a href="/society">The Stoa Society</a>: a short edition every week, with the evidence.</p>' : ''}`;
  const block = el.querySelector('#genres');
  import('./home-top.js')
    .then(async ({ loadGenreTops, HOME_PARTS }) => {
      const tops = new Map(Object.entries(await loadGenreTops()));
      if (!tops.size) return;
      const t = document.createElement('template');
      t.innerHTML = genreTiles(tops, HOME_PARTS, { more: true });
      block.querySelector('.dh-gn').replaceWith(t.content.querySelector('.dh-gn'));
      realHrefs(block);
    })
    .catch(() => {});
  return followLinks(el);
}

// A cover that fails to load leaves the typeset tile under it, never the browser's broken-image icon (Juno, app #239).
if (typeof document !== 'undefined')
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (img?.tagName === 'IMG' && img.classList.contains('cv') && img.closest('.cv-box')) img.remove();
    },
    true,
  );
