// Your taste (/taste; /settings/reading comes here): the shared page (public/taste/, from stoareads-website) for
// rating, genres, the dials, Beyond your usual and your top 5, then the app's own: whether Stoa learns from what you do, what it has
// learned so far (each item removable), whether your leanings may shape your club's suggestions, and a reset.
// API: src/signals.js.

import { h, api } from './ui.js';
import { tastePage } from './taste/taste.js';
import { put } from './onboarding/dom.js';
import { SUBJECT_LABEL_13, TO_CATALOG } from './subject-map.js';

/**
 * Each catalog subject (src/signals.js SUBJECTS) by the name of the one of stoareads.com's 13 it belongs to (WS-64), so
 * an old "Not my subject" reads the same as the grid.
 */
const LABEL = SUBJECT_LABEL_13;
export const SUBJECT_NAMES = Object.fromEntries(
  Object.entries(TO_CATALOG).flatMap(([id, catalog]) => catalog.map((c) => [c, LABEL[id]])),
);

const DISMISS_LABEL = {
  read_already: 'Read it already',
  not_now: 'Not now',
  not_interested_topic: 'Not my subject',
  not_interested_book: 'Just not interested',
  too_long: 'Too long',
  too_academic: 'Too academic',
  too_light: 'Too light',
};

/** A book key as words: the catalog id or "title|author" made readable. Never a made-up title. */
export function bookName(ref) {
  const [kind, rest = ''] = [ref.slice(0, 1), ref.slice(2)];
  // Each word capitalised but the small ones inside a title: "the-body" -> "The Body".
  const small = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to']);
  const words = (s, title = true) =>
    s
      .split('-')
      .filter(Boolean)
      .map((w, i) => (title && i && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ');
  if (kind === 't') {
    const [title, author] = rest.split('|');
    return author ? `${words(title)}, ${words(author, false)}` : words(title);
  }
  // A catalog or pick id, as readable words and nothing more: some ids carry an author, some
  // don't, so guessing one would invent bibliographic text (DR-3). Real titles come with the engine.
  return words(rest);
}

/**
 * The app's side of Your taste (SPEC-MYBOOKS-M §M3): the adapter the shared page (public/taste/taste.js, copied from
 * stoareads-website shared/taste/) talks to. Rating is the app's own §E strip, the top 5 is For you's engine order
 * (no model, M0), and a book in it opens on For you.
 */
export function appTaste({ navigate, config = {} }, appSite) {
  let coverOf = null;
  return {
    taste: () => api('GET', '/api/me/taste'),
    save: (body) => api('PATCH', '/api/me/taste', body),
    rateSite: appSite({ navigate, config }),
    top: async () => {
      // cover.js is loaded here, not at the top: it touches the page as it loads, and this module's pure parts are tested in Node.
      const [answer, shelf] = await Promise.all([api('GET', '/api/me/for-you'), import('./cover.js')]);
      coverOf = shelf.cover;
      // Your top 5 is yours only: Stoa's shared order for an empty profile (basis 'best', M4) shows as none yet.
      return { books: answer?.basis === 'best' ? [] : (answer?.picks || []).slice(0, 5), state: answer?.state };
    },
    cover: (b, { width = 40 } = {}) => {
      const el = coverOf(b, 'S');
      el.style.width = `${width}px`;
      el.style.height = `${Math.round(width * 1.5)}px`;
      return el;
    },
    bookHref: () => '/for-you',
  };
}

/**
 * Your taste in the app: the shared page (rating, subjects, the dials, Beyond your usual, your top 5), then what only
 * the app keeps here: what Stoa has learned, club suggestions and Start over.
 * /settings/reading, its old address, comes here (app.js).
 */
export async function yourTastePage(me, { render, navigate, config = {}, ahead = null }) {
  // The learned section's status sits on its heading line, as the shared sections' do (Juno, #277).
  const status = h('span', { class: 'tst-status', role: 'status', 'aria-live': 'polite' });
  const resetStatus = h('p', { class: 'hint', role: 'status' });
  const save = async (patch, said = 'Saved') => {
    try {
      t = { ...t, ...(await api('PATCH', '/api/me/taste', patch)) };
      status.textContent = said;
    } catch (e) {
      status.textContent = e.message;
    }
    draw();
  };
  const remove = async (kind, ref) => {
    try {
      await api('DELETE', `/api/me/${kind}/${encodeURIComponent(ref)}`);
      t = await api('GET', '/api/me/taste');
      status.textContent = 'Removed';
    } catch (e) {
      status.textContent = e.message;
    }
    draw();
  };
  const page = h('div', { class: 'your-taste' });
  // Made once, so a redraw of the app's own cards never resets the shared page's controls or focus.
  // welcome.js is loaded here, not at the top: it touches the page as it loads, and this module's pure parts are tested in Node.
  // The taste read (started by the router with this module, when it can) and welcome.js arrive together.
  const [first, { appSite }] = await Promise.all([ahead || api('GET', '/api/me/taste'), import('./welcome.js')]);
  let t = first;
  const shared = tastePage(appTaste({ navigate, config }, appSite));
  // The app's own sections join the shared page's column, after Tune the ranking, in its section and heading styles.
  const mine = h('div', { class: 'tst-app reading-prefs' });
  shared.querySelector('.tst-main')?.append(mine);

  const draw = () => {
    const learned = [
      ...t.opinions.map((o) =>
        h(
          'li',
          {},
          h('span', {}, `${o.opinion === 'like' ? 'Liked' : 'Didn’t like'}: ${o.name || bookName(o.book)}`),
          h(
            'button',
            {
              type: 'button',
              class: 'link-button',
              'aria-label': `Remove ${o.name || bookName(o.book)}`,
              onclick: () => remove('opinions', o.book),
            },
            'Remove',
          ),
        ),
      ),
      ...t.dismissals.map((d) =>
        h(
          'li',
          {},
          h(
            'span',
            {},
            `${DISMISS_LABEL[d.reason] || 'Not for me'}${d.topic ? ` (${SUBJECT_NAMES[d.topic]})` : ''}: ${d.name || bookName(d.book)}`,
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'link-button',
              'aria-label': `Remove ${d.name || bookName(d.book)}`,
              onclick: () => remove('dismissals', d.book),
            },
            'Remove',
          ),
        ),
      ),
    ];
    const seen = (t.events.shown || 0) + (t.events.opened || 0);
    // No club, no club card: replaceChildren would print a bare null as text.
    put(
      mine,
      h(
        'section',
        { class: 'tst-sec', 'aria-labelledby': 'learned-title' },
        h('div', { class: 'tst-head' }, h('h2', { class: 'tst-h2', id: 'learned-title' }, 'What Stoa has learned'), status),
        // The shared page's checkbox row (tst-check), so it matches Beyond your usual above it.
        h(
          'label',
          { class: 'tst-check' },
          h('input', {
            type: 'checkbox',
            class: 'tst-box',
            checked: t.personalize,
            onchange: (e) => save({ personalize: e.target.checked }),
          }),
          h('span', {}, 'Learn from my shelf and likes'),
        ),
        h(
          'p',
          { class: 'hint' },
          'Your shelf and reading log count too: books you want to read, are reading or have finished, and your stars.',
        ),
        learned.length
          ? h('ul', { class: 'learned-list' }, learned)
          : h(
              'p',
              { class: 'hint' },
              'Nothing marked yet. When you say you liked a book, or that one isn’t for you, it shows here.',
            ),
        seen
          ? h(
              'p',
              { class: 'hint' },
              `Stoa also remembers which suggestions you’ve seen, so it doesn’t keep showing the same ones. It forgets them after 180 days.`,
            )
          : null,
      ),

      me.club
        ? h(
            'section',
            { class: 'tst-sec', 'aria-labelledby': 'club-taste-title' },
            h('h2', { class: 'tst-h2', id: 'club-taste-title' }, `Suggestions for ${me.club.name}`),
            h(
              'label',
              { class: 'check' },
              h('input', {
                type: 'checkbox',
                checked: t.shareWithClub,
                onchange: async (e) => {
                  try {
                    const r = await api('PATCH', '/api/me/club-taste', { share: e.target.checked });
                    t.shareWithClub = r.share;
                    status.textContent = r.share ? 'Your preferences will help shape club suggestions' : 'Kept to yourself';
                  } catch (err) {
                    e.target.checked = !e.target.checked;
                    status.textContent = err.message;
                  }
                },
              }),
              ' Use my preferences in club suggestions',
            ),
            h(
              'p',
              { class: 'hint' },
              `Off unless you turn it on, and only for ${me.club.name}: each of your clubs has its own switch. Suggestions only use members’ preferences once at least three share them, everyone counts the same, and nothing ever says what you liked or skipped.`,
            ),
          )
        : null,

      h(
        'section',
        { class: 'tst-sec', 'aria-labelledby': 'reset-title' },
        h('h2', { class: 'tst-h2', id: 'reset-title' }, 'Start over'),
        h(
          'p',
          { class: 'hint' },
          'Clears your likes, skips, subjects and the suggestions you’ve seen. Your shelf, reading log and stars stay. This can’t be undone.',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'button secondary reset-button',
            // A confirm step first (Juno, #273): Clear or Cancel, with Cancel focused so a stray Enter clears nothing.
            onclick: async () => {
              const { openSheet } = await import('./mobile.js');
              const clear = async () => {
                try {
                  await api('POST', '/api/me/taste/reset');
                  sheet.close();
                  // The shared page above holds the subjects and dials: drawing the whole page again shows them cleared.
                  return navigate('/taste?cleared');
                } catch (e) {
                  sheet.close();
                  resetStatus.textContent = e.message;
                }
              };
              const cancel = h('button', { type: 'button', class: 'secondary', onclick: () => sheet.close() }, 'Cancel');
              const sheet = openSheet(
                'Clear what Stoa has learned?',
                h('p', { class: 'hint' }, 'Your shelf, reading log and stars stay. This can’t be undone.'),
                h('div', { class: 'actions' }, h('button', { type: 'button', class: 'danger', onclick: clear }, 'Clear'), cancel),
              );
              // Cancel, Escape and a tap outside close it, so no ✕ as well (Juno, #273; as Add a book's sheet).
              sheet.querySelector('.sheet-close')?.remove();
              cancel.focus();
            },
          },
          'Clear and start over',
        ),
        resetStatus,
      ),
    );
  };
  draw();
  if (new URLSearchParams(location.search).has('cleared')) {
    history.replaceState(null, '', '/taste');
    resetStatus.textContent = 'Cleared. Your shelf and reading log are as they were.';
  }
  put(page, shared);
  render(page);
}
