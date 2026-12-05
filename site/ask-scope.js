// D-N4 (N-010): Stoa's site is nonfiction only, but Ask is answered by the app, whose pick list still
// holds the fiction topics. So the site keeps only what it has pages for: picks and topic chips that
// are in its own /scope.json (ids only, built from books.json). If none are left, the answer becomes "nothing fits" with the topics.
// The app itself is unchanged (a global filter there is Phase 2).

// Used only when /scope.json can't be read: the topics the site stopped building (FICTION_TOPICS in
// scripts/books.mjs; a test keeps the two the same).
export const RETIRED = ['novels', 'short', 'mysteries', 'imagined'];

/** What the site has pages for, from /scope.json (or books.json, same shape): { topics: Set, books: Set } (or null). */
export function scopeFrom(json) {
  if (!json || !Array.isArray(json.topics)) return null;
  return {
    topics: new Set(json.topics.map((t) => t.id)),
    books: new Set(json.topics.flatMap((t) => (t.books || []).map((b) => b.id))),
  };
}

/** The answer with only what's on the site. Pure, so tests can run it. */
export function inScope(data, scope) {
  const topicOk = (id) => (scope ? scope.topics.has(id) : !RETIRED.includes(id));
  const bookOk = (b) => topicOk(b?.topic?.id) && (!scope || scope.books.has(b.id));
  const picks = (data.picks || []).filter(bookOk);
  const topics = (data.topics || []).filter((t) => topicOk(t?.id));
  const dropped = (data.picks || []).length - picks.length;
  // Every pick was outside the site: say so plainly rather than keep a note written about them.
  if (dropped && !picks.length) return { picks: [], topics, note: 'Nothing on our list fits that yet.' };
  // Some were dropped: the app's note may name one of them, so it goes too (Sage on #62).
  if (dropped) {
    const { note, ...rest } = data;
    return { ...rest, picks, topics };
  }
  return { ...data, picks, topics };
}

let cached;
/** Loads the scope once per page from /scope.json (ids only; scripts/index.mjs); null if it can't be read (then RETIRED is used). */
export function loadScope() {
  cached ??= fetch('/scope.json')
    .then((r) => (r.ok ? r.json() : null))
    .then(scopeFrom)
    .catch(() => null);
  return cached;
}
