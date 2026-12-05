// Subject pages at scale (PLAN row 6; Juno's catalog-scale spec §C). "All <subject> books": the
// subject's Picks and catalog works in one list, with link-only filters, a result count and paging
// at 25 a page. Static hosting can't read query strings, so every filter is a pre-built path
// (agreed with Mason and Forge):
//
//   /books/<s>                              page 1, no filters (the subject page itself)
//   /books/<s>/page/<n>                     indexable, canonical to itself
//   /books/<s>/f/<published>/<show>/<sort>  noindex, canonical to itself; defaults left out
//   /books/<s>/f/.../page/<n>
//
// Only combinations with results are built. An option that would come back empty is shown as
// plain text, not a link, so no link leads to an empty page.

import { paging, PER_PAGE } from './paging.mjs';

export { PER_PAGE };

/** Filter values: [path value, reader label]. The first of each group is the default ("Any"). */
export const PUBLISHED = [
  ['', 'Any'],
  ['12m', 'Last 12 months'],
  ['2y', 'Last 2 years'],
  ['5y', 'Last 5 years'],
  ['classics', 'Classics (before 1980)'],
];
export const SHOW = [
  ['', 'All'],
  ['picks', 'Stoa picks'],
];
export const SORT = [
  ['', 'Newest'],
  ['az', 'A–Z'],
];
const MONTHS_BACK = { '12m': 12, '2y': 24, '5y': 60 };
const CLASSICS_BEFORE = 1980;

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** YYYY-MM-DD, `months` before `date`, clamped to the month's last day. */
export function monthsBefore(date, months) {
  const [y, m, d] = date.split('-').map(Number);
  const total = y * 12 + (m - 1) - months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** The interval a row's first publication covers: a day or a month when we know it, else the year. */
function span(row) {
  if (row.year == null || row.year < 0) return null;
  const y = String(row.year).padStart(4, '0');
  if (row.month) {
    const mm = String(row.month).padStart(2, '0');
    if (row.day) {
      const d = `${y}-${mm}-${String(row.day).padStart(2, '0')}`;
      return [d, d];
    }
    const last = new Date(Date.UTC(row.year, row.month, 0)).getUTCDate();
    return [`${y}-${mm}-01`, `${y}-${mm}-${last}`];
  }
  return [`${y}-01-01`, `${y}-12-31`];
}

/**
 * The one place "recent" is decided (PLAN v2 §10.1, AC 13). Always counted back from asOf, never the
 * clock; no asOf, nothing is recent.
 * - With a month (or day): New when that whole month (or the day) lies inside the window.
 * - Year only: only when the year is asOf's year, at least two sources or editions agree on it
 *   (`row.yearSources`), and an edition is dated on or before asOf (`row.editionDates`).
 * - A date Ledger flagged `needs_check`, or one known only at edition level, is never recent.
 */
export function within(row, months, asOf) {
  if (!asOf || row.needsCheck) return false;
  const s = span(row);
  if (!s) return false;
  const cutoff = monthsBefore(asOf, months);
  if (row.month) return s[0] >= cutoff && s[1] <= asOf;
  if (s[0] >= cutoff && s[1] <= asOf) return true; // a whole earlier year inside a long window
  return (
    String(row.year) === asOf.slice(0, 4) &&
    s[0] >= cutoff &&
    (row.yearSources || 0) >= 2 &&
    (row.editionDates || []).some((d) => d && d <= asOf)
  );
}

function matches(row, { published, show }, asOf) {
  if (show === 'picks' && !row.pick) return false;
  if (published === 'classics') return row.year != null && row.year < CLASSICS_BEFORE;
  if (MONTHS_BACK[published]) return within(row, MONTHS_BACK[published], asOf);
  return true;
}

const sortTitle = (t) => t.replace(/^(the|a|an)\s+/i, '').toLowerCase();
const byTitle = (a, b) => sortTitle(a.title).localeCompare(sortTitle(b.title), 'en');
const byNewest = (a, b) => (b.year ?? -1e9) - (a.year ?? -1e9) || (b.month || 0) - (a.month || 0) || byTitle(a, b);

/** The path for a filter state and page. Defaults are left out; page 1 has no /page/1. */
export function listPath(subject, { published = '', show = '', sort = '' } = {}, page = 1) {
  const f = [published, show, sort].filter(Boolean);
  return `/books/${subject}${f.length ? `/f/${f.join('/')}` : ''}${page > 1 ? `/page/${page}` : ''}`;
}

/**
 * Every filter state with its matching rows, sorted. Only states with at least one row.
 * `rows` are already unified: { id, title, author, year, month, path, pick, why, cover }.
 */
export function listings(rows, asOf) {
  const out = [];
  for (const [published] of PUBLISHED)
    for (const [show] of SHOW)
      for (const [sort] of SORT) {
        const state = { published, show, sort };
        const hits = rows.filter((r) => matches(r, state, asOf)).sort(sort === 'az' ? byTitle : byNewest);
        if (hits.length) out.push({ state, rows: hits, pages: Math.ceil(hits.length / PER_PAGE) });
      }
  return out;
}

const isDefault = (s) => !s.published && !s.show && !s.sort;
const LABEL = (group, value) => group.find(([v]) => v === value)[1];

function controls(subject, state, counts) {
  const group = (name, key, values) => {
    const items = values.map(([v, label]) => {
      const next = { ...state, [key]: v };
      const current = state[key] === v;
      const has = counts.has(listPath(subject, next));
      if (current) return `<li><a href="${listPath(subject, next)}#all" aria-current="true">${esc(label)}</a></li>`;
      return has ? `<li><a href="${listPath(subject, next)}#all">${esc(label)}</a></li>` : `<li><span class="list-opt-off">${esc(label)}</span></li>`;
    });
    return `<nav class="list-filter" aria-label="${name}"><span class="list-filter-name">${name}</span><ul role="list">${items.join('')}</ul></nav>`;
  };
  return `<div class="list-controls">
            ${group('Published', 'published', PUBLISHED)}
            ${group('Show', 'show', SHOW)}
            ${group('Sort', 'sort', SORT)}
          </div>`;
}

function activeLine(subject, state, counts) {
  const on = [];
  if (state.published) on.push(['published', LABEL(PUBLISHED, state.published)]);
  if (state.show) on.push(['show', LABEL(SHOW, state.show)]);
  if (!on.length) return '';
  const removeLink = ([key, label]) => {
    const href = listPath(subject, { ...state, [key]: '' });
    return counts.has(href) ? `<a href="${href}#all" aria-label="Remove filter: ${esc(label)}">${esc(label)}<span aria-hidden="true">&nbsp;×</span></a>` : esc(label);
  };
  return `<p class="list-active">Showing: ${on.map(removeLink).join(', ')}. <a href="${listPath(subject, { sort: state.sort })}#all">Clear all</a></p>`;
}

/** One row, spec §A (full variant). Static twin of site/search.js rowFor. */
export function rowHtml(r, { keepRowButton, saveLink } = {}) {
  const cover = r.cover
    ? `<img class="find-cover" src="${esc(r.cover)}" alt="" width="48" height="72" loading="lazy" decoding="async" />`
    : `<span class="cloth find-cover list-cloth" data-tone="${esc(r.tone || '')}" aria-hidden="true"></span>`;
  const meta = r.pick ? `\n                <p class="find-meta"><span>Stoa pick</span></p>` : '';
  const action = r.pick ? (saveLink ? saveLink(r) : '') : keepRowButton ? keepRowButton(r) : '';
  return `<li class="find-item">
              ${cover}
              <div class="find-body">
                <a class="find-title" href="${r.path}" aria-label="${esc(`${r.title} by ${r.author}`)}">${esc(r.title)}</a>
                <p class="find-by"><span>${esc(r.author)}</span>${r.when ? `<span>${esc(r.when)}</span>` : ''}</p>${r.why ? `\n                <p class="find-why">${esc(r.why)}</p>` : ''}${meta}
              </div>${action ? `\n              ${action}` : ''}
            </li>`;
}

/**
 * The "All <subject> books" section for one listing page, plus what its <head> needs. `label` is
 * the subject's reader name. Returns { html, title, noindex }.
 */
export function allSection({ subject, label, listing, page, counts, row }) {
  const { state, rows, pages } = listing;
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const count = `${rows.length} ${rows.length === 1 ? 'book' : 'books'}${pages > 1 ? `, page ${page} of ${pages}` : ''}`;
  const base = listPath(subject, state);
  return {
    noindex: !isDefault(state),
    titleSuffix: pages > 1 ? ` (page ${page} of ${pages})` : '',
    html: `<section class="list-all" aria-labelledby="all">
          <h2 id="all">All ${esc(label)} books</h2>
          ${controls(subject, state, counts)}
          ${activeLine(subject, state, counts)}
          <p class="list-count" role="status">${count}</p>
          <ul class="find-list" role="list">
            ${shown.map(row).join('\n            ')}
          </ul>
          ${pages > 1 ? paging({ base, page, pages, hash: '#all' }) : ''}
        </section>`,
  };
}
