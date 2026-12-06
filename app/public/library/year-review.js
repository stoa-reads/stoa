// Year in review (Seph's approval, Nov 29; ships in December). A card on My Shelf from December 1 to January 15: the
// year's books read, the reading goal, the top genres and the highest-rated read. It is the member's own page, so the
// card is theirs alone. Sharing is opt-in and never leaves the browser on its own: "Share" draws an image here, on a
// canvas, which the member sends with their phone's share sheet or saves. Their top-rated read is only on the image
// if they tick it (ratings are private: only their own /api/me/books carries them). No server, no public page, no data
// stored. The image is typeset, without covers: cover images come from other sites and would taint the canvas.
// No libraries; no inline styles (CSP style-src 'self': sizes go through CSSOM custom properties).

import { h } from '../onboarding/dom.js';
import { goalFor, readIn } from './goal-math.js';

/** The year a review is for on `now`: this year in December, last year until January 15, else none. */
export function reviewYear(now = new Date()) {
  const m = now.getMonth();
  if (m === 11) return now.getFullYear();
  if (m === 0 && now.getDate() <= 15) return now.getFullYear() - 1;
  return null;
}

/**
 * One year's review from the member's books: count, the goal (if any), the top three genres with counts (a book with no
 * genre counts for none), and the highest-rated read (ties go to the later finish). `subjectOf(book)` is the book's
 * genre label or null.
 */
export function yearReview({ books, goals, year, subjectOf = () => null }) {
  const read = readIn(books, year);
  const tally = new Map();
  for (const b of read) {
    const g = subjectOf(b);
    if (g) tally.set(g, (tally.get(g) || 0) + 1);
  }
  const genres = [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
  // readIn is newest first, so the first of the best ratings is the latest finish.
  let top = null;
  for (const b of read) if (typeof b.rating === 'number' && b.rating > 0 && (!top || b.rating > top.rating)) top = b;
  const goal = goalFor(goals, year);
  return { year, count: read.length, read, goal: goal ? { target: goal.target, met: read.length >= goal.target } : null, genres, top };
}

/** "History, Business and Psychology". */
export const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const books = (n) => `${n} ${n === 1 ? 'book' : 'books'}`;
/** "Zero to One" from "Zero to One: Notes on Startups". */
const short = (t) => String(t || '').split(':')[0].trim();

/** The goal line: "Goal of 24 met." or "18 of a 24-book goal." */
export function goalLine(r) {
  if (!r.goal) return '';
  return r.goal.met ? `Goal of ${r.goal.target} met.` : `${r.count} of a ${r.goal.target}-book goal.`;
}

/**
 * "Mostly Business and Economics": the top two genres. A name that holds an "and" of its own would run on, so then
 * "Mostly Business, plus Design and the arts" (Juno on #737).
 */
export function genreLine(gs) {
  const [a, b] = gs;
  if (!a) return '';
  if (!b) return `Mostly ${a}`;
  return /\band\b/.test(a) || /\band\b/.test(b) ? `Mostly ${a}, plus ${b}` : `Mostly ${a} and ${b}`;
}

/** The plain lines a review says, in order, for the card and the image. `withTop` adds the top-rated read. */
export function reviewLines(r, { withTop = false } = {}) {
  return {
    title: `${r.year} in books`,
    count: books(r.count),
    goal: goalLine(r),
    genres: genreLine(r.genres.map(([g]) => g)),
    top: withTop && r.top ? short(r.top.title) : '',
    topBy: withTop && r.top ? (r.top.authors || [])[0] || '' : '',
  };
}

// ---- The image -----------------------------------------------------------------------------------------------------
const W = 1080;
const H = 1350;

/** Wraps `text` into lines of at most `max` px in the context's current font. */
function wrap(ctx, text, max) {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= max || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

/**
 * Draws the review on a 1080 by 1350 canvas (a portrait post): the wordmark, the year, the count, the goal, the
 * genres and, if chosen, the top-rated read. Light, ink on paper, whatever the page's theme, so it reads anywhere.
 */
export async function drawReview(canvas, r, { withTop = false } = {}) {
  const L = reviewLines(r, { withTop });
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const serif = 'Newsreader, "Newsreader Fallback", Georgia, serif';
  const sans = '"Public Sans", "Public Sans Fallback", Arial, sans-serif';
  try {
    await Promise.all([document.fonts.load(`500 120px Newsreader`), document.fonts.load(`400 40px "Public Sans"`), document.fonts.load(`600 40px "Public Sans"`)]);
  } catch {}
  const ink = '#15171c';
  const mut = '#5a606b';
  const rule = '#d9d9d2';
  ctx.fillStyle = '#fbfbf9';
  ctx.fillRect(0, 0, W, H);
  const x = 96;
  const max = W - x * 2;
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = ink;
  ctx.font = `500 44px ${serif}`;
  ctx.fillText('StoaReads', x, 140);
  ctx.fillStyle = rule;
  ctx.fillRect(x, 186, max, 2);

  // The block between the rule and the footer is drawn twice: once dry to measure it, then centred in that space, so
  // a short review (no top read) doesn't leave a band above the footer (Juno on #737). It never starts above 330.
  const dry = { set font(f) { ctx.font = f; }, get font() { return ctx.font; }, set fillStyle(v) {}, measureText: (t) => ctx.measureText(t), fillText() {}, fillRect() {} };
  const content = (c, y0) => {
    let y = y0;
    c.fillStyle = mut;
    c.font = `400 44px ${sans}`;
    c.fillText(L.title, x, y);
    y += 190;
    c.fillStyle = ink;
    c.font = `500 172px ${serif}`;
    c.fillText(String(r.count), x, y);
    const nW = c.measureText(String(r.count)).width;
    c.font = `400 56px ${sans}`;
    c.fillText(r.count === 1 ? 'book read' : 'books read', x + nW + 28, y);
    y += 96;
    // On the image the goal shows only once it is met: no pace in public (Juno on #737, as on #735).
    if (L.goal && r.goal?.met) {
      c.fillStyle = mut;
      c.font = `400 44px ${sans}`;
      c.fillText(L.goal, x, y);
    } else y -= 72;
    // A section: a hairline 48 px under the last baseline, then its first baseline 88 px under the line.
    const section = () => {
      y += 48;
      c.fillStyle = rule;
      c.fillRect(x, y, max, 2);
      y += 88;
    };
    if (L.genres) {
      section();
      c.fillStyle = ink;
      c.font = `400 48px ${sans}`;
      wrap(c, L.genres, max)
        .slice(0, 3)
        .forEach((line, i) => {
          if (i) y += 66;
          c.fillText(line, x, y);
        });
    }
    if (L.top) {
      section();
      c.fillStyle = mut;
      c.font = `400 40px ${sans}`;
      // Public wording: the image never names a rating (Juno on #737); the member chose this book.
    c.fillText('Book of my year', x, y);
      y += 96;
      c.fillStyle = ink;
      c.font = `500 76px ${serif}`;
      // At most two lines, so the author stays clear of the footer; a longer title ends in an ellipsis.
      const t = wrap(c, L.top, max);
      if (t.length > 2) t[1] = `${t[1].replace(/[\s,;:]+\S*$/, '')}…`;
      t.slice(0, 2)
        .forEach((line, i) => {
          if (i) y += 86;
          c.fillText(line, x, y);
        });
      if (L.topBy) {
        y += 70;
        c.fillStyle = mut;
        c.font = `400 40px ${sans}`;
        c.fillText(L.topBy, x, y);
      }
    }
    return y;
  };
  const top = 330;
  const room = H - 96 - 36 - 120; // the last baseline may sit this low and keep clear of the footer
  const used = content(dry, top) - top;
  content(ctx, top + Math.max(0, Math.round((room - top - used) / 2)));
  ctx.fillStyle = mut;
  ctx.font = `400 36px ${sans}`;
  ctx.fillText('stoareads.com', x, H - 96);
  return canvas;
}

// ---- The card and the share sheet ------------------------------------------------------------------------------------

/**
 * The card for My Shelf, or null outside the window or with nothing read that year. `opts`: { books, goals,
 * subjectOf, now, onSheet(dialog) } where onSheet lets the page close its other sheets first.
 */
export function yearCard({ books: list, goals, subjectOf, now = new Date(), closeOthers = () => {} }) {
  const year = reviewYear(now);
  if (!year) return null;
  const r = yearReview({ books: list, goals, year, subjectOf });
  if (!r.count) return null;
  const L = reviewLines(r, { withTop: true });
  const share = h('button', { type: 'button', class: 'lib-yr-share' }, 'Share');
  share.addEventListener('click', () => {
    closeOthers();
    shareSheet(r, share);
  });
  return h(
    'section',
    { class: 'lib-yr', 'aria-labelledby': 'lib-yr-h' },
    h('div', { class: 'lib-yr-top' }, h('h2', { class: 'lib-yr-h', id: 'lib-yr-h' }, `Your ${year} in books`), share),
    h('p', { class: 'lib-yr-n' }, h('strong', {}, String(r.count)), r.count === 1 ? ' book read' : ' books read'),
    L.goal ? h('p', { class: 'lib-yr-l' }, L.goal) : null,
    L.genres ? h('p', { class: 'lib-yr-l' }, `${L.genres}.`) : null,
    r.top ? h('p', { class: 'lib-yr-l' }, 'Your top-rated: ', h('em', {}, short(r.top.title)), '. Only you see this.') : null,
  );
}

function shareSheet(r, opener) {
  let withTop = false;
  const canvas = h('canvas', { class: 'lib-yr-img', role: 'img', 'aria-label': '' });
  const status = h('p', { class: 'lib-gs-status', role: 'status', 'aria-live': 'polite' });
  const label = () => {
    const L = reviewLines(r, { withTop });
    canvas.setAttribute('aria-label', [`${L.title}: ${L.count}.`, r.goal?.met ? L.goal : '', L.genres, L.top ? `Book of my year: ${L.top}.` : ''].filter(Boolean).join(' '));
  };
  const redraw = () => drawReview(canvas, r, { withTop }).then(label);
  const tick = h('input', { type: 'checkbox', id: 'lib-yr-top', class: 'lib-yr-cb' });
  tick.addEventListener('change', () => {
    withTop = tick.checked;
    redraw();
  });
  const blob = () => new Promise((res) => canvas.toBlob(res, 'image/png'));
  const name = `stoa-${r.year}-in-books.png`;
  const go = h('button', { type: 'button', class: 'lib-gs-go' }, 'Share image');
  go.addEventListener('click', async () => {
    status.textContent = '';
    const b = await blob();
    if (!b) return (status.textContent = 'Couldn’t make the image. Try again.');
    const file = new File([b], name, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `My ${r.year} in books` });
        status.textContent = 'Shared.';
      } catch (e) {
        if (e?.name !== 'AbortError') status.textContent = 'Couldn’t open sharing. Save the image instead.';
      }
      return;
    }
    save(b);
  });
  const save = (b) => {
    const url = URL.createObjectURL(b);
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    status.textContent = 'Image saved.';
  };
  const saveBtn = h('button', { type: 'button', class: 'lib-text lib-yr-save' }, 'Save image');
  saveBtn.addEventListener('click', async () => {
    const b = await blob();
    if (b) save(b);
  });
  const dialog = h(
    'dialog',
    { class: 'lib-sheet lib-gs lib-yr-sheet', 'aria-labelledby': 'lib-yr-sh' },
    h('span', { class: 'lib-gs-grab', 'aria-hidden': 'true' }),
    h('h2', { class: 'lib-gs-h', id: 'lib-yr-sh' }, `Share your ${r.year}`),
    h('p', { class: 'lib-gs-sub' }, 'An image you can post or send. Nothing is shared until you do.'),
    canvas,
    r.top ? h('label', { class: 'lib-yr-opt', for: 'lib-yr-top' }, tick, h('span', {}, 'Include my book of the year', h('small', {}, 'Your ratings stay private. Only the title is added.'))) : null,
    status,
    h('div', { class: 'lib-yr-acts' }, go, saveBtn),
  );
  dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
  dialog.addEventListener('close', () => {
    dialog.remove();
    opener?.focus?.();
  });
  document.body.append(dialog);
  dialog.showModal();
  redraw();
  go.focus();
}
