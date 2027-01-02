// The shelf's arithmetic (SPEC-SHELF-v3 §2 and §4, Juno Nov 11 2026). Everything here is plain numbers: which books
// stand on which shelf, how wide and tall each is, where its flat top and side go, what size its title is set in. No
// DOM and no measuring, so a shelf of 2,000 books is planned without the page being asked anything, and the same
// plan can be checked in a test.

import { SERIF, SANS, SANS_BOLD, textWidth } from './widths.js';

/** Juno's 13 pigments (shelf-v3/SPINE-PIGMENTS.md), for a book with no stored cover colour. */
export const PIGMENTS = [
  '#22304f',
  '#5a2630',
  '#1f4a3d',
  '#3b2f57',
  '#2a2c33',
  '#6b4b24',
  '#24485a',
  '#7d1f26',
  '#3d4a2a',
  '#1c2740',
  '#a2977f',
  '#44352c',
  '#0f5a55',
];
export const INK_LIGHT = '#f4f4f1';
export const INK_DARK = '#15171c';

/** Sizes by screen (§2): a phone is a shelf narrower than 600 px. */
export function dims(width) {
  const phone = width < 600;
  return {
    phone,
    H: phone ? 178 : 226, // shelf height
    pad: phone ? 14 : 32, // the row's own padding, each side
    block: phone ? 30 : 36, // a year block's width
    tablet: phone ? 76 : 92, // an "All 63" tablet's width
    every: phone ? 5 : 8, // spines between two face-out books
    bay: (phone ? 178 : 226) + 100, // a whole shelf with its air: the true height of every bay
  };
}

const sum = (id) => {
  let n = 0;
  for (const ch of String(id)) n += ch.charCodeAt(0);
  return n;
};
/** A steady number per book, so its height, lettering and band never change between draws. */
export function seed(id) {
  let x = 2166136261;
  for (const ch of String(id)) x = Math.imul(x ^ ch.charCodeAt(0), 16777619);
  return x >>> 0;
}

/** The pigment for a book with no stored colour: the sum of its id's character codes, modulo 13. */
export const pigment = (id) => PIGMENTS[sum(id) % PIGMENTS.length];

const channel = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => channel(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast of two #rrggbb colours. */
export function contrast(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const OK_HEX = /^#[0-9a-f]{6}$/i;

const mix = (hex, to, k) =>
  `#${rgb(hex)
    .map((v) =>
      Math.round(v + (to - v) * k)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
/** How strongly a spine may be shaded: its edges darkened by `edge`, its highlight lightened by `hi`. Strongest first. */
const EDGES = [0.38, 0.28, 0.2, 0.14, 0.08, 0.04, 0];
const HIGHS = [0.12, 0.06, 0];

/** The ink with more contrast on a colour, and the strongest shading under which it still reads at 4.5 to 1. */
function inked(c) {
  const light = contrast(c, INK_LIGHT) >= contrast(c, INK_DARK);
  const f = light ? INK_LIGHT : INK_DARK;
  // Light ink is weakest on the spine's lightest part, dark ink on its darkest: the other end only helps.
  if (light) {
    const hi = HIGHS.find((k) => contrast(mix(c, 255, k), f) >= 4.5);
    return hi === undefined ? null : { c, f, edge: EDGES[0], hi };
  }
  const edge = EDGES.find((k) => contrast(mix(c, 0, k), f) >= 4.5);
  return edge === undefined ? null : { c, f, edge, hi: HIGHS[0] };
}

/**
 * A spine's colour, the ink on it and how it is shaded (§6, §8a 2). The ink is the light or the dark one, whichever
 * has more contrast, and it must reach 4.5 to 1 against the spine's shaded parts, not only its base colour: a spine
 * is shaded less until it does. A stored colour that cannot reach it with either ink is not used: the book takes its
 * pigment. Returns { c, f, edge, hi }.
 */
export function spineColour(book, stored) {
  const own = OK_HEX.test(stored || '') ? inked(stored.toLowerCase()) : null;
  const got = own || inked(pigment(book.id));
  return { ...got, pale: pale(got.c) };
}

/**
 * A pale spine (§8a "Pale spines"): lightness over 0.8, so on the light wall it needs its 1 px inner edge to read as a
 * white book. Lightness is the mean of the strongest and the weakest channel. There is no floor and no darkening.
 */
export function pale(hex) {
  const v = rgb(hex);
  return (Math.max(...v) + Math.min(...v)) / 510 > 0.8;
}

/** The main title: before the colon, and without a trailing parenthetical ("Meditations (Penguin Classics)"). */
export const spineTitle = (title) =>
  String(title || '')
    .split(/\s*:\s/)[0]
    .replace(/\s*\([^()]*\)\s*$/, '')
    .trim();

/** The first author's surname, skipping Jr./Sr./II to IV. */
export function surname(authors) {
  const first = String((Array.isArray(authors) ? authors[0] : authors) || '').trim();
  const parts = first.split(/\s+/).filter((p) => !/^(?:jr\.?|sr\.?|ii|iii|iv)$/i.test(p));
  return (parts[parts.length - 1] || '').replace(/,$/, '');
}

/** A book's own size on the shelf (§2): width by page count, one of three heights, a depth for its top and side. */
export function bookSize(book, d) {
  const pages = Number(book.pages);
  const p = Math.min(780, Math.max(160, Number.isFinite(pages) && pages > 0 ? pages : 400));
  const s = seed(book.id);
  const w = Math.round((16 + ((p - 160) / 620) * 30) * (d.phone ? 0.8 : 1));
  const hh = Math.round(d.H * [1, 0.93, 0.86][s % 3]);
  return { w, hh, bd: Math.round(hh * 0.66), sans: s % 4 === 1, band: s % 5 === 2 };
}

/** Words into at most `lines` lines of `room` px each, or null when they don't fit. */
function wrap(words, widths, space, room, lines) {
  const out = [];
  let line = '';
  let used = 0;
  for (let i = 0; i < words.length; i++) {
    if (widths[i] > room) return null;
    if (line && used + space + widths[i] > room) {
      out.push(line);
      line = '';
      used = 0;
    }
    used += (line ? space : 0) + widths[i];
    line += (line ? ' ' : '') + words[i];
  }
  if (line) out.push(line);
  return out.length <= lines ? out : null;
}

/** The same words in the same number of lines, as even as they go: no last line of one short word. */
function even(words, widths, space, room, set) {
  if (set.length < 2) return set;
  let lo = Math.max(...widths);
  let hi = room;
  let best = set;
  for (let i = 0; i < 7 && hi - lo > 1; i++) {
    const mid = (lo + hi) / 2;
    const got = wrap(words, widths, space, mid, set.length);
    if (got) {
      best = got;
      hi = mid;
    } else lo = mid;
  }
  return best;
}

const TOP = 12; // the title starts this far under the spine's top edge
const AUTHOR_GAP = 26; // the surname's own air: 17 px under it, 9 px between it and the title
const BARE_FOOT = 14;
/** Safety on the measured widths: a browser may set a line a little wider than the table says. */
const SLACK = 1.04;

/** The smallest a spine's title is ever set (§8a): it widens or takes another line before it shrinks further. */
export const LEAST = 10;

/** One try at a spine's lettering at width w: null when the whole main title does not fit at 10 px or more. */
function letter(book, w, hh, sans, withAuthor) {
  const table = sans ? SANS_BOLD : SERIF;
  const spacing = sans ? 0.02 : 0;
  const words = spineTitle(book.title).split(/\s+/).filter(Boolean);
  const start = Math.max(LEAST, (w >= 34 ? 15 : w >= 26 ? 13 : w >= 20 ? 11.5 : 10) - (sans ? 1.5 : 0));
  const name = withAuthor ? surname(book.authors) : '';
  const aw = name ? textWidth(SANS, name, 9, 0.05) * SLACK : 0;
  if (withAuthor && (!name || aw > hh * 0.36)) return null;
  const t = name ? { author: name, afs: 9, foot: Math.ceil(aw) + AUTHOR_GAP } : { author: '', afs: 0, foot: BARE_FOOT };
  const room = hh - TOP - t.foot;
  for (let fs = start; fs >= LEAST; fs -= 0.5) {
    const lines = Math.floor((w - 2) / (fs * 1.08));
    if (lines < 1) continue;
    const widths = words.map((x) => textWidth(table, x, fs, spacing) * SLACK);
    const set = wrap(words, widths, textWidth(table, ' ', fs, spacing), room, lines);
    if (set) return { fs, lines: even(words, widths, textWidth(table, ' ', fs, spacing), room, set), ...t, cut: false };
  }
  return null;
}

const fittedBy = new WeakMap();

/**
 * A book's size and lettering on the shelf, by arithmetic from the measured widths (§4: no fit loop on the page).
 * The width starts from the page count (§2). A title is never set under 10 px and never cut (§8a): one that will
 * not fit makes the spine up to 8 px wider, then gives up the surname, then the spine widens as far as a book may
 * be, the title taking as many lines as the width holds, and last the book stands as tall as the tallest. Returns the size ({ w, hh, bd, sans, band }) with
 * { fs, lines, author, afs, foot, cut }; cut is true only when even the widest spine could not hold the whole main
 * title at 10 px (then the words that fit are kept; the button's name is always the full title).
 */
export function fitted(book, d) {
  const key = d.phone ? 'phone' : 'wide';
  const had = fittedBy.get(book)?.[key];
  if (had) return had;
  const size = bookSize(book, d);
  const max = Math.round(46 * (d.phone ? 0.8 : 1));
  const at = (w, withAuthor) => {
    const l = letter(book, w, size.hh, size.sans, withAuthor);
    return l && { ...size, w, ...l };
  };
  let out = null;
  for (let w = size.w; w <= Math.min(max, size.w + 8) && !out; w += 2) out = at(w, true);
  for (let w = size.w; w <= Math.min(max, size.w + 8) && !out; w += 2) out = at(w, false);
  for (let w = Math.min(max, size.w + 8); w <= max && !out; w += 2) out = at(w, true) || at(w, false);
  out ||= at(max, false);
  if (!out && size.hh < d.H) {
    // A very long title on a short book: the book stands as tall as the tallest, which gives each line more room.
    const l = letter(book, max, d.H, size.sans, false);
    if (l) out = { ...size, w: max, hh: d.H, bd: Math.round(d.H * 0.66), ...l };
  }
  if (!out && size.sans) {
    // Still too long in the bold sans: the narrower serif, the widest spine, as tall as the tallest, before any cut.
    const l = letter(book, max, d.H, false, false);
    if (l) out = { ...size, w: max, hh: d.H, bd: Math.round(d.H * 0.66), sans: false, ...l };
  }
  if (!out) {
    // Nothing held the whole title: the widest spine, 10 px, no surname, as many whole words as fit.
    const table = size.sans ? SANS_BOLD : SERIF;
    const spacing = size.sans ? 0.02 : 0;
    const words = spineTitle(book.title).split(/\s+/).filter(Boolean);
    const room = size.hh - TOP - BARE_FOOT;
    const lines = Math.max(1, Math.floor((max - 2) / (LEAST * 1.08)));
    let set = null;
    for (let keep = words.length - 1; keep >= 1 && !set; keep--) {
      const part = words.slice(0, keep);
      set = wrap(
        part,
        part.map((x) => textWidth(table, x, LEAST, spacing) * SLACK),
        textWidth(table, ' ', LEAST, spacing),
        room,
        lines,
      );
    }
    out = { ...size, w: max, fs: LEAST, lines: set || [words[0] || ''], author: '', afs: 0, foot: BARE_FOOT, cut: true };
  }
  fittedBy.set(book, { ...fittedBy.get(book), [key]: out });
  return out;
}

/** A carved block's lettering (a year, a genre, a rating): one or two lines down a block of the shelf's height. */
export function carving(label, d) {
  const room = Math.round(d.H * 0.66) - 16;
  const words = String(label).split(/\s+/).filter(Boolean);
  for (let fs = d.phone ? 13 : 15; fs >= 9; fs -= 0.5) {
    const lines = Math.max(1, Math.floor((d.block - 4) / (fs * 1.1)));
    const sp = 0.14;
    const set = wrap(
      words,
      words.map((x) => textWidth(SERIF, x, fs, sp) * SLACK),
      textWidth(SERIF, ' ', fs, sp),
      room,
      Math.min(2, lines),
    );
    if (set) return { fs, lines: set };
  }
  return { fs: 9, lines: [words[0] || ''] };
}

const r1 = (n) => Math.round(n * 10) / 10;

/** A colour made darker (k under 1), for a book's side in shadow. */
export const shade = (hex, k) =>
  `#${rgb(hex)
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v * k)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** How far a leaning book's top swings towards its neighbour: it stands that much further along, so they never overlap. */
export const LEAN = 9; // degrees
const swing = (hh) => Math.ceil(hh * Math.tan((LEAN * Math.PI) / 180));

/**
 * The flat top and side of every spine on one shelf (§4), from one vanishing point above the middle of the shelf.
 * `rowWidth` is the row's full width, padding included; each spine's x is from the row's left edge, and y runs down
 * from the top of the shelf's own height. Each spine gets top and side as the four corners of a flat shape
 * ("x,y x,y x,y x,y"; side is null where it would not show), and `far`, its distance from the middle: shapes are
 * drawn furthest first, so a book nearer the middle covers the side of the one beyond it.
 */
export function faces(items, rowWidth, d) {
  const cx = rowWidth / 2;
  const y0 = -0.6 * d.H;
  for (const it of items) {
    if (it.kind !== 'spine') continue;
    const { x: xl, w, hh, bd } = it;
    const yt = d.H - hh;
    const xr = xl + w;
    const far = Math.max(Math.abs(xl - cx), Math.abs(xr - cx));
    const s = Math.max(1500 / (1500 + bd), 1 - 28 / Math.max(far, 1));
    const P = (x, y) => [cx + (x - cx) * s, y0 + (y - y0) * s];
    const left = xl + w / 2 < cx;
    const shape = (pts) => pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(' ');
    it.top = shape([[xl, yt], [xr, yt], P(xr, yt), P(xl, yt)]);
    const x = left ? xr : xl;
    it.side = Math.abs(P(x, yt)[0] - x) > 1 ? shape([[x, yt], [x, d.H], P(x, d.H), P(x, yt)]) : null;
    it.far = r1(far);
  }
  return items;
}

/** The whole-shelf key for Recent, which has no groups: one run, three shelves, then "All 412". */
export const ALL = '*';

/**
 * Which books stand on which shelf (§2).
 *
 *   books    the reader's Read books in shelf order, when the sort has no groups (Recent)
 *   groups   [{ label, books }] for Year, Genre and Rating: a carved block before each, and folding
 *   width    the shelf's own width in px
 *   open     Set of group labels the reader has opened (ALL for Recent)
 *   hasCover (book) -> true when the book can face out with its cover
 *
 * Returns { d, shelves, drawn, total }. A shelf is { key, label, items }, where key is the first group that starts or
 * continues on it. An item is one of
 *   { kind: 'spine', book, x, gap, w, hh, bd, sans, band, fs, lines, author, afs, foot, cut, lean, top, side, far }
 *   { kind: 'face', book, x, gap, w, h, typeset }
 *   { kind: 'block', label, count, x, gap, w }
 *   { kind: 'tablet', action: 'open' | 'fold', key, count, x, gap, w }
 * with x from the row's left edge. A folded group's hidden books are not in the plan at all.
 */
export function plan({ books = [], groups = null, width, open = new Set(), hasCover = () => false }) {
  const d = dims(width);
  const avail = width - 2 * d.pad;
  const shelves = [];
  const BW = d.block + 16;
  const TW = d.tablet + 16;
  let since = 3;
  let drawn = 0;

  const spine = (book) => ({ kind: 'spine', book, ...fitted(book, d) });
  const face = (book) => {
    const h = Math.round(d.H * 0.96);
    return { kind: 'face', book, h, w: Math.round(h * 0.66), typeset: !hasCover(book) };
  };
  /** A book as it will stand: facing out when it is its turn and it has a cover, else a spine. */
  const stand = (book, room, allowFace = true) => {
    if (allowFace && since >= d.every && hasCover(book)) {
      const f = face(book);
      if (f.w + 20 <= room) return f;
    }
    const s = spine(book);
    return s.w + 1 <= room ? s : null;
  };
  const step = (it) => (it.kind === 'spine' ? it.w + 1 : it.kind === 'face' ? it.w + 20 : it.kind === 'block' ? BW : TW);
  const place = (shelf, it, used) => {
    it.x = d.pad + used + (it.kind === 'face' ? 9 : it.kind === 'spine' ? 0 : 8);
    if (it.kind === 'block') it.w = d.block;
    if (it.kind === 'tablet') it.w = d.tablet;
    shelf.items.push(it);
    if (it.kind === 'spine' || it.kind === 'face') {
      since = it.kind === 'face' ? 0 : since + 1;
      drawn++;
    }
    return used + step(it);
  };
  // Each group's label is carved once, on the shelf where the group starts; a shelf it runs on to stays plain, so the
  // lip reads as a heading, not a repeat (Juno, #437).
  const carved = new Set();
  const close = (shelf, label) => {
    shelf.label = label;
    // Each thing's gap from the one before it (the first from the row's edge), for the page to lay them in a line.
    let edge = 0;
    for (const it of shelf.items) {
      it.gap = it.x - edge;
      edge = it.x + it.w;
    }
    faces(shelf.items, width, d);
    shelves.push(shelf);
  };
  // The lip names its groups and says how many books they hold, so every caption has one shape (R3-37, Juno):
  //   years, newest first      "2026, 32 books", "2016 and 2015, 5 books", "2017 to 2015, 9 books"
  //   ratings, in words        "Loved it, 20 books", "It was all right and Didn’t like it, 6 books" (R3-99: words, no glyph)
  //   subjects, which have no order, all named     "Society, History and Science, 90 books"
  // A caption that would run past the lip's one line keeps its first name: "Society and 3 more, 120 books". The count
  // never splits from its noun (a no-break space). A group is counted where it starts: a bookend's count, or a short
  // shelf's groups.
  const counts = new Map();
  const nBooks = (n) => `${n.toLocaleString('en')}\u00a0${n === 1 ? 'book' : 'books'}`;
  const say = (k) => k;
  // The lip's carved type (12 px, letter-spaced) is about 8.5 px a character.
  const room = Math.floor(width / 8.5);
  const named = (keys) => {
    if (keys.every((k) => /^\d{4}$/.test(k)) && keys.length > 2) return `${keys[0]} to ${keys[keys.length - 1]}`;
    const all = keys.map(say);
    if (all.length < 3) return all.join(' and ');
    // A name that holds its own "and" takes the serial comma, so the list still parts cleanly (Juno).
    const serial = all.some((x) => / and /.test(x)) ? ',' : '';
    return `${all.slice(0, -1).join(', ')}${serial} and ${all[all.length - 1]}`;
  };
  const caption = (keys) => {
    if (!keys.length) return '';
    if (!keys.every((k) => counts.has(k))) return named(keys);
    const n = nBooks(keys.reduce((t, k) => t + counts.get(k), 0));
    const full = `${named(keys)}, ${n}`;
    return full.length <= room || keys.length < 2 ? full : `${say(keys[0])} and ${keys.length - 1} more, ${n}`;
  };

  /** One continuous run: blocks, books and "Fold" tablets flow along as many shelves as they need. */
  const flow = (run) => {
    let i = 0;
    while (i < run.length) {
      const shelf = { key: null, items: [] };
      const keys = [];
      let used = 0;
      while (i < run.length) {
        const it = run[i];
        if (it.kind === 'block') {
          // A block never ends a shelf: it needs room for a book or two after it.
          if (used + BW + 44 > avail && used > 0) break;
          keys.push(it.label);
          counts.set(it.label, it.count);
          // R3-37: the bookend stands plain; the lip says the year and its count, once (Juno).
          used = place(shelf, { ...it, plain: true }, used);
        } else if (it.kind === 'tablet') {
          if (used + TW > avail && used > 0) break;
          used = place(shelf, { ...it }, used);
        } else {
          const el = stand(it.book, avail - used) || (used === 0 ? spine(it.book) : null);
          if (!el) break;
          if (it.key && keys[keys.length - 1] !== it.key) keys.push(it.key);
          used = place(shelf, el, used);
        }
        shelf.key ??= it.key ?? it.label ?? null;
        i++;
      }
      if (i >= run.length) {
        const last = shelf.items[shelf.items.length - 1];
        // The last book leans when there is room (§2), standing clear of its neighbour so each is its own target.
        if (last?.kind === 'spine' && shelf.items.length > 1 && avail - used > 60) {
          last.lean = true;
          last.x += swing(last.hh);
        }
      }
      const fresh = keys.filter((k) => !carved.has(k));
      for (const k of fresh) carved.add(k);
      close(shelf, caption(fresh));
    }
  };

  /** A group too long for its shelves: `cap` shelves, the last ending with a tablet that opens the rest in place. */
  const capped = (key, list, cap, block) => {
    let k = 0;
    since = 3;
    for (let r = 0; r < cap && k < list.length; r++) {
      const shelf = { key, items: [] };
      const last = r === cap - 1;
      const lim = avail - (last ? TW : 0);
      let used = 0;
      // The year is said once, on its first shelf's lip ("2021, 25 books"); the bookend stands plain (Juno, slice 5).
      if (r === 0 && block) used = place(shelf, { kind: 'block', label: key, count: list.length, plain: true }, used);
      while (k < list.length) {
        const el = stand(list[k], lim - used, !last);
        if (!el) break;
        used = place(shelf, el, used);
        k++;
      }
      const more = last && k < list.length;
      if (more) place(shelf, { kind: 'tablet', action: 'open', key, count: list.length }, used);
      close(shelf, block && r === 0 ? `${say(key)}, ${nBooks(list.length)}` : '');
    }
  };

  const total = groups ? groups.reduce((n, g) => n + g.books.length, 0) : books.length;
  /**
   * Whether a list fits in `room` px. The page-count widths are a floor (a spine only ever widens), so a long list is
   * ruled out without fitting a single title; only a list that might fit is fitted in full.
   */
  const fits = (list, room) => {
    let floor = 0;
    for (const b of list) {
      floor += bookSize(b, d).w + 1;
      if (floor > room) return false;
    }
    let n = 0;
    for (const b of list) {
      n += fitted(b, d).w + 1;
      if (n > room) return false;
    }
    return true;
  };

  /**
   * A Read run of two shelves or fewer stands without carved blocks: the label on the shelf's edge carries the years
   * ("2026 to 2022"), and the shelf holds books, not stone. Returns false, with nothing kept, when it is longer.
   */
  const plain = (live) => {
    const all = live.flatMap((g) => g.books);
    if (!fits(all, 2 * avail)) return false;
    const run = live.flatMap((g) => g.books.map((book) => ({ kind: 'book', book, key: String(g.label) })));
    // The short shelf's lip says its years and their count too ("2026 to 2023, 59 books"), like a bookend's (Juno).
    for (const g of live) counts.set(String(g.label), g.books.length);
    const again = () => {
      shelves.length = 0;
      carved.clear();
      counts.clear();
      drawn = 0;
      since = 3;
    };
    flow(run);
    if (shelves.length <= 2) return true;
    again();
    return false;
  };

  if (total === 1) {
    // One book faces out (§2), with its cover or set in type.
    const only = groups ? groups.find((g) => g.books.length).books[0] : books[0];
    const shelf = { key: null, items: [] };
    const g = groups?.find((x) => x.books.length);
    place(shelf, face(only), 0);
    close(shelf, g?.label ? `${say(String(g.label))}, ${nBooks(1)}` : '');
  } else if (!groups) {
    const run = books.map((book) => ({ kind: 'book', book }));
    if (fits(books, 3 * avail * 0.8)) flow(run);
    // Opened, the whole run ends with the way back ("Show fewer").
    else if (open.has(ALL)) flow([...run, { kind: 'tablet', action: 'fold', key: ALL, count: books.length }]);
    else capped(ALL, books, 3, false);
  } else if (plain(groups.filter((g) => g.books.length))) {
    // Done: a short shelf, drawn without blocks.
  } else {
    let run = [];
    const flush = () => {
      if (run.length) flow(run);
      run = [];
    };
    groups
      .filter((g) => g.books.length)
      .forEach((g, j) => {
        const key = String(g.label);
        const block = { kind: 'block', label: key, count: g.books.length, key };
        const bks = g.books.map((book) => ({ kind: 'book', book, key }));
        if (open.has(key)) return run.push(block, ...bks, { kind: 'tablet', action: 'fold', key, count: g.books.length });
        const cap = j === 0 ? 3 : j === 1 ? 2 : 1;
        if (fits(g.books, cap * avail * 0.8 - BW)) return run.push(block, ...bks);
        flush();
        capped(key, g.books, cap, true);
      });
    flush();
  }
  return { d, shelves, drawn, total };
}

/**
 * The top shelf (§1, slice 4): Reading now and Next up, covers facing out, the last place lit to add a book. One
 * shelf on desktop (Reading now, a stone divider, Next up, the lit place), two on phones (Reading now; then Next up,
 * a little smaller, with the lit place). Plain numbers, as for Read: every cover's place is worked out here.
 *
 *   reading, next   the books in order (Next up in the reader's own order)
 *   width           the shelf's own width in px
 *   all             the reader opened "and {n} more": every Next up book, on as many shelves as it takes
 *
 * Returns { d, shelves, more }: a shelf is { part: 'both' | 'reading' | 'next', k, h, items, heads }, `heads` the x of
 * each part's heading; an item is
 *   { kind: 'face', part: 'reading' | 'next', book, index, x, gap, w, h }
 *   { kind: 'divider', x, gap, w, h }
 *   { kind: 'slot', part: 'reading' | 'next', x, gap, w, h, empty }   (empty: Reading now has no book, §8a 6)
 * and `more` is how many Next up books did not fit ("and {n} more").
 */
export const DIVIDER = 14;
export function topPlan({ reading = [], next = [], width, all = false }) {
  const d = dims(width);
  const avail = width - 2 * d.pad;
  const size = (k) => {
    const h = Math.round(d.H * 0.96 * k);
    return { h, w: Math.round(h * 0.66) };
  };
  const shelves = [];
  let more = 0;
  /** Lay `want` along a shelf: covers while they fit, keeping room for whatever must end it. Returns the shelf. */
  // R3-74 (Juno): on wide screens the first cover stands as far from the column as Read's first spine does (the row's
  // own padding); phones have no column, so the covers keep their 9 px in from the wall.
  const lead = d.phone ? 9 : 0;
  const lay = (shelf, parts) => {
    let used = 0;
    for (const p of parts) {
      if (p.kind === 'divider') {
        shelf.items.push({ kind: 'divider', x: d.pad + used + lead + 9, w: DIVIDER, h: Math.round(shelf.h * 0.58) });
        used += DIVIDER + 36;
        continue;
      }
      shelf.heads[p.part] = d.pad + used + lead;
      const { w, h } = size(shelf.k);
      const step = w + 20;
      const room = avail - used - p.keep;
      const fit = Math.min(p.books.length, Math.max(0, Math.floor(room / step)));
      p.books.slice(0, fit).forEach((book, index) => {
        shelf.items.push({ kind: 'face', part: p.part, book, index, x: d.pad + used + lead, w, h });
        used += step;
      });
      if (p.part === 'next') more = p.books.length - fit;
      if (p.slot) {
        // The place to add a book: a cover's size, the same on the whole top shelf, Reading now empty or not (R3-33).
        const sw = w;
        shelf.items.push({ kind: 'slot', part: p.part, x: d.pad + used + lead, w: sw, h, empty: p.slot.empty });
        used += sw + 20;
      }
    }
    let edge = 0;
    for (const it of shelf.items) {
      it.gap = it.x - edge;
      edge = it.x + it.w;
    }
    shelves.push(shelf);
    return shelf;
  };
  const step1 = size(1).w + 20;
  // Desktop: one shelf, when every book Reading now leaves room for the divider, two of Next up and the lit place.
  const one = !d.phone && reading.length * step1 + DIVIDER + 36 + (all ? next.length + 1 : 3) * step1 <= avail;
  if (one) {
    const parts = reading.length
      ? [{ part: 'reading', books: reading, keep: 0 }]
      : [{ part: 'reading', books: [], keep: 0, slot: { empty: true } }];
    parts.push({ kind: 'divider' }, { part: 'next', books: next, keep: step1, slot: {} });
    lay({ part: 'both', k: 1, h: d.H, items: [], heads: {} }, parts);
  } else {
    // Reading now on its own shelves: a book being read is never left off (as many shelves as it takes, which is
    // one for nearly everyone).
    // On a narrow phone two books being read stand a little smaller rather than take a shelf each, and three stand
    // as small as Next up's so all three share one shelf, never two and one left alone (S4, Juno's audit).
    let kr = 1;
    const want = Math.min(reading.length, 3);
    const floor = want === 3 ? 0.5 : 0.86;
    while (want > 1 && kr > floor && want * (size(kr).w + 20) > avail) kr = Math.round((kr - 0.02) * 100) / 100;
    const per = Math.max(1, Math.floor(avail / (size(kr).w + 20)));
    const hr = Math.round(d.H * kr);
    // Nothing being read: one ghost the size of Next up's, on a shelf of that height (R3-33).
    let ke = d.phone ? 0.74 : 1;
    while (ke > 0.5 && 3 * (size(ke).w + 20) > avail) ke = Math.round((ke - 0.02) * 100) / 100;
    if (!reading.length)
      lay({ part: 'reading', k: ke, h: Math.round(d.H * ke), items: [], heads: {} }, [
        { part: 'reading', books: [], keep: 0, slot: { empty: true } },
      ]);
    for (let i = 0; i < reading.length; i += per) {
      const shelf = lay({ part: 'reading', k: kr, h: hr, items: [], heads: {} }, [
        { part: 'reading', books: reading.slice(i, i + per), keep: 0 },
      ]);
      for (const it of shelf.items) it.index += i;
      if (i) delete shelf.heads.reading; // one heading for Reading now, over its first shelf
    }
    // Next up a little smaller on phones (the prototype's 0.74), and smaller still on a narrow phone, so two books
    // and the lit place always share the shelf (§8a: "Phone shows 2 Next up books and 'and {n} more'").
    let k = d.phone ? 0.74 : 1;
    while (k > 0.5 && 3 * (size(k).w + 20) > avail) k = Math.round((k - 0.02) * 100) / 100;
    if (!all)
      lay({ part: 'next', k, h: Math.round(d.H * k), items: [], heads: {} }, [
        { part: 'next', books: next, keep: size(k).w + 20, slot: {} },
      ]);
    else {
      // Opened: Next up flows on along as many shelves as it needs, the lit place after its last book.
      const room = Math.max(1, Math.floor(avail / (size(k).w + 20)));
      for (let i = 0; i <= next.length; i += room) {
        const chunk = next.slice(i, i + room);
        const end = i + room > next.length;
        const shelf = lay({ part: 'next', k, h: Math.round(d.H * k), items: [], heads: {} }, [
          { part: 'next', books: chunk, keep: end ? size(k).w + 20 : 0, slot: end ? {} : null },
        ]);
        for (const it of shelf.items) if (it.kind === 'face') it.index += i;
        if (i) delete shelf.heads.next;
      }
      more = 0;
    }
  }
  return { d, shelves, more };
}
