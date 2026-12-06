// A collection, prize or Best of page in the app (queue item 6): .com's page from the same rows (collections-page.js),
// with its links following the app's mapping and the one status control (F3) working in place for a signed-in reader.

import { h, api, ApiError } from './ui.js';
import { yourShelfIndex, keyOf } from './discover.js';
import { followLinks } from './discover-shell.js';
import { pageHtml, rowsUrl, slotHtml } from './collections-page.js';
import { statusSheet } from './status-control.js';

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
 * The one status control in place on a page drawn from .com's rows (a collection page, or Home's rails): each .sv-ri
 * slot shows where the book is on My Shelf, and a signed-in tap saves it to Want to read, or, for a book already on
 * My Shelf, opens the status sheet, without leaving.
 */
export async function saveReadInPlace(page, rows, { me, navigate }) {
  const mine = me ? await yourShelfIndex() : new Map();
  // Each slot remembers its row and the page's own action, so it can always go back to it (after Remove).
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
    if (!/^\/(?:save|finished)\//.test(a.getAttribute('href')) && !mine.get(s.key)) return navigate(a.getAttribute('href'));
    if (s.slot.getAttribute('aria-busy') === 'true') return;
    s.slot.setAttribute('aria-busy', 'true');
    try {
      const book = await lookUp(s.row.id);
      if (!book) throw new Error('not listed');
      s.key = keyOf(book);
      const entry = mine.get(s.key);
      if (entry) {
        // On My Shelf: the one sheet (F3, as .com's status.js), the four states, Rate it once Read, and Remove with
        // Undo; the row's control follows each change.
        const sheet = statusSheet(fields(book), entry, a, (next) => {
          if (next) mine.set(s.key, next);
          else mine.delete(s.key);
          s.draw();
        });
        // The row's control was drawn again, so focus goes back to the new one.
        sheet.addEventListener('close', () => s.slot.querySelector('.sv-s')?.focus({ preventScroll: true }));
        return;
      }
      // No shelf, as .com saves: a new book goes on Want to read, and one already on your list stays where it is.
      const res = await api('POST', '/api/me/books', fields(book));
      if (res?.book) mine.set(s.key, res.book);
      draw(s);
    } catch {
      // The app's own Save page says what went wrong and offers to try again.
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
