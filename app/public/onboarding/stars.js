// A member's own rating, in laurels (SPEC-STOA-GRADE, update 18:30 Nov 15; amends SPEC-EASY-RATING): five whole
// laurels, 1 to 5, each a 44 px target drawn at 24 or 32 px, with its words. A tap gives that laurel; a second tap on
// the one you gave clears it. With the keyboard it's a radiogroup named "Rate it": the arrows move, Enter or Space sets,
// Delete or Backspace clears. A rating is only ever its reader's and never feeds Stoa's grade (WS-29, WS-36).
// The file keeps its name (stars.js) and its export so the app's copy and its manifest keep their paths.

import { h } from './dom.js';

export const STEP = 1; // whole laurels only, no halves
/** The words for each laurel; "Not for me" stays the separate unread-book tap, never a rating word. */
export const WORDS = Object.freeze({ 5: 'Loved it', 4: 'Really liked it', 3: 'Liked it', 2: 'It was all right', 1: 'Didn’t like it' });
/** Laurels a stored rating counts as, for its words and for rating again: an old half value rounds up (3.5 is 4). */
export const shownLaurels = (v) => (v > 0 ? Math.min(5, Math.max(1, Math.ceil(v))) : 0);
/**
 * "Really liked it" for 4; '' when not rated. An old half value says what it draws (R3-99b, Juno): "3½ laurels" for
 * 3.5, "½ laurel" for 0.5, so the words and the glyphs agree. Whole values keep their words.
 */
export const ratingWords = (v) => {
  if (!(v > 0)) return '';
  const { whole, half } = drawnLaurels(v);
  if (!half) return WORDS[whole] || '';
  return whole ? `${whole}½ laurels` : '½ laurel';
};
/** The My Shelf rating group a stored value sits in: a half goes in the whole group below it (3.5 under 3), 0 unrated. */
export const ratingGroup = (v) => (v > 0 ? Math.max(1, drawnLaurels(v).whole) : 0);
/** "4 laurels, Really liked it", the accessible name of a laurel and the value read out. */
export const laurelName = (n) => `${n} ${n === 1 ? 'laurel' : 'laurels'}, ${WORDS[n]}`;
export const valueText = (v) => (v ? laurelName(shownLaurels(v)) : 'Not rated');
/** The folded line once rated: "Your rating: Really liked it (only you)". */
export const yourRating = (v) => (v ? `Your rating: ${ratingWords(v)} (only you)` : '');

// One laurel: two stems meeting at the base, with five leaves and a tip leaf on each side (Juno's laurel v2).
// Juno's laurel v2 (23:43 Nov 15, after Seph: "These look really bad"): two stroked stems and twelve filled leaves in
// one path each, inside x 0.5 to 23.5 of a 24-unit box. An unrated laurel is the same drawing, dimmed.
const LAUREL_STEM = 'M10.34 19.63A8.0 8.0 0 0 1 7.07 5.50M13.66 19.63A8.0 8.0 0 0 0 16.93 5.50';
const LAUREL_LEAVES = 'M8.29 18.89Q5.62 17.72 3.84 20.03Q6.51 21.21 8.29 18.89ZM5.56 16.55Q3.67 14.32 1.05 15.62Q2.95 17.85 5.56 16.55ZM4.13 13.24Q3.41 10.41 0.49 10.44Q1.21 13.27 4.13 13.24ZM4.29 9.65Q4.88 6.79 2.25 5.53Q1.66 8.39 4.29 9.65ZM6.02 6.49Q7.80 4.18 5.99 1.89Q4.20 4.20 6.02 6.49ZM7.07 5.50Q9.81 5.64 10.34 2.95Q7.60 2.80 7.07 5.50ZM15.71 18.89Q17.49 21.21 20.16 20.03Q18.38 17.72 15.71 18.89ZM18.44 16.55Q21.05 17.85 22.95 15.62Q20.33 14.32 18.44 16.55ZM19.87 13.24Q22.79 13.27 23.51 10.44Q20.59 10.41 19.87 13.24ZM19.71 9.65Q22.34 8.39 21.75 5.53Q19.12 6.79 19.71 9.65ZM17.98 6.49Q19.80 4.20 18.01 1.89Q16.20 4.18 17.98 6.49ZM16.93 5.50Q16.40 2.80 13.66 2.95Q14.19 5.64 16.93 5.50Z';
const NS = 'http://www.w3.org/2000/svg';
/** A laurel as an SVG element, drawn in currentColor; its holder's .on shows it whole, otherwise it is dimmed (30% light, 40% dark). */
export function laurelSvg(cls = 'ob-laurel-g') {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', cls);
  const stem = document.createElementNS(NS, 'path');
  for (const [k, v] of [['d', LAUREL_STEM], ['class', 'lr-stem'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.3'], ['stroke-linecap', 'round']]) stem.setAttribute(k, v);
  const leaves = document.createElementNS(NS, 'path');
  for (const [k, v] of [['d', LAUREL_LEAVES], ['class', 'lr-leaf'], ['fill', 'currentColor']]) leaves.setAttribute(k, v);
  s.append(stem, leaves);
  return s;
}

/**
 * A stored rating as it is drawn (R3-99, Juno): whole laurels, and a half laurel, its left half filled, for an old
 * half value as stored (3.5 is three laurels and a half). New ratings are whole; nothing is rounded for the eye.
 */
export const drawnLaurels = (v) => {
  const x = v > 0 ? Math.min(5, Math.max(0.5, Math.round(v * 2) / 2)) : 0;
  return { whole: Math.floor(x), half: x % 1 !== 0 };
};
/** "Your rating: Really liked it", or for a half value "Your rating: 3 and a half laurels". */
const glyphsName = (v) => {
  const { whole, half } = drawnLaurels(v);
  if (!half) return `Your rating: ${WORDS[whole] || 'not rated'}`;
  return `Your rating: ${whole ? `${whole} and a half laurels` : 'half a laurel'}`;
};
// Glyph i: 'on', 'half' (a dimmed laurel under its left half drawn whole) or dimmed.
const glyphState = (v, i) => {
  const { whole, half } = drawnLaurels(v);
  return i <= whole ? 'on' : half && i === whole + 1 ? 'half' : '';
};
/** The left half of a laurel, in its own 12-unit box: drawn over a dimmed laurel, it fills that laurel's left half. */
function halfSvg() {
  const s = laurelSvg('ob-half-on');
  s.setAttribute('viewBox', '0 0 12 24');
  return s;
}

/** A read-only row of five small laurels for a stored rating, named by its words for a screen reader. */
export function laurelGlyphs(v, { cls = 'ob-glyphs' } = {}) {
  const box = h('span', { class: cls, role: 'img', 'aria-label': glyphsName(v) });
  for (let i = 1; i <= 5; i++) {
    const st = glyphState(v, i);
    const g = h('span', { class: `ob-glyph${st === 'on' ? ' on' : st === 'half' ? ' on ob-half' : ''}`, 'aria-hidden': 'true' }, laurelSvg());
    if (st === 'half') g.append(halfSvg());
    box.append(g);
  }
  return box;
}

const escAttr = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** laurelSvg as an HTML string, for code that builds markup without a document (the app's collections page). */
export const laurelSvgHtml = (cls = 'ob-laurel-g') =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" class="${escAttr(cls)}"><path d="${LAUREL_STEM}" class="lr-stem" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"></path><path d="${LAUREL_LEAVES}" class="lr-leaf" fill="currentColor"></path></svg>`;

/** laurelGlyphs as an HTML string: the same markup, with no document needed. */
export function laurelGlyphsHtml(v, { cls = 'ob-glyphs' } = {}) {
  let out = `<span class="${escAttr(cls)}" role="img" aria-label="${escAttr(glyphsName(v))}">`;
  for (let i = 1; i <= 5; i++) {
    const st = glyphState(v, i);
    const half = st === 'half' ? laurelSvgHtml('ob-half-on').replace('viewBox="0 0 24 24"', 'viewBox="0 0 12 24"') : '';
    out += `<span class="ob-glyph${st === 'on' ? ' on' : st === 'half' ? ' on ob-half' : ''}" aria-hidden="true">${laurelSvgHtml()}${half}</span>`;
  }
  return `${out}</span>`;
}

/**
 * `onSet(next, previous)` runs once per change: on a tap, or on Enter, Space, Delete or Backspace; the caller saves it.
 * `size`: 24 (lists) or 32 (book pages, For you). The hit box is 44 either way. `title` names the book.
 */
export function stars(title, current, onSet, { size = 24 } = {}) {
  let value = current || 0;
  const radios = [1, 2, 3, 4, 5].map((n) =>
    h('span', { class: 'ob-star ob-laurel', role: 'radio', 'aria-checked': 'false', 'aria-label': laurelName(n), tabindex: '-1', 'data-n': String(n) }, laurelSvg()),
  );
  const row = h(
    'div',
    {
      class: `ob-stars ob-laurels${size === 32 ? ' ob-stars-lg' : ''}`,
      role: 'radiogroup',
      'aria-label': 'Rate it',
      'aria-description': title ? `Your rating for ${title}, only you see it` : 'Only you see it',
    },
    radios,
  );
  const paint = (v) => {
    const n = shownLaurels(v);
    radios.forEach((r, i) => r.classList.toggle('on', i < n));
    row.classList.toggle('rated', n > 0);
  };
  // Roving focus: the checked laurel (or the first) is the one Tab reaches.
  const describe = () => {
    const n = shownLaurels(value);
    radios.forEach((r, i) => {
      r.setAttribute('aria-checked', String(i + 1 === n));
      r.tabIndex = i === Math.max(0, n - 1) ? 0 : -1;
    });
  };
  const set = (next) => {
    if (next === value) return paint(value);
    const before = value;
    value = next;
    paint(value);
    describe();
    onSet(value || null, before || null);
  };
  paint(value);
  describe();

  const radioOf = (t) => t?.closest?.('[role="radio"]');
  // A tap gives that laurel; a tap on the laurel already shown clears it. A mouse previews the laurel under it.
  row.addEventListener('click', (e) => {
    const r = radioOf(e.target);
    if (!r) return;
    const n = Number(r.dataset.n);
    set(n === shownLaurels(value) ? 0 : n);
  });
  row.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = radioOf(e.target);
    if (r) paint(Number(r.dataset.n));
  });
  row.addEventListener('pointerleave', () => paint(value));
  row.addEventListener('keydown', (e) => {
    const at = Math.max(0, radios.indexOf(radioOf(document.activeElement)));
    const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    let to = null;
    if (move) to = Math.min(4, Math.max(0, at + move));
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = 4;
    if (to !== null) {
      e.preventDefault();
      radios.forEach((r, i) => (r.tabIndex = i === to ? 0 : -1));
      radios[to].focus();
      paint(to + 1);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      set(at + 1);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      set(0);
    }
  });
  row.addEventListener('focusout', (e) => {
    if (!row.contains(e.relatedTarget)) {
      paint(value);
      describe();
    }
  });
  /** Shows a value from outside (Undo, a failed save), without calling onSet. */
  row.show = (v) => {
    value = v || 0;
    paint(value);
    describe();
  };
  /** Focus goes to the checked laurel, or the first. */
  row.focusIn = (opts) => radios[Math.max(0, shownLaurels(value) - 1)].focus(opts);
  return row;
}

/** The line under a rating's laurels until rated (the book page's own words, R3-90). */
export const ONLY_YOU = 'Only you see your rating.';

/** The rated line's words beside their laurels: "Loved it (only you)", as the book page's folded line says them. */
export const ratedWords = (v) => (v ? `${ratingWords(v)} (only you)` : '');

/** The rated line after Remove rating (R3-95, Juno 16:33 Nov 21): the words, then Undo in the same place. */
export const REMOVED = 'Rating removed.';

/**
 * A rating with its words (R3-95, Juno: one rating, the same everywhere): the laurels, then one 44 px line, so
 * nothing moves when the words come. Unrated it says "Only you see your rating."; rated, "Loved it (only you)" and
 * "Remove rating" in words, never an icon alone (R3-78). The laurels name the rating, so the line drops "Your rating:".
 * Remove clears the rating through `onSet(null, previous)`, as a second tap on the laurel does. Undo is on this line,
 * not a toast (Vera B on #629: a toast sat under the sheet, out of the keyboard's reach): the same button turns into
 * "Undo", so focus stays on it, and it stays until the sheet closes or the next rating (no timer, WCAG 2.2.1). Undo
 * gives the rating back through `onSet(previous, null)`. `.show(v)` shows a value from outside (a failed save).
 */
export function rateBlock(title, current, onSet, { size = 32 } = {}) {
  let value = current || 0;
  const words = h('span', { class: 'ob-rated-w', role: 'status' });
  const line = h('p', { class: 'ob-rated' }, words);
  const btn = h('button', { type: 'button', class: 'ob-rated-rm' }, 'Remove rating');
  let undo = 0; // the rating Remove took, while Undo is offered
  btn.addEventListener('click', () => {
    if (undo) {
      const back = undo;
      row.show(back);
      draw(back);
      onSet(back, null);
      return;
    }
    const before = value;
    row.show(0);
    draw(0, before);
    onSet(null, before || null);
  });
  const draw = (v, removed = 0) => {
    value = v || 0;
    undo = removed;
    if (removed) {
      words.textContent = REMOVED;
      words.append(h('span', { class: 'ob-vh' }, ' Undo available.'));
      btn.textContent = 'Undo';
      if (!line.contains(btn)) line.append(btn);
      return;
    }
    if (!value) {
      words.textContent = ONLY_YOU;
      line.replaceChildren(words);
      return;
    }
    words.textContent = ratedWords(value);
    btn.textContent = 'Remove rating';
    if (!line.contains(btn)) line.append(btn);
  };
  const row = stars(
    title,
    value,
    (next, prev) => {
      draw(next, next ? 0 : prev || 0); // a second tap that clears offers Undo too
      onSet(next, prev);
    },
    { size },
  );
  draw(value);
  const box = h('div', { class: 'ob-rate' }, row, line);
  box.show = (v) => {
    row.show(v);
    draw(v);
  };
  box.focusIn = row.focusIn;
  return box;
}
