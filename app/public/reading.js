// Your own books, with or without a club: what to read next (in your order), what you're reading,
// and a log of what you've read with a rating and what you thought. A public page at /@your-handle by
// default, or one only your clubs see. One yearly reading goal (goal-math.js), shown with the page; no streaks.

import { myShelf, shelfPath } from './shelf-name.js';
import { h, api, clearSoon, form, field, avatar, oneTitle, authorList } from './ui.js';
import { BASE } from './base.js';
import { audit4Held } from './door-hold.js';
import { cover, coverSrc as coverAddress, byline, amazonLinkFor } from './cover.js';
import { myLaurels, starInput } from './talk.js';
import { openSheet } from './mobile.js';
import { openPick } from './discover.js';
import { readIt } from './read-it.js';
import { safePath } from './safe-path.js';
import { hostPlace, library, placeOnBack } from './library/library.js';
import { coverBox, coverSrc, toneClass } from './discover/cover-box.js';
import { openAddOnce } from './open-add.js';
import { goalFor, readIn, MARKS_MAX } from './goal-math.js';

const SHELF_NAME = { want: 'Want to read', reading: 'Reading now', read: 'Read', dnf: 'Did not finish' };
const SHELF_ORDER = ['want', 'reading', 'read', 'dnf'];
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayLabel = (day, opts = { month: 'long', day: 'numeric' }) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, opts);

/** Text with blank lines between paragraphs, as paragraphs. */
export function paragraphs(text = '', cls = 'note') {
  return String(text)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => h('p', { class: cls }, p));
}

// ---- Adding a book ------------------------------------------------------------------------------

/** Open Library search that hands back the book someone taps. */
export function bookSearch(onPick) {
  const results = h('ul', { class: 'search-results', 'aria-live': 'polite' });
  let timer;
  const input = h('input', {
    type: 'search',
    placeholder: 'Title, author or ISBN',
    'aria-label': 'Find a book to add',
    enterkeyhint: 'search',
    autocomplete: 'off',
    oninput: (e) => {
      clearTimeout(timer);
      const q = e.target.value.trim();
      if (q.length < 2) return results.replaceChildren();
      timer = setTimeout(async () => {
        results.replaceChildren(h('li', { class: 'muted' }, 'Searching Open Library…'));
        try {
          const data = await api('GET', `/api/books/search?q=${encodeURIComponent(q)}`);
          results.replaceChildren(
            ...(data.results.length
              ? data.results.map((r) =>
                  h(
                    'li',
                    {},
                    h(
                      'button',
                      { type: 'button', class: 'result', onclick: () => onPick(r, reset) },
                      cover(r, 'S'),
                      h('span', {}, h('strong', {}, r.title), h('span', { class: 'muted' }, byline(r))),
                    ),
                  ),
                )
              : [h('li', { class: 'muted' }, 'No matches. Try other words, or add it by hand.')]),
          );
        } catch (err) {
          results.replaceChildren(h('li', { class: 'error' }, err.message));
        }
      }, 300);
    },
  });
  const reset = () => {
    input.value = '';
    results.replaceChildren();
  };
  const byHand = h(
    'details',
    { class: 'manual' },
    h('summary', {}, 'Add it by hand'),
    byHandForm((book) =>
      onPick(book, () => {
        byHand.open = false;
        byHand.querySelector('form').reset();
      }),
    ),
  );
  // The results sit in the field's box, so My books can lay them over the page instead of pushing it down.
  const box = h('div', { class: 'add-book-field' }, input, results);
  // Esc closes the results and keeps you in the field; a tap anywhere else closes them (Juno, #224). The
  // listener goes once this search is off the page, since My books draws a new one on every change.
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && results.childElementCount) {
      e.preventDefault();
      results.replaceChildren();
      input.focus();
    }
  });
  const outside = (e) => {
    if (!box.isConnected) return document.removeEventListener('pointerdown', outside, true);
    if (results.childElementCount && !box.contains(e.target)) results.replaceChildren();
  };
  document.addEventListener('pointerdown', outside, true);
  return h('div', { class: 'add-book' }, box, byHand);
}

/** A book the search can't find: its title and author, handed on as a picked book. */
export function byHandForm(onPick) {
  return form(
    {},
    [
      field('Title', h('input', { name: 'title', required: true, maxlength: 200 })),
      field('Author', h('input', { name: 'author', maxlength: 100 })),
      h('button', { type: 'submit', class: 'secondary' }, 'Next'),
    ],
    async ({ title, author }) => {
      if (!title?.trim()) throw new Error('Give it a title first.');
      onPick({ title: title.trim(), authors: author?.trim() ? [author.trim()] : [] });
    },
  );
}

/** Asks where a picked book goes, then adds it. */
export function placeSheet(book, done) {
  const choice = (shelf, title, detail) =>
    h(
      'li',
      {},
      h(
        'button',
        {
          type: 'button',
          class: 'sheet-choice plain',
          onclick: async (e) => {
            const sheet = e.currentTarget.closest('dialog');
            e.currentTarget.disabled = true;
            try {
              const { book: added } = await api('POST', '/api/me/books', {
                ...book,
                shelf,
                ...(shelf === 'read' ? { finishedOn: todayLocal() } : {}),
              });
              sheet.close();
              done(added);
            } catch (err) {
              e.currentTarget.disabled = false;
              e.currentTarget.after(h('p', { class: 'form-status error', role: 'status' }, err.message));
            }
          },
        },
        h('span', { class: 'choice-text' }, h('strong', {}, title), h('span', {}, detail)),
      ),
    );
  openSheet(
    `Add to ${myShelf()}`,
    h(
      'div',
      { class: 'picked' },
      cover(book, 'S'),
      h('div', {}, h('p', {}, h('strong', {}, book.title)), byline(book) ? h('p', { class: 'muted' }, byline(book)) : null),
    ),
    h(
      'ul',
      { class: 'sheet-list' },
      choice('want', 'Want to read', 'At the end of your list of what to read next'),
      choice('reading', 'Reading now', 'On your desk until you finish it'),
      choice('read', 'Already read', 'Into your log, dated today. Then say what you thought.'),
    ),
  );
}

// ---- Your books ---------------------------------------------------------------------------------

export function entryRow(book, extra = []) {
  return h(
    'li',
    { class: 'book my-book' },
    h(
      'a',
      { href: `${shelfPath()}/${book.id}`, 'data-link': true, class: 'my-book-cover', tabindex: '-1', 'aria-hidden': 'true' },
      cover(book, 'S'),
    ),
    h(
      'div',
      { class: 'book-body' },
      h('h3', {}, h('a', { href: `${shelfPath()}/${book.id}`, 'data-link': true }, book.title)),
      byline(book) ? h('p', { class: 'muted' }, byline(book)) : null,
      ...extra,
    ),
  );
}

function logEntry(book, { link = true, mine = null, more = null } = {}) {
  const title = link ? h('a', { href: `${shelfPath()}/${book.id}`, 'data-link': true }, book.title) : book.title;
  return h(
    'li',
    { class: 'log-entry' },
    h(
      'div',
      { class: 'log-head' },
      cover(book, 'S'),
      h(
        'div',
        { class: 'book-body' },
        book.finishedOn
          ? h('p', { class: 'log-date' }, h('time', { datetime: book.finishedOn }, dayLabel(book.finishedOn)))
          : null,
        h('h3', {}, title),
        byline(book) ? h('p', { class: 'muted' }, byline(book)) : null,
        // Your own list: your stars in ink, or "Rate it" (WS-36). Anyone else's view never has a rating.
        mine ? readIt(book, mine, { compact: true }) : book.rating ? myLaurels(book.rating) : null,
        book.favourite ? h('p', { class: 'next-tag fav-tag' }, 'Favorite') : null,
      ),
      more ? more(book) : null,
    ),
    book.note ? h('div', { class: link ? 'log-note log-note-short' : 'log-note' }, paragraphs(book.note)) : null,
  );
}

/** The log, newest first, under a heading for each year. */
function readLog(books, opts) {
  const years = new Map();
  for (const b of books) {
    const y = (b.finishedOn || '').slice(0, 4) || 'Some time ago';
    if (!years.has(y)) years.set(y, []);
    years.get(y).push(b);
  }
  return [...years].map(([year, list]) =>
    h(
      'section',
      { class: 'log-year' },
      h('h3', { class: 'log-year-head' }, year),
      h(
        'ol',
        { class: 'log' },
        list.map((b) => (opts.row ? opts.row(b) : logEntry(b, opts))),
      ),
    ),
  );
}

// ---- My books (SPEC-LIBRARY, L3): the shared module in public/library/, with the app's side of it ---------------

/** A delete that still goes out as the page closes (pagehide): same-origin, the same as api() sends. */
const leaveDelete = (id) => {
  clearSoon();
  return fetch(`/api/me/books/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => {});
};

/**
 * For you as the foot rail's books: the engine's own order for you (src/foryou.js, personalOrder and your dials, no
 * model). Off, or nothing to show yet, and the rail simply isn't there.
 */
async function forYouPicks(config) {
  if (!config.forYou) return null;
  const { picks, basis } = await api('GET', '/api/me/for-you');
  // basis 'best' (M4): nothing to go on yet, so Stoa's shared order, and the shared page says so.
  return picks?.length ? { books: picks, href: '/for-you', ...(basis ? { basis } : {}) } : null;
}

/** A search or Best of row as the book the list takes: title, authors as a list, year, and the catalog cover. */
export const asBook = (r) => {
  const src = coverSrc(r.cover || '');
  const authors = Array.isArray(r.authors)
    ? r.authors
    : String(r.authors || r.by || '')
        .split(/,\s*/)
        .filter(Boolean);
  return {
    title: r.title,
    authors,
    ...(r.year ? { year: r.year } : {}),
    ...(src ? { coverUrl: src.replace(/\?default=false$/, '') } : {}),
  };
};

const keyOf = (title, first) => `${String(title || '').toLowerCase()}\n${String(first || '').toLowerCase()}`;
/**
 * Read as a shelf (M2) and its Spines: each saved book's Stoa subject and tone from the app's copy of the index, matched by title and first
 * author. Fetched only when there are read books to sort, and a failure leaves every book under "Other".
 */
async function subjectsFor(books) {
  const out = new Map();
  if (!books?.some((b) => b.shelf === 'read')) return out;
  // Speed (goal 6): matching against the index means fetching and indexing all of it, about 4 s on a mid-range phone
  // before the shelf could draw (5 s on a return visit). This browser keeps what it matched, by the reader's own book
  // ids. When every book here is in it, the shelf draws from it at once; once a day the match runs again when the page
  // is idle, for the next visit. A book added since, or no keep at all, waits for the match as before.
  const kept = keptSubjects();
  if (kept && books.every((b) => b.id in kept.books)) {
    for (const b of books) if (kept.books[b.id]) out.set(b.id, kept.books[b.id]);
    if (Date.now() - kept.at > SUBJECTS_FOR) {
      const idle = globalThis.requestIdleCallback || ((f) => setTimeout(f, 2000));
      idle(
        () =>
          matchSubjects(books).then(
            (fresh) => keepSubjects(fresh, books),
            () => {},
          ),
        { timeout: 10000 },
      );
    }
    return out;
  }
  const fresh = await matchSubjects(books);
  keepSubjects(fresh, books);
  return fresh;
}

const SUBJECTS_KEY = 'stoa:shelf-subjects';
const SUBJECTS_FOR = 864e5;
/** { at, books: { [book id]: { label, subjects, catalog } | 0 } }: ids and Stoa's own labels, never titles. */
function keptSubjects() {
  try {
    const kept = JSON.parse(localStorage.getItem(SUBJECTS_KEY) || 'null');
    return kept && Number.isFinite(kept.at) && kept.books && typeof kept.books === 'object' ? kept : null;
  } catch {
    return null;
  }
}
/** 0 marks a book the index doesn't have, so it isn't matched again on every visit. */
function keepSubjects(map, books) {
  try {
    const kept = { at: Date.now(), books: Object.fromEntries(books.map((b) => [b.id, map.get(b.id) || 0])) };
    localStorage.setItem(SUBJECTS_KEY, JSON.stringify(kept));
  } catch {}
}

async function matchSubjects(books) {
  const out = new Map();
  const { loadIndex } = await import('./discover-search.js');
  const { books: all } = await loadIndex();
  const row = new Map(all.map((b) => [keyOf(b.title, String(b.authors || '').split(/,\s*/)[0]), b]));
  for (const b of books) {
    const r = row.get(keyOf(b.title, (Array.isArray(b.authors) ? b.authors : [b.authors])[0]));
    // `catalog`: Stoa's own id for the book, which its stored spine colour is kept under (shelf v3).
    if (r) out.set(b.id, { label: r.labels?.[0] || null, subjects: r.subjects || [], catalog: r.id || null });
  }
  return out;
}

/**
 * The new shelf (SPEC-SHELF-v3) draws Read only while SHELF3 is on: for everyone when the server says so
 * (`config.shelf3`), or in one browser that has opted in for QA (`stoa:shelf3` set to 1 in its own storage). Off, My
 * books is today's shelf, untouched.
 */
/** The spine colour to draw from a stored entry `{ c, src, k, p?, a? }`, or null for the book's own pigment. */
export const storedColour = (entry) => (entry?.c && !entry.p ? entry.c : null);

export function shelf3On(config = {}, store = globalThis.localStorage) {
  if (config.shelf3) return true;
  try {
    return store?.getItem('stoa:shelf3') === '1';
  } catch {
    return false;
  }
}

/** The shelf's own files, loaded only when it is on: its code, its styles (once), and Stoa's stored spine colours. */
async function loadShelf3() {
  if (!document.querySelector('link[data-shelf3]'))
    document.head.append(h('link', { rel: 'stylesheet', href: '/library/shelf3/shelf3.css', 'data-shelf3': '' }));
  const [{ shelf3 }, { topShelf }, colours] = await Promise.all([
    import('./library/shelf3/shelf3.js'),
    import('./library/shelf3/top.js'),
    // One colour per catalog book, never an image (§6). A book with no entry takes its pigment.
    fetch('/library/spine-colours.json')
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})),
  ]);
  // Whatever the file holds, colourOf reads an object (Forge, #309).
  return { shelf3, topShelf, colours: colours && typeof colours === 'object' ? colours : {} };
}

/** The adapter the shared library module talks to (its header lists the calls). */
// Suggest to a club from the sheet (Juno, Nov 24): suggest-from.js, loaded when first asked.
const clubsVia = (me, m = import('./suggest-from.js').then((x) => x.appClubSuggest(me))) => ({
  list: () => m.then((a) => a.list()),
  where: (b) => m.then((a) => a.where(b)),
  send: (b, c) => m.then((a) => a.send(b, c)),
  undo: (c, id) => m.then((a) => a.undo(c, id)),
});

export function appLibrary(me, { navigate, config = {}, place = null, shelf = null }) {
  let subjects = new Map();
  return {
    clubSuggest: clubsVia(me),
    // SPEC-SHELF-v3: passed only while SHELF3 is on (myBooksPage); the shared list then draws Read with it.
    ...(shelf
      ? {
          shelf3: (opts) => shelf.shelf3(opts),
          // Slice 4: Reading now and Next up on the same stone, covers facing out.
          shelf3Top: (opts) => shelf.topShelf(opts),
          coverOf: (b) => coverAddress(b, 'M'),
          // A stored colour marked pale (p: a white jacket) is not drawn: the book takes its own pigment instead.
          colourOf: (b) => storedColour(shelf.colours[subjects.get(b.id)?.catalog]),
        }
      : {}),
    // Back inside the app: the place this entry kept when the reader routed away (app.js keepPlace).
    place: () => place,
    load: async () => {
      const res = await api('GET', '/api/me/books');
      subjects = await subjectsFor(res?.books).catch(() => subjects);
      return res;
    },
    patch: (id, body) => api('PATCH', `/api/me/books/${encodeURIComponent(id)}`, body),
    remove: (id) => api('DELETE', `/api/me/books/${encodeURIComponent(id)}`),
    removeOnLeave: leaveDelete,
    order: (ids) => api('PUT', '/api/me/books/order', { ids }),
    // "Show as a list" / "Show as a shelf", kept on the account (PUT /api/me/books/mode, #460), as on stoareads.com.
    saveMode: (mode) => api('PUT', '/api/me/books/mode', { mode }),
    bookHref: (b) => `${shelfPath()}/${b.id}`,
    cover: (b, { width }) => cover(b, width >= 96 ? 'M' : 'S'),
    addBook: (onPicked) => {
      const sheet = openSheet(
        'Add a book',
        bookSearch((book) => {
          sheet.close();
          onPicked(book);
        }),
      );
      sheet.querySelector('input[type="search"]')?.focus();
    },
    // Add a book (M6): the shared module's sheet searches the app's own copy of the index, and before typing shows
    // Stoa's best of the year (the Best of rows the app already has). No recently viewed list yet: an empty group
    // never draws.
    find: async (q) => {
      const { sheetFind } = await import('./discover/search.js');
      const { books } = await sheetFind(q, 8);
      return books.map(asBook);
    },
    suggest: async () => {
      const year = new Date().getFullYear();
      const rows = (y) => api('GET', `/collections/rows/best/${y}.json`);
      const best = await rows(year).catch(() => rows(year - 1));
      return { recent: [], best: (best?.rows || []).slice(0, 5).map(asBook) };
    },
    add: (book, shelf) => api('POST', '/api/me/books', { ...book, shelf }),
    // The §E strip moved to Your taste (M3), as on .com: "Rate books you've read" on Read's third line goes there.
    tasteHref: '/taste',
    navigate,
    subjectOf: (b) => subjects.get(b.id)?.label || null,
    // A spine's tone (SPEC-SHELF §3): the subject tone its typeset cover has, or the plain one, as .com sets it.
    toneOf: (b) => toneClass(subjects.get(b.id)?.subjects || []).slice(4),
    searchHref: (q) => `/discover?q=${encodeURIComponent(q)}`,
    importHref: '/me/import',
    // The shelf's own name, held to the old one on a club's own address (shelf-name.js).
    shelfName: myShelf(),
    publicHref: '/settings#your-page',
    forYou: () => forYouPicks(config),
    // With no picks, the shared module's plain link to the For you page (WS-57).
    forYouHref: config.forYou ? '/for-you' : null,
    openPick: (b) => openPick(b, new Map(), { navigate, surface: 'next-for-you' }),
  };
}

// Settings › Your reading page lives in its own small module, so Settings doesn't wait for the shelf (speed-app).
export { readingPageReader, readingPageSection } from './reading-page.js';

export async function myBooksPage(me, { render, navigate, config = {}, place = null }) {
  // The new shelf's files are fetched before the list is made, since the list asks for its shelf at once. If they
  // cannot be had, My books is today's shelf.
  const shelf = shelf3On(config) ? await loadShelf3().catch(() => null) : null;
  // On a reload, Back from another site, or Back inside the app (`place`, app.js keepPlace), My books returns the
  // reader to their place itself once its books are drawn (library.js, stoareads.com #415 and #425); the browser's
  // own restore would scroll a page that is still empty and fight it. Any other way in keeps the browser's restore,
  // as does every other page (app.js route).
  try {
    if (hostPlace(place) || placeOnBack()) history.scrollRestoration = 'manual';
  } catch {}
  const lib = library(appLibrary(me, { navigate, config, place, shelf }));
  render(savedNote(config), lib);
  if (new URLSearchParams(location.search).get('add') === 'reading') openAddOnce(lib);
}

/** After saving a book from stoareads.com: say so, and point to more from the same topic. */
function savedNote(config = {}) {
  const params = new URLSearchParams(location.search);
  // Saved from a page on stoareads.com: the way back to it, marked signed in for the site's header.
  const from = config.site ? safePath(params.get('from') || '') : null;
  const id = params.get('saved');
  const missing = params.has('missing');
  const kept = Number(params.get('kept')) || 0;
  const left = Number(params.get('left')) || 0;
  if (!missing && !kept && (!id || !/^[a-z0-9-]{1,80}$/.test(id))) return null;
  history.replaceState(history.state, '', shelfPath());
  // A kept list from stoareads.com, saved in one go: how many, and how many Stoa no longer lists.
  if (kept)
    return h(
      'p',
      { class: 'saved-note', role: 'status' },
      h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
      ` Saved ${kept} kept ${kept === 1 ? 'book' : 'books'} to your list.`,
      left ? ` ${left} couldn’t be found on Stoa’s list, so ${left === 1 ? 'it was' : 'they were'} left out.` : '',
    );
  // A save link to a book Stoa no longer lists (G4): nothing was saved, and the reader is told so.
  if (missing)
    return h('p', { class: 'saved-note', role: 'status' }, 'We couldn’t find that book on Stoa’s list, so nothing was saved.');
  const note = h('p', { class: 'saved-note', role: 'status' });
  const said = (book) =>
    note.append(
      h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
      ' Saved ',
      h('em', {}, book.title),
      '.',
      ...(book.topic
        ? [
            ' ',
            h('a', { href: `/discover?topic=${book.topic.id}`, 'data-link': true }, `Here are more from ${book.topic.label}`),
            '.',
          ]
        : []),
      ...(from ? [' ', h('a', { href: `${config.site}${from}` }, 'Back to stoareads.com')] : []),
    );
  api('GET', `/api/picks/${id}`)
    .catch(() => api('GET', `/api/catalog/${id}`))
    .then(({ book }) => said(book))
    .catch(() => note.remove());
  return note;
}

// ---- One of your books --------------------------------------------------------------------------

export async function myBookPage(me, id, { render, navigate, config }) {
  const { books } = await api('GET', '/api/me/books');
  const book = books.find((b) => b.id === id);
  if (!book) {
    render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, `Not on ${myShelf()}`),
        h('p', {}, h('a', { href: shelfPath(), 'data-link': true }, `Back to ${myShelf()}`)),
      ),
    );
    return;
  }
  const finishing = new URLSearchParams(location.search).has('finished');
  let shelf = finishing ? 'read' : book.shelf;
  const rating = starInput(book.rating ?? 0, 'my-rating-label', { title: book.title });
  const when = h('input', { type: 'date', name: 'finishedOn', value: book.finishedOn || todayLocal(), max: todayLocal() });
  // Stars on a book you finished or put down (SPEC-EASY-RATING: a rating is allowed on a dropped book); the date and
  // favourite only on one you finished.
  const rated = (s) => s === 'read' || s === 'dnf';
  const finishedOnly = h(
    'div',
    { class: 'read-fields', hidden: shelf !== 'read' },
    field('Finished on', when),
    h(
      'label',
      { class: 'check favourite-check' },
      h('input', { type: 'checkbox', name: 'favourite', checked: book.favourite }),
      h('span', {}, 'One of your favorites'),
    ),
  );
  const readOnly = h(
    'div',
    { class: 'read-fields', hidden: !rated(shelf) },
    h('div', { class: 'field' }, h('span', { class: 'label', id: 'my-rating-label' }, 'Your rating'), rating),
    finishedOnly,
  );
  const segs = SHELF_ORDER.map((s) =>
    h(
      'button',
      {
        type: 'button',
        'aria-pressed': String(s === shelf),
        onclick: () => {
          shelf = s;
          segs.forEach((b, i) => b.setAttribute('aria-pressed', String(SHELF_ORDER[i] === s)));
          readOnly.hidden = !rated(s);
          finishedOnly.hidden = s !== 'read';
        },
      },
      SHELF_NAME[s],
    ),
  );

  render(
    h(
      'section',
      { class: 'narrow my-book-page' },
      h('p', { class: 'eyebrow' }, h('a', { href: shelfPath(), 'data-link': true }, myShelf())),
      h(
        'div',
        { class: 'picked' },
        cover(book, 'M'),
        h(
          'div',
          {},
          h('h1', {}, book.title),
          byline(book) ? h('p', { class: 'muted' }, byline(book)) : null,
          // Stoa's own page for it, with the blurb, lists and "If you like this", when the catalog has it (F2, Juno).
          book.stoa && (BASE || config.site) && !audit4Held()
            ? h(
                'p',
                { class: 'on-stoa' },
                h('a', { href: `${BASE ? '' : config.site}/book/${book.stoa}` }, 'See this book on Stoa'),
              )
            : null,
        ),
      ),
      form(
        { class: 'card' },
        [
          h('div', { class: 'segmented', role: 'group', 'aria-label': 'Which shelf' }, segs),
          readOnly,
          field(
            'What you thought',
            h(
              'textarea',
              {
                name: 'note',
                rows: 8,
                maxlength: 10000,
                placeholder:
                  shelf === 'read' ? 'A line, or a few pages. Write it for yourself.' : 'Notes, quotes, why it’s on your list',
              },
              book.note ?? '',
            ),
            'Blank lines start a new paragraph. Others see it only if you show your notes in Settings.',
          ),
          h('button', { type: 'submit' }, finishing ? 'Add it to your log' : 'Save'),
        ],
        async (data) => {
          await api('PATCH', `/api/me/books/${book.id}`, {
            shelf,
            note: data.note,
            ...(rated(shelf) ? { rating: Number(data.rating) || null } : {}),
            ...(shelf === 'read' ? { finishedOn: data.finishedOn || null, favourite: Boolean(data.favourite) } : {}),
          });
          navigate(shelfPath());
        },
      ),
      h(
        'div',
        { class: 'actions quiet-actions' },
        book.amazonUrl ? amazonLinkFor(book, config) : null,
        h(
          'button',
          {
            type: 'button',
            class: 'link-button danger-link tap',
            onclick: async () => {
              if (!confirm(`Take ${book.title} off ${myShelf()}? What you wrote about it goes too.`)) return;
              await api('DELETE', `/api/me/books/${book.id}`);
              navigate(shelfPath());
            },
          },
          `Remove from ${myShelf()}`,
        ),
      ),
    ),
  );
}

// ---- A reader's public page ---------------------------------------------------------------------

/**
 * The marks under a goal: one per book while there are few enough to see (filled for each one read), else one bar.
 * Shared look with stoareads.com's My Shelf card (library.css .lib-goal-marks).
 */
export function goalMarks(done, target) {
  const label = `${Math.min(done, target)} of ${target}`;
  if (target > MARKS_MAX) {
    const bar = h('span', { class: 'goal-bar', role: 'img', 'aria-label': label }, h('span', { class: 'goal-fill' }));
    bar.style.setProperty('--p', String(Math.min(1, done / target)));
    return bar;
  }
  const row = h(
    'span',
    { class: 'goal-marks', role: 'img', 'aria-label': label },
    ...Array.from({ length: target }, (_, i) => h('span', { class: i < done ? 'on' : null })),
  );
  row.style.setProperty('--n', String(target));
  return row;
}

/**
 * A cover on the reader's page drawn as My Shelf draws it (Juno, #721): the shared typeset box with the title and
 * surname, the real cover on top when it loads and gone when it fails, so a cover is never a blank slab.
 */
function pubCover(b, width) {
  const src = coverAddress(b, 'M');
  const box = coverBox({ src: src || '', title: b.title, by: authorList(b.authors, ', '), subjects: [], width, alt: '' });
  box.classList.add('pub-cv');
  box.setAttribute('aria-hidden', 'true');
  box.removeAttribute('role');
  box.removeAttribute('aria-label');
  box.querySelector('img')?.addEventListener('error', (e) => e.target.remove());
  return box;
}

/** The reader's goal for this year, on their page (UX audit row 5, mock "public-goal"): only when one is set. */
function goalCard(goals, books, { year = new Date().getFullYear(), anchor = '#log-h' } = {}) {
  const goal = goalFor(goals, year);
  if (!goal) return null;
  const read = readIn(books, year);
  const done = read.length;
  // Count and marks only: anyone with the link sees this card, so no line judges how the year is going (Juno, #721).
  const shown = read.slice(0, 5);
  return h(
    'section',
    { class: 'goal-card', 'aria-labelledby': 'goal-h' },
    h(
      'div',
      { class: 'goal-top' },
      h('h2', { id: 'goal-h' }, `Reading ${goal.target} ${goal.target === 1 ? 'book' : 'books'} in ${year}`),
      h('p', { class: 'goal-count' }, h('strong', {}, String(done)), ' read'),
    ),
    goalMarks(done, goal.target),
    shown.length ? h('ul', { class: 'goal-covers', role: 'list' }, ...shown.map((b) => h('li', {}, pubCover(b, 72)))) : null,
    done > shown.length ? h('p', { class: 'goal-all' }, h('a', { href: anchor }, `All ${done} from ${year}`)) : null,
  );
}

export async function readerPage(handle, me, { render, config }) {
  let data;
  try {
    data = await api('GET', `/api/readers/${encodeURIComponent(handle)}`);
  } catch {
    render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, 'No page here'),
        h('p', { class: 'lede' }, 'This reader’s page is private, or the address has changed.'),
      ),
    );
    return;
  }
  const { reader, books } = data;
  const by = (s) => books.filter((b) => b.shelf === s);
  const reading = by('reading');
  const want = by('want');
  const read = by('read');
  // UX-11: on stoareads.com, "Tess reads, StoaReads".
  document.title = BASE ? oneTitle(`${reader.name} reads`) : `${reader.name} reads, on Stoa`;
  render(
    h(
      'article',
      { class: 'reader-page' },
      reader.own && !reader.public
        ? h(
            'p',
            { class: 'private-note' },
            'Only you and people in your clubs can see this. ',
            h('a', { href: '/settings#your-page', 'data-link': true }, 'Make it public'),
            '.',
          )
        : null,
      reader.seenAs === 'club'
        ? h('p', { class: 'private-note' }, 'This shelf is private. You see it because you share a club.')
        : null,
      h(
        'header',
        { class: 'reader-head' },
        avatar(reader, 88),
        h(
          'div',
          {},
          h('h1', {}, reader.name),
          h('p', { class: 'muted' }, `@${reader.handle}`),
          reader.bio ? h('p', { class: 'lede' }, reader.bio) : null,
          reader.topics.length
            ? h(
                'ul',
                { class: 'tags' },
                reader.topics.map((t) => h('li', {}, t)),
              )
            : null,
        ),
      ),
      goalCard(data.goals, books),
      reading.length
        ? h(
            'section',
            { class: 'reader-now', 'aria-labelledby': 'now-h' },
            h('h2', { id: 'now-h' }, 'Reading now'),
            // The same 3/4/6/8 cover rows as My Shelf's Reading now (Juno, #721).
            h(
              'ul',
              { class: 'pub-cr', role: 'list' },
              reading.map((b) =>
                h(
                  'li',
                  {},
                  pubCover(b, 160),
                  h('strong', { class: 'pub-cr-t' }, b.title),
                  h('span', { class: 'muted' }, byline(b)),
                ),
              ),
            ),
          )
        : null,
      read.length
        ? h(
            'section',
            { class: 'reader-log', 'aria-labelledby': 'log-h' },
            h('h2', { id: 'log-h' }, 'Read'),
            readLog(read, { link: false }),
          )
        : h('p', { class: 'muted empty' }, 'Nothing in the log yet.'),
      want.length
        ? h(
            'section',
            { class: 'reader-next', 'aria-labelledby': 'next-h' },
            // Three state words in copy: Want to read, Reading now, Read (UX audit F3).
            h('h2', { id: 'next-h' }, 'Want to read'),
            h(
              'ol',
              { class: 'mini-books' },
              want.map((b) =>
                h(
                  'li',
                  {},
                  cover(b, 'S'),
                  h('span', {}, h('strong', {}, b.title), byline(b) ? h('span', { class: 'muted' }, byline(b)) : null),
                ),
              ),
            ),
          )
        : null,
      h(
        'footer',
        { class: 'reader-foot muted' },
        me
          ? h('a', { href: shelfPath(), 'data-link': true }, reader.own ? myShelf() : 'Your shelf')
          : ['A reading log kept on Stoa. ', h('a', { href: config.site || '/' }, 'Keep your own')],
      ),
    ),
  );
}
