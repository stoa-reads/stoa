// "Get your club going": the organizer's three first steps on the Porch of a new club (SP-04).
// Invite people, pick the first book, set the first gathering. The server says which are done
// (club.js setupSteps); this card only shows them. Members never get it.
//
// Why these three, in this order: BookBrowse's first-meeting advice is a small group (about 8
// people), dates planned a couple of months ahead, and early books around 300 pages or less.
// BookBrowse, "First meetings": https://www.bookbrowse.com/bookclubs/advice/index.cfm/fuseaction/first_meetings

import { verbD } from './door-hold.js';
import { h, api } from './ui.js';
import { imagePicker, saveClubImage } from './club-image.js';

const MARK_TODO =
  '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="8.75" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const MARK_DONE =
  '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="10" fill="currentColor"/><path d="M5.8 10.4l2.7 2.7 5.7-6" fill="none" stroke="var(--color-on-primary)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const mark = (done) => {
  const span = h('span', { class: done ? 'setup-mark done' : 'setup-mark' });
  span.innerHTML = done ? MARK_DONE : MARK_TODO;
  return span;
};

/** Hides or shows the steps for the club. */
const setHidden = (hidden) => api('PUT', '/api/club/setup', { hidden });

/**
 * The card, or null. `setup` is GET /api/club's { show, steps, gatheringId }. `invite(primary)`
 * builds the invite controls (link, Copy, add by email, new link) that the old invite card held.
 */
export function setupCard(setup, { invite, refresh }) {
  if (!setup?.show) return null;
  if (setup.show === 'set') {
    // All three done in a new club: say so once, and the card doesn't come back.
    setHidden(true).catch(() => {});
    return h(
      'p',
      { class: 'setup-set' },
      'Your club is set. See you at ',
      setup.gatheringId
        ? h('a', { href: `/gatherings/${setup.gatheringId}`, 'data-link': true }, 'the first gathering')
        : 'the first gathering',
      '.',
    );
  }

  const { steps } = setup;
  // Steps 4 and 5 (Juno's audit C5 and C1): the welcome note and the club's photo or logo, once a server says them.
  const order = ['invite', 'book', 'gathering', 'welcome', 'image'].filter((key) => key in steps);
  const next = order.find((key) => !steps[key]);
  const done = order.filter((key) => steps[key]).length;

  const STEPS = {
    invite: {
      name: 'Invite people',
      help: 'Share the link, or add people by email.',
      action: (primary) => invite(primary),
    },
    book: {
      name: 'Pick the first book',
      help: 'For a first meeting, a book around 300 pages or less is easiest.',
      action: (primary) =>
        h(
          'a',
          { href: '/shelf/pick', 'data-link': true, class: primary ? 'button setup-go' : 'setup-link' },
          verbD('Pick a book', 'Choose a book'),
        ),
    },
    gathering: {
      name: 'Set the first gathering',
      help: 'Pick a day, or let people vote on one.',
      action: (primary) =>
        h(
          'a',
          { href: '/gatherings/new', 'data-link': true, class: primary ? 'button setup-go' : 'setup-link' },
          'Plan a gathering',
        ),
    },
    welcome: {
      name: 'Write a welcome note',
      help: 'A few lines for people who join: when you meet, what you read, what to bring.',
      action: (primary) =>
        h(
          'a',
          { href: '/club/settings#the-club', 'data-link': true, class: primary ? 'button setup-go' : 'setup-link' },
          'Add a welcome note',
        ),
    },
    image: {
      name: 'Add a club photo or logo',
      help: 'It shows beside the club’s name, on its invite and in everyone’s list of clubs.',
      action: (primary) => {
        const status = h('p', { class: 'invite-status', role: 'status' });
        return h(
          'div',
          {},
          imagePicker(
            'Upload a photo or logo',
            async (url) => {
              status.textContent = 'Saving…';
              await saveClubImage(url);
              refresh();
            },
            { cls: primary ? 'button setup-go' : 'link-button setup-link', status },
          ),
          status,
        );
      },
    },
  };

  const row = (key) => {
    const step = STEPS[key];
    if (steps[key])
      return h(
        'li',
        { class: 'setup-step done' },
        mark(true),
        h(
          'span',
          { class: 'setup-name' },
          key === 'gathering' && setup.gatheringId
            ? h('a', { href: `/gatherings/${setup.gatheringId}`, 'data-link': true }, step.name)
            : step.name,
          ' ',
          h('span', { class: 'setup-state' }, 'Done'),
        ),
      );
    return h(
      'li',
      { class: key === next ? 'setup-step next' : 'setup-step' },
      mark(false),
      h(
        'div',
        { class: 'setup-body' },
        h('span', { class: 'setup-name' }, step.name, h('span', { class: 'sr-only' }, ', to do')),
        h('p', { class: 'setup-help' }, step.help),
        step.action(key === next),
      ),
    );
  };

  const card = h(
    'section',
    { class: 'card setup', 'aria-labelledby': 'setup-title' },
    h(
      'div',
      { class: 'setup-head' },
      h(
        'div',
        {},
        h('h2', { id: 'setup-title' }, 'Get your club going'),
        h('p', { class: 'setup-count' }, `${done} of ${order.length} done`),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'link-button setup-hide',
          onclick: async () => {
            await setHidden(true);
            card.replaceWith(hiddenLine(refresh));
            // Keyboard and screen reader users land on the Porch's heading, not the top of the page.
            const heading = document.querySelector('.porch-head h1');
            if (heading) {
              heading.setAttribute('tabindex', '-1');
              heading.focus();
            }
          },
        },
        'Hide this',
      ),
    ),
    h('ol', { class: 'setup-steps' }, order.map(row)),
  );
  return card;
}

/** Where the card was, until the next reload: a way to undo "Hide this". */
function hiddenLine(refresh) {
  return h(
    'p',
    { class: 'setup-hidden' },
    'Setup steps hidden. ',
    h(
      'button',
      {
        type: 'button',
        class: 'link-button',
        onclick: async () => {
          await setHidden(false);
          refresh();
        },
      },
      'Show again',
    ),
  );
}
