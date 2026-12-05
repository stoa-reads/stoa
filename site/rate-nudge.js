// stoareads.com's side of the shared onboarding module (shared/onboarding/, SPEC-PRE-SPRINT §E): the "Rate books
// you've read" strip on the signed-in home, for members with 0 to 4 ratings. site.js loads this only when signed in
// here and the page has a [data-rate-nudge] slot. Every read and write is the member's own /api/me/books, the same
// routes "I've read it" uses; the books offered come from this site's own rate-books.json. Nothing else is sent.

import { rateStrip } from './onboarding/onboarding.js';
import { coverBox } from './cover-box.js';

const APP = (document.querySelector('meta[name="stoa-app"]')?.content ?? 'https://stoareads.app').replace(/\/+$/, '');
// The app's keyOf: title and first author, in lower case (the module's bookKey).
const keyOf = (b) => `${String(b.title).toLowerCase()}|${String(b.authors?.[0] || '').toLowerCase()}`;

async function send(method, path, body) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.status === 204 ? {} : res.json();
}

let books = null;
const candidates = () =>
  (books ||= fetch('/onboarding/rate-books.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('No books to rate'))))
    .then((d) => d.books)
    .catch((e) => {
      books = null;
      throw e;
    }));

/** The adapter the shared module talks to (its header lists the calls). */
export function comSite({ myBooks }) {
  // A candidate's id -> what this strip did: the My books entry, and whether the book was on the member's shelves
  // already (then `was` is its shelf and `wasRating` its rating before, when the server says).
  const added = new Map();
  const at = (id) => `/api/me/books/${encodeURIComponent(id)}`;
  return {
    home: '/',
    forYou: `${APP}/for-you`,
    // The home strip's heading opens Your taste, where rating lives now (M3).
    tasteHref: '/taste',
    navigate: (href) => location.assign(href),
    // .com has no subject picker of its own yet; the home strip doesn't use one (§E: breadth order).
    loadGenres: async () => [],
    saveGenres: async () => {},
    candidates,
    shelf: async () => {
      const mine = await myBooks();
      return { keys: new Set(mine.map(keyOf)), rated: mine.filter((b) => b.rating).length };
    },
    // On Read with the rating and no finish date (§E). Taking the rating back takes off only a book this strip added;
    // a book that was already on the member's shelves is never deleted: it goes back to its shelf (Forge, L0).
    rate: async (book, value) => {
      const had = added.get(book.id);
      if (had && value === null) {
        if (!had.existing) await send('DELETE', at(had.id));
        else {
          const back = {};
          if (had.was && had.was !== 'read') back.shelf = had.was;
          // Its rating before, when known; off any other shelf a rating means nothing; else it is left as it is.
          if (had.wasRating !== undefined) back.rating = had.wasRating;
          else if (back.shelf) back.rating = null;
          if (Object.keys(back).length) await send('PATCH', at(had.id), back);
        }
        added.delete(book.id);
      } else if (had) await send('PATCH', at(had.id), { rating: value });
      else if (value !== null) {
        const res = await send('POST', '/api/me/books', {
          title: book.title,
          authors: book.authors,
          ...(Number.isInteger(book.year) ? { year: book.year } : {}),
          shelf: 'read',
          rating: value,
          finishedOn: null,
        });
        const existing = res.existing === true;
        const entry = { id: res.book.id, existing, was: existing && typeof res.was === 'string' ? res.was : null, wasRating: undefined };
        if (existing) {
          const now = res.book.rating ?? null;
          // A server that drops the rating on a book already there leaves its old one showing: keep that, then rate.
          if (now !== value) {
            entry.wasRating = now;
            await send('PATCH', at(entry.id), { rating: value });
          } else if ('wasRating' in res) entry.wasRating = res.wasRating ?? null;
          else if ('was_rating' in res) entry.wasRating = res.was_rating ?? null;
        }
        added.set(book.id, entry);
      }
    },
    bookHref: (book) => `/book/${book.id}`,
    cover: (book) => {
      const src = book.cover && /^https:\/\/covers\.openlibrary\.org\//.test(book.cover) ? `${book.cover}?default=false` : book.cover || '';
      const box = coverBox({ src, title: book.title, by: book.authors.join(', '), subjects: [book.subject], width: 48, alt: '' });
      box.setAttribute('aria-hidden', 'true');
      box.removeAttribute('role');
      box.removeAttribute('aria-label');
      return box;
    },
  };
}

/** The stylesheet first, so the strip never draws unstyled; then the strip, in its slot. */
export async function mountRateNudge(slot, { myBooks }) {
  if (!document.querySelector('link[href="/onboarding/onboarding.css"]')) {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/onboarding/onboarding.css' });
    const loaded = new Promise((resolve) => {
      link.onload = resolve;
      link.onerror = resolve;
    });
    document.head.append(link);
    await loaded;
  }
  const strip = rateStrip(comSite({ myBooks }), { mode: 'home', level: 2 });
  slot.replaceChildren(strip);
  // Nothing to ask (five ratings, Not now, or no books left): the slot gives its room back.
  const settle = () => slot.classList.toggle('rn-done', !strip.childElementCount || strip.hidden);
  settle();
  new MutationObserver(settle).observe(strip, { childList: true, attributes: true, attributeFilter: ['hidden'] });
}
