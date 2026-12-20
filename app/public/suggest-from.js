// Where a club suggestion comes from (owner, 20:04 UTC Nov 24: suggesting was cut off from My Shelf and discovery; Juno's
// spec 20:08 UTC Nov 24). The suggest page offers, in order:
//   1. From your shelf: your own Next up, then Reading now, then Read, at most 12 covers, skipping books already on this
//      club's shelf. A tap chooses the book; the chosen cover takes a 2px accent ring and a check, never a fill.
//   2. One search: Stoa's own catalog first ("On Stoa", the one row: cover, title, author, proof), then Open Library under
//      a quiet "Not on Stoa yet" heading, the same row with a typeset cover when it has none.
// Your shelf is read from your own account only (GET /api/me/books) and nothing from it reaches the club until you press
// Suggest it: then only the book's title, authors, year, ISBN and cover go, as any suggestion does. Never a rating, a
// note or which of your shelves it was on.

import { h, api, authorList } from './ui.js';
import { cover, curly } from './cover.js';

/** At most this many covers in "From your shelf" (Juno). */
export const SHELF_MAX = 12;
/** "On Stoa" rows before Open Library's. */
export const STOA_MAX = 5;
/** Open Library rows under "Not on Stoa yet" (a long tail of loose matches otherwise). */
export const OPEN_MAX = 6;

/**
 * Open Library titles that are about a book, not the book, left out of "Not on Stoa yet" (Juno and Vera, #721):
 * titles that start with one of NOT_THE_BOOK, and titles that carry one of ABOUT_A_BOOK anywhere. Case-insensitive.
 */
export const NOT_THE_BOOK = [
  'study guide',
  'workbook for',
  'workbook on',
  'review of',
  'analysis of',
  'a macat analysis',
  'sparknotes',
  'key takeaways',
  'book summary',
  'resumen',
];
export const ABOUT_A_BOOK = [
  // "Summary of X", "Summary : X", "Summary - X", but not "Summary Judgments" (Vera, #712).
  /^summary\s*([:|–—&-]|(of|and|by)\b)/,
  /\bsummary (of|and analysis)\b/,
  /\bin \d+ minutes\b/,
  /\b(companion|coaching) workbook\b/,
  /\bworkbook\s*:/,
  /\b(journal|tracker) (for|to)\b/,
  /\btracker of\b/,
  /\b(habits?|reading) (daily )?(journal|tracker)\b/,
  // A tail after the real title: "X: Summary", "X (Summary)", "X | Workbook", "X – Summary".
  /[:(|–—-]\s*(summary|workbook)\b/,
];
/** Whether an Open Library title is one of those. */
export const notTheBook = (t = '') => {
  const s = String(t).trim().toLowerCase().replace(/\s+/g, ' ');
  return NOT_THE_BOOK.some((p) => s.startsWith(p)) || ABOUT_A_BOOK.some((r) => r.test(s));
};

const SHELF_ORDER = { want: 0, reading: 1, read: 2 };

/** The title a club shelf is matched on: lower case, curly marks straightened, spaces collapsed. */
export const titleKey = (t = '') =>
  String(t).toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

/**
 * Your books for the rail: Next up first (in your order), then Reading now, then Read (newest first, as the route sends
 * them), without the ones this club already has up for the next pick, and at most SHELF_MAX.
 */
export function shelfChoices(books = [], onClubShelf = new Set()) {
  return books
    .filter((b) => b && b.title && b.shelf in SHELF_ORDER && !onClubShelf.has(titleKey(b.title)))
    .map((b, i) => ({ b, i }))
    .sort((x, y) => SHELF_ORDER[x.b.shelf] - SHELF_ORDER[y.b.shelf] || x.i - y.i)
    .slice(0, SHELF_MAX)
    .map(({ b }) => b);
}

const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
/** The chosen cover's check: a white glyph in the accent dot (an <svg> needs its own namespace, so it's markup). */
function sfCheck() {
  const s = h('span', { class: 'sf-check', 'aria-hidden': 'true' });
  s.innerHTML = CHECK;
  return s;
}

/** One of your books as the club route takes it: the book's own details only. */
export const fromShelf = (b) => ({
  title: b.title,
  authors: b.authors || [],
  year: b.year ?? undefined,
  isbn: b.isbn || undefined,
  coverUrl: b.coverUrl || undefined,
  openLibraryKey: b.openLibraryKey || undefined,
  // Drawn with your own cover path while it's chosen; never sent (cleanBook takes coverUrl).
  cover: b.cover || undefined,
});

/** A Stoa search row as the club route takes it: a Stoa pick by its id, any other catalog book by its details. */
export const fromStoa = (r) =>
  r.shelf
    ? { pickId: r.id, title: r.title, authors: r.authors, year: r.year ?? undefined, coverUrl: r.coverUrl }
    : { title: r.title, authors: r.authors, year: r.year ?? undefined, coverUrl: r.coverUrl };

/**
 * "From your shelf": a section with a cover rail, or null when there's nothing to offer (signed out of your own shelf,
 * an empty shelf, or every book already on the club's shelf). `onChoose(book)` gets fromShelf's book.
 */
export async function yourShelfRail(onChoose, onClubShelf = new Set(), load = () => api('GET', '/api/me/books')) {
  let books;
  try {
    ({ books = [] } = await load());
  } catch {
    return null; // the page still has search
  }
  const list = shelfChoices(books, onClubShelf);
  if (!list.length) return null;
  const rail = h('ul', { class: 'cover-scroll sf-rail' });
  const mark = (on) => {
    for (const b of rail.querySelectorAll('.sf-card')) b.setAttribute('aria-pressed', String(b === on));
  };
  for (const b of list) {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'cover-card plain sf-card',
        'aria-pressed': 'false',
        'aria-label': `${b.title}${b.authors?.length ? ` by ${authorList(b.authors, ' and ')}` : ''}`,
        onclick: () => {
          mark(button);
          onChoose(fromShelf(b));
        },
      },
      h(
        'span',
        { class: 'cover-card-art' },
        cover(b, 'M'),
        // The chosen cover's check (Juno): drawn always, shown by [aria-pressed="true"].
        sfCheck(),
      ),
      h('strong', {}, curly(b.title)),
      b.authors?.length ? h('span', { class: 'muted' }, authorList(b.authors, ' and ')) : null,
    );
    rail.append(h('li', {}, button));
  }
  const section = h(
    'section',
    { class: 'first-picks sf-shelf', 'aria-labelledby': 'sf-shelf-h' },
    h('h2', { id: 'sf-shelf-h' }, 'From your shelf'),
    rail,
  );
  // Choosing anything else (search, Stoa's picks, by hand) clears the ring here.
  section.clear = () => mark(null);
  return section;
}

let index;
/** Stoa's search index (the site's, vendored in public/search/), loaded once on the first search. */
const loadStoa = () =>
  (index ??= Promise.all([import('./discover-search.js'), import('./search/search-order.js')]).then(async ([ds, order]) => ({
    ds,
    order,
    data: await ds.loadIndex(),
  }))).catch((e) => {
    index = null;
    throw e;
  });

/** Up to `max` Stoa books for these words, best first, as rows (discover-search.js asRow). */
export async function stoaFind(q, max = STOA_MAX, load = loadStoa) {
  const { ds, order, data } = await load();
  const found = order.orderedSearch(data.core, data.ix, q);
  const byId = new Map(data.books.map((b) => [b.i, b]));
  const rows = [];
  for (const f of found) {
    const b = byId.get(f.i ?? f.id) || f;
    if (!b?.title) continue;
    rows.push(ds.asRow(b, data.core));
    if (rows.length >= max) break;
  }
  return rows;
}

/** One Stoa book by its id, as a row (cover included), or null: Stoa's book of the month carries no cover of its own. */
export async function stoaBook(id, load = loadStoa) {
  if (!id) return null;
  const { ds, data } = await load();
  const b = data.books.find((x) => x.id === id);
  return b ? ds.asRow(b, data.core) : null;
}

/** One result row (the one book row: cover, title, author and year, and the proof line when Stoa has one). */
export function resultRow(r, onChoose, { onShelf = false, typeset = false } = {}) {
  const by = [authorList(r.authors || [], ' and '), r.year].filter(Boolean).join(', ');
  return h(
    'li',
    { class: 'sf-row' },
    h(
      'button',
      {
        type: 'button',
        class: 'result sf-result',
        disabled: onShelf || null,
        onclick: () => onChoose(r),
      },
      cover(typeset ? { title: r.title, authors: r.authors } : r, 'S'),
      h(
        'span',
        { class: 'sf-text' },
        h('strong', {}, curly(r.title)),
        by ? h('span', { class: 'muted' }, by) : null,
        r.standing ? h('span', { class: 'sf-proof' }, curly(r.standing)) : null,
        onShelf ? h('span', { class: 'muted small' }, 'Already on the shelf') : null,
      ),
    ),
  );
}

/** Both kinds of results for a search: "On Stoa", then "Not on Stoa yet" with Open Library's, without repeats. */
export function drawResults(results, { stoa = [], open = [], onClubShelf = new Set(), onChoose }) {
  const seen = new Set(stoa.map((r) => titleKey(r.title)));
  const rest = open.filter((r) => !seen.has(titleKey(r.title)) && !notTheBook(r.title)).slice(0, OPEN_MAX);
  const parts = [];
  if (stoa.length)
    parts.push(
      h('li', { class: 'sf-group' }, h('h3', { class: 'sf-group-h' }, 'On Stoa')),
      ...stoa.map((r) => resultRow(r, () => onChoose(fromStoa(r)), { onShelf: onClubShelf.has(titleKey(r.title)) })),
    );
  if (rest.length)
    parts.push(
      h('li', { class: 'sf-group' }, h('h3', { class: 'sf-group-h sf-quiet' }, 'Not on Stoa yet')),
      ...rest.map((r) =>
        resultRow(r, () => onChoose(r), { onShelf: onClubShelf.has(titleKey(r.title)), typeset: !r.cover && !r.coverUrl }),
      ),
    );
  if (!parts.length) parts.push(h('li', { class: 'muted' }, 'No matches. Try other words, or add it by hand below.'));
  results.replaceChildren(...parts);
}

/** A route's answer as club-suggest.js reads it: { ok, status, body }, never a throw. */
async function asked(method, path, body) {
  try {
    return { ok: true, status: 200, body: (await api(method, path, body)) || {} };
  } catch (e) {
    return { ok: false, status: e.status || 0, body: { error: e.message } };
  }
}

/**
 * My Shelf's "Suggest to {Club}" (library/club-suggest.js; Juno, Nov 24), on the routes .com's book page uses. Only for a
 * reader in a club: the list comes back empty otherwise, and the sheet draws no row.
 */
export function appClubSuggest(me) {
  let clubs = null;
  return {
    list: () =>
      (clubs ??= me?.club
        ? api('GET', '/api/me/clubs-reading')
            .then((r) => r.clubs || [])
            .catch(() => [])
        : Promise.resolve([])),
    where: async (book) => {
      const r = await asked('GET', `/api/me/suggest/where?title=${encodeURIComponent(book.title)}`);
      return new Set(r.ok && Array.isArray(r.body.memberIds) ? r.body.memberIds : []);
    },
    send: (book, c) =>
      asked('POST', '/api/me/suggest', {
        memberId: c.memberId,
        book: {
          title: book.title,
          authors: book.authors,
          isbn: book.isbn,
          coverUrl: book.coverUrl,
          openLibraryKey: book.openLibraryKey,
        },
      }),
    undo: (c, bookId) => asked('DELETE', `/api/me/suggest/${encodeURIComponent(bookId)}`, { memberId: c.memberId }),
  };
}
