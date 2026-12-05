// Find a book by title, author, subject or ISBN (N-013; catalog sprint row 3). Every search box (the
// /search page, /books, the 404 page) loads a small core file, /search-index.json, the first time you
// use it; then each query fetches only the word shards for the words typed and the rows it shows (index
// v3, scripts/index.mjs, catalog/SEARCH-SHARDS.md), and ranks here. What you type stays on this page;
// only the "Describe what you’re after" link, if you follow it, puts the words in the ask box on /discover (nothing is sent).
//
// The loaded shards become the same word index (word → books) that makeIndex() builds from every row,
// so a keystroke looks up the words you typed instead of reading every book, at any catalog size.
//
// Ranking, best first:
//   1. how many of your words match a whole word (or its word form: rome/Roman, war/wars) somewhere,
//   2. where they match: title, other titles, ISBN, author, topic words, subject, subtitle, year, the
//      pick's "why" line; plus a bonus for the whole title or a title that starts with what you typed,
//   3. then Stoa's picks, then the most recently first-published, then A to Z.
// The last word you type may be the start of a longer one (you're still typing it), if it has three or
// more letters; earlier words must be whole words. One slip is forgiven in a word of six or more
// letters. Every word has to match somewhere, except small words like "the", "of" or "books", which
// only help. There are no popularity signals: we don't have any, and won't invent them.
import { coverBox, coverSrc } from './cover-box.js';
import { orderedSearch, orderShards } from './search-order.js';
import { CODES, RECENT, STOP, WEIGHTS, allBooks, framed, bookFrom, booksById, booksFrom, closestBooks, fresh, idKey, isbn13, trustAt, makeIndex, namedShelf, nearShelves, normalize, rank, readingBody, sameStem, score, search, shardIndex, shardKey, shardsFor, slipShards, slipStarts, stems, strongMatches, withIsbns, withShards, words } from './search-core.js';
import { curl } from './typo.js';
import { stoaGrade } from './stoa-grade.js';
import { readState, writeState, refine, filtered, planReading, SORTS, PUBLISHED, publishedLabel, RR_SORTS, RR_PUBLISHED, LENGTHS, GRADES, RECOMMENDERS } from './refine.js';
import { amazonQueryHref, shownQuery } from './amazon-search.js';
import { subjectMatches, authorsIn, goTo, countLine, sheetSources, peopleIn, monoTile } from './search-sheet.js';
import { relatedTopics, topicRows, closestTopics, genreOf } from './related-topics.js';
import { wantsMeaning, meaningRows, fetchNear } from './meaning-fill.js';

export * from './search-core.js';

// ---- On the page ----------------------------------------------------------------------------------

// Want to read links this site's own /save/ (one site, F7), as the built rows do
// (scripts/entry.mjs appLink), whatever the page's stoa-app meta says: no hop through stoareads.app's forward.
// Describe what you're after: the ask box on /discover, with the words in its field and nothing sent (SPEC-FIRST-PROMPTS).
// The words go in the fragment, which never reaches a server or a log (Forge, Nov 12); ask-box.js reads it.
export const askHref = (q, base = '') => `${base}/discover#ask=${encodeURIComponent(q)}`;

/**
 * "books like sapiens", "like sapiens", "similar to the power broker" (Juno, DISCOVER-REVIEW S5): the words after
 * like or similar to, which name the book the reader means; null for any other query.
 */
export function likeTarget(q = '') {
  const m = /^\s*(?:(?:more\s+)?(?:books?|reads?|something)\s+)?(?:like|similar\s+to)\s+(.+?)\s*$/i.exec(String(q));
  return m && normalize(m[1]) ? m[1] : null;
}

/** Where a like query goes: the book's If you liked page when it has one, else its Read next row on the book page. */
export const likeHref = (id, hasLikePage) => (hasLikePage ? `/like/${id}/` : `/book/${id}/#more-title`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MISSING = 'Couldn’t load every book just now. Results may be missing some. Try again.';
// "a", "a and b", "a, b and c" (candidates.js andList; kept here so the lazy import stays lazy).
const andList = (xs) => (xs.length > 2 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(' and '));
const plural = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;
const INLINE_MAX = 8;

/** The same title always gets the same cloth (scripts/books.mjs tone()). */
export function tone(title = '') {
  let n = 0;
  for (const ch of title) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return String(n % 4);
}

/**
 * When a work was first published, as a row shows it (Juno's catalog-scale spec §A.4): "Sep 2026"
 * when the month is known, else the year. It's the work's date, never an edition's.
 */
export function firstPublished(b) {
  if (/^\d{4}-\d{2}$/.test(b.pub || '')) return `${MONTHS[Number(b.pub.slice(5, 7)) - 1]} ${b.pub.slice(0, 4)}`;
  return b.year ? String(b.year).replace(/^-(\d+)$/, '$1 BC') : '';
}

// The Gallery /browse page (DESIGN-C §2, WS-19) sets this from its data attributes: rows take the
// Gallery look with covers, and links go to Gallery routes. Null everywhere else, so the old pages are unchanged.
let G = null;
export const setGallery = (g) => (G = g);
// The Reading Room's Topic filter (R3-53): the genres from the page's data-genres, [id, slug, short] in Discover
// order, and what each subject= value means (data-genre-from). Null off the Reading Room, where Subject stays.
const roomGenres = () => (G?.rr && G.genres?.length ? { list: G.genres, from: G.genreFrom || {}, slug: Object.fromEntries(G.genres.map(([id, slug]) => [id, slug])), short: Object.fromEntries(G.genres.map(([id, , short]) => [id, short])) } : null);
const stateOpts = () => ({ genreSlug: roomGenres()?.slug || {} });
const subjectHref = (id) => (G ? `/subject/${G.subjects[id] || id}` : `/books/${id}`);
const subjectName = (id, label) => (G && G.labels[G.subjects[id] || id]) || label;
// /discover is the same page with quick starts first (DIRECTION §3); its links and saves come back to it.
const HOME = typeof location !== 'undefined' && /^\/discover\/?$/.test(location.pathname) ? '/discover' : '/browse';
const searchHref = (q) => `${G ? HOME : '/search'}?q=${encodeURIComponent(q)}`;
// The quick start whose filters are exactly the page's own is the current one (DIRECTION §3): a tab, underlined.
function markQuickStart() {
  if (typeof document === 'undefined') return '';
  let label = '';
  const now = new URLSearchParams(location.search);
  for (const [k, v] of [...now]) if (!v) now.delete(k);
  const key = (p) => [...p].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  for (const a of document.querySelectorAll('.qs a[data-qs]')) {
    const u = new URL(a.href, location.href);
    const on = u.pathname === location.pathname.replace(/\/$/, '') && key(u.searchParams) === key(now);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
    if (on) label = a.textContent;
    // A quick start's own line above its list (DIRECTION §16: Recently published leads to the Best of the year).
    for (const p of document.querySelectorAll(`[data-for="${a.dataset.qs}"]`)) p.hidden = !on;
  }
  // On a phone the row scrolls: the current tab comes into view, and a fade shows while more tabs remain.
  const row = document.querySelector('.qs ul');
  if (row && !row.dataset.wired) {
    row.dataset.wired = '1';
    const more = () => row.parentElement.classList.toggle('more', row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
    row.addEventListener('scroll', more, { passive: true });
    addEventListener('resize', more);
    const cur = row.querySelector('[aria-current]');
    if (cur) row.scrollLeft = Math.max(0, cur.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft - 20);
    more();
  }
  return label;
}
const sortLabel = (k) => (G && k === 'match' ? 'Best match' : SORTS[k]);

export { coverSrc };

const SAVE_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>';

/** A Gallery book row (DESIGN-C §2): cover, title (covers the row), author and year, ranking slot, Save. */
/** The Stoa grade's line under a row's byline (SPEC-STOA-GRADE), or null when the book has none. Static markup only. */
export function gradeEl(b) {
  const html = stoaGrade(b.grade);
  if (!html) return null;
  const p = document.createElement('p');
  p.className = 'stg-l';
  p.innerHTML = html;
  return p;
}

export function galleryRow(b) {
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = curl(text);
    return e;
  };
  const li = el('li', 'row find-item');
  li.dataset.id = b.id;
  // Never blank (DIRECTION §4): the subject-toned title block, with the cover on top when there is one.
  const cover = coverBox({ src: coverSrc(b.cover), title: curl(b.title), by: b.authors, subjects: b.subjects, width: 56, cls: 'cov cv-box' });
  const body = el('div');
  const a = el('a', 'row-t find-title', b.title);
  a.href = b.path;
  a.setAttribute('aria-label', b.authors ? `${curl(b.title)} by ${b.authors}` : curl(b.title));
  body.append(a);
  const line = [b.authors, firstPublished(b)].filter(Boolean).join(', ');
  if (line) body.append(el('p', 'by', line));
  const g = gradeEl(b);
  if (g) body.append(g);
  if (b.why) body.append(el('p', 'row-sub', b.why));
  li.append(cover, body);
  if (b.ranked === false || b.standing) li.append(el('p', 'rank', b.ranked ? `Ranked on: ${b.standing}` : 'Not yet ranked'));
  else li.append(el('span'));
  const save = el('a', 'save');
  save.href = `/save/${encodeURIComponent(b.id)}?from=${HOME}`;
  save.setAttribute('aria-label', `Want to read ${curl(b.title)}`);
  save.innerHTML = SAVE_SVG;
  li.append(save);
  return li;
}

const RR_SAVE =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 4h10v16l-5-3.5L7 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

/**
 * A book's one trust line (LABELS.md, Juno's copy pass §2; scripts/reading-room.mjs trustLine): the index's cited
 * line (a prize result or the recommenders), else the length (never "Editorial pick", SPEC-SHELL §3) with the hollow dot, else none.
 * Never "Not yet ranked", a score, or a second line.
 */
export function trustFor(b) {
  if (b.trustText) return { text: b.trustText, ev: true };
  const n = Number(b.pages);
  if (Number.isInteger(n) && n > 0) return { text: `${n < 250 ? 'Short' : n <= 450 ? 'Medium' : 'Long'}, ${n.toLocaleString('en-US')} pages`, ev: false };
  return null;
}

/** The no-results page's Did you mean book: the closest one, but for a sentence of four or more words only one that
 * shares a word (stop words aside) with its title or authors. */
export function meantFor(q, book) {
  if (!book) return null;
  const qs = shownQuery(q).split(/\s+/).filter(Boolean);
  if (qs.length < 4) return book;
  const own = new Set(words(`${book.title || ''} ${book.authors || ''}`));
  return words(q).some((w) => !STOP.has(w) && own.has(w)) ? book : null;
}

/**
 * A Reading Room result row (SPEC-RR-SEARCH.md §3): cover 64 | title, "Author, year" and the why line (never
 * clamped) | the trust line | Save as a text button. The cover sits over its title-and-author block, as on Discover.
 */
export function roomRow(b) {
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = curl(text);
    return e;
  };
  const li = el('li', 'rs-row find-item');
  li.dataset.id = b.id;
  const box = coverBox({ src: coverSrc(b.cover), title: curl(b.title), by: b.authors, subjects: b.subjects, width: 64, alt: '' });
  const cov = el('a', 'rs-cv');
  cov.href = b.path;
  cov.tabIndex = -1;
  cov.setAttribute('aria-hidden', 'true');
  cov.append(box);
  const text = el('div', 'rs-tx');
  const h = el('h2');
  const a = el('a', 't-a find-title', b.title);
  a.href = b.path;
  h.append(a);
  text.append(h);
  const line = [b.authors, firstPublished(b)].filter(Boolean).join(', ');
  if (line) text.append(el('p', 'by', line));
  const g = gradeEl(b);
  if (g) text.append(g);
  if (b.why) text.append(el('p', 'why', b.why));
  const t = trustFor(b);
  const trust = el('div', 'rs-tr');
  if (t) trust.append(el('p', t.ev ? 'tr' : 'tr n', t.text));
  // S7 (Juno, #585): under 600 a row has one line under its byline. Proof wins; the why line shows only without it.
  if (t?.ev) li.className += ' rs-pf';
  // Stoa rank (4b, Juno's mock 10): a ranked row in rank order leads with its place, and keeps its why line beside the
  // proof at every width. Never a score.
  if (b.n) {
    li.className += ' rs-rk';
    const n = el('span', 'rs-rank', b.n.toLocaleString('en-US'));
    n.setAttribute('aria-label', `Number ${b.n.toLocaleString('en-US')}`);
    li.append(n); // li is still empty here: the place comes first
  }
  const save = el('a', 'sv-s');
  save.href = `/save/${encodeURIComponent(b.id)}?from=${HOME}`;
  save.setAttribute('aria-label', `Want to read ${curl(String(b.title).split(':')[0].trim())}`);
  save.innerHTML = RR_SAVE;
  save.append(el('span', null, 'Want to read'));
  const act = el('div', 'rs-sv sv-ri');
  act.append(save);
  li.append(cov, text, trust, act);
  return li;
}

/** One result row (spec §2), drawn from the index: the same on /search, /books and the 404 page. */
export function rowFor(b) {
  if (G?.rr) return roomRow(b);
  if (G) return galleryRow(b);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = curl(text); // curled marks (typo.js)
    return e;
  };
  const li = el('li', 'find-item');
  li.dataset.id = b.id;
  const cover = el('span', 'cloth find-cover');
  cover.dataset.tone = tone(b.title);
  cover.setAttribute('aria-hidden', 'true');
  const body = el('div', 'find-body');
  const a = el('a', 'find-title', b.title);
  a.href = b.path;
  a.setAttribute('aria-label', b.authors ? `${b.title} by ${b.authors}` : b.title);
  const by = el('p', 'find-by');
  // "John Keegan, 1993" (Juno, #156): one line of text, so the row's gap doesn't widen the comma.
  const line = [b.authors, firstPublished(b)].filter(Boolean).join(', ');
  if (line) by.append(el('span', null, line));
  body.append(a, by);
  if (b.why) body.append(el('p', 'find-why', b.why));
  const meta = el('p', 'find-meta');
  meta.append(el('span', null, b.labels.join(', ')));
  if (b.pick) meta.append(el('span', null, 'Stoa pick'));
  if (b.pages) meta.append(el('span', null, `${b.pages} pages`));
  body.append(meta);
  // A ranked book with no reason the site can phrase gets no line rather than a bare "Ranked" (Sage, #156).
  if (b.ranked === false || b.standing) body.append(el('p', 'find-standing', b.ranked ? `Ranked on: ${b.standing}` : 'Not yet ranked'));
  li.append(cover, body);
  // Save hands a pick to the app (N-015). Catalog works aren't in the app's list, so they have none.
  if (b.pick) {
    const save = el('a', 'find-save', 'Want to read');
    save.href = `/save/${encodeURIComponent(b.id)}?from=/search`;
    save.setAttribute('aria-label', `Want to read ${b.title}`);
    li.append(save);
  }
  return li;
}

/** The no-results block (spec §3): never an empty page, and only books from our list. */
function fillNone(none, books, q, ix, closest = []) {
  const link = (href, text) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    return a;
  };
  const p = (...kids) => {
    const el = document.createElement('p');
    el.append(...kids);
    return el;
  };
  const strong = document.createElement('strong');
  strong.textContent = G ? `No books match “${q}”.` : `Nothing on Stoa matches “${q}”.`;
  const note = p('Stoa lists selected nonfiction, so some books aren’t on it.');
  note.className = 'find-none-note';
  // The closest real books, only when some exist: each of the longer words searched on its own (Juno, UX pass).
  const near3 = closest.length ? Object.assign(document.createElement('ul'), { className: G ? 'rows find-closest' : 'find-list find-closest' }) : null;
  if (near3) near3.append(...closest.map((b) => rowFor(b)));
  const nearTitle = closest.length ? p('Closest on Stoa:') : null;
  // Gallery: old shelves that map to one subject count once.
  const near = nearShelves(books, q, 3, ix).filter((s, i, all) => !G || all.findIndex((t) => subjectHref(t.id) === subjectHref(s.id)) === i);
  // Named subjects only when one shares a word with the query; otherwise every subject (Juno, Wren).
  // Gallery: with no near subject, the page's own "Browse by subject" list shows below instead.
  const subjects = near.length ? p('Try a subject: ') : G ? null : p(link('/books', 'Browse all subjects →'));
  if (subjects) subjects.className = 'find-near';
  near.forEach((s, i) => subjects.append(...(i ? [', '] : []), link(subjectHref(s.id), subjectName(s.id, s.label))));
  // Gallery (DESIGN-C §2 Empty states): near matches, three subjects, then search tips.
  const tips = G ? p(Object.assign(document.createElement('strong'), { textContent: 'Search tips: ' }), 'try one word from the title, the author’s surname, or the 13-digit ISBN.') : null;
  if (tips) tips.className = 'find-tips';
  none.replaceChildren(
    p(strong),
    note,
    ...(near3 ? [nearTitle, near3] : []),
    ...(subjects ? [subjects] : []),
    ...(tips ? [tips] : []),
    Object.assign(p(link(askHref(q), 'Or describe what you’re after →')), { className: 'find-ask' }),
  );
}

// A response /search-early.js already started for this address (window.__stoaEarly), taken once: its body can be
// read only once, and a retry fetches afresh. The address is marked taken either way, so an early script that
// arrives after this has asked (it is async) doesn't fetch it a second time for no one (Vera B on #567).
const early = (url) => {
  const m = (globalThis.__stoaEarly ||= {});
  const r = m[url];
  m[url] = 'taken';
  return r && r !== 'taken' ? r : null;
};
// Each file is fetched once for every box on the page; a failed fetch is tried again next time.
const once = (url) => {
  let p;
  return () =>
    (p ||= (early(url) || fetch(url))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .catch((e) => {
        p = null;
        throw e;
      }));
};
const files = new Map();
const load = (url) => (files.get(url) || files.set(url, once(url)).get(url))();
const loaded = new Set(); // urls that have arrived, so the page knows when it would have to wait
const get = (url) => load(url).then((json) => (loaded.add(url), json));
// Index v3 (scripts/index.mjs): the core on focus; then, for each query, the shards of its words (or
// its ISBN's file), then the rows it shows.
const loadCore = () => get('/search-index.json');
const shardUrl = (k) => `/search/w/${k}.json`;
const isbnUrl = (n) => `/isbn/${n.at(-1)}.json`;
const chunkUrl = (c) => `/search/r/${c}.json`;

/** The rows to draw for these results (stubs from shardIndex), fetched by chunk, in the same order. */
export function rowsFor(core, found, read = get) {
  const chunks = [...new Set(found.map((b) => Math.floor(b.i / core.chunk)))];
  return Promise.all(chunks.map((c) => read(chunkUrl(c)).then((j) => [c, fresh(core, j)]))).then((parts) => {
    const by = new Map(parts);
    return found.map((b) => {
      const c = Math.floor(b.i / core.chunk);
      return booksFrom(core, [by.get(c).rows[b.i - c * core.chunk]], b.i)[0];
    });
  });
}

/**
 * Suggestions as you type (DESIGN-C §2 Header, "Search focused"): up to `max` books, best match first,
 * and the authors among them whose names hold every word typed, plus the count of every book. The same index and ranking as /browse,
 * so a suggestion is always what pressing Enter would show first. Nothing leaves the page.
 */
export async function suggest(q, max = 5) {
  const c = await loadCore();
  if (normalize(q).length < 2) return { books: [], authors: [], count: c.count };
  const n = isbn13(q);
  const urls = n ? [isbnUrl(n)] : orderShards(c, q).map(shardUrl);
  const ok = (await Promise.allSettled(urls.map(get))).filter((p) => p.status === 'fulfilled' && p.value.h === c.h).map((p) => p.value);
  const ix = shardIndex(c, n ? [] : ok, n ? ok : []);
  const found = n ? search(ix, q) : orderedSearch(c, ix, q);
  const books = await rowsFor(c, found.slice(0, max)).catch(() => []);
  const typed = words(q).filter((w) => !STOP.has(w));
  const authors = [];
  for (const b of await rowsFor(c, found.slice(0, 30)).catch(() => []))
    for (const name of String(b.authors || '').split(/,\s*|\s+and\s+/))
      if (name && !authors.includes(name) && typed.length && typed.every((w) => words(name).some((x) => x.startsWith(w)))) authors.push(name);
  return { books, authors: authors.slice(0, 3), count: c.count };
}

/**
 * Under "Picks by {name}" the proof line leads with the searched person (Juno, F1 follow-up): "Recommended by Ken Norton
 * and 11 more" reads "Recommended by Derek Sivers and 11 more" on a Derek Sivers search. Only the three plain shapes
 * are rewritten; any other line (a prize, an unusual name list) is kept as it is.
 */
export function leadWith(text, name) {
  if (!text || !name) return text || '';
  const m = /^Recommended by (.+?)(?: and (\d+) more| and (.+))?$/.exec(text);
  if (!m) return text;
  const [, lead, more, second] = m;
  const same = (x) => x && x.toLowerCase() === name.toLowerCase();
  if (same(lead)) return text;
  if (more) return `Recommended by ${name} and ${more} more`;
  if (second) return same(second) ? `Recommended by ${name} and ${lead}` : `Recommended by ${name}, ${lead} and ${second}`;
  return `Recommended by ${name} and ${lead}`;
}

/**
 * With Recommended by on (?by=), a row's proof line leads with someone from a chosen group (Juno on #753): the first
 * chosen group, in RECOMMENDERS order, that has a name for the row (scripts/index.mjs core.rbn). leadWith keeps any
 * line that isn't a plain "Recommended by" list (a prize) as it is.
 */
export function trustLed(c, i, s) {
  const text = trustAt(c, i);
  if (!s?.by?.length || !c.rbn?.[i]) return text;
  const names = c.rbn[i].split('|');
  const k = Object.keys(RECOMMENDERS).findIndex((g, n) => s.by.includes(g) && names[n]);
  return k < 0 ? text : leadWith(text, names[k]);
}

/**
 * A person's picks for the search sheet (F1, UX audit Nov 28): their rows by id from the same index, in the order given,
 * each with its proof line. An id that isn't a row is left out.
 */
export async function sheetBooks(ids) {
  const c = await loadCore();
  const by = await booksById(c, ids, get);
  return ids.filter((id) => by.has(id)).map((id) => Object.assign(by.get(id), { trustText: trustAt(c, by.get(id).i) }));
}

/**
 * The search sheet's groups (SPEC-DISCOVER-SYSTEM §4-5): the first `max` books with their proof line, how many books
 * match in all, and up to three authors whose names hold every word typed, each with how many of the matches are
 * theirs. The same index and ranking as /browse, so the sheet's first book is what Enter shows first.
 */
export async function sheetFind(q, max = 5) {
  const c = await loadCore();
  if (normalize(q).length < 2) return { books: [], total: 0, authors: [], partial: false };
  const n = isbn13(q);
  const urls = n ? [isbnUrl(n)] : orderShards(c, q).map(shardUrl);
  const ok = (await Promise.allSettled(urls.map(get))).filter((p) => p.status === 'fulfilled' && p.value.h === c.h).map((p) => p.value);
  const ix = shardIndex(c, n ? [] : ok, n ? ok : []);
  let found = n ? search(ix, q) : orderedSearch(c, ix, q);
  if (!n && !found.ask) found = await readRequest(q, c, ix, found);
  const top = found.slice(0, 40);
  const rows = await rowsFor(c, top).catch(() => []);
  rows.forEach((r, k) => Object.assign(r, { ranked: Boolean(c.rank?.[top[k].i]), trustText: trustAt(c, top[k].i) }));
  // An author's count is how many of the matches are theirs: real only when every match was read (§6), else none.
  const authors = authorsIn(q, rows, 3);
  // The goal line (SPEC-SEARCH-BAR §4): a request read as a subject or a few words says only that ("Searching for grief"); any
  // other reading keeps the words /browse uses. It never says what search can't do.
  const what = found.readAs?.what || [];
  const readLine = what.length ? `Searching for ${andList(what)}` : found.readAs?.how ? `Books ${found.readAs.how}` : '';
  // A word read as its closest spelling: what was searched for, once ("Showing results for sapiens").
  const meant = !found.readAs && found.fixes?.length && found.meant ? found.meant : '';
  // The first book is a top result only when the title or the author is what was typed (the index's exact set).
  const strong = Boolean(top.length && found.exact?.has(top[0].i) && !found.partial);
  return { books: rows.slice(0, max), total: found.length, authors: found.readAs ? [] : authors.map((a) => (found.length <= top.length ? a : { name: a.name })), partial: Boolean(found.partial || found.missed?.length), readLine, meant, strong };
}

/**
 * The interpret path (discovery/CANDIDATES.md; SPEC-DISCOVER-SYSTEM §5), shared by /browse and the search sheet. A
 * request with a date window, an author or a limit ("economics since 2020"), or a goal that names a subject in two or
 * more words ("books on better decisions"), when the plain words answer it badly (nothing, only part of the words,
 * or fewer than three books): its books come from the subject and the leftover words instead, and `readAs` says how
 * it was read ("on Psychology, matching “better”"), never a summary we made up. No model; only rows of the index.
 * Otherwise the plain answer, unchanged.
 */
export async function readRequest(q, c, ix, found, read = get) {
  if (found.length && !found.partial && found.length >= 3) return found;
  const { parseIntent, structured, candidates, describe, shapedBy } = await import('./candidates.js');
  const intent = parseIntent(q, c);
  const goal = intent.subjects.length > 0 && words(q).filter((w) => !STOP.has(w)).length >= 2;
  // A goal never replaces a plain answer that holds every word ("Deep Work", "the history of byzantium"): a title
  // or an author typed in full is found as it is (Vera, Rhea on #347). Only nothing, or a part match, is read as a goal.
  if (!structured(intent) && !(goal && (!found.length || found.partial))) return found;
  if (structured(intent) && found.length && !found.partial) return found; // as before: only a weak plain answer
  let list = await candidates(intent, (p) => read(p));
  const how = describe(intent, c);
  // Nothing in the date window: say so, then widen by dropping the window first (Juno, #118).
  if (!list.length && (intent.since != null || intent.before != null)) {
    const wide = { ...intent, since: null, before: null };
    list = await candidates(wide, (p) => read(p));
    if (list.length) how.none = `No books ${how.how}. ${list.length === 1 ? 'The one' : `All ${list.length.toLocaleString('en-US')}`} ${describe(wide, c).how || `matching “${q}”`}:`;
  }
  // A goal whose leftover words find almost nothing in its subject ("better" in "books on better decisions"):
  // the subject's own best books, and the line says only the subject.
  if (goal && list.length < 3 && intent.text && intent.since == null && intent.before == null && !intent.authors.length) {
    const wide = { ...intent, text: '' };
    const more = await candidates(wide, (p) => read(p));
    if (more.length > list.length) {
      list = more;
      Object.assign(how, describe(wide, c));
    }
  }
  if (!list.length && !intent.unsupported.length) return found;
  // The line names only what shaped the rows: a word that found none of them is left out (Juno on #480).
  if (list.length && shapedBy(intent, list) !== intent) Object.assign(how, describe(shapedBy(intent, list), c));
  let out = found;
  if (list.length) {
    out = list.map((x) => ix.books[x.i]);
    if (list.partial) out.partial = true; // no row meets every part: never claim it does
    // A part match keeps its own hits first, the goal's books after them (Rhea, #347: "a soldier's war memoir"
    // kept Jarhead; nDCG@5 0.331 against production's 0.321, no kind below production).
    // Only for a goal: a structured request (a window, an author, a limit) answers with its own list alone, or
    // old books matching "china" would push the new ones out of "recent books on China" (Rhea, #347).
    if (!structured(intent) && found.length && found.partial) {
      const seen = new Set(found.map((b) => b.i));
      out = [...found, ...out.filter((b) => !seen.has(b.i))];
      out.partial = true;
    }
  }
  out.readAs = how;
  return out;
}

const PAGE_MAX = 30; // rows /search draws at a time; "Show more" adds as many again

/**
 * The status line for a corrected search: what it searched for, each corrected word against its typo,
 * then plainly the words nothing matched ("3 books for “walking” (closest spelling to “awlking”). No
 * match for “suthon”.").
 */
export function didYouMean(found) {
  // “a”, “b” and “c” (or “or”), as a sentence lists them.
  const quote = (ws, and = 'and') => {
    const q = ws.map((w) => `“${w}”`);
    return q.length > 1 ? `${q.slice(0, -1).join(', ')} ${and} ${q.at(-1)}` : q[0];
  };
  const missed = new Set(found.missed || []);
  const read = found.meant.split(' ').filter((w) => !missed.has(w)).join(' ');
  const typos = (found.fixes || []).filter(([, r]) => !missed.has(r)).map(([t]) => t);
  const near = typos.length ? ` (closest spelling to ${quote(typos)})` : '';
  // Rows that match only some of the words: say so first, then what they do match (Juno, #138).
  if (found.partial && !missed.size) {
    return `No book matches every word. ${plural(found.length)} ${found.length === 1 ? 'matches' : 'match'} ${quote(read.split(' '), 'or')}${near}.`;
  }
  const parts = [`${plural(found.length)} for “${read}”${near}.`];
  if (missed.size) parts.push(`No match for ${quote([...missed], 'or')}.`);
  return parts.join(' ');
}

// Words that narrow a request rather than name a topic: dropped to make a broader search.
const NARROW = new Set(['since', 'before', 'after', 'published', 'from', 'new', 'newest', 'recent', 'latest', 'best', 'top', 'good', 'great', 'short', 'long', 'classic', 'classics']);

/**
 * A broader search for a query that only partly matched: its topic words without dates and narrowing
 * words ("the cold war, published since 2000" → "cold war"), or, when there were none to drop, all but
 * the last topic word ("roman empire" → "roman"). '' when nothing broader is left.
 */
export function broaderQuery(q) {
  const frame = framed(q); // never "Search “art”" for "the art of war" (Vera, #257)
  const all = words(q).filter((w) => !STOP.has(w) && !frame.has(w));
  const topic = all.filter((w) => !NARROW.has(w) && !/^\d/.test(w));
  const wide = topic.length < all.length ? topic : topic.slice(0, -1);
  return wide.join(' ');
}

/** The next steps under a partial answer: nearest subject, a broader search, Describe (Vera's baseline). */
function nextSteps(q, ix, shown) {
  const link = (href, text) => Object.assign(document.createElement('a'), { href, textContent: text });
  const p = document.createElement('p');
  p.className = 'find-next';
  const steps = [];
  const near = nearShelves(ix.books, q, 1, ix)[0];
  const sid = near?.id || shown[0]?.subjects?.[0];
  const label = subjectName(sid, near?.label || shown[0]?.labels?.[0]);
  if (sid && label) steps.push(link(subjectHref(sid), `Browse ${label}`));
  const wide = broaderQuery(q);
  if (wide) steps.push(link(searchHref(wide), `Search “${wide}”`));
  steps.push(link(askHref(q), 'Describe what you’re after'));
  p.append('Next: ');
  steps.forEach((a, i) => p.append(...(i ? [' · '] : []), a));
  return p;
}

// Gallery: the cover credit shows only while the page shows a cover (Juno, #181). A page has one credit, at its foot
// (Juno and Vera B, DZ-5): where the build also drew one under the list (Discover), only the last stays, and it names
// the sources of every cover drawn on the page, the list's included.
const credit = () => {
  const all = G ? [...document.querySelectorAll('[data-gallery] .cover-credit')] : [];
  const c = all.at(-1);
  if (!c) return;
  for (const e of all.slice(0, -1)) e.hidden = true;
  const shown = [...document.querySelectorAll('[data-gallery] img.cov, [data-gallery] img.cv')].filter((i) => i.getClientRects().length).map((i) => i.src);
  const ol = shown.some((s) => s.startsWith('https://covers.openlibrary.org/'));
  const gb = shown.some((s) => s.startsWith('https://books.google.com/'));
  c.hidden = !ol && !gb;
  if (c.hidden) return;
  const a = (href, text) => Object.assign(document.createElement('a'), { href, textContent: text });
  const names = [ol && a('https://openlibrary.org', 'Open Library'), gb && a('https://books.google.com', 'Google Books')].filter(Boolean);
  c.replaceChildren('Covers from ', ...names.flatMap((n, i) => (i ? [' and ', n] : [n])), '.');
};

/**
 * One query's answer over this core: its word shards (or ISBN file), the word search and Stoa's order, the reader's
 * filters and sort (`state`, its sort already resolved), and the first `max` rows. wire() draws it on the page, and
 * the Worker draws /browse?q='s first screen from the same answer (worker/browse-first.js), so the two never differ.
 * A file from a newer build than the core throws an error marked `stale` (wire() starts again once); past `retry` a
 * shard's says so, and a row file's leaves the answer short.
 */
export async function answerQuery(c, q, { max, state, plain = false, rr = false, inline = false, order = {}, read = get, retry = true }) {
  const stale = (again) => (again ? Object.assign(new Error('stale'), { stale: true }) : new Error('The search index changed twice; try again.'));
  const n = isbn13(q);
  const urls = n ? [isbnUrl(n)] : (plain ? shardsFor(c, q) : orderShards(c, q)).map(shardUrl);
  const parts = await Promise.allSettled(urls.map((u) => read(u)));
  const ok = parts.filter((p) => p.status === 'fulfilled').map((p) => p.value);
  if (ok.some((f) => f.h !== c.h)) throw stale(retry);
  let failed = ok.length < parts.length;
  let ix = shardIndex(c, n ? [] : ok, n ? ok : []);
  // A word with no match of its own may be a slip whose right spelling lives in another shard
  // ("pschology"): load those shards too, so the page corrects it as the full index does.
  const more = n ? [] : slipShards(c, ix, q);
  if (more.length) {
    const extra = await Promise.allSettled(more.map(shardUrl).map((u) => read(u)));
    const got = extra.filter((p) => p.status === 'fulfilled').map((p) => p.value);
    if (got.some((f) => f.h !== c.h)) throw stale(retry);
    failed = failed || got.length < extra.length;
    ix = shardIndex(c, [...ok, ...got]);
  }
  // The word search finds the books; Stoa's engine orders them and reads an ask without its frame (search-order.js).
  let found = n ? search(ix, q) : orderedSearch(c, ix, q, { plain }); // plain: the reader asked for these exact words
  // A request with a date window, an author or a limit, or a goal ("books on better decisions"), that the words
  // alone answer badly and the engine read no ask in: read it as a request instead (readRequest), and say how.
  if (!n && !plain && !found.ask) found = await readRequest(q, c, ix, found, read);
  // The reader's filters and sort, over every match (not just the rows on screen).
  // Stoa ranking is argmax's order from its export, baked into the core by position (scripts/index.mjs);
  // with no export there is no such sort (readState drops it).
  const ranking = c.rank ? { order: new Map(Object.entries(c.rank).map(([i, o]) => [Number(i), o])) } : null;
  if (!inline && !n) {
    const base = found;
    const how = { exact: found.exact || new Set(), ranking, idOf: (b) => b.i, ...order };
    found = refine(found, state, how);
    // S10 (Vera B, DZ-5): what each filter option would leave for this query, the other filters kept.
    found.countWith = (change) => refine(base, { ...state, ...change, sort: 'az' }, how).length;
  }
  let shown = [];
  let short = failed;
  try {
    shown = await rowsFor(c, found.slice(0, max), read);
    // Each card's ranking slot (Juno, SPEC §1): "Ranked on: …" or "Not yet ranked", only once an export exists.
    if (c.rank) shown.forEach((r, k) => Object.assign(r, { ranked: Boolean(c.rank[found[k].i]), standing: c.basis?.[found[k].i] || '' }));
    if (rr) shown.forEach((r, k) => (r.trustText = trustLed(c, found[k].i, state)));
  } catch (e) {
    if (e.stale && retry) throw e;
    short = true;
  }
  // Nothing matched: the closest real books, each longer word searched on its own, at most three.
  let closest = [];
  let near = [];
  if (!n && !found.length && !found.before && !short) {
    // Up to six in the Reading Room (SPEC-RR-SEARCH.md §4), above Rhea's relevance floor (search-core.js).
    near = closestBooks(ix, q, rr ? 6 : 3);
    if (near.length) closest = await rowsFor(c, near, read).catch(() => []);
    if (rr) closest.forEach((r) => (r.trustText = trustLed(c, r.i, state)));
  }
  return { ix, found, shown, failed: short, unchecked: Boolean(n) && failed, closest, near };
}

// ---- The Reading Room's first screen, shared with the Worker (worker/browse-first.js) -----------------------------

const tag = (name, cls, text) => {
  const e = document.createElement(name);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

/**
 * drawRoom's reading of an answer (SPEC-RR-SEARCH.md §4–5): its state, the rows it lists, the heading, and where the
 * quiet line under Highly ranked goes. Pure, so the Worker reads an answer exactly as the page does. `title` is null
 * for Discover's own heading with no query, which drawRoom fills in.
 */
export function roomView(q, a, { sort, subjects = [], genres = [], genreShort = {}, count = 0, labels = {}, slugOf = (id) => G?.subjects?.[id] || id, from = 0, home = HOME } = {}) {
  const { found, shown, failed, unchecked } = a;
  const isTotal = (n) => Boolean(count) && n >= count;
  const sq = q ? shownQuery(q) : '';
  // Some words matched and none had them all: the closest rows, under "The closest we have" (SPEC-RR-SEARCH.md §4).
  // Nothing matched at all is the no-results page (SPEC-SEARCH-BAR §5), whose "Did you mean" is the closest book.
  const partial = found.partial && !found.readAs && !found.meant;
  const closest = partial ? shown.slice(0, 6) : [];
  const state4 = unchecked || (failed && !shown.length) ? 'error' : closest.length ? 'closest' : found.length ? 'results' : found.before ? 'filtered' : q ? 'nothing' : 'results';
  // One modest line for a query (§5): "9 books for “stoicism”", "No books for “antifragle”". The bar above holds the
  // query, so the heading doesn't repeat it large, and the word "Results" goes.
  const shownFor = found.meant && !found.readAs ? found.meant : sq;
  // S2 (Juno, DZ-5): a sentence (four words or more, no title or author hit) is a question. The page opens with an
  // Ask Stoa block, and the word matches follow under their own line. With no matches at all it still opens with Ask
  // Stoa, then Did you mean (Juno, #585).
  const sentence = Boolean(q) && !home.startsWith('/discover') && sq.split(/\s+/).filter(Boolean).length >= 4 && !found.exact?.size && !found.meant && (state4 === 'results' || state4 === 'closest' || state4 === 'nothing');
  const title = sentence && state4 === 'results'
    ? `${plural(found.length)} that mention these words`
    : !q
    ? home === '/discover' ? null : 'All books'
    : state4 === 'results'
      ? isTotal(found.length) ? `Every book for “${shownFor}”` : `${plural(found.length)} for “${shownFor}”`
      : state4 === 'filtered'
        ? `${plural(found.before)} for “${sq}”`
        : state4 === 'error'
          ? `“${sq}”`
          : state4 === 'closest'
            ? `No exact match for “${sq}”`
            : `No books for “${sq}”`;
  const rows = state4 === 'closest' ? closest : state4 === 'results' ? shown : [];
  // Under Highly ranked, a quiet line where the ranked books end (LABELS.md, Juno's copy pass §3).
  const cut = state4 === 'results' && sort === 'rank' ? shown.findIndex((b) => !b.ranked) : -1;
  const slugs = [...new Set(subjects.map(slugOf))];
  const one = genres.length === 1 && !slugs.length ? genreShort[genres[0]] : slugs.length === 1 && !genres.length ? labels[slugs[0]] : '';
  const where = one ? `More in ${one}` : q ? 'More results' : 'More books';
  // Show more: "Showing 30 of 86" over an outlined button; once every row is in, the line says so.
  const more =
    state4 === 'results' && shown.length && (found.length > shown.length || from)
      ? found.length > shown.length
        ? isTotal(found.length) ? `Showing ${plural(shown.length)}` : `Showing ${shown.length.toLocaleString('en-US')} of ${found.length.toLocaleString('en-US')}`
        : isTotal(found.length) ? 'Showing every book' : `Showing all ${found.length.toLocaleString('en-US')}`
      : null;
  return { state4, sq, closest, title, sentence, rows, cut, divider: cut > 0 ? `${where}, newest first` : null, more, moreButton: Boolean(more) && found.length > shown.length };
}

/** The list's items for a view: its rows, the quiet line where the ranked ones end, and Show more under them. */
export function roomItems(rows, view, { onMore } = {}) {
  const items = [...rows];
  if (view.divider && items[view.cut]) items.splice(view.cut, 0, Object.assign(tag('li', 'rs-div'), { textContent: view.divider }));
  if (view.more) {
    const li = tag('li', 'rs-more');
    if (view.moreButton) {
      const button = tag('button', 'buy rs-more-b', 'Show more');
      button.type = 'button';
      if (onMore) button.addEventListener('click', onMore);
      li.append(tag('p', null, view.more), button);
    } else li.append(tag('p', null, view.more));
    items.push(li);
  }
  return items;
}

/** Go to's rows (§5): the sheet's own (search-sheet.js goTo) from the same sources, at most three. */
export function goRowsFor(q, shown, related, { subjects, lists }, mine = false) {
  const topics = Object.values(related?.pages || {}).filter((t) => t && typeof t.href === 'string' && t.href.startsWith('/') && typeof t.label === 'string');
  return goTo(q, { authors: authorsIn(q, shown, 10), genres: subjectMatches(q, subjects), topics, lists, mine }).rows;
}

/** Go to as drawn under the heading. */
export function goList(go) {
  const ul = tag('ul', 'rs-go');
  ul.setAttribute('aria-label', 'Go to');
  for (const r of go) {
    const li = tag('li');
    const link = Object.assign(tag('a'), { href: r.href });
    if (r.kind === 'person') link.append(monoTile(r.label, document));
    const tx = tag('span', 'rs-go-tx');
    tx.append(tag('span', 'rs-go-t', r.label), ...(r.meta ? [tag('span', 'rs-go-k', r.meta)] : []));
    link.append(tx);
    const n = countLine(r);
    if (n) link.append(tag('span', 'rs-go-n', n));
    li.append(link);
    ul.append(li);
  }
  return ul;
}

/** Related topics, as drawn after the fifth row: null when the answer names none. */
export function relatedItem(found, related) {
  const keys = relatedTopics(found, related);
  if (!keys.length) return null;
  const li = Object.assign(document.createElement('li'), { className: 'rs-rel' });
  const s = document.createElement('section');
  s.setAttribute('aria-labelledby', 'rs-rel-h');
  const h = Object.assign(document.createElement('h2'), { className: 'sh', id: 'rs-rel-h', textContent: 'Related topics' });
  const ul = Object.assign(document.createElement('ul'), { className: 'rs-au' });
  for (const t of topicRows(keys, related)) {
    const a = Object.assign(document.createElement('a'), { href: t.href });
    a.append(Object.assign(document.createElement('span'), { className: 'rs-rel-t', textContent: t.label }), Object.assign(document.createElement('span'), { className: 'rs-rel-m', textContent: t.meta }));
    const item = document.createElement('li');
    item.append(a);
    ul.append(item);
  }
  s.append(h, ul);
  li.append(s);
  return li;
}

/** Where Related topics goes: after the fifth book (or the last, when fewer), never after the quiet line or Show more. */
export const relatedAt = (children) => {
  const books = [...children].filter((x) => !x.matches('.rs-div, .rs-more, .rs-rel, .find-meaning, .find-meaning-row'));
  return books[Math.min(5, books.length) - 1] || null;
};

function wire({ form, input, list, status, none, browse, account, inline }) {
  // "Not here? Search Amazon for …", last under the results on the search page (WS-28; scripts/buy.mjs).
  const amazon = inline ? null : document.querySelector('[data-search] .find-amazon[data-tag]');
  const amazonFor = (q) => {
    if (!amazon) return;
    const href = q ? amazonQueryHref(q, amazon.dataset.tag, amazon.dataset.market) : null;
    amazon.hidden = !href;
    if (!href) return;
    const a = amazon.querySelector('a');
    a.href = href;
    a.replaceChildren(`Search Amazon for “${shownQuery(q)}”`, Object.assign(document.createElement('span'), { textContent: '\u00a0↗', ariaHidden: 'true' }));
    a.setAttribute('aria-label', `Search Amazon for “${shownQuery(q)}” (opens Amazon in a new tab)`);
  };
  let core = null;
  // No total book count anywhere: a number that is the whole catalog is never shown.
  const isTotal = (n) => Boolean(core?.count) && n >= core.count;
  let idle = '';
  let latest = 0; // only the newest keystroke's answer is drawn
  // The Reading Room's /browse pages by 20 (SPEC-DISCOVER-SYSTEM §5); the older pages by 30.
  const pageSize = G?.rr && !inline ? 20 : PAGE_MAX;
  let limit = pageSize;
  let asWords = null; // a query the reader wants searched as plain words, not read as a request
  // Sort and filters (/search only; refine.js): they live in the URL, and the toolbar is built once the
  // core has loaded, since its subjects come from there.
  let state = { q: '', sort: 'match', subjects: [], genres: [], published: '', length: '' };
  // The Reading Room's search page (SPEC-RR-SEARCH.md): with no query it lists every book, Highly ranked first.
  const RR = Boolean(G?.rr) && !inline;
  const title = RR ? document.querySelector('[data-rr] .rs-head h1') : null;
  // With no query there's nothing to be relevant to, so the default order is Stoa's (or newest, with no export).
  const sortOf = (s) => (RR && !s.q && s.sort === 'match' ? (core?.rank ? 'rank' : 'new') : s.sort);
  let tools = null;
  let toolsOpen = false; // Gallery phone: the reader opened Filter and sort, so it stays open
  const ready = () => (core ? Promise.resolve(core) : loadCore().then((c) => (core = c)));

  // Everything one query needs: its shards (or ISBN file), the ranking, then the rows to show. A file
  // that can't load leaves the answer short, and the page says so instead of "no match" (Sage, #92, #97).
  // A file from a newer build than the core (a deploy landed meanwhile): forget every file and start
  // again once, so rows never come from the wrong positions (Forge, #111).
  const renew = () => {
    core = null;
    az = null;
    files.clear();
    loaded.clear();
  };
  // F1 (UX audit Nov 28): the people search finds (/lists/people.json, the sheet's file), read once.
  let people = null;
  const peopleReady = () => (people ? Promise.resolve(people) : get('/lists/people.json').then((j) => (people = Array.isArray(j?.people) ? j.people : []), () => (people = [])));
  const answer = async (q, max, retry = true) => {
    // The Reading Room's Go to, More in and Closest topics read /related-topics.json; it loads with the word files,
    // so the page draws once, whole, and nothing moves in after (Vera's CLS gate).
    const relatedP = RR ? get('/related-topics.json').catch(() => null) : Promise.resolve(null);
    const c = await ready();
    await azReady(c).catch(() => {});
    // A query that names a person is searched as typed, never corrected ("derek sivers" is not "derek divers").
    const named = RR && q ? peopleIn(q, await peopleReady()) : [];
    try {
      // plain: the reader asked for the plain word search of this query
      const a = await answerQuery(c, q, { max, state: { ...state, sort: sortOf(state) }, plain: asWords === q || named.length > 0, rr: RR, inline, order: roomOrder(c), retry });
      // F1: the person's first picks, in the rows /browse draws, read by id from the same index.
      const ids = named.find((r) => r.kind === 'person')?.picks || [];
      const by = ids.length ? await booksById(c, ids, get).catch(() => new Map()) : new Map();
      const who = named.find((r) => r.kind === 'person')?.label || '';
      const picks = ids.filter((id) => by.has(id)).map((id) => Object.assign(by.get(id), { ranked: Boolean(c.rank?.[by.get(id).i]), standing: c.basis?.[by.get(id).i] || '', trustText: leadWith(trustAt(c, by.get(id).i), who) }));
      return { ...a, related: await relatedP, named, picks };
    } catch (e) {
      if (!e.stale) throw e;
      renew();
      return answer(q, max, false);
    }
  };

  // The Reading Room's sort keys: A to Z (core.az) and, under Highly ranked, the unranked tail newest first.
  let az = null;
  const roomOrder = (c) => (RR ? { titleOrder: az, tail: 'new' } : {});
  // A to Z's order (scripts/index.mjs search/az.json), loaded the first time that sort is asked for.
  const azReady = async (c) => {
    if (!RR || state.sort !== 'az' || az) return;
    const j = fresh(c, await get('/search/az.json'));
    az = new Map(j.az.map((i, k) => [i, k]));
  };
  // Every book, for /browse with no query: the filters and the sort over the whole index, no word files needed.
  const answerAll = async (max) => {
    const c = await ready();
    await azReady(c).catch(() => {});
    const ix = shardIndex(c);
    const ranking = c.rank ? { order: new Map(Object.entries(c.rank).map(([i, o]) => [Number(i), o])) } : null;
    const how = { ranking, idOf: (b) => b.i, ...roomOrder(c) };
    const found = refine(ix.books, { ...state, sort: sortOf(state) }, how);
    // What each Grade option leaves on the list, the other filters kept.
    found.countWith = (change) => refine(ix.books, { ...state, ...change, sort: 'az' }, how).length;
    const shown = await rowsFor(c, found.slice(0, max));
    shown.forEach((r, k) => Object.assign(r, { ranked: Boolean(c.rank?.[found[k].i]), trustText: trustLed(c, found[k].i, state) }));
    // Stoa rank: each ranked row's place on this list (4b), as the build's first screen numbers it.
    if (sortOf(state) === 'rank') shown.forEach((r, k) => (r.n = r.ranked ? k + 1 : 0));
    return { ix, found, shown, failed: false, unchecked: false, closest: [] };
  };

  // The query reading step (Nova, stoareads-app #175): after the plain results are drawn, and only once the
  // reader has stopped typing, a query of two or more words with no exact title or author match is sent to
  // the app, which reads it into filters. A date the words asked for is applied; subjects are offered as
  // one-tap chips; the rest is named as "not a filter yet" (refine.js planReading). If the app is slow or
  // down, nothing changes: the plain search stands, with no error (Juno, SPEC §5).
  const READ_URL = 'https://stoareads.app/api/search/interpret';
  const readings = new Map();
  let offered = { q: '', offer: [], unsupported: [] };
  let readTimer;
  const fetchReading = (q) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    return fetch(READ_URL, { method: 'POST', body: readingBody(q), headers: { 'content-type': 'text/plain' }, credentials: 'omit', signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .finally(() => clearTimeout(t));
  };
  const later2 = (q, a, me) => {
    clearTimeout(readTimer);
    if (!q || isbn13(q) || asWords === q || a.failed || a.found.exact?.size || words(q).length < 2) return;
    readTimer = setTimeout(() => {
      if (me !== latest) return;
      if (!readings.has(q)) readings.set(q, fetchReading(q));
      readings.get(q).then((answer) => {
        if (me !== latest || !answer) return;
        const plan = planReading(q, a.found, state, answer, Object.keys(core.subjects));
        offered = { q, ...plan };
        if (plan.apply.published) {
          state = { ...state, ...plan.apply };
          const url = new URL(location.href);
          writeState(url.searchParams, state, stateOpts());
          history.replaceState(null, '', url);
          run(input.value, { keep: false });
        } else if (plan.offer.length || plan.unsupported.length) paintTools(a.found);
      });
    }, 700);
  };

  // Related books (argmax engine 39, meaning-fill.js): once the reader stops typing, a short word list with no named
  // book asks Stoa's meaning search, and the shelf books it finds that share a topic with the list follow it under
  // their own line. The words' own rows and count never change; slow, capped or down adds nothing.
  const nearBy = new Map();
  let meaningTimer;
  const meaningAfter = (q, a, me) => {
    clearTimeout(meaningTimer);
    if (inline || !core?.h || !wantsMeaning(q, a.found, { plain: asWords === q, filtered: filtered(state), failed: a.failed || a.unchecked })) return;
    meaningTimer = setTimeout(async () => {
      if (me !== latest) return;
      const c = core;
      const key = `${c.h}|${normalize(q)}`;
      if (!nearBy.has(key)) nearBy.set(key, fetchNear(q, c.h));
      const pos = meaningRows(c, a.found, await nearBy.get(key));
      if (me !== latest || !pos.length) return;
      const rows = await rowsFor(c, pos.map((i) => ({ i }))).catch(() => []);
      if (me !== latest || !rows.length) return;
      if (c.rank) rows.forEach((r, k) => Object.assign(r, { ranked: Boolean(c.rank[pos[k]]), standing: c.basis?.[pos[k]] || '' }));
      if (RR) rows.forEach((r, k) => (r.trustText = trustLed(c, pos[k], state)));
      const line = RR ? el('li', 'rs-div find-meaning', 'Related books') : el('li', 'find-divider find-meaning');
      if (!RR) line.append(el('h2', null, 'Related books'));
      const added = rows.map((b) => rowFor(b));
      for (const li of added) li.classList.add('find-meaning-row');
      // Straight after the word rows, above Related topics (which follows the first five books, these included).
      const rel = list.querySelector(':scope > .rs-rel');
      if (rel) rel.before(line, ...added);
      else list.append(line, ...added);
      list.hidden = false;
    }, 700);
  };

  // A change to a filter or the sort: a new history entry, so Back undoes it, then the search again.
  const change = (next) => {
    state = { ...state, ...next };
    const url = new URL(location.href);
    writeState(url.searchParams, state, stateOpts());
    history.pushState(null, '', url);
    for (const d of tools?.querySelectorAll('details[open]') || []) d.open = false;
    return run(input.value);
  };

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  // One choice list in a disclosure: tapping a choice applies it at once (Juno, SPEC §5).
  const menu = (label, name, options, type, isOn, onPick, countOf = null) => {
    const d = el('details', 'find-tool');
    const sum = el('summary', null, label);
    // On a phone the sort button says just "Sort", so the row fits; the menu shows which one is on (Sage, #156).
    if (name === 'sort' && !RR) {
      // One flex child, so the summary's gap doesn't open "Sort : Relevance" (Juno, #156).
      const text = el('span');
      text.append('Sort', el('span', 'find-sort-now', label.replace(/^Sort/, '')));
      sum.replaceChildren(text);
    }
    const box = el('fieldset', 'find-menu');
    box.append(el('legend', 'sr-only', label));
    for (const [value, text, tier] of options) {
      const lab = el('label');
      const inp = Object.assign(document.createElement('input'), { type, name, value, checked: isOn(value) });
      inp.addEventListener('change', () => onPick(value, inp.checked));
      lab.append(inp, ' ');
      // A grade option leads with its mark (Juno, Nov 28); the words say it, so the mark is hidden from readers.
      if (tier) {
        const m = el('span', 'stg stg-m');
        m.dataset.tier = tier;
        m.setAttribute('aria-hidden', 'true');
        lab.append(m, ' ');
      }
      lab.append(text);
      // S10: each option says how many books it leaves; one that leaves none stays in place, disabled in soft ink.
      const n = countOf ? countOf(value) : null;
      if (Number.isInteger(n)) {
        lab.append(el('span', 'find-n', n.toLocaleString('en-US')));
        if (!n && !inp.checked) {
          inp.disabled = true;
          lab.setAttribute('aria-disabled', 'true');
          lab.classList.add('find-zero');
        }
      }
      box.append(lab);
    }
    d.append(sum, box);
    // The toolbar scrolls sideways, which would clip a list hung below it, so the list is placed on the
    // screen under its button. Escape or a tap elsewhere closes it; one list is open at a time.
    d.addEventListener('toggle', () => {
      if (!d.open) return;
      for (const o of tools.querySelectorAll('details[open]')) if (o !== d) o.open = false;
      const r = sum.getBoundingClientRect();
      box.style.top = `${Math.round(r.bottom + 4)}px`;
      // Measure at the left edge first: hung under a button, a fixed box shrinks to the space on its right, so
      // its width would read short and the box would run to the screen edge (Vera, #729: the Grade menu at 375).
      box.style.left = '0px';
      box.style.left = `${Math.round(Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)))}px`;
    });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && d.open) {
        d.open = false;
        sum.focus();
      }
    });
    return d;
  };
  const chip = (text, onRemove) => {
    const b = el('button', 'find-chip');
    b.type = 'button';
    b.setAttribute('aria-label', `Remove ${text}`);
    b.append(text, el('span', 'find-chip-x', '✕'));
    b.addEventListener('click', onRemove);
    return b;
  };
  // The toolbar (Subject, Published, Sort) and the chips for what's applied. Folded behind one button
  // when the first result is the exact title or author asked for: a known book needs no filters (R4).
  // The Reading Room's quiet filters (SPEC-RR-SEARCH.md §2): one row of text controls (Topic, Length, Published,
  // Sort), then what's applied as text with a 44px ×, and "Clear all" with two or more. No pills.
  const slugOf = (id) => G.subjects[id] || id;
  // A genre's slug in a link (subject=biography-and-memoir) reads as the subject ids it holds. G.subjects maps the
  // other way (id to slug), so passing it as the renames turned subject=lives into a slug no id matched, and the
  // filter fell off on every load, Back included (S9, Vera B).
  const slugIds = () => {
    const out = {};
    for (const [id, slug] of Object.entries(G?.subjects || {})) if (slug !== id && !Object.hasOwn(core.subjects, slug)) (out[slug] ||= []).push(id);
    return out;
  };
  const paintRoomTools = (found) => {
    const ids = Object.keys(core.subjects);
    const topicIds = (slug) => ids.filter((id) => slugOf(id) === slug);
    const onTopic = (slug) => state.subjects.some((id) => slugOf(id) === slug);
    const sort = sortOf(state);
    const sorts = (state.q ? ['match', 'new', 'az'] : ['rank', 'new', 'az']).filter((k) => k !== 'rank' || core.rank);
    const row = el('div', 'find-toolbar');
    const by = state.q && found.countWith ? found.countWith : null;
    // Length shows only where the catalog knows the pages of most of these books (Juno, DZ-5): at least 60% of the
    // query's books, the other filters kept. A length already picked keeps its control, so it can be undone.
    const lengthKnown = () => {
      if (state.length || !by) return true;
      const all = by({ length: '' });
      const known = Object.keys(LENGTHS).reduce((n, k) => n + by({ length: k }), 0);
      return all > 0 && known / all >= 0.6;
    };
    // Topic is the genres by their short names, in Discover's order, as the genre tiles (R3-53, Juno).
    const gs = roomGenres();
    const topic = gs
      ? menu('Topic', 'subject', gs.list.map(([id, , short]) => [id, short]), 'checkbox', (id) => state.genres.includes(id), (id, on) =>
          change({ genres: on ? [...new Set([...state.genres, id])] : state.genres.filter((x) => x !== id) }),
        by && ((id) => by({ genres: [id] })))
      : menu('Topic', 'subject', Object.entries(G.labels), 'checkbox', onTopic, (slug, on) =>
          change({ subjects: on ? [...new Set([...state.subjects, ...topicIds(slug)])] : state.subjects.filter((id) => slugOf(id) !== slug) }),
        by && ((slug) => by({ subjects: topicIds(slug) })));
    row.append(
      topic,
      // The Stoa grade (SPEC-STOA-GRADE): only where the index carries grades.
      // Thresholds, highest first, each with its mark and what it leaves counted live, on a list as on a search (Juno,
      // Nov 28).
      // Browse's Recommended by: the tech builder groups with a verified pick, any chosen one matching, each
      // with what it leaves counted live. Browse only, so Discover stays as it is; a choice made elsewhere keeps its chip.
      ...(core.rb && HOME === '/browse' ? [menu('Recommended by', 'by', Object.entries(RECOMMENDERS), 'checkbox', (k) => (state.by || []).includes(k), (k, on) =>
        change({ by: on ? [...new Set([...(state.by || []), k])] : (state.by || []).filter((x) => x !== k) }),
        found.countWith && ((k) => found.countWith({ by: [k] })))] : []),
      ...(core.grade ? [menu(state.grade ? `Grade: ${GRADES[state.grade]}` : 'Grade', 'grade', [['', 'Any grade'], ...Object.entries(GRADES).sort(([a], [b]) => b - a).map(([v, t]) => [v, t, v])], 'radio', (v) => (state.grade || '') === v, (v) => change({ grade: v }), found.countWith && ((v) => found.countWith({ grade: v })))] : []),
      ...(lengthKnown() ? [menu('Length', 'length', [['', 'Any length'], ...Object.entries(LENGTHS)], 'radio', (v) => state.length === v, (v) => change({ length: v }), by && ((v) => by({ length: v })))] : []),
      menu('Published', 'published', [['', 'Any time'], ...Object.entries(RR_PUBLISHED)], 'radio', (v) => state.published === v, (v) => change({ published: v }), by && ((v) => by({ published: v }))),
      menu('Sort', 'sort', sorts.map((k) => [k, RR_SORTS[k]]), 'radio', (v) => sort === v, (v) => change({ sort: v })),
    );
    const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
    const on = [];
    for (const slug of [...new Set(state.subjects.map(slugOf))])
      on.push([`Topic: ${G.labels[slug] || slug}`, () => change({ subjects: state.subjects.filter((id) => slugOf(id) !== slug) })]);
    for (const id of state.genres || []) on.push([`Topic: ${gs?.short[id] || id}`, () => change({ genres: state.genres.filter((x) => x !== id) })]);
    for (const k of state.by || []) on.push([`Recommended by: ${RECOMMENDERS[k]}`, () => change({ by: state.by.filter((x) => x !== k) })]);
    if (state.grade) on.push([`Grade: ${GRADES[state.grade]}`, () => change({ grade: '' })]);
    if (state.length) on.push([`Length: ${lower(LENGTHS[state.length].replace(/ \(.*/, ''))}`, () => change({ length: '' })]);
    if (state.published) on.push([`Published: ${lower(publishedLabel(state.published))}`, () => change({ published: '' })]);
    const active = el('p', 'rs-on');
    for (const [text, off] of on) {
      const item = el('span', 'rs-f');
      const x = el('button', 'rs-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', `Remove ${text}`);
      x.addEventListener('click', off);
      item.append(el('span', null, text), x);
      active.append(item);
    }
    // Filters that leave nothing: the "Clear filters" button below says it once (Juno, #259).
    if (on.length >= 2 && found.length) {
      const clear = el('button', 'rs-clear', 'Clear all');
      clear.type = 'button';
      clear.addEventListener('click', () => change({ subjects: [], genres: [], published: '', length: '', grade: '', by: [] }));
      active.append(clear);
    }
    // What the query reading step offered: a topic to add in one tap, as text.
    const mine = offered.q === state.q ? offered : { offer: [] };
    // With genres, an offered subject is offered as the one genre it means (lives: Biography); a subject that spans
    // genres (business) isn't offered, since "Only Business" would hide Startups and Leadership.
    const offers = gs
      ? [...new Set(mine.offer.map((x) => gs.from[x]).filter((ids) => ids?.length === 1).map(([id]) => id))].filter((id) => !state.genres.includes(id))
      : mine.offer.filter((x) => !state.subjects.includes(x));
    for (const id of offers.slice(0, 2)) {
      const add = el('button', 'rs-clear rs-offer', `Only ${gs ? gs.short[id] : G.labels[slugOf(id)] || core.subjects[id]?.label || id}`);
      add.type = 'button';
      add.addEventListener('click', () => change(gs ? { genres: [...state.genres, id] } : { subjects: [...state.subjects, ...topicIds(slugOf(id))] }));
      active.append(add);
    }
    active.hidden = !active.childElementCount;
    tools.replaceChildren(row, active);
    tools.hidden = !found.length && !filtered(state);
  };
  const paintTools = (found) => {
    if (!tools) {
      // Gallery /browse ships an empty slot for the toolbar, so its height is held before results load.
      tools = (RR && document.querySelector('[data-rr] .find-tools')) || (!inline && status.parentNode?.querySelector(':scope > .find-tools:empty')) || el('div', 'find-tools');
      document.addEventListener('click', (e) => {
        for (const o of tools.querySelectorAll('details[open]')) if (!o.contains(e.target)) o.open = false;
      });
      addEventListener('scroll', () => tools.querySelectorAll('details[open]').forEach((o) => (o.open = false)), { passive: true });
      tools.setAttribute('role', 'group');
      tools.setAttribute('aria-label', 'Filter and sort');
      if (!tools.isConnected) status.before(tools);
    }
    if (RR) return paintRoomTools(found);
    const subjects = Object.entries(core.subjects);
    const label = (id) => core.subjects[id]?.label || id;
    const exactFirst = found.length > 0 && found.exact?.has(found[0].i) && !filtered(state) && state.sort === 'match';
    const row = el('div', 'find-toolbar');
    row.append(
      menu('Subject', 'subject', subjects.map(([id, x]) => [id, x.label || id]), 'checkbox', (v) => state.subjects.includes(v), (v, on) =>
        change({ subjects: on ? [...state.subjects, v] : state.subjects.filter((x) => x !== v) }),
      ),
      menu('Published', 'published', [['', 'Any time'], ...Object.entries(PUBLISHED)], 'radio', (v) => state.published === v, (v) => change({ published: v })),
      menu(`Sort: ${sortLabel(state.sort)}`, 'sort', Object.keys(SORTS).filter((k) => k !== 'rank' || core.rank).map((k) => [k, sortLabel(k)]), 'radio', (v) => state.sort === v, (v) => change({ sort: v })),
    );
    const chips = el('div', 'find-chips');
    for (const id of state.subjects) chips.append(chip(label(id), () => change({ subjects: state.subjects.filter((x) => x !== id) })));
    if (state.published) chips.append(chip(publishedLabel(state.published), () => change({ published: '' })));
    if (filtered(state)) {
      const clear = el('button', 'link-button find-clear', 'Clear all');
      clear.type = 'button';
      clear.addEventListener('click', () => change({ subjects: [], genres: [], published: '', length: '' }));
      chips.append(clear);
    }
    // What the query reading step offered for this query: subjects to add in one tap, and what isn't a filter.
    const mine = offered.q === state.q ? { ...offered, unsupported: found.readAs?.cant ? [] : offered.unsupported } : { offer: [], unsupported: [] }; // the status line may already say it
    const offer = mine.offer.filter((id) => !state.subjects.includes(id));
    if (offer.length || mine.unsupported.length) {
      const from = el('span', 'find-from', 'From your search:');
      chips.append(from);
      for (const id of offer) {
        const add = el('button', 'find-chip find-offer', `+ ${label(id)}`);
        add.type = 'button';
        add.setAttribute('aria-label', `Show only ${label(id)}`);
        add.addEventListener('click', () => change({ subjects: [...state.subjects, id] }));
        chips.append(add);
      }
      if (mine.unsupported.length) chips.append(el('span', 'find-unsupported', `${mine.unsupported.map((x) => `“${x}”`).join(', ')}: not a filter yet.`));
    }
    chips.hidden = !filtered(state) && !offer.length && !mine.unsupported.length;
    // Gallery on a phone (Juno, #181): always one 44px "Filter and sort" button, open once tapped.
    const folded = G ? !toolsOpen && (exactFirst || matchMedia('(max-width: 899px)').matches) : exactFirst;
    if (folded) {
      const open = el('button', G ? 'btn ghost find-open-tools' : 'link-button find-open-tools', 'Filter and sort');
      open.type = 'button';
      open.setAttribute('aria-expanded', 'false');
      open.addEventListener('click', () => {
        toolsOpen = true;
        row.hidden = false;
        open.remove();
        row.querySelector('summary')?.focus();
      });
      row.hidden = true;
      tools.replaceChildren(open, row, chips);
    } else tools.replaceChildren(row, chips);
    // Gallery: no filters on a page with no results unless one is applied; they can't help there (Juno, #181).
    tools.hidden = Boolean(G) && !found.length && !filtered(state);
  };

  // Every match was filtered out: say so, and offer the way back (NN/g; Juno, SPEC §5).
  const noneFiltered = (before, q) => {
    const p = el('p');
    // A grade that leaves nothing says so in the list's own words, with the one way back (Juno, Nov 28).
    if (state.grade) {
      const topics = [...(state.genres || []).map((id) => roomGenres()?.short[id] || id), ...[...new Set(state.subjects.map(slugOf))].map((x) => G?.labels?.[x] || x)];
      p.append(el('strong', null, topics.length === 1 ? `No books at this grade in ${topics[0]}.` : q ? `No books at this grade for “${q}”.` : 'No books at this grade.'));
      const all = el('button', 'button secondary', 'Show all grades');
      all.type = 'button';
      all.addEventListener('click', () => change({ grade: '' }));
      none.replaceChildren(p, all);
      return;
    }
    p.append(el('strong', null, before === 1 ? `The one book for “${q}” doesn’t match these filters.` : `None of the ${plural(before)} for “${q}” match these filters.`));
    const clear = el('button', 'button secondary', 'Clear filters');
    clear.type = 'button';
    clear.addEventListener('click', () => change({ subjects: [], genres: [], published: '', length: '', grade: '', by: [] }));
    none.replaceChildren(p, clear);
  };

  // /browse's first screen, drawn by the build (scripts/browse-first.mjs) with no query, or by the Worker for the query
  // in the address (worker/browse-first.js, which marks it data-pre-q): its rows by id, for the first draw only, and
  // only when that draw is the same view (that query, no filters, the default sort) from the same index build. Either
  // way the mark goes, so browse-q.js's rule that hides it under a query or filters no longer applies.
  const takeFirstScreen = (q, from) => {
    if (!('pre' in list.dataset)) return null;
    const forQ = list.dataset.preQ ?? '';
    const same = list.dataset.pre === core?.h && q === forQ && !from && !filtered(state) && state.sort === 'match' && limit === pageSize;
    delete list.dataset.preQ;
    const rows = same ? new Map([...list.querySelectorAll(':scope > li.find-item')].map((li) => [li.dataset.id, li])) : null;
    delete list.dataset.pre;
    document.querySelector('[data-rr] .find-tools[data-pre]')?.removeAttribute('data-pre');
    return rows;
  };

  // The Reading Room's states (SPEC-RR-SEARCH.md §4): results; the closest books when none has every word but some
  // clear the relevance floor; "We don't list" with the Amazon line first when none does; every book with no query.
  const head = title?.parentNode;
  const amazonBox = RR ? document.querySelector('[data-rr] .find-amazon') : null;
  const drawRoom = (q, a, from = 0) => {
    const { found, shown, unchecked } = a;
    const view = roomView(q, a, { sort: sortOf(state), subjects: state.subjects, genres: state.genres || [], genreShort: roomGenres()?.short || {}, count: core?.count, labels: G.labels, from });
    const { state4, sq, closest } = view;
    paintTools(state4 === 'results' || state4 === 'filtered' ? found : []);
    head.querySelector('.rs-close')?.remove();
    head.classList.remove('rs-nothing');
    // F1 (Juno on #728): a query that names a person is a match. Their row, Picks by {name} and See all lead; the word
    // matches follow under Books, and the no-match heading, The closest we have and the Amazon line stay away.
    const person = q && !state.subjects.length && !state.genres?.length ? (a.named || []).find((r) => r.kind === 'person') || null : null;
    const theirs = new Set((person ? a.picks || [] : []).map((b) => String(b.id)));
    const rows = person ? (state4 === 'results' ? view.rows.filter((b) => !theirs.has(String(b.id))) : []) : view.rows;
    head.classList.toggle('rs-q', Boolean(q));
    const headLine = view.title ?? (markQuickStart() || 'Discover');
    const { sentence } = view;
    head.parentNode.querySelector(':scope > .rs-askq')?.remove();
    if (sentence) {
      // One button, the same words as the sheet's first row (Juno): the query wraps and is never cut.
      const box = el('div', 'rs-askq');
      box.append(Object.assign(el('a', 'dz-btn2 rs-askq-b', `Ask Stoa: “${sq}”`), { href: askHref(q) }));
      head.before(box);
    }
    // With a query the line is a status under the bar, not the page's title (Juno, R3-24): the h1 says "Search results"
    // for the heading outline, out of sight, and the line shown is a p.
    head.querySelector(':scope > .rs-ql')?.remove();
    title.classList.toggle('vh', Boolean(q));
    title.textContent = q ? 'Search results' : headLine;
    if (q && !person) title.after(el('p', 'rs-ql', headLine));
    // A row the build drew (scripts/browse-first.mjs) or the Worker drew (worker/browse-first.js) with this roomRow
    // from this index stays as it is, with what site.js has marked on it since (On your list, I've read it), so it
    // never repaints.
    const pre = takeFirstScreen(q, from);
    const more = () => {
      limit += pageSize;
      run(input.value, { keep: true });
    };
    list.replaceChildren(...roomItems(rows.map((b) => pre?.get(String(b.id)) || rowFor(b)), person ? { ...view, divider: null, more: rows.length ? view.more : null } : view, { onMore: more }));
    if (state4 === 'closest' && !person) head.append(Object.assign(document.createElement('p'), { className: 'rs-close', textContent: 'The closest we have:' }));
    relatedAfter(state4 === 'results' && q && !state.subjects.length && !state.genres?.length ? found : [], shown.length);
    const after = head.parentNode;
    after.querySelector(':scope > .find-read')?.remove();
    after.querySelector(':scope > .rs-go')?.remove();
    after.querySelector(':scope > .rs-person')?.remove();
    // The line under the heading (§5): what an ask was searched as, with the door to asking it; or the spelling we read,
    // which can be undone. Never what search can't do.
    // Under the heading on /browse; on Discover, whose heading sits above the bar, under the bar. Either way just above the
    // filters and the books.
    const slot = after.querySelector(':scope > .find-tools') || list;
    const put = (x) => slot.before(x);
    const asked = !person && state4 === 'results' && !sentence && found.readAs && !found.readAs.none ? readLine(found.readAs) : '';
    if (asked) {
      const line = el('p', 'find-read rs-asked', `${asked}. `);
      line.append(Object.assign(el('a', null, 'Ask in your own words'), { href: askHref(q) }));
      put(line);
    } else if (!person && state4 === 'results' && found.meant && shown.length) {
      // S6 (Juno): say the correction in words, then the way back: "Showing results for meditations. Search for
      // meditatons instead."
      const undo = el('p', 'find-read');
      undo.append('Showing results for ', el('strong', null, found.meant), '. ');
      const button = el('button', 'rs-clear', '');
      button.append('Search for ', el('em', null, q), ' instead');
      button.type = 'button';
      button.addEventListener('click', () => {
        asWords = q;
        run(input.value);
      });
      undo.append(button);
      put(undo);
    }
    // F1: the person, their first picks in the same rows, the way to all of them, then Books for the other matches.
    if (person) {
      const box = el('section', 'rs-person');
      box.setAttribute('aria-label', person.label);
      const pp = goList([person]);
      pp.setAttribute('aria-label', 'People');
      box.append(pp);
      if (a.picks?.length) {
        const h = el('h2', 'sh rs-ph', `Picks by ${person.label}`);
        const ol = el('ol', 'rs-list find-list rs-picks');
        ol.setAttribute('role', 'list');
        ol.append(...a.picks.map((b) => rowFor(b)));
        box.append(h, ol);
      }
      if (Number.isInteger(person.n) && person.n > (a.picks?.length || 0)) {
        const all = el('p', 'rs-all');
        all.append(Object.assign(el('a', null, `See all ${person.n.toLocaleString('en-US')} picks`), { href: person.href }));
        box.append(all);
      }
      if (rows.length) box.append(el('h2', 'sh rs-ph', 'Books'));
      put(box);
    }
    // Go to (§5), directly under the heading: the topic, genre, list or author the query names, with its count.
    const go = !person && state4 === 'results' && q && !state.subjects.length && !state.genres?.length ? goRows(found.meant && !found.readAs ? found.meant : q, shown, a.related) : [];
    if (go.length) put(goList(go));
    list.hidden = !rows.length;
    endOfList(state4 === 'results' && q ? q : '', found, a.related, Boolean(asked));
    groupsAfter(state4 === 'results' ? q : '', shown, found, go);
    none.hidden = state4 !== 'error' && state4 !== 'filtered';
    if (state4 === 'error') none.replaceChildren(el('p', null, unchecked ? 'Couldn’t search ISBNs just now. Try again.' : MISSING));
    if (state4 === 'filtered') noneFiltered(found.before, q);
    // The Amazon line: last under results and the closest books, first when we list nothing; never with no query.
    // A misspelt query read as its closest spelling asks Amazon for the spelling it was read as (Juno, Nt4-J4).
    amazonFor(state4 === 'error' || !q || person ? '' : found.meant || q);
    // Nothing matched: the no-results page (§5), never the generic lists alone.
    noMatch(state4 === 'nothing' && !person ? q : '', a);
    if (browse) browse.hidden = true;
    credit();
    // The heading says the count; the status line repeats it for screen readers only, with the line under it.
    status.classList.toggle('sr-only', Boolean(q));
    status.textContent = !q
      ? isTotal(found.length) ? '' : plural(found.length)
      : person
        ? person.label
      : state4 === 'error'
        ? MISSING
        : state4 === 'closest'
          ? `No exact match for “${sq}”. The closest ${closest.length === 1 ? 'one' : plural(closest.length)}.`
          : state4 === 'filtered'
            ? 'No books with these filters'
            : [headLine, asked].filter(Boolean).join('. ');
    const next = from && shown.length > from && list.querySelectorAll('.find-item')[from]?.querySelector('a.find-title');
    if (next) next.focus();
    document.dispatchEvent(new Event('stoa:rows'));
  };

  // What an ask was searched as (§5): "Searched for grief", or how it was read when it named an author or dates.
  const readLine = (r) => (r.what?.length ? `Searched for ${andList(r.what)}` : r.how ? `Searched for books ${r.how}` : '');

  // Go to's rows on the results page, from the sheet on this page; a signed-in reader's may offer My Shelf.
  const goRows = (q, shown, related) => goRowsFor(q, shown, related, sheetSources(document.querySelector('#ss')), document.documentElement.hasAttribute('data-signed-in'));


  // At the end of the list (§5): "More in {genre of the top result}", and "Ask in your own words".
  const endOfList = (q, found, related, asked) => {
    list.parentNode.querySelector(':scope > .rs-end')?.remove();
    if (!q || !found.length) return;
    const g = state.subjects.length || state.genres?.length ? null : genreOf(found[0], related);
    const links = [];
    if (g) links.push([g.href, `More in ${g.label}`]);
    if (!asked) links.push([askHref(q), 'Ask in your own words']);
    if (!links.length) return;
    const ul = el('ul', 'rs-end rs-au');
    for (const [href, text] of links) {
      const li = el('li');
      li.append(Object.assign(el('a', null, text), { href }));
      ul.append(li);
    }
    list.after(ul);
  };

  // `from` is how many rows were already drawn when "Show more" asked for this draw (0 otherwise).
  const draw = (q, a, from = 0) => {
    if (RR) return drawRoom(q, a, from);
    const { found, shown, failed, unchecked, ix } = a;
    if (!inline) paintTools(found);
    list.replaceChildren(...shown.map((b) => rowFor(b)));
    // Ranking, honestly (Juno, SPEC §1; Rhea, CONTRACT §3): how much is ranked so far, above any list with
    // cards, and under the Stoa ranking sort a heading where the ranked books end.
    status.parentNode?.querySelector(':scope > .find-coverage')?.remove();
    // Gallery: the coverage line stays off the results (Juno, #181); How we rank says it.
    if (!inline && !G && core?.ranked && shown.length) {
      const cov = document.createElement('p');
      cov.className = 'find-coverage';
      cov.textContent = `Ranked so far: ${plural(core.ranked.ranked)}`;
      list.before(cov);
      const cut = state.sort === 'rank' ? shown.findIndex((b) => !b.ranked) : -1;
      if (cut > 0) {
        const h = document.createElement('li');
        h.className = 'find-divider';
        h.append(Object.assign(document.createElement('h2'), { textContent: 'Not yet ranked' }), Object.assign(document.createElement('p'), { textContent: 'We haven’t gathered enough evidence on these books yet. They follow in our usual order.' }));
        list.children[cut].before(h);
      }
    }
    status.parentNode?.querySelector(':scope > .find-read')?.remove();
    status.parentNode?.querySelector(':scope > .find-next')?.remove();
    // Gallery: a page that answers only part of the query always offers specific next steps (Vera's
    // baseline, BASELINE-com-vera.md §2): the nearest subject, a broader search, and Describe.
    if (G && !inline && shown.length && (found.partial || found.readAs || found.missed?.length)) status.after(nextSteps(q, ix, shown));
    // A request we read for the reader can be undone: one link back to the plain word search (Juno, #118).
    // It sits right under the status line, as part of "what we searched", not above the results (Juno, #138).
    if ((found.readAs || found.meant) && shown.length && !inline) {
      const undo = document.createElement('p');
      undo.className = 'find-read';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'link-button';
      // A spelling we corrected can be undone too: the reader may have meant it (Juno, #138).
      button.textContent = found.meant && !found.readAs ? `Search for “${q}” instead` : 'Search the words instead';
      button.addEventListener('click', () => {
        asWords = q;
        run(input.value);
      });
      undo.append(button);
      status.after(undo);
    }
    const all = !inline && from && shown.length === found.length;
    if ((found.length > shown.length || all) && shown.length) {
      let named = inline && namedShelf(ix.books, q);
      const more = document.createElement('li');
      more.className = 'find-more';
      if (inline) {
        if (found.partial) named = null;
        const link = document.createElement('a');
        link.href = named ? subjectHref(named.id) : searchHref(q);
        link.textContent = named ? `All ${plural(named.n)} on ${named.label} →` : `All ${plural(found.length)} that match →`;
        more.append(link);
      } else if (all) {
        // Every result is in: the line says so, and there's no button left to press (Juno, #111).
        more.append(isTotal(found.length) ? 'Showing every book.' : `Showing all ${found.length.toLocaleString('en-US')}.`);
      } else {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button secondary find-show-more';
        button.textContent = 'Show more';
        button.addEventListener('click', () => {
          limit += pageSize;
          run(input.value, { keep: true });
        });
        const line = document.createElement('span');
        line.textContent = isTotal(found.length) ? `Showing the best ${shown.length}.` : `Showing the best ${shown.length} of ${found.length.toLocaleString('en-US')}.`;
        more.append(line, button);
      }
      list.append(more);
    }
    list.hidden = !shown.length;
    none.hidden = Boolean(shown.length);
    amazonFor(unchecked || failed ? '' : found.meant || q);
    // Nothing to save when nothing matched, and above "Nothing on Stoa matches" it reads as the reason (Juno, #145).
    if (account) account.hidden = !found.length;
    const say = (text) => none.replaceChildren(Object.assign(document.createElement('p'), { textContent: text }));
    if (unchecked) say('Couldn’t search ISBNs just now. Try again.');
    else if (failed && !shown.length) say(MISSING);
    else if (!found.length && found.before) noneFiltered(found.before, q);
    else if (!found.length) fillNone(none, ix.books, q, ix, a.closest);
    credit();
    if (G && browse) browse.hidden = Boolean(found.length) || nearShelves(ix.books, q, 3, ix).length > 0;
    // With no results the block below says it in full, so the count is for screen readers only.
    status.classList.toggle('sr-only', !shown.length);
    status.textContent = unchecked
      ? 'Couldn’t search ISBNs just now'
      : failed
        ? MISSING
        : !found.length
          ? found.before
            ? 'No books with these filters'
            : 'No books match'
          : found.readAs?.none
            ? found.readAs.none
            : found.readAs && found.partial
            ? [`No book meets every part of “${q}”. The closest ${found.length === 1 ? 'one' : plural(found.length)}:`, found.readAs.cant].filter(Boolean).join(' ')
            : found.readAs
            ? [found.readAs.how ? `${plural(found.length)} ${found.readAs.how}.` : `${plural(found.length)} ${found.length === 1 ? 'matches' : 'match'} “${q}”.`, found.readAs.cant].filter(Boolean).join(' ')
            : found.meant
              ? didYouMean(found)
            : found.partial
              ? `No book matches every word of “${q}”. The closest ${found.length === 1 ? 'one' : plural(found.length)}:`
              : `${plural(found.length)} ${found.length === 1 ? 'matches' : 'match'} “${q}”`;
    // After "Show more": say how many now show, and carry on from the first new row (Juno, #111).
    const next = from && shown.length > from && list.querySelectorAll('.find-item')[from]?.querySelector('a.find-title');
    if (next) {
      status.textContent = `${shown.length === found.length ? 'Showing all' : `Showing the best ${shown.length} of`} ${plural(found.length)} that match “${q}”`;
      next.focus();
    }
  };

  // After the books, the other groups (SPEC-DISCOVER-SYSTEM §5), as in the search sheet: Authors (at most 10) whose
  // names hold every word typed, then the Subjects the query names. Separated by a hairline, never cards.
  // Related topics (SPEC-SEARCH-BAR §5, §13): after the fifth book, or the last if there are fewer, once per page, up
  // to three sub-genres with their genre and count. From Rhea's table and these results only (relatedTopics()); drawn
  // only with two or more, and never on a genre filter (a genre page's sub-genre line already does that job).
  let relatedTurn = 0;
  const relatedAfter = (found, n) => {
    const turn = ++relatedTurn;
    if (!found.length || !n) return;
    get('/related-topics.json')
      .then((related) => {
        if (turn !== relatedTurn) return;
        const li = relatedItem(found, related);
        const at = li && relatedAt(list.children);
        if (at) at.after(li);
      })
      .catch(() => {});
  };

  const groupsAfter = (q, shown, found, go = []) => {
    const named = new Set(go.map((r) => r.href));
    let box = list.parentNode.querySelector(':scope > .rs-groups');
    if (!box) {
      box = Object.assign(document.createElement('div'), { className: 'rs-groups' });
      list.after(box);
    }
    const parts = [];
    const sec = (id, title, items) => {
      const s = document.createElement('section');
      s.className = 'rs-g';
      s.setAttribute('aria-labelledby', id);
      const h = Object.assign(document.createElement('h2'), { className: 'sh', id, textContent: title });
      const ul = document.createElement('ul');
      ul.className = id === 'rs-gs' ? 'sj' : 'rs-au';
      for (const [href, text] of items) {
        const li = document.createElement('li');
        li.append(Object.assign(document.createElement('a'), { href, textContent: text }));
        ul.append(li);
      }
      s.append(h, ul);
      return s;
    };
    if (q && shown.length && !found.readAs) {
      const au = authorsIn(q, shown, 10);
      const rest = au.filter((a) => !named.has(`/browse?q=${encodeURIComponent(a.name)}`));
      if (rest.length) parts.push(sec('rs-ga', 'Authors', rest.map((a) => [`/browse?q=${encodeURIComponent(a.name)}`, `${a.name}, ${plural(a.n)}`])));
    }
    const subjects = [...document.querySelectorAll('#ss .ss-home #ss-s ~ .sj a[data-words]')].map((a) => ({ href: a.getAttribute('href'), label: a.textContent, words: (a.dataset.words || '').split(' ').filter(Boolean) }));
    const subs = q ? subjectMatches(q, subjects).filter((x) => !named.has(x.href)) : [];
    if (subs.length) parts.push(sec('rs-gs', 'Genres', subs.map((x) => [x.href, x.label])));
    box.replaceChildren(...parts);
    box.hidden = !parts.length;
  };

  // No results (§5): in order, whatever exists: "Did you mean" with the closest book as a full row that can be saved on
  // the spot, "Closest topics", then "Browse all N genres" (N from data-genres). Never the generic lists alone.
  const noMatch = (q, a) => {
    list.parentNode.querySelector(':scope > .rs-nomatch')?.remove();
    if (!q) return;
    const box = el('div', 'rs-nomatch');
    const sec = (id, title, body) => {
      const s = el('section', 'rs-nm');
      s.setAttribute('aria-labelledby', id);
      const h = el('h2', 'sh', title);
      h.id = id;
      s.append(h, body);
      return s;
    };
    // A sentence (S2) gets a Did you mean only when the closest book shares a title or author word with it; otherwise
    // Ask Stoa carries the page (Juno, after #585: "how do I negotiate a raise" never offers Deep Work).
    const book = meantFor(q, a.closest?.[0]);
    if (book) {
      const ol = el('ol', 'rs-list find-list');
      ol.setAttribute('role', 'list');
      ol.append(rowFor(book));
      box.append(sec('rs-nm-d', 'Did you mean', ol));
    }
    const keys = a.closest?.[0] ? closestTopics(a.near?.[0], a.related) : [];
    if (keys.length) {
      const ul = el('ul', 'rs-au rs-nm-t');
      for (const t of topicRows(keys, a.related)) {
        const link = Object.assign(el('a'), { href: t.href });
        link.append(el('span', 'rs-rel-t', t.label), el('span', 'rs-rel-m', t.meta));
        const li = el('li');
        li.append(link);
        ul.append(li);
      }
      box.append(sec('rs-nm-c', 'Closest topics', ul));
    }
    const all = el('p', 'rs-nm-all');
    all.append(Object.assign(el('a', null, G?.genres?.length ? `Browse all ${G.genres.length} genres` : 'Browse all genres'), { href: '/discover#genres' }));
    box.append(all);
    list.after(box);
  };

  // Back to a results page (dead-ends walk, .com, Nov 14): the rows Show more had added and the place on the page come
  // back with it. Both are kept in this entry's history state as the reader scrolls or opens a link; the first draw
  // after Back asks for that many rows, then puts the page where it was, which the browser can't do while the list is
  // still loading.
  let back = !inline && history.state?.find && typeof history.state.find.y === 'number' ? history.state.find : null;
  const keepFind = () => {
    if (inline) return;
    try {
      history.replaceState({ ...(history.state || {}), find: { y: Math.round(scrollY), limit } }, '');
      // The browser reads this entry's mode as Back lands, before start() runs, so it's set here as the place is kept:
      // the page's own restore once more rows or a search or filter are in play, the browser's on the built first
      // screen (Vera B, #553).
      if ('scrollRestoration' in history) history.scrollRestoration = limit > pageSize || location.search ? 'manual' : 'auto';
    } catch {}
  };
  if (!inline) {
    let t;
    addEventListener('scroll', () => (clearTimeout(t), (t = setTimeout(keepFind, 150))), { passive: true });
    document.addEventListener('click', (e) => e.target.closest?.('a[href]') && keepFind(), true);
    addEventListener('pagehide', keepFind);
  }
  const run = (raw, { keep = false } = {}) => {
    const q = raw.trim().slice(0, 100);
    const from = keep ? list.querySelectorAll('.find-item').length : 0;
    if (!keep) limit = back?.limit > pageSize && back.limit <= pageSize * 50 ? back.limit : pageSize;
    if (!inline) {
      const url = new URL(location.href);
      state.q = q;
      writeState(url.searchParams, state, stateOpts());
      // The plain word search the reader chose stays in the link, so a reload or a share keeps it (Vera, #118).
      if (q && asWords === q) url.searchParams.set('words', '1');
      else url.searchParams.delete('words');
      history.replaceState(null, '', url);
      document.title = q ? `Search: ${q}, StoaReads` : RR ? (HOME === '/discover' ? 'Discover nonfiction books, StoaReads' : 'All books, StoaReads') : 'Search, StoaReads'; // UX-11
      markQuickStart();
    }
    const me = ++latest;
    if (RR && !normalize(q)) {
      if (browse) browse.hidden = true;
      return answerAll(limit).then(
        (a) => me === latest && draw('', a, from),
        () => {
          if (me !== latest) return;
          none.hidden = false;
          none.replaceChildren(Object.assign(document.createElement('p'), { textContent: MISSING }));
        },
      );
    }
    if (!normalize(q)) {
      // Empty field: the box's page shows as normal (on /search, its ways to browse).
      if (tools) tools.hidden = true;
      list.replaceChildren();
      list.hidden = true;
      none.hidden = true;
      amazonFor('');
      if (browse) browse.hidden = false;
      credit();
      if (account) account.hidden = false;
      status.classList.remove('sr-only');
      status.textContent = idle;
      return Promise.resolve();
    }
    if (browse && !RR) browse.hidden = true;
    // Never "no match" before this query's files are in (Forge, batch 2): say it's searching meanwhile.
    // The Reading Room keeps the old results showing until the new ones arrive (SPEC-RR-SEARCH.md §4).
    const wait = setTimeout(() => {
      if (me !== latest || (RR && !list.hidden)) return;
      none.hidden = true;
      status.classList.remove('sr-only');
      status.textContent = 'Searching…';
    }, 150);
    return answer(q, inline ? INLINE_MAX : limit).then(
      (a) => {
        clearTimeout(wait);
        if (me === latest) draw(q, a, from);
        if (me === latest && !inline && !keep) later2(q, a, me);
        if (me === latest && !keep) meaningAfter(q, a, me);
      },
      () => {
        clearTimeout(wait);
        if (me !== latest) return;
        list.replaceChildren();
        list.hidden = true;
        none.hidden = false;
        none.replaceChildren(Object.assign(document.createElement('p'), { textContent: MISSING }));
        status.classList.remove('sr-only');
        status.textContent = MISSING;
      },
    );
  };

  // "books like sapiens" (S5): only when the words after like name a book outright (its title or author as typed,
  // the index's exact set) does the page leave for /like/<id>/ or the book's Read next. Only on a submitted query,
  // never while typing, and never in the search sheet. An arrival (?q=) replaces its own entry, so Back from the list
  // goes to where the search was typed; and a Back or Forward onto a ?q= page searches it, never sends you on again.
  const goLike = async (raw, arrival = false) => {
    const x = inline ? null : likeTarget(raw.trim().slice(0, 100));
    if (!x) return false;
    try {
      const a = await answer(x.slice(0, 100), 1);
      const top = a.found[0];
      if (!top || a.found.partial || !a.found.exact?.has(top.i) || !a.shown[0]?.id) return false;
      const id = a.shown[0].id;
      const has = await fetch(`/like/${id}/`, { method: 'HEAD' }).then((r) => r.ok, () => false);
      location[arrival ? 'replace' : 'assign'](likeHref(id, has));
      return true;
    } catch {
      return false;
    }
  };

  let timer;
  // Discover's bar opens the search panel like any other (SPEC-SEARCH-BAR §11) and Enter shows the results here;
  // once the page shows results for a query it is a results page, and they follow the typing.
  const panelFirst = () => !inline && HOME === '/discover' && !state.q;
  const later = () => {
    clearTimeout(timer);
    if (panelFirst()) return;
    timer = setTimeout(() => run(input.value), 120);
  };
  input.addEventListener('input', later);
  input.addEventListener('focus', () => ready().catch(() => {}), { once: true });
  // Esc on a results page keeps the query (SPEC-SEARCH-BAR §3, Juno's #434 nit): search-field.js stops the field's
  // own clear, and the clear button empties it.
  // If the index can't load, the forms still submit to /search as plain GET forms.
  if (!inline)
    form.addEventListener('submit', (e) => {
      if (!core) return;
      e.preventDefault();
      clearTimeout(timer);
      goLike(input.value).then((gone) => gone || run(input.value));
      // On a phone, Search closes the keyboard so the results are in view.
      input.blur();
    });
  return {
    start(q, { plain = false } = {}) {
      idle = idle || status.textContent;
      if (plain && q) asWords = q.trim().slice(0, 100); // the same trimming run() applies
      return ready().then(() => {
        if (!inline) {
          state = readState(new URLSearchParams(location.search), Object.keys(core.subjects), { ranked: Boolean(core.rank), renamed: slugIds(), genres: roomGenres(), graded: Boolean(core.grade), recommenders: Boolean(core.rb) });
          // Back and Forward step through filter changes.
          addEventListener('popstate', () => {
            const params = new URLSearchParams(location.search);
            state = readState(params, Object.keys(core.subjects), { ranked: Boolean(core.rank), renamed: slugIds(), genres: roomGenres(), graded: Boolean(core.grade), recommenders: Boolean(core.rb) });
            asWords = params.get('words') === '1' && state.q ? state.q : null; // Back keeps "search as plain words" (Sage, #156)
            input.value = state.q;
            run(input.value);
          });
        }
        const place = () => {
          const y = back?.y;
          back = null;
          if (y > 0 && Math.abs(scrollY - y) > 2) scrollTo(0, y);
        };
        // This page puts its own place back (place), so the browser mustn't jump first and scroll twice on a phone.
        // Plain /browse with no more rows saved than its built first screen is the exception: those rows are already in
        // the page, so the browser's own restore lands on the first frame, where place() would wait for the list (Vera B, #550).
        const built = RR && !q && !location.search && !(back?.limit > pageSize);
        if ((q || RR) && !built && 'scrollRestoration' in history) history.scrollRestoration = 'manual';
        if (q) {
          input.value = q.slice(0, 100);
          // A like query that names one book outright goes to that book's list (S5); anything else is searched.
          const returning = performance.getEntriesByType?.('navigation')[0]?.type === 'back_forward';
          return (returning ? Promise.resolve(false) : goLike(input.value, true)).then((gone) => (gone ? undefined : run(input.value).then(place)));
        }
        if (RR) return run('').then(place);
        back = null;
      });
    },
  };
}

/**
 * The ask box on /discover (SPEC-FIRST-PROMPTS): its first prompts, picked for this reader by Stoa's engine; a tap
 * shows that line's stored answer from this site's own index (no search, no model, nothing sent). Typed words go to
 * the app's existing ask endpoint through this site's Worker, for a signed-in reader (sendTyped below).
 */
export async function askBoxOn(form, { win = window } = {}) {
  const [{ wireAsk }, { pickPrompts }] = await Promise.all([import('./ask-box.js'), import('./rec-web/prompts.js')]);
  let bank = null;
  const load = () =>
    (bank ||= fetch('/prompts.json').then((r) => {
      if (!r.ok) throw new Error(`prompts ${r.status}`);
      return r.json();
    })).catch((e) => {
      bank = null; // a later tap tries again
      throw e;
    });
  // A signed-in reader's own genres (their stored taste, still old subject ids, turned into genres by the bank's map).
  // Read from this site's own account route, and only the genre ids reach the picker.
  const reader = async () => {
    if (!win.document.documentElement.hasAttribute('data-signed-in')) return {};
    const [data, res] = await Promise.all([load(), fetch('/api/me/taste', { credentials: 'same-origin' })]);
    if (!res.ok) return {};
    const t = await res.json();
    const of = (ids) => [...new Set((ids || []).map((s) => data.of?.[s]).filter(Boolean))];
    return { genres: of(t.more), less: of(t.less) };
  };
  const render = async (ids, line, box) => {
    const c = await loadCore();
    const by = await booksById(c, ids, get);
    const books = ids.map((id) => by.get(id)).filter(Boolean).slice(0, 3);
    if (!books.length) throw new Error('no rows');
    const head = Object.assign(win.document.createElement('p'), { className: 'ask-for', textContent: `For “${line.text}”` });
    const ol = Object.assign(win.document.createElement('ol'), { className: 'rs-list find-list ask-list' });
    ol.setAttribute('role', 'list');
    ol.append(...books.map(rowFor));
    box.replaceChildren(head, ol);
    credit();
    win.document.dispatchEvent(new Event('stoa:rows')); // saved and read marks, as on any results
  };
  // Typed words (Atlas, 09:00 UTC Nov 12): only the reader's words go, through this site's own /api/picks/ask, which
  // the Worker passes to the app's existing endpoint (its spend cap, limits and "no member data to any model" hold).
  // Never the shelf, ratings or account. Signed out, the reader is asked to sign in first and the words stay in the
  // field (Juno's placement): nothing typed goes into the sign-in address.
  const a = (href, text) => Object.assign(win.document.createElement('a'), { href, textContent: text });
  const p = (cls, text) => Object.assign(win.document.createElement('p'), { className: cls, textContent: text });
  const searchThese = (q) => a(`/discover?q=${encodeURIComponent(q)}`, 'Search these words');
  const box = form.querySelector('.ask-results');
  const button = form.querySelector('.ask-go');
  const steps = (...links) => {
    const next = p('ask-next');
    next.append(...links);
    return next;
  };
  // R3-79 (VB-38): when Ask finds no close fit, the books Search finds for the same words, in Search's order and the
  // same rows, but only those that match strongly: every distinctive word typed in what the book is about or its
  // author (strongMatches, Rhea). "The history of coffee" has no such book, so it is the honest "nothing yet", never
  // five general history books (Juno). Found from this site's own index: nothing more is sent.
  // offShelf (VB-49, Theo and Rhea): only books Stoa hasn't shelved yet, which Ask's picks can never offer.
  const strongFind = async (q, max = 5, { offShelf = false } = {}) => {
    const c = await loadCore();
    if (normalize(q).length < 2 || isbn13(q)) return { books: [], total: 0 };
    const ok = (await Promise.allSettled(orderShards(c, q).map(shardUrl).map(get))).filter((r) => r.status === 'fulfilled' && r.value.h === c.h).map((r) => r.value);
    const ix = shardIndex(c, ok, []);
    const strong = strongMatches(ix, search(ix, q));
    const top = orderedSearch(c, ix, q).filter((b) => strong.has(b.i) && !(offShelf && ix.books[b.i]?.pick));
    return { books: await rowsFor(c, top.slice(0, max)), total: top.length };
  };
  const searchedInstead = async (q) => {
    const found = await strongFind(q).catch(() => ({ books: [] }));
    if (!found.books?.length) return [p('ask-note', 'Nothing on Stoa fits that yet.'), steps(searchThese(q))];
    const ol = Object.assign(win.document.createElement('ol'), { className: 'rs-list find-list ask-list' });
    ol.setAttribute('role', 'list');
    ol.append(...found.books.map(rowFor));
    const more = found.total > found.books.length ? a(`/discover?q=${encodeURIComponent(q)}`, `See all ${found.total.toLocaleString('en')} results`) : searchThese(q);
    return [p('ask-note', 'No close fit among Stoa’s picks. These match your words:'), ol, steps(more)];
  };
  let busy = false;
  const sendTyped = async (q) => {
    if (busy) return;
    if (!win.document.documentElement.hasAttribute('data-signed-in')) {
      // R3-71 (Juno): the button already said "Sign in to ask", so the press goes straight to sign-in. The words wait in
      // this tab's storage (the text only, never in an address) and are asked as soon as the reader is back here.
      const back = `${win.location.pathname}${win.location.search}`;
      const href = /(?:^|; )stoa_one_on=1(?:;|$)/.test(win.document.cookie) ? `/login?to=${encodeURIComponent(back)}` : `/api/session/start?to=${encodeURIComponent(back)}`;
      if (!q || keepAsk(win, q)) return win.location.assign(href);
      // No storage (a private window that refuses it): say so, and keep the words in the field.
      box.replaceChildren(p('ask-note', 'Sign in to ask in your own words.'), steps(a(href, 'Sign in'), searchThese(q)));
      return;
    }
    busy = true;
    button?.setAttribute('aria-disabled', 'true');
    form.setAttribute('aria-busy', 'true');
    box.replaceChildren(p('ask-note', 'Looking through our list…'));
    // Never more than about eleven seconds: after that, a way to search the same words. The app waits up to 9 s for
    // Claude (app #617), whose answer took 4.5 to 5.3 s on Nov 21, so a slow answer still lands here.
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 11000);
    try {
      // Started with the ask, so its rows are ready when the picks are and the box draws once (CLS 0).
      const offShelf = strongFind(q, 6, { offShelf: true }).catch(() => ({ books: [] }));
      const res = await win.fetch('/api/picks/ask', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ q }),
        signal: stop.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const said = res.status === 429 || res.status === 400 ? data.error : null;
        return box.replaceChildren(p('ask-note', said || 'We couldn’t ask just now. Try again, or search for it.'), steps(searchThese(q)));
      }
      const picks = (Array.isArray(data.picks) ? data.picks : []).filter((x) => x && typeof x.id === 'string').slice(0, 3);
      const c = picks.length ? await loadCore() : null;
      const by = c ? await booksById(c, picks.map((x) => x.id), get) : new Map();
      const books = picks.map((x) => by.get(x.id) && { ...by.get(x.id), why: typeof x.reason === 'string' ? x.reason : '' }).filter(Boolean);
      const head = p('ask-for', `For “${q}”`);
      if (!books.length) {
        box.replaceChildren(head, ...(await searchedInstead(q)));
        if (box.querySelector('.ask-list')) {
          credit();
          win.document.dispatchEvent(new Event('stoa:rows'));
        }
        return;
      }
      const ol = Object.assign(win.document.createElement('ol'), { className: 'rs-list find-list ask-list' });
      ol.setAttribute('role', 'list');
      ol.append(...books.map(rowFor));
      // VB-49: strong matches for the same words that aren't on Stoa's shelf yet, under the genre pages' own label, so a
      // shelf-only shortlist never hides the book the reader named (Atomic Habits for "habits").
      const picked = new Set(books.map((b) => b.id));
      const more = ((await offShelf).books || []).filter((b) => !picked.has(b.id)).slice(0, 3);
      const rest = [];
      if (more.length) {
        const ol2 = Object.assign(win.document.createElement('ol'), { className: 'rs-list find-list ask-list ask-more' });
        ol2.setAttribute('role', 'list');
        // Not ranked picks (Juno): no reason line and no grade, and the year alone, as the picks show it.
        ol2.append(...more.map((b) => rowFor({ ...b, why: '', grade: null, pub: null })));
        // A lead-in like "For …" above it, so the two read as siblings (Juno).
        rest.push(p('ask-for ask-off', 'Not yet on Stoa’s shelf.'), ol2);
      }
      box.replaceChildren(head, ...(data.note ? [p('ask-note', data.note)] : []), ol, p('ask-fine ask-limits', 'Reasons are written by AI and can be wrong.'), ...rest);
      credit();
      win.document.dispatchEvent(new Event('stoa:rows'));
    } catch (e) {
      box.replaceChildren(p('ask-note', e?.name === 'AbortError' ? 'That took too long. Try again, or search for it.' : 'We couldn’t reach Stoa just now. Try again, or search for it.'), steps(searchThese(q)));
    } finally {
      clearTimeout(timer);
      busy = false;
      button?.removeAttribute('aria-disabled');
      form.removeAttribute('aria-busy');
    }
  };
  const signIn = () => Boolean(form.querySelector('[data-signed-out-only]')) && !win.document.documentElement.hasAttribute('data-signed-in');
  const ready = wireAsk(form, { load, pick: pickPrompts, reader, render, sendTyped, signIn, win });
  // Back from signing in with words waiting: they fill the field and are asked at once.
  const waiting = win.document.documentElement.hasAttribute('data-signed-in') ? takeAsk(win) : '';
  if (waiting) {
    const input = form.querySelector('input');
    if (input) input.value = waiting;
    form.scrollIntoView?.({ block: 'start' });
    sendTyped(waiting);
  }
  return ready;
}

// The words kept through sign-in (R3-71): sessionStorage, this tab only, the text and the time only, for 30 minutes.
const ASK_KEY = 'stoa.ask';
const ASK_KEEP_MS = 30 * 60 * 1000;
export function keepAsk(win, q) {
  try {
    win.sessionStorage.setItem(ASK_KEY, JSON.stringify({ q: String(q).slice(0, 300), at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}
export function takeAsk(win, now = Date.now()) {
  try {
    const raw = win.sessionStorage.getItem(ASK_KEY);
    if (!raw) return '';
    win.sessionStorage.removeItem(ASK_KEY);
    const { q, at } = JSON.parse(raw);
    return typeof q === 'string' && q.trim().length >= 3 && now - at < ASK_KEEP_MS ? q.trim().slice(0, 300) : '';
  } catch {
    return '';
  }
}

if (typeof document !== 'undefined') {
  // The /search page.
  const page = document.querySelector('[data-search]');
  if (page?.hasAttribute('data-gallery')) {
    let subjects = {};
    let labels = {};
    let genres = [];
    let genreFrom = {};
    try {
      subjects = JSON.parse(page.dataset.subjects || '{}');
      labels = JSON.parse(page.dataset.labels || '{}');
      genres = JSON.parse(page.dataset.genres || '[]');
      genreFrom = JSON.parse(page.dataset.genreFrom || '{}');
    } catch {}
    setGallery({ subjects, labels, genres, genreFrom, rr: page.hasAttribute('data-rr') });
  }
  const askForm = page?.querySelector('[data-ask-box]');
  if (askForm) askBoxOn(askForm).catch(() => {}); // the defaults in the HTML stay
  if (page) {
    const form = page.querySelector('form');
    const w = wire({
      form,
      input: form.querySelector('input[name="q"]'),
      list: page.querySelector('.find-list'),
      status: page.querySelector('.find-status'),
      none: page.querySelector('.find-none'),
      // On /discover the subjects stay in view under the list, so search never hides them.
      browse: page.hasAttribute('data-discover') ? null : page.querySelector('.find-browse'),
      account: page.querySelector('.books-account'),
      inline: false,
    });
    const params = new URLSearchParams(location.search);
    const q = params.get('q') || '';
    // browse-q.js set q-wait before the first paint: it holds the layout until the first results are drawn,
    // and never longer than 3s, so Browse by subject can't stay hidden if the index is slow or fails (Juno, #201).
    const settle = () => document.documentElement.classList.remove('q-wait', 'd-wait');
    if (q || page.hasAttribute('data-rr')) {
      setTimeout(settle, 3000);
      w.start(q, { plain: params.get('words') === '1' }).catch(() => {}).finally(settle);
    } else settle();
  }

  /** "/books/history/page/9" → { slug: "history", list: "/books/history" }, and a filtered list
   *  ("/books/history/f/az/page/9") goes back to that list's page 1 ("/books/history/f/az"). Else null. */
  function shelfPage(path) {
    const m = /^(\/books\/([a-z0-9-]+)(?:\/f(?:\/[a-z0-9-]+)+)?)\/page\/\d+\/?$/.exec(path);
    return m ? { slug: m[2], list: m[1] } : null;
  }

  /** Show "Back to <Shelf>, page 1" on the 404 page, named from the search index's subject labels.
   *  A shelf the index doesn't list (removed too) gets no link: "Browse every shelf" is below it. */
  async function backToShelf({ slug, list }) {
    const p = document.querySelector('.lost-shelf');
    if (!p) return;
    try {
      const res = await fetch('/search-index.json');
      const label = res.ok ? (await res.json()).subjects?.[slug]?.label : '';
      if (!label) return;
      const a = p.querySelector('a');
      a.href = list;
      a.textContent = `Back to ${label}, page 1`;
      p.hidden = false;
      // Say why in reader words, and keep one filled button: the shelf's, with home as the fallback.
      const lede = document.querySelector('.page-head .lede');
      if (lede) lede.textContent = `${label} has fewer pages now, so this one is gone.`;
      document.querySelector('.page-head .actions a.button:not(.secondary)')?.classList.add('secondary');
    } catch {}
  }

  // A search box elsewhere (/books, the 404 page): the index loads when you first focus it.
  for (const form of document.querySelectorAll('form[data-find]')) {
    const input = form.querySelector('input[name="q"]');
    const w = wire({
      form,
      input,
      list: form.querySelector('.find-list'),
      status: form.querySelector('.find-status'),
      none: form.querySelector('.find-none'),
      inline: true,
    });
    // N-026: /books/<shelf>/page/<n> past the shelf's last page. Offer that shelf's page 1, and don't
    // search for the number.
    const paged = form.hasAttribute('data-from-path') && shelfPage(location.pathname);
    if (paged) backToShelf(paged);
    // The 404 page guesses what you were after from the address: /books/history/spqr → "spqr".
    else if (form.hasAttribute('data-from-path') && !input.value) {
      let last = '';
      try {
        last = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
      } catch {}
      const guess = last.replace(/\.html?$/, '').replace(/[-_+]+/g, ' ').trim();
      if (guess && guess.length <= 60 && normalize(guess) && !/^(index|books|search|book)$/.test(guess))
        w.start(guess).catch(() => {
          input.value = guess;
        });
    }
  }
}
