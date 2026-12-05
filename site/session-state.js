// Runs in <head> before the page draws (WS-25): stoa_state=in means this browser signed in on
// stoareads.com, so the header can show My books at once instead of flickering from Sign in. The
// cookie says nothing about who; site.js confirms with /api/me and clears it if the session is gone.
{
  // Stoa's book of the month, before paint (R3-96, Vera B #633): a page built in an earlier month than New York's today
  // (its stoa-botm meta) marks html[data-botm-stale], so CSS hides the stale pick and Home shows Today's book's card in
  // its slot from the first frame. site/botm-stale.js does the same later for a page without this script.
  try {
    const bm = document.querySelector('meta[name="stoa-botm"]')?.getAttribute('content');
    if (bm) {
      const p = {};
      for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' }).formatToParts(new Date())) p[x.type] = x.value;
      if (bm < `${p.year}-${p.month}`) document.documentElement.setAttribute('data-botm-stale', '');
    }
  } catch {}
  const has = (name, value = '[^;]*') => new RegExp(`(?:^|; )${name}=${value}(?:;|$)`).test(document.cookie);
  // Just left the canary (/_one?out=1 sets stoa_one_off for a minute): forget the mode now, not one load later,
  // signed in or not (Vera: a signed-out browser would otherwise keep it until it next signs in).
  if (has('stoa_one_off')) {
    try {
      localStorage.removeItem('stoa.one');
    } catch {}
    document.cookie = 'stoa_one_off=; Path=/; Max-Age=0; Secure; SameSite=Lax';
  }
  // One site, canary: stoa_one_on is the readable mirror of the
  // HttpOnly stoa_one that /_one?in=1 sets, signed in or out. It carries no identity, grants nothing and the server never
  // reads it. In the mode the app's pages live here, so a link to https://stoareads.app/<path> becomes /<path>: the
  // page's meta empties the app's address (keep.js, search.js, my-books.js and the rest read it), a sweep rewrites the
  // links once the page is drawn and again after search draws rows, and a capture-phase click listener rewrites a link
  // the moment it is tapped, before the browser follows it. Without the mirror this block does nothing at all.
  if (has('stoa_one_on', '1')) {
    const APP = 'https://stoareads.app';
    const local = (a) => {
      const h = a?.getAttribute?.('href');
      if (h === APP) a.setAttribute('href', '/');
      else if (h && h.startsWith(`${APP}/`)) a.setAttribute('href', h.slice(APP.length));
    };
    const meta = document.querySelector('meta[name="stoa-app"]');
    if (meta) meta.setAttribute('content', '');
    const sweep = () => document.querySelectorAll(`a[href^="${APP}"]`).forEach(local);
    const tap = (e) => local(e.target?.closest?.('a[href]'));
    document.addEventListener('click', tap, true);
    document.addEventListener('auxclick', tap, true);
    document.addEventListener('DOMContentLoaded', sweep);
    document.addEventListener('stoa:rows', sweep);
  }
  if (has('stoa_state', 'in')) {
    document.documentElement.setAttribute('data-signed-in', '');
    // The one-site mode, as the last /api answer said (site.js): Clubs leads the header only there.
    try {
      // The mode, before paint: the last /api answer's mark, or the canary's readable mirror (Juno, #484), so Clubs'
      // chevron is in place on the first page after signing in too, and the header never shifts. Clubs itself shows for
      // every signed-in reader (SPEC-CLUBS-MENU §2: "You're not in a club yet" for one with none).
      if (localStorage.getItem('stoa.one') === '1' || has('stoa_one_on', '1')) document.documentElement.setAttribute('data-one', '');
    } catch {}
    // Discover's For you row was drawn here last time (DZ-3; site/discover-for-you.js keeps the one flag, never a pick):
    // its frame holds the row's room from first paint, so the row lands without moving the page.
    try {
      const fy = localStorage.getItem('stoa.fy');
      if (fy === '1' || fy === 'best') document.documentElement.setAttribute('data-fy', fy === 'best' ? 'best' : ''); // best: For you's Stoa's best, its line held
    } catch {}
    // Discover's Your clubs strip, as last time (R3-23; site/my-clubs.js keeps only "rows|height|width"): its frame
    // holds that room from first paint, its own height at this window width, so the strip lands without moving Discover.
    try {
      const [ycr, h, w] = (localStorage.getItem('stoa.ycr') || '').split('|');
      if (/^[12]\+?$/.test(ycr)) {
        document.documentElement.setAttribute('data-ycr', ycr);
        if (+h > 0 && +h < 2000 && +w === window.innerWidth) document.documentElement.style.setProperty('--ycr-h', `${+h}px`);
      }
    } catch {}
    // In a club with a book action last time (my-clubs.js): a book page keeps "Suggest to my club"'s room (R3-42). A first
    // visit holds nothing, so a reader in no club never sees held room; my-clubs.js keeps the line off screen that visit.
    try {
      const [act, h, w] = (localStorage.getItem('stoa.club-act') || '').split('|');
      if (act === '1') {
        document.documentElement.setAttribute('data-club-due', '');
        // The line's own height last time at this window width (VB-46: a long club name wraps to two rows).
        if (+h > 0 && +h < 400 && +w === window.innerWidth) document.documentElement.style.setProperty('--mc-h', `${+h}px`);
      }
    } catch {}
    // Home's Your clubs strip (R3-92), its own flag in the same form: Home's frame under the pair holds that room.
    try {
      const [ycr, h, w] = (localStorage.getItem('stoa.ycrh') || '').split('|');
      if (/^[12]\+?$/.test(ycr)) {
        document.documentElement.setAttribute('data-ycrh', ycr);
        if (+h > 0 && +h < 2000 && +w === window.innerWidth) document.documentElement.style.setProperty('--ycrh-h', `${+h}px`);
      }
    } catch {}
    // Under five ratings and not put off with Not now (SPEC-PRE-SPRINT §E): the home keeps the rating strip's room
    // while it loads, so nothing below it moves. The keys are the shared onboarding module's own.
    try {
      const ls = localStorage;
      if (!ls.getItem('stoa.rate-nudge.done') && !(Number(ls.getItem('stoa.rate-nudge.snoozed') || 0) > Date.now()))
        document.documentElement.setAttribute('data-rate-due', '');
    } catch {}
  }
  // Signed out here, but this browser has signed in on stoareads.com before (stoa_seen, set by the sign-in,
  // cleared by Sign out here): try one quiet hand-off, so a member signed in on stoareads.app isn't shown
  // "Sign in". Signed in there, it comes back signed in; if not, straight back to this page, signed out. At
  // most once every 30 minutes (stoa_quiet), and never from the hand-off's own page.
  // Never in one-site mode: the session is already this site's, so the hop would only come straight back.
  else if (has('stoa_seen', '1') && !has('stoa_one_on', '1') && !has('stoa_quiet') && !/^\/session\/?$/.test(location.pathname)) {
    document.cookie = 'stoa_quiet=1; Path=/; SameSite=Lax; Max-Age=1800';
    // Cookies off: the cookie didn't take, so don't loop.
    if (has('stoa_quiet'))
      location.replace(`/api/session/start?to=${encodeURIComponent(location.pathname + location.search)}&quiet=1`);
  }
}
