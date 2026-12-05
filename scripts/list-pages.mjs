// List pages from Discover (SPEC-LIST-PAGES, sprint 5): a person's list at /list/<person> and "If you liked" at
// /like/<book>. The data is Theo's people's lists (data/lists/people.tsv, one row per pick in the source's own order)
// and Rhea's like lists (data/like.json, like-1 with Theo's display names: { books: { seed: [[id, score, reason]] } }).
// This file only shapes rows.json pages; shared/collections/collections.mjs draws them for both sites. Nothing here
// is composed: every reason is the stored one, every count is counted, and every group links to its source.
import { existsSync, readFileSync } from 'node:fs';
import { check, count } from '../shared/collections/collections.mjs';

// Who gets a page (§1.4): at least MIN sourced picks, at least MIN of them with a page on Stoa, and at least half.
export const PERSON_MIN = 5;
// A like page shows up to `show` picks and exists with `min` or more (like.json says; these are the spec's).
export const LIKE_SHOW = 6;
export const LIKE_MIN = 3;
// "More in {genre}" under a short list (§2.3): enough that the page holds at least 9 books.
export const MORE_MIN_PAGE = 9;

/** data/lists/people.tsv as rows, or [] without the file. */
export function readPeople(path) {
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  const [head, ...rest] = lines;
  const cols = head.split('\t');
  return rest.map((l, n) => {
    const v = l.split('\t');
    const r = Object.fromEntries(cols.map((c, i) => [c, (v[i] ?? '').trim()]));
    if (!r.person || !r.name || !r.source_url || !/^\d{4}-\d{2}-\d{2}$/.test(r.source_date) || !r.title) throw new Error(`people.tsv line ${n + 2}: incomplete row`);
    if (!['own', 'reported'].includes(r.tier)) throw new Error(`people.tsv line ${n + 2}: tier must be own or reported`);
    return { ...r, position: Number(r.position) };
  });
}

/** data/lists/held.tsv: the people held back until their sources are verified (§6), as a Set of slugs. */
export function readHeld(path) {
  if (!existsSync(path)) return new Set();
  const lines = readFileSync(path, 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).slice(1);
  return new Set(lines.map((l) => l.split('\t')[0].trim()).filter(Boolean));
}

/** data/like.json, or null without it. */
export function readLike(path) {
  if (!existsSync(path)) return null;
  const like = JSON.parse(readFileSync(path, 'utf8'));
  if (!like || typeof like.books !== 'object') throw new Error('data/like.json: no "books" map');
  return like;
}

const host = (url) => new URL(url).hostname.replace(/^www\./, '');
// The publication a report names in its title, "… (Kirkus Reviews)", else its host.
const reporter = (g) => g.source_title.match(/\(([^()]+)\)\s*$/)?.[1] || host(g.source_url);
const yearOf = (iso) => iso.slice(0, 4);

/**
 * The people with a page, each as a rows.json page. `rowOf(id)` is a book's row (null: no page on Stoa); `json(r,
 * extra)` turns a row into a rows.json row; `held` people get no page. Pronouns aren't in the data, so no line uses one (§5).
 */
export function personPages(picks, { rowOf, json, held = new Set() }) {
  const by = new Map();
  for (const p of picks) if (!held.has(p.person)) (by.get(p.person) || by.set(p.person, []).get(p.person)).push(p);
  const pages = [];
  for (const [slug, list] of by) {
    // Groups by source, newest first; within a group, the source's own order.
    const sources = new Map();
    for (const p of list) (sources.get(p.source_url) || sources.set(p.source_url, []).get(p.source_url)).push(p);
    const groups = [...sources.values()]
      .map((ps) => ps.sort((a, b) => a.position - b.position))
      .sort((a, b) => b[0].source_date.localeCompare(a[0].source_date) || a[0].source_url.localeCompare(b[0].source_url));
    // A book on more than one list sits in the newest group, with "Also on the {year} list" (§1.2).
    const key = (p) => p.book_id || `${p.title.toLowerCase()}|${p.author_as_on_page.toLowerCase()}`;
    const first = new Map();
    const also = new Map();
    for (const g of groups)
      for (const p of g) {
        const k = key(p);
        if (!first.has(k)) first.set(k, p);
        else if (first.get(k).source_url !== p.source_url) (also.get(k) || also.set(k, new Set()).get(k)).add(yearOf(p.source_date));
      }
    const books = [...first.values()];
    const onStoa = books.filter((p) => p.book_id && rowOf(p.book_id));
    if (books.length < PERSON_MIN || onStoa.length < PERSON_MIN || onStoa.length * 2 < books.length) continue;
    const rowsOf = (g) =>
      g
        .filter((p) => first.get(key(p)) === p)
        .map((p) => {
          const r = p.book_id ? rowOf(p.book_id) : null;
          const years = [...(also.get(key(p)) || [])].filter((y) => y !== yearOf(p.source_date)).sort().reverse();
          const why = years.length ? `Also on the ${years.join(' and ')} list` : null;
          return r ? json(r, { why }) : { plain: true, title: p.title, by: p.author_as_on_page || null, why };
        });
    const shaped = groups
      .map((g) => ({
        title: g[0].source_title || null, // no title on the page: the heading is its site, the link its date
        url: g[0].source_url,
        date: g[0].source_date,
        where: g[0].tier === 'reported' ? reporter(g[0]) : host(g[0].source_url),
        reported: g[0].tier === 'reported',
        rows: rowsOf(g),
      }))
      .filter((g) => g.rows.length);
    const years = [...new Set(groups.map((g) => yearOf(g[0].source_date)))].sort();
    const hosts = [...new Set(groups.filter((g) => g[0].tier === 'own').map((g) => host(g[0].source_url)))];
    const lists = `${groups.length} ${groups.length === 1 ? 'list' : 'lists'}`;
    const span = years.length > 1 ? `${years[0]} to ${years.at(-1)}` : years[0];
    pages.push({
      v: 1,
      kind: 'person',
      slug,
      name: list[0].name,
      kicker: 'Recommended by',
      // One list reads "44 books on the list": the list's own rows, not the person's counted picks on Stoa, so it can't
      // read as a conflict with the person page's "27 books" (Juno, Nov 28). No pronoun: Stoa doesn't hold one.
      facts: groups.length === 1
        ? `${count(books.length)} on the list${hosts.length === 1 && groups[0][0].tier === 'own' ? `, ${hosts[0]}` : ''}, ${span}`
        : `${count(books.length)} from ${lists}${hosts.length === 1 && groups.every((g) => g[0].tier === 'own') ? ` on ${hosts[0]}` : ''}, ${span}`,
      how: 'Every list links to the page it comes from. Fiction is left out.',
      n: books.length,
      groups: shaped,
      others: [],
    });
  }
  // More people: every other person with a page, by size, each with three covers.
  const cardOf = (p) => ({ slug: p.slug, name: p.name, n: p.n, covers: p.groups.flatMap((g) => g.rows).filter((r) => !r.plain && r.cover).slice(0, 3) });
  const cards = pages.map(cardOf).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  for (const p of pages) {
    p.others = cards.filter((c) => c.slug !== p.slug);
    check(p);
  }
  return { pages, cards };
}

/**
 * Every like page: one per shelf book (`seeds`), from `like.books`. A book with LIKE_MIN or more picks has a list;
 * one with fewer keeps its page in the honest state (§2.3) but is never linked. `moreOf(id, taken)` gives the book's
 * genre ({ label, href, rows }) without the ids in `taken`, or null.
 */
/**
 * A book's like list (§2.2): up to `show` picks in the list's order, each { row, reason }, skipping the book itself, a
 * repeat, a pick with no stored reason and a book with no page. Fewer than `min` left: none. The like page and the
 * book page's rail (§2.4) both draw these, so they always show the same books.
 */
export function likePicks(like, id, rowOf) {
  const show = like?.show ?? LIKE_SHOW;
  const min = like?.min ?? LIKE_MIN;
  const out = [];
  for (const [nid, , reason] of like?.books?.[id] || []) {
    if (out.length >= show) break;
    if (nid === id || out.some((p) => p.row.id === nid) || !reason) continue;
    const row = rowOf(nid);
    if (row) out.push({ row, reason });
  }
  return out.length >= min ? out : [];
}

export function likePages(like, seeds, { rowOf, json, moreOf }) {
  const show = like?.show ?? LIKE_SHOW;
  const pages = [];
  for (const id of seeds) {
    const seed = rowOf(id);
    if (!seed) continue;
    const picks = likePicks(like, id, rowOf).map(({ row, reason }) => json(row, { why: reason }));
    const listed = picks.length > 0;
    const want = Math.max(0, MORE_MIN_PAGE - picks.length);
    const more = picks.length < show ? moreOf(id, new Set([id, ...picks.map((r) => r.id)]), want) : null;
    const page = check({ v: 1, kind: 'like', seed: json(seed, {}), rows: picks, more: more && more.rows.length ? more : null });
    pages.push({ id, listed, page });
  }
  return pages;
}
