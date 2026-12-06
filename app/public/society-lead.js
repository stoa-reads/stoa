// Which pick leads a Stoa Society edition (public/society.js). No DOM, so the tests can run it.

/**
 * The lead is the first pick with a why line, since a bare trust line looks thin there (Juno). An edition isn't a
 * ranking, so moving it up is fine. With no why line anywhere, there's no lead and every pick is a row.
 */
export function leadAndRows(picks) {
  const lead = picks.find((b) => b.why) || null;
  return { lead, rows: picks.filter((b) => b !== lead) };
}

/** Home card's line: the lead first, then the next pick, then the count ("A Guide to the Good Life, Bloodlands and 3 more"; Juno). */
export function cardTitles(picks) {
  const { lead, rows } = leadAndRows(picks);
  const titles = [lead, ...rows].filter(Boolean).map((b) => b.title);
  if (titles.length <= 2) return titles.join(' and ');
  return `${titles.slice(0, 2).join(', ')} and ${titles.length - 2} more`;
}
