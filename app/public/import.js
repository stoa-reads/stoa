// Bring your books from Goodreads or The StoryGraph. Both let you export your library as a CSV
// file; this page reads it on your device and sends Stoa only the books: title, authors, ISBN,
// which shelf, your rating, what you wrote and when you finished. Books already here are skipped.

import { myShelf, shelfPath } from './shelf-name.js';
import { h, api } from './ui.js';

/** Parses CSV text (quoted fields, doubled quotes, line breaks inside quotes) into rows of strings. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
}

const SHELF = { 'to-read': 'want', 'currently-reading': 'reading', read: 'read' };
const isbnOf = (v = '') => v.replace(/[^0-9Xx]/g, '') || undefined;
const dayOf = (v = '') => {
  const m = v.trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : undefined;
};
const numberOf = (v = '') => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};
const ratingOf = (v = '') => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.min(5, Math.max(0.5, Math.round(n * 2) / 2));
};
/** Goodreads reviews are HTML: keep the words and the paragraph breaks. */
const reviewOf = (v = '') =>
  v
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, '’')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 10000) || undefined;
/** "Dune (Dune, #1)" is "Dune": the series is Goodreads' note, not the title. */
const titleOf = (v = '') => v.replace(/\s*\([^()]*#\s*[\d.]+\)\s*$/, '').trim();
const names = (v = '') =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Turns an export into books for POST /api/me/books/import. Returns { source, books, other }, where
 * other counts books on shelves Stoa doesn't have (like did-not-finish), or null for a file it
 * doesn't recognise.
 */
export function booksFromExport(text) {
  const [head, ...rows] = parseCsv(text);
  if (!head) return null;
  const col = Object.fromEntries(head.map((name, i) => [name.trim(), i]));
  const get = (row, name) => (col[name] === undefined ? '' : (row[col[name]] ?? '').trim());
  let source;
  if ('Exclusive Shelf' in col && 'Title' in col) source = 'Goodreads';
  else if ('Read Status' in col && 'Title' in col) source = 'The StoryGraph';
  else return null;

  const books = [];
  let other = 0;
  for (const row of rows) {
    const status = get(row, source === 'Goodreads' ? 'Exclusive Shelf' : 'Read Status').toLowerCase();
    const shelf = SHELF[status];
    const title = titleOf(get(row, 'Title'));
    if (!title) continue;
    if (!shelf) {
      other++;
      continue;
    }
    const book =
      source === 'Goodreads'
        ? {
            title,
            authors: [get(row, 'Author'), ...names(get(row, 'Additional Authors'))].filter(Boolean).slice(0, 5),
            isbn: isbnOf(get(row, 'ISBN13')) || isbnOf(get(row, 'ISBN')),
            pages: numberOf(get(row, 'Number of Pages')),
            year: numberOf(get(row, 'Original Publication Year')) || numberOf(get(row, 'Year Published')),
            rating: ratingOf(get(row, 'My Rating')),
            note: reviewOf(get(row, 'My Review')),
            finishedOn: dayOf(get(row, 'Date Read')),
          }
        : {
            title,
            authors: names(get(row, 'Authors')).slice(0, 5),
            isbn: isbnOf(get(row, 'ISBN/UID')),
            rating: ratingOf(get(row, 'Star Rating')),
            note: reviewOf(get(row, 'Review')),
            finishedOn: dayOf(get(row, 'Last Date Read')),
          };
    if (book.isbn && book.isbn.length !== 10 && book.isbn.length !== 13) delete book.isbn;
    books.push({ ...book, title: title.slice(0, 200), authors: book.authors.map((a) => a.slice(0, 100)), shelf });
  }
  return { source, books, other };
}

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * Which books in the file are already on your shelf, by the server's own rule (src/reading.js, import): the same
 * title and authors, or the same ISBN. Only for the preview's words; the server still skips them either way.
 */
export function splitKnown(books, mine) {
  const by = (title, b) =>
    `${String(title).toLowerCase().trim()}|${JSON.stringify((b.authors || []).map((a) => String(a).trim()).filter(Boolean))}`;
  // Your shelf shows Stoa's own title for a book it knows ("Deep Work", F2), so the file's "Deep Work: Rules for…"
  // counts by its title before the colon too, as the server's catalog match does.
  const keysOf = (b) => [by(b.title, b), by(String(b.title).split(':')[0], b)];
  const keys = new Set(mine.flatMap(keysOf));
  const isbns = new Set(mine.map((b) => b.isbn).filter(Boolean));
  const fresh = [];
  let known = 0;
  for (const b of books) {
    if (keysOf(b).some((k) => keys.has(k)) || (b.isbn && isbns.has(b.isbn))) known++;
    else {
      fresh.push(b);
      keysOf(b).forEach((k) => keys.add(k));
      if (b.isbn) isbns.add(b.isbn);
    }
  }
  return { fresh, known };
}

/** /me/import */
export function importPage(me, { render }) {
  const status = h('div', { class: 'import-status', role: 'status', 'aria-live': 'polite' });
  const input = h('input', {
    type: 'file',
    accept: '.csv,text/csv',
    id: 'import-file',
    class: 'sr-only',
    onchange: () => input.files[0] && read(input.files[0]),
  });

  // replaceChildren would print a null, so leave the missing parts out.
  const show = (...parts) => status.replaceChildren(...parts.filter(Boolean));

  const pickButton = h('label', { class: 'button file-button', for: 'import-file' }, 'Choose the file');

  async function read(file) {
    show(h('p', { class: 'muted' }, 'Reading the file…'));
    const found = booksFromExport(await file.text());
    if (!found || !found.books.length) {
      show(
        h(
          'p',
          { class: 'error' },
          found
            ? 'There are no books in that file.'
            : 'That doesn’t look like a Goodreads or StoryGraph export. Pick the .csv file the export gave you.',
        ),
      );
      return;
    }
    // Books already on your shelf are counted here, so the button never offers to add nothing (personal sweep F3).
    // If your books can't be read, the file goes as it is and the server skips them, as before.
    const mine = await api('GET', '/api/me/books')
      .then((r) => r.books || [])
      .catch(() => null);
    const { fresh, known } = mine ? splitKnown(found.books, mine) : { fresh: found.books, known: 0 };
    const count = (s) => found.books.filter((b) => b.shelf === s).length;
    const parts = [
      count('want') && `${count('want').toLocaleString()} to read`,
      count('reading') && `${count('reading').toLocaleString()} reading now`,
      count('read') && `${count('read').toLocaleString()} read`,
    ].filter(Boolean);
    const go = h(
      'button',
      {
        type: 'button',
        onclick: async () => {
          go.disabled = true;
          let added = 0;
          let skipped = 0;
          const progress = h('p', { class: 'muted' }, 'Adding…');
          show(progress);
          try {
            for (let i = 0; i < fresh.length; i += 100) {
              const res = await api('POST', '/api/me/books/import', { books: fresh.slice(i, i + 100) });
              added += res.added;
              skipped += res.skipped;
              progress.textContent = `Adding… ${Math.min(i + 100, fresh.length).toLocaleString()} of ${fresh.length.toLocaleString()}`;
            }
            pickButton.hidden = input.hidden = true;
            show(
              h(
                'p',
                { class: 'import-done' },
                h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
                ` Added ${plural(added, 'book')}.`,
              ),
              skipped
                ? h(
                    'p',
                    { class: 'muted' },
                    `${plural(skipped, 'book was', 'books were')} already here, or missing a title, and left out.`,
                  )
                : null,
              h('a', { class: 'button', href: shelfPath(), 'data-link': true }, `See ${myShelf()}`),
            );
          } catch (e) {
            show(
              h('p', { class: 'error' }, e.message),
              added
                ? h(
                    'p',
                    { class: 'muted' },
                    `${plural(added, 'book was', 'books were')} added before that. Try the same file again to add the rest.`,
                  )
                : null,
            );
          }
        },
      },
      known ? `Add ${plural(fresh.length, 'new book')}` : `Add ${plural(fresh.length, 'book')}`,
    );
    // Nothing new in the file: say so, with one way on (Juno, F3).
    // Its file input goes too, so no control is left without its label (Vera, axe label, #517).
    const allKnown = !fresh.length;
    if (allKnown) pickButton.hidden = input.hidden = true;
    show(
      h(
        'div',
        { class: 'import-preview card' },
        h('p', {}, h('strong', {}, `${plural(found.books.length, 'book')} from ${found.source}`)),
        h(
          'p',
          { class: 'muted' },
          `${parts.join(', ')}.${found.other ? ` ${plural(found.other, 'book')} on other shelves, like did-not-finish, stay behind.` : ''}`,
        ),
        allKnown
          ? h(
              'p',
              { class: 'import-known' },
              found.books.length === 1
                ? 'It’s already on your shelf.'
                : `All ${plural(found.books.length, 'book')} are already on your shelf.`,
            )
          : h(
              'p',
              { class: 'muted' },
              // Some already here: how many, in the card, so the button stays one short line (Juno, #517).
              known ? `${known.toLocaleString()} ${known === 1 ? 'is' : 'are'} already on your shelf. ` : '',
              'Your ratings, reviews and the dates you finished come too. Anything already here is skipped.',
            ),
        allKnown ? h('a', { class: 'button', href: shelfPath(), 'data-link': true }, 'Done') : go,
      ),
    );
  }

  render(
    h(
      'section',
      { class: 'narrow import-page' },
      h('p', { class: 'eyebrow' }, h('a', { href: shelfPath(), 'data-link': true }, myShelf())),
      h('h1', {}, 'Bring your books'),
      h(
        'p',
        { class: 'lede' },
        'Move your shelves from Goodreads or The StoryGraph. Your ratings, reviews and dates come along.',
      ),
      h(
        'ol',
        { class: 'import-steps' },
        h(
          'li',
          {},
          h('strong', {}, 'Export your library. '),
          'On Goodreads: My Books, then ',
          h('em', {}, 'Import and export'),
          ', then ',
          h('em', {}, 'Export library'),
          '. On The StoryGraph: ',
          h('em', {}, 'Manage account'),
          ', then ',
          h('em', {}, 'Export StoryGraph library'),
          '. Easiest on a computer.',
        ),
        h('li', {}, h('strong', {}, 'Download the file. '), 'It’s a .csv file, usually in your Downloads.'),
        h('li', {}, h('strong', {}, 'Choose it here. '), 'You’ll see what’s in it before anything is added.'),
      ),
      pickButton,
      input,
      status,
      h(
        'p',
        { class: 'hint' },
        'The file is read on this device. Stoa keeps only the books, privately, unless you make your reading page public.',
      ),
    ),
  );
}
