// K4 (Juno's spec): the page a shared kept list opens, /kept/shared#v1:<id>,<id>,…
// The list lives only in the link's fragment, which a browser never sends to a server. This reads
// the ids from it and looks them up in the search index (the core, then search/id/<k>.json and the
// search/r/<n>.json chunks holding those rows): same-origin static files with no query string. Nothing else is
// fetched, and nothing about the list is stored unless the reader keeps a book themselves.
import { booksById } from './search.js';
import { curl } from './typo.js';
import { bindKeep, canKeep, keepBooks, readKept } from './keep.js';

export const MAX = 50;
const ID = /^[a-z0-9-]{1,80}$/;

/** The ids in a link's fragment: "v1:" then ids, comma-separated. Bad ids go; repeats go; at most 50. */
export function parseShared(hash) {
  const h = String(hash || '').replace(/^#/, '');
  if (!h.startsWith('v1:') || h.length > 8192) return [];
  const seen = new Set();
  return h
    .slice(3)
    .split(',')
    .filter((id) => ID.test(id) && !seen.has(id) && seen.add(id))
    .slice(0, MAX);
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = curl(text); // curled marks (typo.js)
  return e;
};

// A work's first-publication year as rows show it ("300 BCE" for a negative year).
const yearOf = (y) => String(y || '').replace(/^-(\d+)$/, '$1 BCE');

async function json(path) {
  const r = await fetch(path, { credentials: 'omit' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

/**
 * Each wanted id's book (index v3): the core, then the id files for those ids and the row chunks that
 * hold them (booksById in search.js). If a deploy lands between the core and a later file, the core is
 * read once more so rows never come from the wrong positions.
 */
export async function lookUp(ids, read = json) {
  try {
    return await booksById(await read('/search-index.json'), ids, read);
  } catch (e) {
    if (!e.stale) throw e;
    return booksById(await read('/search-index.json'), ids, read);
  }
}

function row(b) {
  const li = el('li', 'find-item');
  const body = el('div', 'find-body');
  const a = el('a', 'find-title', b.title);
  a.href = b.path;
  a.setAttribute('aria-label', b.authors ? `${b.title} by ${b.authors}` : b.title);
  const by = el('p', 'find-by');
  for (const t of [b.authors, yearOf(b.year)]) if (t) by.append(el('span', null, t));
  body.append(a, by);
  if (b.why) body.append(el('p', 'find-why', b.why));
  if (b.pick) {
    const meta = el('p', 'find-meta');
    meta.append(el('span', null, 'Stoa pick'));
    body.append(meta);
  }
  // The same row toggle as the subject listings (scripts/keep.mjs keepRowButton); keep.js wires it.
  const keep = el('button', 'link-button find-keep', 'Keep');
  keep.type = 'button';
  Object.assign(keep.dataset, { keep: '', id: b.id, title: b.title, author: b.authors || '', year: yearOf(b.year), path: b.path, keepRow: '' });
  keep.setAttribute('aria-pressed', 'false');
  keep.setAttribute('aria-label', `Keep ${b.title} on this device`);
  li.append(body, keep);
  return li;
}

async function render(page) {
  const status = page.querySelector('.kept-status');
  const list = page.querySelector('.shared-list');
  const empty = page.querySelector('.shared-empty');
  const dropped = page.querySelector('.shared-dropped');
  const all = page.querySelector('.shared-keep');
  const allButton = all.querySelector('button');
  const ids = parseShared(location.hash);
  list.hidden = all.hidden = dropped.hidden = true;
  empty.hidden = true;
  if (!ids.length) {
    status.textContent = '';
    empty.hidden = false;
    return;
  }
  status.textContent = 'Reading the list…';
  let found;
  try {
    found = await lookUp(ids);
  } catch {
    status.textContent = 'This list couldn’t load. Check your connection and try again.';
    return;
  }
  const books = ids.map((id) => found.get(id)).filter(Boolean);
  const gone = ids.length - books.length;
  if (!books.length) {
    // None of its books are on Stoa: to the reader that's the same as a link with nothing in it.
    status.textContent = '';
    empty.hidden = false;
    return;
  }
  if (gone) {
    dropped.textContent = `${gone} ${gone === 1 ? 'book' : 'books'} in this link ${gone === 1 ? 'isn’t' : 'aren’t'} on Stoa any more.`;
    dropped.hidden = false;
  }
  status.textContent = `${books.length} ${books.length === 1 ? 'book' : 'books'} in this list.`;
  list.replaceChildren(...books.map(row));
  list.hidden = false;
  if (!canKeep()) {
    page.querySelector('[data-shared-cant-keep]').hidden = false;
    bindKeep(list); // hides each row's Keep
    return;
  }
  bindKeep(list);
  const asKept = (b) => ({ id: b.id, title: b.title, author: b.authors || '', year: yearOf(b.year), path: b.path });
  const paintAll = () => {
    const have = new Set(readKept().map((b) => b.id));
    const left = books.filter((b) => !have.has(b.id)).length;
    allButton.textContent = left ? `Keep all ${books.length}` : 'All kept';
    allButton.disabled = !left;
    allButton.setAttribute('aria-disabled', String(!left));
  };
  paintAll();
  all.hidden = false;
  // onclick, not addEventListener: a new fragment redraws the page, and old handlers must go.
  list.onclick = (e) => {
    if (e.target.closest('[data-keep]')) setTimeout(paintAll);
  };
  allButton.onclick = () => {
    const n = keepBooks(books.map(asKept));
    if (n < 0) {
      status.textContent = 'This browser won’t keep them. Its storage may be full or turned off.';
      return;
    }
    for (const b of list.querySelectorAll('[data-keep]')) b.setAttribute('aria-pressed', 'true');
    status.textContent = `${n} ${n === 1 ? 'book' : 'books'} kept on this device.`;
    paintAll();
  };
}

const page = document.querySelector('[data-shared]');
if (page) {
  render(page);
  // A new fragment (the reader opens another shared link in the same tab) redraws the list.
  addEventListener('hashchange', () => render(page));
}
