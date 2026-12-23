// Shelf v3 on a club's Shelf (SPEC-SHELF-v3 §11, SPEC-MY-SHELF-AND-CLUBS §2, slice 7): the club's past reads as
// spines on stone, in meeting order, a carved block before each year, long years folded. It draws in the club's own
// tokens (.club-space maps --lib-* to them, styles.css). The sheet shows the book, when the club met for it, the
// club's average and how each member rated it (owner, Nov 21: fellow members see each other's club ratings; nobody
// outside the club does, and a reader's private shelf rating never shows here).
//
// Behind CLUB_SHELF3, a constant in code (a new Worker var goes to the owner, Forge on site #534). On since slice 7 shipped
// for club pages on stoareads.com (Atlas, Nov 14); turning it off again puts every club back on today's list and wall,
// and `stoa:clubshelf3` set to 1 still opts one browser in for QA. Never on a club's own address (config.home,
// cltbb.com) until the owner has seen a still and said yes. Replace before remove (WS-57): "Show as a list" brings back the wall as it
// is today, and the choice is remembered on this device.

import { h, api, countTag, plainError, authorList } from './ui.js';
import { openSheet } from './mobile.js';
import { labels } from './brand.js';
import { audit2Held } from './door-hold.js';
import { findText, memberRatings, SEALED_LINE } from './talk.js';

export const CLUB_SHELF3 = true;

const OPT_IN = 'stoa:clubshelf3';
/** How long "Undo" stays after an organizer removes a book, unless it has focus (then until focus leaves). */
export const UNDO_MS = 10_000;
const AS_LIST = 'stoa:clubshelf-list';

const stored = (key, store) => {
  try {
    return store?.getItem(key) === '1';
  } catch {
    return false;
  }
};

/** Whether the club Shelf draws its past reads as shelf v3 here. On a club's own address too since the owner's yes on cltbb
 * card 2 (20:03 UTC Nov 14). */
export function clubShelf3On(_config = {}, store = globalThis.localStorage) {
  return CLUB_SHELF3 || stored(OPT_IN, store);
}

/** The reader picked the list on this device ("Show as a list"). */
export const listChosen = (store = globalThis.localStorage) => stored(AS_LIST, store);

function chooseList(on, store = globalThis.localStorage) {
  try {
    if (on) store?.setItem(AS_LIST, '1');
    else store?.removeItem(AS_LIST);
  } catch {
    // A browser that keeps nothing just shows the shelf again next visit.
  }
}

/** The year a club met for a book, or the year it was added when it has no gathering on file. */
export const yearOf = (book) => {
  const at = Number(book.metAt) || Number(book.createdAt) || Date.parse(book.createdAt || '') || 0;
  return at ? String(new Date(at).getUTCFullYear()) : 'Earlier';
};

/** The wall's books, newest meeting first, as shelf v3's groups: one per year, in the same order. */
export function groupsOf(books) {
  const groups = [];
  for (const b of books) {
    const label = yearOf(b);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.books.push(b);
    else groups.push({ label, books: [b] });
  }
  return groups;
}

/** "Met 3 Dec 2026" in the club's own time zone ("Meeting …" while it is still to come), or null with none on file. */
export function metText(book, timeZone, now = Date.now()) {
  if (!book.metAt) return null;
  const said = book.metAt > now ? 'Meeting' : 'Met';
  const opts = { day: 'numeric', month: 'short', year: 'numeric' };
  try {
    return `${said} ${new Date(book.metAt).toLocaleDateString('en-GB', { ...opts, timeZone })}`;
  } catch {
    return `${said} ${new Date(book.metAt).toLocaleDateString('en-GB', opts)}`;
  }
}

/** The club average, as the wall says it, or null when nobody has rated it. */
export const averageText = (book) =>
  book.ratingsSealed
    ? SEALED_LINE
    : book.average === null || book.average === undefined
      ? 'Not rated yet'
      : `Club average ${book.average} of 5${book.ratings ? ` (${book.ratings} ${book.ratings === 1 ? 'rating' : 'ratings'})` : ''}`;

/** The shelf's own files: the synced copy from stoareads.com (public/library/shelf3/) and its styles, once. */
async function loadShelf() {
  if (!document.querySelector('link[data-shelf3]'))
    document.head.append(h('link', { rel: 'stylesheet', href: '/library/shelf3/shelf3.css', 'data-shelf3': '' }));
  const [shelf, layout] = await Promise.all([import('./library/shelf3/shelf3.js'), import('./library/shelf3/layout.js')]);
  return { shelf3: shelf.shelf3, spineColour: layout.spineColour };
}

/** The book's typeset cover in its spine's own colour, so the sheet shows the book the shelf does (Juno, #437). */
export function toned(el, colour) {
  if (!colour?.c) return el;
  el.style.setProperty('--cloth', colour.c);
  if (colour.f) el.style.setProperty('color', colour.f);
  return el;
}

/** "Write a review" once the club has met for the book (P2 #14): a past read with no gathering on file counts. */
export const canReview = (book, now = Date.now()) => book.status !== 'nominated' && (!book.metAt || book.metAt <= now);

function bookSheet(book, { cover, keep, navigate, timeZone, colour, remove, me, upcoming = false }, settle) {
  const met = metText(book, timeZone);
  // Who rated it what, filled in once the club's reviews arrive; a book nobody rated keeps just its average line.
  const ratings = h('div', { class: 'cs3-ratings' });
  if (!upcoming && me && book.ratings && !book.ratingsSealed)
    api('GET', `/api/books/${book.id}/reviews`)
      .then((data) => {
        const list = memberRatings(data, me);
        if (list) ratings.replaceChildren(list);
      })
      .catch(() => {});
  const sheet = openSheet(
    book.title,
    h(
      'div',
      { class: 'cs3-sheet' },
      toned(cover(book, 'M'), colour),
      h(
        'div',
        { class: 'cs3-facts' },
        book.authors?.length ? h('p', { class: 'cs3-by' }, authorList(book.authors, ', ')) : null,
        met ? h('p', { class: 'muted' }, met) : null,
        // A book the club is still to read has no ratings and no review to write yet.
        upcoming ? null : h('p', { class: 'muted' }, averageText(book)),
      ),
    ),
    upcoming ? null : ratings,
    h(
      'div',
      { class: 'actions cs3-actions' },
      h(
        'a',
        {
          href: `/books/${book.id}`,
          class: 'button',
          onclick: (e) => {
            e.preventDefault();
            sheet.close();
            navigate(`/books/${book.id}`);
          },
        },
        'Open book page',
      ),
      // P2 #14: the review composer on the book's page (talk.js reviewsSection, #reviews), after the gathering.
      !upcoming && canReview(book)
        ? h(
            'a',
            {
              href: `/books/${book.id}#reviews`,
              class: 'button secondary small',
              onclick: (e) => {
                e.preventDefault();
                sheet.close();
                navigate(`/books/${book.id}#reviews`);
              },
            },
            'Write a review',
          )
        : null,
      keep(book),
    ),
  );
  // Organizers only: "Remove from our shelf", a soft hide with Undo after (slice 7). Quiet, on its own line.
  if (remove) sheet.querySelector('.cs3-actions')?.after(removeLine(book, remove, sheet));
  sheet.addEventListener('close', () => settle?.(), { once: true });
  return sheet;
}

function removeLine(book, remove, sheet) {
  const said = h('span', { class: 'error', role: 'alert' });
  const button = h(
    'button',
    {
      type: 'button',
      class: 'link-button danger-link',
      onclick: async () => {
        button.disabled = true;
        said.textContent = '';
        try {
          await api('PATCH', `/api/books/${book.id}`, { hidden: true });
        } catch (err) {
          button.disabled = false;
          said.textContent = plainError(err);
          return;
        }
        sheet.close();
        await remove(book);
      },
    },
    'Remove from our shelf',
  );
  return h('p', { class: 'cs3-remove' }, button, said);
}

/** "Removed …" with Undo, under the section's heading, for UNDO_MS or as long as it has focus. */
function undoNote(book, undo) {
  const said = h('span', { class: 'error' });
  const button = h(
    'button',
    {
      type: 'button',
      class: 'link-button',
      onclick: async () => {
        button.disabled = true;
        try {
          await api('PATCH', `/api/books/${book.id}`, { hidden: false });
        } catch (err) {
          button.disabled = false;
          said.textContent = plainError(err, 'undo');
          return;
        }
        await undo(book);
      },
    },
    'Undo',
  );
  const note = h(
    'p',
    { class: 'cs3-undo', role: 'status' },
    `Removed \u201c${book.title}\u201d from the club\u2019s shelf. `,
    button,
    said,
  );
  const fade = () => (note.contains(document.activeElement) ? null : note.remove());
  setTimeout(fade, UNDO_MS);
  note.addEventListener('focusout', () => setTimeout(() => note.isConnected && fade(), UNDO_MS));
  return note;
}

/**
 * The past reads section, drawn as shelf v3, or as today's wall when the reader chose the list or the shelf's files
 * would not load. `wall` makes today's section (talk.js wallSection); `cover` and `keep` are shelf.js's own. The
 * switch between the two swaps the section in place: no new page, no new history entry.
 */
export async function pastReadsSection(me, opts) {
  let section = null;
  const swap = async (notice) => {
    const next = await draw(notice);
    section.replaceWith(next);
    section = next;
    return next;
  };
  // An organizer's "Remove from our shelf": the shelf draws again without it, and Undo puts it back (slice 7).
  const remove =
    me.member?.role === 'organizer'
      ? async (book) => {
          const next = await swap(
            undoNote(book, async () => {
              (await swap(null)).querySelector('h2')?.focus();
            }),
          );
          next.querySelector('.cs3-undo button')?.focus();
        }
      : null;
  const draw = async (notice) => {
    const drawn = listChosen() ? withSwitch(await opts.wall(), 'shelf') : await asShelf(me, { ...opts, remove });
    if (notice) drawn.querySelector('h2')?.after(notice);
    drawn.querySelector('.cs3-switch button')?.addEventListener('click', async (e) => {
      chooseList(e.currentTarget.dataset.to === 'list');
      (await swap(null)).querySelector('.cs3-switch button')?.focus();
    });
    return drawn;
  };
  section = await draw();
  return section;
}

async function asShelf(me, { navigate, wall, cover, keep, remove }) {
  const [{ books }, mod] = await Promise.all([api('GET', '/api/wall'), loadShelf().catch(() => null)]);
  if (!mod) return wall();
  const timeZone = me.club?.timezone;
  const section = h(
    'section',
    { class: 'shelf-section shelf-read cs3', 'data-club-shelf3': '', 'data-find-section': true },
    h('h2', { tabindex: '-1' }, labels().wall, books.length ? countTag(books.length) : null),
    books.length
      ? h('p', { class: 'muted section-purpose' }, 'Every book the club has finished, with everyone\u2019s reviews.')
      : h('p', { class: 'muted empty' }, 'Books you finish together are kept here.'),
    // What the Shelf's search narrows (shelf.js shelfSearch): a plain list of every past read, shown only while
    // searching, in place of the spines.
    books.length
      ? h(
          'ul',
          { class: 'cs3-found', 'data-find-only': '', hidden: true },
          books.map((b) =>
            h(
              'li',
              { 'data-find': findText(b) },
              h('a', { href: `/books/${b.id}`, 'data-link': true }, b.title),
              b.authors?.length ? h('span', { class: 'muted' }, `, ${authorList(b.authors, ', ')}`) : null,
            ),
          ),
        )
      : null,
    books.length
      ? h(
          'div',
          { 'data-browse-only': '' },
          mod.shelf3({
            groups: groupsOf(books),
            label: labels().wall,
            onOpen: (book, _el, settle) =>
              bookSheet(book, { cover, keep, navigate, timeZone, colour: mod.spineColour(book), remove, me }, settle),
            coverOf: (b) => (b.cover ? `${b.cover}&s=M` : b.coverUrl || null),
            // The Shelf's own search above already finds past reads; the shelf's "Find on my shelf" would be a second.
            find: false,
          }),
        )
      : null,
  );
  // Nothing read together yet: no list to switch to (Juno on #722).
  return books.length ? withSwitch(section, 'list') : section;
}

/** A book's place in the Next book queue, as currentRead() orders it: when it was picked, else when it was added. */
const queued = (b) => Number(b.upNextAt ?? b.createdAt) || 0;

/** The club's up-next books as it reads them (currentRead in books.js): the current read, then the rest in order. */
export function upNextOrder(books, currentId) {
  const up = books
    .filter((b) => b.status === 'up_next')
    .sort((a, b) => queued(a) - queued(b) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
    .sort((a, b) => (b.id === currentId) - (a.id === currentId));
  const reading = up[0] && up[0].id === currentId ? [up[0]] : [];
  return { reading, next: up.slice(reading.length) };
}

/** The Club's own words on the top shelf: its current read, then "Next book" as the Shelf names the queue. */
export const TOP_LABELS = { reading: 'Reading now', next: 'Next book' };

/**
 * The top of a club's Shelf as shelf v3's top shelf (slice 7, behind CLUB_SHELF3): the club's current read and the
 * books after it, covers facing out, in place of the "Next book" list. Null when nothing is up next, so the Shelf
 * keeps its own "Nothing picked yet." Organizers drag the books after the current read into order; members don't.
 */
export async function topSection(me, { books, currentId, navigate, cover, keep, suggest = 'Suggest a book' }) {
  const { reading, next } = upNextOrder(books, currentId);
  if (!reading.length && !next.length) return null;
  if (!document.querySelector('link[data-shelf3]'))
    document.head.append(h('link', { rel: 'stylesheet', href: '/library/shelf3/shelf3.css', 'data-shelf3': '' }));
  const [{ topShelf }, { spineColour }] = await Promise.all([
    import('./library/shelf3/top.js'),
    import('./library/shelf3/layout.js'),
  ]);
  const timeZone = me.club?.timezone;
  const all = [...reading, ...next];
  // VA9 (Vera A, Juno): with a book being read and nothing after it, "Next book" isn't an empty plank but one line
  // under the shelf, with the way to suggest one. Held on a club's own address until the owner's yes (DOOR_AUDIT2).
  const noNext = !next.length && !audit2Held();
  // C11 (Juno): one or two books stand on a ledge sized to them, not a bare wall across the page.
  const few = all.length <= 2 && !audit2Held() ? `cs3-few cs3-few-${all.length}` : '';
  const covers = h('div', {
    'data-browse-only': '',
    class: [noNext ? 'cs3-no-next' : '', few].filter(Boolean).join(' ') || null,
  });
  // "and 2 more" opens every book after the current read in place, and "Show fewer" folds them back.
  // Organizers put the queue in order (PUT /api/books/order); members see it as the club reads it, with no drag.
  const said = h('p', { class: 'muted cs3-moved', role: 'status' });
  let shown = false;
  // A redraw on the page now draws at once (drawTo), so the element is usually there already: focus it straight away,
  // and wait for it only when it isn't (Vera B, #476).
  const refocus = (selector) => {
    const now = covers.querySelector(selector);
    if (now) return now.focus({ preventScroll: true });
    new MutationObserver((_, watch) => {
      const to = covers.querySelector(selector);
      if (!to) return;
      watch.disconnect();
      to.focus({ preventScroll: true });
    }).observe(covers, { childList: true, subtree: true });
  };
  const onMove =
    me.member?.role === 'organizer'
      ? async (book, to) => {
          const from = next.findIndex((b) => b.id === book.id);
          if (from < 0 || to === from) return;
          const was = [...next];
          const [moved] = next.splice(from, 1);
          next.splice(to, 0, moved);
          const here = covers.contains(document.activeElement) ? `[data-book="${CSS.escape(book.id)}"]` : null;
          draw(shown);
          if (here) refocus(here);
          try {
            await api('PUT', '/api/books/order', { ids: [...reading, ...next].map((b) => b.id) });
            // Said once it's saved, so a screen reader hears where the book now stands (Vera B).
            said.textContent = `Moved ${book.title} to ${next.indexOf(moved) + 1} of ${next.length} in ${TOP_LABELS.next}.`;
          } catch (err) {
            next.splice(0, next.length, ...was);
            draw(shown);
            if (here) refocus(here);
            said.textContent = plainError(err);
          }
        }
      : null;
  const draw = (open) => {
    shown = open;
    covers.replaceChildren(
      topShelf({
        reading,
        next,
        all: open,
        onMove,
        labels: TOP_LABELS,
        onMore: () => {
          draw(!open);
          refocus('.s3-more-l');
        },
        onOpen: (book, _el, settle) =>
          bookSheet(book, { cover, keep, navigate, timeZone, colour: spineColour(book), upcoming: true }, settle),
        coverOf: (b) => (b.cover ? `${b.cover}&s=M` : b.coverUrl || null),
      }),
    );
    // A redraw on the page (a move, "and n more") takes its height now, not a frame later; the first draw is asked for
    // by the Shelf straight after render (shelf.js drawShelvesNow), since it isn't in the document yet.
    if (covers.isConnected) covers.firstElementChild?.drawTo?.();
  };
  draw(false);
  const none = noNext
    ? h(
        'p',
        { class: 'cs3-none', 'data-browse-only': '' },
        h('strong', {}, `${TOP_LABELS.next}:`),
        ' Nothing picked yet. ',
        h('a', { href: '/shelf/nominate', 'data-link': true }, suggest),
      )
    : null;
  // The line starts where "Reading now" does: the library places that heading per width, so follow it (Juno).
  if (none)
    new ResizeObserver(() => {
      const head = covers.querySelector('.s3-h');
      const x = head ? head.getBoundingClientRect().left - covers.getBoundingClientRect().left : 0;
      none.style.paddingInlineStart = `${Math.max(0, Math.round(x))}px`;
    }).observe(covers);
  return h(
    'section',
    { class: 'shelf-section shelf-up_next cs3 cs3-top', 'data-club-shelf3-top': '', 'data-find-section': true },
    // The top shelf heads its own two parts, "Reading now" and "Next book"; this one shows only while searching.
    h('h2', { 'data-find-only': '', hidden: true }, TOP_LABELS.next, all.length ? countTag(all.length) : null),
    // As the past reads: the Shelf's search narrows a plain list, and the covers step aside while it does.
    h(
      'ul',
      { class: 'cs3-found', 'data-find-only': '', hidden: true },
      all.map((b) =>
        h(
          'li',
          { 'data-find': findText(b) },
          h('a', { href: `/books/${b.id}`, 'data-link': true }, b.title),
          b.authors?.length ? h('span', { class: 'muted' }, `, ${authorList(b.authors, ', ')}`) : null,
        ),
      ),
    ),
    covers,
    none,
    said,
  );
}

/** "Show as a list" under the shelf, "Show as a shelf" under the list: the choice stays on this device. */
function withSwitch(section, to) {
  section.append(
    h(
      'p',
      { class: 'cs3-switch', 'data-browse-only': '' },
      h(
        'button',
        { type: 'button', class: 'secondary small', 'data-to': to },
        to === 'list' ? 'Show as a list' : 'Show as a shelf',
      ),
    ),
  );
  return section;
}
