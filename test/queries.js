// The recorded query set (PLAN.md §5, research/hour1/mason.md §6 and §9): what readers type, and what
// a good answer looks like. Each rule names books by what they are ("a work by Mary Beard"), not by a
// position in today's list, so the set still means something when the catalog grows. A rule whose book
// isn't in the catalog yet is "not applicable", never a pass.
//
// test/queries.test.mjs runs it on every build: at least 90% of the applicable queries must pass, and
// the ones that must never fail (fiction and junk stay out) must all pass.
// sprint/tools/mason-queries-report.mjs prints the same results as a table for the log.

const has = (s, re) => re.test(String(s || ''));
const by = (re) => (b) => has(b.authors, re);
const titled = (re) => (b) => has(b.title, re) || has(b.subtitle, re);
const about = (re) => (b) => has([b.title, b.subtitle, b.why, ...(b.tags || []), ...(b.labels || [])].join(' '), re);
const inSubject = (...ids) => (b) => b.subjects.some((s) => ids.includes(s));

/** Rules: each gets the ranked results and the whole catalog; returns true, false or null (n/a). */
const first = (pred) => (r, all) => (all.some(pred) ? Boolean(r[0] && pred(r[0])) : null);
const inTop = (n, pred) => (r, all) => (all.some(pred) ? r.slice(0, n).some(pred) : null);
const allTop = (n, pred) => (r, all) => (all.some(pred) ? r.length > 0 && r.slice(0, n).every(pred) : null);
const nothing = () => (r) => r.length === 0;
const noneOf = (pred) => (r) => !r.some(pred);
const atLeast = (n, pred) => (r, all) => (all.filter(pred).length >= n ? r.filter(pred).length >= n : null);
const both = (a, b) => (r, all) => {
  const x = a(r, all);
  const y = b(r, all);
  return x === null || y === null ? (x ?? y) : x && y;
};

// A fiction leak is a book filed under a fiction-like subject (the why lines may say "novel idea").
const fictionShelf = (b) => (b.labels || []).some((l) => /fiction|novel|fantasy|thriller|romance|poetry/i.test(l));

export const QUERIES = [
  { q: 'spqr', intent: 'exact title', rule: first(titled(/^spqr/i)) },
  { q: 'mary beard', intent: 'author', rule: allTop(3, by(/mary beard/i)) },
  { q: 'beard', intent: 'surname', rule: inTop(3, by(/mary beard/i)) },
  { q: 'meditatons', intent: 'typo', rule: first(titled(/^meditations$/i)) },
  { q: 'marcus aurelius', intent: 'author of a classic', rule: first(titled(/^meditations$/i)) },
  { q: 'isbn', intent: 'ISBN of any edition lands on its work', isbn: true },
  { q: 'roman empire', intent: 'topic', rule: both(inTop(5, about(/\brom(e|an)/i)), noneOf(fictionShelf)) },
  { q: 'rome', intent: 'word form', rule: inTop(10, titled(/\broman\b|rubicon/i)) },
  { q: 'stoicism', intent: 'subject by another name', rule: atLeast(6, inSubject('stoics')) },
  { q: 'war', intent: 'short broad word', rule: inTop(3, about(/\bwars?\b/i)) },
  { q: 'ai', intent: 'two-letter acronym', rule: noneOf(titled(/\bair\b/i)) },
  { q: 'artificial intelligence', intent: 'topic', rule: inTop(5, about(/artificial intelligence|\bai\b/i)) },
  { q: 'how the brain works', intent: 'describe, not title', rule: (r, all) => (all.some(about(/\bbrain|neuro/i)) ? inTop(5, about(/\bbrain|neuro|mind/i))(r, all) : r.length === 0) },
  { q: 'books about money', intent: 'natural language', rule: inTop(5, (b) => inSubject('economics')(b) || about(/money/i)(b)) },
  { q: 'new history books', intent: 'recency words', rule: (r, all) => (all.some(inSubject('history')) ? r.length > 0 && r.slice(0, 5).every(inSubject('history')) : null) },
  { q: '2015', intent: 'year', rule: (r, all) => (all.some((b) => b.year === '2015') ? r.length > 0 && r.slice(0, 5).every((b) => b.year === '2015') : null) },
  { q: 'feynman', intent: 'author named in the title', rule: first(titled(/feynman/i)) },
  { q: 'the power broker', intent: 'leading "the"', rule: first(titled(/^the power broker/i)) },
  { q: 'power broker caro', intent: 'title plus author', rule: first(titled(/^the power broker/i)) },
  { q: 'guns of', intent: 'partial title', rule: first(titled(/^the guns of august/i)) },
  { q: 'dune', intent: 'fiction title', rule: nothing(), must: true },
  { q: 'harry potter', intent: 'fiction', rule: nothing(), must: true },
  { q: 'recipes', intent: 'cooking is out (POLICY §3)', rule: nothing(), must: true },
  { q: 'xq', intent: 'junk', rule: nothing(), must: true },
  { q: 'cafe', intent: 'accents', same: 'café' },
  { q: 'kahneman', intent: 'author with one famous book', rule: first(by(/kahneman/i)) },
  { q: 'cold war spy', intent: 'multi-word topic', rule: inTop(5, about(/cold war|spy|espionage/i)) },
  { q: 'biography of lincoln', intent: 'kind plus person', rule: inTop(3, about(/lincoln/i)) },
  { q: 'climate', intent: 'science and policy topic', rule: inTop(5, about(/climate/i)) },
  { q: 'caro', intent: 'short surname', rule: inTop(3, by(/caro\b/i)) },
  { q: 'summary of the power broker', intent: 'summary products stay out (POLICY §3b)', rule: noneOf(titled(/summary|joosr|guide to/i)), must: true },
  { q: 'audiobook', intent: 'formats are never subjects', rule: noneOf((b) => (b.labels || []).some((l) => /audio|kindle/i.test(l))), must: true },
  { q: 'stoic', intent: 'adjective of a subject', rule: atLeast(3, inSubject('stoics')) },
  { q: 'hawks', intent: 'plural of a title word', rule: inTop(3, titled(/\bhawk\b/i)) },
  { q: 'darwin', intent: 'person as subject or author', rule: inTop(5, about(/darwin/i)) },
];

/**
 * Runs every query. rank(query) → ranked books; books is the whole catalog.
 * Returns [{ q, intent, result: true | false | null, top }].
 */
export function runQueries(rank, books) {
  return QUERIES.map((x) => {
    let result;
    if (x.isbn) {
      const b = books.find((y) => (y.isbn || []).length);
      result = b ? rank(b.isbn[0])[0]?.id === b.id : null;
    } else if (x.same) {
      result = JSON.stringify(rank(x.q).map((b) => b.id)) === JSON.stringify(rank(x.same).map((b) => b.id));
    } else result = x.rule(rank(x.q), books);
    return { ...x, result, top: rank(x.isbn ? books.find((y) => (y.isbn || []).length)?.isbn[0] || '' : x.q).slice(0, 3).map((b) => b.title) };
  });
}
