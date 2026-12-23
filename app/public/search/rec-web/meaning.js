// Meaning-level candidates (A5, Algorithm v2): the books whose embedding is nearest a request's, as an extra
// candidate source beside the word sources. Pure: the caller embeds the query (Workers AI on the stoa Worker,
// `@cf/baai/bge-small-en-v1.5`, CLS pooling, normalized, with QUERY_PREFIX) and loads the book vectors built
// by the same model. No network, no clock. Every row it returns is a real catalog row; it never adds a book.
//
// Measured offline (algo-v2/a5/RESULTS.md v2, Theo's grades, 150 requests): nDCG@5 0.589 against 0.406 for
// words only, with "books like X" unchanged at 0.71. Meaning rows use the existing 'like' fit (0.4) with
// detail 'meaning', exactly as evaluated, so the objective and its weights are unchanged.

export const MEANING = Object.freeze({
  version: 'meaning-0.3',
  model: '@cf/baai/bge-small-en-v1.5',
  dim: 384,
  k: 40, // nearest rows added per request
  kind: 'like',
  detail: 'meaning',
  scoreFloor: 0.5, // the farthest of the k rows scores 0.5, the nearest 1
  // The search box's fill (meaning-0.3; the owner's "Ship it" 21:44 UTC Nov 14 on sprint-6/meaning-search/RESULTS-rhea.md):
  // only a list of fewer than fillUnder books that names none, only shelf books, at fillFloor or closer, and sharing
  // a topic with a book the words found (or, when the words found none, at fillAlone or closer). At most fillMax.
  fillUnder: 5,
  fillFloor: 0.65,
  fillAlone: 0.72,
  fillMax: 5,
});

/** BGE's instruction for short queries against passages; book rows are embedded without it. */
export const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

/**
 * The text a book row is embedded from, exactly as evaluated: title, subtitle, tags, subject labels, why line and
 * description, each present one joined by ". ". `book` is a decoded search-index row; `label` maps a subject id to
 * its label; `description` is the catalog description (data/catalog/descriptions.jsonl) or empty.
 */
export const bookText = (book = {}, label = (s) => s, description = '') =>
  [book.title, book.subtitle, (book.tags || []).join(', '), (book.subjects || []).map(label).join(', '), book.why, description]
    .filter(Boolean)
    .join('. ');

/**
 * Does the request already name its books? A "books like X" seed, or an author with no other words or
 * subject: meaning rows only dilute those (the v1 regression, "like" 0.71 → 0.575), so they are skipped
 * unless the word sources found nothing.
 */
export const namesItsBooks = (intent = {}) =>
  Boolean((intent.like || []).length || ((intent.authors || []).length && !intent.text && !(intent.subjects || []).length));

/** The k rows nearest a normalized query vector `q`, best first: [[row, cosine]]. V is rows × dim, normalized. */
export function nearest(V, dim, q, k = MEANING.k) {
  if (!V || !q || q.length !== dim) return [];
  const n = Math.floor(V.length / dim);
  const top = [];
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let d = 0; d < dim; d++) s += V[i * dim + d] * q[d];
    if (top.length < k) { top.push([i, s]); if (top.length === k) top.sort((a, b) => b[1] - a[1]); }
    else if (s > top[k - 1][1]) { top[k - 1] = [i, s]; for (let j = k - 1; j > 0 && top[j][1] > top[j - 1][1]; j--) [top[j], top[j - 1]] = [top[j - 1], top[j]]; }
  }
  return top.length < k ? top.sort((a, b) => b[1] - a[1] || a[0] - b[0]) : top;
}

/**
 * Add meaning rows to a candidate list ({ i, sources }[] from candidates()), in place and returned.
 * `rows` maps a vector row to a candidate row id (the search index row); a row the index lacks is skipped.
 * A row already found gains a source; a new row is appended after the word sources' rows.
 */
export function withMeaning(cands, near, { intent = {}, rowOf = (i) => i } = {}) {
  if (!near.length || (namesItsBooks(intent) && cands.length)) return cands;
  const hi = near[0][1], lo = near[near.length - 1][1];
  const have = new Map(cands.map((c) => [c.i, c]));
  for (const [v, s] of near) {
    const i = rowOf(v);
    if (i == null) continue;
    const score = Math.round((MEANING.scoreFloor + (1 - MEANING.scoreFloor) * (s - lo) / Math.max(hi - lo, 1e-6)) * 1000) / 1000;
    const src = { kind: MEANING.kind, detail: MEANING.detail, score };
    const c = have.get(i);
    if (c) { if (!c.sources.some((x) => x.detail === MEANING.detail)) c.sources.push(src); }
    else { const n = { i, sources: [src] }; cands.push(n); have.set(i, n); }
  }
  return cands;
}

/**
 * The search box's fill: rows close in meaning shown after a short word list, never inside it (mixing them in lost
 * 0.08 nDCG@5 on search-52 against engine 38; filling gained 0.006). Pure. `found` is the word list's rows (in
 * order) and `named` whether any of them is named outright (a title or author as typed); `near` is nearest()'s
 * [[row, cosine]]; `onShelf(row)` says a row is a shelf book; `topicsOf(row)` its topic words. Returns the rows to
 * add, best first, none already found.
 */
export function fillShort(found = [], near = [], { named = false, onShelf = () => false, topicsOf = () => [] } = {}) {
  if (named || found.length >= MEANING.fillUnder || !near.length) return [];
  const have = new Set(found);
  const topics = new Set(found.flatMap((i) => topicsOf(i)));
  const shares = (i) => topicsOf(i).some((t) => topics.has(t));
  const room = Math.min(MEANING.fillMax, MEANING.fillUnder - found.length);
  const out = [];
  for (const [i, c] of near) {
    if (out.length >= room) break;
    if (have.has(i) || !onShelf(i)) continue;
    if (found.length ? c >= MEANING.fillFloor && shares(i) : c >= MEANING.fillAlone) out.push(i);
  }
  return out;
}
