// List pages for a signed-in reader (SPEC-LIST-PAGES phase 2): on a like page, books already on the reader's list go
// last, in the list's own order (§2.2); on Discover, "If you liked" links the reader's own loved books that have a
// list (§3). Everything read is the member's own: /api/me/books (one read, shared with Save and "I've read it") and,
// where the site answers it, /api/me/taste. Nothing is sent anywhere, and no order is ever stored.
//
// Nothing moves under the reader: the CSS keeps these lists hidden in place for a signed-in reader until this marks
// them ready, and shows them anyway after 1.2 s. Past LATE ms this leaves a list as built and only marks it ready.

import { curl } from './typo.js';

export const LATE = 1100;

/** The app's titleRef (src/signals.js), exactly: slugs of the title (120 at most, else "untitled") and first author (80). */
const slug = (x) =>
  String(x || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
export function titleRef(title, authors) {
  let first = '';
  try {
    const list = typeof authors === 'string' ? JSON.parse(authors) : authors;
    first = Array.isArray(list) ? list[0] || '' : '';
  } catch {}
  return `t:${slug(title) || 'untitled'}|${slug(first).slice(0, 80)}`;
}

/**
 * The reader's loved books, newest first: a book they marked one of their favorites, rated 4.5 or more, or tapped as
 * loved (a "like" opinion). `books` is /api/me/books, `opinions` /api/me/taste's (or none). Returns { keys, refs }:
 * the title-and-authors keys (`bookKey`) and the titleRefs to match this site's books by.
 */
export function lovedOf(books = [], opinions = [], bookKey) {
  const loved = books
    .filter((b) => b && (b.favourite === true || (typeof b.rating === 'number' && b.rating >= 4.5)))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  const likes = opinions
    .filter((o) => o && o.opinion === 'like' && typeof o.book === 'string' && o.book.startsWith('t:'))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return { keys: loved.map(bookKey), refs: likes.map((o) => o.book) };
}

/**
 * Discover's three links: the reader's loved books that have a list first, in that order, then the build's own links
 * to make three. `rows` are app-books.json rows [id, title, authors]; `listed` the ids with a list. Each is { id, title }.
 */
export function likedFor({ keys, refs }, rows, listed, defaults, bookKey, max = 3) {
  const byKey = new Map();
  const byRef = new Map();
  for (const [id, title, authors] of rows) {
    if (!listed.has(id)) continue;
    byKey.set(bookKey({ title, authors }), { id, title });
    byRef.set(titleRef(title, authors), { id, title });
  }
  const out = [];
  const add = (b) => b && !out.some((x) => x.id === b.id) && out.length < max && out.push(b);
  const mine = [...keys.map((k) => byKey.get(k)), ...refs.map((r) => byRef.get(r))].filter(Boolean);
  if (!mine.length) return null; // no loved book with a list: the build's links stay
  for (const b of mine) add(b);
  for (const b of defaults) add(b);
  return out;
}

/** The rows in order with the ones on the reader's list moved last, each group keeping its own order. */
export const shelvedLast = (ids, on) => [...ids.filter((id) => !on.has(id)), ...ids.filter((id) => on.has(id))];

const shortTitle = (t) => String(t || '').split(/:\s/)[0].trim();

export function initListReader({ signedIn, myBooks, bookFor, bookKey, allBooks, now = () => performance.now() }) {
  const picks = document.querySelector('.lp-order');
  const liked = document.querySelector('.lp-liked');
  const ready = (el) => el?.classList.add('lp-ready');
  if (!signedIn()) return void [picks, liked].forEach(ready);

  if (picks)
    (async () => {
      const have = new Set((await myBooks()).map(bookKey));
      const rows = [...picks.children];
      const on = new Set();
      for (const li of rows) {
        const b = await bookFor(li.dataset.bookId);
        if (b && have.has(bookKey(b))) on.add(li.dataset.bookId);
      }
      if (!on.size || now() > LATE) return;
      const at = new Map(rows.map((li) => [li.dataset.bookId, li]));
      picks.append(...shelvedLast(rows.map((li) => li.dataset.bookId), on).map((id) => at.get(id)));
    })()
      .catch(() => {})
      .finally(() => ready(picks));

  if (liked)
    (async () => {
      const json = (url) => fetch(url, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const [books, taste, app, ids] = await Promise.all([myBooks(), json('/api/me/taste'), allBooks ? allBooks() : json('/app-books.json'), json('/lists/liked.json')]);
      const defaults = [...liked.querySelectorAll('a')].map((a) => ({ id: decodeURIComponent(a.getAttribute('href').split('/')[2] || ''), title: '', el: a }));
      const got = likedFor(lovedOf(books, Array.isArray(taste?.opinions) ? taste.opinions : [], bookKey), app?.rows || [], new Set(ids?.ids || []), defaults, bookKey);
      if (!got || now() > LATE) return;
      liked.replaceChildren(
        ...got.map((b) => {
          if (b.el) return b.el.parentElement;
          const li = document.createElement('li');
          const a = document.createElement('a');
          a.href = `/like/${encodeURIComponent(b.id)}`;
          a.textContent = `If you liked ${curl(shortTitle(b.title))}`;
          li.append(a);
          return li;
        }),
      );
    })()
      .catch(() => {})
      .finally(() => ready(liked));
}
