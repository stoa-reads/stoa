// For you (/for-you): books from Stoa's lists, in an order that follows what this reader has saved, liked and
// set aside (src/foryou.js). Read-only: the rows are Discover's, so Want to read and Undo work the same here.

import { watchLeads } from './lead-fit.js';
import { h, api, plainError } from './ui.js';
import { openPick, pickRow, yourShelfIndex } from './discover.js';

const EMPTY = {
  empty: {
    title: 'Nothing here yet',
    text: 'Save or rate a few books and your picks appear here.',
    link: ['/discover', 'Find a book'],
  },
  off: {
    title: 'Learning is off',
    text: 'You’ve asked Stoa not to learn from what you save and rate, so there’s nothing to order for you.',
    link: ['/taste', 'Your taste'],
  },
  done: {
    title: 'You have them all',
    text: 'Every book on Stoa’s lists is already on yours.',
    link: ['/discover', 'Find a book'],
  },
};

function emptyCard(state) {
  const e = EMPTY[state] || EMPTY.empty;
  return h(
    'div',
    { class: 'card empty for-you-empty' },
    h('h2', {}, e.title),
    h('p', {}, e.text),
    h('p', {}, h('a', { href: e.link[0], 'data-link': true, class: 'button secondary' }, e.link[1])),
  );
}

export function forYouPage(me, { render, navigate }) {
  // While the picks load, the footer waits out of sight (styles.css .for-you-wait), so it isn't drawn under the heading
  // and then pushed down by the rows (R3-19: CLS 0.11 to 0.12 at 320 to 600 on stoareads.app).
  const body = h('div', { class: 'for-you-body' }, h('p', { class: 'muted for-you-wait' }, 'Finding your picks…'));
  let mine = new Map();
  const open = (book) => openPick(book, mine, { navigate, surface: 'for-you' });

  render(
    h(
      'section',
      { class: 'discover-head for-you-head' },
      // "Tune" opens the dials, on the eyebrow's line so the heading stays clean (L6, SPEC-LIBRARY §9.1; Juno).
      h(
        'div',
        { class: 'for-you-eyebrow' },
        h('p', { class: 'eyebrow' }, 'For you'),
        h('a', { href: '/taste', 'data-link': true, class: 'for-you-tune' }, 'Tune'),
      ),
      h('h1', {}, 'Picked from Stoa’s lists for you'),
    ),
    body,
  );

  (async () => {
    try {
      const [answer, shelf] = await Promise.all([api('GET', '/api/me/for-you'), yourShelfIndex()]);
      mine = shelf;
      // Stoa's shared order for a profile with nothing in it (basis 'best', M4) isn't "picked for you": the page says what fills it.
      if (!answer.picks.length || answer.basis === 'best') return body.replaceChildren(emptyCard(answer.state));
      body.replaceChildren(
        h(
          'ul',
          { class: 'pick-list-rows for-you-list' },
          answer.picks.map((b) => pickRow(b, mine, open, { surface: 'for-you' })),
        ),
      );
      // Each lead in 2 lines at this width, its fullest form that fits (src/foryou.js LEAD_FORMS), and said once: a
      // row whose shown words a row above already shows falls through to its next reason, else shows none (Juno).
      watchLeads(document, { once: true });
    } catch (err) {
      body.replaceChildren(h('p', { class: 'error', role: 'alert' }, plainError(err, 'load')));
    }
  })();
}
