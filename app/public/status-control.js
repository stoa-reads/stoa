// One status control on a club's book (UX audit S6, Nov 28; the app's side of F3, Juno's mock 3).
//
// A club book used to show "Add to My Shelf" even when the book was already in your Reading now, and a tap then moved
// it back to Want to read (the POST moves a book it already has). Now the button shows where the book is on My Shelf:
//   - not on My Shelf: "Want to read", and one tap puts it there, in place; a book the club has already read opens
//     the sheet instead, with nothing chosen, since you most likely read it with the club (Juno on #720);
//   - on My Shelf: its state, Want to read, Reading now, Read or Didn't finish, with a chevron, and a tap opens one
//     sheet: the four states, "Rate it" once it is Read, then Remove from My Shelf (with Undo).
// Three state words and Didn't finish, nothing else. Suggest to {Club} isn't here: the book is already the club's.
// Your rating and your shelf are yours: only your own /api/me/books is read, and nothing here shows them to anyone else.

import { h, api } from './ui.js';
import { myShelf, shelfPath } from './shelf-name.js';

/** The states, in the sheet's order, and the words the control shows for each. */
export const STATES = [
  ['want', 'Want to read'],
  ['reading', 'Reading now'],
  ['read', 'Read'],
  ['dnf', 'Didn’t finish'],
];
export const stateWord = (shelf) => (STATES.find(([k]) => k === shelf) || STATES[0])[1];

const norm = (x) =>
  String(x || '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const shortTitle = (t) => norm(String(t || '').split(':')[0]);

/**
 * The same book as the server matches one (src/reading.js POST /api/me/books): the Open Library key, or the title in
 * any case with the first author; a club's "SPQR" also finds your "SPQR: A History of Ancient Rome".
 */
export function sameBook(a, b) {
  if (!a || !b) return false;
  if (a.openLibraryKey && b.openLibraryKey && a.openLibraryKey === b.openLibraryKey) return true;
  if (norm(a.authors?.[0]) !== norm(b.authors?.[0])) return false;
  return norm(a.title) === norm(b.title) || shortTitle(a.title) === shortTitle(b.title);
}

/** "On My Shelf since Nov 23", or "… Nov 23, 2025" for another year. */
export function sinceLine(addedAt, now = new Date()) {
  const d = addedAt ? new Date(addedAt) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const o = { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) };
  return `On ${myShelf()} since ${d.toLocaleDateString('en-US', o)}`;
}

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// One read of your books per page; every write here keeps it current, and every control for the same book repaints.
let list = null;
const mine = () =>
  (list ??= api('GET', '/api/me/books')
    .then((r) => [...(r?.books || [])])
    .catch(() => []));
/** Forget the read (tests, and a sign-out that keeps the page). */
export const forgetMine = () => (list = null);
const controls = new Set();
const entryFor = async (book) => (await mine()).find((e) => sameBook(e, book)) || null;
const setEntry = async (book, entry) => {
  const all = await mine();
  const at = all.findIndex((e) => sameBook(e, book) || (entry && e.id === entry.id));
  if (at >= 0) all.splice(at, 1);
  if (entry) all.push(entry);
  for (const c of [...controls]) {
    if (!c.button.isConnected) controls.delete(c);
    else if (sameBook(c.book, book)) c.paint(entry);
  }
};

/** What the club's book sends when it goes on My Shelf. */
const bodyOf = (book) => ({
  title: book.title,
  authors: book.authors,
  year: book.year,
  coverUrl: book.coverUrl,
  openLibraryKey: book.openLibraryKey,
  isbn: book.isbn,
  pages: book.pages,
});

const svg = (cls, viewBox, d) => {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', cls);
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
};
const BOOKMARK = 'M7 4h10v16l-5-3.5L7 20z';
const CHECK = 'M4 12.5l5 5L20 6.5';

/** The control for one club book. It draws "Want to read" at once and shows the book's state once your list is in. */
export function statusControl(book) {
  const shortName = String(book.title || '')
    .split(':')[0]
    .trim();
  const label = h('span', { class: 'st-w' }, 'Want to read');
  const icon = svg('st-i', '0 0 24 24', BOOKMARK);
  const button = h('button', { type: 'button', class: 'secondary small keep-book st-ctl' }, icon, label);
  let entry = null;
  const pastRead = book.status === 'read';
  const paint = (next) => {
    entry = next;
    button.querySelector('.st-v')?.remove();
    button.classList.toggle('st-on', !!entry);
    button.classList.toggle('st-read', entry?.shelf === 'read');
    icon.querySelector('path').setAttribute('d', entry?.shelf === 'read' ? CHECK : BOOKMARK);
    if (!entry && pastRead) {
      // A past club read opens the sheet first, so it says so: "Add to My Shelf" and a chevron (Juno on #720).
      label.textContent = `Add to ${myShelf()}`;
      button.append(svg('st-v', '0 0 12 12', 'M2 4l4 4 4-4'));
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-label', `Add ${shortName} to ${myShelf()}`);
      return;
    }
    if (!entry) {
      label.textContent = 'Want to read';
      button.removeAttribute('aria-haspopup');
      button.setAttribute('aria-label', `Want to read ${shortName}`);
      return;
    }
    const word = stateWord(entry.shelf);
    label.textContent = word;
    button.append(svg('st-v', '0 0 12 12', 'M2 4l4 4 4-4'));
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-label', `${word}: ${shortName}. Change`);
  };
  paint(null);
  const control = { book, button, paint };
  controls.add(control);
  entryFor(book)
    .then((e) => e && paint(e))
    .catch(() => {});

  const said = h('p', { class: 'form-status error st-err', role: 'status' });
  button.addEventListener('click', async () => {
    if (button.getAttribute('aria-busy')) return;
    said.textContent = '';
    button.setAttribute('aria-busy', 'true');
    try {
      const now = entry || (await entryFor(book));
      if (now) return void statusSheet(book, now, button);
      // A book the club has read: members mostly read it with the club, and its review needs Read, so the first tap
      // opens the sheet with nothing chosen rather than saving Want to read (Juno on #720).
      if (pastRead) return void statusSheet(book, null, button);
      // The control keeps the room it had, so nothing next to it jumps.
      if (button.getClientRects().length) button.style.minWidth = `${Math.ceil(button.getBoundingClientRect().width)}px`;
      const { book: added } = await api('POST', '/api/me/books', { ...bodyOf(book), shelf: 'want' });
      await setEntry(book, added);
    } catch (err) {
      said.textContent = err?.message || 'That didn’t save. Check your connection and try again.';
      button.after(said);
    } finally {
      button.removeAttribute('aria-busy');
    }
  });
  return button;
}

/** The one sheet: the four states, Rate it once Read, then Remove from My Shelf. `onChange(entry)` hears each change. */
export function statusSheet(book, entry, opener, onChange) {
  document.querySelector('dialog.st-sheet')?.remove();
  const msg = h('p', { class: 'st-msg', role: 'status', 'aria-live': 'polite' });
  const say = (text, undo) => {
    msg.replaceChildren(text);
    if (undo) msg.append(' ', h('button', { type: 'button', class: 'link-button st-undo', onclick: undo }, 'Undo'));
  };
  const fail = (err) => say(err?.message || 'That didn’t save. Check your connection and try again.');

  const rate = h('p', { class: 'st-rate' });
  const since = h('p', { class: 'st-since muted' });
  const draw = () => {
    since.textContent = entry ? sinceLine(entry.addedAt) : '';
    since.hidden = !since.textContent;
    rate.replaceChildren();
    if (entry?.shelf === 'read')
      rate.append(
        h(
          'a',
          { href: `${shelfPath()}/${encodeURIComponent(entry.id)}`, 'data-link': true },
          entry.rating ? 'Your rating and notes' : 'Rate it',
        ),
        h('span', { class: 'muted' }, ' (only you see your rating)'),
      );
    rate.hidden = !rate.childElementCount;
    for (const r of radios) r.input.checked = entry?.shelf === r.k;
    remove.hidden = !entry;
  };

  const radios = STATES.map(([k, word]) => {
    const input = h('input', { type: 'radio', name: 'st-s', value: k, class: 'st-r' });
    return { k, input, row: h('label', { class: 'st-o' }, input, h('span', {}, word)) };
  });
  const group = h('div', { class: 'st-opts', role: 'radiogroup', 'aria-labelledby': 'sheet-title' });
  for (const { k, row } of radios) {
    group.append(row);
    if (k === 'read') group.append(rate);
  }
  group.addEventListener('change', async (e) => {
    const to = e.target.value;
    const from = entry?.shelf;
    if (!to || to === from) return;
    msg.replaceChildren();
    try {
      const fields = to === 'read' ? { shelf: 'read', finishedOn: todayLocal() } : { shelf: to };
      const { book: next } = entry
        ? await api('PATCH', `/api/me/books/${encodeURIComponent(entry.id)}`, fields)
        : await api('POST', '/api/me/books', { ...bodyOf(book), ...fields });
      entry = next;
      await setEntry(book, entry);
      onChange?.(entry);
      draw();
    } catch (err) {
      draw();
      fail(err);
    }
  });

  const remove = h('button', { type: 'button', class: 'link-button danger-link st-rm' }, `Remove from ${myShelf()}`);
  remove.addEventListener('click', async () => {
    remove.disabled = true;
    const was = entry;
    try {
      await api('DELETE', `/api/me/books/${encodeURIComponent(was.id)}`);
      entry = null;
      await setEntry(book, null);
      onChange?.(null);
      draw();
      // Undo puts it back as it was: its shelf, rating, date and note.
      say(`Removed from ${myShelf()}.`, async () => {
        try {
          const keep = {
            shelf: was.shelf,
            ...(was.rating ? { rating: was.rating } : {}),
            ...(was.finishedOn ? { finishedOn: was.finishedOn } : {}),
            ...(was.note ? { note: was.note } : {}),
          };
          const { book: back } = await api('POST', '/api/me/books', { ...bodyOf(book), ...keep });
          entry = back;
          await setEntry(book, entry);
          onChange?.(entry);
          draw();
          say(`Back on ${myShelf()}, in ${stateWord(back.shelf)}.`);
        } catch (err) {
          fail(err);
        }
      });
    } catch (err) {
      fail(err);
    } finally {
      remove.disabled = false;
    }
  });

  const sheet = h(
    'dialog',
    { class: 'sheet st-sheet', 'aria-labelledby': 'st-title' },
    h(
      'div',
      { class: 'sheet-body' },
      h('span', { class: 'sheet-grip', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        h(
          'h2',
          { id: 'st-title' },
          String(book.title || '')
            .split(':')[0]
            .trim(),
        ),
        h('button', { type: 'button', class: 'sheet-close', 'aria-label': 'Close', onclick: () => sheet.close() }, '×'),
      ),
      since,
      group,
      h('p', { class: 'st-more' }, remove),
      msg,
    ),
  );
  group.setAttribute('aria-labelledby', 'st-title');
  draw();
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
    // Rate it leaves the page: the club book's own sheet under this one closes too.
    else if (e.target.closest('a[data-link]')) document.querySelectorAll('dialog.sheet').forEach((d) => d.close());
  });
  sheet.addEventListener('close', () => {
    sheet.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
  document.body.append(sheet);
  sheet.showModal();
  return sheet;
}
