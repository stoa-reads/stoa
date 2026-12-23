// "I've read it", with an optional private rating (WS-36, Juno's SPEC-ALREADY-READ.md). One component for every
// surface: book pages, rows, rails, Society picks and My books, and next sprint's "Mark a few books you've read"
// survey (A9), so nothing here knows which page it is on. It uses the existing shelf 'read' and rating_halves.
//
// After your own tap only, never on load: the button turns to "Read" at once, and an inline prompt asks "How was
// it?" with five half-star stars, Skip, and Undo for 5 seconds. A rating is yours alone: the server never shows it
// to anyone else (src/reading.js), and every answer that carries it is no-store.

import { h, api, plainError } from './ui.js';
import { keyOf } from './discover.js';
import { laurelGlyphs, ratingWords } from './onboarding/stars.js';
import { laurelRate } from './laurel-rate.js';

export const READ_IT = 'I’ve read it';
export const READ = 'Read';
export const ASK = 'How was it?';
export const ONLY_YOU = 'Only you see your rating.';
const UNDO_MS = 5000;
/** How long "Saved: Liked it" and its Undo stay before the prompt folds (Vera R2). */
const SAVED_MS = 4000;

/** The row once read: "Read", or "Read," with your five laurels, then "(only you)". "Read," and the laurels never part,
 *  nor "(only you)", so a narrow slot (a 150 px Society card at 320) breaks only between them: two lines at most, flush
 *  left (the owner's P1 on .com's rated rows, site #653). The laurels are fixed-size SVGs, so the line is its full width
 *  from the first paint. A member's rating is laurels everywhere, never a star glyph; where it must be plain text it is
 *  its words, "Saved: Loved it" (R3-99). */
export const readLine = (rating) =>
  rating
    ? h(
        'span',
        { class: 'read-it-line' },
        h('span', { class: 'read-it-rated' }, `${READ},\u00A0`, laurelGlyphs(rating, { cls: 'ob-glyphs read-it-laurels' })),
        ' ',
        h('span', { class: 'read-it-rated' }, '(only\u00A0you)'),
      )
    : READ;

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const CHECK = 'M4 12.5l5 5L20 6.5';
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

/**
 * The control for one book. `mine` is the reader's shelf index (discover.js yourShelfIndex), kept up to date here.
 * `onRead(isRead)` lets the card hide Save while the book is read. `rateLink` shows a muted "Rate it" on a read
 * book with no rating (book pages and My books only). `onSettle()` runs once the prompt closes, so a list can move
 * the book to Read without pulling the prompt out from under the reader. `handOff(book)`, when given, runs instead of
 * marking it read (a signed-out reader, sent on to sign in).
 */
export function readIt(
  book,
  mine,
  {
    onRead = () => {},
    onSettle = () => {},
    onFail = null,
    rateLink = false,
    compact = false,
    handOff = null,
    icon = false,
    card = false,
  } = {},
) {
  // PA8: in a list row the words sit in a span, so a phone can show the check alone (the words stay for screen readers).
  const words = (text) => (icon ? h('span', { class: 'act-label' }, text) : text);
  const wrap = h('div', { class: 'read-it' });
  const key = keyOf(book);
  let entry = mine.get(key) || null;
  let closePrompt = () => {};
  // The add or move behind an optimistic "Read": a rating or Undo waits for it.
  let ready = Promise.resolve();

  const fail = (err, what) => {
    wrap.querySelector('.error')?.remove();
    wrap.append(h('p', { class: 'error', role: 'alert' }, plainError(err, what)));
  };

  const idle = () => {
    closePrompt();
    const button = h(
      'button',
      { type: 'button', class: 'read-it-button', 'aria-label': `${READ_IT}: ${book.title}`, onclick: () => markRead(button) },
      svg(CHECK, 'read-it-check'),
      words(READ_IT),
    );
    wrap.replaceChildren(button);
    return button;
  };

  const rated = () => entry?.rating || null;

  const row = ({ focus = false, prompting = false, quiet = false } = {}) => {
    const r = rated();
    // In a list of books you've read (My books), the row is just your stars, in ink, or "Rate it".
    if (compact) {
      const parts = r
        ? [
            h(
              'button',
              {
                type: 'button',
                class: 'plain read-it-reopen read-it-mine',
                'aria-label': `Your rating: ${ratingWords(r)}, only you see it. Change your rating`,
                onclick: () => prompt(),
              },
              laurelGlyphs(r, { cls: 'ob-glyphs read-it-laurels' }),
            ),
          ]
        : prompting
          ? []
          : [h('button', { type: 'button', class: 'link-button read-it-rate', onclick: () => prompt() }, 'Rate it')];
      wrap.replaceChildren(...parts);
      if (focus) parts[0]?.focus({ focusVisible: !quiet });
      return;
    }
    // On a narrow cover card the rated state is one line, the check and the rating's words ("Loved it"), level with
    // the unrated cards beside it (the owner's iPhone, 23:13Z Nov 23; site #708). The full wording stays in the name and title.
    const line = r
      ? h(
          'button',
          {
            type: 'button',
            class: card ? 'read-it-done read-it-reopen read-it-card' : 'read-it-done read-it-reopen',
            'aria-label': `Read. Your rating: ${ratingWords(r)}, only you see it. Change your rating`,
            ...(card ? { title: `Your rating: ${ratingWords(r)}. Only you see it.` } : {}),
            onclick: () => prompt(),
          },
          svg(CHECK, 'read-it-check filled'),
          card ? h('span', { class: 'read-it-words' }, ratingWords(r)) : words(readLine(r)),
        )
      : h('span', { class: 'read-it-done', tabindex: '-1' }, svg(CHECK, 'read-it-check filled'), words(READ));
    const parts = [line];
    if (!r && rateLink && !prompting)
      parts.push(h('button', { type: 'button', class: 'link-button read-it-rate', onclick: () => prompt() }, 'Rate it'));
    wrap.replaceChildren(...parts);
    if (focus) line.focus({ focusVisible: !quiet });
  };

  const save = async (fields) => {
    await ready;
    const { book: next } = await api('PATCH', `/api/me/books/${entry.id}`, fields);
    entry = next;
    mine.set(key, next);
  };

  const prompt = ({ undo = null } = {}) => {
    closePrompt();
    const box = h('div', { class: 'read-it-prompt' });
    let shut = null;
    const close = (opts) => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
      clearTimeout(timer);
      clearTimeout(shut);
      closePrompt = () => {};
      row(opts);
      onSettle();
    };
    const outside = (e) => {
      if (!wrap.contains(e.target)) close();
    };
    // Escape closes the prompt and puts focus back on the row (Vera R7).
    const escape = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close({ focus: true });
    };
    const tools = h('p', { class: 'read-it-tools' });
    const baseTools = () => [
      h('button', { type: 'button', class: 'link-button', onclick: () => close({ focus: true }) }, 'Skip'),
      undo && !box.dataset.undoGone
        ? h('button', { type: 'button', class: 'link-button read-it-undo', onclick: undo }, 'Undo')
        : null,
      rated()
        ? h(
            'button',
            {
              type: 'button',
              class: 'link-button',
              onclick: async () => {
                try {
                  await save({ rating: null });
                  close({ focus: true });
                } catch (err) {
                  fail(err, 'save');
                }
              },
            },
            'Remove rating',
          )
        : null,
    ];
    // A star tap shows what was saved, with Undo, before the prompt folds (Vera R2): the stars stay put, so nothing
    // moves under the finger, and "Saving…" shows while the write is out (R9). Focus stays in the prompt (R8).
    // Undo after several taps goes back to the rating from before the first of them (Vera, low).
    let undoTo;
    const pick = async (value, { keyboard }) => {
      const before = entry.rating;
      if (undoTo === undefined) undoTo = before ?? null;
      clearTimeout(shut);
      entry = { ...entry, rating: value };
      tools.replaceChildren(h('span', { class: 'read-it-saved' }, 'Saving…'));
      try {
        await save({ rating: value });
      } catch (err) {
        entry = { ...entry, rating: before };
        tools.replaceChildren(...baseTools().filter(Boolean));
        fail(err, 'save');
        return;
      }
      tools.replaceChildren(
        h('span', { class: 'read-it-saved', role: 'status' }, value ? `Saved: ${ratingWords(value)}` : 'Rating removed.'),
        h(
          'button',
          {
            type: 'button',
            class: 'link-button read-it-undo',
            'data-saved': '',
            onclick: async () => {
              clearTimeout(shut);
              try {
                await save({ rating: undoTo });
                close({ focus: true });
              } catch (err) {
                fail(err, 'save');
              }
            },
          },
          'Undo',
        ),
      );
      // On a phone the status and Undo can sit under the fixed tab bar: bring them clear of it (html's
      // scroll-padding-bottom leaves the bar's height, F2-2; Vera A on #655).
      tools.scrollIntoView?.({ block: 'nearest' });
      shut = setTimeout(() => close({ focus: true, quiet: !keyboard }), SAVED_MS);
    };
    tools.replaceChildren(...baseTools().filter(Boolean));
    const picker = laurelRate(book.title, rated() || 0, pick);
    box.focusIn = (o) => picker.row.focusIn(o);
    box.append(
      h('p', { class: 'read-it-ask' }, ASK),
      picker.el,
      tools,
      h('p', { class: 'muted small read-it-private' }, ONLY_YOU),
    );
    const timer = undo
      ? setTimeout(() => {
          box.dataset.undoGone = '1';
          tools.querySelector('.read-it-undo:not([data-saved])')?.remove();
        }, UNDO_MS)
      : null;
    row({ prompting: true });
    wrap.append(box);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    closePrompt = () => close();
  };

  const markRead = async () => {
    // Signed out (an open Discover on stoareads.app): the app's "I've read it" page signs in first, then finishes.
    if (handOff) return handOff(book);
    // Fresh from the index: Save on the same card may have added the book since this control was drawn.
    entry = mine.get(key) || null;
    const before = entry;
    // At once: "Read", the prompt, and Save hides. The server catches up behind it.
    entry = { ...(entry || {}), shelf: 'read', rating: entry?.rating ?? null };
    onRead(true);
    let undone = false;
    const undo = async () => {
      undone = true;
      try {
        await ready.catch(() => {});
        if (before) await api('PATCH', `/api/me/books/${entry.id}`, { shelf: before.shelf });
        else if (entry.id) await api('DELETE', `/api/me/books/${entry.id}`);
        entry = before;
        if (before) mine.set(key, before);
        else mine.delete(key);
        onRead(false);
        idle().focus();
        onSettle();
      } catch (err) {
        fail(err, 'save');
      }
    };
    prompt({ undo });
    wrap.querySelector('.read-it-prompt')?.focusIn?.();
    let done;
    ready = new Promise((resolve, reject) => (done = { resolve, reject }));
    ready.catch(() => {});
    try {
      const { book: saved } = before
        ? await api('PATCH', `/api/me/books/${before.id}`, { shelf: 'read', finishedOn: todayLocal() })
        : await api('POST', '/api/me/books', {
            title: book.title,
            authors: book.authors,
            year: Number.isInteger(book.year) ? book.year : undefined,
            pages: book.pages ?? undefined,
            isbn: book.isbn || undefined,
            shelf: 'read',
            finishedOn: todayLocal(),
          });
      entry = { ...saved, rating: saved.rating };
      if (!undone) mine.set(key, saved);
      done.resolve();
    } catch (err) {
      done.reject(err);
      entry = before;
      onRead(Boolean(before && before.shelf === 'read'));
      idle();
      // A list that redraws when the prompt closes (My books) says it in its own place; this control is gone by then.
      if (onFail) onFail(err);
      else fail(err, 'save');
    }
  };

  if (entry?.shelf === 'read') row();
  else idle();
  return wrap;
}

/** True when the book is on the reader's Read shelf: cards then hide Save. */
export const isRead = (book, mine) => mine.get(keyOf(book))?.shelf === 'read';
