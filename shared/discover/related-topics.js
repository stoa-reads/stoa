// Related topics in search results (SPEC-SEARCH-BAR §5 and §13; Rhea's RELATED-TOPICS-HANDOFF.md, Nov 12). Pure: no
// page, no model, no member data. `related` is /related-topics.json: `subs`, each sub-genre's table neighbours
// ("genre/sub" keys, most picks first), and `pages`, the sub-genre pages that exist ({ href, label, parent, n }).

/** A result's sub-genre key, "genre/sub", or '' for a book filed under none. */
export const subKey = (b) => (b?.genre && b?.sub ? `${b.genre}/${b.sub}` : '');

/**
 * Up to `max` sub-genres to offer after these results, or [] when fewer than two are left (never one lonely link).
 * The lead is the top result's sub-genre unless the query named one. Its table neighbours come first, in table order,
 * then the sub-genres of the first 20 results, most frequent first. Only sub-genres with a page are offered.
 */
export function relatedTopics(results, related, lead = subKey(results[0]), max = 3) {
  const page = (s) => Boolean(related?.pages?.[s]);
  const out = (related?.subs?.[lead] || []).filter(page);
  const freq = new Map();
  for (const b of results.slice(0, 20)) {
    const s = subKey(b);
    if (s && s !== lead) freq.set(s, (freq.get(s) || 0) + 1);
  }
  for (const [s] of [...freq].sort((a, b) => b[1] - a[1])) if (!out.includes(s) && page(s)) out.push(s);
  const top = out.filter((s) => s !== lead).slice(0, max);
  return top.length >= 2 ? top : [];
}

/** What a row says (Juno on #458): the sub-genre's name, then "{n} books in {genre}" under it, and where it goes. */
export function topicRows(keys, related) {
  return keys.map((s) => {
    const p = related.pages[s];
    return { href: p.href, label: p.label, meta: `${p.n.toLocaleString('en-US')} ${p.n === 1 ? 'book' : 'books'} in ${p.parent}` };
  });
}

/**
 * "Closest topics" on a no-results page (SPEC-SEARCH-BAR §5, §13): the "Did you mean" book's sub-genre's table
 * neighbours first, then its sibling sub-genres in the same genre, biggest first. Only sub-genres with a page; [] with
 * fewer than two (never one lonely link) or with no book.
 */
export function closestTopics(book, related, max = 3) {
  const lead = subKey(book);
  if (!lead) return [];
  const page = (s) => Boolean(related?.pages?.[s]);
  const out = (related?.subs?.[lead] || []).filter((s) => s !== lead && page(s));
  const genre = `${book.genre}/`;
  const siblings = Object.keys(related?.pages || {})
    .filter((s) => s.startsWith(genre) && s !== lead && !out.includes(s))
    .sort((a, b) => (related.pages[b].n || 0) - (related.pages[a].n || 0));
  const top = [...out, ...siblings].slice(0, max);
  return top.length >= 2 ? top : [];
}

/**
 * The genre page of a result, for "More in {genre}" (§5): its name and address, read from any of its sub-genre pages
 * (a sub-genre lives at /subject/{genre}/{sub}). null when the book has no genre or the genre has no page here.
 */
export function genreOf(book, related) {
  if (!book?.genre) return null;
  const key = Object.keys(related?.pages || {}).find((s) => s.startsWith(`${book.genre}/`));
  const p = key && related.pages[key];
  if (!p || typeof p.href !== 'string' || !p.parent) return null;
  return { href: p.href.replace(/\/[^/]+$/, ''), label: p.parent };
}
