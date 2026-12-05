// "Not here? Search Amazon" (WS-28): Amazon's Books search for a reader's own words, for a book Stoa
// doesn't carry. The one builder for it: scripts/buy.mjs uses it at build time and site/search.js in the
// browser. Only k, i and the Associates tag go in the link: no session, reader, referrer or other
// parameters. The query is trimmed and capped at 200 characters; a blank query gives null.

export function amazonQueryHref(query, tag = '', marketplace = 'www.amazon.com') {
  const k = String(query ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 200)
    .trim();
  if (!k) return null;
  const url = new URL(`https://${marketplace}/s`);
  url.searchParams.set('k', k);
  url.searchParams.set('i', 'stripbooks');
  if (tag) url.searchParams.set('tag', tag);
  return url.toString();
}

/** The query as the line shows it: at most 60 characters, with an ellipsis when cut. */
export const shownQuery = (query) => {
  const k = String(query ?? '').trim().replace(/\s+/g, ' ');
  return k.length > 60 ? `${k.slice(0, 59).trimEnd()}…` : k;
};
