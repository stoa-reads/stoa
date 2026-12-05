// The Stoa shelf (SPEC-SHELF, Juno 02:20 UTC Nov 10): a reader's Read books as spines standing on flat stone ledges,
// with plain pilasters from 1024 px. One component for stoareads.app and stoareads.com, and later a club's shelf; it
// imports nothing but the shared dom helper, so either site (and My books, M2) can mount it.
//
//   shelf({ books, groups, onOpen, onAdd, toneOf, label, storage }) -> Element
//
//   books      [{ id, title, authors, pages?, favourite?, rating? }] in shelf order (Recent: one continuous shelf)
//   groups     optional [{ label, books }] instead (Year, Subject, Rating): a heading and a shelf for each
//   onOpen     (book, spine, settle) the quick sheet; call settle() when it closes and the spine sinks back
//   onAdd      opens the site's "Add a book" for Read, for the empty shelf's link (or null for no link)
//   toneOf     (book) -> one of the 13 subject tones ('history' to 'arts'), or null for the plain tone
//   label      the list's accessible name ("Read")
//   longOk     (book) -> true for a title checked with no established short form: it may take 84 px in six lines
//   storage    { get(key), set(key, value) } for the "last seen" ids behind the slide-in; omit for no animation
//
// Spines never show a cover image: a shelf of 500 is cheap and covers are never self-hosted. Sizes are fixed per book,
// so nothing moves as the shelf draws (CLS 0). The title steps down 15/13/11 px to fit two lines, then the spine widens
// a step at a time and allows three, then four; never an ellipsis.

import { h } from '../../onboarding/dom.js';
import { ratingWords } from '../../onboarding/stars.js';

export const TONES = [
  'history',
  'lives',
  'society',
  'politics',
  'economics',
  'business',
  'nature',
  'science',
  'technology',
  'health',
  'mind',
  'philosophy',
  'arts',
];
const SEEN_KEY = 'stoa.shelf.seen';
/** Spines drawn at once; more as the reader scrolls (§7). */
export const BATCH = 60;
const WIDTHS = [44, 48, 52, 60];
const STEPS = [15, 13, 11];

/** The spine's width by page count (§3): under 250 pages 44, 250–499 52, 500 and over 60, unknown 48. */
export function spineWidth(pages) {
  const n = Number(pages);
  if (!Number.isFinite(n) || n <= 0) return 48;
  return n < 250 ? 44 : n < 500 ? 52 : 60;
}

/** The main title: before the colon, and without a trailing parenthetical ("Meditations (Penguin Classics)"). */
export const spineTitle = (title) =>
  String(title || '')
    .split(/\s*:\s/)[0]
    .replace(/\s*\([^()]*\)\s*$/, '')
    .trim();

/** The first author's surname, skipping Jr./Sr./II–IV. */
export function surname(authors) {
  const first = String((Array.isArray(authors) ? authors[0] : authors) || '').trim();
  const parts = first.split(/\s+/).filter((p) => !/^(?:jr\.?|sr\.?|ii|iii|iv)$/i.test(p));
  return parts.at(-1) || '';
}

/**
 * Syllable breaks for surnames too long for a spine's foot in two columns without one (Juno, #381: a hyphen the name
 * has, or a break set here, drawn with a hyphen). A soft hyphen (U+00AD) marks the break; Theo checks each one.
 */
export const SURNAME_BREAKS = new Map(
  [
    'Csikszent\u00ADmihalyi', // Theo: from the village Csíkszentmihály
    'Di\u00ADNicolantonio', // Theo: at the author's own capital N
    'Chandra\u00ADsekaran', // Theo: Chan-dra-se-ka-ran, the safest break
    'Higgin\u00ADbotham',
    'Politkov\u00ADskaya',
    'Masca\u00ADrenhas',
    'Mears\u00ADheimer',
    'Schwartz\u00ADfarb',
    'Giridhara\u00ADdas', // Theo: Giridhara + das
    'Stanislav\u00ADsky', // Theo: before the -sky suffix
    'Brynjolfs\u00ADson', // Theo: the patronymic Brynjolfs + son
  ].map((s) => [
    s.replace(/\u00AD/g, ''),
    s,
  ]),
);
/**
 * Where a single title word longer than a spine may break: the same morpheme breaks as the tiles' (stoareads.com
 * data/catalog/title-breaks.tsv, kept equal by a test there), drawn with a hyphen, and nowhere else.
 */
export const TITLE_BREAKS = new Map(
  ['Super|Freakonomics', 'Super|communicators', 'Macro|economics', 'Super|forecasting', 'Inter|dependence', 'Entre|pre|neur|ship', 'Conver|sation|alist', 'Super|intelligence', 'Un|account|ability', 'Bodhi|carya|vatara', 'Micro|cosmo|graphia', 'Post|modern|ization', 'Philanthro|capitalism', 'Radical|isation', 'Environ|mentalist', 'Neo|conservatism', 'Neo|conservatives']
    .map((s) => [s.replaceAll('|', ''), s.replaceAll('|', '\u00AD')]),
);
/**
 * A title word on file in TITLE_BREAKS, broken only where it needs to be: at one of its breaks, drawn with a real
 * hyphen in the same run, as forcedBreak draws one (R3-98: Chromium set a soft hyphen's break a word-space off the
 * text, Vera A on app #642). One break, the latest that fits, then two, then all; `fits(text)` measures. Null when the
 * word has no break on file or none fits.
 */
export function fileBreak(word, fits) {
  const on = TITLE_BREAKS.get(word);
  if (!on) return null;
  const parts = on.split('\u00AD');
  const at = [];
  for (let i = 1, n = 0; i < parts.length; i++) at.push((n += parts[i - 1].length));
  const join = (cuts) => cuts.reduce((t, c, k) => `${t.slice(0, c + k)}-${t.slice(c + k)}`, word);
  const sets = [...at.slice().reverse().map((c) => [c])];
  for (let a = at.length - 1; a >= 0; a--) for (let b = at.length - 1; b > a; b--) if (at.length > 2) sets.push([at[a], at[b]]);
  if (at.length > 1) sets.push(at);
  for (const cuts of sets) if (fits(join(cuts))) return join(cuts);
  return null;
}

/** A surname this long, with no hyphen and no break on file, goes to the build report for Theo (Juno, #381). */
export const LONG_SURNAME = 12;

/**
 * The last steps for a surname too long for two columns at 10 px with no break on file (Juno, #381): a break by hand at
 * the last letter that still fits each column, drawn with a real hyphen in the same run ("Vanderme-ersch"), keeping at
 * least 3 letters a piece; then three columns. `fits(text)` says whether the text fits its band. Returns the text to
 * set, or null when no break into `parts` pieces fits.
 */
export function forcedBreak(name, fits, parts = 2) {
  const plain = String(name).replace(/\u00AD/g, '');
  if (/[-\s]/.test(plain) || plain.length < 3 * parts) return null;
  const n = plain.length;
  if (parts === 2) {
    for (let k = n - 3; k >= 3; k -= 1) if (fits(`${plain.slice(0, k)}-${plain.slice(k)}`)) return `${plain.slice(0, k)}-${plain.slice(k)}`;
    return null;
  }
  for (let a = n - 6; a >= 3; a -= 1)
    for (let b = n - 3; b >= a + 3; b -= 1) {
      const t = `${plain.slice(0, a)}-${plain.slice(a, b)}-${plain.slice(b)}`;
      if (fits(t)) return t;
    }
  return null;
}

/**
 * A long title word broken before a common suffix ("Entrepreneur-ship", "Internationaliz-ation"), 3 letters at least
 * each side, when that fits; tried before the break at the last letter that fits (Juno on #389).
 */
const SUFFIXES = ['ology', 'ation', 'ship', 'ment', 'ness', 'ance', 'ence', 'able', 'ible', 'ism', 'ity', 'ing'];
export function suffixBreak(word, fits) {
  const lower = word.toLowerCase();
  for (const sfx of SUFFIXES) {
    if (!lower.endsWith(sfx) || word.length - sfx.length < 3) continue;
    const t = `${word.slice(0, -sfx.length)}-${word.slice(-sfx.length)}`;
    if (fits(t)) return t;
  }
  return null;
}

/** The surname as the foot sets it: with its syllable break, when it has one on file. */
export const footName = (name) => SURNAME_BREAKS.get(name) || name;

/** "{Title} by {Author}, rated {n} of 5, favorite" (§5, US spelling). */
export function spineName(b) {
  const by = Array.isArray(b.authors) && b.authors.length ? ` by ${b.authors.join(', ')}` : '';
  const rated = b.rating ? `, your rating: ${ratingWords(b.rating)}` : '';
  return `${b.title}${by}${rated}${b.favourite ? ', favorite' : ''}`;
}

/**
 * The ids this shelf hasn't shown before, to slide in (§6). The first visit (nothing stored) slides nothing, and
 * the stored set becomes every id now on the shelf. No storage: nothing slides.
 */
export function freshIds(ids, storage) {
  if (!storage) return new Set();
  let seen = null;
  try {
    const raw = storage.get(SEEN_KEY);
    seen = raw ? new Set(JSON.parse(raw)) : null;
  } catch {
    seen = null;
  }
  try {
    storage.set(SEEN_KEY, JSON.stringify(ids));
  } catch {}
  return seen ? new Set(ids.filter((id) => !seen.has(id))) : new Set();
}

/**
 * Where the arrow keys go in a group's spines (§5): Left/Right step through the list, Up/Down go to the spine in
 * the row above or below that's nearest across. `boxes` are the spines' { top, left } in order.
 */
export function nextIndex(boxes, i, key) {
  if (key === 'ArrowLeft') return Math.max(0, i - 1);
  if (key === 'ArrowRight') return Math.min(boxes.length - 1, i + 1);
  if (key === 'Home') return 0;
  if (key === 'End') return boxes.length - 1;
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return i;
  const here = boxes[i];
  const rows = [...new Set(boxes.map((b) => b.top))].sort((a, b) => a - b);
  const r = rows.indexOf(here.top) + (key === 'ArrowDown' ? 1 : -1);
  if (r < 0 || r >= rows.length) return i;
  let best = i;
  let gap = Infinity;
  boxes.forEach((b, j) => {
    if (b.top !== rows[r]) return;
    const d = Math.abs(b.left - here.left);
    if (d < gap) [best, gap] = [j, d];
  });
  return best;
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One spine: a button in the subject's tone, its title set vertically, the surname at the foot. */
function spine(b, { toneOf, onOpen, fresh, longOk }) {
  const tone = toneOf?.(b);
  const width = spineWidth(b.pages);
  const name = surname(b.authors);
  const button = h(
    'button',
    {
      type: 'button',
      class: `sh-sp sh-t-${TONES.includes(tone) ? tone : 'none'}${fresh ? ' sh-new' : ''}`,
      'data-id': b.id,
      'data-w': String(width),
      'data-long': longOk?.(b) ? '' : null,
      'aria-label': spineName(b),
      tabindex: '-1',
    },
    b.favourite ? h('span', { class: 'sh-fav', 'aria-hidden': 'true' }) : null,
    h('span', { class: 'sh-ti', 'aria-hidden': 'true' }, spineTitle(b.title)),
    name ? h('span', { class: 'sh-au', 'aria-hidden': 'true' }, h('span', { class: 'sh-au-t', 'data-n': footName(name) }, footName(name))) : null,
  );
  button.style.setProperty('--sh-w', `${width}px`);
  const settle = () => button.classList.remove('sh-up');
  const open = () => {
    button.classList.add('sh-up');
    onOpen?.(b, button, settle);
  };
  button.addEventListener('click', open);
  // A long-press does what a tap does: no hidden second meaning (§5).
  let touch = false;
  button.addEventListener('pointerdown', (e) => (touch = e.pointerType !== 'mouse'));
  button.addEventListener('contextmenu', (e) => {
    if (!touch) return;
    e.preventDefault();
    open();
  });
  return h('li', { class: 'sh-i' }, button);
}

/**
 * Sets a spine's text by changing its one text node, not by replacing it: fitting tries many texts per spine and reads
 * the layout after each, and a node put in or taken out costs about 7 ms a read on a phone-class CPU, where a text
 * change costs a few hundredths (speed-app, sprint 6: My Shelf spent 5.6 s in nameFits on a 92-book shelf).
 */
export function setText(el, t) {
  const only = el.childNodes.length === 1 ? el.firstChild : null;
  if (only?.nodeType === 3) only.data = t;
  else el.textContent = t;
}

/** Does the surname fit its band (the band less its 6 px top padding, and inside its width)? */
const nameFits = (au, name) => name.offsetHeight <= au.clientHeight - 6 + 0.5 && name.offsetWidth <= au.clientWidth + 0.5;

/**
 * Whether the title's text sits inside its box. Scroll sizes alone miss a vertical-rl overflow, whose extra lines run to
 * the left (the negative side, which scrollWidth does not count), so the laid-out text is checked too: no glyph past the
 * column's top or bottom, and no more lines than the step allows (counted from the text's own line boxes, since a face
 * with a tall ascent, as the app's Literata, draws its glyph boxes wider than the line) (Vera on app #267).
 */
function titleFits(ti) {
  if (ti.scrollHeight > ti.clientHeight + 0.5 || ti.scrollWidth > ti.clientWidth + 0.5) return false;
  const doc = ti.ownerDocument;
  if (!doc?.createRange) return true;
  const range = doc.createRange();
  range.selectNodeContents(ti);
  const b = ti.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(ti).fontSize) || 11;
  const lines = [];
  for (const r of range.getClientRects()) {
    if (!r.width && !r.height) continue;
    if (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5) return false;
    const x = r.left + r.width / 2;
    if (!lines.some((l) => Math.abs(l - x) < fs * 0.6)) lines.push(x);
  }
  return lines.length <= (Number(ti.style.getPropertyValue('--sh-lines')) || 2);
}

/** Fits each title in the room the foot leaves: the largest of 15/13/11 in two lines, else a wider spine and three. */
export function fitSpines(root) {
  for (const sp of root.querySelectorAll('.sh-sp:not([data-fit])')) {
    const ti = sp.querySelector('.sh-ti');
    // A spine not laid out yet (its shelf drawn hidden, or before it is in view of the layout) measures 0 and would
    // "fit" at the first step; it waits, unfit, for the shelf's ResizeObserver below (Vera on app #267).
    if (!ti || !sp.isConnected || !ti.clientHeight) continue;
    ti.dataset.t ??= ti.textContent;
    setText(ti, ti.dataset.t);
    // The surname drops to 10 px when 11 doesn't fit its band, then takes two columns at 10 px, broken only at a
    // hyphen it has ("Wynn-" "Williams") or at a syllable break set in SURNAME_BREAKS, shown with a hyphen (Juno, #381).
    const au = sp.querySelector('.sh-au');
    const name = sp.querySelector('.sh-au-t');
    let minW = 0;
    if (au && name) {
      // 11 px, then 10, then two columns at 10 broken only at the name's own hyphen or its break on file, drawn as a
      // real hyphen in the same run (a soft hyphen's generated one sits apart in this face). Then, for a name with no
      // break on file, a break by hand at the last letter that fits; then three columns on a 60 px spine (Juno, #381).
      const n = name.dataset.n || name.textContent;
      const fits = (t) => (setText(name, t), nameFits(au, name));
      name.classList.remove('sh-au-s', 'sh-au-2');
      setText(name, n);
      if (!nameFits(au, name)) name.classList.add('sh-au-s');
      if (!nameFits(au, name)) {
        name.classList.add('sh-au-2');
        if (!fits(n.replace(/\u00AD/g, '-'))) {
          let t = forcedBreak(n, fits, 2);
          if (!t) {
            minW = 60;
            sp.style.setProperty('--sh-w', '60px');
            t = forcedBreak(n, fits, 3);
          }
          setText(name, t || n.replace(/\u00AD/g, '-'));
        }
      }
      if (!nameFits(au, name)) sp.dataset.overflow = 'author';
    }
    let w = Math.max(Number(sp.dataset.w) || 48, minW);
    let done = false;
    // Two lines, then a step wider and three, then the widest and four: a phone's foot leaves the title less room.
    for (let lines = 2; lines <= 4 && !done; lines += 1) {
      if (lines > 2) {
        w = WIDTHS.find((x) => x > w) || 60;
        sp.style.setProperty('--sh-w', `${w}px`);
      }
      ti.style.setProperty('--sh-lines', String(lines));
      // Four lines only as the last step, at 11 px.
      for (const px of lines === 4 ? STEPS.slice(-1) : STEPS) {
        ti.style.setProperty('--sh-fs', `${px}px`);
        if (titleFits(ti)) {
          done = true;
          break;
        }
      }
    }
    const fits = () => titleFits(ti);
    const text = ti.textContent;
    // Each word longer than the column is tall, with no break on file ("Entrepreneurship" in a wide face on a phone),
    // breaks by hand at the last letter that fits, drawn with a real hyphen in the same run, 3 letters at least each
    // side, as a long surname does (Juno on #381 and #389, SPEC-SHELF §3). Each word is measured on its own.
    const broken = () => {
      let t = text;
      for (const word of new Set(text.split(/\s+/))) {
        if (word.length < 6 || word.includes('-')) continue;
        setText(ti, word);
        if (fits()) continue;
        // A word on file breaks only at its own breaks (TITLE_BREAKS), never by suffix or letter count.
        const measure = (x) => (setText(ti, x), fits());
        const parts = TITLE_BREAKS.has(word) ? fileBreak(word, measure) : suffixBreak(word, measure) || forcedBreak(word, measure, 2);
        if (parts) t = t.split(word).join(parts);
      }
      setText(ti, t);
      return t;
    };
    // Then, in turn: the spine as it stands at 11 px in four lines, 76 px in five, and 84 px in six. At each, as set,
    // then with its long words broken. 84 px is for a title Theo checked and found no short form for (Juno, #381), and,
    // so a title is never cut, for any other title nothing narrower holds, as a member's own long title in the app's
    // wider face (Vera on app #267); last, that spine at 10 px.
    const tries = [null, [76, 5], [84, 6], [84, 6, 10]];
    for (const step of tries) {
      if (done) break;
      if (step) {
        sp.style.setProperty('--sh-w', `${step[0]}px`);
        ti.style.setProperty('--sh-lines', String(step[1]));
        if (step[2]) ti.style.setProperty('--sh-fs', `${step[2]}px`);
      }
      setText(ti, text);
      if ((done = fits())) break;
      if (broken() !== text && (done = fits())) break;
      setText(ti, text);
    }
    // Last, for a title still too long there: without a trailing span of years ("Postwar Britain, 1945-1977"), which the
    // spine's name keeps, as the main title already drops a subtitle and a parenthetical (Vera on app #267).
    const short = text.replace(/,?\s*\(?\d{3,4}\s*[-–]\s*\d{2,4}\)?$/, '').trim();
    if (!done && short && short !== text) {
      setText(ti, short);
      done = fits();
      if (!done) setText(ti, text);
    }
    // And if it still doesn't fit, the spine widens 8 px at a time until it does: text is never cut (Juno on #389).
    for (let wide = 92; !done && wide <= 160; wide += 8) {
      sp.style.setProperty('--sh-w', `${wide}px`);
      ti.style.setProperty('--sh-lines', String(Math.floor((wide - 8) / 11.5)));
      done = fits();
    }
    if (!done) sp.dataset.overflow = 'title';
    // "early": measured while a face was still loading, so fonts.ready fits it again; otherwise that refit would redo
    // every spine for nothing (speed-app: it doubled the fitting on every return visit).
    sp.dataset.fit = globalThis.document?.fonts?.status === 'loading' ? 'early' : '';
  }
  placeEnds(root);
}

/**
 * The bookend never stands alone on a row (Juno, #382): when it would wrap below the last spine, the row that runs to
 * the edge already reads as the end, so it is left out. Checked after each fit and on resize.
 */
export function placeEnds(root) {
  for (const end of root.querySelectorAll('.sh-end')) {
    end.classList.remove('sh-end-off');
    const last = end.previousElementSibling;
    if (end.hidden || !last) continue;
    if (end.offsetTop >= last.offsetTop + last.offsetHeight) end.classList.add('sh-end-off');
  }
}

/**
 * Fits every spine again from its own width: once the webfont has swapped in (a title measured in the fallback can
 * fit there and overflow in the real face), and when the spine height changes at 1024 px. One frame, so only spines
 * whose fit really changes move.
 */
export function refitSpines(root) {
  for (const sp of root.querySelectorAll('.sh-sp[data-fit]')) {
    delete sp.dataset.fit;
    delete sp.dataset.overflow;
    const ti = sp.querySelector('.sh-ti');
    if (ti?.dataset.t) setText(ti, ti.dataset.t);
    sp.style.setProperty('--sh-w', `${Number(sp.dataset.w) || 48}px`);
  }
  fitSpines(root);
}

/** A run of spines on ledges, with its bookend. `more(n)` draws up to n more and returns how many it drew. */
function run(books, opts, fresh) {
  const list = h('ul', { class: 'sh-row', role: 'list', 'aria-label': opts.label || 'Read' });
  const end = h('li', { class: 'sh-end', 'aria-hidden': 'true' });
  let drawn = 0;
  list.more = (n) => {
    const next = books.slice(drawn, drawn + n);
    drawn += next.length;
    end.before(...next.map((b) => spine(b, { ...opts, fresh: fresh.has(b.id) })));
    if (!list.querySelector('.sh-sp[tabindex="0"]')) list.querySelector('.sh-sp')?.setAttribute('tabindex', '0');
    // The bookend stands only once the run is whole, so a batch never pushes it along a row in view.
    end.hidden = drawn < books.length;
    return next.length;
  };
  list.left = () => books.length - drawn;
  list.append(end);

  // Roving tabindex: one stop per group; arrows move, Enter/Space opens (the button does that itself).
  list.addEventListener('keydown', (e) => {
    const all = [...list.querySelectorAll('.sh-sp')];
    const i = all.indexOf(e.target);
    if (i < 0) return;
    const boxes = all.map((el) => ({ top: el.offsetTop, left: el.offsetLeft }));
    const j = nextIndex(boxes, i, e.key);
    if (j === i) return;
    e.preventDefault();
    all[i].setAttribute('tabindex', '-1');
    all[j].setAttribute('tabindex', '0');
    all[j].focus();
  });
  return list;
}

/** One set of listeners for the page, however often the shelf is drawn: every shelf refits when the spine height
 * steps, and places its bookends again when the width changes. */
let watching = false;
function watchWidth() {
  if (watching || typeof matchMedia !== 'function') return;
  watching = true;
  matchMedia('(min-width: 1024px)').addEventListener?.('change', () => document.querySelectorAll('.sh').forEach(refitSpines));
  // A face that starts loading after fonts.ready (requested only once a spine used it) swaps in later: fit again then.
  document.fonts?.addEventListener?.('loadingdone', () => document.querySelectorAll('.sh').forEach(refitSpines));
  let frame = 0;
  globalThis.addEventListener?.('resize', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => document.querySelectorAll('.sh').forEach(placeEnds));
  });
}

/** A group (or the whole shelf): its ledges between two pilasters, which only show from 1024 px. */
const bay = (...kids) =>
  h(
    'div',
    { class: 'sh-bay' },
    h('span', { class: 'sh-pil sh-pil-l', 'aria-hidden': 'true' }),
    ...kids,
    h('span', { class: 'sh-pil sh-pil-r', 'aria-hidden': 'true' }),
  );

export function shelf({ books = [], groups = null, onOpen, onAdd = null, toneOf = null, label = 'Read', storage = null, longOk = null } = {}) {
  const all = groups ? groups.flatMap((g) => g.books) : books;
  const fresh = reduced()
    ? new Set()
    : freshIds(
        all.map((b) => b.id),
        storage,
      );
  const opts = { onOpen, toneOf, label, longOk };
  const root = h('div', { class: 'sh' });
  if (!all.length) {
    // Honestly empty (§7): one ledge with a bookend, what lands here, and the way to add one.
    root.append(
      bay(
        h(
          'ul',
          { class: 'sh-row sh-row-empty', role: 'list', 'aria-label': label },
          h('li', { class: 'sh-end', 'aria-hidden': 'true' }),
        ),
      ),
      h(
        'p',
        { class: 'sh-empty' },
        'Books you finish land here.',
        onAdd ? ' ' : '',
        onAdd ? h('button', { type: 'button', class: 'sh-add', onclick: () => onAdd() }, 'Add a book you’ve read') : null,
      ),
    );
    return root;
  }
  // One loader for the whole shelf (Vera on app #262): it fills the runs in order and adds a group only once the one
  // above is whole, so a batch never lands above what the reader is looking at (grouped CLS was 0.37).
  const runs = (groups ? groups.filter((g) => g.books.length) : [{ label: null, books: all }]).map((g) => ({ g, list: null }));
  const tail = h('div', { class: 'sh-tail', 'aria-hidden': 'true' });
  root.append(tail);
  let at = 0;
  const draw = (budget) => {
    while (budget > 0 && at < runs.length) {
      const r = runs[at];
      if (!r.list) {
        r.list = run(r.g.books, r.g.label ? { ...opts, label: `${label}: ${r.g.label}` } : opts, fresh);
        tail.before(...(r.g.label ? [h('h3', { class: 'sh-gh' }, r.g.label, ' ', h('span', { class: 'sh-gn' }, String(r.g.books.length)))] : []), bay(r.list));
      }
      budget -= r.list.more(budget);
      if (!r.list.left()) at += 1;
    }
    globalThis.requestAnimationFrame?.(() => fitSpines(root));
    return at < runs.length;
  };
  // For a caller about to scroll the reader far down (Back to their place): draw to that depth first, so the batches
  // land before anything under the shelf is on screen. Call it once the shelf is in the page.
  root.drawTo = (y) => {
    while (at < runs.length && tail.getBoundingClientRect().top + globalThis.scrollY < y) draw(BATCH);
    // Fit now, not in the next frame: a fit can widen a spine and move a row, and the caller is about to scroll.
    fitSpines(root);
  };
  if (draw(BATCH) && typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver(
      (seen) => {
        // In reach, or already above the screen: a reader who lands far down (Back to their place) has passed it.
        if (!seen.some((e) => e.isIntersecting || e.boundingClientRect.bottom < 0)) return;
        if (!draw(BATCH)) return io.disconnect();
        // Still in range after a batch (a wide screen draws 60 in three rows): look again, or the shelf would stall.
        io.unobserve(tail);
        io.observe(tail);
      },
      { rootMargin: '1500px 0px' }, // well ahead of a fast fling, so a batch never lands with what's under it in view
    );
    io.observe(tail);
  } else while (draw(BATCH));
  // Fit again once the real fonts are in, and when the spine height steps at 1024 px.
  globalThis.document?.fonts?.ready?.then(() => root.isConnected && root.querySelector('.sh-sp[data-fit="early"]') && refitSpines(root));
  // And fit any spine that was drawn before it had a layout, once it has one.
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      if (!root.isConnected) return ro.disconnect();
      if (root.querySelector('.sh-sp:not([data-fit])')) fitSpines(root);
    });
    ro.observe(root);
  }
  watchWidth();
  return root;
}
