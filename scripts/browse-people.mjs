// Browse's People view at /browse/people ("decouple discover from browse ... browse is the full catalog
// with granular search and filtering, including people"). Everyone with a person page, as /people's own tiles (one
// component: peopleIndexMain's .pp-tile), with a name field, a Role filter (Theo's register `group`) and a sort. The
// first screen is written at build time in /people's order, so it paints with the HTML and works without scripts;
// site/browse-people.js then reads /lists/people.json (the same file search reads for F1) and filters in place.
import { monogram } from './people.mjs';
import { searchField } from '../shared/discover/discover-parts.mjs';
import { browseTabs } from './gallery-browse.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const count = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const PEOPLE_PATH = '/browse/people';
/** The field's words, longest first (search-field.js fits the longest that shows whole). */
export const PEOPLE_PLACEHOLDERS = ['Search people by name or role', 'Search people'];
/** Tiles drawn at a time, at build and per Show more (12 rows of 4 on a wide screen). */
export const PEOPLE_FIRST = 48;
/** The Role filter's options, in the register's order (evidence.mjs PERSON_GROUPS), as the menu says them. */
export const ROLE_LABELS = {
  founder: 'Founders',
  operator: 'Operators',
  engineer: 'Engineers',
  product: 'Product',
  investor: 'Investors',
  writer: 'Writers',
  academic: 'Academics',
  other: 'Others',
};
/** The sorts: /people's own order first (tech builders, then most picks), then most picks, then A to Z. */
export const PEOPLE_SORTS = { stoa: 'Builders first', picks: 'Most picks', az: 'A to Z' };

/** One person's tile, exactly as /people draws it (people.mjs peopleIndexMain), from a people.json entry. */
export const personTile = (p) =>
  `<li><a class="pp-tile" href="${esc(p.href)}">${monogram(p.name, 64)}<span class="pp-tn">${esc(p.name)}</span>${p.role ? `<span class="pp-tr">${esc(p.role)}</span>` : ''}<span class="pp-tm">${esc(count(p.n, 'book', 'books'))}</span></a></li>`;

/**
 * The page's <main>. `people` are people.json's person entries in /people's order ({ href, name, role?, group?, n }).
 * The toolbar (Role, Sort) is drawn here as the script first draws it, so nothing moves when it takes over.
 */
export function browsePeopleMain(people) {
  const first = people.slice(0, PEOPLE_FIRST);
  const roles = Object.keys(ROLE_LABELS).filter((g) => people.some((p) => p.group === g));
  const n = (g) => people.filter((p) => p.group === g).length;
  const menu = (label, name, options, type) =>
    `<details class="find-tool"><summary>${esc(label)}</summary><fieldset class="find-menu"><legend class="sr-only">${esc(label)}</legend>${options
      .map(([v, t, k, on]) => `<label><input type="${type}" name="${name}" value="${esc(v)}"${on ? ' checked=""' : ''}> ${esc(t)}${Number.isInteger(k) ? `<span class="find-n">${k.toLocaleString('en-US')}</span>` : ''}</label>`)
      .join('')}</fieldset></details>`;
  const tools = `<div class="find-toolbar">${menu('Role', 'role', roles.map((g) => [g, ROLE_LABELS[g], n(g), false]), 'checkbox')}${menu('Sort', 'sort', Object.entries(PEOPLE_SORTS).map(([v, t]) => [v, t, null, v === 'stoa']), 'radio')}</div><p class="rs-on" hidden></p>`;
  const more = people.length > first.length ? `<p class="bp-more"><span>Showing ${first.length.toLocaleString('en-US')} of ${people.length.toLocaleString('en-US')}</span><a class="buy rs-more-b" href="/people">See everyone</a></p>` : '';
  return `    <main id="main" data-browse-people data-first="${PEOPLE_FIRST}">
      <section class="w rs bp" aria-labelledby="rs-t">
        ${browseTabs('people')}
        <form class="big-q sf bp-q" role="search" action="${PEOPLE_PATH}" method="get">${searchField({ id: 'q', icon: I_SEARCH, label: 'Search people', placeholders: PEOPLE_PLACEHOLDERS, own: true })}</form>
        <div class="rs-head"><h1 id="rs-t">All people</h1><p class="rs-n" role="status" aria-live="polite">${esc(count(people.length, 'person', 'people'))}, tech builders first.</p></div>
        <div class="find-tools bp-tools">${tools}</div>
        <ul class="pp-grid bp-grid" role="list">${first.map(personTile).join('')}</ul>
        <div class="bp-none" hidden></div>
        <div class="bp-foot">${more}</div>
        <noscript><p class="rs-nojs">Filtering needs JavaScript. <a href="/people">Everyone is on People</a>.</p></noscript>
      </section>
    </main>
`;
}

const I_SEARCH =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
