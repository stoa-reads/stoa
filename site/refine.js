// Sort and filters for /search (web sprint, Mason; search/PLAN.md). Pure: no DOM, no network.
// The state lives in the URL: ?q=…&sort=new&subject=history,biography&published=2000. Defaults are left out,
// unknown values are ignored, so an old link (?q=, ?q=&words=1) means what it always meant.
//
// Rules (PLAN rule 3, Juno's SPEC §5):
//   - Filters combine: any of the chosen subjects AND the published window.
//   - A book whose title or author is exactly what was typed stays first in every sort.
//   - Relevance and Stoa ranking are separate sorts; Stoa ranking comes from argmax's export only, never
//     from this file, and is offered only once that export is on the site.

export const SORTS = { match: 'Relevance', new: 'Newest', rank: 'Stoa ranking' };

// The Reading Room's search page (com-sprint-2 SPEC-RR-SEARCH.md §2, Juno): its own words for the sorts, A to Z
// as well, and the Length filter. "Best match" is for a search, "Highly ranked" for a list with no query.
export const RR_SORTS = { match: 'Best match', rank: 'Stoa rank', new: 'Newest', az: 'A to Z' };
export const LENGTHS = { short: 'Short (under 250 pages)', medium: 'Medium (250–450)', long: 'Long (over 450)' };
// The length band of a counted page count, as the trust line says it (scripts/reading-room.mjs trustLine).
export const lengthOf = (pages) => {
  const n = Number(pages);
  return Number.isInteger(n) && n > 0 ? (n < 250 ? 'short' : n <= 450 ? 'medium' : 'long') : '';
};
// The index carries each row's band as one character (scripts/index.mjs core.len): 0 none, then 1, 2, 3.
export const LENGTH_CODES = ['', 'short', 'medium', 'long'];

// The Stoa grade filter (SPEC-STOA-GRADE; Juno): thresholds, never one tier alone. The value
// is the lowest tier kept (?grade=4 links to "Highly recommended and up"). Offered only where the index carries grades
// (scripts/index.mjs core.grade), so it reads only then. ?grade=top, the old single option, still reads as 4.
export const GRADES = { 5: 'Stoa’s highest', 4: 'Highly recommended and up', 3: 'Recommended and up' };
export const TOP_GRADE = 4;
const gradeParam = (v) => (v === 'top' ? String(TOP_GRADE) : v);

// Browse's Recommended by filter ("browse is the full catalog with granular search and filtering,
// including people"): books with a verified pick from a tech builder group (Theo's register `group`), as Browse People's
// Role filter names them. Any chosen group matches. The index carries each row's groups as one base-32 bitmask
// character in this order (scripts/index.mjs core.rb), so it reads only where the index has it. ?by=founder,investor.
export const RECOMMENDERS = { founder: 'Founders', operator: 'Operators', engineer: 'Engineers', product: 'Product', investor: 'Investors' };
const RB_ORDER = Object.keys(RECOMMENDERS);
/** The bitmask for a list of groups (unknown ones count for nothing). */
export const rbMask = (by = []) => by.reduce((m, k) => m | (RB_ORDER.includes(k) ? 1 << RB_ORDER.indexOf(k) : 0), 0);

// "Recent" is the last 24 months (WS-5). A year range comes from the query reading step (Nova, #175).
export const PUBLISHED = { recent: 'Last 2 years', 2000: 'Since 2000', '1900s': '1900–1999', pre1900: 'Before 1900' };
// The Reading Room's Published menu (SPEC-RR-SEARCH.md §2). The values above still read, so old links work.
export const RR_PUBLISHED = { year: 'This year', '5y': 'Last 5 years', pre2000: 'Before 2000' };
const RANGE = /^(\d{4})?-(\d{4})?$/;

/** The published window as [from, to] in YYYY-MM (inclusive), or null for none or a value we don't know. */
export function spanOf(value, now = new Date()) {
  if (!value) return null;
  if (value === 'recent') {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 24, 1));
    return [`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, '9999-12'];
  }
  if (value === 'year') return [`${now.getUTCFullYear()}-01`, '9999-12'];
  if (value === '5y') {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 60, 1));
    return [`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, '9999-12'];
  }
  if (value === 'pre2000') return ['0000-01', '1999-12'];
  if (value === '2000') return ['2000-01', '9999-12'];
  if (value === '1900s') return ['1900-01', '1999-12'];
  if (value === 'pre1900') return ['0000-01', '1899-12'];
  const m = RANGE.exec(value);
  if (!m || (!m[1] && !m[2]) || (m[1] && m[2] && m[1] > m[2])) return null;
  return [m[1] ? `${m[1]}-01` : '0000-01', m[2] ? `${m[2]}-12` : '9999-12'];
}

/** The label a published value shows on its chip: "Since 2000", "Published 1970–1979", "Published before 1990". */
export function publishedLabel(value) {
  if (PUBLISHED[value]) return PUBLISHED[value];
  if (RR_PUBLISHED[value]) return RR_PUBLISHED[value];
  const m = RANGE.exec(value || '');
  if (!m) return '';
  if (m[1] && m[2]) return m[1] === m[2] ? `Published in ${m[1]}` : `Published ${m[1]}–${m[2]}`;
  return m[1] ? `Published since ${m[1]}` : `Published by ${m[2]}`;
}

/** A first-published date ("2015", "2025-10") as YYYY-MM; a year alone counts as its last month. */
const month = (d) => {
  const s = String(d || '');
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  if (/^-?\d{1,4}$/.test(s)) return Number(s) < 0 ? '0000-01' : `${s.padStart(4, '0')}-12`;
  return '';
};

/** The state in a URL's search params. subjects: the ids the index knows (others are dropped). */
export function readState(params, subjects = [], { ranked = false, renamed = {}, genres = null, graded = false, recommenders = false } = {}) {
  const known = new Set(subjects);
  // The Reading Room's Topic filter is the 19 genres (R3-53): genres.from reads each subject= value (a genre's id or
  // slug, or an old subject) as the genre ids it means, and the subjects stay empty.
  const asked = (params.get('subject') || '').split(',').filter(Boolean);
  const byGenre = genres ? { subjects: [], genres: [...new Set(asked.flatMap((v) => (Object.hasOwn(genres.from, v) ? genres.from[v] : [])))] } : null;
  // An old subject id in a link (biography, before subjects v2) reads as its new one (lives); a genre's slug
  // (biography-and-memoir) reads as the ids it holds, so a value may be a list.
  const to = (s) => (Object.hasOwn(renamed, s) ? [].concat(renamed[s]) : [s]);
  const sort = params.get('sort');
  const published = params.get('published') || '';
  const by = recommenders ? [...new Set((params.get('by') || '').split(',').filter((k) => Object.hasOwn(RECOMMENDERS, k)))] : [];
  return {
    q: (params.get('q') || '').trim().slice(0, 100),
    sort: sort in RR_SORTS && (sort !== 'rank' || ranked) ? sort : 'match',
    subjects: [...new Set(asked.flatMap(to).filter((s) => known.has(s)))],
    ...byGenre,
    published: spanOf(published) ? published : '',
    length: params.get('length') in LENGTHS ? params.get('length') : '',
    // Stoa's best on /discover (DIRECTION §3, Juno on #307): ranked books only, with an honest count.
    ...(ranked && params.get('ranked') === '1' ? { ranked: true } : {}),
    ...(graded && gradeParam(params.get('grade')) in GRADES ? { grade: gradeParam(params.get('grade')) } : {}),
    ...(by.length ? { by } : {}),
  };
}

/** Writes the state into params, leaving defaults out. Other params (words=1) are left alone. */
export function writeState(params, s, { genreSlug = {} } = {}) {
  const set = (k, v) => (v ? params.set(k, v) : params.delete(k));
  set('q', s.q);
  set('sort', s.sort === 'match' ? '' : s.sort);
  // A genre is written by its address slug (subject=business), as its genre page's /subject/business.
  set('subject', [...s.subjects, ...(s.genres || []).map((id) => genreSlug[id] || id)].join(','));
  set('published', s.published);
  set('length', s.length);
  set('ranked', s.ranked ? '1' : '');
  set('grade', s.grade || '');
  set('by', (s.by || []).join(','));
  return params;
}

/** True when any filter is on (sort is not a filter). */
export const filtered = (s) => s.subjects.length > 0 || (s.genres?.length || 0) > 0 || Boolean(s.published) || Boolean(s.length) || Boolean(s.ranked) || Boolean(s.grade) || (s.by?.length || 0) > 0;

/**
 * The books that pass the filters, in the chosen order. books: index books (full rows or the core's stubs:
 * both have subjects and pub/year). exact: positions (b.i) of exact title or author matches, kept first.
 * ranking: { order: Map(id → order) } from argmax's export, for sort=rank. The list's flags (partial,
 * meant, readAs…) carry over, so the page still says what it searched for.
 */
export function refine(books, s, { exact = new Set(), ranking = null, now = new Date(), idOf = (b) => b.id, titleOrder = null, tail = 'match' } = {}) {
  const span = spanOf(s.published, now);
  const subj = new Set(s.subjects);
  const gen = new Set(s.genres || []);
  const rb = rbMask(s.by);
  let out = books.filter((b) => {
    if (s.ranked && !ranking?.order.has(idOf(b))) return false;
    if (subj.size && !(b.subjects || []).some((x) => subj.has(x))) return false;
    if (gen.size && !gen.has(b.genre)) return false; // a book's Genres v2 genre (search-core.js genreOf)
    if (s.length && (b.len || lengthOf(b.pages)) !== s.length) return false;
    if (s.grade && !((b.grade || 0) >= Number(s.grade))) return false;
    if (rb && !((b.rb || 0) & rb)) return false; // a verified pick from any chosen group (search-core.js rbAt)
    if (span) {
      const m = month(b.pub || b.year);
      if (!m || m < span[0] || m > span[1]) return false;
    }
    return true;
  });
  const pos = new Map(out.map((b, k) => [b, k])); // relevance order, the tie-break for every other sort
  // An exact title first, then an exact author, then the rest (Theo, Nov 15: Adam Grant's Vibe under "Newest" stays
  // behind the book called Grant).
  const titled = books.exactTitle || new Set();
  const pinned = (b) => (titled.has(b.i) ? 0 : exact.has(b.i) ? 1 : 2);
  const newest = (x, y) => month(y.pub || y.year).localeCompare(month(x.pub || x.year));
  if (s.sort === 'new') {
    out.sort((x, y) => pinned(x) - pinned(y) || newest(x, y) || pos.get(x) - pos.get(y));
  } else if (s.sort === 'rank' && ranking) {
    // Ranked books by argmax's order; the rest after, in relevance order (CONTRACT §3), or newest first where
    // there is no query to be relevant to (the Reading Room's "More results, newest first"; LABELS.md).
    const o = (b) => ranking.order.get(idOf(b)) ?? Infinity;
    const rest = tail === 'new' ? newest : () => 0;
    out.sort((x, y) => pinned(x) - pinned(y) || o(x) - o(y) || rest(x, y) || pos.get(x) - pos.get(y));
  } else if (s.sort === 'az' && titleOrder) {
    // A to Z by title, without "The" or "A" (scripts/index.mjs core.az).
    const t = (b) => titleOrder.get(idOf(b)) ?? Infinity;
    out.sort((x, y) => pinned(x) - pinned(y) || t(x) - t(y) || pos.get(x) - pos.get(y));
  }
  for (const k of ['partial', 'missed', 'meant', 'fixes', 'readAs', 'exact', 'exactTitle']) if (books[k] !== undefined) out[k] = books[k];
  out.before = books.length; // how many matched before the filters, for "no books with these filters"
  return out;
}

// Words that say when ("since 2000", "1960s", "recent", "new"): only then may a date read from the query be
// applied by itself. A subject read from the query is only ever offered, never applied, because subject
// words sit in titles ("Deep Work", "The Power of Habit", "A Mind for Numbers"; Sage, AC J2 c1, c6).
const WHEN = /\b(1[5-9]\d\d|20\d\d|\d\ds|since|before|after|recent|recently|new|newest|latest|this year|last year|modern|classic)\b/i;

/**
 * What to do with the query reading step's answer (Nova, stoareads-app #175): nothing when the plain
 * search found the exact title or author asked for; else apply a date window the words clearly asked for,
 * offer subjects as one-tap suggestions, and list what isn't a filter yet. Unknown values are dropped.
 */
export function planReading(q, found, s, answer, subjects = []) {
  const none = { apply: {}, offer: [], unsupported: [] };
  if (!answer || found?.exact?.size) return none;
  const f = answer.filters || {};
  const known = new Set(subjects);
  const asked = [].concat(f.subject || []).filter((x) => known.has(x) && !s.subjects.includes(x));
  const apply = {};
  if (f.published && !s.published && spanOf(f.published) && WHEN.test(q)) apply.published = f.published;
  const unsupported = [].concat(answer.unsupported || []).filter((x) => typeof x === 'string' && x.length <= 40).slice(0, 3);
  return { apply, offer: [...new Set(asked)].slice(0, 3), unsupported };
}
