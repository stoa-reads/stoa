// My books as a learning space (SPEC-LIBRARY, Juno 20:40 UTC Nov 9; L3). One module for stoareads.app and
// stoareads.com: everything a site does differently comes in through `site`, so the files here import nothing but
// each other and the shared onboarding pieces (stars, dom). Iris copies this folder to .com as shared/library/.
//
// The page: "My books", then Reading now (a shelf of covers), Next up (a list you drag), Read (a wall of covers by
// year), and Didn't finish (closed). Every action on a book is in one quick sheet (§4), opened by long-press, "⋯" or
// the context-menu key. Every change is optimistic, with one Undo at a time for 6 s.
//
// site = {
//   load() -> Promise<{ books }>                 the reader's own books (the app's /api/me/books)
//   patch(id, body) -> Promise<{ book }>         { shelf?, rating?, finishedOn?, favourite? }
//   remove(id) -> Promise                        deletes the entry (only after its Undo has run out)
//   removeOnLeave(id)                            the same, on page leave (keepalive)
//   order(ids) -> Promise<{ books }>             Next up's order
//   bookHref(book) -> string                     the book's page
//   cover(book, { width }) -> Element            the toned cover box, real cover on top
//   addBook(onPicked(book))                      opens the site's search; onPicked gets a book to start reading
//   subjectOf(book) -> string | null              M2: the book's Stoa subject, for sorting Read by subject
//   toneOf(book) -> string | null                 Spines: one of the 13 subject tones ('history' to 'arts'), or null
//   longOk(book) -> boolean                       Spines: a long title checked with no short form may take 84 px, six lines
//   searchHref(q) -> string                      M2: "Search all books" when the shelf has no match
//   bestHref: string                             empty Want to read: where to find a book (Stoa's Best of lists)
//   find(q) -> Promise<book[]>                   M6: books matching a typed title or author, for the add sheet
//   suggest() -> Promise<{ recent, best }>        M6: what the empty add sheet shows (Recently viewed, Stoa's best)
//                                                With find, every "Add" opens this module's own sheet; without it,
//                                                Reading now's tile falls back to addBook.
//   add(book, shelf) -> Promise<{ book, existing?, was?, wasRating? }>  puts a picked book on a shelf
//   nudge(reload) -> Element | null              the §E strip, while the reader has fewer than 5 ratings; it calls
//                                                reload() after a rating so the wall shows the book
//   tasteHref                                    Your taste (M3), where rating lives: "Rate books you've read" on
//                                                Read's third line keeps it one tap from My books (Atlas, Juno, #390)
//   navigate(href)                               opens a page in the site
//   importHref                                   Import from Goodreads (§10.1)
//   publicHref                                   the reader's public page, or null (§10.4)
//   notice() -> Element | null                   a one-time line under the heading, drawn with the shelves; the host
//                                                returns the same element on every draw until it is dismissed
//   forYou() -> Promise<{ books, href, basis? } | null>  For you picks (§10.5), ranked by Stoa's engine only: no member data
//                                                goes to any model, so there is no opt-in (M0);
//                                                basis 'best': nothing to go on yet, so Stoa's shared order (M4)
//   forYouHref                                   with no picks: a link to the site's For you page instead (WS-57)
//   openPick(book) | pickHref(book)              what a For you cover does: open the site's book sheet, or a link
//   forYouTile(book) -> Element | null           R3-34: the site's own rail card (shared/discover/home.mjs railTile) for
//                                                a pick; given, For you is the Home rail of cards, not bare covers
//   railDrawn(section)                           after that rail is in the page: the site fits its leads, adds its row
//                                                arrows and marks saved books, as on its other rails
//   changed(fn)                                  calls fn when the reader saves or finishes a book from a card here; the
//                                                shelf loads again, and that pick leaves For you for Next up or Read
//   shelf3({ books, groups, onOpen, onAdd, label, coverOf, colourOf }) -> Element
//                                                SPEC-SHELF-v3: the host's new shelf, passed only while SHELF3 is on;
//                                                it draws Read in place of today's spines. Its root may carry
//                                                drawTo(y), as today's shelf does. Absent: today's shelf, unchanged
//   coverOf(book) | colourOf(book)               for shelf3 only: the book's cover URL and spine colour, or null
//                                                While SHELF3 is on, Reading now and Want to read are plain rows of covers
//                                               : the 3D shelf is for Read only.
//   setGoal(year, target | null) -> Promise<{ goals }>  the yearly reading goal (UX audit row 5); load() gives `goals`
//   goalWho() -> string                          who sees the goal, in a few words (the shelf's own visibility)
//   goalWhoHref                                  where that is changed (Settings)
//   place() -> { y, h } | null                   a single-document host's own way back: the scroll offset and page height
//                                                it kept when it routed away, handed over only when the route came
//                                                from history. Absent: the document's own Back and reload are used
//   sheetBack                                    true: Back closes the quick sheet and stays on the page (dead-ends C4), for
//                                                a host whose page is its own document. Absent: the host's router owns Back
//   clubSuggest                                  { list, where, send, undo } (club-suggest.js): "Suggest to {Club}" in the book
//                                                sheet, after Open book page, for a reader in a club. Absent: no row
//   favoriteWords                                { one, many, one_lc, many_lc }: how the host spells favorite; US if absent or not
//                                                four plain words (a club's own address may keep its own, Juno on app #352)
// }

import { h, put } from '../onboarding/dom.js';
import { rateBlock, ratingGroup, ratingWords, laurelGlyphs } from '../onboarding/stars.js';
import { shelf as spines } from './shelf/shelf.js';
import { clubSuggestRow } from './club-suggest.js';
import { goalFor, goalStatus, readIn, MARKS_MAX } from './goal-math.js';
import { yearCard } from './year-review.js';

export const UNDO_MS = 6000;
const LONG_PRESS_MS = 300;
const DRAG_START_PX = 4;
const SWIPE_START_PX = 10;
const SWIPE_COMMIT = 0.4; // of the row's width
const FLING = 0.5; // px per ms
const HINT_KEY = 'stoa.library.hint';
const HINT_VISITS = 3;
const SORT_KEY = 'stoa.library.sort';
const VIEW_KEY = 'stoa.library.view'; // Read as Spines (the default) or Covers (SPEC-SHELF §2)
const WANT_KEY = 'stoa.library.want'; // Want to read opened in full: { sort, view }
const MODE_KEY = 'stoa.library.mode'; // with shelf v3: 'list' when the reader chose "Show as a list"
const PAGE = 48; // covers drawn at a time on the Read shelf (M2)
const NEXT_CAP = 8; // Next up rows before "Show all"
export const FOR_YOU_LINE = 'Ranked by Stoa from books you’ve read and subjects you chose.';
/** For you with nothing to go on (M4 empty profile, picks.basis 'best'): Stoa's shared order, said plainly. */
export const FOR_YOU_EMPTY = ['Stoa’s best to start. ', 'Pick a genre', ' and they become yours.'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

// ---- Pure helpers (tested in node) ---------------------------------------------------------------------------------

/** "Sapiens: A Brief History" -> "Sapiens" (§7.2a short form). */
export const shortTitle = (t) =>
  String(t || '')
    .split(/\s*:\s/)[0]
    .trim();

/** "March 2025", "2025" for a year-only date, or "" with none. */
export function finishedLabel(b) {
  const m = /^(\d{4})-(\d{2})/.exec(b?.finishedOn || '');
  if (!m) return '';
  return b.finishedYearOnly ? m[1] : `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** The Read wall's groups (§5): by finish year, newest first, then "Undated". Within a year, newest first. */
export function readGroups(books) {
  const byYear = new Map();
  const undated = [];
  for (const b of books) {
    const y = /^(\d{4})/.exec(b.finishedOn || '')?.[1];
    if (!y) undated.push(b);
    else byYear.set(y, [...(byYear.get(y) || []), b]);
  }
  const groups = [...byYear.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([year, list]) => ({ label: year, books: list.sort((a, b) => (b.finishedOn || '').localeCompare(a.finishedOn || '')) }));
  if (undated.length) groups.push({ label: 'Undated', books: undated });
  return groups;
}

export const countText = (n) => `${n} ${n === 1 ? 'book' : 'books'}`;

// ---- Read as a shelf (M2): four ways to sort, a search over the reader's own list, groups for all but Recent ----------
export const SORTS = [
  ['recent', 'Recent'],
  ['year', 'Year'],
  ['subject', 'Subject'],
  ['rating', 'Rating'],
];
const words = (x) =>
  String(x || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
/** Every word typed starts a word of the title or an author ("kahn think" finds Thinking, Fast and Slow). */
export function matchShelf(b, q) {
  const typed = words(q);
  if (!typed.length) return true;
  const have = words(`${b.title} ${(b.authors || []).join(' ')}`);
  return typed.every((w) => have.some((x) => x.startsWith(w)));
}
const byFinish = (a, b) => (b.finishedOn || '').localeCompare(a.finishedOn || '');
/**
 * The shelf's groups for a sort: Recent is one unlabelled run, newest finish first; Year is §5's wall; Subject is
 * largest group first ("Other" last); Rating runs Loved it down to Didn't like it, then "Not rated" (laurels, whole
 * steps: an old half rating sits with the next laurel up).
 */
export function shelfGroups(list, sort, subjectOf = () => null) {
  if (sort === 'year') return readGroups([...list]);
  if (sort === 'subject') {
    const by = new Map();
    for (const b of [...list].sort(byFinish)) {
      const s = subjectOf(b) || 'Other';
      by.set(s, [...(by.get(s) || []), b]);
    }
    return [...by.entries()]
      .sort(([a, x], [b, y]) => (a === 'Other') - (b === 'Other') || y.length - x.length || a.localeCompare(b))
      .map(([label, books]) => ({ label, books }));
  }
  if (sort === 'rating') {
    const by = new Map();
    for (const b of [...list].sort(byFinish)) {
      const r = ratingGroup(Number(b.rating) || 0);
      by.set(r, [...(by.get(r) || []), b]);
    }
    return [...by.entries()]
      .sort(([a], [b]) => (a === 0) - (b === 0) || b - a)
      .map(([r, books]) => ({ label: r ? ratingWords(r) : 'Not rated', books }));
  }
  return [{ label: null, books: [...list].sort(byFinish) }];
}

/** A wall tile's accessible name (§5). */
export function tileName(b) {
  const by = b.authors?.length ? ` by ${b.authors.join(', ')}` : '';
  const when = finishedLabel(b);
  return `${b.title}${by}${when ? `, read ${when}` : ''}${b.rating ? `, your rating: ${ratingWords(b.rating)}` : ''}`;
}

/** Move `id` to `to` in `ids` (clamped), returning a new list. */
export function moved(ids, id, to) {
  const out = ids.filter((x) => x !== id);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, id);
  return out;
}

/** How a host spells favorite: US by default (Juno, #476); a club's own address may pass its own until the site's owner decides otherwise. */
export const US_FAVORITE = Object.freeze({ one: 'Favorite', many: 'Favorites', one_lc: 'favorite', many_lc: 'favorites' });
/** The host's favoriteWords if each of the four is a short plain word, else the US words. */
export function favoriteWords(given) {
  const ok = given && ['one', 'many', 'one_lc', 'many_lc'].every((k) => typeof given[k] === 'string' && /^[A-Za-z]{1,20}$/.test(given[k]));
  return ok ? Object.freeze({ one: given.one, many: given.many, one_lc: given.one_lc, many_lc: given.many_lc }) : US_FAVORITE;
}

/** The quick sheet's actions for a shelf (§4 table), as [key, label]. */
export function actionsFor(shelf, FAV = US_FAVORITE, v3 = false) {
  // Shelf v3's words for the top shelf (SPEC-SHELF-v3 §3, §10); the actions are the same.
  if (shelf === 'reading')
    return [
      ['finished', v3 ? 'I finished it' : 'Finished'],
      ['to-next', 'Move back to Want to read'],
      ['remove', 'Remove from Reading now'],
    ];
  if (shelf === 'want')
    return [
      ['start', 'Start reading'],
      ['mark-read', 'Mark as read'],
      ['top', 'Move to top'],
      ['up', 'Move up'],
      ['down', 'Move down'],
      ['remove', 'Remove from Want to read'],
    ];
  if (shelf === 'read')
    return [
      ['again', 'Read it again'],
      ['date', 'Change date'],
      ['favourite', FAV.one],
      ['remove', 'Remove from Read'],
    ];
  return [
    ['start', 'Start again'],
    ['mark-read', 'Mark as read'],
    ['remove', 'Remove'],
  ];
}

const storage = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

const reduced = () => {
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return true;
  }
};
const touchy = () => {
  try {
    return matchMedia('(hover: none) and (pointer: coarse)').matches;
  } catch {
    return false;
  }
};
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Run `change` inside a View Transition where there is one and motion is welcome (§12). A transition the next one cuts
 * short (finishing a book opens the sheet's own) rejects its promises with "Transition was skipped": that is expected,
 * so it is caught here rather than logged as an error on every finish (Vera B, #534). `change` still runs either way.
 */
const transition = (change) => {
  if (!reduced() && document.startViewTransition) {
    const t = document.startViewTransition(change);
    for (const p of [t.ready, t.finished]) p?.catch?.(() => {});
    return t;
  }
  change();
  return null;
};

/** The site's cover, in a box this module sizes (2:3 at `width` px), so both sites' covers line up. */
// Three state words in copy (UX audit F3): Want to read, Reading now, Read. "Next up" is gone with the cover rows.
const SHELF_NAME = { reading: 'Reading now', want: 'Want to read', read: 'Read' };
const norm = (x) => String(x || '').trim().toLowerCase();
/** The same book as the app matches one on a list: the title in any case, and the first author. */
export const sameBook = (a, b) => norm(a.title) === norm(b.title) && norm(a.authors?.[0]) === norm(b.authors?.[0]);
/** For you's test for a pick already on the shelf (R3-34): the same book, or the same main title and first author, as a
 *  save from a card may store the short title ("SPQR") of a pick named in full ("SPQR: A History of Ancient Rome"). */
export const samePick = (a, b) =>
  sameBook(a, b) || (norm(shortTitle(a.title)) === norm(shortTitle(b.title)) && norm(a.authors?.[0]) === norm(b.authors?.[0]));

const cv = (site, b, width) => h('span', { class: `lib-cv lib-cv-${width}`, 'aria-hidden': 'true' }, site.cover(b, { width }));

/** The grip (M1): six 3 px dots, 2 columns by 3 rows, 4 px apart. The same glyph sits inline in the hint. */
const GRIP = () => {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 10 17');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'lib-grip-g');
  for (const x of [1.5, 8.5])
    for (const y of [1.5, 8.5, 15.5]) {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', String(x));
      c.setAttribute('cy', String(y));
      c.setAttribute('r', '1.5');
      s.append(c);
    }
  return s;
};

const DOTS = () => {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  for (const x of [6, 12, 18]) {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', String(x));
    c.setAttribute('cy', '12');
    c.setAttribute('r', '1.6');
    s.append(c);
  }
  return s;
};

/** From this many read books, My Shelf's head carries a Find button (R3-44). */
export const FIND_FROM = 24;
/** R3-36: below this many read books the Read shelf opens in Covers unless the reader chose a view. */
export const COVERS_BELOW = 12;

/** A magnifier for "Search your shelf" (M2). */
const SEARCH = () => {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(ns, 'circle');
  c.setAttribute('cx', '10.5');
  c.setAttribute('cy', '10.5');
  c.setAttribute('r', '6.5');
  const l = document.createElementNS(ns, 'path');
  l.setAttribute('d', 'M15.5 15.5 21 21');
  s.append(c, l);
  return s;
};

const HEART = () => {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute(
    'd',
    'M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.1 4.3 2.4.7-1.3 2.2-2.4 4.3-2.4 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z',
  );
  s.append(p);
  return s;
};

/** A read-only row of five small laurels for a wall tile, named by its words (laurels, 18:30 Nov 15). */
const glyphStars = (rating) => laurelGlyphs(rating, { cls: 'ob-glyphs lib-glyphs' });

// ---- Long-press: one helper for covers, rows and tiles ---------------------------------------------------------------

/**
 * `onLong(e)` after LONG_PRESS_MS of a still press (touch or pen). The click that follows a long-press is swallowed,
 * so it never also opens the book. Movement past a few px cancels it, so scrolling never opens a sheet.
 */
function longPress(el, onLong) {
  let timer = null;
  let start = null;
  let fired = false;
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    fired = false;
    start = { x: e.clientX, y: e.clientY };
    cancel();
    timer = setTimeout(() => {
      fired = true;
      timer = null;
      onLong(e);
    }, LONG_PRESS_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel();
  });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, cancel);
  el.addEventListener('contextmenu', (e) => {
    // A long-press on touch fires contextmenu too: the sheet already opened, so the browser's menu stays away.
    if (fired || timer) e.preventDefault();
  });
  el.addEventListener(
    'click',
    (e) => {
      if (fired) {
        e.preventDefault();
        e.stopPropagation();
        fired = false;
      }
    },
    true,
  );
}

/** The context-menu key or Shift+F10 opens the sheet from a focused book (§4). */
const menuKey = (e) => e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);

// ---- The page ------------------------------------------------------------------------------------------------------

// ---- The reader's place on Back (Vera on #412) ----------------------------------------------------------------------
// The page draws after its books arrive, so on Back the browser has nothing tall enough to scroll to and the reader
// lands near the top, with the footer pushed down as the page fills. On leaving, this tab remembers how far down the
// reader was and how tall the page stood; on Back the page keeps that room from its first paint and returns there
// after the first draw. Only for this tab (sessionStorage), and only a scroll offset and a height.
const PLACE_KEY = 'stoa.library.place';
/** The longest the page keeps its old height after the books are back, while For you is still on its way. */
export const HELD_MS = 3000;
let placed = false; // one return per document: a later mount in the same document is a fresh visit
/** The place to return to: `{ y, h }` when this document was reached by Back, Forward or a reload and a place was kept for this address. */
/** A place handed over by the host: `{ y, h }` with both above zero, or null. */
export function hostPlace(p) {
  return p && Number.isFinite(p.y) && Number.isFinite(p.h) && p.y > 0 && p.h > 0 ? { y: p.y, h: p.h } : null;
}
export function placeOnBack(env = globalThis) {
  try {
    if (placed || !['back_forward', 'reload'].includes(env.performance?.getEntriesByType?.('navigation')?.[0]?.type)) return null;
    const p = JSON.parse(env.sessionStorage.getItem(PLACE_KEY) || 'null');
    const ok = p && p.path === env.location.pathname && Number.isFinite(p.y) && Number.isFinite(p.h) && p.y > 0 && p.h > 0;
    return ok ? { y: p.y, h: p.h } : null;
  } catch {
    return null; // storage is off: the page is as it was
  }
}

export function library(site) {
  const root = h('div', { class: 'lib' });
  const FAV = favoriteWords(site.favoriteWords);
  // The reader's clubs, asked for once as the page opens, so the sheet's "Suggest to {Club}" row is there when it opens.
  let clubList = [];
  site.clubSuggest
    ?.list()
    .then((l) => (clubList = Array.isArray(l) ? l : []))
    .catch(() => {});
  // A host that routes inside one document (the app) knows when a route came from history, and hands the place over
  // itself: the document's own navigation type says nothing there, and the one-return guard does not apply to it.
  const place = hostPlace(site.place?.()) || placeOnBack();
  let stayed = !place; // the reader moved before the books came: leave them where they are
  if (place) {
    placed = true;
    root.style.minHeight = `${place.h}px`;
    const stay = () => (stayed = true);
    for (const k of ['wheel', 'touchstart', 'keydown', 'pointerdown']) globalThis.addEventListener?.(k, stay, { once: true, passive: true });
  }
  // The kept room has done its work once the whole page is back: the books, and For you at the foot of the page, which
  // arrives on its own. Let go after the first, a reader who left from the bottom would be pulled up as the page fell
  // short and pushed back when For you landed (Vera on #415). It goes in the frame after the later of the two; if the
  // shelf is shorter now, the reader is then at its last books with no blank page under them.
  const frame = () => new Promise((done) => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(done) : done()));
  const held = place ? frame().then(frame) : null; // two frames on: the kept room has been painted
  let toPlace = null; // the offset the page is about to return the reader to, while that scroll is still owed
  let owed = place ? 2 : 0;
  const pageBack = () => {
    if (owed && !--owed) globalThis.requestAnimationFrame?.(() => (root.style.minHeight = ''));
  };
  globalThis.addEventListener?.('pagehide', () => {
    if (!root.isConnected) return;
    try {
      sessionStorage.setItem(PLACE_KEY, JSON.stringify({ path: location.pathname, y: Math.round(scrollY), h: Math.round(root.offsetHeight) }));
    } catch {}
  });
  const live = h('p', { class: 'lib-sr', role: 'status', 'aria-live': 'polite' });
  const bar = h('div', { class: 'lib-undo', role: 'status', hidden: true });
  let data = null;
  // For the site, when something the shelf draws with arrives after its books (my-books.js: covers and tones).
  site.redraw = () => data && draw();
  let problem = null; // { text, retry }
  let dnfOpen = false;
  let findOpen = false; // S1: Read's own Find field, opened from the one under the h1 (phones and tablets)
  let order = null; // Next up while it differs from the server's
  const hidden = new Set(); // ids removed, waiting on their Undo
  const sent = new Set(); // ids whose delete already went out on page leave, so it never goes twice
  let favOnly = false; // the Read wall shows only favourites (§10.3)
  let sort = SORTS.some(([k]) => k === storage.get(SORT_KEY)) ? storage.get(SORT_KEY) : 'recent'; // M2
  let shelfQ = ''; // the Read shelf's own search (M2)
  let shelfSearch = false; // its field is open
  let shown = PAGE; // covers drawn so far; more as the reader nears the end
  // SPEC-SHELF: Spines unless the reader chose Covers. R3-36 (Juno): a short Read shelf, under COVERS_BELOW books, opens
  // in Covers, since three spines on a 1200 px plank look empty; the reader's own choice always wins and is kept.
  let chosen = ['spines', 'covers'].includes(storage.get(VIEW_KEY)) ? storage.get(VIEW_KEY) : null;
  const viewOf = () => chosen ?? (on('read').length < COVERS_BELOW ? 'covers' : 'spines');
  let menuOpen = false; // the "⋯" by the heading (§10.1)
  // Shelf v3 keeps today's page one tap away (SPEC-MY-SHELF-AND-CLUBS §2, replace before remove): "Show as a list" in
  // the "⋯", remembered for this reader. As a list, the page is drawn as it is with shelf v3 off, its Read books as
  // covers that open in one tap; the hosts' shelves come back with "Show as a shelf".
  const hasV3 = Boolean(site.shelf3 || site.shelf3Top);
  let asList = hasV3 && storage.get(MODE_KEY) === 'list';
  const v3 = () => (asList ? null : site.shelf3);
  // UX audit row 6: with the shelf on, Reading now and Want to read are plain rows of covers; Read keeps the shelf.
  const rows = () => hasV3 && !asList;
  const viewNow = () => (asList ? 'covers' : viewOf());
  let picks = null; // For you (§10.5)
  let undo = null; // { text, run, settle, timer }
  let lift = null; // keyboard reorder: { id, before }
  let sheet = null;
  // Back closes the quick sheet (dead-ends C4). A host whose page is its own document (stoareads.com) passes sheetBack:
  // the open sheet then owns one history entry at the same address, and Back closes it and stays on the page. A host
  // with its own router (the app) leaves it out, since the router already decides what Back does.
  let owned = null; // the sheet that owns the current history entry
  let backing = false; // a close has given its entry back, and that Back hasn't landed yet
  let restoring = false; // the sheet being opened is the one its history entry names: it takes that entry, adds none
  const env = globalThis;
  const sheetEntry = (id) => ({ ...env.history.state, libSheet: id }); // the entry names its book
  // Landing on a sheet's entry with no sheet open (Back from the book page it led to, a reload, Forward after a Back):
  // the sheet opens again, as it was left, so no Back is ever a dead step (Vera B on #549). A book no longer on the
  // shelf has no sheet: the entry goes the way it came.
  const reopen = () => {
    const id = env.history.state?.libSheet;
    if (!id || owned || backing) return;
    const b = books().find((x) => x.id === id);
    if (!b) {
      backing = true;
      env.history.back();
      return;
    }
    restoring = true;
    try {
      openSheet(b, { opener: root.querySelector(`[data-book="${CSS.escape(id)}"]`) });
    } finally {
      restoring = false;
    }
  };
  if (site.sheetBack && env.history && env.addEventListener) {
    env.addEventListener('popstate', () => {
      if (backing) {
        // Our own Back landed. A sheet that opened meanwhile waited for it, so its entry goes on top of the right page.
        backing = false;
        const id = owned && sheet === owned ? owned.dataset.book : null;
        if (id) env.history.pushState(sheetEntry(id), '');
        return;
      }
      if (!owned) return reopen();
      const d = owned;
      owned = null; // Back already took the entry: closing must not take another
      d.close();
    });
  }
  let focusAfter = null;
  let justRead = null; // shelf v3: the book just finished on the top shelf, which drops onto Read once
  const rowAll = { reading: false, want: false }; // a cover row opened past its first line ("All n")
  // Want to read opened in full is built for long lists ("Ensure this works well for lots of
  // books"): a filter, a sort and a compact List view, remembered for this reader. Your order is the default, and List in
  // your order drags to reorder, as before.
  const WANT_SORTS = [
    ['order', 'Your order'],
    ['added', 'Recently added'],
    ['title', 'Title'],
    ['author', 'Author'],
  ];
  const wantPref = (() => {
    try {
      const v = JSON.parse(storage.get(WANT_KEY) || '{}');
      return {
        sort: WANT_SORTS.some(([k]) => k === v.sort) ? v.sort : 'order',
        view: v.view === 'list' ? 'list' : 'covers',
      };
    } catch {
      return { sort: 'order', view: 'covers' };
    }
  })();
  const keepWant = () => storage.set(WANT_KEY, JSON.stringify(wantPref));
  let wantQ = ''; // the filter's words, kept across redraws
  let wantBody = null; // the opened list's own box, refilled as the reader types

  root.addEventListener('click', (e) => {
    if (menuOpen && !e.target.closest('.lib-head')) {
      menuOpen = false;
      draw();
    }
  });

  const books = () => (data?.books || []).filter((b) => !hidden.has(b.id));
  const on = (s) => books().filter((b) => b.shelf === s);
  const queue = () => {
    const want = on('want');
    if (!order) return want;
    const byId = new Map(want.map((b) => [b.id, b]));
    return [...order.filter((id) => byId.has(id)).map((id) => byId.get(id)), ...want.filter((b) => !order.includes(b.id))];
  };
  const say = (text) => {
    live.textContent = '';
    requestAnimationFrame(() => (live.textContent = text));
  };
  const fail = (what, retry = null) => {
    problem = { text: `Couldn’t ${what}.`, retry };
    draw();
  };
  const load = async () => {
    try {
      const first = !data;
      data = await site.load();
      problem = null;
      // List mode follows the account (shelfMode from the host's load): a choice made on another device wins over
      // this one's, and becomes this device's too. null (never chosen, or a host without it) keeps the device choice.
      if (first && hasV3 && (data?.shelfMode === 'list' || data?.shelfMode === 'shelf')) {
        asList = data.shelfMode === 'list';
        storage.set(MODE_KEY, data.shelfMode);
      }
      // From here until the scroll, every draw goes down to the reader's place, so the page is whole at its first
      // paint and stays whole if For you redraws it before the scroll.
      if (first && place && !stayed) toPlace = place.y;
      draw();
      if (first) pageBack();
      if (first && site.sheetBack) reopen();
      // For you has no time limit of its own: the kept room goes after HELD_MS at the latest (Juno on #415).
      if (first && owed) setTimeout(() => owed && ((owed = 1), pageBack()), HELD_MS);
      // The scroll waits until the page has been painted once with its kept room. If the books beat that first
      // paint, the footer would go from just under an empty page to the foot of a full one in a single frame, on
      // screen at both ends when the reader left from the bottom (Vera on #415).
      if (toPlace !== null)
        held.then(() => {
          const y = toPlace;
          toPlace = null;
          if (!stayed) globalThis.scrollTo?.(0, y);
        });
    } catch {
      if (!data) {
        root.style.minHeight = '';
        root.replaceChildren(h('p', { class: 'lib-problem' }, 'Couldn’t open your shelf. Try again in a minute.'));
      }
      else fail('refresh your shelf', load);
    }
  };
  const swap = (id, change) => {
    data = { ...data, books: data.books.map((b) => (b.id === id ? { ...b, ...change } : b)) };
  };

  // ---- Undo: one at a time, 6 s, paused while hovered or focused ----------------------------------------------------
  const settle = () => {
    if (!undo) return;
    const u = undo;
    undo = null;
    clearTimeout(u.timer);
    bar.hidden = true;
    bar.replaceChildren();
    u.settle?.();
  };
  const offer = (text, run, settleIt = null) => {
    settle();
    const u = { text, run, settle: settleIt, timer: null, left: UNDO_MS, started: 0 };
    undo = u;
    const go = () => {
      u.started = Date.now();
      u.timer = setTimeout(settle, u.left);
    };
    const pause = () => {
      clearTimeout(u.timer);
      u.left = Math.max(1000, u.left - (Date.now() - u.started));
    };
    const button = h(
      'button',
      {
        type: 'button',
        class: 'lib-undo-b',
        onclick: async () => {
          if (undo !== u) return;
          undo = null;
          clearTimeout(u.timer);
          bar.hidden = true;
          try {
            await u.run();
          } catch {
            fail('undo that');
          }
        },
      },
      'Undo',
    );
    bar.replaceChildren(h('span', {}, text), button);
    bar.onpointerenter = pause;
    bar.onpointerleave = go;
    bar.onfocusin = pause;
    bar.onfocusout = go;
    bar.hidden = false;
    go();
  };

  // ---- Changes --------------------------------------------------------------------------------------------------------
  const patch = async (b, body, { said, undoBody = null } = {}) => {
    const before = { ...b };
    // A book leaving Next up: its Undo puts it back at the place it had, not at the end (as main's reading.js did).
    const queueBefore = before.shelf === 'want' && body.shelf && body.shelf !== 'want' ? queue().map((x) => x.id) : null;
    swap(b.id, { ...body, ...(body.shelf === 'read' && !('finishedOn' in body) ? { finishedOn: todayLocal() } : {}) });
    transition(draw);
    if (said)
      offer(said, async () => {
        swap(b.id, before);
        if (queueBefore) order = queueBefore;
        transition(draw);
        await site.patch(b.id, undoBody || { shelf: before.shelf, rating: before.rating, finishedOn: before.finishedOn });
        if (queueBefore) await site.order(queueBefore).catch(() => {});
        await load();
      });
    try {
      const { book } = await site.patch(b.id, body);
      swap(b.id, book);
      draw();
      return book;
    } catch {
      swap(b.id, before);
      settle();
      fail('save that', () => patch(before, body, { said, undoBody }));
      return null;
    }
  };
  const remove = (b, text) => {
    hidden.add(b.id);
    transition(draw);
    offer(
      text,
      async () => {
        hidden.delete(b.id);
        transition(draw);
      },
      async () => {
        if (!hidden.has(b.id) || sent.has(b.id)) return;
        try {
          await site.remove(b.id);
          hidden.delete(b.id);
          data = { ...data, books: data.books.filter((x) => x.id !== b.id) };
          draw();
        } catch {
          hidden.delete(b.id);
          fail('remove that book', () => remove(b, text));
        }
      },
    );
  };
  // Leaving the page: what's waiting on its Undo is sent now, so nothing comes back.
  // Only ids still waiting in this tab go, each once; an Undo has already taken its id out of `hidden`.
  const flush = () => {
    for (const id of hidden) {
      if (sent.has(id)) continue;
      sent.add(id);
      site.removeOnLeave?.(id);
    }
  };
  addEventListener('pagehide', flush);

  const saveOrder = async (ids, b, before) => {
    try {
      const res = await site.order(ids);
      data = { ...data, books: res.books };
      if (order === ids) order = null;
      draw();
    } catch {
      if (order === ids) order = before;
      fail('save the new order', () => saveOrder(ids, b, before));
    }
  };
  const reorder = (b, to, { announce = true, quiet = false } = {}) => {
    const before = queue().map((x) => x.id);
    const ids = moved(before, b.id, to);
    if (ids.join() === before.join()) return;
    order = ids;
    draw();
    if (announce) say(`Moved ${b.title} to position ${ids.indexOf(b.id) + 1} of ${ids.length}.`);
    if (!quiet)
      // The Undo bar is read out too, so it carries the new place as well (Vera on #735).
      offer(`Moved ${shortTitle(b.title)} to ${ids.indexOf(b.id) + 1} of ${ids.length}.`, async () => {
        order = before;
        draw();
        await saveOrder(before, b, ids);
      });
    saveOrder(ids, b, before);
  };

  const act = async (key, b) => {
    const t = shortTitle(b.title);
    if (key === 'finished' || key === 'mark-read') {
      if (rows()) justRead = { id: b.id, at: Date.now() };
      const book = await patch(b, { shelf: 'read', finishedOn: todayLocal() }, { said: `Finished ${t}.` });
      // Shelf v3: the page goes to Read, where the book has just dropped (a jump under reduced motion).
      // The book itself comes into view where it stands, the sheet beside it (a phone scrolls it above the sheet), and
      // closing the sheet hands focus back to it (Juno, slice 5). The heading only when the shelf has not drawn it.
      const landed = book && rows() ? root.querySelector(`.lib-read [data-book="${CSS.escape(book.id)}"]`) : null;
      if (book && rows() && (!landed || innerWidth >= 1024))
        (landed || root.querySelector('#lib-read-h'))?.scrollIntoView({ block: landed ? 'center' : 'start', behavior: reduced() ? 'auto' : 'smooth' });
      // The sheet stays open on the stars, so rating takes one more tap (§4, §H.3).
      if (book) openSheet(book, landed ? { focusStars: true, opener: landed, pulled: true } : { focusStars: true });
      return;
    }
    closeSheet();
    if (key === 'start') return patch(b, { shelf: 'reading' }, { said: `Started ${t}.` });
    if (key === 'to-next') return patch(b, { shelf: 'want' }, { said: `${t} is back in Want to read.` });
    if (key === 'top') return reorder(b, 0);
    if (key === 'up' || key === 'down') {
      const i = queue().findIndex((x) => x.id === b.id);
      return i < 0 ? null : reorder(b, i + (key === 'up' ? -1 : 1));
    }
    if (key === 'again') {
      // One step: the Undo for "is in Want to read again" puts it back on Read, wherever it sat in the list.
      const book = await patch(b, { shelf: 'want' }, { said: `${t} is in Want to read again.` });
      // The page goes up to Want to read, where it now stands first.
      if (book && rows()) root.querySelector('.lib-cr-want')?.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
      return book ? reorder(book, 0, { announce: false, quiet: true }) : null;
    }
    if (key === 'favourite')
      return patch(
        b,
        { favourite: !b.favourite },
        { said: b.favourite ? `Took ${t} off your ${FAV.many_lc}.` : `${t} is a ${FAV.one_lc}.`, undoBody: { favourite: b.favourite } },
      );
    if (key === 'date') return openSheet(b, { editDate: true });
    if (key === 'remove')
      return remove(
        b,
        b.shelf === 'read'
          ? `Removed ${t} from Read.`
          : b.shelf === 'reading'
            ? `Removed ${t} from Reading now.`
            : b.shelf === 'want'
              ? `Removed ${t} from Want to read.`
              : `Removed ${t}.`,
      );
  };

  // ---- The quick sheet (§4) -------------------------------------------------------------------------------------------
  const closeSheet = () => {
    if (sheet?.open) sheet.close();
  };
  function dateEditor(b, done) {
    const m = /^(\d{4})-(\d{2})/.exec(b.finishedOn || '');
    const month = h('input', {
      type: 'month',
      class: 'lib-month',
      value: m ? `${m[1]}-${m[2]}` : todayLocal().slice(0, 7),
      'aria-label': 'Month you finished',
    });
    const yearOnly = h('input', { type: 'checkbox', checked: Boolean(b.finishedYearOnly) });
    return h(
      'form',
      {
        class: 'lib-date',
        onsubmit: async (e) => {
          e.preventDefault();
          if (!/^\d{4}-\d{2}$/.test(month.value)) return;
          const finishedOn = yearOnly.checked ? month.value.slice(0, 4) : `${month.value}-01`;
          await patch(
            b,
            { finishedOn },
            {
              said: `Date changed for ${shortTitle(b.title)}.`,
              undoBody: { finishedOn: b.finishedYearOnly ? (b.finishedOn || '').slice(0, 4) : b.finishedOn },
            },
          );
          done();
        },
      },
      month,
      h('label', { class: 'lib-check' }, yearOnly, ' Only the year'),
      h('button', { type: 'submit', class: 'lib-save' }, 'Save'),
    );
  }
  // pulled: opened from a v3 shelf, where the book turns out of its row to show its cover (SPEC-SHELF-v3 §3). The sheet
  // then keeps that book in sight, and shows the cover itself only when nothing turns (reduced motion, §3).
  function openSheet(b, { focusStars = false, editDate = false, opener = document.activeElement, onClose = null, pulled = false } = {}) {
    closeSheet();
    const fresh = books().find((x) => x.id === b.id) || b;
    const body = h('div', { class: 'lib-sheet-body' });
    const head = h(
      'div',
      { class: 'lib-sheet-book' },
      // the real cover at 96×144, or the typeset one with its title (SPEC-SHELF §5, Juno on #381)
      pulled && !reduced() ? null : cv(site, fresh, 96),
      h(
        'div',
        {},
        h(
          'h2',
          { class: 'lib-sheet-h', id: 'lib-sheet-h', tabindex: '-1' },
          h('a', { class: 'lib-sheet-t', href: site.bookHref(fresh) }, fresh.title),
        ),
        fresh.authors?.length ? h('p', { class: 'lib-sheet-by' }, fresh.authors.join(', ')) : null,
      ),
    );
    const parts = [head];
    if (fresh.shelf === 'read') {
      // The book page's rating, words and Remove rating included (R3-95, Juno): one rating, the same everywhere.
      const rate = rateBlock(
        fresh.title,
        fresh.rating || 0,
        (next) =>
          patch(
            fresh,
            { rating: next || null },
            {
              // No toast in this flow (R3-95, Juno 16:33 Nov 21): it sat under the sheet. The rating's own line says
              // the words (role=status) and offers Undo after a removal.
              said: '',
            },
          ),
        { size: 32 },
      );
      parts.push(h('div', { class: 'lib-sheet-stars' }, rate));
      const when = finishedLabel(fresh);
      const slot = h('div', { class: 'lib-sheet-when' });
      const showDate = () =>
        slot.replaceChildren(
          h(
            'button',
            { type: 'button', class: 'lib-text', onclick: () => slot.replaceChildren(dateEditor(fresh, () => closeSheet())) },
            when ? `Finished ${when}` : 'Add the date you finished',
          ),
        );
      if (editDate) slot.replaceChildren(dateEditor(fresh, () => closeSheet()));
      else showDate();
      parts.push(slot);
    }
    const list = h('ul', { class: 'lib-acts', role: 'list' });
    // A tap on a spine or cover opens this sheet, so the book's page is one plain step away (SPEC-SHELF §5, §12).
    list.append(h('li', {}, h('a', { class: 'lib-act', href: site.bookHref(fresh) }, 'Open book page')));
    // Suggest it to a club, from any shelf (Juno, Nov 24): only for a reader in a club.
    const club = clubSuggestRow(fresh, site.clubSuggest, clubList, { body });
    if (club) list.append(club);
    // Move up, Move down and Move to top are the keyboard and screen-reader way to reorder (Juno, #735): shown only
    // where they can move the book, and up and down only while the list is in your order, as dragging is.
    const at = fresh.shelf === 'want' ? queue().findIndex((x) => x.id === fresh.id) : -1;
    const last = fresh.shelf === 'want' ? queue().length - 1 : -1;
    const ordered = !rows() || wantPref.sort === 'order';
    for (const [key, label] of actionsFor(fresh.shelf, FAV, rows())) {
      if ((key === 'top' || key === 'up') && at <= 0) continue;
      if ((key === 'up' || key === 'down') && !ordered) continue;
      if (key === 'down' && (at < 0 || at >= last)) continue;
      const text = key === 'favourite' ? (fresh.favourite ? `Take off ${FAV.many_lc}` : FAV.one) : label;
      // Hairlines only between groups (Juno): the moves, then Favourite, then Remove on its own.
      const gap = key === 'remove' || key === 'favourite';
      list.append(
        h(
          'li',
          { class: gap ? 'lib-gap' : null },
          h('button', { type: 'button', class: 'lib-act', 'data-act': key, onclick: () => act(key, fresh) }, text),
        ),
      );
    }
    parts.push(list);
    body.append(...parts);
    const dlg = h(
      'dialog',
      // A modal dialog named by the book's title: focus goes to that title on open, Tab stays inside, and Escape or
      // Close hands focus back to the book it came from (SPEC-SHELF-v3 §8a.4).
      { class: 'lib-sheet', 'aria-modal': 'true', 'aria-labelledby': 'lib-sheet-h' },
      h('span', { class: 'lib-grab', 'aria-hidden': 'true' }),
      body,
      h('button', { type: 'button', class: 'lib-sheet-x', 'aria-label': 'Close', onclick: () => dlg.close() }, '×'),
    );
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close(); // the scrim
    });
    dlg.addEventListener('close', () => {
      dlg.remove();
      if (sheet === dlg) sheet = null;
      onClose?.(); // a spine settles back onto its ledge (SPEC-SHELF §5)
      // Closed by Close, Escape, the scrim, a drag or an action: give back the entry it took. A sheet that opened in its
      // place has taken the entry over already (the close event comes a task later), so it's left alone.
      if (owned === dlg) {
        owned = null;
        backing = true;
        env.history.back();
      }
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      // A redraw while the sheet was open (a save coming back) can use up focusAfter: the book is still the place to go.
      else root.querySelector(focusAfter || `[data-book="${CSS.escape(fresh.id)}"]`)?.focus({ preventScroll: true });
    });
    // Drag the grab bar down to close (phone).
    let y0 = null;
    dlg.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.lib-grab')) y0 = e.clientY;
    });
    dlg.addEventListener('pointerup', (e) => {
      if (y0 !== null && e.clientY - y0 > 60) dlg.close();
      y0 = null;
    });
    document.body.append(dlg);
    sheet = dlg;
    // Desktop: a popover anchored to the "⋯" that opened it (§4); a phone keeps the bottom sheet.
    const anchor = opener?.closest?.('.lib-more') ? opener.getBoundingClientRect() : null;
    if (anchor && !touchy() && innerWidth > 720) {
      dlg.classList.add('lib-pop');
      dlg.style.setProperty('--lib-pop-top', `${Math.round(Math.min(anchor.bottom + 4, innerHeight - 24))}px`);
      dlg.style.setProperty('--lib-pop-left', `${Math.round(Math.max(16, Math.min(anchor.right - 360, innerWidth - 376)))}px`);
    }
    // A pulled book at 1024 and up: the sheet opens on the side away from it, read once from where it stands (§8a).
    const pulledAt = pulled && opener?.isConnected ? opener.getBoundingClientRect() : null;
    // No dim over a pulled book: the point is to see its cover beside the sheet (Juno on #476).
    if (pulledAt) dlg.classList.add('lib-pulled');
    if (pulledAt && innerWidth >= 1024) {
      dlg.classList.add('lib-side', pulledAt.left + pulledAt.width / 2 < innerWidth / 2 ? 'lib-side-r' : 'lib-side-l');
    }
    dlg.showModal();
    if (site.sheetBack && env.history) {
      dlg.dataset.book = fresh.id;
      // One sheet replacing another keeps the one entry, which now names the new book.
      if (restoring) {
        // The entry is already there.
      } else if (owned && !backing) env.history.replaceState(sheetEntry(fresh.id), '');
      else if (!backing) env.history.pushState(sheetEntry(fresh.id), '');
      owned = dlg;
    }
    if (pulledAt && innerWidth < 1024) {
      // Phones and tablets: the page scrolls so the pulled book sits above the sheet (§3), its top in view if it can't fit.
      const room = innerHeight - dlg.getBoundingClientRect().height - 12;
      const by = pulledAt.height > room - 8 ? pulledAt.top - 8 : pulledAt.bottom > room ? pulledAt.bottom - room : pulledAt.top < 8 ? pulledAt.top - 8 : 0;
      if (by) scrollBy({ top: by, behavior: reduced() ? 'auto' : 'smooth' });
    }
    if (dlg.classList.contains('lib-pop')) {
      // Keep it on screen when it's taller than the room under the button.
      const r = dlg.getBoundingClientRect();
      if (r.bottom > innerHeight - 8) dlg.style.setProperty('--lib-pop-top', `${Math.max(8, innerHeight - 8 - r.height)}px`);
    }
    focusAfter = `[data-book="${CSS.escape(fresh.id)}"]`;
    if (focusStars) dlg.querySelector('.ob-stars')?.focusIn?.();
    else if (editDate) dlg.querySelector('.lib-month')?.focus();
    else dlg.querySelector('.lib-sheet-h')?.focus(); // the title, so a touch never shows a focus box on an action
  }

  // ---- Reading now (§2) -----------------------------------------------------------------------------------------------
  const more = (b, label) =>
    h(
      'button',
      {
        type: 'button',
        class: 'lib-more',
        'aria-label': `More for ${b.title}`,
        'aria-haspopup': 'dialog',
        onclick: (e) => openSheet(b, { opener: e.currentTarget }),
      },
      DOTS(),
      label ? h('span', { class: 'lib-sr' }, label) : null,
    );

  // ---- Add a book (M6): one full-screen sheet on a phone, 560 px on a desktop; it stays open for the next book --------
  function addSheet(shelf, opener = document.activeElement) {
    closeSheet();
    const name = SHELF_NAME[shelf];
    const added = [];
    const input = h('input', {
      type: 'search',
      class: 'lib-as-q',
      placeholder: 'Title or author',
      'aria-label': 'Title or author',
      autocomplete: 'off',
      enterkeyhint: 'search',
      maxlength: '100',
    });
    const body = h('div', { class: 'lib-as-b' });
    const status = h('p', { class: 'lib-sr', role: 'status', 'aria-live': 'polite' });
    const dialog = h(
      'dialog',
      { class: 'lib-as', 'aria-label': `Add a book to ${name}` },
      h(
        'div',
        { class: 'lib-as-f' },
        input,
        h('button', { type: 'button', class: 'lib-as-x', onclick: () => dialog.close() }, 'Cancel'),
      ),
      body,
      status,
    );
    const row = (bk) => {
      const mine = books().find((x) => sameBook(x, bk));
      const done = (text) => h('span', { class: 'lib-as-on' }, text);
      let act = mine ? done(`On ${SHELF_NAME[mine.shelf] || 'your list'}`) : null;
      if (!act) {
        act = h('button', { type: 'button', class: 'lib-as-add', 'aria-label': `Add ${bk.title}` }, 'Add');
        act.onclick = async () => {
          act.disabled = true;
          try {
            const res = await site.add(bk, shelf);
            if (res?.book) data = { ...data, books: [...data.books.filter((x) => x.id !== res.book.id), res.book] };
            added.push(res);
            const was = act;
            act = done('Added ✓');
            was.replaceWith(act);
            status.textContent = `Added ${bk.title} to ${name}.`;
          } catch {
            act.disabled = false;
            status.textContent = 'Couldn’t add that book. Try again.';
          }
        };
      }
      return h(
        'li',
        { class: 'lib-as-r' },
        h('span', { class: 'lib-as-c' }, cv(site, bk, 48)),
        h(
          'span',
          { class: 'lib-as-tx' },
          h('span', { class: 'lib-as-t' }, bk.title),
          bk.authors?.length ? h('span', { class: 'lib-as-by' }, bk.authors.join(', ')) : null,
        ),
        act,
      );
    };
    const group = (title, list) =>
      list?.length ? h('section', { class: 'lib-as-g' }, h('h3', { class: 'lib-as-gh' }, title), h('ul', { class: 'lib-as-l', role: 'list' }, ...list.map(row))) : null;
    let seq = 0;
    let timer = null;
    let tips = null;
    const home = async () => {
      const me = ++seq;
      tips ??= Promise.resolve(site.suggest?.()).catch(() => null);
      const t = (await tips) || {};
      if (me !== seq) return;
      body.replaceChildren(...[group('Recently viewed', t.recent), group('Stoa’s best', (t.best || []).slice(0, 5))].filter(Boolean));
    };
    const find = async () => {
      const q = input.value.trim();
      if (q.length < 2) return home();
      const me = ++seq;
      let found = [];
      try {
        found = (await site.find(q)) || [];
      } catch {}
      if (me !== seq) return;
      body.replaceChildren(found.length ? h('ul', { class: 'lib-as-l', role: 'list' }, ...found.map(row)) : h('p', { class: 'lib-as-none' }, `No books match “${q}”.`));
      status.textContent = found.length ? '' : `No books match “${q}”.`;
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(find, 150);
    });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && e.preventDefault());
    dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (!added.length) return opener?.focus?.();
      // The redraw replaces the button that opened the sheet: focus goes back to the same one, drawn anew.
      const back = shelf === 'reading' ? '.lib-add' : `.lib-add-l[aria-label="Add a book to ${name}"]`;
      focusAfter = back;
      // The shelf takes the new books in with a view transition; one book added keeps its Undo, as before.
      transition(draw);
      if (added.length === 1) {
        const res = added[0];
        offer(`Added ${shortTitle(res.book.title)} to ${name}.`, async () => {
          if (res.existing) await site.patch(res.book.id, { shelf: res.was, rating: res.wasRating ?? null });
          else await site.remove(res.book.id);
          await load();
        });
      }
      load().then(() => root.querySelector(back)?.focus());
    });
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
    home();
  }
  /** "Add" by a shelf's heading: a text button that opens the add sheet for that shelf (M6). */
  // Juno on #591: a short Read shelf already ends with "Add a book you’ve read" (or, empty, its own line), so its
  // heading keeps one way to add only from COVERS_BELOW books, when the line under the books is off screen.
  const addLink = (shelf) =>
    site.find && !(shelf === 'read' && on('read').length < COVERS_BELOW)
      ? h('button', { type: 'button', class: 'lib-all lib-add-l', 'aria-label': `Add a book to ${SHELF_NAME[shelf]}`, onclick: (e) => addSheet(shelf, e.currentTarget) }, 'Add')
      : null;

  function readingShelf() {
    // Newest start first; books started before L2 (no startedAt) keep the server's order after them.
    const list = on('reading').sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    const shelf = h('ul', { class: 'lib-shelf', role: 'list' });
    for (const b of list) {
      const link = h(
        'a',
        { class: 'lib-shelf-a', href: site.bookHref(b), 'data-book': b.id, style: `view-transition-name: lib-${b.id}` },
        cv(site, b, 132),
        h('span', { class: 'lib-shelf-t' }, shortTitle(b.title)),
      );
      longPress(link, () => openSheet(b, { opener: link }));
      link.addEventListener('keydown', (e) => {
        if (menuKey(e)) {
          e.preventDefault();
          openSheet(b, { opener: link });
        }
      });
      // Finished stays one tap (Atlas, SPEC-LIBRARY §11): a small round ✓ on the cover's bottom right.
      const done = h(
        'button',
        { type: 'button', class: 'lib-done', 'aria-label': `Mark ${b.title} as finished`, onclick: () => act('finished', b) },
        h('span', { class: 'lib-done-c', 'aria-hidden': 'true' }, '✓'),
      );
      shelf.append(h('li', { class: 'lib-shelf-i' }, link, done, more(b)));
    }
    shelf.append(
      h(
        'li',
        { class: 'lib-shelf-i' },
        h(
          'button',
          {
            type: 'button',
            class: 'lib-add',
            onclick: (e) =>
              site.find ? addSheet('reading', e.currentTarget) : site.addBook(async (picked) => {
                try {
                  const res = await site.add(picked, 'reading');
                  const book = res.book;
                  await load();
                  // Undo: a book that was already yours goes back where it was; one this added comes off again.
                  offer(`Started ${shortTitle(book.title)}.`, async () => {
                    if (res.existing) await site.patch(book.id, { shelf: res.was, rating: res.wasRating ?? null });
                    else await site.remove(book.id);
                    await load();
                  });
                } catch {
                  fail('add that book');
                }
              }),
          },
          h('span', { class: 'lib-add-plus', 'aria-hidden': 'true' }, '+'),
          h('span', {}, 'Add a book'),
        ),
        list.length ? null : h('p', { class: 'lib-mut lib-empty-line' }, 'Nothing on the go.'),
      ),
    );
    return section('lib-reading', 'Reading now', shelf);
  }

  // ---- Next up (§3) ---------------------------------------------------------------------------------------------------
  // The hint names the grip by drawing it (M1); swiping is touch only, so a mouse isn't told about it.
  const hintText = () => ['Drag ', GRIP(), ' to reorder.', touchy() ? ' Swipe a book for more.' : ''];
  let nudged = false; // the first row's one nudge, once per page view
  let nextAll = false; // Next up past its first NEXT_CAP rows, once the reader asks
  const hintShown = () => {
    const v = storage.get(HINT_KEY);
    return v !== 'done' && Number(v || 0) < HINT_VISITS;
  };
  const hintDone = () => storage.set(HINT_KEY, 'done');

  function nextRow(b, i, n) {
    const t = shortTitle(b.title);
    const row = h(
      'li',
      {
        class: 'lib-row',
        tabindex: '0',
        'data-book': b.id,
        style: `view-transition-name: lib-${b.id}`,
        'aria-label': `${b.title}${b.authors?.length ? `, ${b.authors[0]}` : ''}, ${i + 1} of ${n}`,
        'aria-roledescription': 'draggable item',
      },
      h('span', { class: 'lib-swipe-l', 'aria-hidden': 'true' }, 'Start reading'),
      h('span', { class: 'lib-swipe-r', 'aria-hidden': 'true' }, 'Remove'),
      h(
        'div',
        { class: 'lib-row-in' },
        h(
          'a',
          { class: 'lib-row-c', href: site.bookHref(b), tabindex: '-1', 'aria-hidden': 'true', draggable: 'false' },
          cv(site, b, 48),
        ),
        h(
          'div',
          { class: 'lib-row-b' },
          h('a', { class: 'lib-row-t', href: site.bookHref(b), draggable: 'false' }, b.title),
          b.authors?.length ? h('p', { class: 'lib-row-by' }, b.authors.join(', ')) : null,
          b.proof ? h('p', { class: 'lib-row-pr' }, b.proof) : null,
        ),
        more(b),
        // The grip (M1): drag starts here at once, on touch too; Space lifts and arrows move, as on the row.
        n > 1 ? h('button', { type: 'button', class: 'lib-grip', 'aria-label': `Move ${b.title}` }, GRIP()) : null,
      ),
    );
    if (lift?.id === b.id) row.classList.add('lib-lifted');
    // Keyboard: Space lifts and drops, arrows move, Home and End, Esc puts it back (§3.2).
    row.addEventListener('keydown', (e) => {
      const grip = e.target.closest?.('.lib-grip');
      if (e.target !== row && !grip) return;
      // From the grip, focus stays on the grip as the row moves.
      const here = `[data-book="${CSS.escape(b.id)}"]${grip ? ' .lib-grip' : ''}`;
      if (menuKey(e)) {
        e.preventDefault();
        return openSheet(b, { opener: row });
      }
      const ids = queue().map((x) => x.id);
      const at = ids.indexOf(b.id);
      if (e.key === ' ') {
        e.preventDefault();
        if (!lift) {
          lift = { id: b.id, before: ids };
          say(`${b.title} lifted, position ${at + 1} of ${ids.length}. Arrows move it, Space drops it, Escape cancels.`);
          focusAfter = here;
          draw();
        } else {
          const before = lift.before;
          lift = null;
          hintDone();
          if (ids.join() !== before.join()) {
            say(`Moved ${b.title} to position ${at + 1}.`);
            offer(`Moved ${t}.`, async () => {
              order = before;
              draw();
              await saveOrder(before, b, ids);
            });
            saveOrder(ids, b, before);
          } else say(`${b.title} dropped.`);
          focusAfter = here;
          draw();
        }
        return;
      }
      if (!lift || lift.id !== b.id) return;
      let to = null;
      if (e.key === 'ArrowUp') to = at - 1;
      if (e.key === 'ArrowDown') to = at + 1;
      if (e.key === 'Home') to = 0;
      if (e.key === 'End') to = ids.length - 1;
      if (e.key === 'Escape') {
        e.preventDefault();
        order = lift.before;
        lift = null;
        say(`${b.title} put back.`);
        focusAfter = here;
        return draw();
      }
      if (to === null) return;
      e.preventDefault();
      to = Math.max(0, Math.min(ids.length - 1, to));
      order = moved(ids, b.id, to);
      say(`${b.title}, position ${to + 1} of ${ids.length}`);
      focusAfter = here;
      draw();
    });
    gestures(row, b);
    return row;
  }

  /** Touch and mouse on a Next up row: long-press then drag to reorder; a horizontal swipe for its two actions. */
  function gestures(row, b) {
    let mode = null; // 'wait' | 'drag' | 'swipe'
    let start = null;
    let last = null;
    let timer = null;
    let pid = null;
    let rows = [];
    let from = 0;
    let to = 0;
    let height = 0;
    let scroller = null;
    const list = () => row.parentElement;
    let drop = null; // the 2 px insertion line while dragging (M1)
    const placeDrop = () => {
      if (!drop) return;
      if (to === from) return (drop.hidden = true);
      // The slot the row will land in: moving down, under rows[to] once it has slid up; moving up, at rows[to]'s top.
      const r = rows[to];
      const y = to > from ? r.offsetTop + r.offsetHeight - height : r.offsetTop;
      drop.hidden = false;
      drop.style.transform = `translateY(${y - 1}px)`;
    };
    const reset = () => {
      clearTimeout(timer);
      timer = null;
      cancelAnimationFrame(scroller);
      drop?.remove();
      drop = null;
      mode = null;
      row.classList.remove('lib-dragging', 'lib-swiping');
      row.style.transform = '';
      row.querySelector('.lib-row-in').style.transform = '';
      for (const r of rows) r.style.transform = '';
      rows = [];
    };
    const beginDrag = () => {
      mode = 'drag';
      rows = [...list().children].filter((r) => r.classList.contains('lib-row'));
      drop = h('li', { class: 'lib-drop', 'aria-hidden': 'true', hidden: true });
      list().append(drop);
      from = rows.indexOf(row);
      to = from;
      height = row.getBoundingClientRect().height;
      row.classList.add('lib-dragging');
      row.style.transform = 'scale(1.02)';
      hintDone();
      try {
        row.setPointerCapture(pid);
      } catch {}
      navigator.vibrate?.(10);
    };
    const edgeScroll = () => {
      if (mode !== 'drag' || !last) return;
      const y = last.y;
      const edge = 64;
      const v = y < edge ? -8 : y > innerHeight - edge ? 8 : 0;
      if (v) {
        scrollBy(0, v);
        start.y -= v;
      }
      scroller = requestAnimationFrame(edgeScroll);
    };
    row.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('.lib-more') || sheet) return;
      pid = e.pointerId;
      start = { x: e.clientX, y: e.clientY, t: performance.now() };
      last = { ...start };
      mode = 'wait';
      // The grip lifts the row at once, on touch as with a mouse: no long-press (M1).
      if (e.target.closest('.lib-grip')) {
        e.preventDefault();
        beginDrag();
        edgeScroll();
        return;
      }
      if (e.pointerType !== 'mouse') timer = setTimeout(() => mode === 'wait' && (beginDrag(), edgeScroll()), LONG_PRESS_MS);
    });
    row.addEventListener('pointermove', (e) => {
      if (!mode || e.pointerId !== pid) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      last = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (mode === 'wait') {
        if (e.pointerType === 'mouse') {
          if (Math.hypot(dx, dy) >= DRAG_START_PX) {
            beginDrag();
            edgeScroll();
          } else return;
        } else if (Math.abs(dx) > SWIPE_START_PX && Math.abs(dx) > Math.abs(dy)) {
          clearTimeout(timer);
          mode = 'swipe';
          row.classList.add('lib-swiping');
          try {
            row.setPointerCapture(pid);
          } catch {}
        } else if (Math.hypot(dx, dy) > 8) {
          // Vertical movement before the long-press: the page scrolls, nothing else (touch-action: pan-y).
          return reset();
        } else return;
      }
      if (mode === 'swipe') {
        row.querySelector('.lib-row-in').style.transform = `translateX(${dx}px)`;
        row.dataset.dir = dx > 0 ? 'start' : 'remove';
        return;
      }
      if (mode === 'drag') {
        e.preventDefault();
        row.style.transform = `translateY(${dy}px) scale(1.02)`;
        const shift = Math.round(dy / height);
        const next = Math.max(0, Math.min(rows.length - 1, from + shift));
        if (next !== to) {
          to = next;
          rows.forEach((r, i) => {
            if (r === row) return;
            const off = from < to ? (i > from && i <= to ? -height : 0) : i < from && i >= to ? height : 0;
            r.style.transform = off ? `translateY(${off}px)` : '';
          });
          placeDrop();
        }
      }
    });
    const end = (e) => {
      if (!mode || (e && e.pointerId !== pid)) return;
      const was = mode;
      const dx = last ? last.x - start.x : 0;
      const dt = last ? Math.max(1, last.t - start.t) : 1;
      const w = row.getBoundingClientRect().width;
      reset();
      if (was === 'drag' || was === 'swipe') row.dataset.justMoved = '1';
      if (was === 'drag') {
        if (to !== from) reorder(b, to);
        else draw();
        return;
      }
      if (was === 'swipe') {
        hintDone();
        const commit = Math.abs(dx) >= w * SWIPE_COMMIT || Math.abs(dx) / dt > FLING;
        if (!commit) return;
        if (dx > 0) act('start', b);
        else act('remove', b);
      }
    };
    row.addEventListener('pointerup', end);
    row.addEventListener('pointercancel', () => {
      reset();
      draw();
    });
    row.addEventListener(
      'click',
      (e) => {
        // A drag or swipe that just ended doesn't also open the book.
        if (row.dataset.justMoved) {
          e.preventDefault();
          delete row.dataset.justMoved;
        }
      },
      true,
    );
    row.addEventListener('dragstart', (e) => e.preventDefault());
    // Once a drag or swipe has begun, the page must not also scroll: a touch scroll would cancel the pointer.
    row.addEventListener(
      'touchmove',
      (e) => {
        if (mode === 'drag' || mode === 'swipe') e.preventDefault();
      },
      { passive: false },
    );
  }

  function nextUp() {
    const list = queue();
    const n = list.length;
    // The first NEXT_CAP rows, then "Show all": a long list no longer makes the page endless (Juno's audit, P0-1).
    // A row lifted by keyboard past the cap opens the rest, so it never moves out of sight.
    const liftedAt = lift ? list.findIndex((b) => b.id === lift.id) : -1;
    if (liftedAt >= NEXT_CAP - 1) nextAll = true;
    const cut = nextAll || n <= NEXT_CAP ? n : NEXT_CAP;
    const ol = h('ol', { class: 'lib-next', role: 'list' }, ...list.slice(0, cut).map((b, i) => nextRow(b, i, n)));
    const all =
      cut < n
        ? h(
            'button',
            {
              type: 'button',
              class: 'lib-text lib-next-all',
              onclick: () => {
                nextAll = true;
                focusAfter = `.lib-next > li:nth-child(${cut + 1}) .lib-grip`;
                draw();
              },
            },
            `Show all ${n}`,
          )
        : null;
    const hint = n > 1 && hintShown() ? h('p', { class: 'lib-hint' }, ...hintText()) : null;
    // With the hint, the first row nudges up and back once, so the list reads as movable (M1; none under reduced motion).
    if (hint && !nudged) {
      nudged = true;
      ol.classList.add('lib-nudge');
    }
    return section('lib-next-h', ['Want to read', addLink('want')], hint, n ? ol : h('p', { class: 'lib-mut' }, 'Books you save land here.'), all);
  }

  // ---- Read (§5) and Didn't finish -----------------------------------------------------------------------------------
  /** One cover on the shelf: the book's page on a tap, the quick sheet on a long-press or "⋯"; stars or Rate under the plank. */
  function shelfBook(b) {
    const link = h(
      'a',
      { class: 'lib-tile-a', href: site.bookHref(b), 'aria-label': tileName(b), 'data-book': b.id, style: `view-transition-name: lib-${b.id}` },
      cv(site, b, 128),
    );
    longPress(link, () => openSheet(b, { opener: link }));
    // A tap opens the quick sheet, as a spine does; a new-tab click still goes to the page.
    link.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openSheet(b, { opener: link });
    });
    link.addEventListener('keydown', (e) => {
      if (menuKey(e)) {
        e.preventDefault();
        openSheet(b, { opener: link });
      }
    });
    const under = b.rating
      ? glyphStars(b.rating)
      : b.shelf !== 'read'
        ? null
        : h(
          'button',
          { type: 'button', class: 'lib-rate', 'aria-label': `Rate ${b.title}`, onclick: (e) => openSheet(b, { focusStars: true, opener: e.currentTarget }) },
          'Rate',
        );
    const fav = b.favourite ? h('span', { class: 'lib-fav', role: 'img', 'aria-label': FAV.one }, HEART()) : null;
    return h('li', { class: 'lib-tile' }, link, more(b), h('span', { class: 'lib-plank', 'aria-hidden': 'true' }), h('div', { class: 'lib-under' }, under, fav));
  }

  /** R3-36 (Juno): a short Read shelf, whichever view, ends with the way to add to it. */
  function fewLine(list) {
    if (shelfQ || !site.find || !list.length || on('read').length >= COVERS_BELOW) return null;
    return h('p', { class: 'lib-line lib-read-add' }, h('button', { type: 'button', class: 'lib-text', onclick: (e) => addSheet('read', e.currentTarget) }, 'Add a book you’ve read'));
  }

  /** The shelf itself (M2): groups of covers on planks, the first `shown` of them, and more as the end comes near. */
  function shelfBody(list) {
    const out = [];
    if (!list.length && (shelfQ || viewNow() === 'covers')) {
      if (shelfQ)
        return [
          h(
            'p',
            { class: 'lib-line lib-shelf-none' },
            `Nothing on your shelf matches “${shelfQ}”. `,
            site.searchHref ? h('a', { href: site.searchHref(shelfQ) }, 'Search all books') : null,
          ),
        ];
      // An empty Read shelf is a text line with one next step, like Reading now and Want to read: one empty-state
      // pattern per page (Juno on #737, replacing R3-73's ghost tile).
      if (site.find)
        return [
          h(
            'p',
            { class: 'lib-mut lib-cr-empty lib-read-none' },
            'Books you finish land here. ',
            h('button', { type: 'button', class: 'lib-text', onclick: (e) => addSheet('read', e.currentTarget) }, 'Add a book you’ve read'),
          ),
        ];
      return [h('p', { class: 'lib-line lib-shelf-none' }, 'Books you finish land here. ')];
    }
    if (viewNow() === 'spines' || !list.length) return [spinesView(list), fewLine(list)].filter(Boolean);
    // Every book has its place from the first draw: the first `shown` are covers and the rest are empty places of
    // the same size, so nothing under the shelf moves when the next 48 land (Vera V15, App builder).
    if (typeof IntersectionObserver !== 'function') shown = list.length;
    let left = shown;
    const places = []; // the empty ones; places[i] stands for book `shown + i`
    for (const g of shelfGroups(list, sort, (b) => site.subjectOf?.(b))) {
      const take = g.books.slice(0, Math.max(0, left));
      left -= take.length;
      const empty = g.books.slice(take.length).map(() => h('li', { class: 'lib-tile lib-tile-ph', 'aria-hidden': 'true' }));
      places.push(...empty);
      const grid = h('ul', { class: 'lib-wall', role: 'list' }, ...take.map(shelfBook), ...empty);
      out.push(
        g.label
          ? h(
              'div',
              { class: 'lib-year' },
              h('h3', { class: 'lib-year-h' }, h('span', {}, g.label), h('span', { class: 'lib-mut' }, countText(g.books.length))),
              grid,
            )
          : grid,
      );
    }
    if (places.length) {
      // No pager and no button: covers come in as the reader nears an empty place. Every place is watched, not only
      // the first, because the page is full height now and a reader can land anywhere on it (End, the scrollbar, Back):
      // the shelf then fills up to the furthest place in reach and 48 more (Juno on #412).
      const from = shown;
      const io = new IntersectionObserver(
        (seen) => {
          let far = -1;
          for (const x of seen) if (x.isIntersecting) far = Math.max(far, places.indexOf(x.target));
          if (far < 0) return;
          io.disconnect();
          shown = from + far + 1 + PAGE;
          fillShelf();
        },
        { rootMargin: '600px 0px' },
      );
      queueMicrotask(() => places.forEach((p) => io.observe(p)));
    }
    const few = fewLine(list);
    if (few) out.push(few);
    return out;
  }
  // The drop lasts under half a second; a redraw inside it (the save coming back) carries it on, never starts it again.
  const takeJustRead = () => (justRead && Date.now() - justRead.at < 600 ? justRead : (justRead = null));
  // ---- Reading now and Want to read as rows of covers ----------------------------------
  // One line of covers each, as many as fit a line at this width (3 on a phone, 4 on a tablet, 6 on a laptop, 8 on a wide screen), then
  // "All n" opens the rest in the same grid. A tap opens the quick sheet, as on Read; the book's page is one tap from
  // there. No plank, no 3D and nothing that settles after the first paint: every cover's box is sized before its image.
  const ROW_COLS = [
    [1280, 8],
    [1024, 6],
    [640, 4],
    [0, 3],
  ];
  const rowCols = () => ROW_COLS.find(([w]) => (globalThis.innerWidth || 0) >= w)[1];
  function rowBook(b) {
    const link = h(
      'a',
      { class: 'lib-cr-a', href: site.bookHref(b), 'data-book': b.id, style: `view-transition-name: lib-${b.id}` },
      cv(site, b, 132),
      h('span', { class: 'lib-cr-t' }, shortTitle(b.title)),
    );
    longPress(link, () => openSheet(b, { opener: link }));
    link.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openSheet(b, { opener: link });
    });
    link.addEventListener('keydown', (e) => {
      if (menuKey(e)) {
        e.preventDefault();
        openSheet(b, { opener: link });
      }
    });
    // Progress, once the reader has given it (the club reading room's progress, row 7): a thin line and the percent.
    const pct = b.shelf === 'reading' && Number.isFinite(b.progress) ? Math.max(0, Math.min(100, Math.round(b.progress))) : null;
    let bar = null;
    if (pct !== null) {
      const fill = h('span', { class: 'lib-pg-f' });
      fill.style.setProperty('--p', String(pct / 100));
      bar = h('span', { class: 'lib-pg' }, h('span', { class: 'lib-pg-t', 'aria-hidden': 'true' }, fill), h('span', { class: 'lib-pg-n' }, `${pct}%`));
    }
    return h('li', { class: 'lib-cr-i' }, link, bar, more(b));
  }
  const surname = (b) => String(b.authors?.[0] || '').trim().split(/\s+/).pop()?.toLowerCase() || '';
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', ignorePunctuation: true });
  /** Want to read as the reader asked to see it: filtered by title or author, in the chosen order. */
  function wantList() {
    let list = queue();
    const q = wantQ.trim().toLowerCase();
    if (q) list = list.filter((b) => `${b.title} ${(b.authors || []).join(' ')}`.toLowerCase().includes(q));
    if (wantPref.sort === 'added') list = [...list].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    if (wantPref.sort === 'title') list = [...list].sort(byTitle);
    if (wantPref.sort === 'author') list = [...list].sort((a, b) => surname(a).localeCompare(surname(b)) || byTitle(a, b));
    return list;
  }
  /** One compact line: a small cover, title and author, and "⋯" for every action (List view out of your order). */
  function compactRow(b) {
    const link = h(
      'a',
      { class: 'lib-cl-a', href: site.bookHref(b), 'data-book': b.id },
      cv(site, b, 48),
      h('span', { class: 'lib-cl-tx' }, h('span', { class: 'lib-cl-t' }, b.title), b.authors?.length ? h('span', { class: 'lib-cl-by' }, b.authors.join(', ')) : null),
    );
    link.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openSheet(b, { opener: link });
    });
    return h('li', { class: 'lib-cl-i' }, link, more(b));
  }
  /** The opened Want to read's books: covers, or a list (that drags to reorder in your order, unfiltered). */
  function wantBodyKids() {
    const list = wantList();
    const all = queue().length;
    // Smart empty states (Nov 29): a filter with no match clears in one tap.
    if (!list.length)
      return [
        h(
          'p',
          { class: 'lib-mut lib-cr-empty' },
          `Nothing on Want to read matches “${wantQ.trim()}”. `,
          h('button', { type: 'button', class: 'lib-text', onclick: () => clearWantQ() }, 'Clear the filter'),
        ),
      ];
    const count = wantQ.trim() ? h('p', { class: 'lib-mut lib-cr-n', role: 'status' }, `${list.length} of ${all}`) : null;
    if (wantPref.view === 'covers') return [count, h('ul', { class: 'lib-cr-l', role: 'list' }, ...list.map(rowBook))];
    if (wantPref.sort === 'order' && !wantQ.trim())
      return [h('ol', { class: 'lib-next lib-cr-next', role: 'list' }, ...list.map((b, i) => nextRow(b, i, list.length)))];
    return [count, h('ul', { class: 'lib-cl', role: 'list' }, ...list.map(compactRow))];
  }
  /** Empties the Want to read filter and puts focus back in it. */
  function clearWantQ() {
    wantQ = '';
    const q = root.querySelector('.lib-cr-q');
    if (q) q.value = '';
    if (wantBody) put(wantBody, ...wantBodyKids());
    q?.focus();
  }
  /** Filter, sort and view for the opened Want to read. */
  function wantTools() {
    const q = h('input', {
      type: 'search',
      class: 'lib-cr-q',
      placeholder: 'Filter by title or author',
      'aria-label': 'Filter Want to read by title or author',
      autocomplete: 'off',
      enterkeyhint: 'search',
      maxlength: '100',
      value: wantQ,
    });
    q.addEventListener('input', () => {
      wantQ = q.value;
      if (wantBody) put(wantBody, ...wantBodyKids());
    });
    q.addEventListener('keydown', (e) => e.key === 'Enter' && e.preventDefault());
    const sort = h(
      'select',
      {
        class: 'lib-cr-sort',
        'aria-label': 'Sort Want to read',
        onchange: (e) => {
          wantPref.sort = e.target.value;
          keepWant();
          focusAfter = '.lib-cr-sort';
          draw();
        },
      },
      ...WANT_SORTS.map(([k, label]) => h('option', { value: k, selected: wantPref.sort === k }, label)),
    );
    const view = (k, label) =>
      h(
        'button',
        {
          type: 'button',
          class: 'lib-cr-v',
          'aria-pressed': String(wantPref.view === k),
          onclick: () => {
            wantPref.view = k;
            keepWant();
            focusAfter = `.lib-cr-v[data-v="${k}"]`;
            draw();
          },
          'data-v': k,
        },
        label,
      );
    return h(
      'div',
      { class: 'lib-cr-tools-b' },
      h('label', { class: 'lib-cr-qw' }, SEARCH(), q),
      h('div', { class: 'lib-cr-opts' }, sort, h('div', { class: 'lib-cr-vs', role: 'group', 'aria-label': 'Show as' }, view('covers', 'Covers'), view('list', 'List'))),
    );
  }
  function coverRow(shelf) {
    const list = shelf === 'reading' ? on('reading').sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)) : queue();
    const n = list.length;
    const id = `lib-cr-${shelf}-h`;
    const cols = rowCols();
    const cut = rowAll[shelf] || n <= cols ? n : cols;
    // Want to read opened in full, with more than a line of books: its own filter, sort and view.
    const managed = shelf === 'want' && rowAll.want && n > cols;
    if (managed) wantBody = h('div', { class: 'lib-cr-b' }, ...wantBodyKids());
    else if (shelf === 'want') wantBody = null;
    const toggle =
      n > cols
        ? h(
            'button',
            {
              type: 'button',
              class: 'lib-all lib-cr-all',
              'aria-expanded': String(rowAll[shelf]),
              onclick: () => {
                rowAll[shelf] = !rowAll[shelf];
                focusAfter = `.lib-cr-${shelf} .lib-cr-all`;
                draw();
              },
            },
            rowAll[shelf] ? 'Show fewer' : `All ${n}`,
          )
        : null;
    const add = site.find
      ? h('button', { type: 'button', class: 'lib-all lib-add-l', 'aria-label': `Add a book to ${SHELF_NAME[shelf]}`, onclick: (e) => addSheet(shelf, e.currentTarget) }, 'Add')
      : null;
    const empty =
      shelf === 'reading'
        ? queue().length
          ? h(
              'p',
              { class: 'lib-mut lib-cr-empty' },
              'Nothing on the go. ',
              h('button', { type: 'button', class: 'lib-text', onclick: () => act('start', queue()[0]) }, `Start ${shortTitle(queue()[0].title)}`),
            )
          : h('p', { class: 'lib-mut lib-cr-empty' }, 'Nothing on the go. ', add ? h('button', { type: 'button', class: 'lib-text', onclick: (e) => addSheet('reading', e.currentTarget) }, 'Add what you’re reading') : null)
        : h(
            'p',
            { class: 'lib-mut lib-cr-empty' },
            'Books you want to read land here. ',
            site.bestHref
              ? h('a', { class: 'lib-text', href: site.bestHref }, 'Find one in Stoa’s best')
              : add
                ? h('button', { type: 'button', class: 'lib-text', onclick: (e) => addSheet('want', e.currentTarget) }, 'Add a book')
                : null,
          );
    const head = h('h2', { class: 'sh lib-h', id }, SHELF_NAME[shelf], n ? h('span', { class: 'lib-count' }, String(n)) : null);
    return h(
      'section',
      { class: `lib-sec lib-cr lib-cr-${shelf}`, 'aria-labelledby': id },
      // An empty Reading now has one next step, its inline "Add what you're reading"; the header Add keeps its room
      // (hidden, not removed) so the heading doesn't move when the first book arrives (Juno on #737).
      h('div', { class: 'lib-h-row' }, head, h('span', { class: 'lib-cr-tools' }, toggle, add && shelf === 'reading' && !n ? hold(add) : add)),
      managed ? wantTools() : null,
      managed ? wantBody : n ? h('ul', { class: 'lib-cr-l', role: 'list' }, ...list.slice(0, cut).map(rowBook)) : empty,
    );
  }
  /** A control kept in the layout but out of sight and out of the tab order. */
  function hold(node) {
    node.classList.add('lib-hold');
    node.setAttribute('aria-hidden', 'true');
    node.tabIndex = -1;
    return node;
  }
  // A width that changes the number of columns redraws the rows, so "All n" always means the line you see.
  let colsNow = rowCols();
  globalThis.addEventListener?.('resize', () => {
    const c = rowCols();
    if (c === colsNow) return;
    colsNow = c;
    if (rows() && data) draw();
  });

  // ---- The yearly reading goal (UX audit Nov 28 row 5) --------------------------------------
  // A card under the search: the goal for this year, one mark per book, one line on what is left. Only the number is kept
  // (setGoal); progress is the Read books finished this year, so marking a book Read fills it in. With no goal yet, a
  // short card offers to set one. A host without setGoal draws nothing.
  const goalYear = () => new Date().getFullYear();
  function goalMarksEl(done, target) {
    const label = `${Math.min(done, target)} of ${target}`;
    if (target > MARKS_MAX) {
      const fill = h('span', { class: 'lib-goal-fill' });
      fill.style.setProperty('--p', String(Math.min(1, done / target)));
      return h('span', { class: 'lib-goal-bar', role: 'img', 'aria-label': label }, fill);
    }
    const row = h('span', { class: 'lib-goal-marks', role: 'img', 'aria-label': label }, ...Array.from({ length: target }, (_, i) => h('span', { class: i < done ? 'on' : null })));
    row.style.setProperty('--n', String(target));
    return row;
  }
  function goalCard() {
    if (!site.setGoal || !data) return null;
    const year = goalYear();
    const goal = goalFor(data.goals, year);
    const done = readIn(books(), year).length;
    const open = (e) => goalSheet(e.currentTarget);
    if (!goal)
      return h(
        'section',
        { class: 'lib-goal lib-goal-none', 'aria-labelledby': 'lib-goal-h' },
        h(
          'div',
          { class: 'lib-goal-tx' },
          h('h2', { class: 'lib-goal-h', id: 'lib-goal-h' }, `${year} reading goal`),
          h('p', { class: 'lib-goal-line' }, done ? `You’ve finished ${done} ${done === 1 ? 'book' : 'books'} this year.` : 'How many books this year?'),
        ),
        h('button', { type: 'button', class: 'lib-goal-set', onclick: open }, 'Set a goal'),
      );
    const status = goalStatus({ target: goal.target, done, year });
    return h(
      'section',
      { class: `lib-goal lib-goal-${status.state}`, 'aria-labelledby': 'lib-goal-h' },
      h(
        'div',
        { class: 'lib-goal-top' },
        h('h2', { class: 'lib-goal-h', id: 'lib-goal-h' }, `${year} reading goal`),
        h('p', { class: 'lib-goal-n' }, h('strong', {}, String(done)), ` of ${goal.target}`),
      ),
      goalMarksEl(done, goal.target),
      h(
        'div',
        { class: 'lib-goal-foot' },
        h('p', { class: 'lib-goal-line' }, status.line),
        h('button', { type: 'button', class: 'lib-text lib-goal-edit', 'aria-label': `Change your ${year} reading goal`, onclick: open }, 'Change'),
      ),
    );
  }
  function goalSheet(opener) {
    closeSheet();
    const year = goalYear();
    const had = goalFor(data?.goals, year);
    const done = readIn(books(), year).length;
    let n = had?.target || Math.max(12, Math.ceil((done + 1) / 12) * 12);
    const num = h('output', { class: 'lib-gs-n', 'aria-live': 'polite' }, String(n));
    const step = (d, label, glyph) => h('button', { type: 'button', class: 'lib-gs-step', 'aria-label': label, onclick: () => setN(n + d) }, glyph);
    const presets = [12, 24, 36, 52].map((v) => h('button', { type: 'button', class: 'lib-gs-p', 'aria-pressed': String(v === n), onclick: () => setN(v) }, String(v)));
    const setN = (v) => {
      n = Math.max(1, Math.min(365, v));
      num.textContent = String(n);
      for (const p of presets) p.setAttribute('aria-pressed', String(Number(p.textContent) === n));
    };
    const status = h('p', { class: 'lib-gs-status', role: 'status', 'aria-live': 'polite' });
    const save = async (target) => {
      status.textContent = '';
      try {
        const res = await site.setGoal(year, target);
        data = { ...data, goals: res?.goals || [] };
        dialog.close();
        say(target ? `Your ${year} goal is ${target} books.` : `Removed your ${year} goal.`);
      } catch {
        status.textContent = 'Couldn’t save that. Try again.';
      }
    };
    const who = site.goalWho?.();
    const dialog = h(
      'dialog',
      { class: 'lib-sheet lib-gs', 'aria-labelledby': 'lib-gs-h' },
      h('span', { class: 'lib-gs-grab', 'aria-hidden': 'true' }),
      h('h2', { class: 'lib-gs-h', id: 'lib-gs-h' }, `Your ${year} reading goal`),
      h('p', { class: 'lib-gs-sub' }, `How many books do you want to finish this year?${done ? ` You’ve finished ${done} so far.` : ''}`),
      h('div', { class: 'lib-gs-pick' }, step(-1, 'One fewer', '−'), num, step(1, 'One more', '+')),
      h('div', { class: 'lib-gs-ps', role: 'group', 'aria-label': 'Common goals' }, ...presets),
      who
        ? h(
            'div',
            { class: 'lib-gs-who' },
            h('p', {}, h('span', { class: 'lib-gs-wl' }, 'Who sees it'), h('span', { class: 'lib-gs-wv' }, `Same as your shelf: ${who}`)),
            site.goalWhoHref ? h('a', { href: site.goalWhoHref }, 'Change') : null,
          )
        : null,
      h('p', { class: 'lib-gs-note' }, `Every book you mark Read with a ${year} date counts, including ones you add later.`),
      status,
      h('button', { type: 'button', class: 'lib-gs-go', onclick: () => save(n) }, had ? 'Save goal' : 'Set goal'),
      had ? h('button', { type: 'button', class: 'lib-text lib-gs-rm', onclick: () => save(null) }, 'Remove goal') : null,
    );
    dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
    dialog.addEventListener('close', () => {
      dialog.remove();
      // Whichever button the redrawn card has: a first goal turns "Set a goal" into "Change", and Remove the other
      // way round (Vera on #735).
      focusAfter = '.lib-goal-edit, .lib-goal-set';
      draw();
      if (!root.querySelector(focusAfter)) opener?.focus?.();
    });
    document.body.append(dialog);
    dialog.showModal();
    num.closest('.lib-gs-pick')?.querySelector('.lib-gs-step:last-child')?.focus();
  }
  /** Spines (SPEC-SHELF §3): the shared shelf, in the sort's groups, each spine opening the quick sheet. */
  function spinesView(list) {
    const groups = shelfGroups(list, sort, (b) => site.subjectOf?.(b));
    const shared = {
      books: list,
      groups: groups.some((g) => g.label) ? groups : null,
      onOpen: (b, spine, settle) => openSheet(b, { opener: spine, onClose: settle }),
      onAdd: site.find ? () => addSheet('read', root.querySelector('.lib-read .sh-add')) : null,
      label: 'Read',
    };
    // SPEC-SHELF-v3 slice 2: a host with SHELF3 on passes its own shelf, which draws in place of today's. It takes
    // the same list, groups and sheet, and the host's cover and spine colour; with none passed, nothing changes.
    if (v3()) {
      return v3()({
        ...shared,
        // Its books turn out of the row, so the sheet keeps the pulled one in sight (slice 3). Today's shelf: unchanged.
        onOpen: (b, spine, settle) => openSheet(b, { opener: spine, onClose: settle, pulled: true }),
        coverOf: (b) => site.coverOf?.(b) ?? null,
        colourOf: (b) => site.colourOf?.(b) ?? null,
        fresh: takeJustRead(),
        // Slice 5: the v3 shelf has its own "Find on my shelf" and year links, in place of the search icon; with no
        // match it offers the site's search for the same words.
        find: true,
        searchHref: site.searchHref ? (q) => site.searchHref(q) : null,
      });
    }
    return spines({
      ...shared,
      toneOf: (b) => site.toneOf?.(b) || null,
      longOk: (b) => !!site.longOk?.(b),
      storage,
    });
  }
  /** Didn't finish keeps a plain wall of the same covers. */
  const wall = (list) => [h('ul', { class: 'lib-wall', role: 'list' }, ...list.map(shelfBook))];
  let shelfEl = null; // the shelf's own box, refilled as the reader types or scrolls, without redrawing the page
  const shelfList = () => {
    const all = on('read');
    const favs = all.filter((b) => b.favourite);
    if (!favs.length) favOnly = false;
    return (favOnly ? favs : all).filter((b) => matchShelf(b, shelfQ));
  };
  const fillShelf = () => shelfEl && put(shelfEl, ...shelfBody(shelfList()));

  function readSection() {
    const all = on('read');
    const favs = all.filter((b) => b.favourite);
    if (!favs.length) favOnly = false;
    const nudge = site.nudge?.(load) || null;
    const seg = (on, label, pick, group) =>
      h(
        'button',
        { type: 'button', role: 'radio', class: 'lib-seg', 'aria-checked': String(on), 'data-group': group, onclick: pick },
        label,
      );
    // Sort: Recent, Year, Subject, Rating (M2), remembered for this reader.
    const sorts = h(
      'div',
      { class: 'lib-segs', role: 'radiogroup', 'aria-label': 'Sort' },
      ...SORTS.map(([k, label]) =>
        seg(sort === k, label, () => {
          if (sort === k) return;
          sort = k;
          storage.set(SORT_KEY, k);
          shown = PAGE;
          focusAfter = `.lib-seg[data-group="sort"][aria-checked="true"]`;
          draw();
        }, 'sort'),
      ),
    );
    // "All" / "Favourites" (§10.3): only once there's a favourite, at the sort line's right.
    const pickFav = (value) => () => {
      if (favOnly === value) return;
      favOnly = value;
      shown = PAGE;
      focusAfter = `.lib-seg[data-group="fav"][aria-checked="true"]`;
      draw();
    };
    const filter = favs.length
      ? h('div', { class: 'lib-segs', role: 'radiogroup', 'aria-label': 'Show' }, seg(!favOnly, 'All', pickFav(false), 'fav'), seg(favOnly, FAV.many, pickFav(true), 'fav'))
      : null;
    // Search your shelf: an icon that opens a field in place; it filters as you type; Esc or ✕ closes it.
    const close = () => {
      shelfSearch = false;
      shelfQ = '';
      shown = PAGE;
      focusAfter = '.lib-shelf-find';
      draw();
    };
    const field = shelfSearch
      ? h('input', {
          type: 'search',
          class: 'lib-shelf-q',
          placeholder: 'Search your shelf',
          'aria-label': 'Search your shelf',
          autocomplete: 'off',
          value: shelfQ,
          oninput: (e) => {
            shelfQ = e.target.value;
            shown = PAGE;
            fillShelf();
          },
          onkeydown: (e) => e.key === 'Escape' && (e.preventDefault(), close()),
        })
      : null;
    if (field) field.value = shelfQ;
    // Shelf v3 draws "Find on my shelf" itself (slice 5); Covers keeps today's search.
    const ownFind = v3() && viewOf() === 'spines';
    const find = ownFind
      ? null
      : shelfSearch
      ? h('div', { class: 'lib-shelf-search' }, field, h('button', { type: 'button', class: 'lib-shelf-x', 'aria-label': 'Close search', onclick: close }, '✕'))
      : all.length >= FIND_FROM // Juno on R3-36: searching a few books is pointless, and a third magnifier too many
        ? h(
            'button',
            {
              type: 'button',
              class: 'lib-shelf-find',
              'aria-label': 'Search your shelf',
              onclick: () => {
                shelfSearch = true;
                focusAfter = '.lib-shelf-q';
                draw();
              },
            },
            SEARCH(),
          )
        : null;
    // Line 3, right-aligned (SPEC-SHELF §2): Spines or Covers, remembered for this reader.
    const pickView = (v) => () => {
      const was = viewOf();
      chosen = v;
      storage.set(VIEW_KEY, v); // kept even when it was already showing, so a short shelf stays as the reader chose
      if (was === v) return;
      shown = PAGE;
      focusAfter = `.lib-seg[data-group="view"][aria-checked="true"]`;
      draw();
    };
    // As a list (SPEC-MY-SHELF §2) there is no Spines or Covers: the toggle is the shelf's own.
    const views = asList
      ? null
      : h(
          'div',
          { class: 'lib-segs lib-views', role: 'radiogroup', 'aria-label': 'View' },
          seg(viewOf() === 'spines', 'Spines', pickView('spines'), 'view'),
          seg(viewOf() === 'covers', 'Covers', pickView('covers'), 'view'),
        );
    // Pinned while the shelf scrolls: line 1 and the sorts. Under 640 px All / Favourites and the view toggle scroll
    // away with the books, so the pinned head stays near 100 px on a phone (Juno, 04:16).
    const top = h(
      'div',
      { class: 'lib-h-row lib-read-top' },
      h('h2', { class: 'sh lib-h', id: 'lib-read-h' }, 'Read', all.length ? h('span', { class: 'lib-count' }, countText(all.length)) : null),
      h('div', { class: 'lib-h-tools' }, find, addLink('read')),
    );
    const head = h(
      'div',
      { class: 'lib-read-head' },
      h('div', { class: 'lib-read-pin' }, top, all.length > 1 ? h('div', { class: 'lib-sorts' }, sorts) : null),
      filter ? h('div', { class: 'lib-filter' }, filter) : null,
      // Line 3: "Rate books you've read" at the left, Spines or Covers at the right; at 320 the link takes its own line
      // above the toggle rather than be cut (Juno, #390). Both only once something is read.
      all.length
        ? h(
            'div',
            { class: 'lib-line3' },
            site.tasteHref ? h('a', { class: 'lib-rate', href: site.tasteHref, 'data-link': true }, 'Rate books you’ve read') : null,
            views,
          )
        : null,
    );
    shelfEl = h('div', { class: 'lib-shelf-books' }, ...shelfBody(shelfList()));
    // The shelf always comes first, right under its controls, and the rating strip 32 px below the last ledge (or below
    // the empty line when nothing is read) (Juno, SPEC-SHELF §7).
    // S1 (Juno's audit): with the lead under the h1, it is the one "Find on my shelf" until the reader taps it; Read's
    // own field then opens, and closes again when it is left empty.
    const lead = hasV3 && !asList && on('read').length >= FIND_FROM;
    const sec = h('section', { class: `lib-sec lib-read${lead && !findOpen ? ' lib-find-shut' : ''}`, 'aria-labelledby': 'lib-read-h' }, head, shelfEl, nudge);
    if (lead)
      sec.addEventListener('focusout', (e) => {
        if (!e.target.matches?.('.s3-find') || e.target.value) return;
        findOpen = false;
        sec.classList.add('lib-find-shut');
      });
    return sec;
  }

  // ---- The foot: For you, then your public page (§10.4, §10.5) ---------------------------------------------------
  function forYouRail() {
    // No picks here: a plain link to the site's own For you, ranked by Stoa, so the way in stays (WS-57).
    if (!picks?.books?.length)
      return site.forYouHref ? h('p', { class: 'lib-line lib-foot' }, h('a', { href: site.forYouHref }, 'For you')) : null;
    if (site.forYouTile) return forYouCards();
    const rail = h('ul', { class: 'lib-shelf lib-rail', role: 'list' });
    for (const b of picks.books.slice(0, 12)) {
      const name = `${b.title}${b.authors?.length ? ` by ${b.authors.join(', ')}` : ''}`;
      const tile = site.openPick
        ? h(
            'button',
            { type: 'button', class: 'lib-rail-a', 'aria-label': name, onclick: () => site.openPick(b) },
            cv(site, b, 96),
          )
        : h('a', { class: 'lib-rail-a', href: site.pickHref(b), 'aria-label': name }, cv(site, b, 96));
      rail.append(h('li', { class: 'lib-shelf-i lib-rail-i' }, tile));
    }
    return h(
      'section',
      { class: 'lib-sec', 'aria-labelledby': 'lib-for-h' },
      h(
        'div',
        { class: 'lib-h-row' },
        h('h2', { class: 'sh lib-h', id: 'lib-for-h' }, 'For you'),
        picks.href ? h('a', { class: 'lib-all', href: picks.href, 'data-link': true }, 'See all') : null,
      ),
      h(
        'p',
        { class: 'lib-fine lib-for-line' },
        ...(picks.basis === 'best'
          ? [
              FOR_YOU_EMPTY[0],
              site.tasteHref ? h('a', { href: `${site.tasteHref}#genres`, 'data-link': true }, FOR_YOU_EMPTY[1]) : FOR_YOU_EMPTY[1],
              FOR_YOU_EMPTY[2],
            ]
          : [FOR_YOU_LINE]),
      ),
      rail,
    );
  }
  // R3-34 (Juno, 23:30 UTC Nov 21): For you as the Home rail, the one card everywhere at its Home size, actions on. A pick
  // already on the shelf is left out, so no book shows twice on the page; one saved or finished here leaves on the next
  // draw. The heading is the rails' own (sec-h), so the site's row arrows find it.
  function forYouCards() {
    const have = books();
    const tiles = picks.books
      .filter((b) => !have.some((x) => samePick(x, b)))
      .slice(0, 12)
      .map((b) => site.forYouTile(b))
      .filter(Boolean);
    if (!tiles.length) return site.forYouHref ? h('p', { class: 'lib-line lib-foot' }, h('a', { href: site.forYouHref }, 'For you')) : null;
    const sec = h(
      'section',
      { class: 'lib-sec lib-fy', 'aria-labelledby': 'lib-for-h' },
      h(
        'div',
        { class: 'sec-h' },
        h('h2', { class: 'sh lib-h', id: 'lib-for-h' }, 'For you'),
        picks.href ? h('a', { href: picks.href, 'data-link': true }, 'See all') : null,
      ),
      h(
        'p',
        { class: 'lib-fine lib-for-line' },
        ...(picks.basis === 'best'
          ? [
              FOR_YOU_EMPTY[0],
              site.tasteHref ? h('a', { href: `${site.tasteHref}#genres`, 'data-link': true }, FOR_YOU_EMPTY[1]) : FOR_YOU_EMPTY[1],
              FOR_YOU_EMPTY[2],
            ]
          : [FOR_YOU_LINE]),
      ),
      // After a card's save or finish, the row keeps the height it had while that pick leaves, so nothing under it moves.
      h('ul', { class: 'rail', style: fyHold ? `min-height:${fyHold}px` : null }, ...tiles),
    );
    fyHold = 0;
    cardsDrawn = sec;
    return sec;
  }
  let cardsDrawn = null;
  let fyHold = 0; // the For you row's height before a change from one of its cards
  const foot = () =>
    site.publicHref
      ? h('p', { class: 'lib-line lib-foot' }, h('a', { href: site.publicHref, 'data-link': true }, 'Your public page'))
      : null;

  // Read's pinned head: all of it from 640 px, its first block under (library.css). Its height pins Find under it.
  const pinHeight = () => {
    const ph = Math.max(root.querySelector('.lib-read-head')?.offsetHeight || 0, root.querySelector('.lib-read-pin')?.offsetHeight || 0);
    root.style.setProperty('--read-pin-h', `${ph}px`);
    return ph;
  };
  const stickyTop = () => parseFloat(getComputedStyle(root).getPropertyValue('--lib-sticky-top')) || 0;
  // R3-44: Find stays in reach while the reader types in it (library.css .s3-tools:focus-within).
  root.addEventListener('focusin', (e) => {
    if (e.target.closest?.('.lib-read .s3-find')) pinHeight();
  });

  // ---- The heading and its "⋯" (§10.1) ------------------------------------------------------------------------------
  function heading() {
    // The page's name (SPEC-MY-SHELF-AND-CLUBS §1): My Shelf, unless the host names it (the app keeps "My books" on a
    // club's own domain, where Juno holds the rename).
    const name = typeof site.shelfName === 'string' && site.shelfName.trim() ? site.shelfName.trim() : 'My Shelf';
    if (!site.importHref && !hasV3) return h('h1', { class: 'lib-h1' }, name);
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'lib-more lib-head-more',
        'aria-label': `More for ${name}`,
        'aria-expanded': String(menuOpen),
        'aria-controls': 'lib-head-menu',
        onclick: () => {
          menuOpen = !menuOpen;
          focusAfter = menuOpen ? '#lib-head-menu a, #lib-head-menu button' : '.lib-head-more';
          draw();
        },
      },
      DOTS(),
    );
    const menu = menuOpen
      ? h(
          'ul',
          {
            id: 'lib-head-menu',
            class: 'lib-menu',
            role: 'list',
            onkeydown: (e) => {
              if (e.key !== 'Escape') return;
              menuOpen = false;
              focusAfter = '.lib-head-more';
              draw();
            },
          },
          hasV3
            ? h(
                'li',
                {},
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'lib-menu-b',
                    onclick: () => {
                      asList = !asList;
                      storage.set(MODE_KEY, asList ? 'list' : 'shelf');
                      // and on the account, so every device draws it the same way; the page doesn't wait on it.
                      Promise.resolve(site.saveMode?.(asList ? 'list' : 'shelf')).catch(() => {});
                      menuOpen = false;
                      shown = PAGE;
                      focusAfter = '.lib-head-more';
                      draw();
                      say(asList ? 'Showing My Shelf as a list.' : 'Showing My Shelf as a shelf.');
                    },
                  },
                  asList ? 'Show as a shelf' : 'Show as a list',
                ),
              )
            : null,
          site.importHref ? h('li', {}, h('a', { href: site.importHref, 'data-link': true }, 'Import from Goodreads')) : null,
        )
      : null;
    return h('div', { class: 'lib-head' }, h('h1', { class: 'lib-h1' }, name), toggle, menu);
  }

  // R3-44 (Juno): on a big shelf, Find is one tap from the first screen. Under the h1, a button drawn as a field ("Find
  // on my shelf", so it never reads as a second search of all Stoa) takes the reader to Read's Find field and focuses
  // it; on a phone the field stays pinned under Read's head while it has focus.
  function findLead() {
    if (!hasV3 || asList || on('read').length < FIND_FROM) return null;
    return h(
      'button',
      {
        type: 'button',
        class: 'lib-find-lead',
        onclick: () => {
          const f = root.querySelector('.lib-read .s3-find');
          if (!f) return;
          findOpen = true;
          f.closest('.lib-read')?.classList.remove('lib-find-shut');
          // Just under Read's pinned head, so the field is never under it.
          const top = f.getBoundingClientRect().top + globalThis.scrollY - stickyTop() - pinHeight() - 8;
          globalThis.scrollTo({ top: Math.max(0, top), behavior: reduced() ? 'auto' : 'smooth' });
          f.focus({ preventScroll: true });
        },
      },
      SEARCH(),
      h('span', {}, 'Find on my shelf'),
    );
  }
  function dnfSection() {
    const list = on('dnf');
    if (!list.length) return null;
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'lib-dnf',
        'aria-expanded': String(dnfOpen),
        onclick: () => {
          dnfOpen = !dnfOpen;
          focusAfter = '.lib-dnf';
          draw();
        },
      },
      'Didn’t finish',
      h('span', { class: 'lib-count' }, countText(list.length)),
      h('span', { class: 'lib-chev', 'aria-hidden': 'true' }),
    );
    // R3-35: Read's own head, a serif h2 with the count inline, then the caret; still closed until opened.
    return h(
      'section',
      { class: 'lib-sec lib-dnf-sec', 'aria-labelledby': 'lib-dnf-h' },
      h('h2', { class: 'sh lib-h', id: 'lib-dnf-h' }, toggle),
      dnfOpen ? h('div', {}, ...wall(list)) : null,
    );
  }

  // ---- Drawing ----------------------------------------------------------------------------------------------------
  function section(id, title, ...kids) {
    const [text, extra] = Array.isArray(title) ? title : [title, null];
    const head = h('h2', { class: 'sh lib-h', id }, text);
    return h(
      'section',
      { class: 'lib-sec', 'aria-labelledby': id },
      extra ? h('div', { class: 'lib-h-row' }, head, extra) : head,
      ...kids.filter(Boolean),
    );
  }
  function draw() {
    if (!data) return;
    const y0 = globalThis.scrollY || 0;
    const focusedBook = document.activeElement?.closest?.('[data-book]')?.dataset.book;
    put(
      root,
      heading(),
      site.clubsRow?.() || null,
      findLead(),
      // A one-time line from the host, such as "Your shelf is now public" (app #699), drawn in the same frame as the
      // shelves so nothing on screen moves when it comes (Vera on #707).
      site.notice?.() ?? null,
      problem
        ? h(
            'p',
            { class: 'lib-problem', role: 'alert' },
            problem.text,
            problem.retry
              ? [
                  ' ',
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'lib-text',
                      onclick: () => {
                        const r = problem.retry;
                        problem = null;
                        r();
                      },
                    },
                    'Try again',
                  ),
                ]
              : [],
          )
        : null,
      // The goal and Year in review side by side on a wide screen, one over the other on a phone (UX audit Dec 9).
      h(
        'div',
        { class: 'lib-cards' },
        goalCard(),
        // Year in review (Nov 29): December 1 to January 15, under the goal; the member's own, shared only as an image they send.
        data ? yearCard({ books: books(), goals: data.goals, subjectOf: (b) => site.subjectOf?.(b) || null, closeOthers: closeSheet }) : null,
      ),
      ...(rows() ? [coverRow('reading'), coverRow('want')] : [readingShelf(), nextUp()]),
      readSection(),
      dnfSection(),
      forYouRail(),
      foot(),
      live,
      bar,
    );
    // A redraw starts the Spines shelf again from its first batch. Draw it back down past the reader before the next
    // paint, or everything under the shelf jumps up and then back as the batches return (For you arriving after the
    // books did this on Back: Vera on #415).
    // The reader's offset is read before the redraw: a short first batch can clamp the scroll before the rest is back.
    shelfEl?.firstElementChild?.drawTo?.(Math.max(y0, toPlace ?? 0) + globalThis.innerHeight + 1500);
    if (globalThis.scrollY !== y0) globalThis.scrollTo?.(0, y0);
    const target = focusAfter || (focusedBook ? `[data-book="${CSS.escape(focusedBook)}"]` : null);
    focusAfter = null;
    if (target && !sheet) root.querySelector(target)?.focus({ preventScroll: true });
    if (cardsDrawn && root.contains(cardsDrawn)) site.railDrawn?.(cardsDrawn);
    cardsDrawn = null;
  }

  // Count this visit towards the hint's three (§3.3).
  const seen = storage.get(HINT_KEY);
  if (seen !== 'done') storage.set(HINT_KEY, String(Number(seen || 0) + 1));
  root.append(h('p', { class: 'lib-mut' }, 'Opening your shelf…'));
  load();
  // A book saved or finished from a For you card: load the shelf again, so it moves to Next up or Read (R3-34).
  site.changed?.(() => {
    fyHold = root.querySelector('.lib-fy .rail')?.getBoundingClientRect().height || 0;
    return load();
  });
  // For you is extra: if it can't be had, the page is the same without it.
  Promise.resolve(site.forYou?.())
    .then((p) => {
      picks = p || null;
      if (picks?.books?.length) draw();
    })
    .catch(() => {})
    .then(pageBack);
  return root;
}
