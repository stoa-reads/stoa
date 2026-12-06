// "Suggest to a club" in My Shelf's book sheet (Seph 20:04 UTC Nov 24: suggesting was cut off from My Shelf; Juno's spec
// 20:08 UTC Nov 24). A row right after "Open book page", on every shelf, only for a reader in a club:
//   - one club: "Suggest to {Club}", one tap;
//   - two or more: "Suggest to a club" opens a picker in the sheet. Each club is a 44px row with its tile (its image, or
//     its initial) and its name; a club that already has the book shows a check and "On {Club}'s shelf", disabled, not
//     hidden. Back returns to the book's sheet.
// After a suggestion the row reads "Suggested to {Club}", with Undo in the line under it (the sheet is modal, so the
// page's own Undo bar would sit under it; the rating's line does the same, R3-95).
//
// The host passes `clubs` (library.js's `site.clubSuggest`):
//   list() -> Promise<[{ memberId, club, image }]>           the reader's own clubs (GET /api/me/clubs-reading)
//   where(book) -> Promise<Set<memberId>>                     the clubs already holding it (GET /api/me/suggest/where)
//   send(book, club) -> Promise<{ ok, status, body }>         POST /api/me/suggest
//   undo(club, bookId) -> Promise<{ ok, body }>               DELETE /api/me/suggest/:bookId
// Only the book's own details go (title, authors, year, ISBN, cover): never its rating, note, dates or which shelf it was on.

import { h } from '../onboarding/dom.js';

/** "Porch’s", "Books & Bourbon’s", "Readers’". */
export const possessive = (name) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);

/** The row's label for these clubs. */
export const suggestLabel = (clubs) => (clubs.length === 1 ? `Suggest to ${clubs[0].club}` : 'Suggest to a club');

/** Only this site's own image path (the app's /api/brand/club/…), never another host's. */
const ownImage = (src) => typeof src === 'string' && src.startsWith('/') && !/^\/[/\\]/.test(src);

/** A club's tile: its image, or its initial. */
export function clubTile(c) {
  const t = ownImage(c.image)
    ? h('img', { class: 'lib-club-tile', src: c.image, alt: '', width: 32, height: 32, decoding: 'async' })
    : h('span', { class: 'lib-club-tile' }, String(c.club || '?').trim().charAt(0).toUpperCase());
  t.setAttribute('aria-hidden', 'true');
  return t;
}

const CHECK =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const check = () => {
  const s = h('span', { class: 'lib-club-check' });
  s.innerHTML = CHECK;
  return s;
};

/**
 * The sheet's row, as an <li>, or null for a reader in no club. `body` is the sheet's body, which the picker takes over
 * while it is open; `onDone(club)` runs after a suggestion lands (the host may keep a toast of its own).
 */
export function clubSuggestRow(book, clubs, list, { body, onDone = () => {} } = {}) {
  if (!clubs || !Array.isArray(list) || !list.length) return null;
  // The book's own details, so the club's shelf shows its real cover: never a rating, note, date or which shelf.
  const forBook = {
    title: book.title,
    authors: book.authors || [],
    year: book.year ?? undefined,
    isbn: book.isbn || undefined,
    coverUrl: book.coverUrl || undefined,
    openLibraryKey: book.openLibraryKey || undefined,
  };
  let held = new Set(); // memberIds whose club already has it
  const button = h('button', { type: 'button', class: 'lib-act lib-club-act', 'aria-haspopup': list.length > 1 ? 'true' : null }, suggestLabel(list));
  const line = h('p', { class: 'lib-club-line', role: 'status' });
  const li = h('li', { class: 'lib-club-li' }, button, line);

  const say = (text, undo) => {
    line.replaceChildren(...(text ? [text] : []));
    if (undo) {
      const u = h(
        'button',
        {
          type: 'button',
          class: 'lib-text lib-club-undo',
          onclick: async () => {
            u.disabled = true;
            const r = await undo().catch(() => ({ ok: false, body: {} }));
            if (r.ok) {
              reset();
              say(`Taken back from ${r.club}.`);
            } else say(r.body?.error || 'We couldn’t undo that.');
          },
        },
        'Undo',
      );
      line.append(...(text ? [' '] : []), u);
    }
  };
  const reset = () => {
    button.disabled = false;
    button.classList.remove('lib-club-held');
    if (list.length > 1) button.setAttribute('aria-haspopup', 'true');
    button.textContent = suggestLabel(list);
  };
  const landed = (c, text) => {
    button.disabled = true;
    button.textContent = text;
  };
  // Every club holding it already: the row says so before any tap, and opens no picker (Juno, #721).
  const onShelves = () => (list.length === 1 ? `On ${possessive(list[0].club)} shelf` : 'On your clubs’ shelves');
  const allHeld = () => {
    button.disabled = true;
    button.classList.add('lib-club-held');
    button.removeAttribute('aria-haspopup');
    button.replaceChildren(check(), onShelves());
  };
  const mark = () => {
    if (list.every((c) => held.has(c.memberId))) allHeld();
  };

  const suggest = async (c) => {
    const r = await clubs.send(forBook, c).catch(() => ({ ok: false, status: 0, body: {} }));
    if (r.ok) {
      landed(c, `Suggested to ${c.club}`);
      held.add(c.memberId);
      say('', async () => {
        const u = await clubs.undo(c, r.body.bookId);
        if (u.ok) held.delete(c.memberId);
        return { ...u, club: c.club };
      });
      onDone(c);
    } else if (r.status === 409) {
      held.add(c.memberId);
      if (list.every((x) => held.has(x.memberId))) allHeld();
      else landed(c, `On ${possessive(c.club)} shelf`);
    } else say(r.body?.error || 'We couldn’t suggest that. Try again.');
  };

  // Two or more clubs: the picker, in the sheet's own body; Back returns to the book.
  const picker = () => {
    const kept = [...body.childNodes];
    const back = () => {
      body.replaceChildren(...kept);
      button.focus({ preventScroll: true });
    };
    const rows = list.map((c) => {
      const has = held.has(c.memberId);
      const b = h(
        'button',
        {
          type: 'button',
          class: 'lib-club-pick',
          disabled: has || null,
          onclick: async () => {
            for (const x of ul.querySelectorAll('button')) x.disabled = true;
            back();
            await suggest(c);
          },
        },
        clubTile(c),
        // The name, and under it "On {Club}'s shelf" when it's there: a long name never breaks inside a word (320).
        h(
          'span',
          { class: 'lib-club-text' },
          h('span', { class: 'lib-club-name' }, c.club),
          has ? h('span', { class: 'lib-club-has' }, check(), `On ${possessive(c.club)} shelf`) : null,
        ),
      );
      return h('li', {}, b);
    });
    const ul = h('ul', { class: 'lib-club-list', role: 'list' }, ...rows);
    const head = h(
      'div',
      { class: 'lib-club-head' },
      h('button', { type: 'button', class: 'lib-text lib-club-back', onclick: back }, '‹ Back'),
      h('h2', { class: 'lib-sheet-h', id: 'lib-sheet-h', tabindex: '-1' }, 'Suggest to a club'),
    );
    body.replaceChildren(head, h('p', { class: 'lib-club-for' }, book.title), ul);
    (ul.querySelector('button:not([disabled])') || head.querySelector('button')).focus({ preventScroll: true });
  };

  button.addEventListener('click', async () => {
    if (list.length > 1) return picker();
    button.disabled = true;
    await suggest(list[0]);
    // A failed try leaves the row as it was, to try again.
    if (button.textContent === suggestLabel(list)) button.disabled = false;
  });
  clubs
    .where(forBook)
    .then((s) => {
      held = s instanceof Set ? s : new Set();
      mark();
    })
    .catch(() => {});
  return li;
}
