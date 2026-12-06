// Discover's search, filters and sort (WS-13): the same search as stoareads.com/search, over the same books.
// The ranking, filters and sort are the site's own code, vendored unchanged into public/search/ by
// scripts/search-data.js (site SEARCH-API.md); this file only draws them. The index loads on first use.
//
// State lives in the address like the site's: /discover?q=rome&subject=history&published=2000&sort=new.
// With no words and no filter, Discover shows its hand-picked lists as before.

import { asset } from './base.js';
import { h } from './ui.js';
import { booksFrom, makeIndex, closestBooks } from './search/search-core.js';
import { orderedSearch } from './search/search-order.js';
import { readState, writeState, refine, filtered, SORTS, PUBLISHED } from './search/refine.js';
import { bylineForms } from './onboarding/onboarding.js';
import { coverSrc } from './discover/cover-box.js';
import { searchField } from './discover/discover-parts.mjs';

const PAGE = 30;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const under = (px) => typeof matchMedia === 'function' && matchMedia(`(max-width: ${px}px)`).matches;
const I_SEARCH =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const plural = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;

let loaded;
/** The site's index as { core, books, ix }, fetched once per visit. */
export const loadIndex = () =>
  (loaded ??= fetch(asset('/search/books.json'))
    .then((r) => {
      if (!r.ok) throw new Error('Search didn’t load. Try again.');
      return r.json();
    })
    .then(({ core, chunks }) => {
      const books = chunks.flatMap((rows, c) => booksFrom(core, rows, c * core.chunk));
      return { core, books, ix: makeIndex(books) };
    })
    .catch((e) => {
      loaded = null;
      throw e;
    }));

/** "Sep 2026" when the month is known, else the year (the site's firstPublished). */
function when(b) {
  if (/^\d{4}-\d{2}$/.test(b.pub || '')) return `${MONTHS[Number(b.pub.slice(5, 7)) - 1]} ${b.pub.slice(0, 4)}`;
  return b.year ? String(b.year).replace(/^-(\d+)$/, '$1 BC') : '';
}

/**
 * An index book as a pick row shows it. A Stoa pick keeps its shelf, so its panel and its saves read as
 * the pick (p:<id>); any other book is a catalog work (w:<id>) and its panel links to its site page.
 */
export function asRow(b, core, shelfOf = () => null) {
  // The site's index once kept a pick under /books/<shelf>/; it now links /book/<id>, so the app's own shelves say.
  const shelf = /^\/books\/([a-z0-9-]+)\//.exec(b.path)?.[1] || shelfOf(b.id);
  const year = Number.isInteger(Number(b.year)) && b.year !== '' ? Number(b.year) : null;
  const ranked = core.rank ? Boolean(core.rank[b.i]) : null;
  return {
    id: b.id,
    title: b.title,
    authors: String(b.authors || '')
      .split(', ')
      .filter(Boolean),
    year,
    yearLabel: when(b),
    pages: b.pages || undefined,
    // The site's own cover where it has one (Open Library or Google Books, as .com's rows), else the typeset tile.
    ...(coverSrc(b.cover) ? { coverUrl: coverSrc(b.cover) } : {}),
    why: b.why || '',
    ...(shelf && b.pick ? { shelf } : { catalog: true }),
    // The card's proof line, as on the site: what a ranked book is ranked on, and nothing when there is no proof
    // (UX-AUDIT-2026-11-11 D2: no "Ranked on:" label and no "Not yet ranked").
    standing: ranked ? core.basis?.[b.i] || '' : '',
  };
}

/**
 * What a list with no words is, by name (Juno, §10): a subject reads as its WS-64 label, never its id; Stoa's best and
 * New and worth reading as their Ways in labels. Empty for a search, which says what it found instead.
 */
export function viewName(s, core) {
  if (s.q) return '';
  const names = [
    ...s.subjects.map((id) => core.subjects?.[id]?.label).filter(Boolean),
    s.ranked ? 'Stoa’s best' : '',
    s.published === '5y' ? 'New and worth reading' : '',
  ].filter(Boolean);
  return names.join(', ');
}

/** The books for this state: the search's order, then the filters and the sort (the site's refine). */
export function results({ core, books, ix }, s) {
  // Stoa's best with no words is the ranking itself, best first (as on stoareads.com/discover?ranked=1).
  if (s.ranked && !s.q && s.sort === 'match') s = { ...s, sort: 'rank' };
  // The word search finds the books; Stoa's engine puts them in order, as on stoareads.com (SPEC-SEARCH §2).
  const found = s.q ? orderedSearch(core, ix, s.q) : books;
  const exact = new Set(found.exact ? [...found.exact] : []);
  const ranking = core.rank ? { order: new Map(Object.entries(core.rank).map(([i, o]) => [Number(i), o])) } : null;
  return refine(found, s, { exact, ranking, idOf: (b) => b.i });
}

const FORMS = new WeakMap(); // a row's byline -> its forms, longest first
/**
 * Fits each byline under `root` to one line by dropping words, never cutting them (§7.2a, Juno on item 7): every
 * author's name, then without middle initials, then surnames, then "{Surname} and N more", each with its year.
 */
export function fitBylines(root) {
  for (const p of root.querySelectorAll('.pick-row-body > .muted')) {
    const forms = FORMS.get(p);
    if (!forms || !p.isConnected) continue;
    for (const [i, f] of forms.entries()) {
      p.textContent = f;
      if (p.scrollWidth <= p.clientWidth || i === forms.length - 1) break;
    }
  }
}

/**
 * The search form and its toolbar for Discover's head, plus the results area. onActive(true) when words or a
 * filter are on (Discover hides its lists), onActive(false) when they're cleared.
 */
export function discoverSearch({
  row,
  onActive,
  onNamed = () => {},
  headingTag = 'h2',
  fallback = () => null,
  shelfOf = () => null,
}) {
  const params = () => new URLSearchParams(location.search);
  let state = readState(params(), [], {});
  let data = null;

  // The one shared search field (discover-parts.mjs searchField, SPEC-SEARCH-BAR §2): its placeholder is the longest
  // that fits (search-field.js), clear and the arrow show once there is text.
  const formEl = h('form', {
    class: 'find-form sf',
    role: 'search',
    onsubmit: (e) => {
      e.preventDefault();
      change({ q: input.value.trim().slice(0, 100) });
      if (!data) start();
    },
  });
  formEl.innerHTML = searchField({ id: 'find-q', icon: I_SEARCH, label: 'Search every book' });
  const input = formEl.querySelector('input');
  input.value = state.q;
  const select = (name, label, options, value) =>
    h(
      'label',
      { class: 'find-control' },
      h('span', { class: 'sr-only' }, label),
      h(
        'select',
        { name, onchange: (e) => change({ [name]: e.currentTarget.value }) },
        options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)),
      ),
    );
  const toolbar = h('div', { class: 'find-toolbar', role: 'group', 'aria-label': 'Filter and sort' });
  // A filtered view's name; the page's h1 where the page gives way to it (Juno on app #239).
  const heading = h(headingTag, { class: 'find-heading' });
  // A named view on stoareads.app (a subject, Stoa's best) says how to get back on the eyebrow line, like For you's
  // Tune (item 7, Juno 21:43 Nov 9). Clear goes back to all of Discover.
  const eyebrow =
    headingTag === 'h1'
      ? h(
          'div',
          { class: 'find-eyebrow', hidden: true },
          h('p', { class: 'eyebrow' }, 'Discover'),
          h('button', { type: 'button', class: 'link-button find-clear', onclick: () => clear() }, 'Clear'),
        )
      : null;
  const status = h('p', { class: 'find-count muted', role: 'status', 'aria-live': 'polite' });
  // Compact rows (item 7): the §7.3 row with a hairline action, styled under .find-results.
  const list = h('ul', { class: 'pick-list-rows find-results' });
  const more = h('div', { class: 'find-more' });
  // Last of all: a book we don't carry, searched on Amazon (WS-28).
  const tail = h('div', { class: 'find-tail' });
  // One result row, its byline ready to fit.
  const drawRow = (b) => {
    const r = asRow(b, data.core, shelfOf);
    const el = row(r);
    const by = el.querySelector('.pick-row-body > .muted');
    if (by)
      FORMS.set(
        by,
        bylineForms(r.authors).map((f) => [f, r.yearLabel].filter(Boolean).join(', ')),
      );
    return el;
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => fitBylines(list)).observe(list);
  const area = h(
    'section',
    { class: 'find-area', hidden: true, 'aria-label': 'Search results' },
    eyebrow,
    heading,
    status,
    list,
    more,
    tail,
  );

  function drawToolbar() {
    if (!data) return toolbar.replaceChildren();
    const subjects = Object.entries(data.core.subjects).map(([id, s]) => [id, s.label]);
    const sorts = Object.entries(SORTS).filter(([k]) => k !== 'rank' || data.core.rank);
    toolbar.replaceChildren(
      select('subject', 'Subject', [['', 'All subjects'], ...subjects], state.subjects[0] || ''),
      select('published', 'Published', [['', 'Any time'], ...Object.entries(PUBLISHED)], state.published),
      select(
        'sort',
        'Sort',
        // Up to 480 px the value alone, so nothing clips at half width (Juno on item 7 and PR 288); the label still
        // names it.
        sorts.map(([k, v]) => [k, under(480) ? v : `Sort: ${v}`]),
        state.sort,
      ),
      // A named view has its Clear on the eyebrow line instead.
      ...((state.q || filtered(state)) && !(eyebrow && viewName(state, data.core))
        ? [h('button', { type: 'button', class: 'link-button tap', onclick: clear }, 'Clear')]
        : []),
    );
  }

  function change(next) {
    if ('subject' in next) {
      state.subjects = next.subject ? [next.subject] : [];
      delete next.subject;
    }
    state = { ...state, ...next };
    const url = new URL(location.href);
    writeState(url.searchParams, state);
    history.replaceState(history.state, '', url.pathname + url.search);
    draw();
  }

  function clear() {
    input.value = '';
    change({ q: '', subject: '', published: '', sort: 'match', ranked: false });
    input.focus();
  }

  function draw() {
    drawToolbar();
    const active = Boolean(state.q || filtered(state));
    // While the filters load the toolbar holds their room, and Clear's row too on a phone when a search is on.
    toolbar.classList.toggle('find-toolbar-clear', active);
    area.hidden = !active;
    onActive(active);
    if (!active || !data) return;
    const found = results(data, state);
    const shown = found.slice(0, PAGE);
    const named = viewName(state, data.core);
    heading.textContent = named;
    heading.hidden = !named;
    if (eyebrow) eyebrow.hidden = !named;
    onNamed(named);
    status.replaceChildren(
      found.length
        ? plural(found.length)
        : found.before
          ? 'No books with these filters. Try fewer.'
          : state.q
            ? 'No book matches every word.'
            : 'No books.',
    );
    // No catalog total here: the count is this view's books only (Juno on app #239; plan #6).
    list.replaceChildren(...shown.map(drawRow));
    tail.replaceChildren(...[state.q ? fallback(state.q) : null].filter(Boolean));
    more.replaceChildren();
    if (!found.length && state.q) {
      const near = closestBooks(data.ix, state.q);
      if (near.length)
        more.append(h('p', { class: 'muted' }, 'Closest matches:'), h('ul', { class: 'pick-list-rows' }, near.map(drawRow)));
    }
    fitBylines(area);
    let at = shown.length;
    const step = () => {
      const next = found.slice(at, at + PAGE);
      list.append(...next.map(drawRow));
      fitBylines(list);
      at += next.length;
      if (at >= found.length) more.replaceChildren();
    };
    if (found.length > at)
      more.append(h('button', { type: 'button', class: 'link-button show-more', onclick: step }, 'Show more'));
  }

  async function start() {
    // Only while the load is in flight does the empty toolbar hold its room (Juno on app #290): never on a Discover
    // nobody has searched, and not after a load that failed.
    toolbar.classList.add('find-toolbar-wait');
    try {
      data = await loadIndex();
      state = readState(params(), Object.keys(data.core.subjects), { ranked: Boolean(data.core.rank) });
      draw();
    } catch (e) {
      status.textContent = e.message;
      area.hidden = false;
    } finally {
      toolbar.classList.remove('find-toolbar-wait');
    }
  }

  // Clearing the field (its ✕, which search-field.js turns into an input event) goes back to the lists.
  input.addEventListener('input', () => {
    if (!input.value && state.q) change({ q: '' });
  });
  // Load at once when the address already asks for a search, or when the field is first touched.
  if (state.q || ['subject', 'published', 'sort', 'ranked', 'length'].some((k) => params().has(k))) {
    toolbar.classList.toggle('find-toolbar-clear', Boolean(state.q || filtered(state)));
    start();
  } else input.addEventListener('focus', () => data || start(), { once: true });
  return { form: formEl, toolbar, area };
}
