// Switching clubs: "Your clubs" sits in the club's own sheet (opened from its name, mobile.js
// openClubSheet) and on Home, and opens another club in one tap. Only memberships of the same person
// are listed (the server matches them by reader, never by email alone).

import { clubTile } from './brand.js';
import { BASE } from './base.js';
import { h, api } from './ui.js';

/** How long the clubs read may take before the menu says it couldn't load them (Atlas, P0 Nov 13). */
export const CLUBS_DEADLINE = 3000;

/** Fired on document after each successful clubs read, with the clubs as its detail. */
export const CLUBS_READ = 'stoa:clubs';

let asked = null;
let cached = null;
let cachedFor = null;

/**
 * The clubs as /api/me/clubs answers, fetched once per signed-in membership; it rejects when the call fails, so the
 * header's Your clubs can say it couldn't load them (SPEC-CLUBS-MENU §3). One call serves both it and yourClubs.
 */
export function clubsOrFail(me) {
  if (cachedFor !== me?.id) {
    cachedFor = me?.id;
    const id = me?.id;
    asked = me
      ? api('GET', '/api/me/clubs', undefined, { timeoutMs: CLUBS_DEADLINE }).then(
          (r) => {
            const clubs = r.clubs || [];
            // Anything that guessed while the read had failed (the Clubs tab) can settle now.
            globalThis.document?.dispatchEvent(new CustomEvent(CLUBS_READ, { detail: clubs }));
            return clubs;
          },
          (e) => {
            // A 401 is a sign-in that ended: the shared list says "You’re signed out." with Sign in, never Try again
            // (clubs-menu.js, the owner's P0 Nov 15).
            if (e?.status === 401) e.signedOut = true;
            // A failed or slow read is not kept: the next ask (opening the menu again) tries again.
            if (cachedFor === id) cachedFor = undefined;
            throw e;
          },
        )
      : Promise.resolve([]);
    cached = asked.catch(() => []);
  }
  return asked;
}

/** The clubs you can switch between, fetched once per signed-in membership; none when the call fails. */
export function yourClubs(me) {
  clubsOrFail(me);
  return cached;
}

export async function switchTo(club, status, then = null) {
  try {
    await api('POST', '/api/me/switch', { memberId: club.memberId });
    // A full load, so the other club's colors and name come with it, straight into its space, or
    // back to the link that brought you here (`then`, from "That isn't in <club>").
    location.assign(then || (BASE ? `/clubs/${club.clubId}` : '/club'));
  } catch (e) {
    status.textContent = e.message;
  }
}

/** "Your clubs", filled in once they've loaded. Stays empty for someone in one club unless `always`
    (the club sheet lists the one club too, so the list never moves). On a club's own address (`away`
    is the main app's), the other clubs are a link back to the main app. */
export function clubSwitcher(me, { inSheet = false, away = null, always = false, here = null, then = null } = {}) {
  const box = h('div', { class: inSheet ? 'club-switch in-sheet' : 'club-switch', hidden: true });
  // In the club sheet a failed or slow read says so, with a way to ask again (Vera, P0 Nov 13); elsewhere it stays out.
  const failed = () => {
    if (!inSheet) return;
    const again = h('button', { type: 'button', class: 'button secondary club-switch-retry' }, 'Try again');
    again.addEventListener('click', () => {
      again.disabled = true;
      load();
    });
    box.replaceChildren(
      h('p', { class: 'club-switch-failed', role: 'status' }, 'We couldn’t load your clubs.'),
      again,
      // The way into your club still works without the list (Juno, parity with stoareads.com #505).
      h('p', { class: 'club-switch-open' }, h('a', { href: BASE ? '/clubs' : '/club', 'data-link': true }, 'Open your clubs')),
    );
    box.hidden = false;
  };
  // While the sheet's read is out, past a short beat, it says so, as the desktop menu does (Vera, #384).
  let settled = false;
  const pending = () => {
    if (!inSheet || settled) return;
    box.replaceChildren(h('p', { class: 'club-switch-failed', role: 'status' }, 'Loading your clubs'));
    box.hidden = false;
  };
  const load = () => {
    settled = false;
    const beat = setTimeout(pending, 200);
    const done = (fn) => (v) => ((settled = true), clearTimeout(beat), fn(v));
    return clubsOrFail(me).then(done(fill), done(failed));
  };
  const fill = (clubs) => {
    if (clubs.length < (always ? 1 : 2)) return (box.hidden = true);
    if (away && clubs.length > 1) {
      const others = clubs.length - 1;
      box.replaceChildren(
        h('p', { class: 'club-switch-label' }, 'Your clubs'),
        h(
          'a',
          { class: 'club-switch-away', href: away },
          `${others === 1 ? 'Your other club is' : `Your ${others} other clubs are`} on ${new URL(away).host}`,
        ),
      );
      box.hidden = false;
      return;
    }
    const status = h('p', { class: 'form-status error', role: 'status', 'aria-live': 'polite' });
    const id = inSheet ? 'club-switch-sheet' : 'club-switch-menu';
    box.replaceChildren(
      // In the club sheet its title already says "Your clubs".
      h('p', { class: inSheet ? 'club-switch-label sr-only' : 'club-switch-label', id }, 'Your clubs'),
      h(
        'ul',
        { 'aria-labelledby': id },
        // The club you're in first, then the others (Juno, #187).
        [...clubs]
          .sort((a, b) => Number(b.current) - Number(a.current))
          .map((c) =>
            h(
              'li',
              {},
              h(
                // The club you're in opens its space (`here`), so the list works from any page.
                c.current && here ? 'a' : 'button',
                {
                  ...(c.current && here ? { href: here, 'data-link': true } : { type: 'button' }),
                  class: 'club-switch-choice',
                  'aria-current': c.current ? 'true' : null,
                  onclick: (e) => {
                    if (c.current && here) return;
                    if (c.current) {
                      const t = e.currentTarget;
                      t.closest('details')?.removeAttribute('open');
                      return t.closest('dialog')?.close();
                    }
                    switchTo(c, status, then);
                  },
                },
                // C1: the club's photo or logo where its organizer set one, else its initial.
                clubTile(c.club, c.image, { cls: 'club-switch-initial', size: 32 }),
                h(
                  'span',
                  { class: 'club-switch-name' },
                  h('span', {}, c.club),
                  nextLabel(c) ? h('span', { class: 'club-switch-next' }, nextLabel(c)) : null,
                ),
                c.current ? h('span', { class: 'club-switch-here' }, 'Current') : null,
              ),
            ),
          ),
      ),
      status,
    );
    box.hidden = false;
  };
  load();
  return box;
}

/** "Next: Nov 18" in the club's own time zone, or that nothing is set yet (PR 2). */
export function nextLabel(c) {
  if (!('next' in c)) return '';
  if (!c.next) return 'Nothing planned yet';
  const day = new Date(c.next).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: c.timezone || undefined });
  return `Next: ${day}`;
}
