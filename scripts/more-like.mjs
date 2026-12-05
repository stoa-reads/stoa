// "More like this": a book page's nearest
// shelf books from Rhea's more-like.json, best first, each with the one reason the engine stored. The export decides
// who the neighbours are and in what order; the site only drops what it can't show (not on a shelf, no verified cover,
// a book already on the page, a second book by one author) and hides the block when fewer than MIN are left.
// The why line is written here from real data only: a person's name from the register, an author from the catalog,
// a genre or sub-genre label from genres.json. A reason it can't name shows no line; nothing is ever guessed.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorKey } from './similar.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const MORE_LIKE_SHOW = 6;
export const MORE_LIKE_MIN = 3;
const MAX_WHY = 110;

/** data/more-like.json, or null when there is none yet (the book page then keeps its older lists). */
export function readMoreLike(path = join(root, 'data/more-like.json')) {
  if (!existsSync(path)) return null;
  const ml = JSON.parse(readFileSync(path, 'utf8'));
  if (!ml || typeof ml.books !== 'object') throw new Error('data/more-like.json: no "books" map');
  return ml;
}

/** Labels for genre ids and "genre/sub" ids, from genres.json's { genres: [{ id, label, subs: [[id, label]] }] }. */
export function genreLabels(cfg) {
  const genres = new Map();
  const subs = new Map();
  for (const g of cfg?.genres || []) {
    if (g.label) genres.set(g.id, g.label);
    for (const [sid, label] of g.subs || []) subs.set(`${g.id}/${sid}`, label);
  }
  return { genre: (id) => genres.get(id) || '', sub: (id) => subs.get(id) || '' };
}

/** The first author of a byline, as written: "Mary Beard" from "Mary Beard and …". */
const firstAuthor = (by) => String(by || '').split(/\s*(?:,|;|&|\band\b)\s*/)[0].trim();

/**
 * The why line for one stored reason, or '' when the page can't name it from its own data or no form fits.
 * `row` is the neighbour's book row ({ by }); `names(personId)` a recommender's name; `surnames` the register's filed
 * surnames (name -> surname); `labels` from genreLabels; `fits(line)` whether a line fits where it shows (a tile is
 * 3 lines at 117 px). Forms, longest first: the full name, then the filed surname; a label that doesn't fit, none.
 */
export function whyLine([, , kind, params], row, { names = () => '', surnames = new Map(), labels, fits = (l) => l.length <= MAX_WHY } = {}) {
  let forms = [];
  if (kind === 'shared_recommender') {
    const n = params?.person ? names(params.person) : '';
    if (n) forms = [`Also recommended by ${n}`, surnames.get(n) ? `Also recommended by ${surnames.get(n)}` : ''];
  } else if (kind === 'same_author') {
    const a = firstAuthor(row?.by);
    if (a) forms = [`Also by ${a}`];
  } else if (kind === 'same_sub') {
    // A sub-genre label that reads on its own ("American history", "Slavery and race"); a one-word one ("World",
    // "Ancient") is a fragment off its page, so the genre's label takes its place (Juno on #736).
    const sub = params?.sub && labels ? labels.sub(params.sub) : '';
    const l = /\s/.test(sub) ? sub : params?.sub && labels ? labels.genre(String(params.sub).split('/')[0]) : '';
    if (l) forms = [`Also in ${l}`];
  } else if (kind === 'same_genre') {
    const l = params?.genre && labels ? labels.genre(params.genre) : '';
    if (l) forms = [`Also in ${l}`];
  }
  return forms.find((f) => f && f.length <= MAX_WHY && fits(f)) || '';
}

/**
 * The neighbours to show for book `id`: rows from `work(id)` (null for a book that can't show), each with `why`.
 * `by` is the page book's byline, `exclude` the ids already on the page. A book by the page's own author may show once
 * (its "Also by" line says why); any other author at most once. Returns [] when fewer than MORE_LIKE_MIN survive.
 */
export function moreLikeRows(id, ml, work, { by = '', exclude = [], names, surnames, labels, fits, show = MORE_LIKE_SHOW, min = MORE_LIKE_MIN } = {}) {
  const list = ml?.books?.[id];
  if (!Array.isArray(list)) return [];
  const own = authorKey(by);
  let ownShown = false;
  const authors = new Set();
  const out = [];
  for (const entry of list) {
    if (out.length >= show) break;
    const [nid] = entry;
    if (nid === id || exclude.includes(nid) || out.some((r) => r.id === nid)) continue;
    const r = work(nid);
    if (!r) continue;
    const a = authorKey(r.by);
    if (a && a === own) {
      if (ownShown) continue;
      ownShown = true;
    } else if (a) {
      if (authors.has(a)) continue;
      authors.add(a);
    }
    out.push({ ...r, why: whyLine(entry, r, { names, surnames, labels, fits }) });
  }
  return out.length >= min ? out : [];
}
