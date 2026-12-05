// My books on stoareads.com (SPEC-LIBRARY L4): the shared library module (shared/library/, served at /library/) with
// this site's side of it. Every read and write is the member's own /api/me/books, which the Worker forwards to the app
// over the service binding (R3), the same routes "I've read it" and the rating strip use. Covers, book pages and the
// "Add a book" search come from this site's own catalog; a book that isn't in it keeps its typeset cover and opens in
// the app. Nothing here is cached or kept on this browser except the library's own hint count.

import { library } from './library/library.js';
import { spineTitle } from './library/shelf/shelf.js';
import { coverBox, coverSrc, toneClass } from './cover-box.js';
// From search-core.js, not search.js: the shelf needs this one function, not the search page's modules (speed-app).
import { booksById } from './search-core.js';
import { lookFor } from './look.js';
import { tileFor, fitLeads } from './discover-for-you.js';

const APP = (document.querySelector('meta[name="stoa-app"]')?.content ?? 'https://stoareads.app').replace(/\/+$/, '');
const ME = '/api/me/books';
/** My Shelf's own read of the list: ?page=1 tells the app this is the page that shows "Your shelf is now public", so
 * only here (and Settings) is a member's page made. Every other read of /api/me/books makes nothing (Forge on app #704). */
export const SHELF_READ = `${ME}?page=1`;
const at = (id) => `${ME}/${encodeURIComponent(id)}`;
let signedOut = () => {}; // site.js's signOutHere: a lapsed session shows the signed-out page instead

/** The answer session-state.js started for this url as the page began, taken once; null when there is none. */
export function early(url, w = globalThis.window) {
  if (!w) return null;
  const all = (w.__stoaEarly ??= {}); // if shelf-early.js has not run yet, it now never asks
  const p = all?.[url];
  if (!p) return null;
  delete all[url];
  return p;
}

async function send(method, path, body) {
  const res = (method === 'GET' && !body && (await early(path))) || await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    signedOut();
    throw new Error('Signed out');
  }
  if (!res.ok) throw new Error(String(res.status));
  return res.status === 204 ? {} : res.json();
}

// ---- This site's catalog, matched the way the app matches a book on a list: title in any case, and the authors ----
/** "title\n[authors]" (site.js bookKey). */
export const keyOf = (b) => `${String(b.title || '').toLowerCase()}\n${JSON.stringify(b.authors || [])}`;
const json = (url) => Promise.resolve(early(url)).then((r) => r || fetch(url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
let rows = null; // app-books.json: every row has a /book/<id>/ page
const catalogRows = () => (rows ??= json('/app-books.json').then((d) => d.rows).catch(() => []));
let ids = null; // key -> this site's book id
const catalogIds = () => (ids ??= catalogRows().then((r) => new Map(r.map(([id, title, authors]) => [keyOf({ title, authors }), id]))));
let long = null;
const longTitles = () => {
  if (long) return long;
  try {
    long = new Set(JSON.parse(document.getElementById('sh-long')?.textContent || '[]'));
  } catch {
    long = new Set();
  }
  return long;
};
const ours = new Map(); // key -> { id, src, subjects } for books in this site's catalog
const rawLook = new Map(); // catalog id -> its look row as look.json has it, for For you's cards (tileFor)

let index = null; // search-index.json, only when the look file below fails
const indexFile = () => (index ??= json('/search-index.json'));
let look = null; // search/look.json: the shelf books' cover, subjects and first label, in one file (speed-app)
let lookH = null; // its build hash, so a search-only book's shard (look.js) is from the same build
const lookFile = () => (look ??= json('/search/look.json').then((d) => ((lookH = d.h || null), d.look || null)).catch(() => null));
// How long the shelf waits for covers and subject tones before it draws with what it has; the rest fills in when they
// come (speed-app, sprint 6: on a slow phone the lookup is ~165 small files and held the first draw for 5 s).
export const LOOK_WAIT = 600;
// Shelf v3 draws once, with the covers and tones (below); if the files stall without failing on a bad connection, it
// draws after LOOK_CAP with what is in, spines without covers, and never again late (Forge on #539).
export const LOOK_CAP = 4000;
/** True once `p` settles within `ms`, false if `ms` passes first. */
export const within = (p, ms, later = (f, t) => setTimeout(f, t)) =>
  Promise.race([p.then(() => true), new Promise((done) => later(() => done(false), ms))]);
/** Something the reader is in the middle of, which a redraw would drop: a drag, or an open sheet (B on the redraw). */
export const BUSY = '.s3-dragging, .lib-dragging, dialog[open]';
/**
 * Draws the shelf again with the covers and tones that came after the first draw, once the reader isn't mid-drag or in a
 * sheet. Under .lib-late the tones ease in from the plain one (shelf.css, Juno); only for this draw, never the first.
 */
export function drawLate(site, doc = globalThis.document, later = (f, ms) => setTimeout(f, ms)) {
  if (doc.querySelector(BUSY)) return later(() => drawLate(site, doc, later), 400);
  const slot = doc.querySelector('[data-library]');
  slot?.classList.add('lib-late');
  site.redraw?.();
  later(() => slot?.classList.remove('lib-late'), 600);
}

const looked = new Set(); // catalog ids whose row was asked for already
/** Fills `ours` for the books given: their page, cover and subject tone from the search index's rows. */
async function lookUp(books, idOf = null) {
  const map = await catalogIds();
  const want = [];
  for (const b of books) {
    const id = idOf ? idOf(b) : map.get(keyOf(b));
    if (!id) continue;
    if (!ours.has(keyOf(b))) ours.set(keyOf(b), { id, src: '', subjects: [], label: null });
    if (!looked.has(id)) want.push(id), looked.add(id);
  }
  if (!want.length) return;
  const base = await lookFile();
  // A search-only book on the shelf: its entry is in a small shard, not look.json (look.js; Forge, Nov 21).
  const all = base && (await lookFor(base, want, json, lookH));
  if (all) {
    for (const o of ours.values()) {
      const r = all[o.id];
      if (r) rawLook.set(o.id, r);
      if (r) Object.assign(o, { src: coverSrc(r[0] || ''), subjects: r[1] || [], label: r[2] || null });
    }
    return;
  }
  try {
    // Without the look file: search's id and row files, a few per book.
    const rows = await booksById(await indexFile(), want, json);
    for (const o of ours.values()) {
      const r = rows.get(o.id);
      if (r) Object.assign(o, { src: coverSrc(r.cover || ''), subjects: r.subjects || [], label: r.labels?.[0] || null });
    }
  } catch {} // covers stay typeset; pages still link
}

// A member's own cover is shown only from the hosts this site's CSP already allows; anything else stays typeset.
const COVER_HOSTS = /^https:\/\/(?:covers\.openlibrary\.org|archive\.org|[a-z0-9-]+\.us\.archive\.org|books\.google\.com)\//;
const ownCover = (b) => (typeof b.coverUrl === 'string' && COVER_HOSTS.test(b.coverUrl) ? b.coverUrl : '');

/** A search or /best row as the book the app's list takes: title, authors, year, and a cover from an allowed host. */
const asBook = (r) => {
  const src = coverSrc(r.cover || '');
  // The search index keeps authors as one string ("A, B"); the list takes them as a list.
  const authors = Array.isArray(r.authors) ? r.authors : String(r.authors || '').split(/,\s*/).filter(Boolean);
  return { title: r.title, authors, ...(r.year ? { year: r.year } : {}), ...(src ? { coverUrl: src.replace(/\?default=false$/, '') } : {}) };
};

// ---- For you (M0): the app's /api/me/for-you, ranked by Stoa's engine alone, no model and no member data sent anywhere.
// Each pick is matched to this site's own catalog (Forge, 02:16 UTC Nov 10): by its id first (the app's ids are this
// site's book ids), else by exact title and first author once normalised, never a guess. A match gets this site's
// cover and page; anything else keeps its typeset cover and links to the app's For you. The app's cover URLs are never
// used, so no stoareads.app image is drawn here.
const norm = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const taKey = (title, authors) => `${norm(title)}\n${norm(authors?.[0])}`;
let pickIds = null;
const pickMatcher = () =>
  (pickIds ??= catalogRows().then((r) => {
    const byId = new Set(r.map(([id]) => id));
    const byTa = new Map();
    for (const [id, title, authors] of r) {
      const k = taKey(title, authors);
      byTa.set(k, byTa.has(k) ? null : id); // two rows with the same key: no match, never a guess
    }
    return (p) => (byId.has(p.id) ? p.id : byTa.get(taKey(p.title, p.authors)) || null);
  }));

/** For you's picks as the library's rail takes them, or null when there are none (the rail is then a plain link). */
async function forYouPicks(href) {
  const res = await fetch('/api/me/for-you', { credentials: 'same-origin' });
  if (!res.ok) return null;
  const { picks = [], basis = null } = await res.json();
  if (!picks.length) return null;
  const match = await pickMatcher();
  const books = picks
    .filter((p) => p && typeof p.title === 'string')
    .map((p) => ({
      id: String(p.id || ''),
      title: p.title,
      authors: Array.isArray(p.authors) ? p.authors.map(String) : [],
      // The card's proof line: the app's reason and its shorter forms (R3-34, as Discover's row draws them).
      ...(typeof p.lead === 'string' ? { lead: p.lead } : {}),
      ...(Array.isArray(p.leads) ? { leads: p.leads } : {}),
      ...(Array.isArray(p.alts) ? { alts: p.alts } : {}),
    }));
  const found = new Map(books.map((b) => [keyOf(b), match(b)]));
  await lookUp(books, (b) => found.get(keyOf(b)));
  // The app says when For you is Stoa's shared order because the reader has given it nothing yet (M4).
  return { books, href, basis: basis === 'best' ? 'best' : null };
}

const fyTemplate = () => globalThis.document?.querySelector('.lib-slot ~ template.fy-tile')?.innerHTML.trim() || '';

/** One For you pick as the Home rail's card: its page, cover, grade and actions when it is a book on this site. */
export function forYouTile(b, { tpl = fyTemplate(), doc = globalThis.document } = {}) {
  if (!tpl) return null;
  const o = ours.get(keyOf(b));
  const row = o ? rawLook.get(o.id) || ['', o.subjects || [], o.label || null] : null;
  return tileFor({ ...b, id: o?.id || '' }, { tpl, look: row ? { [o.id]: row } : {}, doc });
}

/** After the library draws the cards: their leads fitted and saved books marked (as Discover's row). site.js's row
 * arrows watch the page, so the row gets its arrows as any row drawn later does. */
export function railDrawn(sec, { doc = globalThis.document } = {}) {
  fitLeads(sec);
  doc.fonts?.ready.then(() => sec.isConnected && fitLeads(sec));
  doc.dispatchEvent(new CustomEvent('stoa:rows'));
}

/** How long a finished book's card stays while its rating prompt may be in use, before the shelf loads again. */
export const READ_SETTLE_MS = 6000;
/**
 * Calls `load` when a card on My Shelf saves or finishes a book. A save loads again at once; a finish waits until its
 * rating prompt is put down (focus and pointer outside For you), so the laurels never vanish under the reader.
 */
export function onShelfChanged(load, { doc = globalThis.document, later = (f, ms) => setTimeout(f, ms) } = {}) {
  // In use: the pointer is over For you (only where there is a hover), or focus is in it while it is still on screen. A
  // reader on a phone who rates and then scrolls away has put it down, though focus stays on the laurels (Vera B on #647).
  const inUse = () => {
    const sec = doc.querySelector('.lib-fy');
    if (!sec) return false;
    const hovers = Boolean(doc.defaultView?.matchMedia?.('(hover: hover)').matches);
    if (hovers && sec.matches(':hover')) return true;
    if (!sec.contains(doc.activeElement)) return false;
    const r = sec.getBoundingClientRect?.();
    const h = doc.defaultView?.innerHeight;
    return !r || !h || (r.bottom > 0 && r.top < h);
  };
  const settle = () => (inUse() ? later(settle, 1500) : load());
  doc.addEventListener('stoa:shelf-changed', (e) => {
    if (!doc.querySelector('[data-library] .lib-fy')) return;
    if (e.detail?.kind === 'read') later(settle, READ_SETTLE_MS);
    else load();
  });
}

/**
 * Shelf v3 (SPEC-SHELF-v3, SPEC-MY-SHELF-AND-CLUBS §2) draws My Shelf when the Worker marks the page's slot
 * (data-shelf3, while SHELF3 is true). The QA opt-in in browser storage is gone with the flip (Forge on #534): the one
 * switch is the Worker's, so its revert turns v3 off for everyone.
 */
export function shelf3On(slot) {
  return Boolean(slot?.hasAttribute?.('data-shelf3'));
}

/** The shelf's own files, loaded only when it is on: its code, its styles (once), and Stoa's stored spine colours. */
async function loadShelf3() {
  if (!document.querySelector('link[data-shelf3]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/library/shelf3/shelf3.css';
    link.dataset.shelf3 = '';
    document.head.append(link);
  }
  // Reading now and Want to read are rows of covers now (UX audit row 6): the top shelf's module is no longer loaded.
  const [{ shelf3 }, colours] = await Promise.all([
    import('./library/shelf3/shelf3.js'),
    // One colour per catalog book, never an image (§6). A book with no entry takes its pigment.
    json('/spine-colours.json').catch(() => ({})),
  ]);
  return { shelf3, colours: colours && typeof colours === 'object' && !Array.isArray(colours) ? colours : {} };
}

/** A stored colour `{ c, src, k, p? }`, or null for the book's own pigment; a pale one (p: a white jacket) is not drawn. */
export const storedColour = (entry) => (typeof entry?.c === 'string' && /^#[0-9a-f]{6}$/i.test(entry.c) && !entry.p ? entry.c : null);

/** The adapter the shared library module talks to (its header lists the calls). */
export function comLibrary({ shelf = null, clubsRow = null } = {}) {
  let reader = null; // the member's page settings from the last load, for who sees the goal
  const site = {
    // S3: the member's clubs, a row under the h1 (drawn by my-clubs.js clubsRow), when it came with the shelf.
    ...(clubsRow ? { clubsRow: () => clubsRow } : {}),
    // SPEC-SHELF-v3: passed only while SHELF3 is on (mountLibrary); the shared module then draws My Shelf with it.
    ...(shelf
      ? {
          shelf3: (opts) => shelf.shelf3(opts),
          coverOf: (b) => ours.get(keyOf(b))?.src || ownCover(b) || null,
          colourOf: (b) => storedColour(shelf.colours[ours.get(keyOf(b))?.id]),
        }
      : {}),
    load: async () => {
      // The catalogue files start with the member's books, not after them (speed-app).
      catalogIds();
      lookFile();
      const data = await send('GET', SHELF_READ);
      // Draw once the covers and tones are in, or after LOOK_WAIT with what is in; the shelf draws again when the
      // rest comes (library.js site.redraw).
      const looking = lookUp(data.books || []);
      // Shelf v3 chooses which books face out from their covers, so it draws once, with them: a late cover would turn a
      // spine face-out and move every book after it along (Vera B on #539). The look file is asked for as the page
      // starts, so this wait is short.
      if (globalThis.document?.querySelector('[data-library][data-shelf3]')) await within(looking, LOOK_CAP);
      else if (!(await within(looking, LOOK_WAIT))) looking.then(() => drawLate(site));
      reader = data?.reader || null;
      // The library draws as this returns; search's idle loading waits for that (site.js shelfDrawn).
      setTimeout(() => document.dispatchEvent(new Event('stoa:shelf-drawn')), 0);
      return data;
    },
    patch: (id, body) => send('PATCH', at(id), body),
    remove: (id) => send('DELETE', at(id)),
    // A delete that still goes out as the page closes (pagehide): same-origin, as send() is.
    removeOnLeave: (id) => fetch(at(id), { method: 'DELETE', keepalive: true, credentials: 'same-origin' }).catch(() => {}),
    order: (list) => send('PUT', `${ME}/order`, { ids: list }),
    // "Show as a list" / "Show as a shelf", kept on the account (app PUT /api/me/books/mode).
    saveMode: (mode) => send('PUT', `${ME}/mode`, { mode }),
    bookHref: (b) => {
      const o = ours.get(keyOf(b));
      return o ? `/book/${o.id}` : `${APP}/me/shelf/${encodeURIComponent(b.id)}`;
    },
    cover: (b, { width } = {}) => {
      const o = ours.get(keyOf(b));
      const box = coverBox({ src: o?.src || ownCover(b), title: b.title, by: (b.authors || []).join(', '), subjects: o?.subjects || [], width: width || 96, alt: '' });
      box.setAttribute('aria-hidden', 'true');
      box.removeAttribute('role');
      box.removeAttribute('aria-label');
      return box;
    },
    // Add a book (M6): the shared module's sheet asks for books here, from this site's own search index, and for what to show before typing.
    find: async (q) => {
      const { sheetFind } = await import('./search.js');
      const { books } = await sheetFind(q, 8);
      return books.map(asBook);
    },
    // An empty Want to read points here (smart empty states, Nov 29): every Best of list, newest first.
    bestHref: '/best',
    suggest: async () => {
      const year = new Date().getFullYear();
      const best = await json(`/best/${year}/rows.json`).catch(() => json(`/best/${year - 1}/rows.json`));
      return { recent: [], best: (best.rows || []).slice(0, 5).map((r) => asBook({ ...r, authors: r.by })) };
    },
    add: async (book, shelf) => {
      const res = await send('POST', ME, { ...book, shelf });
      await lookUp([res.book || book]);
      return res;
    },
    // The §E strip moved to Your taste (M3); Read's third line links there, one tap away (Atlas, Juno, #390).
    tasteHref: '/taste',
    navigate: (href) => location.assign(href),
    // Each page here is its own document: Back closes an open book sheet and stays on My Shelf (dead-ends C4).
    sheetBack: true,
    forYouHref: `${APP}/for-you`,
    forYou: () => forYouPicks(`${APP}/for-you`),
    // R3-34: For you as the Home rail's own card, from the page's template (scripts/reading-room.mjs forYouTileTpl).
    ...(fyTemplate() ? { forYouTile, railDrawn, changed: onShelfChanged } : {}),
    // Read as a shelf (M2): a book's Stoa subject from this site's index, and a way out when the shelf has no match.
    subjectOf: (b) => ours.get(keyOf(b))?.label || null,
    // A spine's tone (SPEC-SHELF §3): the subject tone its typeset cover has, or the plain one.
    toneOf: (b) => toneClass(ours.get(keyOf(b))?.subjects || []).slice(4),
    // A long title Theo checked and found no short form for may take the widest spine (Juno, #381): the list is in the page.
    longOk: (b) => longTitles().has(spineTitle(b.title)),
    searchHref: (q) => `/browse?q=${encodeURIComponent(q)}`,
    importHref: `${APP}/me/import`,
    publicHref: `${APP}/settings#your-page`,
    // The yearly reading goal (UX audit row 5): only the number goes to the app; it is seen by whoever sees the shelf.
    setGoal: (year, target) => send('PUT', '/api/me/goal', { year, target }),
    goalWho: () => (reader?.public ? 'anyone with the link' : 'you and people in your clubs'),
    goalWhoHref: `${APP}/settings#your-page`,
    pickHref: (b) => {
      const o = ours.get(keyOf(b));
      return o ? `/book/${o.id}` : `${APP}/for-you`;
    },
  };
  return site;
}

/**
 * The adapter the shared Your taste page talks to (shared/taste/taste.js lists the calls). `comSite` is rate-nudge.js's,
 * passed in by mountTaste so My Shelf doesn't load the rating strip's modules (speed-app).
 */
export function comTaste(comSite) {
  const myBooks = async () => (await send('GET', ME)).books || [];
  return {
    taste: () => send('GET', '/api/me/taste'),
    save: (body) => send('PATCH', '/api/me/taste', body),
    rateSite: comSite({ myBooks }),
    top: () => forYouPicks(`${APP}/for-you`),
    bookHref: (b) => {
      const o = ours.get(keyOf(b));
      return o ? `/book/${o.id}` : `${APP}/for-you`;
    },
    cover: (b, { width } = {}) => {
      const o = ours.get(keyOf(b));
      const box = coverBox({ src: o?.src || '', title: b.title, by: (b.authors || []).join(', '), subjects: o?.subjects || [], width: width || 40, alt: '' });
      box.setAttribute('aria-hidden', 'true');
      box.removeAttribute('role');
      box.removeAttribute('aria-label');
      return box;
    },
  };
}

/** Mounts Your taste in `slot` for a member signed in here (site.js). */
export async function mountTaste(slot, { signOutHere = () => {} } = {}) {
  signedOut = signOutHere;
  const [{ tastePage }, { comSite }] = await Promise.all([import('./taste/taste.js'), import('./rate-nudge.js')]);
  slot.replaceChildren(tastePage(comTaste(comSite)));
}

const READER = '/api/me/reader';

/** "Your shelf is now public. Choose who can see it": tapping either part marks it seen on the account. */
export function publicNotice(onGone = () => {}, doc = document) {
  // keepalive: the link leaves the page, and Safari can drop a plain fetch as it goes (Vera on #707).
  const seen = () =>
    fetch(READER, {
      method: 'PATCH',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ noticeSeen: true }),
    }).catch(() => {});
  const box = doc.createElement('div');
  box.className = 'lib-notice';
  box.setAttribute('role', 'status');
  const p = doc.createElement('p');
  // No address in the sentence: on a phone it either broke mid-handle or ran under Got it (Juno on #707). The link goes
  // to Settings, which shows it.
  p.append('Your shelf is now public. ');
  const a = doc.createElement('a');
  a.href = `${APP}/settings#your-page`;
  a.textContent = 'Choose who can see it';
  a.addEventListener('click', () => {
    seen();
    onGone();
  });
  p.append(a);
  const ok = doc.createElement('button');
  ok.type = 'button';
  ok.className = 'lib-notice-ok';
  ok.textContent = 'Got it';
  ok.addEventListener('click', () => {
    seen();
    onGone();
    box.remove();
  });
  box.append(p, ok);
  return box;
}

/** Mounts My books in `slot` for a member signed in here (site.js). */
export async function mountLibrary(slot, { signOutHere = () => {} } = {}) {
  signedOut = signOutHere;
  // My books returns the reader to their place itself, once its books are drawn (library.js). Left to the browser, Back
  // scrolls a page that is still empty as far as it will go, the footer shows, and then the books push it down.
  try {
    history.scrollRestoration = 'manual';
  } catch {}
  // S3 (Juno's audit): a member's clubs, a row of their images near the top, asked for alongside the shelf so it is
  // drawn with the page. An answer slower than the shelf goes at the very end once the shelves are drawn, so nothing
  // above it moves (R3-92).
  const clubs = import('./my-clubs.js').then(async (m) => ({ row: m.clubsRow, list: await m.fetchClubsReading() })).catch(() => null);
  // Shelf v3 only when it is on, and only if its files load: otherwise My Shelf is today's page.
  const shelf = shelf3On(slot) ? await loadShelf3().catch(() => null) : null;
  const early = await Promise.race([clubs, new Promise((r) => setTimeout(r, 400, undefined))]);
  const top = early ? early.row(early.list) : null;
  const site = comLibrary({ shelf, clubsRow: top });
  // "Suggest to {Club}" in the book sheet (Juno, Nov 24), from the same answer as the clubs row.
  const suggestTo = await import('./my-clubs.js').then((m) => m.comClubSuggest(clubs.then((got) => got?.list || []))).catch(() => null);
  if (suggestTo) site.clubSuggest = suggestTo;
  // Public shelves (Juno on app #699): once, a member whose shelf became public by default
  // is told so under the heading, with the way to choose who sees it. The library draws it with the shelves, in the
  // same frame (Vera on #707: prepending it after the first paint moved the page). It stays until either part is tapped.
  let notice = null;
  let dismissed = false;
  const load = site.load;
  site.load = async () => {
    const data = await load();
    if (data?.reader?.notice && !dismissed && !notice)
      notice = publicNotice(() => {
        dismissed = true;
        notice = null;
      });
    return data;
  };
  site.notice = () => notice;
  slot.replaceChildren(library(site));
  if (early !== undefined) return;
  document.addEventListener(
    'stoa:shelf-drawn',
    () =>
      clubs.then((got) => {
        const row = got && got.row(got.list);
        if (row && slot.isConnected && !slot.querySelector('.lib-clubs')) slot.append(row);
      }),
    { once: true },
  );
}

