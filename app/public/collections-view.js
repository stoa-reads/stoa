// A collection, prize or Best of page in the app (queue item 6): .com's page from the same rows (collections-page.js),
// with its links following the app's mapping and Save and "I've read it" working in place for a signed-in reader.

import { h, api, ApiError } from './ui.js';
import { yourShelfIndex, keyOf } from './discover.js';
import { followLinks } from './discover-shell.js';
import { pageHtml, rowsUrl, slotHtml } from './collections-page.js';

/** A row's book as the lists know it: title and first author, the key yourShelfIndex uses. */
const bookOf = (row) => ({
  title: row.title,
  authors: row.by
    ? [
        String(row.by)
          .split(/\s*(?:,|&|\band\b|;)\s*/)[0]
          .trim(),
      ].filter(Boolean)
    : [],
  year: Number.isInteger(row.year) ? row.year : undefined,
  id: row.id,
});

/** The book as Stoa lists it (a pick, else a catalog work), so a save matches the one already on your list. */
async function lookUp(id) {
  for (const path of [`/api/picks/${id}`, `/api/catalog/${id}`]) {
    try {
      return (await api('GET', path)).book;
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
  }
  return null;
}

/** What a save sends: the book as Stoa lists it, nothing else. */
const fields = (book) => ({
  title: book.title,
  authors: book.authors,
  year: Number.isInteger(book.year) ? book.year : undefined,
});

/** Today in the reader's own time zone, as the app's "I've read it" dates a finish. */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const UNDO_MS = 6000;

/** One Undo after the row's slot changes, for 6 s; it puts the slot back the way it was. */
function offerUndo(s, undo) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ri-undo';
  button.textContent = 'Undo';
  button.setAttribute('aria-label', `Undo: ${s.row.title}`);
  const gone = setTimeout(() => button.remove(), UNDO_MS);
  button.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    clearTimeout(gone);
    button.disabled = true;
    try {
      await undo();
      s.draw();
      s.slot.querySelector('a')?.focus();
    } catch {
      button.disabled = false;
    }
  });
  s.slot.append(button);
}

/** Every row on the page by id, wherever the page keeps them. */
const rowsOf = (data) =>
  new Map((data.rows || data.stages?.flatMap((s) => s.rows) || data.years?.flatMap((y) => y.rows) || []).map((r) => [r.id, r]));

/** The row an action belongs to: .com's rows carry the book's path; /best's carry its id. */
function rowFor(a, rows) {
  const id =
    a.closest('[data-book-id]')?.getAttribute('data-book-id') ||
    /\/(?:save|finished)\/([a-z0-9-]+)/.exec(a.getAttribute('href') || '')?.[1];
  return id ? rows.get(id) : null;
}

/**
 * Save and "I've read it" in place on a page drawn from .com's rows (a collection page, or Home's rails): each .sv-ri
 * slot shows where the book is on the reader's lists, and a signed-in tap saves or marks it read without leaving.
 */
export async function saveReadInPlace(page, rows, { me, navigate }) {
  const mine = me ? await yourShelfIndex() : new Map();
  // Each slot remembers its row and the page's own actions, so it can always go back to them (after an Undo).
  const slots = [];
  for (const slot of page.querySelectorAll('.sv-ri')) {
    const a = slot.querySelector('.sv-s');
    const row = a && rowFor(a, rows);
    if (row) slots.push({ slot, row, fresh: slot.innerHTML, key: keyOf(bookOf(row)) });
  }
  const draw = (s) => (s.slot.innerHTML = slotHtml(s.fresh, mine.get(s.key), s.row.title));
  for (const s of slots) s.draw = () => draw(s);
  slots.forEach(draw);
  // Ahead of the shared links (followLinks), so a signed-in tap works here and never leaves the page.
  page.addEventListener('click', async (e) => {
    const a = e.target.closest('.sv-ri a');
    if (!a || !me || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    const s = slots.find((x) => x.slot.contains(a));
    if (!s) return;
    e.preventDefault();
    if (!/^\/(?:save|finished)\//.test(a.getAttribute('href'))) return navigate(a.getAttribute('href'));
    if (s.slot.getAttribute('aria-busy') === 'true') return;
    s.slot.setAttribute('aria-busy', 'true');
    try {
      const book = await lookUp(s.row.id);
      if (!book) throw new Error('not listed');
      s.key = keyOf(book);
      if (a.classList.contains('ri')) {
        // "I've read it": Read at once, then "Rate" (the book on My books) and Undo, in the row's own slot. The
        // rating itself is on My books: five stars don't fit a row's actions at every width (Vera on #257).
        const before = mine.get(s.key) || null;
        const { book: saved } = before
          ? await api('PATCH', `/api/me/books/${encodeURIComponent(before.id)}`, { shelf: 'read', finishedOn: today() })
          : await api('POST', '/api/me/books', { ...fields(book), shelf: 'read', finishedOn: today() });
        mine.set(s.key, saved);
        draw(s);
        offerUndo(s, async () => {
          if (before)
            mine.set(s.key, (await api('PATCH', `/api/me/books/${encodeURIComponent(saved.id)}`, { shelf: before.shelf })).book);
          else {
            await api('DELETE', `/api/me/books/${encodeURIComponent(saved.id)}`);
            mine.delete(s.key);
          }
        });
        return;
      }
      // No shelf, as .com saves: a new book goes on Want to read, and one already on your list stays where it is.
      const res = await api('POST', '/api/me/books', fields(book));
      if (res?.book) mine.set(s.key, res.book);
      draw(s);
    } catch {
      // The app's own Save or "I've read it" page says what went wrong and offers to try again.
      navigate(a.getAttribute('href'));
    } finally {
      s.slot.removeAttribute('aria-busy');
    }
  });
}

export async function collectionsPage(me, { render, navigate }, address) {
  let data;
  try {
    const res = await fetch(rowsUrl(address));
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  } catch {
    return render(
      h(
        'section',
        { class: 'narrow' },
        h('h1', {}, 'Couldn’t open this list just now'),
        h('p', { class: 'lede' }, 'Check your connection and try again.'),
        h('p', {}, h('a', { class: 'button', href: location.pathname, 'data-link': true }, 'Try again')),
      ),
    );
  }
  const drawn = pageHtml(data, address.page);
  if (!drawn) return navigate(`/${address.kind}/${address.slug}`);
  const page = h('div', { class: drawn.cls });
  page.innerHTML = drawn.html;
  await saveReadInPlace(page, rowsOf(data), { me, navigate });
  followLinks(page);
  render(page);
}
