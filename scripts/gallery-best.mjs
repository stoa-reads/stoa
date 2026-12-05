// Best of the year: /best/<year> (DIRECTION §16, WS-50). The books first published that year that argmax ranks, in its
// order, with a counted proof line. Never padded: the count is whatever clears the bar. The title says "so far" until
// the year is over and 12 or more books qualify. No badges, no movement markers.
// The page is drawn by shared/collections/collections.mjs bestMain (queue #6), from its rows.json.
import { longDate, bestPath, OTHER_YEAR_MIN } from '../shared/collections/collections.mjs';

export { longDate, bestPath, OTHER_YEAR_MIN };

/** "Best of 2026 so far" for the current year only; a finished year is "Best of 2025". */
export const bestTitle = (year, n, asOf, final = null) => {
  const done = final ?? Number(String(asOf || '').slice(0, 4)) > year;
  return `Best of ${year}${done ? '' : ' so far'}`;
};

/**
 * The proof line with ", and N more prize(s)" when more counted items stand behind it (the book page lists them all).
 * rest: the kinds of those items. Prizes and recommendations are named; a mix is "and N more".
 */
export const withMore = (trust, rest = []) => {
  const n = rest.length;
  if (!trust?.ev || !n) return trust;
  const noun = rest.every((k) => k === 'prize') ? (n === 1 ? ' prize' : ' prizes') : rest.every((k) => k === 'recommendation') ? (n === 1 ? ' recommendation' : ' recommendations') : '';
  // After a recommenders line, prizes are not "more" of the same thing: "Recommended by A, and 2 prizes" (Nov 24).
  const more = /^Recommended by /.test(trust.text) && rest.every((k) => k === 'prize') ? '' : ' more';
  return { ...trust, text: `${trust.text}, and ${n}${more}${noun}` };
};

/**
 * Year-end picks (engine 57, argmax #186): a book's picks from a registered person's own year-end list, each verified.
 * Theo's bar (23:13 UTC Nov 23): one counts as a cited proof line only on the Best of page whose year is both the
 * pick's year and the book's first-published year, crediting the person and linking their list. Returns the entries
 * that count there, one per person, in the export's order.
 */
export const yearEndFor = (entries, year) => {
  const seen = new Set();
  return (Array.isArray(entries) ? entries : []).filter((x) => {
    if (!x || x.year !== year || typeof x.name !== 'string' || !x.name.trim() || !/^https:\/\//.test(String(x.url || ''))) return false;
    const k = x.person_id || x.name;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** "Ana Ruiz named it a best book of 2026", "A and B named it…", "A, B and 2 more named it…". */
export const yearEndLine = (entries, year) => {
  const names = entries.map((x) => x.name.trim());
  const who = names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
  return `${who} named it a best book of ${year}`;
};

/** True for the Best of year a year-end pick may prove: the as_of year, and the year before it while as_of is in January. */
export const yearEndSeason = (year, asOf) => {
  const m = /^(\d{4})-(\d{2})/.exec(String(asOf || ''));
  if (!m) return false;
  const now = Number(m[1]);
  return year === now || (year === now - 1 && m[2] === '01');
};
