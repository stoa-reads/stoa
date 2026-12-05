// "Keep on this device" (PLAN row 9). The list lives in this browser's localStorage under one key
// and is never sent anywhere: no fetch, no cookie, no account. scripts/keep.mjs draws the button
// (hidden or invisible until this runs) and the /kept page this fills. Stoa picks the app knows can move to an
// account one at a time through the app's own /save/<id> page.
import { curl } from './typo.js';

const KEY = 'stoa:kept';
const MAX = 500;
const ID = /^[a-z0-9-]{1,80}$/;
const PATH = /^\/[a-z0-9/-]*$/;

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

/** Storage that may be missing or blocked (private windows, blocked site data). */
function store() {
  try {
    const probe = `${KEY}:probe`;
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

/** The kept books, newest first. Anything malformed in storage is dropped, not trusted. */
export function readKept(s = store()) {
  if (!s) return [];
  let data;
  try {
    data = JSON.parse(s.getItem(KEY) || '{}');
  } catch {
    return [];
  }
  const books = Array.isArray(data?.books) ? data.books : [];
  const seen = new Set();
  return books
    .filter((b) => b && ID.test(b.id) && PATH.test(b.path) && !seen.has(b.id) && seen.add(b.id))
    .slice(0, MAX)
    .map((b) => ({
      id: b.id,
      title: str(b.title, 300),
      author: str(b.author, 300),
      year: str(String(b.year ?? ''), 20),
      path: b.path,
      app: b.app === true,
      at: /^\d{4}-\d{2}-\d{2}$/.test(b.at) ? b.at : '',
      // K3: the page it was kept from, when that wasn't the book's own page.
      from: typeof b.from === 'string' && PATH.test(b.from) && b.from !== b.path ? b.from : '',
      fromName: typeof b.from === 'string' && PATH.test(b.from) && b.from !== b.path ? str(b.fromName, 120) : '',
    }));
}

function writeKept(books, s = store()) {
  if (!s) return false;
  try {
    s.setItem(KEY, JSON.stringify({ v: 1, books: books.slice(0, MAX) }));
    return true;
  } catch {
    return false;
  }
}

const isKept = (id) => readKept().some((b) => b.id === id);

// K3: where it was kept, so /kept can say "Kept from History books, 3 Nov 2026". Only this
// site's own path and the page's heading are stored; never a query string or anything typed.
function here() {
  const from = location.pathname.replace(/\/+$/, '') || '/';
  if (!PATH.test(from)) return {};
  // A page can name itself for "Kept from" (K4: /kept/shared is "A shared list", not its heading).
  const name = document.querySelector('[data-keep-from-name]')?.dataset.keepFromName || document.querySelector('h1')?.textContent || '';
  return { from, fromName: name.replace(/\s+/g, ' ').trim().slice(0, 120) };
}

function keep(book) {
  const books = readKept().filter((b) => b.id !== book.id);
  return writeKept([{ ...book, ...here(), at: new Date().toISOString().slice(0, 10) }, ...books]);
}

const drop = (id) => writeKept(readKept().filter((b) => b.id !== id));

/** Whether this browser will keep anything at all (private windows and blocked site data won't). */
export const canKeep = () => Boolean(store());

/** K4 "Keep all": keeps every book not already kept, in the given order, and returns how many were new. */
export function keepBooks(list) {
  const kept = readKept();
  const have = new Set(kept.map((b) => b.id));
  const at = new Date().toISOString().slice(0, 10);
  const add = list.filter((b) => ID.test(b.id) && PATH.test(b.path) && !have.has(b.id) && have.add(b.id)).map((b) => ({ ...b, app: b.app === true, ...here(), at }));
  if (!add.length) return 0;
  return writeKept([...add, ...kept]) ? add.length : -1;
}

// ---- The buttons: one on a book page, or "Keep" on a list row ----------------------------------

// The label stays the same; only aria-pressed (and the CSS check mark it draws) changes.
function paint(button, kept, remove) {
  button.setAttribute('aria-pressed', String(kept));
  if (remove) remove.hidden = !kept;
}

/**
 * Wires every Keep button under `root` that isn't wired yet. It runs on load for the page's own
 * buttons; a page that draws rows later (K4's /kept/shared) calls it again for those.
 */
export function bindKeep(root = document) {
  if (!store()) {
    // Rows reserve the button's width while scripts load; with no storage, take it away entirely.
    for (const button of root.querySelectorAll('[data-keep-row]')) button.hidden = true;
    return;
  }
  for (const button of root.querySelectorAll('[data-keep]')) {
    if ('bound' in button.dataset) continue;
    button.dataset.bound = '';
    const box = button.closest('[data-keep-box]');
    const remove = box?.querySelector('[data-keep-remove]');
    const status = box?.querySelector('[data-keep-status]');
    const d = button.dataset;
    const book = { id: d.id, title: d.title, author: d.author, year: d.year, path: d.path, app: 'app' in d };
    if (!ID.test(book.id) || !PATH.test(book.path)) continue;
    const say = (text) => {
      if (status) status.textContent = text;
    };
    const set = (want) => {
      if (!(want ? keep(book) : drop(book.id))) return say('This browser won’t keep it. Its storage may be full or turned off.');
      paint(button, want, remove);
      say(want ? 'Kept' : 'Removed');
      if (!want && remove && document.activeElement === remove) button.focus();
    };
    paint(button, isKept(book.id), remove);
    button.addEventListener('click', () => set(!isKept(book.id)));
    remove?.addEventListener('click', () => set(false));
    if (box) box.hidden = false;
    else button.dataset.ready = '';
  }
}

bindKeep();

// Book pages no longer carry Keep (#165), so they link to /kept only for a browser that holds kept books.
for (const link of document.querySelectorAll('[data-kept-link]')) link.hidden = !readKept().length;

// ---- The /kept page ----------------------------------------------------------------------------

const page = document.querySelector('[data-kept]');

/** "3 Nov 2026" (the site's date style, as on /books/new) from "2026-11-03", read as a calendar date so no time zone can move it. */
function day(at) {
  if (!at) return '';
  try {
    return new Date(`${at}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  } catch {
    return at;
  }
}

// K2: the list as a CSV file, made here in the browser; nothing is uploaded. The columns follow
// the common Title/Author reading-list layout. The page names no service until an import is tested.
const CSV_HEAD = ['Title', 'Author', 'My Rating', 'Date Added', 'Exclusive Shelf', 'Read Count'];
function cell(v) {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // a spreadsheet must not read a title as a formula
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
export function keptCsv(books) {
  const rows = books.map((b) => [b.title || b.id, b.author, 0, b.at.replace(/-/g, '/'), 'to-read', 0]);
  return [CSV_HEAD, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
function download(books) {
  const url = URL.createObjectURL(new Blob([keptCsv(books)], { type: 'text/csv;charset=utf-8' }));
  const a = el('a');
  a.href = url;
  a.download = 'stoa-kept-books.csv';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = curl(text); // curled marks (typo.js)
  return e;
}

function renderPage() {
  const status = page.querySelector('.kept-status');
  const list = page.querySelector('.kept-list');
  const empty = page.querySelector('.kept-empty');
  const account = page.querySelector('.kept-account');
  const tools = page.querySelector('.kept-tools');
  if (!store()) {
    // The limits line is about a list that exists, so it goes; the message ends with a next step.
    status.textContent = 'This browser isn’t keeping anything for stoareads.com right now, so there’s no list here. Some private windows and blocked site data do this. ';
    const start = el('a', null, 'To keep books anywhere, save them to a free account.');
    start.href = '/start';
    status.append(start);
    const limits = document.querySelector('.kept-limits');
    if (limits) limits.hidden = true;
    list.hidden = empty.hidden = account.hidden = true;
    if (tools) tools.hidden = true;
    for (const x of page.querySelectorAll('.kept-share-note, .kept-share-link')) x.hidden = true;
    return;
  }
  const books = readKept();
  status.textContent = books.length ? `${books.length} ${books.length === 1 ? 'book' : 'books'} kept in this browser.` : '';
  empty.hidden = books.length > 0;
  list.hidden = books.length === 0;
  account.hidden = !books.some((b) => b.app);
  if (tools) tools.hidden = books.length === 0;
  const note = page.querySelector('.kept-share-note');
  if (note) note.hidden = books.length === 0;
  if (!books.length) page.querySelector('.kept-share-link')?.setAttribute('hidden', '');
  paintShare(books);
  list.replaceChildren(
    ...books.map((b) => {
      const li = el('li', 'kept-item');
      const body = el('div', 'kept-body');
      const a = el('a', 'kept-title', b.title || b.id);
      a.href = b.path;
      body.append(a, el('p', 'kept-by', [b.author, b.year].filter(Boolean).join(', ')));
      if (b.at || b.from) {
        const when = el('p', 'kept-when', b.from ? 'Kept from ' : 'Kept ');
        if (b.from) {
          const src = el('a', null, b.fromName || b.from);
          src.href = b.from;
          when.append(src, b.at ? `, ${day(b.at)}` : '');
        } else when.append(day(b.at));
        body.append(when);
      }
      const acts = el('p', 'kept-actions');
      if (b.app) {
        const save = el('a', 'kept-save', 'Save to your account');
        save.href = `/save/${encodeURIComponent(b.id)}?from=/kept`;
        save.setAttribute('aria-label', `Save ${b.title} to your account`);
        acts.append(save);
      }
      const remove = el('button', 'link-button kept-remove', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${b.title}`);
      remove.addEventListener('click', () => {
        drop(b.id);
        renderPage();
        status.textContent = `Removed ${b.title}. ${status.textContent}`;
        (page.querySelector('.kept-remove') || page.querySelector('.kept-empty a'))?.focus();
      });
      acts.append(remove);
      body.append(acts);
      li.append(body);
      return li;
    }),
  );
}

// K4: the list as a link. Only book ids go in it, newest first, in the fragment (#v1:…), which a
// browser never sends to any server. It's a snapshot; the recipient's page looks the ids up itself.
export const SHARE_MAX = 50;
export function shareUrl(books, origin = location.origin) {
  const ids = [...new Set(books.map((b) => b.id).filter((id) => ID.test(id)))].slice(0, SHARE_MAX);
  return `${origin}/kept/shared#v1:${ids.join(',')}`;
}

function paintShare(books) {
  const button = page.querySelector('[data-kept-share]');
  const note = page.querySelector('.kept-share-note');
  if (!button || !note) return;
  const n = Math.min(books.length, SHARE_MAX);
  button.textContent = books.length > SHARE_MAX ? `Share the ${SHARE_MAX} newest` : 'Share this list';
  note.textContent =
    books.length > SHARE_MAX
      ? `Links hold up to ${SHARE_MAX} books. Anyone with the link can see them. It won’t change when your list does.`
      : `Sharing makes a link with ${n === 1 ? 'this book' : `these ${n} books`}. Anyone with the link can see ${n === 1 ? 'it' : 'them'}. It won’t change when your list does.`;
}

async function share() {
  const books = readKept();
  if (!books.length) return;
  const url = shareUrl(books);
  // Its own status line beside the buttons, so the count line keeps its meaning (Juno, #110).
  const status = page.querySelector('.kept-share-status');
  let timer;
  const say = (text) => {
    status.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => (status.textContent = ''), 5000);
  };
  const box = page.querySelector('.kept-share-link');
  if (box) box.hidden = true;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Books I kept on Stoa', url });
      return say('Shared.');
    } catch (e) {
      if (e?.name === 'AbortError') return; // they closed the share sheet
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return say('Link copied.');
  } catch {
    // No clipboard: show the link to copy by hand.
    if (!box) return;
    const input = box.querySelector('input');
    input.value = url;
    box.hidden = false;
    input.focus();
    input.select();
    say('Copy the link below.');
  }
}

if (page) {
  page.querySelector('[data-kept-share]')?.addEventListener('click', share);
  page.querySelector('.kept-share-link input')?.addEventListener('focus', (e) => e.target.select());
  page.querySelector('[data-kept-csv]')?.addEventListener('click', () => {
    const books = readKept();
    if (books.length) download(books);
  });
  renderPage();
}
