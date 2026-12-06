// The Stoa shelf, v3: real books on stone (SPEC-SHELF-v3, Juno Nov 11 2026). A reader's Read books as spines of their
// own height, thickness and colour, some facing out, a carved block before each year, long years folded behind a
// stone tablet. One component for stoareads.app and stoareads.com; it imports nothing but its own two files, so
// either site can mount it.
//
//   shelf3({ books, groups, onOpen, onAdd, label, coverOf, colourOf, fresh, find }) -> Element, with el.drawTo(y) (see below)
//
//   books     [{ id, title, authors, pages? }] in shelf order, for a sort with no groups (Recent)
//   groups    [{ label, books }] instead (Year, Genre, Rating): a carved block before each group, and folding
//   onOpen    (book, el, settle) opens the site's sheet for a book; call settle() when it closes
//   onAdd     (el) opens the site's "Add a book" for Read, from the empty shelf's lit place (or null for none)
//   label     the shelf's accessible name ("Read")
//   coverOf   (book) -> the cover image's address, or null: only face-out books ever load one (§4)
//   colourOf  (book) -> the stored spine colour '#rrggbb', or null for the book's pigment (§6)
//   fresh     the id of a book just finished on the top shelf: it drops onto this shelf once (slice 4)
//   find      show "Find on my shelf" (slice 5, §2, §8a 7) once there are 10 or more books; year links show with
//             3 or more year groups either way
//
// How it stays fast with 2,000 books (§4): every position and type size is arithmetic (layout.js), so no book is ever
// measured on the page; books are flat shapes; a shelf's books are only made when the shelf is within a screen of the
// reader; a folded group's hidden books are not in the page at all. Sizes are fixed before any image loads.

import { plan, spineColour, spineTitle, carving, shade, ALL, LEAN } from './layout.js';

export const el = (tag, cls, css) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  // Through the CSSOM, never a style attribute: the sites' CSP is strict about inline styles.
  if (css) e.style.cssText = css;
  return e;
};
const names = (book) => (Array.isArray(book.authors) ? book.authors.join(', ') : String(book.authors || ''));
export const nameOf = (book) => (names(book) ? `${book.title}, ${names(book)}` : String(book.title || ''));
const countOf = (n) => `${n.toLocaleString('en')} ${n === 1 ? 'book' : 'books'}`;

/** A shelf's books, in order: what the arrow keys move along. */
const BOOKS = ':scope > button:not(.s3-more)';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => {
  const e = document.createElementNS(SVG, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
};

/** A spine: a button that is the spine itself, with its title and the surname. Nothing in it is positioned. */
function spineEl(it, colour) {
  const { c, f } = colour;
  const b = el(
    'button',
    `s3-bk${it.sans ? ' s3-sans' : ''}${it.band ? ' s3-band' : ''}${it.lean ? ' s3-lean' : ''}${colour.pale ? ' s3-pale' : ''}`,
    `margin-left:${it.gap}px;width:${it.w}px;height:${it.hh}px;--c:${c};--f:${f};--e:${colour.edge};--hi:${colour.hi};--foot:${it.foot}px`,
  );
  b.type = 'button';
  b.setAttribute('aria-label', nameOf(it.book));
  const t = el('span', 's3-t', `font-size:${it.fs}px`);
  t.textContent = it.lines.join('\n');
  b.append(t);
  if (it.author) {
    const a = el('span', 's3-a', `font-size:${it.afs}px`);
    a.textContent = it.author;
    b.append(a);
  }
  return b;
}

/**
 * The flat top of paper and the side in shadow for one spine (§4): two shapes in the shelf's one drawing, placed by
 * arithmetic. A leaning book's shapes lean with it.
 */
function shapesOf(it, colour, d, paper) {
  // A leaning book's points are turned here, once, rather than by a transform on the shape: WebKit pays for every
  // transformed element on each scrolled frame (Vera B, desktop WebKit).
  const turn = it.lean ? leant(it.x, d.H) : (pts) => pts;
  const top = svg('polygon', { points: turn(it.top), fill: paper, stroke: colour.c, 'stroke-width': 2, class: 's3-top' });
  const out = it.side ? [svg('polygon', { points: turn(it.side), fill: shade(colour.c, 0.62) }), top] : [top];
  return out;
}

/** "x,y x,y ..." turned by -LEAN degrees about (cx, cy), as rotate(-LEAN cx cy) would draw it. */
function leant(cx, cy) {
  const a = (-LEAN * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return (pts) =>
    String(pts)
      .trim()
      .split(/\s+/)
      .map((p) => {
        const [x, y] = p.split(',').map(Number);
        const dx = x - cx;
        const dy = y - cy;
        return `${(cx + dx * cos - dy * sin).toFixed(1)},${(cy + dx * sin + dy * cos).toFixed(1)}`;
      })
      .join(' ');
}

/**
 * Eases a book's rise or fall: .s3-mv carries the transform transition, on these elements for the next 300 ms only.
 * Call it in the same task as the change it eases. A transition declared at rest on every book costs desktop WebKit on
 * each scrolled frame (Vera B).
 */
const easing = new WeakMap();
export function moving(...els) {
  for (const e of els) {
    e.classList.add('s3-mv');
    clearTimeout(easing.get(e));
    easing.set(
      e,
      setTimeout(() => e.classList.remove('s3-mv'), 300),
    );
  }
}

/**
 * While the page scrolls, and for 150 ms after, the books take no pointer (.s3-still): a book sliding under a still
 * mouse would rise and fall on every frame (Vera B, desktop WebKit). Hover lifts a book once scrolling stops. The
 * listener goes when the shelf leaves the page.
 */
export function stillWhileScrolling(root) {
  let seen = false;
  let t = 0;
  const opts = { capture: true, passive: true };
  const on = () => {
    if (!root.isConnected) {
      if (seen) document.removeEventListener('scroll', on, opts);
      return;
    }
    seen = true;
    if (!t) root.classList.add('s3-still');
    clearTimeout(t);
    t = setTimeout(() => {
      t = 0;
      root.classList.remove('s3-still');
    }, 150);
  };
  document.addEventListener('scroll', on, opts);
}

// A typeset cover's title box is the cover less 9% each side. The size is the CSS one: 16px, or 12px on phones.
const INSET = 0.82;
const FLOOR = 0.8;
// A word's width at `px`: an estimate of 0.62em a letter (as the Discover covers, cover-box.js), or the display face's
// own advance widths where the page can measure text (a canvas, never the layout: no book is measured).
const estimate = (word, px) => [...word].length * 0.62 * px;
let pen = null;
const displayFamily = () => getComputedStyle(document.documentElement).getPropertyValue('--lib-display').trim() || 'Georgia, serif';
function measured() {
  if (pen !== null) return pen;
  const ctx = typeof document.createElement === 'function' ? document.createElement('canvas')?.getContext?.('2d') : null;
  if (!ctx || typeof getComputedStyle !== 'function') return (pen = estimate);
  const family = displayFamily();
  return (pen = (word, px) => {
    ctx.font = `500 ${px}px ${family}`;
    return ctx.measureText(word).width;
  });
}
// The display face at `px`, loaded. A canvas never asks for a web font, so before the page has drawn any Literata a
// title is measured in the stand-in (Georgia): Chromium fitted "Neoconservatism" at 0.89 where Literata needs 0.86, and
// the word broke bare at 113 px (Vera A on app #642). Asking for the face loads it; each cover fits again once it is in.
const faces = new Map();
function faceLoaded(px) {
  const fonts = globalThis.document?.fonts;
  if (typeof fonts?.load !== 'function' || typeof getComputedStyle !== 'function') return Promise.resolve();
  if (!faces.has(px)) faces.set(px, fonts.load(`500 ${px}px ${displayFamily()}`).catch(() => {}));
  return faces.get(px);
}

// Where a long word breaks best (Juno on #546): after a prefix or before a suffix, as the spines' suffixBreak
// (shelf/shelf.js, #381), so "Super-intelligence" and "Electro-magnetism", not "Superintellige-nce". Each part must
// fit; otherwise the word breaks 3 letters or more from each end. The break is drawn, never left to the browser: a
// hyphen (U+2010) and a new line (R3-98: desktop Chromium set a soft hyphen's break a word-space off the text).
const HY = '\u2010'; // a hyphen that is only ever a hyphen: no break opportunity of its own
const PREFIXES = ['electro', 'counter', 'psycho', 'super', 'inter', 'micro', 'multi', 'trans', 'under', 'over', 'anti', 'neuro'];
const SUFFIXES = ['ology', 'ation', 'ship', 'ment', 'ness', 'ance', 'ence', 'able', 'ible', 'ism', 'ity', 'ing'];
function morphemeBreak(word, fits) {
  const lower = word.toLowerCase();
  const at = [
    ...PREFIXES.filter((p) => lower.startsWith(p)).map((p) => p.length),
    ...SUFFIXES.filter((x) => lower.endsWith(x)).map((x) => word.length - x.length),
  ].filter((i) => i >= 3 && word.length - i >= 3);
  for (const i of at) if (fits(`${word.slice(0, i)}${HY}`) && fits(word.slice(i))) return `${word.slice(0, i)}${HY}\n${word.slice(i)}`;
  return null;
}

/**
 * A word that can't fit even at 80%, in pieces: each as long as fits a line at the title's size `fits` with its hyphen,
 * a break only between two letters and at least 3 letters from each end. Null when no such break fits.
 */
function pieces(word, fits) {
  const ch = [...word];
  const letter = /\p{L}/u;
  const out = [];
  let from = 0;
  while (!fits(ch.slice(from).join(''))) {
    let at = 0;
    for (let i = from + 3; i <= ch.length - 3; i++)
      if (letter.test(ch[i]) && letter.test(ch[i - 1]) && fits(`${ch.slice(from, i).join('')}${HY}`)) at = i;
    if (!at) break;
    out.push(`${ch.slice(from, at).join('')}${HY}`);
    from = at;
  }
  out.push(ch.slice(from).join(''));
  return out.length > 1 ? out.join('\n') : null;
}

/**
 * How a typeset title fits a cover `w` wide at `px` (Juno's #424 rule): `k` scales the title just enough for its
 * longest word to fit, never below 80%; a word that still can't fit at 80% breaks with a hyphen, never bare in the
 * middle. The breaks are in the text as a hyphen and a new line (the title is set white-space: pre-line), so every
 * browser draws them the same, with no soft hyphens (R3-98).
 */
export function titleFit(w, text, px = 16, width = estimate) {
  const room = w * INSET - 2; // 2 px to spare: the box rounds down, and a word that only just fits still breaks
  // A slash is a place to break ("Lesbian/ Woman", Vera on #546), so it gets a zero-width space after it, and the
  // parts either side are measured apart.
  const set = String(text).replace(/\/(?=\S)/g, '/\u200B');
  const words = set.split(/[\s\u200B-]+/).filter(Boolean);
  const widest = Math.max(0, ...words.map((word) => width(word, px)));
  let k = widest > room ? Math.max(FLOOR, Math.floor((room / widest) * 100) / 100) : 1;
  // Each word is measured again at the size it is set: a face with an optical-size axis (Literata in Chromium) is not
  // linear, so "Neoconservatism" at 12 px x 0.89 drew 92.87 px in a 92.69 px box and broke bare (Vera A on app #648).
  const at = (scale) => (part) => width(part, px * scale) <= room;
  const unbroken = words.filter(at(FLOOR)); // a word that can't fit even at 80% breaks, and its pieces are fitted at k
  while (k > FLOOR && !unbroken.every(at(k))) k = Math.max(FLOOR, Math.round((k - 0.01) * 100) / 100);
  const fits = at(FLOOR);
  const fitsNow = at(k);
  // A word is its letters and apostrophes ("Mathematician's", Vera on #546), so its "'s" is measured with it; a break
  // goes only between two letters.
  const broken = set.replace(/\p{L}[\p{L}'\u2019]{6,}/gu, (word) => (fits(word) ? word : morphemeBreak(word, fits) || pieces(word, fitsNow) || word));
  return { text: broken, k };
}

export function faceEl(it, colour, src) {
  const b = el('button', 's3-fo', `margin-left:${it.gap}px;width:${it.w}px;height:${it.h}px;--c:${colour.c};--f:${colour.f}`);
  b.type = 'button';
  b.setAttribute('aria-label', nameOf(it.book));
  const typeset = () => {
    const ty = el('span', 's3-ty');
    const title = el('b');
    // The main title and the first author, as on a spine: the box always holds them whole.
    // A word never splits without a hyphen ("Revolution / s"; Juno's #424 rule): the title is set smaller, to no less
    // than 80%, until its longest word fits, and a word that still can't fit breaks with a drawn hyphen.
    const set = () => {
      const fit = titleFit(it.w, spineTitle(it.book.title), it.phone ? 12 : 16, measured());
      title.textContent = fit.text;
      if (fit.k < 1) title.style.setProperty('--s3-k', fit.k);
      else title.style.removeProperty('--s3-k');
    };
    set();
    // Fitted again once the display face is in: it may not have been asked for yet, or was still loading (a stand-in
    // such as Georgia or Android's Noto is wider or narrower).
    faceLoaded(it.phone ? 12 : 16).then(() => title.isConnected && set());
    const by = el('i');
    by.textContent = names(it.book).split(', ')[0];
    ty.append(title, by);
    return ty;
  };
  // The book set in type is always there underneath, so a cover still on its way (or slow on a phone) never leaves a
  // blank slab (Juno, slice 5); the cover covers it once it arrives.
  b.append(typeset());
  if (src && !it.typeset) {
    const img = el('img');
    img.alt = '';
    img.width = it.w;
    img.height = it.h;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.draggable = false;
    // A cover that fails to load gives way to the book set in type, in the same box.
    img.addEventListener('error', () => img.remove(), { once: true });
    img.src = src;
    b.append(img);
  }
  return b;
}

const OPENED = 'stoa.shelf3.open';
/** The folds left open in this visit, by shelf and order: `{ "<label>|<first groups>": [key, ...] }`. */
function opened() {
  try {
    const all = JSON.parse(sessionStorage.getItem(OPENED) || '{}');
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {}; // storage is off or holds something else: every fold starts closed
  }
}

function blockEl(it, d) {
  const { fs, lines } = carving(it.label, d);
  const y = el('div', 's3-yr', `margin-left:${it.gap}px;width:${it.w}px`);
  y.dataset.key = it.label;
  const s = el('span', '', `font-size:${fs}px`);
  if (!it.plain) s.textContent = lines.join('\n');
  y.append(s);
  return y;
}

function tabletEl(it) {
  const t = el('button', 's3-more', `margin-left:${it.gap}px;width:${it.w}px`);
  t.type = 'button';
  t.dataset.act = it.action;
  t.dataset.key = it.key;
  const s = el('span');
  const group = it.key === ALL ? '' : it.key;
  s.textContent = it.action === 'open' ? `All ${it.count.toLocaleString('en')}` : group ? `Fold ${group}` : 'Show fewer';
  t.setAttribute(
    'aria-label',
    it.action === 'open'
      ? `Show all ${it.count.toLocaleString('en')} books${group ? ` from ${group}` : ''}`
      : group
        ? `Fold ${group} back to one shelf`
        : 'Show fewer books',
  );
  t.append(s);
  return t;
}

export function shelf3({
  books = [],
  groups = null,
  onOpen,
  onAdd = null,
  label = 'Read',
  coverOf = () => null,
  colourOf = () => null,
  fresh = null,
  find = false,
  searchHref = null,
}) {
  const root = el('div', 's3');
  stillWhileScrolling(root);
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', label);
  // The folds a reader opened stay open for the visit, on this shelf in this order, until they fold them again:
  // Back from a book deep in an opened shelf returns to that book, not to a folded shelf it is no longer on.
  const sort = `${label}|${
    groups
      ? groups
          .slice(0, 3)
          .map((g) => g.label)
          .join(',')
      : ''
  }`;
  const kept = opened()[sort];
  const open = new Set(Array.isArray(kept) ? kept : []);
  let width = 0;
  let watch = null;
  let made = new WeakMap(); // element -> book
  let up = new WeakMap(); // a spine's button -> its two flat shapes, which rise with it
  let at = new WeakMap(); // a spine's button -> its place on the shelf (layout.js), for the pull out
  let warmed = new WeakSet(); // spines whose cover has started loading
  // What a reader of the screen hears when a fold opens; the same element through every redraw.
  const said = el('p', 's3-said');
  said.setAttribute('aria-live', 'polite');
  // The paper of every book's top: fine stripes, drawn once and used by every shape on this shelf.
  const paperId = `s3-paper-${(shelf3.n = (shelf3.n || 0) + 1)}`;
  const defs = svg('svg', { class: 's3-defs', width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false' });
  const pattern = svg('pattern', { id: paperId, width: 2, height: 2, patternUnits: 'userSpaceOnUse' });
  pattern.append(
    svg('rect', { class: 's3-p1', width: 1, height: 2 }),
    svg('rect', { class: 's3-p2', x: 1, width: 1, height: 2 }),
  );
  defs.append(pattern);

  // ---- Find on my shelf and the year links (slice 5): drawn once, kept through every redraw, so typing never loses
  // the field. The shelves themselves are redrawn in their own box below them.
  const total = groups ? groups.reduce((n, g) => n + g.books.length, 0) : books.length;
  const all = groups ? groups.flatMap((g) => g.books) : books;
  const shelves = el('div', 's3-shelves');
  const tools = el('div', 's3-tools');
  const status = el('p', 's3-status');
  status.setAttribute('role', 'status');
  // When nothing on the shelf matches: a way on to all of Stoa's books, with the words as typed (Juno, slice 5).
  const none = el('p', 's3-none');
  none.hidden = true;
  let typedAs = '';
  const years = el('nav', 's3-years');
  years.setAttribute('aria-label', 'Jump to a year');
  let q = ''; // what the reader is finding, lower-cased
  let found = null; // the books that match it, in shelf order
  const foundOpen = new Set(); // "All n" opened on the found books, for this query only
  let index = null; // book -> its lower-cased title and authors, made once on the first keystroke (§8a 7)
  const findIn = (typed) => {
    index ||= new Map(all.map((b) => [b, `${b.title || ''} ${names(b)}`.toLowerCase()]));
    const parts = typed.split(/\s+/).filter(Boolean);
    return all.filter((b) => parts.every((w) => index.get(b).includes(w)));
  };
  if (find && total >= 10) {
    const id = `s3-find-${(shelf3.f = (shelf3.f || 0) + 1)}`;
    const lab = el('label', 's3-find-l');
    lab.htmlFor = id;
    lab.textContent = 'Find on my shelf';
    const input = el('input', 's3-find');
    input.id = id;
    input.type = 'search';
    input.autocomplete = 'off';
    input.placeholder = 'Title or author';
    let wait = null;
    const run = () => {
      const typed = input.value.trim().toLowerCase();
      if (typed === q) return;
      q = typed;
      typedAs = input.value.trim();
      foundOpen.clear();
      found = q ? findIn(q) : null;
      draw();
    };
    // 150 ms after the last key (§8a 7): one redraw for a word, not one a letter.
    input.addEventListener('input', () => {
      clearTimeout(wait);
      wait = setTimeout(run, 150);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !input.value) return;
      e.preventDefault();
      e.stopPropagation(); // the page's own Escape (a sheet, a menu) is not for this
      input.value = '';
      clearTimeout(wait);
      run();
    });
    tools.append(lab, input);
  }
  tools.append(status, none, years);

  /** The year links (§2): with 3 or more years, each scrolls to its carved block. */
  const drawYears = (p) => {
    const keys = q || !groups ? [] : groups.filter((g) => g.books.length).map((g) => String(g.label));
    const blocks = new Map();
    for (const shelf of p?.shelves || [])
      for (const it of shelf.items) if (it.kind === 'block' && !blocks.has(it.label)) blocks.set(it.label, shelf);
    const show = keys.length >= 3 && keys.every((k) => /^\d{4}$/.test(k)) && keys.every((k) => blocks.has(k));
    years.hidden = !show;
    if (!show) return years.replaceChildren();
    years.replaceChildren(
      ...keys.map((k) => {
        const a = el('button', 's3-yl');
        a.type = 'button';
        a.textContent = k;
        a.dataset.year = k;
        return a;
      }),
    );
  };
  years.addEventListener('click', (e) => {
    const k = e.target.closest?.('.s3-yl')?.dataset.year;
    if (!k) return;
    const bay = [...shelves.children].find((b) => b.shelf?.items.some((it) => it.kind === 'block' && it.label === k));
    if (!bay) return;
    queue.delete(bay);
    fill(bay);
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    bay.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
    // Focus goes to the year's first book, so Tab and the arrows carry on from there.
    const i = bay.shelf.items.findIndex((it) => it.kind === 'block' && it.label === k);
    const row = bay.firstChild.children[1];
    const first = [...row.children].slice(i + 1).find((x) => x.matches(BOOKS.replace(':scope > ', '')));
    if (first) {
      for (const b of row.querySelectorAll(BOOKS)) b.tabIndex = -1;
      first.tabIndex = 0;
      first.focus({ preventScroll: true });
    }
  });

  /** One thing on a shelf: its element, and for a spine its two flat shapes. */
  const make = (it, d) => {
    let e;
    let shapes = null;
    if (it.kind === 'spine') {
      const colour = spineColour(it.book, colourOf(it.book));
      e = spineEl(it, colour);
      shapes = shapesOf(it, colour, d, `url(#${paperId})`);
      up.set(e, shapes);
      at.set(e, it);
    } else if (it.kind === 'face')
      e = faceEl({ ...it, phone: d.phone }, spineColour(it.book, colourOf(it.book)), coverOf(it.book));
    else if (it.kind === 'block') e = blockEl(it, d);
    else e = tabletEl(it);
    if (it.book) {
      made.set(e, it.book);
      e.dataset.book = it.book.id; // so the page can find and focus a book it just moved here ("I finished it")
    }
    // The book just finished drops onto the shelf (slice 4, "I finished it"), once: not on a later redraw.
    // `fresh` is the id, or { id, at } when the page draws again mid-drop: the drop then carries on from where it was.
    if (fresh && it.book?.id === (fresh.id ?? fresh)) {
      e.classList.add('s3-drop');
      if (fresh.at) e.style.animationDelay = `${-Math.max(0, Date.now() - fresh.at)}ms`;
      fresh = null;
    }
    // One tab stop a shelf, its first book; the arrow keys move along the books. A tablet is a tab stop of its own.
    if (e.tagName === 'BUTTON' && it.kind !== 'tablet') e.tabIndex = -1;
    return { e, shapes, far: it.far || 0 };
  };
  const stand = (bay, kids) => {
    const [drawing, row] = bay.firstChild.children;
    // Furthest from the middle first, so a book nearer the middle covers the side of the one beyond it.
    drawing.replaceChildren(
      ...kids
        .filter((k) => k.shapes)
        .sort((a, b) => b.far - a.far)
        .flatMap((k) => k.shapes),
    );
    row.replaceChildren(...kids.map((k) => k.e));
    const first = row.querySelector(BOOKS);
    if (first) first.tabIndex = 0;
    bay.filled = true;
    bay.making = null;
  };
  /** Make one shelf's books at once. Until then the bay is an empty box of its true height. */
  const fill = (bay) => {
    if (!bay.shelf || bay.filled) return;
    const kids = bay.making || [];
    for (let i = kids.length; i < bay.shelf.items.length; i++) kids.push(make(bay.shelf.items[i], bay.d));
    stand(bay, kids);
  };

  // Shelves a screen away, waiting to be made. They are made a few books at a time in the browser's idle time
  // between frames, and stood on the shelf together, so making a shelf never lengthens a scrolling frame.
  const queue = new Set();
  let pumping = false;
  const idle =
    typeof requestIdleCallback === 'function'
      ? (fn) => requestIdleCallback(fn, { timeout: 120 })
      : (fn) => setTimeout(() => fn({ timeRemaining: () => 6 }), 0);
  const pump = () => {
    if (pumping || !queue.size) return;
    pumping = true;
    idle((deadline) => {
      pumping = false;
      while (queue.size) {
        const [bay] = queue;
        if (!bay.isConnected || bay.filled) {
          queue.delete(bay);
          continue;
        }
        const kids = (bay.making ||= []);
        const items = bay.shelf.items;
        // Always a few, so a busy page still gets its shelf; then for as long as the frame has time to spare.
        let burst = 4;
        while (kids.length < items.length && (burst-- > 0 || deadline.timeRemaining() > 2))
          kids.push(make(items[kids.length], bay.d));
        if (kids.length < items.length) break;
        stand(bay, kids);
        queue.delete(bay);
        if (deadline.timeRemaining() <= 2) break;
      }
      pump();
    });
  };

  /** Take a far shelf's books out of the page again; never the shelf the reader has a book open or focused on. */
  const empty = (bay) => {
    bay.making = null;
    if (!bay.filled || !bay.shelf?.items.length) return;
    if (bay.contains(document.activeElement) || bay.querySelector('.s3-sel')) return;
    bay.filled = false;
    bay.making = null;
    for (const part of bay.firstChild.children) if (!part.classList.contains('s3-lip')) part.replaceChildren();
  };

  const bayEl = (shelf, d) => {
    const bay = el('div', 's3-bay');
    const scene = el('div', 's3-scene');
    const lip = el('div', 's3-lip');
    const carved = el('span');
    carved.textContent = shelf.label || '';
    lip.append(carved);
    const drawing = svg('svg', { class: 's3-flat', width, height: d.H, 'aria-hidden': 'true', focusable: 'false' });
    scene.append(drawing, el('div', 's3-row'), lip);
    bay.append(scene);
    bay.shelf = shelf;
    bay.d = d;
    if (shelf.key) bay.dataset.key = shelf.key;
    return bay;
  };

  // The tools and the shelves' box go in once; a redraw changes what is in the box, so Find keeps its focus (§8a 7).
  const place = () => {
    if (tools.parentNode !== root || shelves.parentNode !== root) root.replaceChildren(defs, said, tools, shelves);
  };
  const draw = () => {
    watch?.disconnect();
    queue.clear();
    made = new WeakMap();
    up = new WeakMap();
    at = new WeakMap();
    warmed = new WeakSet();
    // Finding: the matches in one run with no blocks, at most 3 shelves and then "All n" (§2, §8a 7).
    const p = found
      ? plan({ books: found, groups: null, width, open: foundOpen, hasCover: (b) => Boolean(coverOf(b)) })
      : plan({ books, groups, width, open, hasCover: (b) => Boolean(coverOf(b)) });
    status.textContent = found
      ? found.length
        ? `${found.length.toLocaleString('en')} of ${countOf(total)}`
        : 'No book on your shelf matches that.'
      : '';
    status.hidden = !found;
    const nothing = Boolean(found && !found.length && searchHref && typedAs);
    none.hidden = !nothing;
    if (nothing) {
      const a = el('a');
      a.href = searchHref(typedAs);
      a.textContent = `Search Stoa for “${typedAs}”`;
      none.replaceChildren(a);
    } else none.replaceChildren();
    drawYears(p);
    const { d } = p;
    root.classList.toggle('s3-phone', d.phone);
    root.style.setProperty('--rh', `${d.H}px`);
    root.style.setProperty('--bay', `${d.bay}px`);
    // The back wall and the floor are flat too: the wall is the shelf's width drawn a little smaller, as far back as
    // a book is deep, and the floor is the four-sided shape between the wall's foot and the shelf's front edge.
    const bs = 1500 / (1500 + (d.phone ? 100 : 150) + 6);
    root.style.setProperty('--bs', bs.toFixed(4));
    root.style.setProperty('--fy', (-0.6 + 1.6 * bs).toFixed(4));
    root.style.setProperty('--fx', `${(((1 - bs) / 2) * 100).toFixed(3)}%`);

    if (found && !found.length) {
      shelves.replaceChildren();
      place();
      return;
    }
    if (!p.total) {
      // No read books yet: one empty shelf, with a lit place to add the first (§2).
      const bay = bayEl({ label: '', items: [] }, d);
      bay.filled = true;
      if (onAdd) {
        const h = Math.round(d.H * 0.96);
        const slot = el(
          'button',
          's3-slot',
          `margin-left:${d.pad + 9}px;width:${Math.max(Math.round(h * 0.66), 150)}px;height:${h}px`,
        );
        slot.type = 'button';
        const s = el('span');
        s.textContent = 'Add the first book you’ve read.';
        slot.append(s);
        slot.addEventListener('click', () => onAdd(slot));
        bay.firstChild.children[1].append(slot);
      }
      shelves.replaceChildren(bay);
      root.replaceChildren(defs, said, shelves);
      return;
    }

    const bays = p.shelves.map((s) => bayEl(s, d));
    // The shelves the reader can see now, and one screen more, are made at once. The rest are made as each comes
    // within a screen of the reader, so a new shelf is never made inside the frame that scrolls it into view, and
    // a shelf more than a screen behind is emptied again: the page never holds more than about three screens of
    // books, however many the reader has.
    const screen = typeof innerHeight === 'number' ? innerHeight : 900;
    const now = Math.ceil((2 * screen) / d.bay) + 1;
    bays.slice(0, now).forEach(fill);
    shelves.replaceChildren(...bays);
    place();
    if (bays.length > now) {
      if (typeof IntersectionObserver !== 'function') bays.forEach(fill);
      else {
        watch = new IntersectionObserver(
          (seen) => {
            for (const x of seen) {
              if (x.isIntersecting) queue.add(x.target);
              else {
                queue.delete(x.target);
                empty(x.target);
              }
            }
            pump();
          },
          { rootMargin: '100% 0px' },
        );
        bays.forEach((b) => watch.observe(b));
      }
    }
  };

  /**
   * Open or fold a group in place (Juno, #309). Opening is a "show more": the reader carries on from the first
   * book that was not there before, standing where the tablet stood, and the page does not jump. Folding puts
   * them back on the "All N" tablet. Either way the page moves only if that place is out of view.
   */
  const toggle = (act, key) => {
    const isFold = (it) => it.kind === 'tablet' && it.action === 'open' && it.key === key;
    // The last book standing before the fold, and the fold's own count, from the shelves as they are now.
    let before = null;
    let fold = null;
    for (const bay of root.querySelectorAll('.s3-bay')) {
      for (const it of bay.shelf.items) {
        if (isFold(it)) fold = it;
        else if (!fold && it.book) before = it.book;
      }
      if (fold) break;
    }
    const set = found ? foundOpen : open;
    if (act === 'open') set.add(key);
    else set.delete(key);
    if (!found)
      try {
        sessionStorage.setItem(OPENED, JSON.stringify({ ...opened(), [sort]: [...open] }));
      } catch {
        // storage is off: the fold is remembered until the shelf is next made
      }
    draw();
    let passed = !before;
    for (const bay of root.querySelectorAll('.s3-bay')) {
      const i = bay.shelf.items.findIndex((it) => {
        if (act === 'fold') return isFold(it);
        if (!it.book) return false;
        if (passed) return true;
        passed = it.book === before;
        return false;
      });
      if (i < 0) continue;
      fill(bay);
      const to = bay.firstChild.children[1].children[i];
      to?.focus({ preventScroll: true });
      to?.scrollIntoView({ block: 'nearest' });
      break;
    }
    const group = key === ALL ? '' : ` from ${key}`;
    said.textContent = act === 'open' && fold ? `Showing all ${fold.count.toLocaleString('en')} books${group}` : '';
  };

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.act) return toggle(b.dataset.act, b.dataset.key);
    const book = made.get(b);
    if (!book || !onOpen) return;
    b.classList.add('s3-sel');
    lift(b, true);
    const back = pull(b, book);
    onOpen(book, b, () => {
      back();
      b.classList.remove('s3-sel');
      lift(b, false);
    });
  });

  /**
   * Pull out (slice 3, §3): a tapped spine turns out of the row to show its cover, in 320 ms, and turns back when the
   * sheet closes. The cover stands over the spine, centred on it, at the face-out shape (2 to 3, the spine's height),
   * so nothing in the row moves and the sheet can still read the spine's place. It is a picture only: taps go to the
   * spine beneath. Under reduced motion nothing turns (the sheet shows the cover instead); a face-out book already
   * shows its cover, so it only rises.
   */
  const pull = (b, book) => {
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const it = at.get(b);
    const src = coverOf(book);
    // A picture or nothing: with no cover the spine stays lifted and the sheet carries the book (Juno).
    if (still || !it || !src || !b.parentNode) return () => {};
    // By arithmetic, as everything on the shelf (§4): the spine's place from layout.js, never a measurement.
    const cw = Math.round((it.hh * 2) / 3);
    // Centred on the spine, but kept on the shelf: the first or last spine of a row turns out inward (Juno).
    const mid = it.x + it.w / 2;
    const left = Math.round(Math.max(0, Math.min(mid - cw / 2, width - cw)));
    const card = el(
      'span',
      's3-pull',
      `left:${left}px;bottom:0;width:${cw}px;height:${it.hh}px;--ox:${Math.round(mid - left)}px;` +
        `--c:${b.style.getPropertyValue('--c')};--from:${(it.w / cw).toFixed(3)}`,
    );
    card.setAttribute('aria-hidden', 'true');
    const img = el('img');
    img.alt = '';
    img.width = cw;
    img.height = it.hh;
    img.decoding = 'async';
    img.draggable = false;
    img.src = src;
    card.append(img);
    b.parentNode.append(card);
    // The card stays unseen (opacity 0) until its cover is drawn, and goes if the cover fails or is still loading
    // after 300 ms (Juno: a late turn reads as lag): never a blank slab. Then the next frame, so the turn runs from the spine's width.
    let done = false;
    const late = setTimeout(() => done || card.remove(), 300);
    img
      .decode()
      .then(() => {
        done = true;
        clearTimeout(late);
        if (card.isConnected) requestAnimationFrame(() => card.classList.add('s3-out'));
      })
      .catch(() => card.remove());
    return () => {
      card.classList.remove('s3-out');
      const gone = () => card.remove();
      card.addEventListener('transitionend', gone, { once: true });
      setTimeout(gone, 400); // a tab in the background never fires transitionend
    };
  };

  // The pull-out's cover starts loading when a pointer comes onto a spine or presses it, so the first tap usually turns
  // within its 300 ms. That one spine's cover only, once, never the row's (Juno).
  const warm = (e) => {
    const b = e.target.closest?.('.s3-bk');
    if (!b || warmed.has(b) || !at.has(b)) return;
    warmed.add(b);
    const src = coverOf(made.get(b));
    if (src) new Image().src = src;
  };
  root.addEventListener('pointerover', warm);
  root.addEventListener('pointerdown', warm);

  // A spine under the pointer, or opened, rises 6 px (§3); its flat top and side rise with it.
  const lift = (b, on) => {
    const flat = up.get(b) || [];
    moving(b, ...flat);
    for (const p of flat) p.classList.toggle('s3-up', on);
  };
  root.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = e.target.closest('.s3-bk');
    if (b) lift(b, true);
  });
  root.addEventListener('pointerout', (e) => {
    const b = e.target.closest('.s3-bk');
    if (b && !b.contains(e.relatedTarget) && !b.classList.contains('s3-sel')) lift(b, false);
  });

  root.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[e.key];
    const b = e.target.closest?.('.s3-row > button:not(.s3-more)');
    if (!step || !b) return;
    const all = [...b.parentNode.querySelectorAll(BOOKS)];
    const to = all[Math.min(all.length - 1, Math.max(0, all.indexOf(b) + step))];
    if (!to || to === b) return;
    e.preventDefault();
    b.tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
  });

  // A reader moving by keyboard: the shelves either side of the one in hand are made now, so Tab always finds them.
  root.addEventListener('focusin', (e) => {
    const bay = e.target.closest?.('.s3-bay');
    if (!bay) return;
    for (const near of [bay.previousElementSibling, bay.nextElementSibling])
      if (near?.shelf && !near.filled) {
        queue.delete(near);
        fill(near);
      }
  });

  /**
   * The page asks for the shelf to be whole down to page offset y before it scrolls there (Back to My books): the
   * shelves around that place are made now. By arithmetic alone: a shelf's place is its number times its height,
   * and the shelf starts somewhere in the page's first 2,500 px.
   *
   * The contract: when drawTo returns, the shelf has its full height and every shelf down to y is made, in the same
   * task. A shelf that has not been measured yet (the page calls drawTo straight after putting it in the document,
   * before the first ResizeObserver turn) takes its width here; otherwise it would stand at no height while the
   * page scrolled, and the reader would land short of their place.
   */
  root.drawTo = (y) => {
    if (!width && root.isConnected) {
      const w = Math.round(root.getBoundingClientRect().width);
      if (w) {
        width = w;
        draw();
      }
    }
    const bays = [...root.querySelectorAll('.s3-bay')];
    const h = bays[0]?.d?.bay;
    if (!h || !(y > 0)) return;
    const screen = typeof innerHeight === 'number' ? innerHeight : 900;
    const from = Math.max(0, Math.floor((y - 2 * screen - 4000) / h));
    for (const bay of bays.slice(from, Math.floor(y / h) + 1)) {
      queue.delete(bay);
      fill(bay);
    }
  };

  // The shelf's width comes from the page once, here, and again only when it changes: never per book.
  if (typeof ResizeObserver === 'function') {
    // The redraw waits for the next frame: drawn inside the observer, it changes the size being observed and WebKit
    // logs "ResizeObserver loop completed with undelivered notifications" (Vera B, #437). One redraw a frame.
    let frame = 0;
    new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!w || w === width) return;
        width = w;
        draw();
      });
    }).observe(root);
  }
  return root;
}
