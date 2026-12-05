// Gallery Author and Recommender pages (DESIGN-C §4.3, §4.4; WS-19, Iris). Built only with STOA_GALLERY=1.
//
// Authors live at /author/<slug>. One page per person as the catalog identifies them: two names with the
// same Wikidata or Open Library id are one person ("Robert A. Caro" and "Robert Caro"), and two people
// who share a name are never merged on the name alone (the second gets its id in the slug). Picks with no
// catalog record carry only a byline, so their author is known by that name.
//
// Recommenders live at /by/<slug>, from the published evidence: only explicit recommendations and
// editorial picks, each with its cited source. Someone said to have read a book is never a recommender,
// a person's own book never counts, and nobody has a page without a cited source.

import { coverHtml, bookActs, gradeHtml } from './gallery.mjs';
import { COVER_CREDIT } from './covers.mjs';
import { pager } from './gallery-subject.mjs';
import { sourceLabel } from './evidence.mjs';
import { PEOPLE_HOLD_SHOWS } from './people.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const PER_PAGE = 20;
const count = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'book' : 'books'}`;

export const slugOf = (name) =>
  String(name)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** "A and B", "A, B and C". */
export const andList = (xs) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/**
 * Every author with their books. `books` are site rows, each with `authors: [{ name, wd?, ol? }]`.
 * Returns { people: [{ slug, name, rows }], slugFor(author) } where slugFor gives an author's page slug.
 * A person is keyed by Wikidata id, else Open Library id, else (a byline with no ids) by name. A name
 * seen with no ids joins the one person who has ids and that exact name, never a choice between two.
 */
export function authorsOf(books) {
  const people = new Map(); // key → { names: Map(name → n), rows: Map(id → row) }
  const keyOf = (a) => (a.wd ? `wd:${a.wd}` : a.ol ? `ol:${a.ol}` : null);
  const byName = new Map(); // name → Set(keys with ids)
  const alias = new Map(); // ol key → wd key, when a row carries both
  for (const b of books)
    for (const a of b.authors || []) {
      if (a.wd && a.ol) alias.set(`ol:${a.ol}`, `wd:${a.wd}`);
      const k = keyOf(a);
      if (k) (byName.get(a.name) || byName.set(a.name, new Set()).get(a.name)).add(k);
    }
  const canon = (k) => alias.get(k) || k;
  for (const [name, keys] of byName) byName.set(name, new Set([...keys].map(canon)));
  const resolve = (a) => {
    const k = keyOf(a);
    if (k) return canon(k);
    const ks = byName.get(a.name);
    return ks?.size === 1 ? [...ks][0] : `name:${a.name}`;
  };
  for (const b of books)
    for (const a of b.authors || []) {
      const k = resolve(a);
      const p = people.get(k) || people.set(k, { key: k, names: new Map(), rows: new Map() }).get(k);
      p.names.set(a.name, (p.names.get(a.name) || 0) + 1);
      p.rows.set(b.id, b);
    }
  // The name a person goes by: the one most of their books use, the longer on a tie ("Robert A. Caro").
  const list = [...people.values()].map((p) => ({
    key: p.key,
    name: [...p.names].sort((x, y) => y[1] - x[1] || y[0].length - x[0].length)[0][0],
    rows: [...p.rows.values()],
  }));
  const taken = new Map();
  for (const p of list.sort((a, b) => b.rows.length - a.rows.length || a.key.localeCompare(b.key))) {
    const base = slugOf(p.name) || 'author';
    p.slug = taken.has(base) ? `${base}-${slugOf(p.key.split(':').pop())}` : base;
    taken.set(p.slug, p);
  }
  const slugByKey = new Map(list.map((p) => [p.key, p.slug]));
  return { people: list.sort((a, b) => a.slug.localeCompare(b.slug)), slugFor: (a) => slugByKey.get(resolve(a)) };
}

/** Picks first, then newest first, then by title (DESIGN-C §4.3). */
export const authorOrder = (a, b) => (b.pick ? 1 : 0) - (a.pick ? 1 : 0) || (b.year ?? -1e9) - (a.year ?? -1e9) || a.title.localeCompare(b.title, 'en');

/** The byline with each author linked to their page. */
export const linkedBy = (r, slugFor) =>
  andList((r.authors || []).map((a) => (slugFor(a) ? `<a href="/author/${esc(slugFor(a))}">${esc(a.name)}</a>` : esc(a.name))));

function row(r, slugFor, extra = '') {
  const by = [linkedBy(r, slugFor), r.year != null && r.year !== '' ? esc(r.year) : ''].filter(Boolean).join(', ');
  return `<li class="row">${coverHtml({ src: r.coverSrc, title: r.title, by: r.by, width: 56 })}<div><a class="row-t" href="${esc(r.path)}">${esc(r.title)}</a><p class="by">${by}</p>${gradeHtml(r)}${r.rank || ''}${extra}</div>${bookActs(r)}</li>`;
}

const opener = (h1, line, sub = '') =>
  `      <section class="sunk-band"><div class="w opener person">
        <div><h1 id="title">${esc(h1)}</h1>${sub}<p class="count-l">${esc(line)}</p></div>
      </div></section>`;

/** An author page's <main>. */
/** An author's page. `more`: the "More in <genre>" rail the host drew for a short page (R3-3), placed under the list. */
export function authorMain({ p, slugFor, page = 1, more = '' }) {
  const rows = [...p.rows].sort(authorOrder);
  const pages = Math.ceil(rows.length / PER_PAGE);
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  return `    <main id="main">
${opener(p.name, `${count(rows.length)} on Stoa`)}
      <div class="w sec">
        <div class="lst bare" id="list" data-view="list"><div>
          ${pages > 1 ? `<div class="lst-bar"><p class="count" role="status">${count(rows.length)}<span class="pg">, page ${page} of ${pages}</span></p></div>` : ''}
          <ul class="rows" role="list">${shown.map((r) => row(r, (a) => (slugFor(a) === p.slug ? null : slugFor(a)))).join('')}</ul>
          ${pager(`/author/${p.slug}`, page, pages)}
        </div></div>${more ? `\n        ${more}` : ''}
        ${COVER_CREDIT}
      </div>
    </main>
`;
}

const day = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
};
const clock = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(Math.floor(s % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
/** The source link at the verified time when there is one (YouTube takes &t=, others keep the page). */
export function citeHref(c) {
  if (c.at == null || c.platform !== 'youtube') return c.url;
  return `${c.url}${c.url.includes('?') ? '&' : '?'}t=${Math.floor(c.at)}`;
}

/** "Recommended on <show or source>, <date>", linked to the source. */
export function citation(c) {
  const where = sourceLabel(c) || 'the source'; // never the recommender's own name again (Juno, #655)
  const at = c.at != null && c.platform === 'youtube' ? `, at ${clock(c.at)}` : '';
  return `<p class="cite"><a href="${esc(citeHref(c))}">Recommended on ${esc(where)}${c.published ? `, ${esc(day(c.published))}` : ''}${esc(at)}<span aria-hidden="true">&nbsp;↗</span></a></p>`;
}

/**
 * Every recommender with their cited books: [{ slug, name, rows: [row + cites] }]. `books` are site rows;
 * `ev.byWork` the published evidence (evidence.mjs), each line with `type`, `who`, `whoSlug`, `whoWd`.
 */
export function recommendersOf(books, ev, kinds) {
  const by = new Map();
  for (const b of books)
    for (const l of ev?.byWork?.get(b.id) || []) {
      if (!kinds[l.type] || !l.who || !l.whoSlug || !l.url) continue;
      if (l.showId && PEOPLE_HOLD_SHOWS.has(l.showId)) continue; // a held show's guests get no page yet (people.mjs; Theo, Nov 23)
      // A person's own book never counts (DESIGN-C §4.4; catalog decisions, Nov 4).
      if ((b.authors || []).some((a) => (l.whoWd && a.wd === l.whoWd) || slugOf(a.name) === slugOf(l.who))) continue;
      const p = by.get(l.whoSlug) || by.set(l.whoSlug, { slug: l.whoSlug, name: l.who, rows: new Map() }).get(l.whoSlug);
      const r = p.rows.get(b.id) || p.rows.set(b.id, { ...b, cites: [] }).get(b.id);
      r.cites.push(l);
    }
  return [...by.values()]
    .map((p) => ({
      ...p,
      rows: [...p.rows.values()]
        .map((r) => ({ ...r, cites: r.cites.sort((x, y) => String(y.published).localeCompare(String(x.published))) }))
        .sort((a, b) => String(b.cites[0].published).localeCompare(String(a.cites[0].published)) || a.title.localeCompare(b.title, 'en')),
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

/** A recommender page's <main>. */
export function recommenderMain({ p, slugFor, page = 1 }) {
  const pages = Math.ceil(p.rows.length / PER_PAGE);
  const shown = p.rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  return `    <main id="main">
${opener(p.name, `Recommends ${count(p.rows.length)} on Stoa`)}
      <div class="w sec">
        <div class="lst bare" id="list" data-view="list"><div>
          <ul class="rows" role="list">${shown
            // The ranking slot is left out when it only repeats this person's recommendation (Juno, #175).
            .map((r) => row(r.rank?.includes(`Recommended by ${esc(p.name)}`) && !r.rank.includes(';') ? { ...r, rank: '' } : r, slugFor, r.cites.map(citation).join('')))
            .join('')}</ul>
          ${pager(`/by/${p.slug}`, page, pages)}
        </div></div>
        ${COVER_CREDIT}
      </div>
    </main>
`;
}
