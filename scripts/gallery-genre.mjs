// Genre and sub-genre pages (SPEC-GENRES-SWITCH §3, Genres v2: data/catalog/genres.json and genre-map.tsv).
// A genre lives at /subject/<genre>, a sub-genre at /subject/<genre>/<sub>, on the subject page's own template
// (scripts/gallery-subject.mjs). This file only decides which pages there are and what each one lists; the rows
// and the HTML come from scripts/books.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { SUBJECTS_V2 } from '../shared/discover/subjects.mjs';
import { GENRES } from '../shared/discover/genres.mjs';

/** A genre or sub-genre with fewer books than this has no page and is linked nowhere (§3.1, §7). */
export const MIN_BOOKS = 5;
/** With fewer books than this in all, a page has no filter row and no paging (§3.1). */
export const FEW_AT = 12;

/** genre-map.tsv as id → { genre, sub }. Empty when the file is missing. */
export function readGenreMap(url = new URL('../data/catalog/genre-map.tsv', import.meta.url)) {
  const out = new Map();
  if (!existsSync(url)) return out;
  for (const line of readFileSync(url, 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#') || line.startsWith('id\t')) continue;
    const [id, genre, sub] = line.split('\t');
    if (id && genre) out.set(id.trim(), { genre: genre.trim(), sub: (sub || '').trim() });
  }
  return out;
}

/** A genre's address from its id (shared/discover/genres.mjs: Business and AI keep their old addresses, Atlas). */
export const genreSlug = (id) => GENRES.find((g) => g.id === id)?.slug || id;
/** A genre's tile name ("Startups"), or its full name for a genre shared/discover/genres.mjs doesn't carry. */
const shortOf = (g) => GENRES.find((x) => x.id === g.id)?.short || g.label;

/** The subject addresses that are live today: a genre at one of these keeps its page until it is upgraded in place. */
export const KEPT = new Set(SUBJECTS_V2.map((s) => s.slug || s.id));

/**
 * The pages to build. `genres` is genres.json's list in Discover order, `map` id → { genre, sub }, `rows` every
 * listable book's row. Returns one entry a page, genre before its sub-genres:
 * { slug, label, rows, genre, sub?, parent?, subs, others, own }.
 * `own` is false for a genre whose address is an old subject's page today (`kept`): its sub-genre pages are built,
 * the genre's own page is not, and the links to it carry no count, since the old page counts its own books.
 */
export function genrePlan(genres, map, rows, { kept = KEPT, min = MIN_BOOKS, more = {} } = {}) {
  const by = new Map(genres.map((g) => [g.id, []]));
  for (const r of rows) by.get(map.get(r.id)?.genre)?.push(r);
  // "More in <genre>" (§3.1): the engine's list, in its order, after the picks. A book is never in both.
  for (const g of genres) {
    const have = new Set(by.get(g.id).map((r) => r.id));
    for (const r of more[g.id] || []) if (!have.has(r.id) && map.get(r.id)?.genre === g.id) by.get(g.id).push({ ...r, more: true });
  }
  const live = genres.filter((g) => by.get(g.id).length >= min || kept.has(genreSlug(g.id)));
  const out = [];
  for (const g of genres) {
    const all = by.get(g.id);
    if (all.length < min) continue;
    const own = !kept.has(genreSlug(g.id));
    const href = `/subject/${genreSlug(g.id)}`;
    const subs = g.subs.map(([id, label]) => ({ id, label, rows: all.filter((r) => map.get(r.id).sub === id) })).filter((s) => s.rows.length >= min);
    const line = (current) =>
      subs.length
        ? [{ label: 'All', href, n: own ? all.length : null, current: current === '' }, ...subs.map((s) => ({ label: s.label, href: `${href}/${s.id}`, n: s.rows.length, current: current === s.id }))]
        : [];
    // Other genres and the "in <genre>" line link by the tile name (R3-2, Juno); the page's own h1 keeps the full one.
    const others = live.filter((o) => o.id !== g.id).map((o) => ({ label: shortOf(o), href: `/subject/${genreSlug(o.id)}` }));
    if (own) out.push({ slug: genreSlug(g.id), label: g.label, rows: all, genre: g.id, subs: line(''), others, own });
    for (const s of subs) out.push({ slug: `${genreSlug(g.id)}/${s.id}`, label: s.label, rows: s.rows, genre: g.id, sub: s.id, parent: { label: g.label, short: shortOf(g), href }, subs: line(s.id), others, own });
  }
  return out;
}
