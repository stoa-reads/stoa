// stoareads.app's side of the shared onboarding module (public/onboarding/, SPEC-PRE-SPRINT §E and §I): the adapter
// that reads and writes through Stoa's own API, the sign-up steps at /welcome/subjects and /welcome/loved (M4; the old
// /welcome/rate stays until the new step is verified live, WS-57), and the
// "Rate books you've read" strip for Home and My books. Nothing here is sent anywhere but Stoa's own API.

import { asset } from './base.js';
import { api } from './ui.js';
import { cover } from './cover.js';
import { lovedStep, rateStep, rateStrip, subjectsStep } from './onboarding/onboarding.js';

const keyOf = (b) => `${b.title.toLowerCase()}|${(b.authors[0] || '').toLowerCase()}`;

let books = null;
const candidates = () =>
  (books ||= fetch(asset('/onboarding/rate-books.json'))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('No books to rate'))))
    .then((d) => d.books)
    .catch((e) => {
      books = null;
      throw e;
    }));

/** The adapter the shared module talks to. */
export function appSite({ navigate, config = {} }) {
  const added = new Map(); // a candidate's id -> the My books entry this strip made for it
  const loved = new Map(); // a tapped cover's id -> the My books entry and the opinion its tap replaced
  return {
    home: '/',
    // Home's "Rate books you've read" heading opens Your taste, where rating lives (M3).
    tasteHref: '/taste',
    forYou: config.forYou ? '/for-you' : null,
    navigate,
    // Genres v2 (G4): the shared grid's genre ids, stored as the reader's More genres (#342). No topics here: the
    // app has no sub-genre lists yet, so the grid shows genres alone.
    loadGenres: async () => (await api('GET', '/api/me/taste')).moreGenres || [],
    saveGenres: (ids) => api('PATCH', '/api/me/taste', { moreGenres: ids }),
    candidates,
    shelf: async () => {
      const { books: mine } = await api('GET', '/api/me/books');
      return { keys: new Set(mine.map(keyOf)), rated: mine.filter((b) => b.rating).length };
    },
    // On Read with the rating and no finish date (§E); taking the rating back takes the book back off.
    rate: async (book, value) => {
      const had = added.get(book.id);
      if (had && value === null) {
        // Undo: a book this strip added goes; one you already had goes back as it was, shelf and rating (L0, Forge).
        if (had.existing) await api('PATCH', `/api/me/books/${had.id}`, { shelf: had.was, rating: had.wasRating });
        else await api('DELETE', `/api/me/books/${had.id}`);
        added.delete(book.id);
      } else if (had) await api('PATCH', `/api/me/books/${had.id}`, { rating: value });
      else if (value !== null) {
        const {
          book: saved,
          existing,
          was,
          wasRating,
        } = await api('POST', '/api/me/books', {
          title: book.title,
          authors: book.authors,
          year: Number.isInteger(book.year) ? book.year : undefined,
          shelf: 'read',
          rating: value,
          finishedOn: null,
        });
        added.set(book.id, existing ? { id: saved.id, existing: true, was, wasRating } : { id: saved.id, existing: false });
      }
    },
    bookHref: (book) => (config.site ? `${config.site}/book/${book.id}` : '#'),
    // From 80 px a cover is drawn at M, so a book whose art fails still shows its title and author (the loved grid);
    // the grid's own styles size it to its cell.
    cover: (book, { width } = {}) =>
      cover({ title: book.title, authors: book.authors, coverUrl: book.cover }, width >= 80 ? 'M' : 'S'),

    // ---- Cold start (M4): "Tap books you loved" -------------------------------------------------------------
    next: '/welcome/loved',
    // The next covers, from the rate step's books, chosen on Stoa's server by the engine's picker (no model).
    // `genres` from the shared genre grid (G4); `subjects` from the old one, until the sync.
    pickerNext: async ({ shown = [], genres = [], subjects = [], count = 12 } = {}) => {
      const q = new URLSearchParams({
        shown: shown.join(','),
        genres: genres.join(','),
        subjects: subjects.join(','),
        count: String(count),
      });
      return (await api('GET', `/api/me/picker?${q}`)).books;
    },
    // On: on Read with no stars and no date, and liked. Off: takes back only what this tap added, as the rate
    // strip's Undo does (L0): a book you already had goes back to its shelf and rating, and any opinion it replaced.
    love: async (book, on) => {
      const had = loved.get(book.id);
      if (on) {
        if (had) return;
        const {
          book: saved,
          existing,
          was,
          wasRating,
        } = await api('POST', '/api/me/books', {
          title: book.title,
          authors: book.authors,
          year: Number.isInteger(book.year) ? book.year : undefined,
          shelf: 'read',
          finishedOn: null,
        });
        const entry = existing ? { id: saved.id, existing: true, was, wasRating } : { id: saved.id, existing: false };
        try {
          entry.prior = (await api('PUT', `/api/me/picker/loved/${encodeURIComponent(book.id)}`)).prior;
        } catch (err) {
          // The like didn't land: put the book back as it was, so the cover's untick matches what's saved.
          if (existing) await api('PATCH', `/api/me/books/${saved.id}`, { shelf: was, rating: wasRating }).catch(() => {});
          else await api('DELETE', `/api/me/books/${saved.id}`).catch(() => {});
          throw err;
        }
        loved.set(book.id, entry);
        return;
      }
      if (!had) return;
      const q = had.prior ? `?prior=${had.prior}` : '';
      await api('DELETE', `/api/me/picker/loved/${encodeURIComponent(book.id)}${q}`);
      if (had.existing) await api('PATCH', `/api/me/books/${had.id}`, { shelf: had.was, rating: had.wasRating });
      else await api('DELETE', `/api/me/books/${had.id}`);
      loved.delete(book.id);
    },
  };
}

export function welcomeSubjectsPage(me, { render, navigate, config }) {
  const page = subjectsStep(appSite({ navigate, config }));
  render(page);
  page.querySelector('h1')?.focus({ preventScroll: true });
}

export function welcomeLovedPage(me, { render, navigate, config }) {
  const page = lovedStep(appSite({ navigate, config }));
  render(page);
  page.querySelector('h1')?.focus({ preventScroll: true });
}

export function welcomeRatePage(me, { render, navigate, config }) {
  const page = rateStep(appSite({ navigate, config }));
  render(page);
  page.querySelector('h1')?.focus({ preventScroll: true });
}

/** "Rate books you've read" on Home (snoozable) or My books (always, until five). `onChange` after each saved rating. */
export const rateNudge = (pages, mode = 'home', onChange, opts = {}) => rateStrip(appSite(pages), { mode, onChange, ...opts });
