// The club in a member's own Stoa (PROPOSAL-CLUBS-CONNECTED P1 #2; SPEC-MY-SHELF-AND-CLUBS §3a, §3b, §3e), on
// stoareads.com. Signed in only, and only for someone in a club; everyone else sees nothing new.
//   - Discover: "Your club is reading" at the top, one row per club, at most 2, then "All your clubs" (§3b, §3e).
//   - A book page: "Suggest to {Club}" (or "Suggest to a club" with two or more) under the actions, or "Make this my pick for {club}" while that club has an
//     open own-pick round you haven't picked in (§3a, §3e). One club is one tap; two or more open a short list.
// Reads GET /api/me/clubs-reading (the app's src/my-clubs.js): your own memberships only, nothing about any other
// member. Suggestions never feed ranking or counts (Rhea, §3c), and the strip sits outside the ranked rails.

import { nextLabel } from './clubs-menu.js';

/** At most this many clubs on Discover, then "All your clubs" (§3b). */
export const STRIP_MAX = 2;
/**
 * The one thing kept on this browser for the strip (R3-23): its shape last time, "1", "2" or "2+" (two rows and All
 * your clubs), with its height in pixels at that window width, as "2+|284|375". Never a club or a book.
 * session-state.js reads it before paint and the build's frame (scripts/gallery-browse.mjs, data-ycr-hold) holds that
 * room, so the strip lands without moving Discover.
 */
export const YCR_FLAG = 'stoa.ycr';
/** Home's own flag (R3-92), the same "rows|height|width": Home's column is not Discover's, so its height is its own. */
export const YCR_HOME_FLAG = 'stoa.ycrh';
export const stripShape = (n) => (n > STRIP_MAX ? `${STRIP_MAX}+` : n > 0 ? String(n) : null);
export const stripFlag = (shape, height, width) =>
  shape ? [shape, Math.round(height) || 0, Math.round(width) || 0].join('|') : null;
function remember(flag, key = YCR_FLAG) {
  try {
    if (flag) localStorage.setItem(key, flag);
    else localStorage.removeItem(key);
  } catch {}
}
// Already on screen: the top of the place the strip goes is above the bottom of the window.
const inView = (el) => typeof el?.getBoundingClientRect === 'function' && el.getBoundingClientRect().top < (el.ownerDocument.defaultView?.innerHeight ?? 0);

/** How long a toast stays, with its Undo. */
export const TOAST_MS = 6000;

/** What a strip row says for one club: { line, title?, meta, action: { label, kind } }. Plain text only. */
export function stripRow(c) {
  const meta = `${nextLabel({ next: c.next?.startsAt || null })}.`;
  if (c.round && !c.round.picked)
    return { line: `${c.club}: your own pick`, meta: c.round.theme ? `${c.round.theme.replace(/[.\s]+$/, '')}. ${meta}` : meta, action: { label: 'Pick your book', kind: 'pick' } };
  if (c.reading) return { line: `${c.club} is reading `, title: c.reading.title, cover: c.reading.cover || null, meta, action: { label: 'Open club', kind: 'open' } };
  return { line: `${c.club} is choosing its next book`, meta, action: c.voteId ? { label: 'Vote', kind: 'vote' } : { label: 'Open club', kind: 'open' } };
}

/** Where Open club and Vote go: the club's own pages, /clubs/<clubId>[/votes/<voteId>]. */
export const clubHref = (c, kind) =>
  `/clubs/${encodeURIComponent(c.clubId)}${kind === 'vote' && c.voteId ? `/votes/${encodeURIComponent(c.voteId)}` : ''}`;

/** The book page's action for these clubs: a pick when one club's own-pick round is open and unpicked, else Suggest. */
export function bookAction(clubs) {
  const list = Array.isArray(clubs) ? clubs : [];
  if (!list.length) return null;
  const picking = list.filter((c) => c.round && !c.round.picked);
  if (picking.length === 1) return { kind: 'pick', label: `Make this my pick for ${picking[0].club}`, clubs: picking };
  // Juno (Nov 24): the club by name when there's one, never "my club".
  return { kind: 'suggest', label: list.length === 1 ? `Suggest to ${list[0].club}` : 'Suggest to a club', clubs: list };
}

/**
 * What the book page itself draws under its buttons (F7, UX audit Nov 28): only "Make this my pick for {club}". Suggest to
 * {Club} lives in the book's status sheet (status.js), so the Amazon disclosure sits right under Buy.
 */
export const pageAction = (clubs) => {
  const a = bookAction(clubs);
  return a?.kind === 'pick' ? a : null;
};

/** The toast after a suggestion, from the route's answer. */
export const possessive = (name) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);
export const suggestedLine = (r, status) =>
  status === 409 ? `Already on ${r?.club ? possessive(r.club) : 'that club’s'} shelf.` : `Suggested to ${r?.club || 'your club'}.`;

async function call(method, path, body, fetcher = globalThis.fetch) {
  const r = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, body: j };
}

export async function fetchClubsReading(fetcher = globalThis.fetch) {
  const r = await call('GET', '/api/me/clubs-reading', null, fetcher);
  if (!r.ok) throw new Error('clubs-reading');
  return Array.isArray(r.body.clubs) ? r.body.clubs : [];
}

function el(doc, tag, cls, text) {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/**
 * Your clubs, the one strip: Discover's, above its block, and Home's (R3-92, Juno), right under the Book of the month and
 * Today's book pair, in Home's own column. Each page keeps its own flag and its own held frame.
 */
export function drawStrip(main, clubs) {
  const doc = main.ownerDocument;
  const home = main.classList?.contains('dh-home') || false;
  const key = home ? YCR_HOME_FLAG : YCR_FLAG;
  const hold = main.querySelector('[data-ycr-hold]');
  if (!clubs.length) {
    hold?.remove();
    remember(null, key);
    return null;
  }
  if (doc.querySelector('[data-club-strip]')) return null;
  const shape = stripShape(clubs.length);
  remember(stripFlag(shape, 0, 0), key); // the shape now; its height once drawn
  const all = home ? null : main.querySelector('#dz-all');
  // Home: the strip goes where its frame is, after the hero block (R3-96): Today's line, else the hero itself (the
  // disclosure moved to the foot of Home, Dec 1). Only one that is drawn: a stale month hides the line (html[data-botm-stale]), and a hidden one
  // measures 0 wide, so the strip saved a height far too tall for the next visit's hold (Vera B, #633).
  const shown = (e) => !!e && (typeof e.getClientRects !== 'function' || e.getClientRects().length > 0);
  const after = home ? ['[data-td-line]', '.dh-hero'].map((s) => main.querySelector(s)).find(shown) || null : null;
  // No room held (the first visit, or a new browser): a strip that would land on screen after it has painted is not put
  // there. It is drawn under the first screen this visit, on Discover (#627) and on Home (R3-94), and the next visit
  // holds its room from first paint (Juno, R3-23). Below the screen it draws now.
  const held = !!hold && doc.documentElement.hasAttribute(home ? 'data-ycrh' : 'data-ycr');
  const below = home ? after && after.getBoundingClientRect().bottom : null;
  const wait = !held && (home ? below == null || below < (doc.defaultView?.innerHeight ?? 0) : inView(all));
  const sec = el(doc, 'section', home ? 'w sec ycr' : 'dz-s ycr');
  sec.setAttribute('data-club-strip', '');
  sec.setAttribute('aria-labelledby', 'ycr-h');
  const h = el(doc, 'h2', 'sh', 'Your clubs');
  h.id = 'ycr-h';
  const ul = el(doc, 'ul', 'ycr-l');
  for (const c of clubs.slice(0, STRIP_MAX)) {
    const row = stripRow(c);
    const li = el(doc, 'li', 'ycr-r');
    if (row.cover) {
      const img = Object.assign(el(doc, 'img', 'ycr-c'), { src: row.cover, alt: '', width: 40, height: 60, loading: 'lazy', decoding: 'async' });
      img.addEventListener('error', () => img.remove());
      li.append(img);
    }
    const txt = el(doc, 'div', 'ycr-t');
    const p = el(doc, 'p', 'ycr-line', row.line);
    if (row.title) p.append(el(doc, 'cite', null, row.title));
    txt.append(p);
    txt.append(el(doc, 'p', 'ycr-m', row.meta));
    li.append(txt);
    let go;
    if (row.action.kind === 'pick') {
      // Acts on this page: a button that takes you to Discover's search.
      go = Object.assign(el(doc, 'button', 'ycr-a', row.action.label), { type: 'button' });
      go.addEventListener('click', () => {
        const q = doc.querySelector('#main form[role="search"] input');
        if (q) {
          q.scrollIntoView({ block: 'center' });
          q.focus();
        }
      });
    } else {
      // Goes somewhere: a link (Juno) to the club's own address, which opens that club with no switch (App builder A).
      go = Object.assign(el(doc, 'a', 'ycr-a', row.action.label), { href: clubHref(c, row.action.kind) });
    }
    li.append(go);
    ul.append(li);
  }
  sec.append(h, ul);
  if (clubs.length > STRIP_MAX) {
    sec.append(Object.assign(el(doc, 'a', 'ycr-all', 'All your clubs'), { href: '/clubs' }));
  }
  // Under the h1 and the search, above Ways in (Juno): the page keeps its title, and the strip sits outside the rails.
  const win = doc.defaultView;
  const measure = () => {
    if (typeof sec.getBoundingClientRect === 'function' && win) remember(stripFlag(shape, sec.getBoundingClientRect().height, win.innerWidth), key);
  };
  const place = () => {
    if (all) all.prepend(sec);
    else if (after) after.after(sec);
    else main.append(sec);
  };
  if (wait) {
    // Drawn out of the flow and unseen at the strip's own width, only to learn its height for the next visit's frame.
    hold?.remove();
    if (!all && !after) return null; // nowhere it belongs on this page
    sec.setAttribute('aria-hidden', 'true');
    sec.removeAttribute('data-club-strip');
    Object.assign(sec.style, { position: 'absolute', visibility: 'hidden', width: `${(all || after).getBoundingClientRect().width}px` });
    place();
    measure();
    sec.remove();
    // A first visit still shows the club (Vera B's Nov 21 walk; Juno, R3-92 and R3-94): the strip goes in front of the
    // first section that starts under the window as it is scrolled now (Discover's block, or Home's sections after the
    // pair), or after the last one when they run on under it. Nothing on screen moves. With nothing off screen it waits
    // for the next visit, as before.
    const vh = win?.innerHeight ?? 0;
    const rect = (e) => (typeof e.getBoundingClientRect === 'function' ? e.getBoundingClientRect() : null);
    const pool = [];
    if (all) pool.push(...all.children);
    else for (let e = after.nextElementSibling; e; e = e.nextElementSibling) pool.push(e);
    const under = vh > 0 ? pool.find((e) => (rect(e)?.top ?? -1) >= vh) : null;
    const runsOn =
      vh > 0 && (all ? ((r) => r.top + r.height > vh)(all.getBoundingClientRect()) : pool.some((e) => (rect(e)?.bottom ?? 0) > vh));
    if (!under && !runsOn) return null;
    sec.removeAttribute('aria-hidden');
    sec.setAttribute('data-club-strip', '');
    Object.assign(sec.style, { position: '', visibility: '', width: '' });
    if (under) under.before(sec);
    else if (all) all.append(sec);
    else pool.at(-1).after(sec);
    return sec;
  }
  if (held) hold.replaceWith(sec);
  else {
    hold?.remove();
    place();
  }
  measure();
  return sec;
}

/** The book this page is about, as the routes take it. */
export function pageBook(doc) {
  const save = doc.querySelector('.bk-acts a[href*="/save/"]')?.getAttribute('href') || '';
  const id = save.match(/\/save\/([a-z0-9-]{1,80})/)?.[1] || null;
  const title = doc.querySelector('.bk-h h1')?.textContent.trim() || '';
  const authors = [...doc.querySelectorAll('.bk-h .by a')].map((a) => a.textContent.trim()).filter(Boolean);
  const year = Number(doc.querySelector('.bk-h .by')?.textContent.match(/(\d{4})\s*$/)?.[1]) || undefined;
  return title ? { id, title, authors, year } : null;
}

/** The book page's Suggest or pick, under the actions. */
export function drawBookAction(doc, clubs, { fetcher = globalThis.fetch, setTimer = setTimeout } = {}) {
  const acts = doc.querySelector('.bk-acts');
  const book = pageBook(doc);
  const act = pageAction(clubs);
  if (!acts || !book || !act || doc.querySelector('[data-club-act]')) return null;
  const box = el(doc, 'div', 'mc');
  box.setAttribute('data-club-act', '');
  const btn = Object.assign(el(doc, 'button', 'mc-b', act.label), { type: 'button' });
  const list = el(doc, 'ul', 'mc-l');
  list.hidden = true;
  list.id = 'mc-l';
  const status = el(doc, 'p', 'mc-s');
  status.setAttribute('role', 'status');
  let timer = null;
  const say = (text, undo) => {
    status.textContent = text;
    if (undo) {
      const u = Object.assign(el(doc, 'button', 'mc-u', 'Undo'), { type: 'button' });
      u.addEventListener('click', async () => {
        u.disabled = true;
        const line = await undo();
        say(line);
      });
      status.append(' ', u);
    }
    clearTimeout(timer);
    timer = setTimer(() => (status.textContent = ''), TOAST_MS);
  };
  const forBook = { title: book.title, authors: book.authors };
  const withId = (memberId) => (book.id ? { memberId, pickId: book.id } : { memberId, book: forBook });

  const suggest = async (c) => {
    let r = await call('POST', '/api/me/suggest', withId(c.memberId), fetcher);
    if (!r.ok && r.status === 400 && book.id) r = await call('POST', '/api/me/suggest', { memberId: c.memberId, book: forBook }, fetcher);
    if (r.ok)
      say(suggestedLine(r.body, r.status), async () => {
        const u = await call('DELETE', `/api/me/suggest/${encodeURIComponent(r.body.bookId)}`, { memberId: c.memberId }, fetcher);
        return u.ok ? `Taken back from ${c.club}.` : u.body.error || 'We couldn’t undo that.';
      });
    else if (r.status === 409) {
      say(suggestedLine(r.body, 409));
      if (act.clubs.length === 1) held();
    }
    else say(r.body.error || 'We couldn’t suggest that. Try again.');
  };

  const pick = async (c) => {
    let r = await call('PUT', '/api/me/rounds/pick', withId(c.memberId), fetcher);
    if (!r.ok && r.status === 400 && book.id) r = await call('PUT', '/api/me/rounds/pick', { memberId: c.memberId, book: forBook }, fetcher);
    if (!r.ok) return say(r.body.error || 'We couldn’t set your pick. Try again.');
    // "This is my pick" also puts the book on Next up; a book already on My Shelf stays where it is (no Undo then).
    const n = await call('POST', '/api/me/books', { title: book.title, authors: book.authors, year: book.year }, fetcher);
    c.round = { ...(c.round || {}), picked: true };
    btn.remove();
    if (n.ok && !n.body.existing && n.body.book?.id)
      say(`Your pick for ${c.club}. Added to your Next up.`, async () => {
        const u = await call('DELETE', `/api/me/books/${encodeURIComponent(n.body.book.id)}`, null, fetcher);
        return u.ok ? `Your pick for ${c.club}. Taken off your Next up.` : 'We couldn’t undo that.';
      });
    else say(`Your pick for ${c.club}.`);
  };

  const run = (c) => (act.kind === 'pick' ? pick(c) : suggest(c));
  // Every club holds it: the button says so, disabled, and opens nothing (Juno, #721; as My Shelf's sheet).
  const held = () => {
    btn.disabled = true;
    btn.removeAttribute('aria-expanded');
    btn.classList.add('mc-held');
    btn.innerHTML = CHECK_SVG;
    btn.append(act.clubs.length === 1 ? `On ${possessive(act.clubs[0].club)} shelf` : 'On your clubs’ shelves');
  };
  const where = () =>
    call('GET', `/api/me/suggest/where?title=${encodeURIComponent(book.title)}`, null, fetcher).then((r) =>
      r.ok && Array.isArray(r.body.memberIds) ? r.body.memberIds : [],
    );
  if (act.clubs.length === 1) {
    // One club that has the book already: no "Suggest to {Club}" over a note that it's there (Vera, live pass on #712).
    if (act.kind === 'suggest')
      where()
        .then((ids) => ids.includes(act.clubs[0].memberId) && held())
        .catch(() => {});
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await run(act.clubs[0]);
      } finally {
        if (!btn.classList.contains('mc-held')) btn.disabled = false;
      }
    });
  } else {
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', list.id);
    for (const c of act.clubs) {
      const li = el(doc, 'li');
      // Juno's picker (Nov 24): the club's tile and name in a 44px row; one that has the book says so, disabled.
      const b = Object.assign(el(doc, 'button', 'mc-c'), { type: 'button' });
      b.dataset.member = c.memberId;
      const text = el(doc, 'span', 'mc-x');
      text.append(el(doc, 'span', 'mc-n', c.club));
      b.append(clubTileEl(doc, c), text);
      b.addEventListener('click', async () => {
        list.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        await run(c);
        btn.focus?.();
      });
      li.append(b);
      list.append(li);
    }
    // Which clubs have it already, asked once, before the list opens.
    if (act.kind === 'suggest')
      where()
        .then((ids) => {
          for (const id of ids) {
            const b = list.querySelector(`button[data-member="${globalThis.CSS?.escape ? CSS.escape(id) : id}"]`);
            const c = act.clubs.find((x) => x.memberId === id);
            if (b && c) onShelfMark(doc, b, c);
          }
          if (list.querySelectorAll('button.mc-c:not([disabled])').length === 0) held();
        })
        .catch(() => {});
    btn.addEventListener('click', () => {
      list.hidden = !list.hidden;
      btn.setAttribute('aria-expanded', String(!list.hidden));
      if (!list.hidden) list.querySelector('button')?.focus();
    });
  }
  box.append(btn, list, status);
  acts.after(box);
  return box;
}

/** A club's tile: its own image (this site's path only), or its initial. */
export function clubTileEl(doc, c) {
  const own = typeof c.image === 'string' && c.image.startsWith('/') && !/^\/[\/\\]/.test(c.image);
  const t = own
    ? Object.assign(el(doc, 'img', 'mc-t'), { src: c.image, alt: '', width: 32, height: 32, decoding: 'async' })
    : el(doc, 'span', 'mc-t', String(c.club || '?').trim().charAt(0).toUpperCase());
  t.setAttribute('aria-hidden', 'true');
  return t;
}

/** A picker row whose club already has the book: a check and "On {Club}'s shelf", disabled, still listed (Juno). */
const CHECK_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function onShelfMark(doc, b, c) {
  b.disabled = true;
  const has = el(doc, 'span', 'mc-has');
  has.innerHTML = CHECK_SVG;
  has.append(`On ${possessive(c.club)} shelf`);
  (b.querySelector('.mc-x') || b).append(has);
}

/** Wires whichever of the two this page has. Called by site.js only when signed in. */
export async function initMyClubs(doc = document, opts = {}) {
  const main = doc.querySelector('main[data-discover], main.dh-home');
  const bookPage = doc.querySelector('.bk-acts');
  if (!main && !bookPage) return;
  let clubs;
  try {
    clubs = await fetchClubsReading(opts.fetcher);
  } catch {
    main?.querySelector('[data-ycr-hold]')?.remove(); // the flag stays: one failed read says nothing about the clubs
    doc.documentElement?.removeAttribute('data-club-due');
    return; // nothing new rather than a broken strip; the header's Clubs still works
  }
  // Remembered for the next page's first paint (session-state.js data-club-due): a book page keeps the club line's room.
  try {
    localStorage.setItem('stoa.club-act', pageAction(clubs) ? '1' : '0');
  } catch {}
  if (!pageAction(clubs)) doc.documentElement?.removeAttribute('data-club-due');
  if (main) drawStrip(main, clubs, opts);
  if (!clubs.length) return;
  if (!bookPage) return;
  // Not held this paint (a first visit, no flag yet): a line drawn on screen would move the page, so it waits for the next
  // visit's held room, as Home's clubs strip does (R3-92). Below the fold, or scrolled past, it is drawn now (R3-42, Juno).
  const held = doc.documentElement?.hasAttribute?.('data-club-due');
  const r = typeof bookPage.getBoundingClientRect === 'function' ? bookPage.getBoundingClientRect() : null;
  const vh = doc.defaultView?.innerHeight ?? 0;
  const w = doc.defaultView?.innerWidth;
  let h = 0;
  if (!held && r && r.bottom > 0 && r.bottom < vh) {
    // Not drawn this visit; its height is still measured, in a zero-height probe that moves nothing, so the next visit
    // holds the right room even when a long club name wraps the label to two rows (VB-46, Juno).
    const act = pageAction(clubs);
    if (!act || typeof bookPage.after !== 'function') return;
    const probe = el(doc, 'div', 'mc mc-probe');
    probe.setAttribute('aria-hidden', 'true');
    probe.append(el(doc, 'span', 'mc-b', act.label));
    bookPage.after(probe);
    h = Math.round(probe.scrollHeight);
    probe.remove();
  } else {
    const box = drawBookAction(doc, clubs, opts);
    h = box && typeof box.getBoundingClientRect === 'function' ? Math.round(box.getBoundingClientRect().height) : 0;
  }
  // Its own height at this window width, as "1|64|320", never a club or a book: the same shape as the Discover strip's flag.
  if (h > 0 && h < 400 && w > 0)
    try {
      localStorage.setItem('stoa.club-act', `1|${h}|${w}`);
    } catch {}
}

/**
 * S3 (Juno's audit): My Shelf's Your clubs, a row near the top, each club its image (or its initial) and its name, a link
 * to its club, from the same feed as Discover's strip (GET /api/me/clubs-reading). It wraps to a
 * second line when the clubs don't fit. No clubs, no row.
 */
export function clubsRow(clubs, doc = globalThis.document) {
  const seen = new Set();
  const list = (Array.isArray(clubs) ? clubs : []).filter((c) => c?.clubId && c.club && !seen.has(c.clubId) && seen.add(c.clubId));
  if (!list.length) return null;
  const nav = el(doc, 'nav', 'lib-clubs lib-clubs-row');
  nav.setAttribute('aria-labelledby', 'lib-clubs-h');
  const head = el(doc, 'h2', 'lib-clubs-h', 'Your clubs');
  head.id = 'lib-clubs-h';
  const ul = el(doc, 'ul', 'lib-clubs-l');
  for (const c of list) {
    const a = el(doc, 'a', 'lib-club');
    a.href = `/clubs/${encodeURIComponent(c.clubId)}`;
    // Only this site's own image path (the app's /api/brand/club/…), never another host.
    const own = typeof c.image === 'string' && c.image.startsWith('/') && !/^\/[\/\\]/.test(c.image);
    const mark = own ? Object.assign(el(doc, 'img', 'lib-club-i'), { src: c.image, alt: '', width: 40, height: 40, decoding: 'async' }) : el(doc, 'span', 'lib-club-i', String(c.club).trim().charAt(0).toUpperCase());
    mark.setAttribute('aria-hidden', 'true');
    a.append(mark, el(doc, 'span', 'lib-club-n', c.club));
    const li = el(doc, 'li');
    li.append(a);
    ul.append(li);
  }
  nav.append(head, ul);
  return nav;
}

/**
 * My Shelf's "Suggest to {Club}" (shared/library/club-suggest.js; Juno, Nov 24): the library's `clubSuggest`, on the same
 * routes as the book page's. `clubs` is the list fetchClubsReading gave, or a promise of it.
 */
export function comClubSuggest(clubs, fetcher = globalThis.fetch) {
  return {
    list: async () => (await clubs) || [],
    where: async (book) => {
      const r = await call('GET', `/api/me/suggest/where?title=${encodeURIComponent(book.title)}`, null, fetcher);
      return new Set(r.ok && Array.isArray(r.body.memberIds) ? r.body.memberIds : []);
    },
    send: (book, c) =>
      call('POST', '/api/me/suggest', { memberId: c.memberId, book: { title: book.title, authors: book.authors, isbn: book.isbn, coverUrl: book.coverUrl, openLibraryKey: book.openLibraryKey } }, fetcher),
    undo: (c, bookId) => call('DELETE', `/api/me/suggest/${encodeURIComponent(bookId)}`, { memberId: c.memberId }, fetcher),
  };
}
