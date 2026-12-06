// The top shelf of the Stoa shelf, v3 (SPEC-SHELF-v3 §1 and §3, slice 4): Reading now and Next up on stone, covers
// facing out, the last place lit to add a book. One shelf on desktop, two on phones. Next up is the reader's own
// order: hold and drag a cover (260 ms on touch; press and move with a mouse), or Left and Right on the keyboard.
//
//   topShelf({ reading, next, onOpen, onAdd, onMove, onMore, startedOf, coverOf, colourOf, labels }) -> Element
//
//   reading, next  the books, in order
//   onOpen    (book, el, settle) opens the site's sheet for a book; call settle() when it closes
//   onAdd     (part, el) opens the site's "Add a book" for 'reading' or 'want' (Next up)
//   onMove    (book, to) puts a Next up book at place `to` (0 is the front); the site saves it and draws again
//   onStart   (book, el) when Reading now is empty and Next up has a book: its place says "Start {short title}" and
//             one tap starts that book (R3-33). Left out, the place says "Add a book"
//   onMore    (el) when Next up has more than fit: "and {n} more" opens every Next up book in place; with `all`
//             set, "Show fewer" folds them back. The site keeps the choice and draws again with `all`
//   all       every Next up book, on as many shelves as it takes
//   startedOf (book) -> "28 Oct" or null, for "Started 28 Oct" under a book being read
//   coverOf, colourOf  as for the Read shelf
//   labels    the two headings and the caption, for a site that names them otherwise (a club's "Next book"):
//             { reading, next, started: (when) => text, start: (book) => text, none, nextNone }. Left out, Stoa’s own words
//
// Like the Read shelf, every place is arithmetic (layout.js topPlan): no book is measured. A drag reads the row's own
// box once when it starts, and nothing else.

import { topPlan, spineColour } from './layout.js';
import { el, faceEl, moving, nameOf, stillWhileScrolling } from './shelf3.js';

const HOLD_MS = 260; // touch: hold this long, still, before a cover lifts to be dragged (§3)
const STILL_PX = 8; // a touch that moves further first is a scroll, never a drag
const MOUSE_PX = 4; // a mouse press that moves this far is a drag

const touchy = (e) => e.pointerType !== 'mouse';
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function topShelf({
  reading = [],
  next = [],
  onOpen,
  onAdd = null,
  onMove = null,
  onStart = null,
  onMore = null,
  onFinish = null,
  all = false,
  startedOf = () => null,
  coverOf = () => null,
  colourOf = () => null,
  labels = {},
}) {
  const L = {
    reading: 'Reading now',
    next: 'Next up',
    started: (when) => `Started ${when}`,
    // R3-33: an empty Reading now offers the first of Next up by its short title ("Sapiens", not its subtitle).
    start: (book) => `Start ${String(book?.title || '').split(/\s*:\s/)[0].trim()}`,
    none: 'Nothing on the go.',
    nextNone: 'Books you save land here.',
    ...labels,
  };
  const root = el('div', 's3 s3-top');
  stillWhileScrolling(root);
  let width = 0;
  let drag = null; // { f, book, from, to, x0, xs, step, id }
  const made = new WeakMap(); // a cover's button -> { book, part, index }
  const hint = el('p', 's3-said');
  hint.id = `s3-move-${(topShelf.n = (topShelf.n || 0) + 1)}`;
  hint.textContent = `Left and Right arrows move it along ${L.next}.`;

  // R3-33: one ghost on the whole top shelf, a cover's size. An empty Reading now's ghost starts the first of Next up
  // when there is one (one tap), else adds a book; "Nothing on the go." goes under the plank.
  const first = () => (onStart && next.length ? next[0] : null);
  const slotEl = (it) => {
    const s = el('button', `s3-slot${it.empty ? ' s3-slot-empty' : ''}`, `margin-left:${it.gap}px;width:${it.w}px;height:${it.h}px`);
    s.type = 'button';
    const book = it.empty ? first() : null;
    if (book) {
      const go = el('span');
      go.textContent = L.start(book);
      s.append(go);
      s.addEventListener('click', () => onStart(book, s));
      return s;
    }
    if (it.empty) {
      const add = el('span');
      add.textContent = 'Add a book';
      s.append(add);
      s.setAttribute('aria-label', `Add a book to ${L.reading}`);
    } else {
      const add = el('span');
      add.textContent = 'Add a book';
      s.append(add);
      s.setAttribute('aria-label', `Add a book to ${L.next}`);
    }
    s.addEventListener('click', () => onAdd?.(it.part === 'reading' ? 'reading' : 'want', s));
    return s;
  };

  const coverOn = (it) => {
    const f = faceEl(
      { ...it, typeset: !coverOf(it.book), phone: root.classList.contains('s3-phone') },
      spineColour(it.book, colourOf(it.book)),
      coverOf(it.book),
    );
    f.classList.add(it.part === 'next' ? 's3-nx' : 's3-rn');
    f.setAttribute('aria-label', nameOf(it.book));
    // The page keeps focus on a book through a redraw by this (a move by the arrow keys, an Undo).
    f.dataset.book = it.book.id;
    made.set(f, it);
    // Only where the arrows move books: a reader who can't reorder isn't told they can (Vera B on app #448).
    if (it.part === 'next' && onMove) f.setAttribute('aria-describedby', hint.id);
    if (it.part === 'reading') {
      const when = startedOf(it.book);
      if (when) {
        const cap = el('span', 's3-cap');
        // Three across on a narrow phone (S4): the date alone fits under a small cover; "Started" stays for readers.
        if (it.w < 100) {
          cap.classList.add('s3-cap-sm');
          const said = el('span', 's3-vh');
          said.textContent = L.started(when).slice(0, -when.length);
          cap.append(said, when);
        } else cap.textContent = L.started(when);
        f.append(cap);
      }
    }
    return f;
  };

  // Finished stays one tap (SPEC-LIBRARY §11, WS-57): a round ✓ on a Reading now cover's bottom right, as on today's
  // shelf. It is the cover's neighbour, not inside it (a button holds no button), placed on the cover by arithmetic.
  const doneEl = (it) => {
    // A small cover (three across on a phone, S4) keeps its type clear: a smaller ✓ stands under it, on the line of
    // its date, which moves to the left (Vera).
    const sm = it.w < 100;
    const b = sm
      ? el('button', 's3-done s3-done-sm', `left:${it.x + it.w - 22}px;bottom:-56px`)
      : el('button', 's3-done', `left:${it.x + it.w - 38}px`);
    b.type = 'button';
    b.setAttribute('aria-label', `Mark ${it.book.title} as finished`);
    const c = el('span', 's3-done-c');
    c.setAttribute('aria-hidden', 'true');
    c.textContent = '✓';
    b.append(c);
    b.addEventListener('click', () => onFinish(it.book, b));
    return b;
  };

  const draw = () => {
    const p = topPlan({ reading, next, width, all });
    const hidden = all ? topPlan({ reading, next, width }).more : p.more;
    const { d } = p;
    root.classList.toggle('s3-phone', d.phone);
    root.style.setProperty('--rh', `${d.H}px`);
    const bs = 1500 / (1500 + (d.phone ? 100 : 150) + 6);
    root.style.setProperty('--bs', bs.toFixed(4));
    root.style.setProperty('--fy', (-0.6 + 1.6 * bs).toFixed(4));
    root.style.setProperty('--fx', `${(((1 - bs) / 2) * 100).toFixed(3)}%`);
    // The last shelf Next up stands on: the tip goes under it, once (Juno, #420).
    const lastNext = p.shelves.map((x) => x.part).lastIndexOf(p.shelves.some((x) => x.part === 'next') ? 'next' : 'both');
    const bays = p.shelves.map((shelf, i) => {
      const bay = el('div', 's3-bay s3-tb', `--rh:${shelf.h}px`);
      const heads = el('div', 's3-heads');
      for (const [j, [part, x]] of Object.entries(shelf.heads).entries()) {
        // A shelf's first heading stands on the page's gutter, as Read's and Didn't finish's do (Juno, SH-1); a second
        // one on the same shelf (Next up beside Reading now) stays over its own books.
        const h2 = el('h2', 's3-h', `left:${j === 0 ? 0 : x}px`);
        h2.textContent = part === 'reading' ? L.reading : L.next;
        heads.append(h2);
        if (part === 'next' && hidden > 0 && onMore) {
          const m = el('button', 's3-more-l');
          m.type = 'button';
          m.textContent = all ? 'Show fewer' : `and ${hidden.toLocaleString('en')} more`;
          m.setAttribute('aria-expanded', String(all));
          m.addEventListener('click', () => onMore(m));
          h2.append(' ', m);
        }
      }
      const scene = el('div', 's3-scene');
      const row = el('div', 's3-row');
      let none = null;
      let none2 = null;
      for (const it of shelf.items) {
        if (it.kind === 'face') {
          const f = coverOn(it);
          row.append(f);
          if (it.part === 'reading' && onFinish) {
            f.classList.add('s3-fin');
            row.append(doneEl(it));
          }
        } else if (it.kind === 'slot') {
          // R3-64 (Juno): one ghost per top shelf. An empty Reading now's ghost wins ("Start …" or "Add a book");
          // Next up keeps its own "Add a book" only while Reading now has a book and Next up has none.
          const ghost = it.empty ? onAdd || first() : onAdd && reading.length > 0 && next.length === 0;
          if (ghost) row.append(slotEl(it));
          // An empty Next up with no ghost of its own still says what it is for (Juno), as "Nothing on the go." does.
          if (onAdd && !it.empty && !ghost && next.length === 0) {
            const idle = el('p', 's3-idle', `left:${it.x}px`);
            idle.textContent = L.nextNone;
            (none2 ||= []).push(idle);
          }
          if (it.empty) {
            // On the line of the tip and "Started {date}", under the plank where Reading now would stand.
            none = el('p', 's3-idle', `left:${it.x}px`);
            none.textContent = L.none;
          }
        } else row.append(el('span', 's3-div', `margin-left:${it.gap}px;width:${it.w}px;height:${it.h}px`));
      }
      const lip = el('div', 's3-lip');
      lip.append(el('span'));
      scene.append(row, lip, ...(none ? [none] : []), ...(none2 || []));
      bay.append(heads, scene);
      // How to move Next up, said once under its last shelf when there is something to move (M1: the cue is seen).
      if (i === lastNext && next.length > 1 && onMove) {
        const tip = el('p', 's3-tip', `margin-left:${shelf.items.find((x) => x.part === 'next')?.x ?? d.pad}px`);
        tip.textContent = coarse() ? 'Press and hold a book, then drag to reorder.' : 'Drag a book to reorder.';
        bay.append(tip);
      }
      return bay;
    });
    root.replaceChildren(...(onMove ? [hint] : []), ...bays);
  };

  // ---- Open a book: its sheet, as on Read; never after a drag ---------------------------------------------------
  let dragged = false;
  root.addEventListener('click', (e) => {
    const f = e.target.closest('.s3-fo');
    if (!f || !root.contains(f)) return;
    if (dragged) {
      dragged = false;
      return;
    }
    const it = made.get(f);
    if (!it || !onOpen) return;
    moving(f);
    f.classList.add('s3-sel');
    onOpen(it.book, f, () => {
      moving(f);
      f.classList.remove('s3-sel');
    });
  });

  // ---- Keyboard: Left and Right move a Next up book (§3); every cover is its own tab stop ------------------------
  root.addEventListener('keydown', (e) => {
    const f = e.target.closest?.('.s3-nx');
    const it = f && made.get(f);
    if (!it || !onMove) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    const to = it.index + step;
    if (to < 0 || to >= next.length) return;
    e.preventDefault();
    onMove(it.book, to);
  });

  // ---- Drag along Next up ----------------------------------------------------------------------------------------
  // The covers either side make room as the lifted one passes their middle; nothing in the page is measured but the
  // row, once, when the drag starts. A drop where it began is no move, and says nothing.
  const covers = (row) => [...row.querySelectorAll('.s3-nx')];
  const begin = (f, e) => {
    const it = made.get(f);
    const row = f.parentNode;
    const list = covers(row);
    if (list.length < 2) return;
    const step = list[1] ? made.get(list[1]).x - made.get(list[0]).x : it.w + 20;
    drag = { f, it, list, from: it.index, to: it.index, x0: e.clientX, step, id: e.pointerId };
    dragged = true;
    f.classList.add('s3-drag');
    row.classList.add('s3-dragging');
    try {
      f.setPointerCapture(e.pointerId);
    } catch {}
  };
  const follow = (e) => {
    const { f, list, from, step } = drag;
    const dx = e.clientX - drag.x0;
    // Along this shelf's own covers only: a cover is dragged within its row (the keys move it anywhere).
    const lo = made.get(list[0]).index;
    const hi = made.get(list[list.length - 1]).index;
    const to = Math.max(lo, Math.min(hi, from + Math.round(dx / step)));
    f.style.setProperty('--dx', `${Math.round(dx)}px`);
    if (to === drag.to) return;
    drag.to = to;
    for (const c of list) {
      if (c === f) continue;
      const i = made.get(c).index;
      const shift = from < to && i > from && i <= to ? -step : from > to && i >= to && i < from ? step : 0;
      c.style.setProperty('--dx', `${shift}px`);
    }
  };
  const finish = () => {
    if (!drag) return;
    const { f, it, list, from, to } = drag;
    drag = null;
    f.classList.remove('s3-drag');
    f.parentNode?.classList.remove('s3-dragging');
    for (const c of list) c.style.removeProperty('--dx');
    if (to !== from) onMove?.(it.book, to);
    else dragged = false; // a hold with no movement is a tap (§8a)
  };

  let press = null; // { f, x, y, timer, id, type }
  root.addEventListener('pointerdown', (e) => {
    const f = e.target.closest('.s3-nx');
    if (!f || !onMove || e.button) return;
    dragged = false;
    press = { f, x: e.clientX, y: e.clientY, id: e.pointerId, touch: touchy(e), timer: null };
    if (press.touch)
      press.timer = setTimeout(() => {
        if (press?.f === f) {
          begin(f, { clientX: press.x, pointerId: press.id });
          press = null;
        }
      }, HOLD_MS);
  });
  root.addEventListener('pointermove', (e) => {
    if (drag && e.pointerId === drag.id) {
      e.preventDefault();
      return follow(e);
    }
    if (!press || e.pointerId !== press.id) return;
    const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
    if (press.touch) {
      if (far > STILL_PX) {
        clearTimeout(press.timer);
        press = null; // the reader is scrolling
      }
    } else if (far > MOUSE_PX) {
      const p = press;
      press = null;
      begin(p.f, { clientX: p.x, pointerId: p.id });
      if (drag) follow(e);
    }
  });
  const up = (e) => {
    if (press && e.pointerId === press.id) {
      clearTimeout(press.timer);
      press = null;
    }
    if (drag && e.pointerId === drag.id) finish();
  };
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  // While a cover is held the page must not scroll under it; a touch that has not lifted a cover scrolls as ever.
  root.addEventListener('touchmove', (e) => drag && e.cancelable && e.preventDefault(), { passive: false });
  root.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.s3-nx')) e.preventDefault(); // a long hold lifts the book, not the browser's menu
  });
  root.addEventListener('dragstart', (e) => e.preventDefault());

  root.drawTo = () => {
    if (!width && root.isConnected) {
      const w = Math.round(root.getBoundingClientRect().width);
      if (w) {
        width = w;
        draw();
      }
    }
  };
  if (typeof ResizeObserver === 'function') {
    // The redraw waits for the next frame: drawn inside the observer, it changes the size being observed and WebKit
    // logs "ResizeObserver loop completed with undelivered notifications" (Vera B, #437). One redraw a frame.
    let frame = 0;
    new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!w || w === width || drag) return;
        width = w;
        draw();
      });
    }).observe(root);
  }
  return root;
}
