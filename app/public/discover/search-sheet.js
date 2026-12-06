// The search sheet (SPEC-DISCOVER-SYSTEM §4-5): what the search icon opens on every page, and the header field on a
// wide screen. Before typing it shows Recent searches (this browser only), Ways in and Subjects, drawn at build time.
// Typing replaces them with suggestions (SPEC-SEARCH-BAR §4): a Top result on a strong match, Books, and Go to (authors,
// genres, topics, lists), from the same local index and ranking as /browse. Up and Down walk the rows, Enter opens the
// highlighted one or goes to /browse?q=. Nothing typed leaves the page: the topics file is the same for every reader.
import { sheetFind, sheetBooks } from './search.js';
import { coverBox, coverSrc } from './cover-box.js';
import { curl } from './typo.js';

const KEY = 'stoa.recent';
const MAX_RECENT = 5;

/** Recent searches, newest first. Storage can be missing or refuse: then there are none, and nothing breaks. */
export function readRecent(store = globalThis.localStorage) {
  try {
    const v = JSON.parse(store.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}
export function addRecent(q, store = globalThis.localStorage) {
  const t = String(q || '').trim().slice(0, 100);
  if (t.length < 2) return readRecent(store);
  const next = [t, ...readRecent(store).filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, MAX_RECENT);
  try {
    store.setItem(KEY, JSON.stringify(next));
  } catch {}
  return next;
}
/** Takes one search out of Recent (its ✕). */
export function removeRecent(q, store = globalThis.localStorage) {
  const t = String(q || '').toLowerCase();
  const next = readRecent(store).filter((x) => x.toLowerCase() !== t);
  try {
    store.setItem(KEY, JSON.stringify(next));
  } catch {}
  return next;
}

/** The authors among these rows whose names hold every word typed, most books first, with how many are theirs. */
export function authorsIn(q, rows, max = 3) {
  const norm = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const STOPS = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'to', 'for', 'and', 'by', 'with', 'about', 'book', 'books']);
  const typed = norm(q).filter((w) => !STOPS.has(w));
  const by = new Map();
  if (!typed.length) return [];
  for (const b of rows)
    for (const name of String(b.authors || '').split(/,\s*|\s+and\s+/))
      if (name && typed.every((w) => norm(name).some((x) => x.startsWith(w)))) by.set(name, (by.get(name) || 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1]).slice(0, max).map(([name, n]) => ({ name, n }));
}

/** The subjects a query names, by name or by one of its words ("psychology", "design", "stoic"). */
export function subjectMatches(q, subjects) {
  const typed = String(q || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  if (!typed.length) return [];
  return subjects.filter((s) => typed.some((w) => s.words.some((x) => x === w || (w.length >= 4 && x.startsWith(w)))));
}

const fold = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const STOP_WORDS = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'to', 'for', 'and', 'by', 'with', 'about', 'book', 'books']);
/** The words typed that carry meaning: folded, without "the", "of", "books". */
export const typedWords = (q) => fold(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP_WORDS.has(w));

/**
 * `text` as [piece, matched] pairs: the start of each word that begins with a typed word is matched, the semi-bold of
 * §4. A word whose letters fold to a different length (a ligature) is matched whole. Nothing else is marked.
 */
export function matchParts(text, q) {
  const t = String(text || '');
  const typed = typedWords(q);
  const out = [];
  let at = 0;
  if (typed.length)
    for (const m of t.matchAll(/[\p{L}\p{N}]+/gu)) {
      const f = fold(m[0]);
      const w = typed.filter((x) => f.startsWith(x)).sort((a, b) => b.length - a.length)[0];
      if (!w) continue;
      const len = f.length === m[0].length ? w.length : m[0].length;
      if (m.index > at) out.push([t.slice(at, m.index), false]);
      out.push([t.slice(m.index, m.index + len), true]);
      at = m.index + len;
    }
  if (at < t.length || !out.length) out.push([t.slice(at), false]);
  return out;
}

const KIND_ORDER = { topic: 0, genre: 1, list: 2 };
/**
 * Go to (§4): up to `max` rows that are not books. Topics, genres and lists a query names, best first: every word
 * typed found, then found in the name itself, then at the name's start, then topic before genre before list, then
 * more books. Authors come after them when the query names one of those pages, else first. `first` is true when the
 * query names a page outright (every word typed is in its name): Go to then sits above the books ("stoic",
 * "psychology"). A word that only leads to a page ("power" to Politics) keeps the books first.
 * Counts are what each page counts; a row with no known count shows none (§6).
 */
/**
 * My Shelf by name (SPEC-MY-SHELF-AND-CLUBS §1): "my books", "my shelf", "my library", "my list" and the like, or
 * the start of one from "my s" on. Only a signed-in reader's Go to offers it (goTo `mine`).
 */
const SHELF_NAMES = ['my shelf', 'my books', 'my book shelf', 'my bookshelf', 'my library', 'my list', 'my reading list', 'my saved books', 'my reading'];
export function shelfAsked(q) {
  const t = fold(q).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!t) return false;
  if (t === 'mybooks' || t === 'myshelf' || t === 'shelf' || t === 'bookshelf') return true;
  return SHELF_NAMES.some((n) => n === t || (t.length >= 4 && t.startsWith('my ') && n.startsWith(t)));
}
export const SHELF_ROW = Object.freeze({ kind: 'page', href: '/me/shelf', label: 'My Shelf', meta: 'Your books' });

export function goTo(q, { authors = [], genres = [], topics = [], lists = [], mine = false } = {}, max = 3) {
  const typed = typedWords(q).filter((w) => w.length >= 3);
  const nameWords = (x) => fold(x).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && w !== 'and' && w !== 'the');
  const hit = (w, words) => words.some((x) => x === w || (w.length >= 4 && x.startsWith(w)));
  const pages = [];
  const add = (kind, p, words) => {
    if (!typed.length) return;
    const own = nameWords(p.label);
    const k = typed.filter((w) => hit(w, [...own, ...words])).length;
    if (!k) return;
    const all = k === typed.length;
    const named = typed.every((w) => hit(w, own));
    const starts = typed.some((w) => own[0] != null && hit(w, [own[0]]));
    pages.push({ ...p, kind, score: (all ? 8 : 0) + (named ? 4 : 0) + (starts ? 2 : 0), all: all && named });
  };
  for (const t of topics) add('topic', { href: t.href, label: t.label, meta: `Topic, in ${t.parent}`, n: t.n }, []);
  for (const g of genres) add('genre', { href: g.href, label: g.label, meta: 'Genre', n: g.n }, g.words || []);
  for (const l of lists) add('list', { href: l.href, label: l.label, meta: 'List', n: l.n, path: l.path }, l.words || []);
  pages.sort((a, b) => b.score - a.score || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (b.n || 0) - (a.n || 0));
  const first = pages.some((p) => p.all);
  const au = authors.map((a) => ({ kind: 'author', href: `/browse?q=${encodeURIComponent(a.name)}`, label: a.name, meta: 'Author', n: a.n }));
  const rows = (first ? [...pages.filter((p) => p.all), ...au, ...pages.filter((p) => !p.all)] : [...au, ...pages]).slice(0, max);
  // Signed in, "my books" (or any name for it) opens My Shelf first, above the books.
  if (mine && shelfAsked(q)) return { rows: [SHELF_ROW, ...rows.map(({ score, all, ...r }) => r)].slice(0, max), first: true };
  return { rows: rows.map(({ score, all, ...r }) => r), first };
}

/**
 * People and their lists (SPEC-LIST-PAGES §3, F1 of the Nov 28 UX audit): the people (kind 'person', /people/*) and the
 * people's lists whose name holds every word typed (three letters or more; four or more may be the start of a name
 * word), as { href, label, meta, n, kind, picks } rows for goRow. A person leads a list, and an exact name leads a
 * partial one. A word that is only in a book never names a person.
 */
export function peopleIn(q, people = [], max = 2) {
  const typed = typedWords(q).filter((w) => w.length >= 3);
  if (!typed.length) return [];
  const words = (x) => fold(x).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const hit = (w, ws) => ws.some((x) => x === w || (w.length >= 4 && x.startsWith(w)));
  const all = typedWords(q).join(' ');
  const exact = (p) => typedWords(p.name).join(' ') === all;
  return people
    .filter((p) => p && typeof p.href === 'string' && /^\/(?![\/\\])/.test(p.href) && typeof p.name === 'string' && typed.every((w) => hit(w, words(p.name))))
    .map((p, k) => ({ p, k }))
    .sort((a, b) => exact(b.p) - exact(a.p) || (b.p.kind === 'person') - (a.p.kind === 'person') || a.k - b.k)
    .slice(0, max)
    .map(({ p }, _, shown) => ({ p, both: p.kind !== 'person' && shown.some((o) => o.p.kind === 'person' && o.p.name === p.name) }))
    // A person and their list together show one count: the person row's books on Stoa. The list's own count (its
    // rows, some not on Stoa) stays on the list page, so the two numbers never sit side by side (Juno, Nov 28).
    .map(({ p, both }) =>
      p.kind === 'person'
        ? { href: p.href, label: p.name, meta: typeof p.role === 'string' && p.role ? p.role : '', n: Number.isInteger(p.n) ? p.n : undefined, kind: 'person', picks: Array.isArray(p.picks) ? p.picks.filter((id) => typeof id === 'string').slice(0, 3) : [] }
        : { href: p.href, label: p.name, meta: 'Recommendations', n: !both && Number.isInteger(p.n) ? p.n : undefined },
    );
}

/**
 * The spelling fix is a fallback (Rhea, Nov 13): it only adds books when the typed words don't already resolve. A query
 * that names a person or a person's list, in full or in part ("derek sivers", "ken nort"), is never corrected (F1, Juno,
 * Nov 28): no books that came from the corrected spelling ("derek divers") and no line for it. With no name, the
 * correction stays and says so. Returns what to draw and the one quiet line, if any.
 */
export function spelledAs(q, named, got) {
  if (!got.meant) return { got, line: got.readLine || '' };
  if (named.length) return { got: { ...got, books: [], authors: [], strong: false, meant: '' }, line: '' };
  return { got, line: `Showing results for ${got.meant}` };
}

/** A count as Go to and the lists say it: "6 books", or for a list read in order "10 books, in order". */
export const countLine = (r) => (Number.isInteger(r.n) && r.n > 0 ? `${r.n.toLocaleString('en-US')} ${r.n === 1 ? 'book' : 'books'}${r.path ? ', in order' : ''}` : '');

/** The next highlighted row for Up or Down: from none, Down takes the first and Up the last; the ends stop. */
export function stepTo(at, n, key) {
  if (!n) return -1;
  if (key === 'ArrowDown') return at < 0 ? 0 : Math.min(at + 1, n - 1);
  if (key === 'ArrowUp') return at < 0 ? n - 1 : Math.max(at - 1, 0);
  return at;
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const link = (href, cls, text) => Object.assign(el('a', cls, text), { href });
const item = (child) => {
  const li = el('li');
  li.append(child);
  return li;
};
const num = (x) => {
  const n = Number(String(x || '').replace(/,/g, ''));
  return Number.isInteger(n) && n > 0 ? n : undefined;
};
const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** `text` into `node`, the parts that match what was typed in semi-bold (§4). */
function marked(node, text, q) {
  for (const [t, m] of matchParts(text, q)) node.append(m ? el('b', 'ss-m', t) : t);
  return node;
}

/**
 * A book row (§4): cover, title, author and year, and the proof line when the ranking has one; the whole row is one
 * link. `top`: the Top result, a 44 by 66 cover and the title in the display face; else a 32 by 48 cover. Title and
 * author carry the row, so a slow or missing cover never decides which book it is.
 */
export function compactRow(b, { q = '', top = false } = {}) {
  const li = el('li', top ? 'cr cr-top' : 'cr');
  const a = link(b.path, 'ss-o');
  const box = coverBox({ src: coverSrc(b.cover), title: curl(b.title), by: b.authors, subjects: b.subjects, width: top ? 44 : 32, alt: '' });
  box.setAttribute('aria-hidden', 'true');
  box.removeAttribute('role');
  box.removeAttribute('aria-label');
  const tx = el('span', 'ss-tx');
  tx.append(marked(el('span', 'cr-t'), curl(b.title), q));
  const year = b.year ? String(b.year).replace(/^-(\d+)$/, '$1 BC') : '';
  if (b.authors || year) {
    const by = marked(el('span', 'cr-by'), b.authors || '', q);
    if (year) by.append(b.authors ? `, ${year}` : year);
    tx.append(by);
  }
  if (top && b.trustText) tx.append(el('span', 'cr-p ev', b.trustText));
  a.append(box, tx);
  li.append(a);
  return li;
}

/** A Go to row (§4): the page's name, what it is ("Author", "Topic, in Philosophy", "Genre", "List"), its count. */
/** "Patrick Collison" → "PC", as the /people tiles' monogram (scripts/people.mjs initials). */
export function initials(name) {
  const words = String(name || '')
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((w) => w && !/^(jr|sr|ii|iii|iv|phd|md)$/i.test(w));
  if (!words.length) return '';
  return `${words[0][0]}${words.length > 1 ? words[words.length - 1][0] : ''}`.toUpperCase();
}

/** A person's 40 px monogram tile (Juno on #728: the /people cards' person component). Decorative: the name is beside it. */
export function monoTile(name, doc = globalThis.document) {
  const t = doc.createElement('span');
  t.className = 'mono mono-40';
  t.setAttribute('aria-hidden', 'true');
  const b = doc.createElement('b');
  b.textContent = initials(name);
  t.append(b);
  return t;
}

export function goRow(r, q = '') {
  const li = el('li', 'ss-go');
  const a = link(r.href, 'ss-o');
  if (r.kind === 'person') a.append(monoTile(r.label, a.ownerDocument));
  const tx = el('span', 'ss-tx');
  // A row with nothing to say under its name (a person with no role) is the name alone (Juno on #728).
  tx.append(marked(el('span', 'ss-go-t'), r.label, q), ...(r.meta ? [el('span', 'ss-go-k', r.meta)] : []));
  a.append(tx);
  const n = countLine(r);
  if (n) a.append(el('span', 'ss-go-n', n));
  li.append(a);
  return li;
}

function group(id, title, body) {
  // A group, not a landmark: the panel under a bar is not modal, so a region here would repeat the page's own (Vera, #434).
  const s = el('div', 'ss-g');
  s.setAttribute('role', 'group');
  s.setAttribute('aria-labelledby', id);
  const h = el('h2', 'sh', title);
  h.id = id;
  // Inside the listbox a heading is not an allowed child (axe aria-required-children, Vera on #478): it names its
  // group through aria-labelledby and is hidden from the tree itself.
  h.setAttribute('aria-hidden', 'true');
  s.append(h, ...body);
  return s;
}

const SVG = 'http://www.w3.org/2000/svg';
/** A small line icon, drawn in the DOM (no markup strings): the clock on a Recent row, the ✕ that removes it. */
function icon(kind) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', kind === 'x' ? '18' : '20');
  svg.setAttribute('height', kind === 'x' ? '18' : '20');
  svg.setAttribute('aria-hidden', 'true');
  const paths = kind === 'x' ? ['M6 6l12 12M18 6L6 18'] : ['M12 7.5V12l3 2'];
  if (kind !== 'x') {
    const c = document.createElementNS(SVG, 'circle');
    for (const [k, v] of Object.entries({ cx: 12, cy: 12, r: 8.25, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 })) c.setAttribute(k, v);
    svg.append(c);
  }
  for (const d of paths) {
    const p = document.createElementNS(SVG, 'path');
    for (const [k, v] of Object.entries({ d, fill: 'none', stroke: 'currentColor', 'stroke-width': kind === 'x' ? 1.8 : 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v);
    svg.append(p);
  }
  return svg;
}

/** Recent on this screen: three on a phone, five on a wide screen (SPEC-SEARCH-BAR §3). */
export const recentShown = (wide) => (wide ? 5 : 3);

/**
 * The search sheet's behaviour. `opts.tries()` (the host's, optional) returns this load's three Try lines,
 * [{ id, text }], from the first-prompts bank, or null while they are still on their way. It is read synchronously
 * as the sheet opens: lines already here replace the build's new-reader set in place, once per page load.
 */
/**
 * What Go to can name, read from the sheet the build drew: the genres with their match words and counts (the shown
 * eight and the hidden eleven; "All 19 genres" and More collections are not genres), and the lists (SHEET_LISTS) the
 * build made and counted. The results page reads the same, so both name the same pages.
 */
export function sheetSources(d) {
  const home = d?.querySelector?.('.ss-home');
  const subjects = [...(home?.querySelectorAll('#ss-s ~ .sj a[data-words]') || [])].map((a) => ({
    href: a.getAttribute('href'),
    label: (a.firstElementChild || a).textContent,
    words: (a.dataset.words || a.textContent).toLowerCase().split(/[\s,]+/).filter((w) => w.length >= 3 && w !== 'and' && w !== 'the'),
    n: num(a.dataset.n),
  }));
  const lists = [...(d?.querySelectorAll?.('.ss-lists a[data-n]') || [])]
    .map((a) => ({ href: a.getAttribute('href'), label: a.textContent, words: (a.dataset.words || '').split(' ').filter(Boolean), n: num(a.dataset.n), path: a.hasAttribute('data-path') }))
    .filter((l) => l.n);
  return { subjects, lists };
}

export function wireSheet(d, opts = {}) {
  // The field that drives the sheet: its own, or the bar the panel hangs under (use()).
  let input = d.querySelector('#ssq');
  const wired = new WeakSet();
  const form = d.querySelector('.ss-f');
  const home = d.querySelector('.ss-home');
  const res = d.querySelector('.ss-res');
  const live = d.querySelector('.ss-live');
  const recentBox = d.querySelector('.ss-recent');
  const { subjects, lists } = sheetSources(d);
  // Topics (the sub-genre pages, /related-topics.json `pages`), asked for once on the first query; a host can pass its own.
  let topics = Array.isArray(opts.topics) ? opts.topics : null;
  let asking = null;
  const loadTopics = () =>
    topics ||
    (asking ||= fetch(opts.topicsUrl || '/related-topics.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (topics = Object.values(j?.pages || {}).filter((t) => t && typeof t.href === 'string' && t.href.startsWith('/') && typeof t.label === 'string')))
      .catch(() => (topics = [])));
  // People's lists (/lists/people.json), asked for once with the topics; a host without the file has none.
  let people = Array.isArray(opts.people) ? opts.people : null;
  let askingPeople = null;
  const loadPeople = () =>
    people ||
    (askingPeople ||= fetch(opts.peopleUrl || '/lists/people.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (people = Array.isArray(j?.people) ? j.people : []))
      .catch(() => (people = [])));

  const wide = () => !!d.ownerDocument.defaultView?.matchMedia?.('(min-width: 900px)').matches;
  // Each Recent row: the clock, the search (the row's link), and a ✕ that takes it out of Recent.
  const drawRecent = () => {
    const list = readRecent().slice(0, recentShown(wide()));
    const ul = recentBox.querySelector('ul');
    ul.replaceChildren(
      ...list.map((q) => {
        const li = el('li', 'ss-rr');
        const a = link(`/browse?q=${encodeURIComponent(q)}`, null);
        a.append(icon('clock'), el('span', null, q));
        const x = el('button', 'ss-rx');
        x.type = 'button';
        x.setAttribute('aria-label', `Remove “${q}”`);
        x.dataset.q = q;
        x.append(icon('x'));
        li.append(a, x);
        return li;
      }),
    );
    recentBox.hidden = !list.length;
  };
  recentBox.addEventListener('click', (e) => {
    const x = e.target.closest('.ss-rx');
    if (x) {
      // The ✕ now in its place (the next row's, else the one before) takes focus, else the field: a keyboard keeps its place.
      const at = [...recentBox.querySelectorAll('.ss-rx')].indexOf(x);
      removeRecent(x.dataset.q);
      drawRecent();
      const left = recentBox.querySelectorAll('.ss-rx');
      (left[Math.min(at, left.length - 1)] || input).focus();
      return;
    }
    const a = e.target.closest('a');
    if (a) addRecent(a.textContent);
  });

  // Try: this load's three lines from the bank, swapped in place on an open once they are here (no motion, nothing announced). A tap
  // opens the line's stored answer on Discover (/discover?line=<id>#ask), never a search and never a model.
  const tryBox = d.querySelector('.ss-tries ul');
  let tried = false;
  const swapTry = () => {
    if (tried || !tryBox || typeof opts.tries !== 'function') return;
    // Only lines that are already here: the swap happens before the sheet paints, or not at all for this opening,
    // so nothing changes under a reader's finger and nothing wraps or shifts at 320 (Juno, #467).
    let lines;
    try {
      lines = opts.tries();
    } catch {}
    if (!Array.isArray(lines)) return; // the build's set stays for this opening
    tried = true;
    const rows = [...tryBox.querySelectorAll('a')];
    lines.slice(0, rows.length).forEach((l, i) => {
      if (!l || typeof l.id !== 'string' || typeof l.text !== 'string') return;
      const a = rows[i];
      a.href = `/discover?line=${encodeURIComponent(l.id)}#ask`;
      a.dataset.line = l.id;
      const t = a.querySelector('span');
      if (t) t.textContent = curl(l.text);
    });
  };

  let latest = 0;
  let timer;
  let wait;
  let at = -1; // the highlighted row, or none
  const options = () => [...res.querySelectorAll('[role="option"]')];
  const mark = (i) => {
    const all = options();
    at = all.length ? Math.max(-1, Math.min(i, all.length - 1)) : -1;
    all.forEach((o, k) => o.setAttribute('aria-selected', String(k === at)));
    if (at >= 0) {
      input.setAttribute('aria-activedescendant', all[at].id);
      all[at].scrollIntoView?.({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const showHome = () => {
    res.hidden = true;
    res.replaceChildren();
    home.hidden = false;
    live.textContent = '';
    at = -1;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', 'false');
  };
  const rowsOf = (cls, rows) => {
    const ul = el('ul', cls);
    ul.setAttribute('role', 'none');
    ul.append(...rows);
    for (const li of ul.children) li.setAttribute('role', 'none');
    return ul;
  };
  const draw = (q, raw, named = peopleIn(q, people || []), picks = []) => {
    const lines = [];
    // One quiet line at the top: the spelling searched for, or what an ask was read as (§4). Never what search can't do.
    // A name typed as a person or a person's list is spelled right: no corrected books and no line over it (spelledAs).
    const { got, line } = spelledAs(q, named, raw);
    // S3 (Juno, DZ-5): a sentence (four words or more, with no title or author hit) is a question. Ask Stoa leads, and
    // no "Searching for…" line reads it as a genre; Go to still shows the genre.
    const sentence = q.split(/\s+/).filter(Boolean).length >= 4 && !got.strong && !(got.authors || []).length;
    if (line && !(sentence && !got.meant)) lines.push(el('p', 'ss-read', line));
    const groups = [];
    // F1: the person first, then their picks; a pick isn't listed again under Books.
    const person = named.find((r) => r.kind === 'person');
    const theirs = new Set(picks.map((b) => b.id));
    const books = got.books.filter((b) => !theirs.has(b.id));
    const top = got.strong && books.length && !person ? books.shift() : null;
    const mine = !!d.ownerDocument?.documentElement?.hasAttribute('data-signed-in');
    const go = goTo(q, { authors: got.authors, genres: subjectMatches(q, subjects), topics: topics || [], lists, mine });
    const goGroup = go.rows.length ? group('ss-gg', 'Go to', [rowsOf('ss-gl', go.rows.map((r) => goRow(r, q)))]) : null;
    // F1: a person the query names leads, with their picks under them (People, then Picks by {name}).
    if (person) {
      groups.push(group('ss-gp', 'People', [rowsOf('ss-gl', named.map((r) => goRow(r, q)))]));
      if (picks.length) groups.push(group('ss-gk', `Picks by ${person.label}`, [rowsOf(null, picks.map((b) => compactRow(b, {})))]));
    }
    if (goGroup && go.first) groups.push(goGroup);
    if (top) groups.push(group('ss-gt', 'Top result', [rowsOf(null, [compactRow(top, { q, top: true })])]));
    // Lists (§3): a person's list, by name and count, in its own group above the books.
    if (named.length && !person) groups.push(group('ss-gp', 'Lists', [rowsOf('ss-gl', named.map((r) => goRow(r, q)))]));
    if (books.length) groups.push(group('ss-gb', 'Books', [rowsOf(null, books.slice(0, 4).map((b) => compactRow(b, { q })))]));
    if (goGroup && !go.first) groups.push(goGroup);
    const parts = [...lines];
    if (groups.length) {
      // A sentence's first row is Ask Stoa (S3; the only door from here to Claude, and only once Ask is pressed there).
      // The last row is always See all results.
      const end = [];
      const ask = sentence ? rowsOf('ss-end ss-ask', [item(link(`/discover#ask=${encodeURIComponent(q)}`, 'ss-o', `Ask Stoa: “${q}”`))]) : null;
      end.push(item(link(`/browse?q=${encodeURIComponent(q)}`, 'ss-o', `See all results for “${q}”`)));
      const box = el('div', 'ss-lb');
      box.id = 'ss-lb';
      box.setAttribute('role', 'listbox');
      box.setAttribute('aria-label', 'Suggestions');
      box.append(...(ask ? [ask] : []), ...groups, rowsOf('ss-end', end));
      parts.push(box);
    } else {
      // Never a dead end (§4): say so, then Try, Browse and Ways in again.
      parts.length = 0;
      const none = `No book, author or topic matches “${q}”`;
      const again = [...home.querySelectorAll('.ss-sec:not(.ss-recent)')].map((s) => s.cloneNode(true));
      for (const s of again) {
        for (const x of s.querySelectorAll('[id]')) x.id = `${x.id}-n`;
        const h = s.querySelector('h2');
        s.setAttribute('aria-labelledby', h.id);
      }
      parts.push(el('p', 'ss-none', none), ...again);
    }
    const found = parts.flatMap((p) => [...(p.querySelectorAll?.('.ss-o') || [])]);
    found.forEach((o, k) => {
      o.id = `ss-o${k}`;
      o.setAttribute('role', 'option');
      o.setAttribute('aria-selected', 'false');
      o.tabIndex = -1; // Tab leaves the panel; Up and Down walk it (§4)
    });
    res.replaceChildren(...parts);
    res.hidden = false;
    home.hidden = true;
    at = -1;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', String(found.length > 0));
    live.textContent = found.length ? plural(found.length, 'suggestion', 'suggestions') : `No book, author or topic matches “${q}”`;
  };
  const run = async () => {
    const q = input.value.trim();
    const me = ++latest;
    clearTimeout(wait);
    if (q.length < 2) return showHome();
    // The short wait (§4): the rows already shown stay until the new ones are ready. After 400 ms with nothing, one
    // muted line, "Searching", at the top of the panel. No spinner, no placeholder blocks.
    wait = setTimeout(() => {
      if (me !== latest || res.querySelector(':scope > .ss-wait')) return;
      const w = el('p', 'ss-wait', 'Searching');
      if (home.hidden) res.prepend(w);
      else {
        res.replaceChildren(w);
        res.hidden = false;
        home.hidden = true;
      }
    }, 400);
    try {
      const [got] = await Promise.all([sheetFind(q), loadTopics(), loadPeople()]);
      // F1: a person's first picks, read by id from the same index; none if those files can't load.
      const named = peopleIn(q, people || []);
      const ids = named.find((r) => r.kind === 'person')?.picks || [];
      const picks = ids.length && me === latest ? await sheetBooks(ids).catch(() => []) : [];
      clearTimeout(wait);
      if (me === latest) draw(q, got, named, picks);
    } catch {
      clearTimeout(wait);
      if (me === latest) showHome(); // no index: Enter still searches
    }
  };
  const use = (i) => {
    if (input !== i) {
      input.removeAttribute('aria-activedescendant');
      input.setAttribute('aria-expanded', 'false');
    }
    input = i;
    // The field and the panel are one combobox: the field owns the list of suggestions (§4).
    i.setAttribute('role', 'combobox');
    i.setAttribute('aria-autocomplete', 'list');
    i.setAttribute('aria-controls', 'ss-lb');
    i.setAttribute('aria-expanded', String(!res.hidden && options().length > 0));
    if (wired.has(i)) return;
    wired.add(i);
    i.addEventListener('input', () => {
      if (i !== input) return;
      clearTimeout(timer);
      timer = setTimeout(run, 80); // typing to paint under 150 ms at p95 with warm files (§10; 120 sat on the line)
    });
    i.addEventListener('keydown', (e) => {
      if (i !== input || res.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const n = options().length;
        if (!n) return;
        e.preventDefault();
        mark(stepTo(at, n, e.key));
      } else if (e.key === 'Enter' && at >= 0) {
        // Enter opens the highlighted row; with none highlighted the form submits the query as before.
        const o = options()[at];
        if (!o) return;
        e.preventDefault();
        o.click();
      }
    });
  };
  use(input);
  form.addEventListener('submit', () => addRecent(input.value));
  res.addEventListener('click', (e) => {
    if (e.target.closest('a')) addRecent(input.value);
  });

  return {
    use,
    remember: (q) => addRecent(q),
    opened({ swap = true } = {}) {
      drawRecent();
      if (swap) swapTry();
      if (input.value.trim().length >= 2) run();
      else showHome();
    },
  };
}
