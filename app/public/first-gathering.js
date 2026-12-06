// W3-3: one line on a new member's Porch, the first time they see it with a gathering planned, so
// they know they can come to their first gathering before they've finished the book.
//
// Why: members who haven't finished are a common source of friction, and the fix that works is
// letting them come and listen (BookBrowse editors, 2020, in stoa-research web-loop/RESEARCH.md R3).
// It says nothing about any particular club, and only says the questions avoid the ending when they
// are Stoa's own, which are written that way (data/QUESTIONS.md). Clubs' own questions might not be.
//
// It shows once: the first render saves that it was seen, per member, on this device. No server.

import { h } from './ui.js';
import { audit3Held } from './door-hold.js';

const NEW_FOR = 30 * 24 * 60 * 60 * 1000;
// Members shown it on this page load, so a re-render (after an RSVP, say) doesn't drop it mid-read.
const showing = new Set();
const key = (memberId) => `stoa-first-gathering:${memberId}`;

const seen = (memberId) => {
  try {
    return localStorage.getItem(key(memberId)) !== null;
  } catch {
    return true; // No storage (a private window): don't show a line we can't stop showing.
  }
};

const markSeen = (memberId) => {
  try {
    localStorage.setItem(key(memberId), String(Date.now()));
  } catch {
    // Nothing to do: seen() already says true when storage is off.
  }
};

/**
 * The line, or null. For a member (not an organizer) who joined in the last 30 days and hasn't seen
 * it, once the club has a gathering coming up to point at.
 */
export function firstGatheringLine(member, upcoming, now = Date.now()) {
  if (!member || member.role === 'organizer') return null;
  if (!member.joinedAt || now - member.joinedAt > NEW_FOR) return null;
  const g = upcoming.find((x) => x.status !== 'cancelled');
  if (!g) return null;
  if (!showing.has(member.id)) {
    if (seen(member.id)) return null;
    markSeen(member.id);
    showing.add(member.id);
  }
  const stoas = g.book?.stoaQuestions?.length > 0;
  const line = h(
    'p',
    { class: 'first-gathering', role: 'note' },
    h('span', {}, h('strong', {}, 'Your first gathering: '), 'come even if you haven’t finished. '),
    stoas ? h('span', {}, 'Stoa’s questions for this book don’t give away the ending. ') : null,
    // V1 (club-e2e, Juno): the gathering card just below has the one way into Before we meet; held club addresses
    // keep this link as it was.
    audit3Held() ? h('a', { href: `/gatherings/${g.id}#before`, 'data-link': true }, 'Before we meet') : null,
    h(
      'button',
      {
        type: 'button',
        class: 'link-button first-gathering-close',
        'aria-label': 'Dismiss this note',
        onclick: () => {
          showing.delete(member.id);
          // Keyboard and screen reader users go on to the next gathering, not back to the top (as SP-04).
          const next = document.querySelector('#next-gathering') || document.querySelector('.porch-head h1');
          line.remove();
          if (next) {
            next.setAttribute('tabindex', '-1');
            next.focus();
          }
        },
      },
      '×',
    ),
  );
  return line;
}
