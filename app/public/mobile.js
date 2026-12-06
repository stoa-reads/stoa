// Stoa on a phone: a tab bar at the bottom (Home, Club, Discover, My books, Me), the club's sheet, the
// Me sheet, and a nudge to put Stoa on the home screen. On wider screens the header nav does the same
// jobs and the tab bar stays hidden.

import { myShelf, shelfPath } from './shelf-name.js';
import { h, avatar } from './ui.js';
import { yourPage } from './base.js';
import { CLUBS_READ, clubSwitcher, clubsOrFail } from './clubs.js';

const phone = () => matchMedia('(max-width: 720px)').matches;
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// ---- Sheets -------------------------------------------------------------------------------------

/**
 * A bottom sheet: a modal <dialog> that slides up from the bottom of a phone (and sits in the middle
 * of a larger screen). Escape, the close button and a tap outside it all close it.
 */
export function openSheet(title, ...content) {
  document.querySelector('dialog.sheet')?.remove();
  const heading = h('h2', { id: 'sheet-title' }, title);
  const sheet = h(
    'dialog',
    { class: 'sheet', 'aria-labelledby': 'sheet-title' },
    h(
      'div',
      { class: 'sheet-body' },
      h('span', { class: 'sheet-grip', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        heading,
        h('button', { type: 'button', class: 'sheet-close', 'aria-label': 'Close', onclick: () => sheet.close() }, '×'),
      ),
      ...content,
    ),
  );
  // A tap on the dimmed backdrop lands on the <dialog> itself, outside .sheet-body.
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet || e.target.closest('a[data-link]')) sheet.close();
  });
  sheet.addEventListener('close', () => sheet.remove());
  document.body.append(sheet);
  sheet.showModal();
  return sheet;
}

/** One row in a sheet: an icon, a label and a line of detail. A link, or a button with onclick. */
export function choice({ icon, text, detail, href, onclick, danger = false }) {
  const inner = [
    h('span', { class: 'choice-icon', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'choice-text' }, h('strong', {}, text), detail ? h('span', {}, detail) : null),
  ];
  return h(
    'li',
    {},
    href
      ? h('a', { class: 'sheet-choice', href, 'data-link': true }, inner)
      : h('button', { type: 'button', class: danger ? 'sheet-choice danger' : 'sheet-choice', onclick }, inner),
  );
}

// Simple line icons, drawn in currentColor so they follow the brand.
const svg = (d) => {
  const ns = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(ns, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  for (const path of d) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', path);
    el.append(p);
  }
  return el;
};
const ICONS = {
  porch: ['M3 10.5 12 4l9 6.5', 'M5 10v9h14v-9', 'M9 19v-5h6v5'],
  gatherings: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  shelf: ['M5 4h3v16H5z', 'M10 4h3v16h-3z', 'M15.5 5.2l2.8-.8 3.2 15-2.8.8z'],
  plus: ['M12 5v14', 'M5 12h14'],
  book: ['M6 4h10a2 2 0 0 1 2 2v14H8a2 2 0 0 1-2-2z', 'M6 18a2 2 0 0 1 2-2h10'],
  calendar: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4', 'M12 13v4', 'M10 15h4'],
  vote: ['M4 12l4 4 8-9', 'M4 20h16'],
  talk: ['M4 5h16v11H9l-5 4z'],
  rank: ['M5 6h9', 'M5 12h6', 'M5 18h3', 'M18 5v14', 'M15 16l3 3 3-3'],
  invite: ['M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0', 'M4 20c1-4 4-6 8-6', 'M18 14v6', 'M15 17h6'],
  person: ['M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0', 'M5 20c1-4 4-6 7-6s6 2 7 6'],
  people: [
    'M13 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    'M3 20c1-4 3.5-6 7-6s6 2 7 6',
    'M15.5 5.2a3 3 0 0 1 0 5.6',
    'M18 14.5c1.6.8 2.6 2.7 3 5.5',
  ],
  star: ['M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z'],
  leave: ['M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0', 'M4 20c1-4 4-6 8-6', 'M15 17h6'],
  lock: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  compass: ['M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18', 'M15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5z'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  home: ['M4 11 12 4.5 20 11', 'M6.5 9.5V20h11V9.5', 'M10.5 20v-5h3v5'],
  caret: ['M7 10l5 5 5-5'],
};
export const icon = (name) => svg(ICONS[name]);

// ---- The places ----------------------------------------------------------------------------------

/**
 * Where things live (app UX sprint, PR 1). On stoareads.app, / is your own Home and a club has its own
 * space at /club. On a club's own address (or a single-club Stoa) the club is the front door at /, and
 * your Home is at /home.
 */
export const paths = (hosted) => ({ home: hosted ? '/' : '/home', club: hosted ? '/club' : '/' });

/** Pages that belong to the club, so the Club tab is current on them. */
export function isClubPage(here, hosted) {
  if (here === paths(hosted).club) return true;
  return /^\/(club(\/|$)|gatherings|shelf|books\/|votes|rankings|members)/.test(here);
}
const isMine = (here) => /^\/me\/(books|shelf|import)/.test(here);
const isMe = (here) => here === '/me' || here === '/me/edit' || /^\/(settings|help)(\/|$)/.test(here);
const isDiscover = (here) => /^\/(discover|for-you)(\/|$)/.test(here);

// ---- The club sheet ------------------------------------------------------------------------------

/**
 * The club's own list, opened from its name: your clubs (one tap switches), then this club's settings
 * for organizers, then the ways to another club. Club items only. On a club's own address (`away`) the
 * other clubs are one link back to the main app, and there is no Explore, Join or Start.
 */
export function openClubSheet(me, { hosted = false, away = null, then = null } = {}) {
  const item = (href, text) =>
    h('li', {}, h('a', { class: 'sheet-choice plain', href, 'data-link': true }, h('strong', {}, text)));
  const extra = [
    // Starting a club leads the ways to another club (Juno, PR 7).
    hosted ? item('/clubs/new', 'Start a club') : null,
    me?.role === 'organizer' ? item('/club/settings', 'Club settings') : null,
    hosted ? item('/explore', 'Explore clubs') : null,
    hosted ? item('/clubs/join', 'Join with an invite link') : null,
  ].filter(Boolean);
  openSheet(
    'Your clubs',
    clubSwitcher(me, { inSheet: true, away, always: true, here: paths(hosted).club, then }),
    extra.length
      ? h('ul', { class: hosted ? 'sheet-list club-sheet-more club-sheet-ways' : 'sheet-list club-sheet-more' }, extra)
      : null,
  );
}

// ---- The Me sheet --------------------------------------------------------------------------------

/** You: your page, settings, help, the home screen and signing out. Personal items only. */
export function openMe(me, { signOut }) {
  const item = (href, text) =>
    h('li', {}, h('a', { class: 'sheet-choice plain', href, 'data-link': true }, h('strong', {}, text)));
  openSheet(
    'Me',
    h(
      'div',
      { class: 'sheet-me' },
      avatar(me, 44),
      h('p', {}, h('strong', {}, me.name), h('span', { class: 'muted' }, me.email || '')),
    ),
    h(
      'ul',
      { class: 'sheet-list' },
      item(yourPage(), 'Your page'),
      item('/settings', 'Settings'),
      item('/help', 'Help and privacy'),
      installPossible()
        ? h(
            'li',
            {},
            h(
              'button',
              { type: 'button', class: 'sheet-choice plain', onclick: () => showInstall() },
              h('strong', {}, 'Add to home screen'),
            ),
          )
        : null,
      h(
        'li',
        {},
        h(
          'button',
          {
            type: 'button',
            class: 'sheet-choice plain',
            onclick: async (e) => {
              e.currentTarget.closest('dialog').close();
              await signOut();
            },
          },
          h('strong', {}, 'Sign out'),
        ),
      ),
    ),
  );
}

// ---- The tab bar ----------------------------------------------------------------------------------

/**
 * The phone's bottom tab bar: five places, the same in every state. Home, Club and Me never change
 * shape; with no club, Club opens the ways into one. Actions live on their own pages, not here.
 */
export function tabBar(me, here, { signOut, hosted = false }) {
  let bar = document.querySelector('.tab-bar');
  // stoareads.com has its own bar (site-header.mjs tabBar): mark the router's place there.
  const nb = document.querySelector('nav.nb');
  if (nb) {
    const at = isDiscover(here) ? '/discover' : isMine(here) ? '/me/shelf' : isClubPage(here, hosted) ? '/clubs' : here;
    for (const a of nb.children) a.ariaCurrent = a.pathname === at ? 'page' : null;
    // None on an invite (src/one-header.js INVITE).
    document.body.classList.toggle('has-tabs', !(nb.hidden = /^\/join\/[^/]+\/?$/.test(here)));
    return;
  }
  if (!me) {
    bar?.remove();
    document.body.classList.remove('has-tabs');
    return;
  }
  if (!bar) {
    bar = h('nav', { class: 'tab-bar', 'aria-label': 'Main' });
    document.body.append(bar);
  }
  document.body.classList.add('has-tabs');
  const to = paths(hosted);
  const tab = (href, name, text, active, label = {}) =>
    h('a', { href, 'data-link': true, class: 'tab', 'aria-current': active ? 'page' : null }, icon(name), h('span', label, text));
  bar.replaceChildren(
    tab(to.home, 'home', 'Home', here === to.home),
    // One name for the place on stoareads.app, phone and desktop: "Clubs" (Juno, #297). A club's own site says "Club".
    clubTab(
      me,
      here,
      hosted,
      tab(to.club, 'people', hosted ? 'Clubs' : 'Club', isClubPage(here, hosted), { 'data-club-tab': true }),
    ),
    tab('/discover', 'compass', 'Discover', isDiscover(here)),
    tab(shelfPath(), 'book', myShelf(), isMine(here)),
    h(
      'button',
      {
        type: 'button',
        class: 'tab tab-me',
        'aria-haspopup': 'dialog',
        'aria-current': isMe(here) ? 'page' : null,
        onclick: () => openMe(me, { signOut }),
      },
      avatar(me, 24),
      h('span', {}, 'Me'),
    ),
  );
}

/**
 * Switching clubs on a phone (Atlas, 03:29 UTC Nov 13; SPEC-CLUBS-MENU): for a reader in two or more clubs on
 * stoareads.app or stoareads.com, the Clubs tab carries a chevron, like the header's selector. The chevron opens
 * Your clubs, and so does a tap on Clubs while a club page is already open. Everywhere else the tab still opens
 * the club. One club, or a club's own address: the tab is as it was.
 */
function clubTab(me, here, hosted, a) {
  if (!hosted) return a;
  // A failed or slow read keeps the switch, so the sheet can say so and ask again (Vera, P0 Nov 13).
  // If a later read (the sheet's Try again) finds fewer than two clubs, the switch comes off again (Juno, #384).
  clubsOrFail(me).then(
    (clubs) => clubs.length >= 2 && wire(),
    () => {
      wire();
      document.addEventListener(CLUBS_READ, (e) => e.detail.length < 2 && unwire(), { once: true });
    },
  );
  const open = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    openClubSheet(me, { hosted: true, away: null });
  };
  function unwire() {
    a.querySelector('.tab-caret')?.remove();
    a.classList.remove('tab-switch');
    a.removeAttribute('aria-haspopup');
    a.removeAttribute('aria-label');
    a.removeEventListener('click', open);
  }
  function wire() {
    if (!a.isConnected) return;
    // In two or more clubs the tab is one target, with the chevron as its mark only (Juno's ruling, #363): off a club
    // page it goes into the current club, one tap as before; on a club page it opens Your clubs.
    a.querySelector('span')?.append(h('span', { class: 'tab-caret', 'aria-hidden': 'true' }, icon('caret')));
    a.classList.add('tab-switch');
    if (!isClubPage(here, hosted)) return;
    a.setAttribute('aria-haspopup', 'dialog');
    a.setAttribute('aria-label', 'Clubs, your clubs');
    a.addEventListener('click', open);
  }
  return a;
}

export const current = { isMine, isMe, isDiscover };

// While the keyboard is up, the tab bar steps aside so the field and its button stay in view.
document.addEventListener('focusin', (e) => {
  if (e.target.matches('input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=file]), textarea, select'))
    document.body.classList.add('typing');
});
document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!document.activeElement?.matches?.('input, textarea, select')) document.body.classList.remove('typing');
  }, 50);
});

// ---- Add to home screen ---------------------------------------------------------------------------

const DISMISSED = 'stoa-install-dismissed';
let deferred = null; // Chrome's install prompt, kept for when the member asks
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  document.dispatchEvent(new Event('installready'));
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  document.querySelector('.install-card')?.remove();
});

const ios = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function installPossible() {
  return !standalone() && (deferred || ios());
}

/** Installs straight away where the browser can (Android), or shows how (iPhone and iPad). */
export async function showInstall() {
  if (deferred) {
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    if (outcome === 'accepted') document.querySelector('.install-card')?.remove();
    return;
  }
  openSheet(
    'Add Stoa to your home screen',
    h(
      'ol',
      { class: 'install-steps' },
      h('li', {}, 'Tap the ', h('strong', {}, 'Share'), ' button in Safari’s toolbar (the square with an arrow).'),
      h('li', {}, 'Scroll down and tap ', h('strong', {}, 'Add to Home Screen'), '.'),
      h('li', {}, 'Tap ', h('strong', {}, 'Add'), '. Stoa opens full screen, like any other app.'),
    ),
    h(
      'p',
      { class: 'muted' },
      'You stay signed in. If the app ever asks, sign in with your password or Google, or with a code from Settings on this phone.',
    ),
  );
}

/**
 * A quiet card on the porch, for phones only, offering to put Stoa on the home screen. It shows
 * once the member is in a club (never on the welcome page) and stays away for 30 days once dismissed.
 */
export function installCard() {
  const card = h('section', { class: 'card install-card', hidden: true });
  const fill = () => {
    const since = Number(localStorage.getItem(DISMISSED) || 0);
    if (!phone() || !installPossible() || Date.now() - since < 30 * 864e5) return (card.hidden = true);
    card.hidden = false;
    card.replaceChildren(
      h('h2', {}, 'Keep Stoa on your phone'),
      h('p', {}, 'Add Stoa to your home screen to open it in one tap, full screen.'),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', onclick: () => showInstall() }, ios() && !deferred ? 'Show me how' : 'Add to home screen'),
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: () => {
              localStorage.setItem(DISMISSED, String(Date.now()));
              card.remove();
            },
          },
          'Not now',
        ),
      ),
    );
  };
  fill();
  document.addEventListener('installready', fill, { once: true });
  return card;
}
