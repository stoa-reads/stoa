// Gallery Collection and Prize pages (DESIGN-C §4.2, §4.5; WS-19, Iris). Built only with STOA_GALLERY=1.
//
// Collections live at /collection/<slug>. Hand picks (Picks, Start here, The Stoics) are ordered rows with
// their why lines, in our order, with no refine bar. Rule collections (Long reads, Prizes) use the Subject
// listing (gallery-subject.mjs subjectMain) under their own path. Books without a verified cover are left
// out of every collection, and each count counts only what is shown.
//
// Prize pages live at /prize/<slug>, one per prize as the catalog's recognition rows name it ("NBCC Award,
// Biography" and "NBCC Award, Autobiography" are separate). Books are grouped by year, newest first, with
// the status as text and the official list linked per year (each row's own url). A prize page is a
// reference page, so a book without a cover shows the sunk block there, as in search.

// The pages themselves are drawn by shared/collections/collections.mjs (queue #6), from the rows.json each one
// carries, so the app draws them the same way.
import { esc, count, PER_PAGE, collectionPath, STATUS, familyOf } from '../shared/collections/collections.mjs';

export { count, PER_PAGE, collectionPath, STATUS, familyOf };

/** The collections, in menu and Home order. `kind` is hand (our order) or rule (the listing). */
export const COLLECTIONS = [
  { id: 'picks', label: 'Picks', kind: 'hand', reason: 'Hand-picked, each with a reason to read it.' },
  { id: 'long-reads', label: 'Long reads', kind: 'rule', reason: 'Big books that repay the time.' },
  { id: 'start-here', label: 'Start here', kind: 'hand', reason: 'One book to begin each subject.' },
  { id: 'the-stoics', label: 'The Stoics', kind: 'hand', reason: 'The Stoics, and the best books about them.' },
  { id: 'modern-stoic-path', label: 'A modern Stoic path', kind: 'path', reason: 'Read the Stoics, then the books that put them to work: deciding, attention, leading and craft.' },
  { id: 'prizes', label: 'Prizes', kind: 'rule', reason: 'Books that won or were shortlisted for a major prize.' },
];


/** A prize's slug: its name, lower case, letters and digits joined by hyphens. */
export const prizeSlug = (name) =>
  String(name)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
export const prizePath = (name) => `/prize/${prizeSlug(name)}`;

/** The status as text: never a medal icon or a gold badge (DESIGN-C §4.5). */
/** Won or shortlisted: what puts a book in the Prizes collection. A longlist doesn't count. */
export const SHORTLISTED = new Set(['winner', 'finalist', 'shortlist']);

/** The Prize menu on /collection/prizes: every prize with its count, each linked to its page. */
export function prizeMenu(prizes) {
  if (!prizes.length) return '';
  return `
        <section class="sec prize-menu" aria-labelledby="prize-menu-title"><div class="sec-h"><h2 id="prize-menu-title">By prize</h2></div><ul class="subj subj-n" role="list">${prizes
          .map((p) => `<li><a href="${esc(prizePath(p.name))}">${esc(p.name).replace(/\//g, '/<wbr>')}<span>${count(p.n)}</span></a></li>`)
          .join('')}</ul></section>`;
}

/**
 * Every prize the catalog names, with its books: [{ name, n, years: [{ year, url, rows }] }], prizes by
 * name, years newest first, rows winners first, then by title. `works` are site rows each carrying their
 * recognition (prize, year, status, url).
 */
export function prizesOf(works) {
  const by = new Map();
  for (const w of works)
    for (const r of w.recognition || []) {
      if (!STATUS[r.status] || !r.url) continue;
      const p = by.get(r.prize) || by.set(r.prize, { name: r.prize, ids: new Set(), years: new Map() }).get(r.prize);
      const y = p.years.get(r.year) || p.years.set(r.year, { year: r.year, urls: new Set(), rows: [] }).get(r.year);
      if (y.rows.some((x) => x.id === w.id)) continue;
      y.urls.add(r.url);
      y.rows.push({ ...w, status: r.status });
      p.ids.add(w.id);
    }
  const rank = { winner: 0, finalist: 1, shortlist: 1, longlist: 2 };
  return [...by.values()]
    .map((p) => ({
      name: p.name,
      slug: prizeSlug(p.name),
      n: p.ids.size,
      years: [...p.years.values()]
        .sort((a, b) => b.year - a.year)
        .map((y) => ({ year: y.year, url: [...y.urls][0], rows: y.rows.sort((a, b) => rank[a.status] - rank[b.status] || a.title.localeCompare(b.title, 'en')) })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

