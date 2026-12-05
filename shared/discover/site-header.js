// stoareads.com's header behaviour, one source for both sites (SPEC-ONE-HEADER §1): the Discover panel, "Your clubs"
// from the header and the phone menu (clubs-menu.js), and the phone menu itself. The markup is site-header.mjs. The host
// passes how to read and switch clubs (its GET /api/me/clubs and POST /api/me/switch) and where a switch lands; the
// signed-in state and the one-site mode are read from <html> (data-signed-in, data-one). Sign out ([data-signout]) and
// search (search-field.js, search-sheet.js) stay the host's. Edit here, never the copies.
import { wireClubsMenu } from './clubs-menu.js';

/** The page gutter a desktop panel keeps from either edge of the window. */
export const GUTTER = 16;

/**
 * Keeps an open panel on the page (Vera A, P1): the 780 px Discover panel drops from its button's left edge, so between
 * 900 and about 1000 px wide, and further with Clubs' chevron, it ran off the right edge. It moves left until its right
 * edge is GUTTER inside the window, never past GUTTER on the left. The app's header does the same (stoareads-app #687).
 */
export function onPage(panel, width) {
  // `left`, not a transform: a translated panel still widened the page by its untranslated box (scrollWidth 997 at 900).
  panel.style.left = '';
  const r = panel.getBoundingClientRect();
  let off = Math.min(0, width - GUTTER - r.right);
  if (r.left + off < GUTTER) off = GUTTER - r.left;
  if (off) panel.style.left = `${off}px`;
}

/** Wires the header in `doc`. Call once, after the header is in the page. */
export function wireSiteHeader(doc, { loadClubs, switchTo, here = '/clubs', signIn = '/login', onSignedOut = () => {} } = {}) {
  const win = doc.defaultView;
  const root = doc.documentElement;
  const $ = (sel, el = doc) => el.querySelector(sel);
  const $$ = (sel, el = doc) => [...el.querySelectorAll(sel)];
  // ---- The Discover panel and the Account menu (desktop; SPEC-DISCOVER-SYSTEM §3, UX-13) and the phone menu ----------
  // Click to open, never hover. Esc or a click outside closes a panel and puts focus back on its button.
  for (const [b, p] of [[$('.hd-dm-b[aria-controls="dm"]'), $('#dm')], [$('.hd-am-b'), $('#am')]]) {
    const close = (focus) => {
      if (!p || p.hidden) return;
      p.hidden = true;
      b.setAttribute('aria-expanded', 'false');
      if (focus) b.focus();
    };
    if (b && p) {
      b.addEventListener('click', () => {
        if (!p.hidden) return close(false);
        p.hidden = false;
        b.setAttribute('aria-expanded', 'true');
        onPage(p, root.clientWidth);
        // No focus ring on a tap; the keyboard still gets one (:focus-visible).
        p.querySelector('a')?.focus({ preventScroll: true, focusVisible: false });
      });
      doc.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close(true);
      });
      doc.addEventListener('pointerdown', (e) => {
        if (!p.hidden && !p.contains(e.target) && !b.contains(e.target)) close(false);
      });
      win.addEventListener('resize', () => !p.hidden && onPage(p, root.clientWidth));
      // Tabbing out of the panel closes it.
      p.addEventListener('focusout', (e) => {
        if (e.relatedTarget && !p.contains(e.relatedTarget) && e.relatedTarget !== b) close(false);
      });
    }
  }
  // ---- "Your clubs" (SPEC-CLUBS-MENU): signed in, in the one-site mode, the chevron beside Clubs lists your clubs --------
  // It drops under Clubs on a wide screen and opens in place in the phone menu, like Genres. Your clubs are asked for once,
  // on intent (the chevron's pointer, focus or touch, or the phone menu opening), never on load, and asked again after
  // a failure.
  let clubsWarm = () => {};
  {
    let clubs = null;
    // A failure is never kept: the next ask (Try again, or another intent) reads them afresh.
    const load = (fresh) => {
      if (fresh) clubs = null;
      const mine = (clubs ||= Promise.resolve().then(loadClubs));
      mine.catch(() => {
        if (clubs === mine) clubs = null;
      });
      return mine;
    };
    // C9: a club's row opens its home; "Open your clubs" is the list.
    const homeOf = (c) => (c?.clubId ? `/clubs/${encodeURIComponent(c.clubId)}` : here);
    wireClubsMenu($('.hd-cm .hd-dm-b'), $('#cm'), { load, switchTo, here, homeOf, id: 'cm', signIn, onSignedOut });
    const phone = wireClubsMenu($('.pm-cb'), $('#pmc'), { load, switchTo, here, homeOf, id: 'pmc', inline: true, others: $$('#pm .pm-d'), signIn, onSignedOut });
    clubsWarm = () => {
      if (root.hasAttribute('data-one') && root.hasAttribute('data-signed-in')) phone?.warm();
    };
  }
  // The phone menu is a modal <dialog>: focus stays inside while it's open, Esc closes it, the page behind can't
  // scroll, and focus goes back to the menu button on close. Its own top bar sits where the header is.
  {
    const b = $('.hd-m');
    const d = $('#pm');
    if (b && d && typeof d.showModal === 'function') {
      b.addEventListener('click', (e) => {
        d.showModal();
        b.setAttribute('aria-expanded', 'true');
        clubsWarm();
        root.classList.add('pm-open');
        d.scrollTop = 0;
        // UX-17: the first row a reader can see. Signed out, Clubs (the first .pm-a) is hidden, so focusing it did
        // nothing and showModal()'s own focus stayed on the logo, ringed when opened from the keyboard. A tap shows no
        // ring; Enter or Space (a click with detail 0) does.
        [...d.querySelectorAll('.pm-a')].find((a) => a.getClientRects().length)?.focus({ preventScroll: true, focusVisible: e.detail === 0 });
      });
      d.addEventListener('close', () => {
        b.setAttribute('aria-expanded', 'false');
        root.classList.remove('pm-open');
        b.focus({ preventScroll: true });
      });
      $('.pm-x', d)?.addEventListener('click', () => d.close());
      // A wide screen has no phone menu.
      win.matchMedia('(min-width: 900px)').addEventListener('change', (e) => e.matches && d.open && d.close());
    }
  }
}
