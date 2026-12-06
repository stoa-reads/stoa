// Sign-up start and rate (SPEC-PRE-SPRINT §I) and the rating nudge (§E), one module for stoareads.app and
// stoareads.com (WS-65). It holds no site's code: every read and write goes through the `site` adapter a page passes
// in, and every colour, font and radius comes from the --ob-* custom properties each site maps in its own CSS.
//
// The adapter:
//   loadGenres() -> ids of GENRE_ROWS          saveGenres(ids)             the genres the reader reads (G4: the app sends
//                                               PATCH { moreGenres: ids }); the 19 genre ids, never the old subjects
//   candidates() -> [{ id, title, authors, year, subject, genre?, cover, people }]  Stoa's ranked books, most
//                                               mentioned first; `genre` (a genre id) lets step 2 put chosen genres first
//   shelf() -> { keys: Set of bookKey(book), rated: number }   what the reader already has, and how many they've rated
//   rate(book, value | null)                    puts the book on Read with that rating, no finish date; null takes
//                                                it back off (only a book this strip added)
// "Haven't read it" (§E.1) needs nothing from the adapter: the skip is kept in this browser's localStorage only.
//   bookHref(book), cover(book) -> Element, navigate(href), home, forYou
// Cold start (M4, SPEC-COLDSTART-rhea), each optional:
//   next                                        where Continue on step 1 goes (default /welcome/rate, WS-57)
//   topics(genre) -> [{ id, label }]            a genre's sub-genres with 5 or more books in the pool (or a
//                                               promise of them); ids only are ever saved
//   loadTopics() -> { [genre]: [ids] }          saveTopics({ [genre]: [ids] })
//   pickerNext({ shown, genres, topics, count }) -> [book]   the next covers for "Tap books you loved": real
//                                               covers, none on the shelf, no author twice, furthest from `shown`
//   love(book, on)                              on: Read and loved, no stars; off: takes back only what a tap added
//   goodreadsHref                               the one-time import; imported -> { books, missing } on the way back
//
// Nothing about a reader leaves their own site, and no model is called.

import { h, put } from './dom.js';
import { stars, ratingWords } from './stars.js';

/**
 * The 20 genres (Genres v2, G4; Sport science Nov 30), in Discover order: [id, short name]. The ids are the ones the app stores (app #342);
 * the short names are the ones menus use, so no cell or row wraps at 320. test/taste.test.mjs keeps this list in step
 * with shared/discover/genres.mjs, so there is one taxonomy.
 */
export const GENRE_ROWS = [
  ['startups', 'Startups'],
  ['strategy', 'Business'],
  ['leadership', 'Leadership'],
  ['product-and-design', 'Product'],
  ['ai-and-computing', 'AI'],
  ['economics', 'Economics'],
  ['personal-growth', 'Productivity'],
  ['health', 'Health'],
  ['sport-science', 'Sports'],
  ['psychology', 'Psychology'],
  ['philosophy', 'Philosophy'],
  ['history', 'History'],
  ['biography-and-memoir', 'Biography'],
  ['politics', 'Politics'],
  ['science', 'Science'],
  ['adventure', 'Adventure'],
  ['true-crime', 'True crime'],
  ['society', 'Society'],
  ['arts-and-literature', 'Arts'],
  ['religion', 'Religion'],
];
export const GENRE_LABEL = Object.fromEntries(GENRE_ROWS);

/** A book's key on a reader's shelf: title and first author, in lower case (the app's keyOf). */
export const bookKey = (b) => `${b.title.toLowerCase()}|${(b.authors[0] || '').toLowerCase()}`;

export const GOAL = 5; // ratings after which the nudge goes for good
const PAGE = 5; // rows at a time in the sign-up step
const NUDGE_PAGE = 3; // and in the Home and My books nudge, so it stays gentle (§E)
const MAX_SHOWN = 25; // "Show other books" stops here
const SNOOZE_DAYS = 14;
const SNOOZE_KEY = 'stoa.rate-nudge.snoozed';
const DONE_KEY = 'stoa.rate-nudge.done'; // set once this browser has seen five ratings, so no skeleton flashes after
const SKIP_KEY = 'stoa.rate-nudge.skipped'; // the books this reader said they haven't read (§E.1), on this browser only
const SKIP_MAX = 500;
const SAVE_DELAY = 400; // §H.3: a rating is written 400 ms after the last change
const SAVING_AFTER = 600; // "Saving…" only for a write slower than this
const SAVED_FOR = 2000;
const UNDO_FOR = 6000;
const FAILED = 'That didn’t save. Check your connection and try again.';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Step 1: genres ---------------------------------------------------------------------------------------

/**
 * The two-column genre grid (§2.2, G4), each cell a toggle. `selected` is a Set the grid changes in place;
 * `onChange()` runs after every toggle. The outline is drawn inside the cell, so nothing moves (S7).
 */
export function subjectGrid(selected, onChange, { label = 'Genres', topics = null } = {}) {
  const list = h('ul', { class: 'ob-subjects', role: 'list', 'aria-label': label });
  const cell = ([id, name]) => {
    const b = h(
      'button',
      { type: 'button', class: 'ob-subject', 'aria-pressed': String(selected.has(id)), 'data-genre': id },
      h('span', { class: 'ob-tick', 'aria-hidden': 'true' }, '✓'),
      h('span', { class: 'ob-subject-name' }, name),
    );
    const li = h('li', {}, b);
    b.addEventListener('click', () => {
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      b.setAttribute('aria-pressed', String(selected.has(id)));
      if (topics) topicRow(topics, li, id, name, selected.has(id), true);
      onChange();
    });
    return li;
  };
  const cells = GENRE_ROWS.map(cell);
  list.append(...cells);
  if (topics) for (const li of cells) if (selected.has(li.firstChild.dataset.genre)) {
    const [id, name] = GENRE_ROWS.find(([x]) => x === li.firstChild.dataset.genre);
    topicRow(topics, li, id, name, true, false);
  }
  return list;
}

/**
 * Topics (M4 step 1): under a ticked genre, its sub-genres as a row of text toggles across the grid, opened in
 * place (150 ms, none under reduced motion). The row follows the subject's cell in the list, and the grid packs densely,
 * so it sits under that cell's row. `topics`: { list(subject), chosen: Map subject -> Set of ids, onChange() }.
 */
const CLOSING = new WeakMap(); // a topic row -> the timer that removes it once it has closed
function topicRow(topics, li, id, name, open, animate) {
  const old = li.nextElementSibling?.classList.contains('ob-topics') ? li.nextElementSibling : null;
  if (!open) {
    if (!old) return;
    if (!animate || reduced()) old.remove();
    else {
      old.classList.remove('ob-open');
      CLOSING.set(old, setTimeout(() => old.remove(), 160));
    }
    return;
  }
  // Ticked again while it was closing (Vera, PR 399): keep the row and open it back up.
  if (old) {
    clearTimeout(CLOSING.get(old));
    CLOSING.delete(old);
    old.classList.add('ob-open');
    return;
  }
  const row = h('li', { class: 'ob-topics', 'data-topics': id });
  li.after(row);
  Promise.resolve(topics.list(id))
    .catch(() => [])
    .then((all) => {
      const items = (all || []).filter((t) => t && typeof t.id === 'string' && t.label);
      if (!items.length || !row.isConnected) return row.remove();
      const chosen = topics.chosen.get(id) || new Set();
      topics.chosen.set(id, chosen);
      const toggle = (t) => {
        const b = h('button', { type: 'button', class: 'ob-topic', 'aria-pressed': String(chosen.has(t.id)) }, t.label);
        b.addEventListener('click', () => {
          if (chosen.has(t.id)) chosen.delete(t.id);
          else chosen.add(t.id);
          b.setAttribute('aria-pressed', String(chosen.has(t.id)));
          topics.onChange();
        });
        return h('li', {}, b);
      };
      row.append(
        h('div', { class: 'ob-topics-in' }, h('ul', { class: 'ob-topic-list', role: 'list', 'aria-label': `${name} topics` }, items.map(toggle))),
      );
      if (!animate || reduced()) row.classList.add('ob-open');
      else requestAnimationFrame(() => requestAnimationFrame(() => row.classList.add('ob-open')));
    });
}

/**
 * Saves from the current state, one write at a time; a change made while one is out is sent when it lands, so two
 * quick picks are both kept (S3). `status` gets "Saved" for 2 s after the last write, beside the line (S8).
 */
export function serialSaver(save, status) {
  let out = null;
  let again = false;
  let timer = null;
  const say = (text, cls = '') => {
    status.textContent = text;
    status.className = `ob-status ${cls}`.trim();
  };
  const run = async (value) => {
    if (out) {
      again = true;
      return out;
    }
    do {
      again = false;
      const now = value();
      out = save(now);
      try {
        await out;
        clearTimeout(timer);
        say('Saved');
        timer = setTimeout(() => say(''), SAVED_FOR);
      } catch {
        say(FAILED, 'ob-error');
      } finally {
        out = null;
      }
    } while (again);
  };
  run.settled = async () => {
    while (out) await out.catch(() => {});
  };
  return run;
}

/** Step header: "Step 1 of 2", the heading and its one line, with the status beside the line. */
function stepHead(step, title, line, status) {
  return [
    h('p', { class: 'ob-step' }, `Step ${step} of 2`),
    h('h1', { class: 'ob-h1', tabindex: '-1' }, title),
    h('p', { class: 'ob-line' }, ...[line].flat(), ' ', status),
  ];
}

/** The sticky bar: the main button and Skip, 44 px each. */
function stepBar(main, skip) {
  return h('div', { class: 'ob-bar' }, h('div', { class: 'ob-bar-in' }, main, skip));
}

export function subjectsStep(site) {
  const status = h('span', { class: 'ob-status', role: 'status', 'aria-live': 'polite' });
  const page = h('section', { class: 'ob-page', 'aria-labelledby': 'ob-h' });
  const selected = new Set();
  const save = serialSaver((ids) => site.saveGenres(ids), status);
  // Topics are kept only for genres still ticked, ids only (Forge: the PATCH allowlist takes no free text).
  const chosen = new Map();
  const topicMap = () =>
    Object.fromEntries([...chosen].filter(([s, ids]) => selected.has(s) && ids.size).map(([s, ids]) => [s, [...ids]]));
  const saveTopics = site.saveTopics ? serialSaver((map) => site.saveTopics(map), status) : null;
  const topics = site.topics ? { list: (s) => site.topics(s), chosen, onChange: () => saveTopics?.(topicMap) } : null;
  // (A toggle saves straight away; a genre tick saves topics only when what's kept changes.)
  const go = async (href) => {
    await save.settled();
    await saveTopics?.settled();
    site.navigate(href);
  };
  const grid = h('div', { class: 'ob-grid-wrap' });
  page.append(
    ...stepHead(
      1,
      'What do you read?',
      ['Pick a few. You can change this any time in ', h('a', { href: site.tasteHref || '/taste' }, 'Your taste'), '.'],
      status,
    ),
    grid,
    stepBar(
      h('button', { type: 'button', class: 'ob-main', onclick: () => go(site.next || '/welcome/rate') }, 'Continue'),
      h('button', { type: 'button', class: 'ob-text', onclick: () => go(site.home) }, 'Skip'),
    ),
  );
  page.querySelector('h1').id = 'ob-h';
  Promise.all([Promise.resolve(site.loadGenres()).catch(() => []), Promise.resolve(site.loadTopics?.()).catch(() => null)]).then(
    ([ids, saved]) => {
      for (const id of Array.isArray(ids) ? ids : []) if (GENRE_LABEL[id]) selected.add(id);
      for (const [s, list] of Object.entries(saved || {}))
        if (Array.isArray(list)) chosen.set(s, new Set(list.filter((x) => typeof x === 'string')));
      let last = JSON.stringify(topicMap());
      const changed = () => {
        save(() => [...selected]);
        // Unticking a genre drops its topics from what's saved; ticking it again brings them back.
        const now = JSON.stringify(topicMap());
        if (saveTopics && now !== last) {
          last = now;
          saveTopics(topicMap);
        }
      };
      grid.replaceChildren(subjectGrid(selected, changed, { label: 'What do you read?', topics }));
    },
  );
  // The grid's height is held while it loads, so nothing below it moves (CLS 0).
  grid.append(subjectGrid(selected, () => {}, { label: 'What do you read?' }));
  return page;
}

// ---- The rate strip (§E), used by step 2, Home and My books -------------------------------------------------

const snoozed = () => {
  try {
    const until = Number(localStorage.getItem(SNOOZE_KEY) || 0);
    return until > Date.now();
  } catch {
    return false;
  }
};
const flag = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {}
  return null;
};
/** "Haven't read it" (§E.1): ids kept on this browser only, newest last, so those books don't come back. */
export const skipped = {
  all() {
    try {
      const ids = JSON.parse(localStorage.getItem(SKIP_KEY) || '[]');
      return new Set(Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  },
  set(id, on) {
    try {
      const ids = [...skipped.all()].filter((x) => x !== id);
      if (on) ids.push(id);
      localStorage.setItem(SKIP_KEY, JSON.stringify(ids.slice(-SKIP_MAX)));
    } catch {}
  },
};
// Bylines in a row (Juno on #359): one line, the full width, no ellipsis. The line shows the longest true form that
// fits, on the §7.2a ladder: every name, then names without middle initials ("Christopher R. Browning" ->
// "Christopher Browning"), then surnames, then "{Surname} and N more", then the first surname. The title keeps the
// full line. Nothing is invented: each form only drops words from the names as stored.
const SUFFIX = /^(?:jr\.?|sr\.?|ii|iii|iv)$/i;
const words = (name) => name.replace(/,/g, '').split(/\s+/).filter((w) => w && !SUFFIX.test(w));
const noInitials = (name) => {
  const w = words(name);
  return w.filter((x, i) => i === 0 || i === w.length - 1 || !/^(?:[A-Z]\.)+$/.test(x)).join(' ');
};
const surname = (name) => {
  const w = words(name);
  let i = w.length - 1;
  while (i > 1 && /^(?:van|von|der|den|ter|de|da|du|le|la)$/i.test(w[i - 1])) i -= 1;
  return w.slice(i).join(' ');
};
const joinNames = (ns) => (ns.length < 3 ? ns.join(' and ') : `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`);
/** The forms a row's byline may take, longest first, without repeats. */
export function bylineForms(authors) {
  const names = (authors || []).filter(Boolean);
  if (!names.length) return [''];
  const n = names.length;
  const more = (s) => `${s} and ${n - 1} more`;
  const forms = [
    joinNames(names),
    joinNames(names.map(noInitials)),
    ...(n > 1 ? [joinNames(names.map(surname))] : []),
    ...(n > 2 ? [more(names[0]), more(noInitials(names[0]))] : []),
    ...(n > 1 ? [more(surname(names[0]))] : []),
    surname(names[0]),
  ];
  return [...new Set(forms)];
}
const FORMS = new WeakMap(); // byline element -> its forms
const byline = (authors) => {
  const forms = bylineForms(authors);
  const p = h('p', { class: 'ob-authors', title: forms[0] }, forms[0]);
  FORMS.set(p, forms);
  return p;
};
/** A line of text that steps down through `forms`, longest first, to the first that fits its line (fitBylines). */
const fitted = (forms) => {
  const span = h('span', { class: 'ob-fit' }, forms[0]);
  FORMS.set(span, forms);
  return span;
};
/**
 * Sets each byline, and each fitted line, under `root` to the first form that fits its line. Run whenever rows go in
 * or the width changes. A fitted span is measured by the value line it sits in, so "Skipped {Title}. Undo" never
 * wraps and the row keeps its height (Vera on app #249).
 */
const fitBylines = (root) => {
  const sel = '.ob-authors, .ob-fit';
  for (const p of root.matches?.(sel) ? [root] : root.querySelectorAll(sel)) {
    const forms = FORMS.get(p);
    if (!forms || !p.isConnected) continue;
    // A value line is only as wide as what it holds, so a fitted line is measured against the row's text column.
    const fit = p.classList.contains('ob-fit');
    const room = fit ? p.closest('.ob-body, .ob-row') : p;
    for (const [i, f] of forms.entries()) {
      p.textContent = f;
      if ((fit ? p.parentElement.scrollWidth : p.scrollWidth) <= room.clientWidth || i === forms.length - 1) break;
    }
  }
};

const snooze = () => {
  try {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 864e5));
  } catch {}
};

/**
 * `mode`: 'onboarding' (no heading, no Not now: the step has them), 'home' (heading, Not now, snoozable) or
 * 'mybooks' (heading, no Not now, shown even when snoozed) or 'taste' (Your taste, M3: five at a time, never hidden at
 * five ratings, "{n} rated" once past five). `prefer`: genres (or a promise of them) whose books come first. On
 * home, `site.tasteHref` makes the heading a link to Your taste.
 * `onCount(n)` hears how many this strip has rated. Returns the element, or an empty one when there's nothing to ask.
 */
export function rateStrip(
  site,
  { mode = 'home', level = mode === 'mybooks' ? 3 : 2, prefer = [], onCount = () => {}, onChange = () => {} } = {},
) {
  // Headings follow the page: the strip's own at `level`, each book one below it; the sign-up step has no strip
  // heading, so its books sit right under the page's h1 (Vera, #238).
  let rowLevel = mode === 'onboarding' ? 2 : level + 1;
  const taste = mode === 'taste';
  const per = mode === 'onboarding' || taste ? PAGE : NUDGE_PAGE;
  const box = h('section', {
    class: `ob-strip ob-strip-${mode}`,
    'aria-labelledby': mode === 'onboarding' ? null : 'ob-strip-h',
  });
  if (mode === 'home' && snoozed()) return box;
  if (mode !== 'onboarding' && !taste && flag(DONE_KEY)) return box;
  // The count is there from first paint, in a box as wide as its longest text, so it never re-lays the heading when
  // the ratings arrive or the number grows (CLS on /taste at 320, Vera).
  const progress = h('span', { class: 'ob-progress' }, mode === 'onboarding' ? '' : `0 of ${GOAL}`);
  const home = mode === 'home' && !taste && Boolean(site.tasteHref);
  const live = h('p', { class: 'ob-sr', role: 'status', 'aria-live': 'polite' });
  const list = h('ol', { class: 'ob-rows', role: 'list' });
  // A byline is refitted when the rows change width (rotation, a resize) and once the web font is in.
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => fitBylines(list)).observe(list);
  document.fonts?.ready.then(() => fitBylines(list));
  const tools = h('div', { class: 'ob-tools' });
  let pool = [];
  let at = 0; // the first of the five on screen
  let before = 0; // ratings the reader had before this strip
  const rated = new Map(); // book id -> { value, entry } rated here

  const count = () => before + [...rated.values()].filter((r) => r.value).length;
  const drawProgress = () => {
    // Your taste drops the target once it's met (M3): "12 rated", not "5 of 5".
    progress.textContent =
      mode === 'onboarding' ? '' : taste && count() >= GOAL ? `${count()} rated` : `${Math.min(count(), GOAL)} of ${GOAL}`;
    onCount([...rated.values()].filter((r) => r.value).length);
  };

  const skeleton = () =>
    list.replaceChildren(
      ...Array.from({ length: per }, () =>
        h(
          'li',
          { class: 'ob-row ob-skel', 'aria-hidden': 'true' },
          h('span', { class: 'ob-cover' }),
          h('span', { class: 'ob-skel-lines' }),
        ),
      ),
    );

  const row = (book, note = null) => {
    const value = h('span', { class: 'ob-value' });
    let shown = rated.get(book.id)?.value || 0;
    let timer = null;
    let seq = 0;
    let undoTo;
    const say = (text, undo = null) => {
      put(value, text, undo ? [' ', h('button', { type: 'button', class: 'ob-text ob-undo', onclick: undo }, 'Undo')] : []);
    };
    // The value line holds one thing at a time (§E.1, Juno on #359): "Haven't read it" on an unrated row, "Your
    // rating: n" once rated, or a passing Saved/Skipped line with its Undo.
    const settledText = () => (shown ? say(`Your rating: ${ratingWords(shown)}`) : put(value, skip));
    const write = (next) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const mine = ++seq;
        const slow = setTimeout(() => mine === seq && say('Saving…'), SAVING_AFTER);
        try {
          await site.rate(book, next);
          if (mine !== seq) return;
          rated.set(book.id, { value: next });
          drawProgress();
          onChange();
          say('Saved', () => {
            const back = undoTo ?? null;
            undoTo = undefined;
            input.show(back);
            shown = back || 0;
            write(back);
          });
          setTimeout(() => mine === seq && settledText(), Math.max(SAVED_FOR, UNDO_FOR));
          if (count() >= GOAL) flag(DONE_KEY, '1');
          if (count() >= GOAL && mode !== 'onboarding' && !taste) thanks();
          else if (visible().every((b) => rated.get(b.id)?.value)) tools.classList.add('ob-tools-next');
        } catch {
          if (mine !== seq) return;
          shown = rated.get(book.id)?.value || 0;
          input.show(shown);
          say(FAILED);
        } finally {
          clearTimeout(slow);
        }
      }, SAVE_DELAY);
    };
    const input = stars(book.title, shown, (next, prev) => {
      if (undoTo === undefined) undoTo = prev;
      shown = next || 0;
      // A laurel means "I read it" (§E.1): a rated row loses "Haven't read it".
      settledText();
      live.textContent = shown ? `Rated: ${ratingWords(shown)}.` : 'Rating cleared.';
      write(next);
    });
    const skip = h(
      'button',
      { type: 'button', class: 'ob-text ob-skip', 'aria-label': `Haven’t read it: ${book.title}`, onclick: () => notRead(book, li) },
      'Haven’t read it',
    );
    if (note) say(...note);
    else settledText();
    const href = site.bookHref(book);
    const li = h(
      'li',
      { class: 'ob-row', 'data-book': book.id },
      h('a', { href, class: 'ob-cover-link', tabindex: '-1', 'aria-hidden': 'true' }, site.cover(book)),
      h(
        'div',
        { class: 'ob-body' },
        h(`h${rowLevel}`, { class: 'ob-title' }, h('a', { href }, book.title)),
        byline(book.authors),
        h('div', { class: 'ob-rate' }, input, value),
      ),
    );
    settle.set(li, settledText);
    return li;
  };
  const settle = new WeakMap(); // row -> put its value line back to its resting state

  // "Haven't read it" (§E.1): the row becomes the next book in place, at the same height; nothing is shelved or sent,
  // only a skip kept on this browser. "Skipped {Title}. Undo" sits in the new row's value line for 6 s.
  const swapRow = (old, next, then = () => {}) => {
    const i = drawn.indexOf(old);
    if (i >= 0) drawn[i] = next;
    if (reduced() || typeof old.animate !== 'function') return (old.replaceWith(next), fitBylines(next), then());
    old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 }).finished.then(() => {
      old.replaceWith(next);
      fitBylines(next);
      then();
      next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    });
  };
  const notRead = (book, li) => {
    const i = pool.indexOf(book);
    if (i < 0) return;
    skipped.set(book.id, true);
    // The next book not on screen and not rated here takes this one's place.
    let j = at + per;
    while (j < pool.length && rated.get(pool[j].id)?.value) j++;
    const next = pool[j] || null;
    if (next) {
      pool.splice(j, 1);
      pool[i] = next;
    } else pool.splice(i, 1);
    let undone = false;
    const undo = () => {
      if (undone) return;
      undone = true;
      skipped.set(book.id, false);
      if (next) {
        pool[i] = book;
        pool.splice(j, 0, next);
      } else pool.splice(i, 0, book);
      const back = row(book);
      live.textContent = `${book.title} is back.`;
      swapRow(current, back, () => back.querySelector('.ob-skip')?.focus({ preventScroll: true }));
    };
    // The title steps down to its short form, then to none, rather than wrap the line (no ellipsis).
    const short = book.title.split(/\s*:\s/)[0].trim();
    const note = [fitted([...new Set([`Skipped ${book.title}.`, `Skipped ${short}.`, 'Skipped.'])]), undo];
    // With no book left to offer, the row's place holds only the Undo line until it goes.
    const current = next
      ? row(next, note)
      : h('li', { class: 'ob-row ob-row-gone' }, h('span', { class: 'ob-value' }, note[0], ' ', h('button', { type: 'button', class: 'ob-text ob-undo', onclick: undo }, 'Undo')));
    live.textContent = next ? `Skipped ${book.title}. Next: ${next.title}.` : `Skipped ${book.title}.`;
    // Focus follows the tap to the Undo in its place, so a keyboard is never dropped back at the top.
    const had = li.contains(document.activeElement);
    swapRow(li, current, () => had && current.querySelector('.ob-undo')?.focus({ preventScroll: true }));
    setTimeout(() => {
      if (undone || !current.isConnected) return;
      const v = current.querySelector('.ob-value');
      const focused = v?.contains(document.activeElement);
      // Only if the line still holds the skip note: a rating made since owns it now.
      if (next) v?.textContent.startsWith('Skipped') && settle.get(current)?.();
      else current.remove();
      if (focused) current.querySelector('.ob-skip')?.focus({ preventScroll: true });
      if (!next && !list.childElementCount && at + per >= Math.min(pool.length, MAX_SHOWN)) box.replaceChildren();
    }, UNDO_FOR);
  };

  const visible = () => pool.slice(at, at + per);
  let drawn = []; // the rows last drawn, which may still be waiting out the fade before they're in the box
  const drawRows = () => {
    tools.classList.remove('ob-tools-next');
    const rows = visible().map((b) => row(b));
    drawn = rows;
    const swap = () => (list.replaceChildren(...rows), fitBylines(list));
    if (!list.childElementCount || reduced() || typeof list.animate !== 'function') swap();
    else
      list.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 }).finished.then(() => {
        swap();
        list.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
      });
    const more = at + per < Math.min(pool.length, MAX_SHOWN);
    put(
      tools,
      more
        ? h('button', { type: 'button', class: 'ob-text ob-more', onclick: () => ((at += per), drawRows()) }, 'Show other books')
        : h('span', { class: 'ob-muted' }, 'That’s all for now'),
      mode === 'home'
        ? h(
            'button',
            {
              type: 'button',
              class: 'ob-text ob-later',
              onclick: () => {
                snooze();
                box.replaceChildren();
                box.hidden = true;
              },
            },
            'Not now',
          )
        : null,
    );
  };

  const thanks = () => {
    put(
      box,
      h(
        'p',
        { class: 'ob-thanks', role: 'status' },
        'Thanks. Your picks now use your ratings.',
        site.forYou ? [' ', h('a', { href: site.forYou }, 'See For you')] : null,
      ),
    );
  };

  put(
    box,
    mode === 'onboarding'
      ? null
      : home
        ? // On home the strip is one of the rails (R3-41, Juno): a plain section heading like its siblings', and the way
          // into Your taste as the head's own link, where the rails put See all. The count sits under it, by the line.
          h(
            'div',
            { class: 'ob-strip-head sec-h' },
            h(`h${level}`, { id: 'ob-strip-h', class: 'ob-h2 sh' }, 'Rate what you’ve read'),
            h('a', { class: 'ob-start', href: site.tasteHref }, 'Start'),
          )
        : h(
            'div',
            { class: 'ob-strip-head' },
            h(`h${level}`, { id: 'ob-strip-h', class: 'ob-h2' }, taste ? 'Rate what you’ve read' : 'Rate books you’ve read'),
            progress,
          ),
    mode === 'onboarding'
      ? null
      : home
        ? h('div', { class: 'ob-sub' }, h('p', { class: 'ob-line' }, 'Your picks use your ratings. Only you see them.'), progress)
        : h('p', { class: 'ob-line' }, 'Your picks use your ratings. Only you see them.'),
    list,
    tools,
    live,
  );
  skeleton();
  // My books moves one strip between the empty page (h2) and What you've read (h3), so it keeps its stars, Undo and
  // focus across the redraw that the first rating causes (Vera, app PR 238).
  box.setLevel = (n) => {
    if (mode === 'onboarding' || n === level) return;
    level = n;
    rowLevel = n + 1;
    const retag = (el, tag) => {
      const to = h(tag, {});
      for (const a of el.attributes) to.setAttribute(a.name, a.value);
      to.append(...el.childNodes);
      el.replaceWith(to);
    };
    for (const el of box.querySelectorAll('#ob-strip-h')) retag(el, `h${level}`);
    // The rows too, even ones not yet swapped in (Vera, app PR 238: the books arrived first, so their titles missed).
    for (const el of new Set([
      ...box.querySelectorAll('.ob-title'),
      ...drawn.flatMap((r) => [...r.querySelectorAll('.ob-title')]),
    ]))
      retag(el, `h${rowLevel}`);
  };

  Promise.all([site.candidates(), site.shelf(), Promise.resolve(prefer).catch(() => [])])
    .then(([books, mine, preferred]) => {
      before = mine.rated || 0;
      if (before >= GOAL) flag(DONE_KEY, '1');
      if (mode !== 'onboarding' && !taste && before >= GOAL) return box.replaceChildren();
      const first = new Set(preferred);
      const gone = skipped.all();
      const fresh = books.filter((b) => !mine.keys.has(bookKey(b)) && !gone.has(b.id));
      // A book of a chosen genre first (`genre`; an older candidate list has only `subject`, which matches nothing new).
      const isChosen = (b) => first.has(b.genre) || first.has(b.subject);
      pool = [...fresh.filter(isChosen), ...fresh.filter((b) => !isChosen(b))];
      // Your taste keeps its heading and count with nothing left to ask, so the page never loses its first section.
      if (!pool.length && taste) {
        drawProgress();
        return put(list, h('li', { class: 'ob-row ob-row-gone' }, h('span', { class: 'ob-muted' }, 'No more books to ask about for now.')));
      }
      if (!pool.length) return box.replaceChildren();
      drawProgress();
      drawRows();
    })
    .catch(() =>
      taste
        ? put(list, h('li', { class: 'ob-row ob-row-gone' }, h('span', { class: 'ob-muted' }, 'Books to rate couldn’t load just now.')))
        : box.replaceChildren(),
    );
  return box;
}

export function rateStep(site) {
  const page = h('section', { class: 'ob-page', 'aria-labelledby': 'ob-h' });
  const done = h('button', { type: 'button', class: 'ob-main', onclick: () => site.navigate(site.home) }, 'Done');
  page.append(
    ...stepHead(
      2,
      'Rate books you’ve read',
      'Your picks use your ratings. Only you see them.',
      h('span', { class: 'ob-status' }),
    ),
    h('div', { class: 'ob-strip-wrap' }),
    stepBar(done, h('button', { type: 'button', class: 'ob-text', onclick: () => site.navigate(site.home) }, 'Skip')),
  );
  page.querySelector('h1').id = 'ob-h';
  page.querySelector('.ob-strip-wrap').append(
    rateStrip(site, {
      mode: 'onboarding',
      prefer: site.loadGenres(),
      onCount: (n) => (done.textContent = n ? `Done, ${n} rated` : 'Done'),
    }),
  );
  return page;
}

// ---- Step 2 (M4): Tap books you loved ---------------------------------------------------------------------------

const LOVED_PAGE = 12; // covers per load, and per "Show more"
const GOOD_START = 3; // Rhea: three taps is the "good start" mark
const GOODREADS_KEY = 'stoa.welcome.goodreads'; // the import line is offered once on this browser

/**
 * "Tap books you loved" (SPEC-MYBOOKS-M §M4, SPEC-COLDSTART-rhea): a grid of real covers from `site.pickerNext`. A tap
 * marks the book read and loved, no stars; a second tap takes it back. The bar counts the picks, says "Good start"
 * at three, and Done is always there (with none picked it is the skip). No model is called; the adapter's picker
 * runs on the site's own server from the shelf and the genres the reader chose.
 */
export function lovedStep(site) {
  const page = h('section', { class: 'ob-page ob-loved', 'aria-labelledby': 'ob-h' });
  const status = h('span', { class: 'ob-status', role: 'status', 'aria-live': 'polite' });
  const count = h('p', { class: 'ob-picked', role: 'status', 'aria-live': 'polite' }, '0 picked');
  const grid = h('ul', { class: 'ob-covers', role: 'list', 'aria-label': 'Books to tap' });
  const more = h('button', { type: 'button', class: 'ob-text ob-more', hidden: true }, 'Show more');
  const done = h('button', { type: 'button', class: 'ob-main', onclick: () => finish() }, 'Done');
  const shown = []; // ids, in the order shown
  const loved = new Map(); // id -> { on, saved, run } (run: this book's writes until on matches saved)
  let genres = [];
  let topics = {};
  let loading = null;

  const picked = () => [...loved.values()].filter((x) => x.on).length;
  const drawCount = () => {
    const n = picked();
    count.textContent = n >= GOOD_START ? 'Good start. Your picks are ready.' : `${n} picked`;
    count.classList.toggle('ob-good', n >= GOOD_START);
  };
  // Done leaves only when every book's last tap is written (or has failed back), follow-up writes included (Vera, PR 399).
  const settled = async () => {
    for (let runs = [...loved.values()].map((x) => x.run).filter(Boolean); runs.length; ) {
      await Promise.all(runs).catch(() => {});
      runs = [...loved.values()].map((x) => x.run).filter(Boolean);
    }
  };
  const finish = async () => {
    await settled();
    site.navigate(site.forYou || site.home);
  };

  // One write per book at a time; the last tap wins, and a failed write puts the cover back as it was saved.
  const drain = async (book, b, st) => {
    while (st.on !== st.saved) {
      const want = st.on;
      try {
        await site.love(book, want);
        st.saved = want;
        status.textContent = '';
        status.className = 'ob-status';
      } catch {
        st.on = st.saved;
        b.setAttribute('aria-pressed', String(st.on));
        drawCount();
        status.textContent = FAILED;
        status.className = 'ob-status ob-error';
      }
    }
  };
  const set = (book, b, on) => {
    const st = loved.get(book.id) || { on: false, saved: false, run: null };
    loved.set(book.id, st);
    st.on = on;
    b.setAttribute('aria-pressed', String(on));
    drawCount();
    if (!st.run) st.run = drain(book, b, st).finally(() => (st.run = null));
    return st.run;
  };

  // A book the import already put on Read shows ticked with nothing written; untick it and the adapter takes back
  // only what a tap added.
  const mark = (book, b) => {
    loved.set(book.id, { on: true, saved: true, run: null });
    b.setAttribute('aria-pressed', 'true');
    drawCount();
  };

  const tile = (book) => {
    const name = `${book.title}${book.authors?.length ? ` by ${book.authors.join(', ')}` : ''}`;
    const b = h(
      'button',
      { type: 'button', class: 'ob-cover-b', 'aria-pressed': 'false', 'aria-label': name, 'data-book': book.id },
      site.cover(book, { width: 104 }),
      h('span', { class: 'ob-check', 'aria-hidden': 'true' }, '✓'),
    );
    b.addEventListener('click', () => set(book, b, b.getAttribute('aria-pressed') !== 'true'));
    const li = h('li', {}, b);
    captions.push([li, b, book]);
    return { li, b };
  };
  // A reader can't pick a book they can't name (Juno on PR 399): a typeset cover whose title still can't fit its cover
  // at 11 px, hyphens and all, gets the title under it, wrapping, never clamped. Checked as covers go in, once the
  // fonts are in, and on a resize.
  const captions = [];
  const caption = () => {
    for (const [li, b, book] of captions) {
      const t = b.querySelector('.cv-none b');
      const short = !!t && t.isConnected && (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1);
      const cap = li.querySelector('.ob-cap');
      if (short && !cap) li.append(h('p', { class: 'ob-cap', 'aria-hidden': 'true' }, book.title));
      else if (!short && cap) cap.remove();
    }
  };
  const recaption = () => requestAnimationFrame(caption);
  document.fonts?.ready.then(recaption);
  if (typeof ResizeObserver === 'function') new ResizeObserver(recaption).observe(grid);

  const load = () => {
    if (loading) return loading;
    more.hidden = true;
    loading = Promise.resolve(site.pickerNext({ shown: [...shown], genres, topics, count: LOVED_PAGE }))
      .catch(() => [])
      .then((books) => {
        const fresh = (books || []).filter((b) => b?.id && !shown.includes(b.id)).slice(0, LOVED_PAGE);
        const first = !shown.length;
        if (first) grid.replaceChildren();
        for (const book of fresh) {
          shown.push(book.id);
          const t = tile(book);
          grid.append(t.li);
          if (pre.has(book.id)) mark(book, t.b);
        }
        more.hidden = fresh.length < LOVED_PAGE;
        recaption();
        if (first && !fresh.length) grid.replaceChildren(h('li', { class: 'ob-none' }, 'No books to show yet. Done takes you to your picks.'));
      })
      .finally(() => (loading = null));
    return loading;
  };
  more.addEventListener('click', () => {
    const at = grid.children.length;
    load().then(() => grid.children[at]?.querySelector('button')?.focus());
  });

  // Goodreads (one time): the line until the import runs; on the way back, its matched books come pre-ticked.
  const imported = site.imported || null;
  const pre = new Set((imported?.books || []).map((b) => b.id).filter(Boolean));
  let offer = null;
  if (imported) {
    flag(GOODREADS_KEY, '1');
    const n = imported.books?.length || 0;
    const m = imported.missing || 0;
    offer = h('p', { class: 'ob-line ob-gr' }, `${n} ${n === 1 ? 'book' : 'books'} imported, ${m} not in our catalog`);
  } else if (site.goodreadsHref && !flag(GOODREADS_KEY)) {
    offer = h(
      'p',
      { class: 'ob-line ob-gr' },
      'On Goodreads? ',
      h('a', { href: site.goodreadsHref, onclick: () => flag(GOODREADS_KEY, '1') }, 'Import your books'),
    );
  }

  page.append(
    ...stepHead(2, 'Tap books you loved', 'Tap any you’ve read and liked. Three is a good start.', status),
    offer || '',
    grid,
    more,
    h('div', { class: 'ob-bar' }, h('div', { class: 'ob-bar-in' }, count, done)),
  );
  page.querySelector('h1').id = 'ob-h';
  // The grid holds its room while the first covers load, so nothing below it moves.
  for (let i = 0; i < LOVED_PAGE; i += 1)
    grid.append(h('li', { class: 'ob-cover-skel', 'aria-hidden': 'true' }, h('span', { class: 'ob-cover-ph' })));
  Promise.all([
    Promise.resolve(site.loadGenres?.()).catch(() => []),
    Promise.resolve(site.loadTopics?.()).catch(() => ({})),
  ]).then(([s, t]) => {
    genres = Array.isArray(s) ? s : [];
    topics = t && typeof t === 'object' ? t : {};
    // Books the import matched go first, ticked, then the picker's.
    if (imported?.books?.length) {
      grid.replaceChildren();
      for (const book of imported.books) {
        if (!book?.id || shown.includes(book.id)) continue;
        shown.push(book.id);
        const tl = tile(book);
        grid.append(tl.li);
        mark(book, tl.b);
      }
    }
    load();
  });
  drawCount();
  return page;
}
