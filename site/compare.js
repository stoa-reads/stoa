// Compare books (Nov 29; scripts/compare.mjs). /compare?a=<id>&b=<id> shows two books side by side. Each side is read
// from that book's own page (/book/<id>/), so every fact is exactly what the book page says, with its sources a tap
// away: the cover, title and author; the Stoa grade; its rank; who recommends it; its length and first publication;
// and its one-line reason. Rows line up across the two books. Nothing is scored or judged here: no winner, no new numbers.
// A side with no book is a picker: Stoa's search, and the other book's More like this as quick picks.
// No libraries; no inline styles (CSP style-src 'self').

export const ID = /^[a-z0-9][a-z0-9-]{0,160}$/;

/** The two ids from a query string: valid ones only, and never the same book twice. */
export function idsFrom(search) {
  const p = new URLSearchParams(search || '');
  const a = ID.test(p.get('a') || '') ? p.get('a') : null;
  const b = ID.test(p.get('b') || '') && p.get('b') !== a ? p.get('b') : null;
  return { a, b };
}

/** The query string for two ids, either of which may be missing. */
export function queryFor({ a, b }) {
  const p = new URLSearchParams();
  if (a) p.set('a', a);
  if (b) p.set('b', b);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** The rows, in order, with their labels. A row shows when either book has a value for it. */
export const ROWS = [
  ['grade', 'Stoa grade'],
  ['rank', 'Ranked'],
  ['recs', 'Recommended by'],
  ['why', 'Why read it'],
  ['length', 'Length'],
  ['year', 'First published'],
];
export const rowsFor = (x, y) => ROWS.filter(([k]) => has(x?.[k]) || has(y?.[k]));
const has = (v) => (Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '');

/** "Ali Abdaal, James Clear and 4 more", from the recommenders' names in page order. */
export function recLine(names, show = 3) {
  const n = names.length;
  if (!n) return '';
  if (n <= show) return n === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[n - 1]}`;
  return `${names.slice(0, show).join(', ')} and ${n - show} more`;
}

const text = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();

/**
 * One book's facts, read from its book page's document. Nodes that carry their own look (the cover, the grade, the rank's
 * genre link) are kept as nodes to import; the rest is text.
 */
export function readBook(doc, id) {
  const fact = (label) => {
    for (const dt of doc.querySelectorAll('.facts dt')) if (text(dt) === label) return text(dt.nextElementSibling);
    return '';
  };
  const people = [];
  const seen = new Set();
  for (const a of doc.querySelectorAll('.an-dl a.ev-who, .rb-l a.rb-n')) {
    const name = text(a);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    people.push({ name, href: a.getAttribute('href') || '' });
  }
  const similar = [];
  // Each More like this card: its title link (h3 a, never the cover's short label) and its byline (Vera on #737).
  for (const card of doc.querySelectorAll('#more-like .card, #more-like li')) {
    const a = card.querySelector('h3 a[href^="/book/"], .t-a[href^="/book/"]');
    if (!a) continue;
    const sid = (a.getAttribute('href') || '').replace(/^\/book\//, '').replace(/[/?#].*$/, '');
    const title = (a.closest('h3')?.getAttribute('title') || text(a)).trim();
    const by = text(card.querySelector('.by'));
    if (ID.test(sid) && sid !== id && title && !similar.some((s) => s.id === sid)) similar.push({ id: sid, title, by });
  }
  const title = text(doc.querySelector('h1#title, h1'));
  if (!title) return null;
  return {
    id,
    title,
    sub: text(doc.querySelector('.bk-sub')),
    by: text(doc.querySelector('.bk-h .by')),
    cover: doc.querySelector('.bk-c .cov'),
    grade: doc.querySelector('.bk-g .stg'),
    rank: doc.querySelector('.an-rank'),
    recs: people,
    proof: text(doc.querySelector('.bk-r .proof')),
    why: text(doc.querySelector('.bk-h .why, p.why')),
    length: fact('Length'),
    year: fact('First published'),
    similar,
  };
}

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false && k !== '') e.append(k);
  return e;
};

/**
 * Most book pages carry no why line of their own; Stoa's search index has one for its picks (the same line genre rows
 * show). Look the book up by its title and author there and take the line from the row with this id, or nothing.
 */
async function withWhy(book) {
  if (!book || book.why) return book;
  try {
    const { sheetFind } = await import('./search.js');
    const { books } = await sheetFind(`${book.title} ${book.by.split(',')[0]}`, 8);
    const row = books.find((r) => r.id === book.id || r.path === `/book/${book.id}`);
    return { ...book, why: String(row?.why || '').trim() };
  } catch {
    return book;
  }
}

const cache = new Map();
async function load(id) {
  if (!cache.has(id))
    cache.set(
      id,
      fetch(`/book/${encodeURIComponent(id)}/`, { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
        .then((html) => readBook(new DOMParser().parseFromString(html, 'text/html'), id))
        .then(withWhy)
        .catch(() => null),
    );
  return cache.get(id);
}

function cell(book, key) {
  const v = book?.[key];
  const box = el('div', { class: `cmp-v cmp-${key}` });
  if (!has(v)) {
    // A fact one book lacks: a muted dash that screen readers hear as "None yet" (Juno on #737).
    if (key === 'grade' || key === 'rank') box.append(el('span', { class: 'cmp-none' }, key === 'grade' ? 'Not graded yet' : 'Not yet ranked'));
    else box.append(el('span', { class: 'cmp-none', 'aria-hidden': 'true' }, '—'), el('span', { class: 'cmp-sr' }, 'None yet'));
    return box;
  }
  if (key === 'grade' || key === 'rank') box.append(document.importNode(v, true));
  else if (key === 'recs') {
    box.append(el('p', { class: 'cmp-n' }, v.length === 1 ? '1 person' : `${v.length} people`));
    const shown = v.slice(0, 3);
    const line = el('p', { class: 'cmp-who' });
    shown.forEach((p, i) => {
      if (i) line.append(i === shown.length - 1 && v.length <= 3 ? ' and ' : ', ');
      line.append(p.href ? el('a', { href: p.href }, p.name) : p.name);
    });
    if (v.length > 3) line.append(` and ${v.length - 3} more`);
    box.append(line);
  } else box.append(el('p', {}, v));
  return box;
}

function head(book, side, { onChange }) {
  const href = `/book/${encodeURIComponent(book.id)}`;
  const cover = book.cover ? document.importNode(book.cover, true) : null;
  cover?.querySelector('img')?.removeAttribute('fetchpriority');
  return el(
    'div',
    { class: 'cmp-hd' },
    el('a', { class: 'cmp-cv', href, tabindex: '-1', 'aria-hidden': 'true' }, cover),
    el('h2', { class: 'cmp-t' }, el('a', { href }, book.title)),
    book.by ? el('p', { class: 'cmp-by' }, book.by) : null,
    el('button', { type: 'button', class: 'cmp-chg', onclick: onChange, 'aria-label': `Change ${book.title}` }, 'Change'),
  );
}

let pickN = 0;
function picker(side, other, { onPick }) {
  const n = ++pickN;
  const list = el('ul', { class: 'cmp-res', role: 'list', id: `cmp-res-${n}` });
  const input = el('input', {
    type: 'search',
    class: 'cmp-q',
    id: `cmp-q-${n}`,
    autocomplete: 'off',
    placeholder: 'Title or author',
    'aria-controls': `cmp-res-${n}`,
  });
  const note = el('p', { class: 'cmp-note', role: 'status' });
  const show = (books, heading) => {
    list.replaceChildren();
    for (const b of books) {
      list.append(
        el(
          'li',
          {},
          el('button', { type: 'button', class: 'cmp-pick', onclick: () => onPick(b.id) }, el('span', { class: 'cmp-pt' }, b.title), b.by ? el('span', { class: 'cmp-pb' }, b.by) : null),
        ),
      );
    }
    note.textContent = heading || '';
  };
  const quick = () => (other?.similar?.length ? show(other.similar.slice(0, 5), `More like ${other.title}`) : show([], ''));
  let t = null;
  let seq = 0;
  input.addEventListener('input', () => {
    clearTimeout(t);
    const q = input.value.trim();
    if (q.length < 2) return quick();
    t = setTimeout(async () => {
      const mine = ++seq;
      try {
        const { sheetFind } = await import('./search.js');
        const { books } = await sheetFind(q, 6);
        if (mine !== seq) return;
        const found = books
          .map((r) => ({ id: String(r.id || r.path?.replace(/^\/book\//, '') || ''), title: r.title, by: [r.by, r.authors].map((v) => (Array.isArray(v) ? v.join(', ') : v)).find(Boolean) || '' }))
          .filter((r) => ID.test(r.id) && r.id !== other?.id && String(r.path || `/book/${r.id}`).startsWith('/book/'));
        show(found, found.length ? '' : 'No book on Stoa matches that. Try a title or an author’s last name.');
      } catch {
        if (mine === seq) show([], 'Search didn’t load. Check your connection and try again.');
      }
    }, 160);
  });
  quick();
  return el(
    'div',
    { class: 'cmp-pk' },
    el('label', { class: 'cmp-pl', for: `cmp-q-${n}` }, side === 'a' && !other ? 'First book' : other ? `Compare ${other.title} with` : 'Second book'),
    input,
    note,
    list,
  );
}

export async function start(root = document.getElementById('cmp')) {
  if (!root) return;
  let ids = idsFrom(location.search);
  const go = async (next, focusSide) => {
    ids = next;
    history.replaceState(null, '', `${location.pathname}${queryFor(ids)}`);
    await draw(focusSide);
  };
  const draw = async (focusSide) => {
    root.setAttribute('aria-busy', 'true');
    const [x, y] = await Promise.all([ids.a ? load(ids.a) : null, ids.b ? load(ids.b) : null]);
    // A book whose page didn't load is dropped, and its side becomes a picker that says so.
    const lost = [ids.a && !x ? 'a' : null, ids.b && !y ? 'b' : null].filter(Boolean);
    const books = { a: x, b: y };
    // A book that didn't load leaves the address too, so a shared link never carries a dead id (Vera on #737).
    if (lost.length) {
      for (const side of lost) ids = { ...ids, [side]: null };
      history.replaceState(null, '', `${location.pathname}${queryFor(ids)}`);
    }
    const grid = el('div', { class: `cmp-g${x && y ? ' cmp-two' : ''}` });
    for (const side of ['a', 'b']) {
      const other = books[side === 'a' ? 'b' : 'a'];
      const col = el('section', { class: 'cmp-col', 'data-side': side, 'aria-label': books[side] ? books[side].title : side === 'a' ? 'First book' : 'Second book' });
      if (books[side]) col.append(head(books[side], side, { onChange: () => go({ ...ids, [side]: null }, side) }));
      else {
        if (lost.includes(side)) col.append(el('p', { class: 'cmp-note' }, 'That book’s page didn’t load. Pick it again, or another.'));
        // Beside a chosen book, the empty side holds a cover-size place, so the columns line up and nothing jumps
        // when its book loads (Juno on #737).
        if (other) col.append(el('div', { class: 'cmp-hd cmp-hd-ph', 'aria-hidden': 'true' }, el('span', { class: 'cmp-cv cmp-ph' })));
        col.append(picker(side, other, { onPick: (id) => go({ ...ids, [side]: id }, side) }));
      }
      grid.append(col);
    }
    if (x && y) {
      for (const [key, label] of rowsFor(x, y)) {
        grid.append(el('h3', { class: 'cmp-k' }, label), cell(x, key), cell(y, key));
      }
      grid.append(
        el(
          'div',
          { class: 'cmp-foot' },
          el('button', { type: 'button', class: 'cmp-swap', onclick: () => go({ a: ids.b, b: ids.a }, 'swap') }, 'Swap sides'),
          el('p', { class: 'cmp-src' }, 'From each book’s page on Stoa, where every recommendation links to its source.'),
        ),
      );
    }
    root.replaceChildren(grid);
    root.removeAttribute('aria-busy');
    document.title = x && y ? `${x.title} or ${y.title}? Compare books, StoaReads` : 'Compare books, StoaReads';
    // After a swap the redrawn Swap sides button keeps focus (Vera on #737); after a pick or Change, that side does.
    const f =
      focusSide === 'swap'
        ? root.querySelector('.cmp-swap')
        : focusSide && root.querySelector(`.cmp-col[data-side="${focusSide}"] .cmp-q, .cmp-col[data-side="${focusSide}"] .cmp-t a`);
    f?.focus({ preventScroll: false });
  };
  await draw();
}

if (typeof document !== 'undefined' && document.getElementById('cmp')) start();
