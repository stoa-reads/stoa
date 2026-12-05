// "Not read yet" (UX audit 4b, B7; Juno's mock 10, ranked-list-375.png): one toggle on a genre page, a prize page, a list,
// Best of and All books that hides the books the member has on Read, so what is left is what they could read next. Signed in here
// only, and only for a member with at least one book on Read: signed out there is nothing to hide. It is on by default
// once a member has DEFAULT_AT or more books on Read (B7), until they turn it off. Nothing is sent anywhere; the member's own /api/me/books (one read, shared with the status control)
// says which books are theirs, and app-books.json which of this site's ids those are. Rank numbers stay as built: a
// hidden 2 leaves 1 and 3, so the list still shows Stoa's order. The choice is remembered in this browser only.

import { sameBook } from './status.js';

/** The shelf "Not read yet" hides (B7: books on Read). */
export const DONE = new Set(['read']);
/** On by default from this many books on Read (B7). */
export const DEFAULT_AT = 10;
export const KEY = 'stoa:unread';
export const LABEL = 'Not read yet';
const SAVE = 'a[href*="stoareads.app/save/"], a[href^="/save/"], a[data-st]';
// The lists it reaches: a genre page's grid and rows, Best of and people's lists, All books' results.
const LISTS = 'ul.grid, ul.rows, ol.rank, ul.rank, .find-list';

const norm = (x) => String(x || '').trim().toLowerCase();

/**
 * The site's ids of the member's finished books. `entries`: /api/me/books; `rows`: app-books.json rows [id, title,
 * authors, year]. Matched as the status control matches a book: first author, and the title or its short form.
 */
export function doneIds(entries = [], rows = []) {
  const done = entries.filter((e) => e && DONE.has(e.shelf));
  if (!done.length) return new Set();
  const byAuthor = new Map();
  for (const e of done) {
    const k = norm(e.authors?.[0]);
    if (!byAuthor.has(k)) byAuthor.set(k, []);
    byAuthor.get(k).push(e);
  }
  const out = new Set();
  for (const [id, title, authors] of rows) {
    const cands = byAuthor.get(norm(authors?.[0]));
    if (cands?.some((e) => sameBook(e, { title, authors }))) out.add(id);
  }
  return out;
}

/** The catalog id a control points at: its data-st once painted, else /save/<id>. */
export const idOf = (a) => a.dataset?.st || new URL(a.getAttribute('href'), 'https://stoareads.com').pathname.split('/')[2] || '';

/**
 * The page's count while books are hidden (Juno on #731): "60 of 62 books" where the whole list is on the page (Best of).
 * `text` is the count as built ("62 books", "20 books so far. Updated weekly."); anything else is left as it is. A paged
 * list (a genre page, All books) can't count books on its other pages, so its count stays and the toggle says how many
 * are hidden on this page (pageNote).
 */
export function countLine(text, hidden) {
  const m = /^([\d,]+) (books?)\b/.exec(text || '');
  if (!hidden || !m) return text;
  const n = Number(m[1].replace(/,/g, ''));
  return `${Math.max(0, n - hidden).toLocaleString('en-US')} of ${m[1]} books${text.slice(m[0].length)}`;
}

/** Beside the toggle on a paged list while it is on: "6 hidden on this page". */
export const pageNote = (hidden) => (hidden ? `${hidden.toLocaleString('en-US')} hidden on this page` : '');

/** How many of a list's books are hidden, as the status line says it. */
export const hiddenLine = (n) => (n === 1 ? '1 book you’ve read is hidden' : `${n.toLocaleString('en-US')} books you’ve read are hidden`);

/** On or off: the member's own choice in this browser if they made one, else on from DEFAULT_AT books on Read. */
export const startsOn = (saved, readCount) => (saved === '1' ? true : saved === '0' ? false : readCount >= DEFAULT_AT);

const store = {
  get: () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (on) => {
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {}
  },
};

/**
 * Mounts the toggle where the page has a list bar: a genre page's .lst-bar, All books' .find-toolbar, or above a
 * ranked list (ol.rank). `myBooks()` is the member's list, `allBooks()` app-books.json.
 */
export function initUnread({ signedIn, myBooks, allBooks, doc = document }) {
  if (!signedIn()) return;
  let done = null;
  let read = 0;
  let on = false;
  const load = (fresh) =>
    (fresh
      ? fetch('/api/me/books', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((m) => m?.books || [])
      : myBooks()
    ).then(async (entries) => {
      read = entries.filter((e) => e && DONE.has(e.shelf)).length;
      return doneIds(entries, (await allBooks()).rows || []);
    });

  const say = doc.createElement('p');
  say.className = 'vh unr-say';
  say.setAttribute('role', 'status');

  // One control everywhere (Juno on #731): a checkbox and its label, a tick when on, an empty box when off; 44 px tall.
  const button = () => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'unr';
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-describedby', 'unr-n');
    b.innerHTML = '<svg class="unr-b" viewBox="0 0 18 18" aria-hidden="true"><rect x="1" y="1" width="16" height="16" rx="3"/><path d="M4.5 9.5l3 3 6-7"/></svg>';
    b.append(LABEL);
    b.addEventListener('click', () => {
      on = !on;
      store.set(on);
      apply(true);
    });
    return b;
  };

  // Where the toggle sits: after the count on a genre page, after All books' filters (its own line under them below 900 px,
  // where the end of the scrolling row starts off-screen; Vera on #731), above a prize page's years, else above the first
  // ranked list. All books redraws its filters on every change, so this puts it back each time (stoa:rows).
  const wide = doc.defaultView?.matchMedia?.('(min-width:900px)');
  wide?.addEventListener?.('change', () => {
    doc.querySelector('.find-tools .unr')?.remove();
    apply(false);
  });
  const mount = () => {
    if (doc.querySelector('.unr')) return;
    const bar = doc.querySelector('.lst-bar');
    if (bar) return void (bar.querySelector('.rf-open') || bar.firstElementChild).before(button());
    const tools = doc.querySelector('.find-toolbar');
    if (tools) return void (wide?.matches ? tools.append(button()) : tools.after(button()));
    const list = doc.querySelector('.prize-year')?.closest('.lst') || doc.querySelector('ol.rank, ul.rank');
    if (list) {
      const wrap = doc.createElement('div');
      wrap.className = 'unr-bar';
      wrap.append(button());
      list.before(wrap);
    }
  };

  const apply = (announce) => {
    if (!done?.size) return;
    mount();
    // Only where the toggle shows: a page without one (Home's rails) is never filtered by a choice made elsewhere.
    if (!doc.querySelector('.unr')) return;
    for (const b of doc.querySelectorAll('.unr')) b.setAttribute('aria-pressed', String(on));
    const said = new Set(); // containers already saying "You’ve read every book here."
    const gone = new Set(); // a genre page has the same books in its grid and its rows: each counts once
    for (const list of doc.querySelectorAll(LISTS)) {
      let left = 0;
      for (const li of list.children) {
        const a = li.querySelector(SAVE);
        const hide = Boolean(on && a && done.has(idOf(a)));
        li.classList.toggle('unr-x', hide);
        if (hide) gone.add(idOf(a));
        else left++;
      }
      // A prize year whose every book is read goes, heading and all; one line under the years says so if they all go.
      const year = list.closest('.prize-year');
      if (year) {
        year.classList.toggle('unr-x', Boolean(on && !left && list.children.length));
        continue;
      }
      // A list whose every book is read says so, in place of an empty space (the list itself goes, margins and all).
      list.classList.toggle('unr-x', Boolean(on && !left && list.children.length));
      // A genre page's grid and rows hold the same books, side by side: one line for the two.
      let none = list.nextElementSibling?.classList.contains('unr-none') ? list.nextElementSibling : null;
      if (on && !left && list.children.length && !said.has(list.parentElement)) {
        said.add(list.parentElement);
        if (!none) {
          none = doc.createElement('p');
          none.className = 'unr-none';
          none.textContent = 'You’ve read every book here.';
          list.after(none);
        }
      } else none?.remove();
    }
    const years = doc.querySelector('.prize-year')?.closest('.lst');
    if (years) {
      let none = years.nextElementSibling?.classList.contains('unr-none') ? years.nextElementSibling : null;
      if (on && !years.querySelector('.prize-year:not(.unr-x)')) {
        if (!none) {
          none = doc.createElement('p');
          none.className = 'unr-none';
          none.textContent = 'You’ve read every book here.';
          years.after(none);
        }
      } else none?.remove();
    }
    // The count says the filter is on, even after scrolling: "60 of 62 books" (Juno on #731). A prize page's count is
    // "21 books on Stoa"; one split into year ranges (.yp-now) is paged.
    const paged = Boolean(doc.querySelector('.lst-bar .pg, [data-rr] .find-status, .yp-now'));
    for (const c of paged ? [] : doc.querySelectorAll(`.lst-bar .count, .best-n${years ? ', .opener .count-l' : ''}`)) {
      const t = [...c.childNodes].find((x) => x.nodeType === 3);
      if (!t) continue;
      if (t.textContent !== c.dataset.unrW) c.dataset.unrO = t.textContent;
      t.textContent = countLine(c.dataset.unrO, on ? gone.size : 0);
      c.dataset.unrW = t.textContent;
    }
    for (const b of doc.querySelectorAll('.unr')) {
      const note = b.querySelector('.unr-n') || b.appendChild(Object.assign(doc.createElement('span'), { className: 'unr-n', id: 'unr-n' }));
      note.setAttribute('aria-hidden', 'true'); // said once by aria-describedby, so the button's name stays "Not read yet"
      note.textContent = paged && on ? pageNote(gone.size) : '';
    }
    if (!say.isConnected) doc.querySelector('.unr')?.after(say);
    if (announce) say.textContent = on ? hiddenLine(gone.size) : 'Showing every book';
  };

  load(false)
    .then((ids) => {
      done = ids;
      on = startsOn(store.get(), read);
      apply(false);
    })
    .catch(() => {});
  doc.addEventListener('stoa:rows', () => apply(false));
  // A book marked Read here counts from the next list drawn, never by vanishing under the reader's finger.
  doc.addEventListener('stoa:shelf-changed', () =>
    load(true)
      .then((ids) => (done = ids))
      .catch(() => {}),
  );
}
