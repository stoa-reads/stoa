// "I've read it" on stoareads.com (WS-36, Juno's SPEC-ALREADY-READ.md), with an optional private rating.
//
// Every "I've read it" is a plain link to the app's /finished/<id>, which signs the visitor in and asks for one
// tap there. Signed in here, the tap marks the book read in place: the link turns to "Read" at once, Save for
// that book hides, and an inline prompt asks "How was it?" with five laurels and their words (SPEC-STOA-GRADE,
// 18:30 Nov 15: laurels replace stars, whole steps only), Skip, and Undo for 5 seconds. A rating is the member's alone: only their own /api/me/books carries it, and the app sends that
// no-store. Nothing here runs on page load except showing "Read" for books already read: the prompt opens only
// after the reader's own tap. No libraries; no inline styles (the site's CSP has style-src 'self').

import { laurelSvg, laurelName, laurelGlyphs, ratingWords, shownLaurels, yourRating } from './onboarding/stars.js';

const ONLY_YOU = 'Only you see your rating.';
const UNDO_MS = 5000;
/** How long "Your rating: Liked it (only you)" with Change and Undo stays before the prompt folds (Vera R2). */
const SAVED_MS = 4000;
const CHECK = 'M4 12.5l5 5L20 6.5';
// In one-site mode the links are the same paths on this site (the page's meta empties the app's address), so both forms.
const FINISHED = 'a[href*="stoareads.app/finished/"], a[href^="/finished/"]';

/** "Really liked it" for rating_halves 8 (an old 7, three and a half stars, shows the next whole laurel). */
export const ratingName = (halves) => ratingWords(halves / 2);
/** The row once read: "Read" or "Your rating: Really liked it (only you)" (§7.7, laurels 18:30 Nov 15). */
// "(only you)" holds together, so a narrow line never ends on "(only"; the rating's own words
// still wrap, as a 140 px Home card needs (Vera B on #653: "Really liked it (only you)" ran 40 px over the next card).
export const readLine = (rating) => (rating ? yourRating(rating).replace(' (only you)', ' (only\u00A0you)') : 'Read');

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
};
const svg = (d, cls) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
};
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Five laurels as one radiogroup named "Rate it" (SPEC-STOA-GRADE, 18:30 Nov 15). A tap gives the whole laurel under
 * it, in a 44 px slot, and saves at once; a mouse previews the laurel under it. With the keyboard the arrows move from
 * laurel to laurel and Enter or Space saves. Values are in halves, as the API keeps them: 2, 4 ... 10.
 */
export function stars(current, onPick) {
  const shown = () => shownLaurels(value / 2);
  let value = current || 0;
  const radios = [1, 2, 3, 4, 5].map((n) =>
    el('span', { class: 'ri-star', role: 'radio', 'aria-checked': 'false', 'aria-label': laurelName(n), tabindex: '-1', 'data-n': String(n) }, laurelSvg('ri-laurel')),
  );
  const group = el('div', { class: 'ri-stars', role: 'radiogroup', 'aria-label': 'Rate it', 'aria-description': 'Only you see your rating' }, radios);
  const paint = (n) => radios.forEach((r, i) => r.classList.toggle('on', i < n));
  const describe = () => {
    const n = shown();
    radios.forEach((r, i) => {
      r.setAttribute('aria-checked', String(i + 1 === n));
      r.tabIndex = i === Math.max(0, n - 1) ? 0 : -1;
    });
  };
  paint(shown());
  describe();
  const pick = (n, keyboard) => {
    value = n * 2;
    paint(n);
    describe();
    onPick(value, keyboard);
  };
  const radioOf = (t) => t?.closest?.('[role="radio"]');
  group.addEventListener('click', (e) => {
    const r = radioOf(e.target);
    if (r) pick(Number(r.dataset.n), e.detail === 0);
  });
  group.addEventListener('pointermove', (e) => {
    const r = e.pointerType === 'mouse' && radioOf(e.target);
    if (r) paint(Number(r.dataset.n)); // hover preview (Vera R6)
  });
  group.addEventListener('pointerleave', () => paint(shown()));
  group.addEventListener('keydown', (e) => {
    const at = Math.max(0, radios.indexOf(radioOf(document.activeElement)));
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    const to = step ? Math.min(4, Math.max(0, at + step)) : e.key === 'Home' ? 0 : e.key === 'End' ? 4 : null;
    if (to !== null) {
      e.preventDefault();
      radios.forEach((r, i) => (r.tabIndex = i === to ? 0 : -1));
      radios[to].focus();
      paint(to + 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(at + 1, true);
    }
  });
  group.addEventListener('focusout', (e) => {
    if (!group.contains(e.relatedTarget)) {
      paint(shown());
      describe();
    }
  });
  group.focusIn = (opts) => radios[Math.max(0, shown() - 1)].focus(opts);
  return group;
}

/**
 * Wires every "I've read it" link on the page. `myBooks()` is the member's own list (one shared read of
 * /api/me/books), `bookFor(id)` the book's title, authors and year from app-books.json.
 */
export function initReadIt({ signedIn, myBooks, bookFor, bookKey, signOutHere }) {
  const send = async (method, path, body) => {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) signOutHere();
    if (!res.ok) throw new Error(String(res.status));
    return res.status === 204 ? {} : res.json();
  };
  const idOf = (a) => new URL(a.href).pathname.split('/')[2];
  // Save for the same book, wherever it sits on the page: hidden while the book is read.
  const saves = (id) => [...document.querySelectorAll(`a[href*="stoareads.app/save/${CSS.escape(id)}?"], a[href^="/save/${CSS.escape(id)}?"]`)];
  const hideSave = (id, hide) => saves(id).forEach((a) => (a.hidden = hide));

  /** One control: the link stays in the page, hidden, so a reload or Undo has it back. */
  // A card's prompt folding away would shrink its rail (128 px on a phone) and, at the foot of a page, drop everything
  // under the reader's finger (Vera B on #647). The rail keeps the height it had while the prompt was open, and lets it
  // go once it is wholly below the screen, where nothing the reader sees moves. My Shelf's For you draws a new row.
  const holdRail = (wrap) => {
    const rail = wrap.closest?.('.rail');
    if (!rail || rail.hasAttribute('data-ri-hold')) return;
    rail.style.setProperty('--ri-hold', `${rail.getBoundingClientRect().height}px`);
    rail.setAttribute('data-ri-hold', '');
    if (typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting || !e.rootBounds || e.boundingClientRect.top < e.rootBounds.bottom) return;
      io.disconnect();
      rail.style.removeProperty('--ri-hold');
      rail.removeAttribute('data-ri-hold');
    });
    io.observe(rail);
  };
  const control = (link, entry, book) => {
    const id = idOf(link);
    const wrap = el('span', { class: 'ri-wrap' });
    link.after(wrap);
    // "Rate it" only on the book page (spec §2.4): its link carries data-rate.
    const rateLink = link.hasAttribute('data-rate');
    let closePrompt = () => {};
    let ready = Promise.resolve();
    const fail = () => {
      wrap.querySelector('.ri-error')?.remove();
      wrap.append(el('span', { class: 'ri-error', role: 'alert' }, 'That didn’t save. Check your connection and try again.'));
    };
    const idle = () => {
      closePrompt();
      wrap.replaceChildren();
      link.hidden = false;
      hideSave(id, false);
      link.focus();
    };
    const row = ({ focus = false, prompting = false } = {}) => {
      const r = entry?.rating || null;
      // R3-86: before Save and the link hide, the room they took on their line (Save's left edge to the link's right),
      // so the book page's read row keeps it and Buy stays put (gallery.css uses it from 600 px).
      if (!wrap.hasAttribute('data-ri-w') && !link.hidden && link.getClientRects().length) {
        const from = saves(id).find((a) => !a.hidden && a.getClientRects().length && a.parentElement === link.parentElement) || link;
        const w = link.getBoundingClientRect().right - from.getBoundingClientRect().left;
        if (w > 0) {
          wrap.style.setProperty('--ri-w', `${Math.ceil(w)}px`);
          wrap.setAttribute('data-ri-w', '');
        }
      }
      link.hidden = true;
      hideSave(id, true);
      // R3-86 (Juno): on the book page a rating folds to one line in the read row's room on Buy's line: the dot, five
      // 18 px laurels (named "Your rating: Loved it"), "Loved it (only you)" and Change. "Your rating:" goes, as the
      // laurels say it. Undo is for right after a tap, so it isn't here.
      if (r && rateLink && !prompting) {
        const said = el('span', { class: 'ri-done ri-rated' }, svg(CHECK, 'ri-check filled'), laurelGlyphs(r, { cls: 'ob-glyphs ri-glyphs' }), el('span', { class: 'ri-words' }, `${ratingWords(r)} (only you)`));
        const change = el('button', { type: 'button', class: 'ri-link ri-change', 'aria-label': 'Change your rating', onclick: () => prompt() }, 'Change');
        wrap.replaceChildren(said, change);
        // Wider than the room Save and the link had: the words go under the laurels in the same 44 px box (Juno), so
        // Buy doesn't move. Read in the same frame as the swap, before it paints.
        const room = parseFloat(getComputedStyle(wrap).getPropertyValue('--ri-w'));
        // On a narrow phone the words can wrap under the laurels on their own: then it is the same stacked box.
        const [glyphs, words] = [said.querySelector('.ri-glyphs'), said.querySelector('.ri-words')];
        const wrapped = words.getBoundingClientRect().top >= glyphs.getBoundingClientRect().bottom - 1;
        if (wrapped || (room && matchMedia('(min-width: 600px)').matches && wrap.getBoundingClientRect().width > room + 0.5)) said.classList.add('ri-stack');
        if (focus) change.focus();
        return;
      }
      // On a card (on an iPhone, three green lines beside a mid-block check looked wrong) the rating folds
      // to one line on the first action row: the filled check and the rating's words, "Loved it". "Your rating:" and
      // "(only you)" leave the card's face; the button's name and its title still say both.
      const card = Boolean(wrap.closest('.card'));
      const line = r
        ? el(
            'button',
            {
              type: 'button',
              class: card ? 'ri-done ri-reopen ri-card' : 'ri-done ri-reopen',
              'aria-label': `Read. Your rating: ${ratingWords(r)}, only you see it. Change your rating`,
              title: card ? `Your rating: ${ratingWords(r)}. Only you see it.` : null,
              onclick: () => prompt(),
            },
            svg(CHECK, 'ri-check filled'),
            card ? el('span', { class: 'ri-words' }, ratingWords(r)) : readLine(r),
          )
        : el('span', { class: 'ri-done', tabindex: '-1' }, svg(CHECK, 'ri-check filled'), 'Read');
      const parts = [line];
      if (!r && rateLink && !prompting) parts.push(el('button', { type: 'button', class: 'ri-rate', onclick: () => prompt() }, 'Rate it'));
      wrap.replaceChildren(...parts);
      if (focus) line.focus();
    };
    const save = async (fields) => {
      await ready;
      const { book: next } = await send('PATCH', `/api/me/books/${encodeURIComponent(entry.id)}`, fields);
      entry = next;
    };
    const prompt = ({ undo = null } = {}) => {
      closePrompt();
      const box = el('div', { class: 'ri-prompt' });
      let timer = null;
      let shut = null;
      let undoGone = false;
      const outside = (e) => {
        if (!wrap.contains(e.target)) close();
      };
      // Escape closes the prompt and puts focus back on the row (Vera R7).
      const escape = (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        close({ focus: true });
      };
      const close = (opts) => {
        document.removeEventListener('pointerdown', outside, true);
        clearTimeout(timer);
        clearTimeout(shut);
        document.removeEventListener('keydown', escape);
        closePrompt = () => {};
        holdRail(wrap);
        row(opts);
      };
      let r = entry?.rating || null;
      const tools = el('p', { class: 'ri-tools' });
      // The tools line holds actions only (R3-90, Juno): the rating's words are in the row line above, once.
      // "Remove rating" once rated, else Skip (and Undo for 5 seconds), §7.7; never an icon alone (R3-78).
      const baseTools = () => [
        r
          ? [
              el(
                'button',
                {
                  type: 'button',
                  class: 'ri-link ri-remove',
                  // Folds on the tap, never on the write (R3-88): a failed write brings the prompt back with the error.
                  onclick: async () => {
                    const was = entry;
                    entry = { ...entry, rating: null };
                    close({ focus: true });
                    try {
                      await save({ rating: null });
                    } catch {
                      entry = was;
                      prompt();
                      fail();
                    }
                  },
                },
                'Remove rating',
              ),
            ]
          : el('button', { type: 'button', class: 'ri-link', onclick: () => close({ focus: true }) }, 'Skip'),
        undo && !undoGone ? el('button', { type: 'button', class: 'ri-link ri-undo', onclick: undo }, 'Undo') : null,
      ];
      // A laurel tap shows what was saved, with Undo, before the prompt folds away (Vera R2): the stars stay put, so
      // nothing moves under the finger, and "Saving…" shows while the write is out (R9).
      // Undo after several taps goes back to the rating from before the first of them (Vera, #342 low).
      let undoTo;
      const pick = async (halves, keyboard) => {
        const before = entry.rating;
        if (undoTo === undefined) undoTo = before ?? null;
        clearTimeout(shut);
        entry = { ...entry, rating: halves / 2 };
        tools.replaceChildren(el('span', { class: 'ri-your' }, 'Saving…'));
        try {
          await save({ rating: halves / 2 });
        } catch {
          entry = { ...entry, rating: before };
          tools.replaceChildren(...baseTools().flat().filter(Boolean));
          fail();
          return;
        }
        // "Saved" belongs to Want to read only (R3-78): a rating says "Your rating: … (only you)", with Change and
        // Undo, and the separate "Only you see your rating." line goes, since the line already says it (Juno).
        r = halves / 2;
        box.querySelector('.ri-private')?.remove();
        // The row line above now carries the words (R3-90); the tools line keeps them for a screen reader only.
        const had = document.activeElement;
        row({ prompting: true });
        wrap.append(box);
        if (had && box.contains(had)) had.focus({ preventScroll: true }); // the laurel keeps focus through the redraw
        tools.replaceChildren(
          el('span', { class: 'ri-your vh', role: 'status' }, yourRating(r)),
          el(
            'button',
            {
              type: 'button',
              class: 'ri-link ri-change',
              onclick: () => {
                // Change keeps the prompt open: the laurels stay live, and focus goes to the one now chosen.
                clearTimeout(shut);
                tools.replaceChildren(...baseTools().flat().filter(Boolean));
                (box.querySelector('[role="radio"][aria-checked="true"]') || box.querySelector('[role="radio"]'))?.focus();
              },
            },
            'Change',
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'ri-link ri-undo',
              'data-saved': true,
              // Undo folds the prompt on the tap (R3-88, Vera B VB-43): waiting for the write moved the page 500 ms
              // after the finger, which counts as a layout shift. A failed write restores the rating and the error line.
              onclick: async () => {
                clearTimeout(shut);
                const was = entry;
                entry = { ...entry, rating: undoTo };
                close({ focus: true });
                try {
                  await save({ rating: undoTo });
                } catch {
                  entry = was;
                  prompt();
                  fail();
                }
              },
            },
            'Undo',
          ),
        );
        // Focus inside the prompt when it folds goes to the row, never to the page (Vera, #342 low).
        shut = setTimeout(() => close({ focus: keyboard || box.contains(document.activeElement) }), SAVED_MS);
      };
      tools.replaceChildren(...baseTools().flat().filter(Boolean));
      // The open prompt carries "Only you see your rating."; once rated, the line itself says "(only you)".
      // A rated prompt has no Only-you line; null must never reach append, which would print it (R3-88).
      box.append(...[stars(r ? r * 2 : 0, pick), tools, r ? null : el('p', { class: 'ri-private' }, ONLY_YOU)].filter(Boolean));
      if (undo)
        timer = setTimeout(() => {
          undoGone = true;
          tools.querySelector('.ri-undo:not([data-saved])')?.remove();
        }, UNDO_MS);
      row({ prompting: true });
      wrap.append(box);
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', escape);
      closePrompt = () => close();
    };
    const markRead = async (fromKeys = false) => {
      const before = entry;
      entry = {
        ...(entry || {}),
        shelf: 'read',
        rating: entry?.rating ?? null,
      };
      let undone = false;
      // Undo puts the link back on the tap (R3-88); the write follows. If it fails, the row comes back as read with
      // the error line.
      const undo = async () => {
        undone = true;
        idle();
        let saved = null;
        try {
          await ready;
          saved = entry;
        } catch {
          return; // the read never saved: nothing to undo
        }
        try {
          if (before) await send('PATCH', `/api/me/books/${encodeURIComponent(before.id)}`, { shelf: before.shelf });
          else if (saved?.id) await send('DELETE', `/api/me/books/${encodeURIComponent(saved.id)}`);
          entry = before;
        } catch {
          entry = saved;
          row();
          fail();
        }
      };
      prompt({ undo });
      // Focus moves to the laurels only when the link was pressed from the keyboard; a touch leaves no ring (§7.7).
      if (fromKeys) wrap.querySelector('.ri-stars')?.focusIn?.({ focusVisible: true });
      let done;
      ready = new Promise((resolve, reject) => (done = { resolve, reject }));
      ready.catch(() => {});
      try {
        let saved;
        if (before)
          saved = (await send('PATCH', `/api/me/books/${encodeURIComponent(before.id)}`, { shelf: 'read', finishedOn: todayLocal() })).book;
        else {
          const res = await send('POST', '/api/me/books', {
            ...book,
            shelf: 'read',
            finishedOn: todayLocal(),
          });
          saved = res.book;
          // On the list after all (another tab): move it, don't add it twice.
          if (res.existing && saved.shelf !== 'read')
            saved = (await send('PATCH', `/api/me/books/${encodeURIComponent(saved.id)}`, { shelf: 'read', finishedOn: todayLocal() }))
              .book;
        }
        entry = saved;
        done.resolve();
        if (undone) return;
        // My Shelf's For you cards (R3-34): once the rating is done with, the shelf loads again and the book is in Read.
        document.dispatchEvent(new CustomEvent('stoa:shelf-changed', { detail: { kind: 'read' } }));
      } catch {
        done.reject(new Error('save'));
        entry = before;
        if (undone) return; // already undone on the tap
        idle();
        fail();
      }
    };
    if (entry?.shelf === 'read') row();
    return markRead;
  };

  const wired = new WeakMap();
  const wire = async () => {
    if (!signedIn()) return;
    const links = [...document.querySelectorAll(FINISHED)].filter((a) => !wired.has(a));
    if (!links.length) return;
    const books = await myBooks();
    const byKey = new Map(books.map((b) => [bookKey(b), b]));
    for (const a of links) {
      const book = await bookFor(idOf(a));
      if (!book || wired.has(a)) continue;
      wired.set(a, control(a, byKey.get(bookKey(book)) || null, book));
    }
  };
  wire().catch(() => {});
  document.addEventListener('stoa:rows', () => wire().catch(() => {}));
  addEventListener('click', (e) => {
    const a = e.target.closest?.(FINISHED);
    if (!a || !signedIn() || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    const markRead = wired.get(a);
    // Not wired yet (the list is still loading, or the book isn't one the app lists): the link goes to the app.
    if (!markRead) return;
    e.preventDefault();
    // A click from Enter or Space has no pointer position (detail 0).
    markRead(e.detail === 0);
  });
}
