// "Your clubs" from the header (SPEC-CLUBS-MENU): "Clubs" stays a link into the club you're in, and the chevron beside
// it opens the list of your clubs. It drops under the link on a wide screen and opens in place in the phone menu. The
// rows are the app's "Your clubs" (public/clubs.js clubSwitcher): the current club first, then the others by name.
// Each row has the club's initial, its name, its next date in its own time zone, and "Current" as plain text. After
// the clubs come the ways to another club. One module for stoareads.com and the app shell. The host passes how to
// read its clubs (GET /api/me/clubs) and how to switch (POST /api/me/switch). Nothing is fetched until a reader shows
// intent: a pointer or focus on the chevron, a touch, or the phone menu opening. It never spins for good (Seph's P0,
// Nov 13): past CLUBS_DEADLINE the list says it couldn't load, with Try again and a link to your clubs.

/** How long the list waits for your clubs before it offers Try again (Seph's P0 via Atlas, Vera's pass, Nov 13). */
export const CLUBS_DEADLINE = 3000;

/** The ways to another club, after the clubs, in the app sheet's order. */
export const WAYS_ON = [
  { href: '/clubs/new', label: 'Start a club' },
  { href: '/explore', label: 'Explore clubs' },
  { href: '/clubs/join', label: 'Join with an invite link' },
];

/** "Next: Nov 18" in the club's own time zone, or "Nothing planned yet" (the app's nextLabel, word for word). */
export function nextLabel(c) {
  if (!c || !('next' in c)) return '';
  if (!c.next) return 'Nothing planned yet';
  try {
    return `Next: ${new Date(c.next).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: c.timezone || undefined })}`;
  } catch {
    return `Next: ${new Date(c.next).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  }
}

/** The clubs in the list's order: the one you're in first, then the others by name (as the app orders them). */
export function clubOrder(clubs) {
  const ok = (Array.isArray(clubs) ? clubs : []).filter((c) => c && typeof c.club === 'string' && c.memberId != null);
  return [...ok.filter((c) => c.current)].concat(ok.filter((c) => !c.current).sort((a, b) => a.club.localeCompare(b.club, 'en', { sensitivity: 'base' })));
}

const initial = (name) => (String(name).trim()[0] || '?').toUpperCase();

/**
 * Draws "Your clubs" into `box`. `state` is { clubs } once they are here, { loading: true }, { failed: true }, or
 * { signedOut: true } when the app no longer knows this browser's session (a 401). `id` prefixes the heading and status
 * ids. Returns nothing. `onSwitch(club, row)` runs for another club's row, and `onRetry()` for Try again once loading
 * failed. `signIn` is the host's Sign in address.
 */
export function drawClubs(box, state, { id = 'cm', onSwitch = () => {}, onRetry = () => {}, here = '/clubs', homeOf = () => here, signIn = '/login' } = {}) {
  const doc = box.ownerDocument;
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const head = el('h2', 'cm-h', 'Your clubs');
  head.id = `${id}-h`;
  const parts = [head];
  if (state.loading) parts.push(el('p', 'cm-note', 'Loading your clubs'));
  else if (state.signedOut) {
    // A session the app no longer knows is a sign-in that ended, never a load that failed: Try again could never work
    // (Seph's P0, Nov 15). The page signs itself out too (the host's onSignedOut).
    parts.push(el('p', 'cm-note', 'You’re signed out.'));
    const ul = el('ul', 'cm-ways cm-again');
    const li = el('li');
    li.append(Object.assign(el('a', 'cm-way', 'Sign in'), { href: signIn }));
    ul.append(li);
    parts.push(ul);
  } else if (state.failed) {
    // Never a dead end: try again here, or open your clubs on their own page.
    parts.push(el('p', 'cm-note', 'We couldn’t load your clubs.'));
    const ul = el('ul', 'cm-ways cm-again');
    const again = Object.assign(el('button', 'cm-way cm-try', 'Try again'), { type: 'button' });
    again.addEventListener('click', () => onRetry());
    const mine = Object.assign(el('a', 'cm-way', 'Open your clubs'), { href: here });
    for (const w of [again, mine]) {
      const li = el('li');
      li.append(w);
      ul.append(li);
    }
    parts.push(ul);
  }
  else {
    const clubs = clubOrder(state.clubs);
    if (!clubs.length) parts.push(el('p', 'cm-note', 'You’re not in a club yet.'));
    else {
      const ul = el('ul', 'cm-list');
      ul.setAttribute('aria-labelledby', head.id);
      for (const c of clubs) {
        const li = el('li');
        // The club you're in opens its space; another club's row switches to it (a POST, never a GET).
        const row = c.current ? Object.assign(el('a', 'cm-row'), { href: homeOf(c) }) : Object.assign(el('button', 'cm-row'), { type: 'button' });
        if (c.current) row.setAttribute('aria-current', 'true');
        else row.addEventListener('click', () => onSwitch(c, row));
        // C2 (Juno's audit): the club's photo or logo where it has one (only this site's own address), else its initial.
        const img = typeof c.image === 'string' && c.image.startsWith('/') && !/^\/[\/\\]/.test(c.image);
        const ini = img
          ? Object.assign(doc.createElement('img'), { className: 'cm-i cm-img', src: c.image, alt: '', width: 32, height: 32 })
          : el('span', 'cm-i', initial(c.club));
        ini.setAttribute('aria-hidden', 'true');
        const name = el('span', 'cm-n');
        name.append(el('span', 'cm-club', c.club));
        const next = nextLabel(c);
        if (next) name.append(el('span', 'cm-next', next));
        row.append(ini, name);
        if (c.current) row.append(el('span', 'cm-cur', 'Current'));
        li.append(row);
        ul.append(li);
      }
      parts.push(ul);
    }
  }
  const status = el('p', 'cm-err');
  status.id = `${id}-s`;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const ways = el('ul', 'cm-ways');
  for (const w of WAYS_ON) {
    const li = el('li');
    li.append(Object.assign(el('a', 'cm-way', w.label), { href: w.href }));
    ways.append(li);
  }
  parts.push(status, ways);
  box.replaceChildren(...parts);
  box.setAttribute('aria-labelledby', head.id);
}

/**
 * Wires one chevron and its list. `load()` resolves to the clubs (the host's GET /api/me/clubs), asked for once per page
 * and shared between both lists. `switchTo(club)` resolves once the server has switched (the host's POST /api/me/switch);
 * then the page loads that club's home (`homeOf(club)`, else `here`) in full, so the other club's name and colors come with it. `inline`: the phone menu's list,
 * which opens in place and closes only from its own chevron or when `others` opens (Genres). `load(true)` asks again
 * after a failure. Past `deadline` ms the list stops waiting and offers Try again. Returns { warm, close, show }.
 */
export function wireClubsMenu(button, panel, { load, switchTo, here = '/clubs', homeOf = () => here, inline = false, id = 'cm', assign = (u) => panel.ownerDocument.defaultView.location.assign(u), others = [], deadline = CLUBS_DEADLINE, signIn = '/login', onSignedOut = () => {} } = {}) {
  if (!button || !panel) return null;
  const doc = panel.ownerDocument;
  let state = { loading: true };
  let switching = false;
  let signOutOnClose = false;
  const signOut = () => {
    signOutOnClose = false;
    try {
      onSignedOut();
    } catch {}
  };
  const draw = () => drawClubs(panel, state, { id, here, homeOf, onSwitch, onRetry, signIn: typeof signIn === 'function' ? signIn() : signIn });
  const onSwitch = async (club, row) => {
    if (switching) return;
    switching = true;
    // While it waits the row says so and is disabled; nothing moves (the name stays on its line, the row its height).
    const name = row.querySelector('.cm-club');
    const was = name.textContent;
    name.textContent = `Opening ${was}`;
    // aria-disabled, not disabled: a disabled button would drop focus to the page, and Esc would then miss the list.
    row.setAttribute('aria-disabled', 'true');
    const status = panel.querySelector('.cm-err');
    status.textContent = '';
    try {
      await switchTo(club);
      assign(homeOf(club));
    } catch (e) {
      name.textContent = was;
      row.removeAttribute('aria-disabled');
      status.textContent = (e && e.message) || 'We couldn’t open that club. Try again.';
      switching = false;
    }
  };
  draw();
  let asked = null;
  let tries = 0;
  // One ask at a time, shared by every intent. A host's load that never settles still ends here: past the deadline the
  // list says it couldn't load, and a failure is forgotten, so Try again (or the next intent) asks afresh.
  const ask = () => {
    const fresh = tries++ > 0;
    const win = doc.defaultView || globalThis;
    let timer;
    const late = new Promise((_, no) => {
      timer = win.setTimeout(() => no(new Error('late')), deadline);
    });
    const mine = Promise.race([Promise.resolve(fresh).then(load), late])
      .then(
        (clubs) => (state = { clubs: Array.isArray(clubs) ? clubs : [] }),
        (e) => {
          if (asked === mine) asked = null;
          state = e?.signedOut ? { signedOut: true } : { failed: true };
          // Open, the list keeps saying so until it closes (the header's Clubs goes with the page's signed-in look,
          // so signing out now would take the list away mid-read, Juno); closed, the page signs out at once.
          if (e?.signedOut) {
            if (open()) signOutOnClose = true;
            else signOut();
          }
        },
      )
      .finally(() => win.clearTimeout(timer))
      .then(() => {
        const focused = panel.contains(doc.activeElement);
        draw();
        if (focused && !panel.hidden) rows()[0]?.focus({ preventScroll: true });
      });
    return mine;
  };
  const warm = () => (asked ||= ask());
  function onRetry() {
    if (asked) return;
    state = { loading: true };
    // Focus stays in the list while it asks again: on its heading's note, then on the first row once it's drawn.
    const focused = panel.contains(doc.activeElement);
    draw();
    if (focused) panel.querySelector('.cm-way')?.focus({ preventScroll: true });
    warm();
  }
  const rows = () => [...panel.querySelectorAll('.cm-row, .cm-way')];
  const open = () => !panel.hidden;
  const close = (focus) => {
    if (!open()) return;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus({ preventScroll: true });
    if (signOutOnClose) signOut();
  };
  const show = () => {
    for (const o of others) o.removeAttribute?.('open'); // only one of Clubs and Genres open at a time
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    // Reopening after a failure asks again, from "Loading your clubs"; signed out, the list keeps saying so.
    if (state.failed) onRetry();
    else warm();
    // No focus ring on a tap; the keyboard still gets one (:focus-visible).
    rows()[0]?.focus({ preventScroll: true, focusVisible: false });
  };
  button.addEventListener('click', () => (open() ? close(false) : show()));
  for (const t of ['pointerenter', 'focus']) button.addEventListener(t, warm, { once: true });
  button.addEventListener('touchstart', warm, { once: true, passive: true });
  for (const o of others) o.addEventListener?.('toggle', () => o.open && close(false));
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const all = rows();
      const at = all.indexOf(doc.activeElement);
      const to = e.key === 'ArrowDown' ? Math.min(at + 1, all.length - 1) : Math.max(at - 1, 0);
      if (all[to]) {
        e.preventDefault();
        all[to].focus();
      }
    }
  });
  if (!inline) {
    button.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close(true);
    });
    doc.addEventListener('pointerdown', (e) => {
      if (open() && !panel.contains(e.target) && !button.contains(e.target)) close(false);
    });
    // Tabbing past the end closes it.
    panel.addEventListener('focusout', (e) => {
      if (e.relatedTarget && !panel.contains(e.relatedTarget) && e.relatedTarget !== button) close(false);
    });
  }
  return { warm, close: () => close(false), show };
}

/**
 * The host's calls on stoareads.com and in the app shell: same-origin, with the session cookie, and never a club
 * header (your clubs are the account's, not one club's). The GET gives up past `deadline` and tries once more on a
 * network error inside it.
 */
export async function fetchClubs(fetcher = globalThis.fetch, { deadline = CLUBS_DEADLINE } = {}) {
  const stop = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = stop ? setTimeout(() => stop.abort(), deadline) : null;
  const get = () => fetcher('/api/me/clubs', stop ? { credentials: 'same-origin', signal: stop.signal } : { credentials: 'same-origin' });
  try {
    let r;
    try {
      r = await get();
    } catch (e) {
      if (stop?.signal.aborted) throw e;
      r = await get();
    }
    // 401: the app doesn't know this session (it ended, or only the signed-in hint is left). Not a failure to retry.
    if (r.status === 401) throw Object.assign(new Error('signed out'), { signedOut: true });
    if (!r.ok) throw new Error('clubs');
    const j = await r.json();
    return Array.isArray(j?.clubs) ? j.clubs : [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}
export async function postSwitch(club, fetcher = globalThis.fetch) {
  const r = await fetcher('/api/me/switch', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memberId: club.memberId }) });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(typeof j.error === 'string' && j.error ? j.error : 'We couldn’t open that club. Try again.');
  }
}
