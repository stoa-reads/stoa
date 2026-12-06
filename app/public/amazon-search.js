// Amazon's Books search for a reader's own words, for a book Stoa doesn't carry (WS-28). Only k, i and
// the Associates tag go in the link: no session, member, referrer or other parameters. The query is
// trimmed and capped at 200 characters; a blank query gives null, so nothing is shown.

export function amazonQueryUrl(query, tag = null) {
  const k = String(query || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 200)
    .trim();
  if (!k) return null;
  return `https://www.amazon.com/s?${new URLSearchParams({ k, i: 'stripbooks', ...(tag ? { tag } : {}) })}`;
}
