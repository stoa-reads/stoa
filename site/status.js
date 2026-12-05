// One status control on every book (UX audit F3, Nov 28; Juno's mock 3, status-sheet-375.png).
//
// Every card, row and book page carries one link, "Want to read", to this site's /save/<id>. Signed out, it is just
// that link: sign in, and the book goes on My Shelf. Signed in here:
//   - a book not on My Shelf: one tap saves it to Want to read, in place, and the control shows that state;
//   - a book on My Shelf: the control shows its state, Want to read, Reading now, Read or Didn't finish, with a chevron,
//     and a tap opens one sheet: the four states, the rating once it is Read, Suggest to {Club}, Remove from My Shelf.
// Three state words and Didn't finish, nothing else: "Saved" is gone, and "Next up" is only the order of Want to read
// on My Shelf. A rating is the member's own: only their /api/me/books carries it (no-store), and only they see it.
// No libraries; no inline styles beyond the custom properties CSP allows through CSSOM (style-src 'self').

import { stars } from './read-it.js';
import { ratingWords } from './onboarding/stars.js';

/** The states, in the sheet's order, and the words the control shows for each. */
export const STATES = [
  ['want', 'Want to read'],
  ['reading', 'Reading now'],
  ['read', 'Read'],
  ['dnf', 'Didn’t finish'],
];
export const stateWord = (shelf) => (STATES.find(([k]) => k === shelf) || STATES[0])[1];

const BOOKMARK = 'M7 4h10v16l-5-3.5L7 20z';
const CHECK = 'M4 12.5l5 5L20 6.5';
const SAVE = 'a[href*="stoareads.app/save/"], a[href^="/save/"], a[data-st]';
const NS = 'http://www.w3.org/2000/svg';
/** How long Remove's Undo stays (Juno, #730). */
export const UNDO_MS = 6000;

/** "Zero to One" from "Zero to One: Notes on Startups". */
const shortTitle = (t) => String(t || '').split(':')[0].trim();
/** "Nov 23", or "Nov 23, 2025" for another year. */
export function sinceLine(addedAt, now = new Date()) {
  const d = addedAt ? new Date(addedAt) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const o = { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) };
  return `On My Shelf since ${d.toLocaleDateString('en-US', o)}`;
}
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const norm = (x) => String(x || '').trim().toLowerCase();
/** The same book as the app matches one: the title in any case and the first author, or the short title (a card saves "SPQR"). */
export const sameBook = (a, b) =>
  norm(a.authors?.[0]) === norm(b.authors?.[0]) && (norm(a.title) === norm(b.title) || norm(shortTitle(a.title)) === norm(shortTitle(b.title)));

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
};
const chevron = () => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', 'st-v');
  s.setAttribute('viewBox', '0 0 12 12');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', 'M2 4l4 4 4-4');
  s.append(p);
  return s;
};

/**
 * Wires every Want to read on the page. `myBooks()` is the member's own list (one shared read of /api/me/books),
 * `bookFor(id)` the book's title, authors and year from app-books.json.
 */
export function initStatus({ signedIn, myBooks, bookFor, signOutHere }) {
  const send = async (method, path, body) => {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) signOutHere();
    if (!res.ok) throw new Error(String(res.status));
    return res.status === 204 ? {} : res.json();
  };
  /** The member's books as the page knows them; a write here keeps it current. */
  let list = null;
  const mine = () => (list ??= myBooks().then((b) => [...b]).catch(() => []));
  const books = new Map(); // catalog id -> { title, authors, year }
  const book = async (id) => {
    if (!books.has(id)) books.set(id, await bookFor(id));
    return books.get(id);
  };
  const entryFor = async (id) => {
    const b = await book(id);
    return b ? (await mine()).find((e) => sameBook(e, b)) || null : null;
  };
  const setEntry = async (id, entry) => {
    const b = await book(id);
    const all = await mine();
    const at = all.findIndex((e) => (entry ? e.id === entry.id : false) || (b && sameBook(e, b)));
    if (at >= 0) all.splice(at, 1);
    if (entry) all.push(entry);
  };

  const idOf = (a) => a.dataset.st || new URL(a.href).pathname.split('/')[2];
  const controls = (id) => [...document.querySelectorAll(SAVE)].filter((a) => idOf(a) === id);
  const labelOf = (a) => a.querySelector('span') || [...a.childNodes].reverse().find((n) => n.nodeType === 3);
  const nameOf = (a) => (a.dataset.stName ??= (a.getAttribute('aria-label') || '').replace(/^Want to read\s*/, '').trim());

  /** The control for a book: its state on My Shelf, or Want to read for one that isn't. */
  const paint = (a, entry) => {
    const id = idOf(a);
    a.dataset.st = id;
    a.dataset.stHref ??= a.getAttribute('href');
    const name = nameOf(a);
    const label = labelOf(a);
    const icon = a.querySelector('svg:not(.st-v) path');
    a.querySelector('.st-v')?.remove();
    a.classList.remove('st-read');
    if (!entry) {
      if (label) label.textContent = label.nodeType === 3 ? ' Want to read' : 'Want to read';
      a.setAttribute('href', a.dataset.stHref);
      a.classList.remove('save-done', 'is-saved', 'st-on');
      a.removeAttribute('aria-haspopup');
      a.setAttribute('aria-label', `Want to read ${name}`);
      icon?.setAttribute('d', BOOKMARK);
      return;
    }
    const word = stateWord(entry.shelf);
    if (label) label.textContent = label.nodeType === 3 ? ` ${word}` : word;
    a.append(chevron());
    a.setAttribute('href', '/me/shelf');
    a.classList.add('save-done', 'is-saved', 'st-on');
    if (entry.shelf === 'read') a.classList.add('st-read');
    a.setAttribute('aria-haspopup', 'dialog');
    a.setAttribute('aria-label', `${word}: ${name}. Change`);
    icon?.setAttribute('d', entry.shelf === 'read' ? CHECK : BOOKMARK);
  };
  const paintAll = (id, entry) => controls(id).forEach((a) => paint(a, entry));

  // After a load, and after search draws rows (stoa:rows), each book on My Shelf shows its state. One read of the list;
  // if it fails the controls stay Want to read and still work.
  const mark = async () => {
    if (!signedIn()) return;
    const links = [...document.querySelectorAll(SAVE)].filter((a) => !a.dataset.st);
    if (!links.length) return;
    const all = await mine();
    if (!all.length) return;
    for (const a of links) {
      const id = idOf(a);
      const b = await book(id);
      const entry = b && all.find((e) => sameBook(e, b));
      if (entry) paint(a, entry);
      else a.dataset.st = id;
    }
  };
  mark().catch(() => {});
  document.addEventListener('stoa:rows', () => mark().catch(() => {}));

  const changed = (kind) => document.dispatchEvent(new CustomEvent('stoa:shelf-changed', { detail: { kind } }));

  addEventListener('click', async (e) => {
    const a = e.target.closest?.(SAVE);
    if (!a || !signedIn() || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    if (a.getAttribute('aria-busy')) return;
    const id = idOf(a);
    const fallback = a.dataset.stHref || a.href;
    a.setAttribute('aria-busy', 'true');
    try {
      const entry = await entryFor(id);
      if (entry) return void openSheet(a, id, entry);
      const b = await book(id);
      if (!b) throw new Error('not on the list');
      // R3-78: the control keeps the room it had, so nothing next to it jumps.
      if (a.getClientRects().length && !a.style.minWidth) a.style.minWidth = `${a.getBoundingClientRect().width}px`;
      const res = await send('POST', '/api/me/books', b);
      await setEntry(id, res.book);
      paintAll(id, res.book);
      // My Shelf's For you cards (R3-34): the shelf loads again, and the book is in Want to read.
      changed('save');
    } catch {
      location.href = fallback;
    } finally {
      a.removeAttribute('aria-busy');
    }
  });

  // ---- The sheet ---------------------------------------------------------------------------------------------
  let clubs = null;
  // The clubs module loads only when a sheet opens; a member in no club gets no Suggest row.
  const clubList = () => (clubs ??= import('./my-clubs.js').then(async (m) => ({ m, cs: await m.fetchClubsReading() })).catch(() => ({ cs: [] })));
  let css = null;
  const styles = () =>
    (css ??= new Promise((resolve) => {
      if (document.querySelector('link[href="/css/status.css"]')) return resolve();
      const l = el('link', { rel: 'stylesheet', href: '/css/status.css' });
      l.addEventListener('load', resolve);
      l.addEventListener('error', resolve);
      document.head.append(l);
    }));

  // Remove takes one tap, so it has an Undo (Juno, #730): a Read book's laurels and date would otherwise be lost. The bar
  // is fixed to the foot of the window, so nothing on the page moves, and a screen reader hears it (aria-live).
  let toast = null;
  let toastTimer = null;
  const notice = (text, undo) => {
    if (!toast) {
      toast = el('div', { class: 'st-toast', role: 'status', 'aria-live': 'polite' });
      document.body.append(toast);
    }
    clearTimeout(toastTimer);
    toast.replaceChildren(el('span', {}, text));
    if (undo) toast.append(el('button', { type: 'button', class: 'st-link', onclick: undo }, 'Undo'));
    toast.hidden = false;
    toastTimer = setTimeout(() => {
      toast.hidden = true;
      toast.replaceChildren();
    }, UNDO_MS);
  };
  const undoRemove = (id, b, was) =>
    notice('Removed from My Shelf.', async () => {
      clearTimeout(toastTimer);
      try {
        // Back as it was: its shelf, its rating, its finished date and note (the app keeps a rating only on Read).
        const keep = { shelf: was.shelf, ...(was.rating ? { rating: was.rating } : {}), ...(was.finishedOn ? { finishedOn: was.finishedOn } : {}), ...(was.note ? { note: was.note } : {}) };
        const res = await send('POST', '/api/me/books', { ...b, ...keep });
        await setEntry(id, res.book);
        paintAll(id, res.book);
        changed('save');
        notice(`Back on My Shelf, in ${stateWord(res.book.shelf)}.`);
      } catch {
        notice('We couldn’t undo that. Check your connection and try again.');
      }
    });

  const openSheet = async (opener, id, entry) => {
    await styles();
    document.querySelector('dialog.st-sheet')?.close();
    const b = (await book(id)) || { title: entry.title, authors: entry.authors };
    const msg = el('p', { class: 'st-msg', role: 'status' });
    const say = (text, undo) => {
      msg.replaceChildren(text);
      if (undo) msg.append(' ', el('button', { type: 'button', class: 'st-link', onclick: undo }, 'Undo'));
    };
    const fail = () => say('That didn’t save. Check your connection and try again.');
    const write = async (fields) => {
      const { book: next } = await send('PATCH', `/api/me/books/${encodeURIComponent(entry.id)}`, fields);
      entry = next;
      await setEntry(id, entry);
      paintAll(id, entry);
    };

    const nextBox = el('div', { class: 'st-nx-box' });
    // The rating, under Read, once the book is Read: five laurels, only the member sees it.
    const rateBox = el('div', { class: 'st-rate' });
    const drawRate = () => {
      rateBox.replaceChildren();
      if (entry.shelf !== 'read') return;
      const r = entry.rating || null;
      // The level's words, then one quiet line that the rating is private (Juno, #730).
      const words = el('p', { class: 'st-rate-w' }, r ? ratingWords(r) : 'How was it?');
      const group = stars(r ? r * 2 : 0, async (halves) => {
        const was = entry.rating ?? null;
        words.textContent = 'Saving…';
        try {
          await write({ rating: halves / 2 });
          words.textContent = ratingWords(halves / 2);
          changed('rate');
        } catch {
          entry = { ...entry, rating: was };
          drawRate();
          fail();
        }
      });
      rateBox.append(group, words, el('p', { class: 'st-rate-n' }, 'Only you see your rating.'));
    };

    const radios = STATES.map(([k, word]) => {
      const input = el('input', { type: 'radio', name: 'st-s', value: k, class: 'st-r' });
      input.checked = entry.shelf === k;
      const row = el('label', { class: 'st-o' }, input, el('span', { class: 'st-ow' }, word));
      return { k, input, row };
    });
    const group = el('div', { class: 'st-opts', role: 'radiogroup', 'aria-labelledby': 'st-h' });
    for (const { k, row } of radios) {
      group.append(row);
      if (k === 'read') group.append(rateBox);
    }
    group.addEventListener('change', async (e) => {
      const to = e.target.value;
      const from = entry.shelf;
      if (!to || to === from) return;
      msg.replaceChildren();
      try {
        await write(to === 'read' ? { shelf: 'read', finishedOn: todayLocal() } : { shelf: to });
        drawRate();
        changed(to === 'read' ? 'read' : 'move');
        if (to === 'read') drawNext();
        else nextBox.replaceChildren();
      } catch {
        radios.forEach((r) => (r.input.checked = r.k === from));
        fail();
      }
    });
    drawRate();

    // Read next (Nov 29): once the book is marked Read here, one book to pick up next and why (read-next.js). Its
    // candidates are the book's More like this neighbours; a book already on My Shelf is skipped, here on the page.
    const drawNext = async () => {
      try {
        const { candidatesFor, pickNext } = await import('./read-next.js');
        const cands = await candidatesFor(id);
        if (!cands.length) return;
        const all = await mine();
        const have = new Set();
        for (const [nid] of cands) {
          const nb = await book(nid);
          if (!nb || all.some((e) => sameBook(e, nb))) have.add(nid);
        }
        const pick = pickNext(cands, { self: id, onShelf: (nid) => have.has(nid) });
        if (!pick || entry.shelf !== 'read') return;
        const [nid, why, , src] = pick;
        const nb = await book(nid);
        const href = `/book/${encodeURIComponent(nid)}`;
        // A cover that fails to load leaves, rather than showing a broken image.
        const cover = (src, href) => {
          const img = el('img', { src, alt: '', width: '48', height: '72', loading: 'lazy', decoding: 'async' });
          const a = el('a', { class: 'st-nx-cv', href, tabindex: '-1', 'aria-hidden': 'true' }, img);
          img.addEventListener('error', () => a.remove());
          return a;
        };
        const add = el('button', { type: 'button', class: 'st-act st-nx-add' }, 'Want to read');
        add.addEventListener('click', async () => {
          add.disabled = true;
          try {
            const res = await send('POST', '/api/me/books', nb);
            await setEntry(nid, res.book);
            paintAll(nid, res.book);
            changed('save');
            add.textContent = 'On Want to read';
          } catch {
            add.disabled = false;
            fail();
          }
        });
        nextBox.replaceChildren(
          el(
            'section',
            { class: 'st-nx', 'aria-labelledby': 'st-nx-h' },
            el('h3', { class: 'st-nx-h', id: 'st-nx-h' }, 'Read next'),
            el(
              'div',
              { class: 'st-nx-b' },
              src ? cover(src, href) : null,
              el(
                'div',
                { class: 'st-nx-tx' },
                el('a', { class: 'st-nx-t', href }, shortTitle(nb.title)),
                nb.authors?.length ? el('p', { class: 'st-nx-by' }, nb.authors.join(', ')) : null,
                why ? el('p', { class: 'st-nx-why' }, why) : null,
                add,
              ),
            ),
          ),
        );
      } catch {}
    };

    const more = el('ul', { class: 'st-more', role: 'list' });
    // Suggest to {Club} (F7): here, not under the book page's buttons; only for a reader in a club.
    clubList()
      .then(async ({ m, cs }) => {
        if (!cs.length) return;
        const { possessive } = m;
        const api = m.comClubSuggest(cs);
        const held = await api.where(b).catch(() => new Set());
        for (const c of cs) {
          const has = held.has(c.memberId);
          const btn = el('button', { type: 'button', class: 'st-act', disabled: has }, has ? `On ${possessive(c.club)} shelf` : `Suggest to ${c.club}`);
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            const r = await api.send(b, c).catch(() => ({ ok: false, body: {} }));
            if (r.ok) {
              btn.textContent = `Suggested to ${c.club}`;
              say(`Suggested to ${c.club}.`, async () => {
                const u = await api.undo(c, r.body.bookId).catch(() => ({ ok: false }));
                say(u.ok ? `Taken back from ${c.club}.` : 'We couldn’t undo that.');
                if (u.ok) {
                  btn.textContent = `Suggest to ${c.club}`;
                  btn.disabled = false;
                }
              });
            } else if (r.status === 409) {
              btn.textContent = `On ${possessive(c.club)} shelf`;
            } else {
              btn.disabled = false;
              say(r.body?.error || 'We couldn’t suggest that. Try again.');
            }
          });
          more.prepend(el('li', {}, btn));
        }
      })
      .catch(() => {});
    const remove = el('button', { type: 'button', class: 'st-act st-rm' }, 'Remove from My Shelf');
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      try {
        const was = entry;
        await send('DELETE', `/api/me/books/${encodeURIComponent(entry.id)}`);
        await setEntry(id, null);
        paintAll(id, null);
        changed('remove');
        dlg.close();
        undoRemove(id, b, was);
      } catch {
        remove.disabled = false;
        fail();
      }
    });
    more.append(el('li', { class: 'st-gap' }, remove));

    const since = sinceLine(entry.addedAt);
    const dlg = el(
      'dialog',
      { class: 'st-sheet', 'aria-labelledby': 'st-h' },
      el('span', { class: 'st-grab', 'aria-hidden': 'true' }),
      el('h2', { id: 'st-h', class: 'st-h', tabindex: '-1' }, shortTitle(b.title)),
      since ? el('p', { class: 'st-since' }, since) : null,
      group,
      // Read next sits outside the radio group, under "Didn’t finish" and above Remove (Juno on #738); it is empty
      // until the book is marked Read here.
      nextBox,
      more,
      msg,
      el('button', { type: 'button', class: 'st-x', 'aria-label': 'Close', onclick: () => dlg.close() }, '×'),
    );
    dlg.addEventListener('click', (ev) => ev.target === dlg && dlg.close()); // the scrim
    dlg.addEventListener('close', () => {
      dlg.remove();
      (opener.isConnected ? opener : controls(id)[0])?.focus({ preventScroll: true });
    });
    // Drag the grab bar down to close (phone), as My Shelf's sheet.
    let y0 = null;
    dlg.addEventListener('pointerdown', (ev) => ev.target.closest('.st-grab') && (y0 = ev.clientY));
    dlg.addEventListener('pointerup', (ev) => {
      if (y0 !== null && ev.clientY - y0 > 60) dlg.close();
      y0 = null;
    });
    document.body.append(dlg);
    // From 600 px: a popover under the control (or over it, near the foot of the window); a phone keeps the bottom sheet.
    if (innerWidth >= 600 && opener.getClientRects().length) {
      dlg.classList.add('st-pop');
      const r = opener.getBoundingClientRect();
      dlg.style.setProperty('--st-left', `${Math.round(Math.max(8, Math.min(r.left, innerWidth - 8 - 336)))}px`);
      dlg.style.setProperty('--st-top', `${Math.round(r.bottom + 4)}px`);
    }
    dlg.showModal();
    if (dlg.classList.contains('st-pop')) {
      const box = dlg.getBoundingClientRect();
      if (box.bottom > innerHeight - 8) {
        const r = opener.getBoundingClientRect();
        dlg.style.setProperty('--st-top', `${Math.round(Math.max(8, r.top - 4 - box.height))}px`);
      }
    }
    dlg.querySelector('.st-h').focus({ preventScroll: true });
  };
}
