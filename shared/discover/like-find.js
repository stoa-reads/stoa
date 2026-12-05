// Discover's "If you liked" field (SPEC-LIST-PAGES §3): "A book you liked", from the same local index as the search
// sheet. A book with a list goes to its /like/<id> page; a book without one is listed under them as plain text that
// says so and opens the book's own page, so no link ever lands on a thin page. Nothing typed leaves the page.
// A like page's "Start from another book" opens Discover at #liked, and the field takes focus.
import { sheetFind } from './search.js';
import { compactRow } from './search-sheet.js';

/** The ids that have a like page with a list: { ids: [...] } from the build, as a Set. Missing or broken: none. */
export const readLiked = (j) => new Set(Array.isArray(j?.ids) ? j.ids.filter((x) => typeof x === 'string') : []);

/**
 * What the field shows for `books` (best match first): up to `max` books with a list, in the order found, then up to
 * `plain` without one, as plain lines. A book is never shown twice.
 */
export function likeResults(books, liked, max = 5, plain = 2) {
  const seen = new Set();
  const once = (b) => b?.id && !seen.has(b.id) && seen.add(b.id);
  const all = books.filter(once);
  return { listed: all.filter((b) => liked.has(b.id)).slice(0, max), plain: all.filter((b) => !liked.has(b.id)).slice(0, plain) };
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const shortTitle = (t) => String(t || '').split(/:\s/)[0].trim();

export function wireLikeFind(form) {
  const input = form.querySelector('.lp-q');
  const list = form.querySelector('.lp-fr');
  const live = form.querySelector('.lp-live');
  if (!input || !list) return;
  let liked = null;
  const loadLiked = () =>
    (liked ||= fetch(form.dataset.liked || '/lists/liked.json')
      .then((r) => (r.ok ? r.json() : null))
      .then(readLiked)
      .catch(() => new Set()));
  let latest = 0;
  let timer;
  const clear = () => {
    list.replaceChildren();
    list.hidden = true;
    if (live) live.textContent = '';
  };
  const draw = (q, { listed, plain }) => {
    const rows = listed.map((b) => {
      const li = compactRow(b, { q });
      li.querySelector('a').href = `/like/${encodeURIComponent(b.id)}`;
      return li;
    });
    for (const b of plain) {
      const li = el('li', 'lp-fn', `Not enough to go on for ${shortTitle(b.title)} yet. `);
      const a = el('a', null, 'Open its page');
      a.href = b.path;
      li.append(a);
      rows.push(li);
    }
    if (!rows.length) rows.push(el('li', 'lp-fn', `No book matches “${q}”`));
    list.replaceChildren(...rows);
    list.hidden = false;
    if (live) live.textContent = listed.length ? `${listed.length} ${listed.length === 1 ? 'book' : 'books'} with a list` : 'No book with a list';
  };
  const run = async () => {
    const q = input.value.trim();
    const me = ++latest;
    if (q.length < 2) return clear();
    try {
      const [got, ids] = await Promise.all([sheetFind(q, 12), loadLiked()]);
      if (me === latest) draw(q, likeResults(got.books, ids));
    } catch {
      if (me === latest) clear(); // no index: Enter still searches
    }
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 80);
  });
  // Clear, as the search bar's: empty the field and the suggestions, and keep typing there.
  form.querySelector('.lp-x')?.addEventListener('click', (e) => {
    e.preventDefault();
    input.value = '';
    clear();
    input.focus();
  });
  // The browser's own scroll to #liked runs after this module and clears focus, so the field takes it once the page
  // has loaded (Start from another book on a like page lands here).
  // On Discover the field sits behind "Start from another book" (UX-05): opening it puts the cursor there.
  const more = form.closest('details');
  more?.addEventListener('toggle', () => more.open && input.focus());
  if (location.hash === '#liked') {
    if (more) more.open = true;
    const take = () => setTimeout(() => input.focus(), 0);
    if (document.readyState === 'complete') take();
    else addEventListener('load', take, { once: true });
  }
}

const form = typeof document !== 'undefined' && document.querySelector('.lp-find');
if (form) wireLikeFind(form);
