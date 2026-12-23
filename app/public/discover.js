// Finding a good book: short lists picked by hand, one per topic (src/picks.js, from the same
// BOOKS.md as stoareads.com/books), each book with one line on why it's worth it. Tap a book to see
// it and put it on your list. The no-club home shows some topics as rows of covers; /discover shows
// them all, with a button per topic (/discover?topic=history) and "Pick one for me".

import { shelfPath } from './shelf-name.js';
import { shelfHref, subjectAddress } from './discover-topics.js';
import { h, api, form, plainError, AFFILIATE_NOTE, authorList } from './ui.js';
import { cover, curly } from './cover.js';
import { openSheet } from './mobile.js';
import { labels } from './brand.js';
import { discoverSearch } from './discover-search.js';
import { amazonQueryUrl } from './amazon-search.js';
import { readIt, isRead } from './read-it.js';
import { audit4Held } from './door-hold.js';
import { fitRowLine } from './lead-fit.js';
import { doorsSection, restoreScroll } from './discover-shell.js';
import { featureHtml } from './home-top.js';

// The panel says "Already read" on the button and in both menus (Juno, #180).
const SHELF_NAME = { want: 'Want to read', reading: 'Reading now', read: 'I’ve read it' };
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const authorOf = (b) => authorList(b.authors, ', ');
const yearOf = (b) => b.yearLabel || (b.year == null ? '' : b.year < 1000 ? `c. ${b.year} CE` : String(b.year));

let shelvesOnce;
/** The picked shelves, fetched once per visit. */
export const loadShelves = () =>
  (shelvesOnce ??= api('GET', '/api/picks')
    .then((d) => d.shelves)
    .catch((e) => {
      shelvesOnce = null;
      throw e;
    }));

/** Whether Discover is drawn for someone signed out, so a save goes through sign-in first (addPick, readIt). */
let signedOut = false;

/**
 * Signed out: the app's own Save, Reading now and "I've read it" pages ask the reader to sign in, then finish the
 * save (pendingSave, pendingRead, pendingFinished). A book with no catalog id goes to sign-in on its own.
 */
function signInFor(book, shelf) {
  const page = shelf === 'read' ? 'finished' : shelf === 'reading' ? 'read' : 'save';
  location.assign(pickRef(book) ? `/${page}/${book.id}` : '/login');
}

/** readIt's options for whoever is looking: signed out, "I've read it" hands off to sign-in. */
const readOpts = (opts) => (signedOut ? { ...opts, handOff: (b) => signInFor(b, 'read') } : opts);

export const keyOf = (b) => `${b.title.toLowerCase()}|${(b.authors[0] || '').toLowerCase()}`;

/** Which of the picks are already on your list, and where, so the shelves can say so. */
export async function yourShelfIndex() {
  try {
    const { books } = await api('GET', '/api/me/books');
    return new Map(books.map((b) => [keyOf(b), b]));
  } catch {
    return new Map();
  }
}

/** The signals key for a pick ("p:<id>"), or null when it has no id Stoa knows. */
// A catalog work found by Discover's search is w:<id>; a hand-picked book is p:<id> (src/signals.js).
const pickRef = (b) =>
  typeof b.id === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(b.id) ? `${b.catalog ? 'w' : 'p'}:${b.id}` : null;

/**
 * Put a pick on your list, and note that you saved it from here so suggestions can learn from it
 * (src/signals.js). The note is best-effort: if it fails, or you've turned learning off (the server
 * then records nothing), the book is still on your list.
 */
/** For a save that found the book already on a list: the shelf it was on (POST /api/me/books `was`). */
const priorShelf = new WeakMap();

export async function addPick(book, shelf, mine, surface) {
  // Signed out (stoareads.app's Discover is open to anyone): the app's own Save and "I've read it" pages ask the
  // reader to sign in, then finish the save (pendingSave, pendingFinished).
  if (signedOut) {
    signInFor(book, shelf);
    return new Promise(() => {});
  }
  const {
    book: added,
    existing,
    was,
  } = await api('POST', '/api/me/books', {
    title: book.title,
    authors: book.authors,
    year: book.year,
    pages: book.pages,
    isbn: book.isbn || undefined,
    shelf,
    ...(shelf === 'read' ? { finishedOn: todayLocal() } : {}),
  });
  mine.set(keyOf(book), added);
  // The book was already on a list (a row that didn't know it): an Undo puts it back where it was, never deletes it.
  if (existing) priorShelf.set(added, was);
  const ref = pickRef(book);
  if (shelf === 'want' && ref)
    api('POST', '/api/me/signals', { events: [{ kind: 'saved', book: ref, surface }] }).catch(() => {});
  return added;
}

const ext = (text) => [
  text,
  h('span', { 'aria-hidden': 'true' }, '\u00a0↗'),
  h('span', { class: 'sr-only' }, ' (opens in a new tab)'),
];

let panelSite = null;
let panelTag = null;
/** Where the panel's "Full page" link points (the public site), and the Associates tag for its Amazon search. */
export const setPanelSite = (site, tag = null) => {
  panelSite = site || null;
  panelTag = tag || null;
};
/** Whether Amazon links carry the Associates tag, so a page shows the disclosure under them. */
export const amazonTagged = () => Boolean(panelTag);

/** "Not here? Search Amazon for “…” ↗", last under the results, with the disclosure on its own line (Juno, WS-28). */
function amazonFallback(query) {
  const href = amazonQueryUrl(query, panelTag);
  if (!href) return null;
  const k = query.trim().replace(/\s+/g, ' ');
  const shown = k.length > 60 ? `${k.slice(0, 59).trimEnd()}…` : k;
  return h(
    'div',
    { class: 'find-amazon' },
    h(
      'p',
      {},
      h('span', { class: 'muted' }, 'Not here? '),
      h(
        'a',
        { href, target: '_blank', rel: `nofollow noopener${panelTag ? ' sponsored' : ''}` },
        ...ext(`Search Amazon for “${shown}”`),
      ),
    ),
    panelTag ? h('p', { class: 'muted find-amazon-note' }, AFFILIATE_NOTE) : null,
  );
}

/** stoareads.com's page for this book: a pick's page under its subject, else the catalog page. */
const fullPageOf = (site, book) =>
  site ? (book.shelf ? `${site}/books/${book.shelf}/${book.id}` : `${site}/book/${book.id}`) : null;

/** Amazon, searched by title and the first author's surname: never a guessed product link (buy rules). */
export const amazonSearch = (book) => {
  const surname = (book.authors[0] || '').split(/\s+/).pop() || '';
  const q = { k: `${book.title} ${surname}`.trim(), i: 'stripbooks', ...(panelTag ? { tag: panelTag } : {}) };
  return `https://www.amazon.com/s?${new URLSearchParams(q)}`;
};

/**
 * One Save control: "Want to read" saves, and its menu offers Reading now and Already read. Once the
 * book is on your list the whole split button opens one menu: the three lists, a ✓ on the current
 * one, and Remove from list (WS-13, Juno). The panel already is the book, so nothing navigates away.
 */
function saveControl(book, mine, { surface, status, done, readIt: markRead }) {
  const have = mine.get(keyOf(book));
  const fail = (err) => {
    status.textContent = plainError(err);
    status.classList.add('error');
  };
  const run = async (work) => {
    status.textContent = '';
    status.classList.remove('error');
    try {
      await work();
    } catch (err) {
      fail(err);
    }
  };
  const choose = (shelf) =>
    shelf === 'read' && markRead
      ? markRead()
      : run(async () => {
          if (!have) return done(await addPick(book, shelf, mine, surface), shelf);
          if (shelf === have.shelf) return;
          const { book: moved } = await api('PATCH', `/api/me/books/${have.id}`, {
            shelf,
            ...(shelf === 'read' ? { finishedOn: todayLocal() } : {}),
          });
          mine.set(keyOf(book), moved);
          done(moved, shelf);
        });
  const remove = () =>
    run(async () => {
      await api('DELETE', `/api/me/books/${encodeURIComponent(have.id)}`);
      mine.delete(keyOf(book));
      done(null, null);
    });
  const item = (label, onPick, checked) =>
    h(
      'button',
      {
        type: 'button',
        role: checked === undefined ? 'menuitem' : 'menuitemradio',
        'aria-checked': checked === undefined ? null : String(checked),
        tabindex: '-1',
        class: 'bp-menu-item',
        onclick: () => (close(true), onPick()),
      },
      h('span', { class: 'bp-check', 'aria-hidden': 'true' }, checked ? '✓' : ''),
      label,
    );
  const items = have
    ? [
        ...['want', 'reading', 'read'].map((s) => item(SHELF_NAME[s], () => choose(s), s === have.shelf)),
        item('Remove from list', remove),
      ]
    : [item(SHELF_NAME.reading, () => choose('reading'), false), item(SHELF_NAME.read, () => choose('read'), false)];
  const menu = h(
    'div',
    { class: 'bp-menu', role: 'menu', hidden: true, 'aria-label': have ? 'On your list' : 'Save as' },
    ...items,
  );
  const menuButton = (attrs, ...kids) =>
    h('button', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', ...attrs }, ...kids);
  const toggle = menuButton(
    { class: 'button bp-save-more', 'aria-label': have ? 'Change or remove' : 'More ways to save' },
    h('span', { 'aria-hidden': 'true' }, '▾'),
  );
  const main = have
    ? menuButton({ class: 'button bp-save-main' }, h('span', { 'aria-hidden': 'true' }, '✓ '), SHELF_NAME[have.shelf])
    : h(
        'button',
        {
          type: 'button',
          class: 'button bp-save-main',
          onclick: async (e) => {
            const button = e.currentTarget;
            button.disabled = true;
            await choose('want');
            button.disabled = false;
          },
        },
        'Want to read',
      );
  const openers = have ? [main, toggle] : [toggle];
  let opener = toggle;
  const open = (from) => {
    opener = from;
    menu.hidden = false;
    for (const b of openers) b.setAttribute('aria-expanded', 'true');
    (items.find((i) => i.getAttribute('aria-checked') === 'true') || items[0]).focus();
  };
  const close = (focusOpener = false) => {
    menu.hidden = true;
    for (const b of openers) b.setAttribute('aria-expanded', 'false');
    if (focusOpener) opener.focus();
  };
  for (const b of openers) {
    b.addEventListener('click', () => (menu.hidden ? open(b) : close()));
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        open(b);
      }
    });
  }
  menu.addEventListener('keydown', (e) => {
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // close the menu, not the whole sheet
      close(true);
    } else if (e.key === 'Tab') close();
  });
  return h('div', { class: 'bp-save' }, main, toggle, menu);
}

/**
 * The panel for one book, book first (WS-13, Juno's APP-DISCOVER.md §2): what it is, why it's worth
 * reading, the proof Stoa has stored, then one Save control and a way to buy, then quieter links.
 */
export function openPick(book, mine, { navigate, onChange, club, surface = 'pick-sheet', site = panelSite } = {}) {
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const facts = [authorOf(book), yearOf(book), book.pages ? `about ${book.pages} pages` : null].filter(Boolean);
  const subject = h('p', { class: 'bp-subjects' });
  if (book.shelf)
    loadShelves()
      .then((shelves) => {
        const s = shelves.find((x) => x.id === book.shelf);
        if (s) subject.append(h('a', { href: `/discover?topic=${s.id}`, 'data-link': true }, s.label || s.title));
      })
      .catch(() => {});
  const fullPage = fullPageOf(site, book);
  let sheet;
  let save;
  const readCtl = readIt(book, mine, readOpts({ rateLink: true, onRead: (r) => ((save.hidden = r), onChange?.(book)) }));
  // The Save menu's "I've read it" is the same action and prompt as the control under it (Juno, #211).
  const readFromMenu = () => readCtl.querySelector('.read-it-button')?.click();
  const done = (added, shelf) => {
    sheet?.close();
    onChange?.(book, added);
    if (shelf === 'read' && navigate) navigate(`${shelfPath()}/${added.id}?finished`);
  };
  sheet = openSheet(
    book.title,
    h(
      'div',
      { class: 'bp-head' },
      cover(book, 'M'),
      h('div', { class: 'bp-meta' }, h('p', { class: 'bp-facts' }, facts.join(', ')), subject),
      h('p', { class: 'bp-why' }, book.why),
    ),
    // Proof, only from what Stoa has stored: a prize, or a cited recommendation with its source.
    book.because
      ? h(
          'p',
          { class: 'bp-proof' },
          `${book.because.text} `,
          h('a', { href: book.because.url, target: '_blank', rel: 'noopener' }, ...ext(`Source: ${book.because.source}`)),
        )
      : book.prize
        ? h('p', { class: 'bp-proof' }, book.prize)
        : null,
    h(
      'div',
      { class: 'bp-actions' },
      (save = h(
        'div',
        { class: 'bp-save-box', hidden: isRead(book, mine) },
        saveControl(book, mine, { surface, status, done, readIt: readFromMenu }),
      )),
      h(
        'a',
        {
          class: 'button secondary bp-buy',
          href: amazonSearch(book),
          target: '_blank',
          rel: panelTag ? 'noopener sponsored' : 'noopener',
        },
        ...ext('Search Amazon'),
      ),
    ),
    panelTag ? h('p', { class: 'muted small bp-note' }, AFFILIATE_NOTE) : null,
    // WS-36: its own line under Save and Buy (and Buy's disclosure), quieter than Save; Save hides once read.
    readCtl,
    status,
    h(
      'p',
      { class: 'bp-links' },
      club ? suggestLine(book, club, navigate) : null,
      fullPage ? h('a', { href: fullPage, target: '_blank', rel: 'noopener' }, ...ext('Full page')) : null,
      book.free ? h('a', { href: book.free, target: '_blank', rel: 'noopener' }, ...ext('Read it free')) : null,
      h(
        'a',
        {
          href: `https://search.worldcat.org/search?q=${encodeURIComponent(`${book.title} ${book.authors[0] || ''}`)}`,
          target: '_blank',
          rel: 'noopener',
        },
        ...ext('Find it at a library'),
      ),
    ),
  );
  sheet.classList.add('book-panel');
  return sheet;
}

/** "Porch Readers’ Shelf": the club's Shelf, in the club's own word for it. */
const clubShelf = (club) => `${club.name}${/s$/i.test(club.name) ? '’' : '’s'} ${labels().shelf}`;

/**
 * For members of a club: pitch this book to the club, or see that it's already there. It opens the
 * usual pitch page with the book filled in (/shelf/nominate?pick=<id>); in clubs where the organizer
 * picks, it's the same pitch, and the organizer decides.
 */
function suggestLine(book, club, navigate) {
  if (club.onShelf.has(book.title.toLowerCase()))
    return h(
      'a',
      { href: '/shelf', 'data-link': true, onclick: (e) => e.currentTarget.closest('dialog').close() },
      `✓ On ${clubShelf(club)}`,
    );
  const to = `/shelf/nominate?pick=${encodeURIComponent(book.id)}`;
  return h(
    'a',
    {
      href: to,
      'data-link': true,
      onclick: (e) => {
        e.preventDefault();
        e.currentTarget.closest('dialog').close();
        navigate(to);
      },
    },
    `Suggest to ${club.name}`,
  );
}

/** Your club, if you're in one, with the books on its Shelf (not yet read) by title. */
export async function clubForPicks(me) {
  if (!me?.club) return null;
  try {
    const { books } = await api('GET', '/api/books');
    return { name: me.club.name, onShelf: new Set(books.filter((b) => b.status !== 'read').map((b) => b.title.toLowerCase())) };
  } catch {
    return null;
  }
}

/** A book as a cover with its title under it, for a row you scroll sideways. */
export function coverCard(book, mine, open) {
  const have = mine.get(keyOf(book));
  const slot = h('div', { class: 'rail-save-slot' });
  return h(
    'li',
    {},
    h(
      'button',
      {
        type: 'button',
        class: 'cover-card plain',
        'aria-label': `${book.title} by ${authorOf(book)}${have ? ', on your list' : ''}`,
        onclick: () => open(book),
      },
      h(
        'span',
        { class: 'cover-card-art' },
        cover(book, 'M'),
        have ? h('span', { class: 'on-list', 'aria-hidden': 'true' }, '✓') : null,
      ),
      h('strong', {}, curly(book.title)),
      h('span', { class: 'muted' }, authorOf(book)),
    ),
    // WS-36: Save and "I've read it" on every card; a rail card is narrow, so the two stack under the cover.
    railSave(book, mine, slot),
    readIt(book, mine, readOpts({ card: true, onRead: (r) => (slot.hidden = r) })),
  );
}

/** A rail card's Save: one tap puts the book on Want to read. It hides while the book is read. */
function railSave(book, mine, slot) {
  const tick = () => h('span', { class: 'rail-have', tabindex: '-1' }, h('span', { 'aria-hidden': 'true' }, '✓ '), 'Saved'); // R3-78: the after-tap word
  slot.hidden = isRead(book, mine);
  if (mine.get(keyOf(book))) {
    slot.append(tick());
    return slot;
  }
  const button = h(
    'button',
    {
      type: 'button',
      class: 'link-button rail-save',
      'aria-label': `Want to read ${book.title}`,
      onclick: async () => {
        button.disabled = true;
        slot.querySelector('.error')?.remove();
        try {
          await addPick(book, 'want', mine, 'discover');
          const done = tick();
          slot.replaceChildren(done);
          done.focus();
        } catch (err) {
          button.disabled = false;
          slot.append(h('p', { class: 'error', role: 'alert' }, plainError(err, 'save')));
        }
      },
    },
    'Want to read',
  );
  slot.append(button);
  return slot;
}

/** A shelf as a heading and a row of covers (the no-club home). */
export function shelfRow(shelf, mine, open, { more, blurb = true } = {}) {
  return h(
    'section',
    { class: 'pick-shelf', 'aria-labelledby': `shelf-${shelf.id}` },
    h(
      'div',
      { class: 'pick-shelf-head' },
      h('h3', { id: `shelf-${shelf.id}` }, shelf.title),
      more ? h('a', { href: `/discover?topic=${shelf.id}`, 'data-link': true, class: 'see-all tap' }, 'See all') : null,
    ),
    blurb ? h('p', { class: 'muted' }, shelf.blurb) : null,
    h(
      'ul',
      { class: 'cover-scroll' },
      shelf.books.map((b) => coverCard(b, mine, open)),
    ),
  );
}

/** A book as a line with a reason (the Discover page, and your next read on /me/books). */
/** "Partly fits. <what it misses>." with a closing full stop. */
const partlyFits = (missing) => {
  const rest = (missing || '').trim();
  return rest ? `Partly fits. ${rest}${/[.!?]$/.test(rest) ? '' : '.'}` : 'Partly fits.';
};

// For you's lead forms for lead-fit.js: every reason's forms when there are more than one, else this reason's.
const leadData = (b) =>
  b.alts ? { 'data-alts': JSON.stringify(b.alts) } : { 'data-leads': JSON.stringify(b.leads || [b.lead]) };

const BOOKMARK = 'M7 4h10v16l-5-3.5L7 20z';
const bookmark = () => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'list-save-mark');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', BOOKMARK);
  s.append(p);
  return s;
};

/**
 * The one line under the author (PA8): this reader's reasons first (For you), then the book's proof, then Stoa's
 * reason, as one chain in data-alts. On For you, lead-fit.js draws the first step that fits in 2 lines and that no row
 * above already shows (Juno), so a row is title and author alone only when every step is empty or said already.
 */
const rowLine = (b) => {
  const leads = b.alts || (b.lead ? [b.leads || [b.lead]] : []);
  const rest = [b.because?.text || b.prize, b.standing, b.reason || b.why].filter(Boolean).map((t) => [t]);
  const reasons = [...leads, ...rest].map((forms) => forms.map(curly));
  return reasons.length
    ? h(
        'span',
        {
          class: `${leads.length ? 'pick-row-lead ' : ''}list-row-line`,
          'data-alts': JSON.stringify(reasons),
          'data-strict': '',
        },
        reasons[0][0],
      )
    : null;
};

/**
 * The site's list row in the app (UX audit 2 PA8, after DZ-5 S7): a 64 px cover, the title, the author, one line of
 * lead or proof (2 lines at most). Want to read and I've read it are icon and words at every width, under the text
 * (R3-78, owner 16:00 Nov 15). The bookmark fills and reads Saved once the book is yours.
 */
function listRow(book, mine, open, { surface, onChange }) {
  const had = mine.get(keyOf(book));
  const acts = h('div', { class: 'list-row-acts' });
  const failed = (message) => {
    acts.querySelector('.pick-save-error')?.remove();
    acts.append(h('p', { class: 'pick-save-error error', role: 'alert' }, message));
  };
  const words = h('span', { class: 'act-label' });
  const save = h('button', { type: 'button', class: 'list-act list-save' }, bookmark(), words);
  // Not on your list: a toggle. Saved here: pressing again takes it back off (the Undo). Already on your list from
  // before: it opens the book, where you can move or remove it, so one tap never drops a book you're reading.
  let added = null;
  const paint = () => {
    const on = mine.get(keyOf(book));
    save.classList.toggle('saved', Boolean(on));
    if (on && !added) {
      save.removeAttribute('aria-pressed');
      words.textContent = on.shelf === 'want' ? 'Saved' : SHELF_NAME[on.shelf] || 'Saved';
      save.setAttribute('aria-label', `${words.textContent}: ${book.title}. Change or remove`);
    } else {
      save.setAttribute('aria-pressed', String(Boolean(on)));
      save.setAttribute('aria-label', `Want to read ${book.title}`);
      words.textContent = on ? 'Saved' : 'Want to read';
    }
  };
  save.addEventListener('click', async () => {
    acts.querySelector('.pick-save-error')?.remove();
    const on = mine.get(keyOf(book));
    if (on && !added) return open(book);
    save.disabled = true;
    try {
      if (!on) added = await addPick(book, 'want', mine, surface);
      else if (priorShelf.has(added)) {
        // Vera on #520: only a book this tap put on the list comes off it. One that was already there goes back to
        // its shelf, so a quick double tap never drops a book you're reading.
        const was = priorShelf.get(added);
        const { book: back } = await api('PATCH', `/api/me/books/${encodeURIComponent(added.id)}`, { shelf: was });
        mine.set(keyOf(book), back);
        added = null;
      } else {
        await api('DELETE', `/api/me/books/${encodeURIComponent(added.id)}`);
        mine.delete(keyOf(book));
        // The save didn't stick, so its signal goes too (Vera): best-effort, like the save's.
        const ref = pickRef(book);
        if (ref) api('DELETE', `/api/me/signals/saved/${encodeURIComponent(ref)}`).catch(() => {});
        added = null;
      }
      onChange?.(book);
    } catch (err) {
      // Said on screen, not only to a screen reader: a phone has no tooltip (Sage).
      failed(plainError(err, on ? 'undo' : 'save'));
    }
    save.disabled = false;
    paint();
    save.focus();
  });
  paint();
  save.hidden = isRead(book, mine);
  acts.append(save, readIt(book, mine, readOpts({ icon: true, onRead: (r) => (save.hidden = r) })));
  const li = h(
    'li',
    { class: 'pick-row-item list-row' + (had ? ' list-row-had' : '') },
    h(
      'button',
      { type: 'button', class: 'pick-row plain', onclick: () => open(book) },
      cover(book, 'S'),
      h(
        'span',
        { class: 'pick-row-body' },
        book.start ? h('span', { class: 'pick-row-label' }, 'Start here') : null,
        h('strong', {}, curly(book.title)),
        h('span', { class: 'muted' }, [authorOf(book), yearOf(book)].filter(Boolean).join(', ')),
        rowLine(book),
        // From an ask (V-024): say plainly when a pick meets only part of the request.
        book.fit === 'partial' ? h('span', { class: 'pick-row-fit' }, partlyFits(book.missing)) : null,
      ),
    ),
    acts,
  );
  if (surface !== 'for-you') fitRowLine(li);
  return li;
}

export function pickRow(book, mine, open, opts = {}) {
  // A club's own address keeps the earlier row until its owner says yes (DOOR_AUDIT4).
  return audit4Held() ? pickRowHeld(book, mine, open, opts) : listRow(book, mine, open, { surface: 'discover', ...opts });
}

function pickRowHeld(book, mine, open, { surface = 'discover', onChange } = {}) {
  const have = mine.get(keyOf(book));
  const action = h('div', { class: 'pick-row-action' });
  const slot = h('div', { class: 'pick-row-save', hidden: isRead(book, mine) });
  const tick = () => [h('span', { 'aria-hidden': 'true' }, '✓ '), 'Saved'];
  // Save without opening the book (UX pass #5): one tap puts it on Want to read, with a way back.
  const saveButton = () =>
    h(
      'button',
      {
        type: 'button',
        class: 'secondary small pick-save',
        'aria-label': `Want to read ${book.title}`,
        onclick: async (e) => {
          const button = e.currentTarget;
          button.disabled = true;
          button.textContent = 'Saving…';
          try {
            const added = await addPick(book, 'want', mine, surface);
            saved(added);
            onChange?.(book);
          } catch (err) {
            button.disabled = false;
            button.textContent = 'Want to read';
            // Said on screen, not only to a screen reader: a phone has no tooltip (Sage).
            failed(plainError(err, 'save'));
          }
        },
      },
      'Want to read',
    );
  const failed = (message) => {
    action.querySelector('.pick-save-error')?.remove();
    action.append(h('p', { class: 'pick-save-error error', role: 'alert' }, message));
  };
  const saved = (added) => {
    const done = h('span', { class: 'pick-row-have', tabindex: '-1' }, ...tick());
    const undo = h(
      'button',
      {
        type: 'button',
        class: 'link-button pick-undo',
        'aria-label': `Undo: take ${book.title} off your list`,
        onclick: async (e) => {
          const undoButton = e.currentTarget;
          undoButton.disabled = true;
          try {
            await api('DELETE', `/api/me/books/${encodeURIComponent(added.id)}`);
            mine.delete(keyOf(book));
            // The save didn't stick, so its signal goes too (Vera): best-effort, like the save's.
            const ref = pickRef(book);
            if (ref) api('DELETE', `/api/me/signals/saved/${encodeURIComponent(ref)}`).catch(() => {});
            const again = saveButton();
            slot.replaceChildren(again);
            again.focus();
            onChange?.(book);
          } catch (err) {
            undoButton.disabled = false;
            failed(plainError(err, 'undo'));
          }
        },
      },
      'Undo',
    );
    slot.replaceChildren(h('span', { class: 'pick-row-done' }, done, undo));
    done.focus();
  };
  if (have) slot.append(h('span', { class: 'pick-row-have' }, ...tick()));
  else slot.append(saveButton());
  // WS-36: "I've read it" next to Save; once read, Save goes, since a book you've read isn't one you want to read.
  action.append(slot, readIt(book, mine, readOpts({ onRead: (r) => (slot.hidden = r) })));
  return h(
    'li',
    { class: 'pick-row-item' },
    h(
      'button',
      { type: 'button', class: 'pick-row plain', onclick: () => open(book) },
      cover(book, 'S'),
      h(
        'span',
        { class: 'pick-row-body' },
        book.start ? h('span', { class: 'pick-row-label' }, 'Start here') : null,
        h('strong', {}, curly(book.title)),
        h('span', { class: 'muted' }, [authorOf(book), yearOf(book)].filter(Boolean).join(', ')),
        book.because?.text || book.prize ? h('span', { class: 'pick-row-prize' }, book.because?.text || book.prize) : null,
        // For you: the line on why this book is here for this reader (src/foryou.js), above Stoa's own reason.
        book.lead ? h('span', { class: 'pick-row-lead', ...leadData(book) }, book.lead) : null,
        h('span', { class: 'pick-row-why' }, book.reason || book.why),
        // From Discover's search: the proof a ranked book stands on, only when there is some (audit D2).
        book.standing ? h('span', { class: 'pick-row-standing' }, book.standing) : null,
        // From an ask (V-024): say plainly when a pick meets only part of the request.
        book.fit === 'partial' ? h('span', { class: 'pick-row-fit' }, partlyFits(book.missing)) : null,
      ),
    ),
    action,
  );
}

/** One of the picks you don't have yet, at random, in its sheet. */
export function pickOneFor(shelves, mine, open, filter = () => true) {
  const all = shelves.flatMap((s) => s.books).filter((b) => filter(b) && !mine.has(keyOf(b)));
  const pool = all.length ? all : shelves.flatMap((s) => s.books).filter(filter);
  if (pool.length) open(pool[Math.floor(Math.random() * pool.length)]);
}

/**
 * Ask for a book (V-009): say what you're after and get up to three books from these same lists,
 * each with a line on why it fits (src/ask.js). Claude only chooses from our list. Anything that
 * goes wrong shows the topics instead.
 */
function askBox({ getShelves, mine, open, choose }) {
  const results = h('div', { class: 'ask-results', 'aria-live': 'polite' });
  const topicButtons = (ids) =>
    h(
      'div',
      { class: 'chips ask-topics' },
      getShelves()
        .filter((s) => !ids || ids.includes(s.id))
        .map((s) => h('button', { type: 'button', class: 'chip', onclick: () => choose(s.id, true) }, s.label)),
    );
  // The answer's closest topics as one sentence with links (V-024), so they don't repeat the chip row.
  const closestLine = (ids) => {
    const shelves = getShelves().filter((s) => ids.includes(s.id));
    const links = shelves.map((s) =>
      h('button', { type: 'button', class: 'link-button tap', onclick: () => choose(s.id, true) }, s.label),
    );
    return h('p', { class: 'ask-more' }, 'Closest on our list: ', ...links.flatMap((l, i) => (i ? [' or ', l] : [l])), '.');
  };
  // With no good answer: the closest topics when the answer names them, else every topic.
  const fallback = (message, closest = []) =>
    results.replaceChildren(h('p', { class: 'ask-note' }, message), closest.length ? closestLine(closest) : topicButtons());
  const el = form(
    { class: 'ask-form' },
    [
      h('label', { for: 'ask-q' }, 'Tell us what you’re after'),
      h(
        'div',
        { class: 'ask-row' },
        h('input', {
          id: 'ask-q',
          name: 'q',
          type: 'text',
          maxlength: 300,
          autocomplete: 'off',
          enterkeyhint: 'search',
          placeholder: 'Something short on grief',
          required: true,
        }),
        h('button', { type: 'submit' }, 'Ask'),
      ),
      h(
        'p',
        { class: 'ask-fine muted' },
        'Sent to Claude to find books. Don’t include personal details. Picks come only from Stoa’s list.',
      ),
    ],
    async ({ q }, status) => {
      const button = el.querySelector('button[type=submit]');
      button.textContent = 'Looking…';
      results.replaceChildren();
      try {
        const answer = await api('POST', '/api/picks/ask', { q });
        const closest = (answer.topics || []).map((t) => t.id);
        if (!answer.picks.length) return fallback(answer.note, closest);
        const topics = [...new Set(answer.picks.map((b) => b.topic.id))];
        results.replaceChildren(
          ...[
            answer.note ? h('p', { class: 'ask-note' }, answer.note) : null,
            h(
              'ul',
              { class: 'pick-list-rows' },
              answer.picks.map((b) => pickRow(b, mine, open, { surface: 'discover-ask' })),
            ),
            ...(answer.note && closest.length
              ? [closestLine(closest)]
              : [h('p', { class: 'ask-more muted' }, 'More like these:'), topicButtons(topics)]),
          ].filter(Boolean),
        );
      } catch (err) {
        if (err.status === 400) {
          status.textContent = err.message;
          status.classList.add('error');
        } else fallback(err.message);
      } finally {
        button.textContent = 'Ask';
      }
    },
  );
  return h('div', { class: 'ask' }, el, results);
}

/** The topic in the address (/discover?topic=history, or an old /discover#history), if it's a real one. */
function topicFromUrl(shelves) {
  const want = new URLSearchParams(location.search).get('topic') || location.hash.slice(1);
  return shelves.some((s) => s.id === want) ? want : 'all';
}

/** /discover: every topic, a button for each, and "Pick one for me" from the one you're looking at. */
export function discoverPage(me, { render, navigate, config = {} }) {
  signedOut = !me;
  // On stoareads.app the 13 subjects are the only filter (item 7): an old ?topic= link moves to its subject first,
  // before the search reads the address. The address is replaced, so Back never lands on the old one.
  const hosted = Boolean(config.site && !config.home);
  const moved = hosted ? subjectAddress(location.href) : null;
  if (moved) history.replaceState(history.state, '', moved);
  // While the lists load, what sits under them waits unseen (styles.css .discover-wait), so they don't push it down
  // as they come in (R3-22: CLS 0.32 on a club's own address).
  const body = h(
    'div',
    { class: 'discover-body' },
    hosted ? null : h('p', { class: me ? 'muted discover-wait' : 'muted' }, 'Opening the lists…'),
  );
  let topic = 'all';
  let shelves = [];
  let mine = new Map();
  let club = null;
  const open = (book) => openPick(book, mine, { navigate, onChange: draw, club, surface: 'discover' });
  const chips = h('div', { class: 'chips topic-chips', role: 'group', 'aria-label': 'Topics' });
  const inTopic = (b) => topic === 'all' || b.shelf === topic;
  // Search every book (WS-13). While words or a filter are on, the hand-picked lists step aside.
  let tools = null;
  // §7: Ways in, the Genres block (#genres) and More collections, under the search; they step aside for results too.
  // stoareads.app opens Discover as stoareads.com does (§7, §10.1; Juno on app #239): the search, the h1, then Ways in
  // (For you first for a signed-in reader), Genres, More collections and the Society’s one quiet line. Best of the
  // year's band comes first while .com features it (site #713).
  const doors = hosted ? doorsSection({ more: true, forYou: Boolean(me && config.forYou), id: 'dd', band: featureHtml() }) : null;
  const discoverH1 = hosted ? h('h1', { class: 'discover-h1' }, 'Discover') : null;
  const find = discoverSearch({
    // On stoareads.app a named view (a subject, Stoa's best) is the page's h1 in place of "Discover" (Juno, #239).
    headingTag: hosted ? 'h1' : 'h2',
    onNamed: (named) => discoverH1 && (discoverH1.hidden = Boolean(named)),
    row: (b) => pickRow(b, mine, open, { surface: 'discover-search' }),
    fallback: amazonFallback,
    shelfOf: (id) => shelves.find((s) => s.books.some((b) => b.id === id))?.id || null,
    onActive: (on) => {
      body.hidden = on;
      if (discoverH1 && !on) discoverH1.hidden = false;
      if (doors) doors.hidden = on;
      if (tools) tools.hidden = on;
    },
  });

  function choose(id, jump = false) {
    if (hosted) return navigate(id === 'all' ? '/discover' : shelfHref(id));
    topic = id;
    const url = new URL(location.href);
    url.hash = '';
    if (id === 'all') url.searchParams.delete('topic');
    else url.searchParams.set('topic', id);
    history.replaceState(history.state, '', url.pathname + url.search);
    draw();
    if (jump) chips.scrollIntoView({ block: 'start' });
  }

  function draw() {
    // stoareads.app: no chip row and no hand-picked shelves under the doors (item 7; SPEC-DISCOVER-SYSTEM §7).
    if (hosted) return;
    chips.replaceChildren(
      ...[{ id: 'all', label: 'All' }, ...shelves].map(({ id, label }) =>
        h('button', { type: 'button', class: 'chip', 'aria-pressed': String(topic === id), onclick: () => choose(id) }, label),
      ),
    );
    const one = topic !== 'all';
    const sections = shelves
      .filter((s) => !one || s.id === topic)
      .map((s) => {
        const shown = one ? s.books : s.books.slice(0, 4);
        const list = h(
          'ul',
          { class: 'pick-list-rows' },
          shown.map((b) => pickRow(b, mine, open)),
        );
        const rest = s.books.slice(shown.length);
        return h(
          'section',
          { class: 'discover-shelf', id: s.id, 'aria-labelledby': `d-${s.id}` },
          h('h2', { id: `d-${s.id}` }, s.title),
          h('p', { class: 'muted' }, s.blurb),
          list,
          rest.length
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'link-button show-more',
                  onclick: (e) => {
                    list.append(...rest.map((b) => pickRow(b, mine, open)));
                    e.currentTarget.remove();
                  },
                },
                `Show ${rest.length} more`,
              )
            : null,
        );
      });
    body.replaceChildren(...sections);
    // On a phone the buttons scroll sideways: keep the chosen topic in view.
    const on = chips.querySelector('[aria-pressed="true"]');
    if (on && chips.scrollWidth > chips.clientWidth) {
      const box = chips.getBoundingClientRect();
      const r = on.getBoundingClientRect();
      if (r.left < box.left || r.right > box.right) chips.scrollLeft += r.left - box.left - (box.width - r.width) / 2;
    }
  }

  const intro = hosted
    ? [discoverH1, find.form, find.toolbar, doors]
    : [
        h('p', { class: 'eyebrow' }, 'Find a book'),
        h('h1', {}, 'Something good to read'),
        h(
          'p',
          { class: 'lede' },
          'Search every book, or browse short lists picked by people. ',
          h(
            'a',
            {
              href: '#how-we-pick',
              class: 'how-link',
              // The app routes links itself, so jump to the note here.
              onclick: (e) => {
                e.preventDefault();
                document.getElementById('how-we-pick')?.scrollIntoView({ block: 'center' });
              },
            },
            'How we pick',
          ),
        ),
        // For you lives under Discover now that the tab bar holds places (app UX sprint, PR 1).
        config.forYou
          ? h(
              'p',
              { class: 'discover-for-you' },
              h('a', { href: '/for-you', 'data-link': true }, 'For you'),
              ': books from our lists, in an order that follows what you’ve saved.',
            )
          : null,
      ];
  render(
    h(
      'section',
      // A results page for the shared search (search-field.js): with ?q= its bar drives the results under it and
      // opens no panel; before that it opens the panel like any bar.
      hosted ? { class: 'discover-head', 'data-search': '', 'data-discover': '' } : { class: 'discover-head' },
      ...intro,
      config.ask && me
        ? askBox({
            getShelves: () => shelves,
            // The live map, through a wrapper because `mine` is replaced on reload. Every Map method a
            // pick row uses must be here: Undo needs delete (Vera, #170).
            mine: {
              get: (k) => mine.get(k),
              has: (k) => mine.has(k),
              set: (k, v) => mine.set(k, v),
              delete: (k) => mine.delete(k),
            },
            open,
            choose,
          })
        : null,
      ...(hosted ? [] : [find.form, find.toolbar]),
      // "Pick one for me" picks from the hand-picked lists, which need an account.
      !me
        ? null
        : (tools = h(
            'div',
            { class: hosted ? 'discover-tools discover-tools-quiet' : 'discover-tools' },
            hosted ? null : chips,
            h(
              'button',
              {
                type: 'button',
                // A quiet text action on stoareads.app, where it is the only thing left under the doors.
                class: hosted ? 'link-button tap' : 'secondary small pick-one',
                onclick: () => pickOneFor(shelves, mine, open, inTopic),
              },
              'Pick one for me',
            ),
          )),
    ),
    find.area,
    body,
    // The same note as at the foot of stoareads.com/books; only where the hand-picked lists show.
    hosted
      ? null
      : h(
          'p',
          { class: 'how-we-pick', id: 'how-we-pick' },
          h('strong', {}, 'How we pick.'),
          ' A person picks every book on these lists, and each one says why. No ads or paid placement.',
        ),
    // Signed out there's no list to add to: the search above is the way in.
    !me
      ? null
      : h(
          'p',
          { class: 'discover-foot muted' },
          'Looking for something else? ',
          h('a', { href: shelfPath(), 'data-link': true }, 'Search for any book'),
          ' and add it to your list.',
        ),
  );

  // Signed out (stoareads.app): the hand-picked lists and your list need an account; the doors and search don't.
  if (!me) return;
  Promise.all([loadShelves(), yourShelfIndex(), clubForPicks(me)])
    .then(([s, m, c]) => {
      shelves = s;
      mine = m;
      club = c;
      topic = topicFromUrl(shelves);
      draw();
      restoreScroll();
    })
    .catch((e) => body.replaceChildren(h('p', { class: 'error' }, e.message)));
}
