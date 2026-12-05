// Stage 1 of Stoa's recommendations (discovery/CANDIDATES.md): which catalog rows could answer a
// request, and which sources found each one. Pure: no DOM, no model. It runs in the browser and in a
// Worker over the index v3 files (scripts/index.mjs), read through read(path) → Promise<JSON>.
//
// Every candidate is a real row of the index, and carries the sources that found it, so later stages
// (ranking, a model rerank, explanations) can only cite what actually happened. A model may shape the
// intent; it never adds a candidate.
import { search, shardIndex, shardsFor, booksById, fresh, words, normalize, STOP, RECENT, WEIGHTS, COMMON, FRAMES } from './search.js';

export const KINDS = ['lexical', 'subject', 'author', 'like', 'recent'];
export const MAX = 200; // stage 4 gets a bounded set
const PER_SOURCE = 120;

/**
 * Turns typed text into an intent without a model. Recognises "by <author>", "like <title>",
 * "published before 1900", "since 2020", "from the 1960s", recency words, and subject names or aliases; the rest
 * stays as words for the lexical source. Reports what it can't honour (e.g. "short") in `unsupported`.
 */
export function parseIntent(text, core) {
  const intent = { text: '', subjects: [], authors: [], like: [], since: null, before: null, unsupported: [] };
  let t = ` ${normalize(text)} `;
  const year = Number(String(core.built || '').slice(0, 4)) || new Date().getUTCFullYear();
  const take = (re, f) => {
    t = t.replace(re, (...m) => (f(...m), ' '));
  };
  take(/ (?:similar to|books? like|like) (.+?)(?= by |$)/, (_, x) => intent.like.push(x.trim()));
  take(/ (?:written by|by) ([a-z][a-z .'-]+?)(?= (?:about|on|since|before|after|from|in) |$)/, (_, x) => intent.authors.push(x.trim()));
  // "Before 1900" can mean the era a book is about ("rome before 1900"), so only "published/written
  // before" is a publication window; otherwise the year stays a word.
  take(/ (?:published|written) (?:before|pre) (\d{3,4}) /, (_, y) => (intent.before = Number(y)));
  take(/ (?:since|after|post) (\d{3,4}) /, (_, y) => (intent.since = Number(y) + (/after|post/.test(_) ? 1 : 0)));
  // "In the 1960s" is usually the era a book is about ("france in the 1960s"), so it stays words; only
  // "from the 1960s" and "published/written in the 1960s" are a publication window (Sage, #118).
  take(/ (?:from|(?:published|written) in) the (\d{3})0s /, (_, d) => ((intent.since = Number(d) * 10), (intent.before = Number(d) * 10 + 10)));
  // "The last five years", "the past decade", "in recent years": a window ending this year (A4, WS-23).
  take(new RegExp(` (?:(?:from|in|over|of|during|within) )?(?:the )?(?:last|past) (\\d{1,3}|${Object.keys(NUMBER_WORDS).join('|')}) years? `), (_, n) => (intent.since = year - (/^\d+$/.test(n) ? Number(n) : NUMBER_WORDS[n])));
  take(/ (?:(?:from|in|over|of|during|within) )?(?:the )?(?:last|past) (decade|century) /, (_, u) => (intent.since = year - (u === 'decade' ? 10 : 100)));
  take(/ (?:(?:from|in|over|of|during) )?recent years /, () => (intent.since = year - 5));
  take(/ (?:(?:from|published|written|out) )?this year /, () => (intent.since = year));
  take(/ (?:under|fewer than|less than) \d+ pages /, () => intent.unsupported.push('length'));
  take(/ (?:short|quick|long) /, () => intent.unsupported.push('length'));
  take(/ (?:easy|accessible|beginner'?s?) /, () => intent.unsupported.push('difficulty'));
  intent.unsupported = [...new Set(intent.unsupported)];
  let ws = words(t);
  // A recency word asks for new books only when it leads the request ("recent books on china", "new history
  // books"): inside a title ("The Soul of a New Machine") or a name ("books on new york") it is a word.
  // Filler before it doesn't count: "best new books on china", "some new biographies", "brand new books".
  const lead = ws.findIndex((w) => !STOP.has(w) && !LEAD_FILLER.has(w));
  if (lead >= 0 && RECENT.has(ws[lead]) && !NOT_RECENT.has(ws[lead + 1])) {
    intent.since = Math.max(intent.since || 0, year - 2);
    ws = ws.filter((w, k) => k > lead || (k < lead && !LEAD_FILLER.has(w)));
  }
  // With a window read, "published" or "released" said nothing more ("history books published since 2020").
  if (intent.since != null || intent.before != null) ws = ws.filter((w) => !['published', 'written', 'released', 'out'].includes(w));
  // Subject names and aliases ("stoicism", "psychology", "history") become subjects.
  const terms = new Map();
  for (const [id, s] of Object.entries(core.subjects || {}))
    for (const term of [id.replace(/-/g, ' '), s.label, ...(s.aliases || [])]) terms.set(normalize(term).replace(/^the /, ''), id);
  const rest = [];
  for (let k = 0; k < ws.length; k++) {
    const two = `${ws[k]} ${ws[k + 1] || ''}`.trim();
    const three = `${two} ${ws[k + 2] || ''}`.trim();
    // "The art of war" is not an arts book, nor "the science of happiness" a science one.
    const hit = [three, two, ws[k]].find((x) => terms.has(x) && !(FRAMES[x] && FRAMES[x] === ws[k + 1]));
    if (hit) {
      intent.subjects.push(terms.get(hit));
      k += hit.split(' ').length - 1;
    } else rest.push(ws[k]);
  }
  intent.subjects = [...new Set(intent.subjects)];
  // The frame of a phrase says nothing to search for: "the art of persuasion" asks about persuasion.
  intent.text = rest.filter((w, k) => !STOP.has(w) && !(FRAMES[w] && FRAMES[w] === rest[k + 1]) && !['books', 'book', 'about', 'something', 'some', 'good', 'best', 'great', 'read', 'reads', 'reading'].includes(w)).join(' ');
  return intent;
}

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50, few: 3, several: 5, couple: 2 };
// Words that may come before a recency word without making it part of a title.
const LEAD_FILLER = new Set(['good', 'best', 'great', 'some', 'top', 'brand', 'any', 'really', 'very', 'interesting', 'few', 'me', 'give', 'show', 'find', 'recommend', 'i', 'want', 'like', 'looking', 'love']);
// Words after "new" that make a name, not a request for new books.
const NOT_RECENT = new Set(['york', 'yorker', 'zealand', 'deal', 'testament', 'world', 'england', 'jersey', 'mexico', 'orleans', 'delhi', 'guinea', 'hampshire', 'age', 'left', 'right', 'republic', 'atlantis', 'science', 'jim', 'kingdom']);

const yearOf = (d) => {
  const m = /^(-?\d{1,4})/.exec(String(d || ''));
  return m ? Number(m[1]) : null;
};

// Words too broad to find a book on their own when the rest of a request finds nothing.
const BROAD = new Set(['history', 'book', 'books', 'guide', 'introduction', 'story', 'life', 'lives', 'today', 'modern', 'american', 'world', 'great', 'people', 'work', 'works', 'how', 'why']);

/**
 * When no book has every word, or all but one: the books that share the request's rarer words. Each word
 * (4+ letters, not a small or broad word) is searched alone; a book scores the summed rarity of the words it
 * has (log of rows per hit), so "evolution natural selection" leads with books on evolution and selection
 * rather than anything "natural". Half weight: these are the closest, not matches. Returns [[row, score]].
 */
export function anyWord(ix, text, max = PER_SOURCE) {
  const ws = [...new Set(words(text).filter((w) => w.length >= 4 && !STOP.has(w) && !BROAD.has(w) && !COMMON.has(w) && !/^\d+$/.test(w)))];
  if (ws.length < 2) return [];
  const n = Math.max(ix.books.length, 1);
  const score = new Map();
  for (const w of ws) {
    const hits = search(ix, w, { exact: true });
    if (!hits.length) continue;
    const idf = Math.log(1 + n / hits.length);
    hits.slice(0, PER_SOURCE).forEach((b, k) => score.set(b.i, (score.get(b.i) || 0) + idf * (1 - k / (2 * PER_SOURCE))));
  }
  const top = [...score].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, max);
  const best = top[0]?.[1] || 1;
  return top.map(([i, s]) => [i, Math.round((s / best) * 0.5 * 1000) / 1000]);
}

/**
 * Candidates for an intent: [{ i, sources: [{ kind, detail }] }], most-supported first, at most `max`.
 * Hard constraints (since, before, exclude) are applied here; ranking is the next stage's job.
 */
export async function candidates(intent, read, { max = MAX } = {}) {
  const core = await read('/search-index.json');
  const ids = Object.keys(core.subjects);
  const found = new Map(); // row → { i, sources, order }
  let lexicalPartial = null;
  let order = 0;
  // score (0..1, optional) is how strongly that source found the row, by its rank within the source.
  const add = (i, kind, detail, score) => {
    const c = found.get(i) || found.set(i, { i, sources: [], order: order++ }).get(i);
    if (!c.sources.some((s) => s.kind === kind && s.detail === detail)) c.sources.push(score == null ? { kind, detail } : { kind, detail, score });
  };
  const byRank = (k, n) => Math.round((1 - k / Math.max(n, 1)) * 1000) / 1000;
  const shards = async (text) => Promise.all(shardsFor(core, text).map((k) => read(`/search/w/${k}.json`).then((f) => fresh(core, f))));
  // A subject's rows, best first: Stoa's ranked books in ranking order, then the other picks, then the rest
  // newest first. Newest first alone filled a subject with whatever came out this year (A4, WS-23).
  const ranks = core.rank || {};
  const tierOf = (i) => (ranks[i] != null ? 0 : i < (core.picks || 0) ? 1 : 2);
  const subjectRows = (sid) => {
    const k = ids.indexOf(sid);
    const rows = [];
    core.subj.forEach((s, i) => s.includes(k) && rows.push(i));
    return rows.sort((a, b) => tierOf(a) - tierOf(b) || (ranks[a] ?? 0) - (ranks[b] ?? 0) || String(core.dates[b]).localeCompare(String(core.dates[a])) || a - b);
  };

  // Leftover text of only small words and lone letters ("x" from "the art of x") is no ask: no word search.
  if (intent.text && words(intent.text).some((w) => w.length > 1 && !STOP.has(w))) {
    const ix = shardIndex(core, await shards(intent.text));
    const all = search(ix, intent.text);
    const hits = all.slice(0, PER_SOURCE);
    hits.forEach((b, k) => add(b.i, 'lexical', intent.text, byRank(k, hits.length)));
    // The word search's own closest books (all words but one) are closest here too, never called matches (Rhea, on #410).
    if (hits.length && all.partial) lexicalPartial = { missed: all.missed || [] };
    if (!hits.length) for (const [i, score] of anyWord(ix, intent.text)) add(i, 'lexical', intent.text, score);
    // The words no book has at all, so the page can name them ("No match for …").
    if (!hits.length && found.size) lexicalPartial = { missed: words(intent.text).filter((w) => !STOP.has(w) && !search(ix, w, { exact: true }).length) };
  }
  for (const name of intent.authors || []) {
    const ws = words(name).filter((w) => !STOP.has(w));
    if (!ws.length) continue;
    const ix = shardIndex(core, await shards(ws.join(' ')));
    // Every name word must be in the author field, so "mary beard" isn't any Mary.
    const sets = ws.map((w) => new Set([...(ix.map.get(w) || [])].filter(([, weight]) => weight === WEIGHTS.author).map(([i]) => i)));
    for (const i of sets[0] || []) if (sets.every((s) => s.has(i))) add(i, 'author', name);
  }
  for (const title of intent.like || []) {
    const ix = shardIndex(core, await shards(title));
    const [seed] = search(ix, title).filter((b) => (ix.titles[b.i] || '').length);
    if (!seed) continue;
    const label = ix.titles[seed.i];
    const near = (await moreLike(core, seed.i, read, shards)).slice(0, PER_SOURCE);
    near.forEach(([i], k) => add(i, 'like', label, byRank(k, near.length)));
  }
  // Subjects: the subject's best rows, and every row another source found that is filed under it, so a
  // request with words and a subject ("the history of byzantium") keeps the books that meet both however far
  // down the subject they sit, instead of the subject's top rows alone.
  for (const sid of intent.subjects || []) {
    if (!core.subjects[sid]) continue;
    const rows = subjectRows(sid);
    const at = new Map(rows.map((i, k) => [i, k]));
    for (const i of found.keys()) if (at.has(i)) add(i, 'subject', sid, byRank(at.get(i), rows.length));
    rows.slice(0, PER_SOURCE).forEach((i, k) => add(i, 'subject', sid, byRank(k, rows.length)));
  }
  // Only a time window and nothing else: the newest rows in it.
  if (!found.size && (intent.since != null || intent.before != null))
    core.dates.forEach((d, i) => yearOf(d) != null && add(i, 'recent', `${intent.since ?? ''}-${intent.before ?? ''}`));

  const ex = new Set((intent.exclude?.subjects || []).map((s) => ids.indexOf(s)));
  // Excluded books by row, or by id (read history, dismissed): ids are looked up in the id files.
  const exRows = new Set(intent.exclude?.rows || []);
  if (intent.exclude?.ids?.length) for (const b of (await booksById(core, intent.exclude.ids, read)).values()) exRows.add(b.i);
  const keep = (c) => {
    const y = yearOf(core.dates[c.i]);
    if (intent.since != null && (y == null || y < intent.since)) return false;
    if (intent.before != null && (y == null || y >= intent.before)) return false;
    if (exRows.has(c.i) || (core.subj[c.i] || []).some((k) => ex.has(k))) return false;
    return true;
  };
  // More independent sources first; then the order the sources found them in (lexical rank first).
  const kinds = (c) => new Set(c.sources.map((s) => s.kind)).size;
  const all = [...found.values()].filter(keep).sort((a, b) => kinds(b) - kinds(a) || b.sources.length - a.sources.length || a.order - b.order);
  // A request with several parts (a subject and an author) wants rows that meet all of them first.
  const parts = [intent.text && 'lexical', (intent.subjects || []).length && 'subject', (intent.authors || []).length && 'author', (intent.like || []).length && 'like'].filter(Boolean);
  const full = all.filter((c) => parts.every((p) => c.sources.some((s) => s.kind === p)));
  const list = (parts.length > 1 && full.length ? full : all).slice(0, max).map(({ i, sources }) => ({ i, sources }));
  if (parts.length > 1 && !full.length && all.length) list.partial = true;
  // Only words, and no book has enough of them: the closest books, never called matches (A4, Algorithm v2).
  if (parts.length === 1 && lexicalPartial && list.length) Object.assign(list, { partial: true, missed: lexicalPartial.missed });
  return list;
}

/**
 * "More like this" without a model or embeddings: rows that share the seed's informative words (title,
 * subtitle, tags, alternate titles), its authors and its subjects, each word weighted by how rare it is
 * in the catalog. Returns [[row, score]], best first, never the seed itself.
 */
export async function moreLike(core, seed, read, shards) {
  const n = Math.floor(seed / core.chunk);
  const chunk = fresh(core, await read(`/search/r/${n}.json`));
  const { booksFrom } = await import('./search.js');
  const b = booksFrom(core, [chunk.rows[seed - n * core.chunk]], seed)[0];
  const subjectTerms = new Set(Object.entries(core.subjects).flatMap(([id, s]) => words([id.replace(/-/g, ' '), s.label, ...(s.aliases || [])])));
  const topical = [...new Set(words([b.title, b.subtitle, ...(b.tags || []), ...(b.alt || []), b.why]))].filter((w) => !STOP.has(w) && w.length > 2 && !subjectTerms.has(w) && !/^\d+$/.test(w));
  const people = [...new Set(words(b.authors))].filter((w) => w.length > 2);
  const ix = shardIndex(core, await shards([...topical, ...people].join(' ')));
  const N = core.count;
  const score = new Map();
  const bump = (i, v) => i !== seed && score.set(i, (score.get(i) || 0) + v);
  // Rare words count most; a word on more than a tenth of the catalog says little about likeness.
  const informative = topical.map((w) => [w, ix.map.get(w)]).filter(([, m]) => m && m.size > 1 && m.size < N / 10);
  informative.sort((x, y) => x[1].size - y[1].size);
  for (const [, m] of informative.slice(0, 12)) {
    const idf = Math.log(N / m.size);
    for (const [i, weight] of m) if (weight !== WEIGHTS.author) bump(i, idf * (weight >= WEIGHTS.subtitle ? 1 : weight === WEIGHTS.why ? 0.3 : 0.6));
  }
  // The same author (every name word in the author field).
  const sets = people.map((w) => new Set([...(ix.map.get(w) || [])].filter(([, weight]) => weight === WEIGHTS.author).map(([i]) => i)));
  for (const i of sets[0] || []) if (sets.every((st) => st.has(i))) bump(i, 3);
  // A shared word means little across subjects ("empire" in AI and in Rome): rows that share no subject
  // with the seed keep a third of their word score. Shared subjects alone are too broad to add rows.
  const mine = new Set(core.subj[seed] || []);
  for (const [i, v] of score) {
    const shared = (core.subj[i] || []).filter((k) => mine.has(k)).length;
    score.set(i, shared ? v + 0.5 * shared : v / 3);
  }
  return [...score].sort((x, y) => y[1] - x[1] || x[0] - y[0]);
}

/** The ids and full rows for candidates, for a Worker or test that needs them all (pages fetch only shown rows). */
export async function withRows(core, list, read) {
  const chunks = new Map();
  for (const c of list) {
    const n = Math.floor(c.i / core.chunk);
    if (!chunks.has(n)) chunks.set(n, read(`/search/r/${n}.json`).then((f) => fresh(core, f)));
  }
  const { booksFrom } = await import('./search.js');
  return Promise.all(list.map(async (c) => {
    const n = Math.floor(c.i / core.chunk);
    const f = await chunks.get(n);
    return { ...c, book: booksFrom(core, [f.rows[c.i - n * core.chunk]], c.i)[0] };
  }));
}

export { booksById };

/** Whether a parsed request says more than its words: a date window, an author or something we can't do. */
export const structured = (intent) => intent.since != null || intent.before != null || intent.authors.length > 0 || intent.unsupported.length > 0;

/**
 * How the page read a request, in plain words: { how: "on Economics, first published since 2020",
 * cant: "We can’t filter by length yet." }. Built only from the intent, so it can't claim a filter
 * that didn't run.
 */
/** "a", "a and b", "a, b and c": never two "and"s in a row (Juno on #480). */
export const andList = (xs) => (xs.length > 2 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(' and '));

/**
 * The genre name a reader sees for one of the index's old subjects (Genres v2: readers only ever see genre names). The
 * genre whose id is the subject's id or its label's first word, else the one whose words hold it or an alias; the
 * subject's own label only when no genre answers.
 */
export function genreNameFor(id, core) {
  const sub = core.subjects?.[id];
  const genres = Array.isArray(core.genres) ? core.genres : [];
  const keys = [id, String(sub?.label || '').toLowerCase().split(/\s+/)[0], ...(sub?.aliases || [])].filter(Boolean);
  for (const k of keys) {
    const g = genres.find((x) => x[0] === k) || genres.find((x) => Array.isArray(x[2]) && x[2].includes(k));
    if (g) return g[1];
  }
  return sub?.label || '';
}

/**
 * The request as it shaped these rows (Juno on #480): words that found none of them are left out, so the read line
 * names only what shaped the results ("Searched for Philosophy", never "and qwerty" when qwerty matched nothing).
 */
export function shapedBy(intent, list) {
  if (!intent.text || !Array.isArray(list) || !list.length) return intent;
  return list.some((x) => x.sources?.some((s) => s.kind === 'lexical')) ? intent : { ...intent, text: '' };
}

export function describe(intent, core) {
  const parts = [];
  const labels = [...new Set(intent.subjects.map((s) => genreNameFor(s, core)).filter(Boolean))];
  if (labels.length) parts.push(`on ${andList(labels)}`);
  if (intent.text) parts.push(`matching “${intent.text}”`);
  if (intent.authors.length) parts.push(`by ${intent.authors.map((a) => a.replace(/\b\w/g, (c) => c.toUpperCase())).join(' or ')}`);
  if (intent.since != null && intent.before != null) parts.push(`first published ${intent.since}–${intent.before - 1}`);
  else if (intent.since != null) parts.push(`first published since ${intent.since}`);
  else if (intent.before != null) parts.push(`first published before ${intent.before}`);
  // Length ("short", "under 300 pages") and difficulty ("easy") aren't in the rows yet; say which.
  const cant = intent.unsupported.length ? `We can’t filter by ${intent.unsupported.join(' or ')} yet.` : '';
  // What an ask was searched as, for the panel's one line ("Searching for grief"): its subjects and its words, when
  // nothing else (an author, a date) shaped it.
  const plain = !intent.authors.length && intent.since == null && intent.before == null;
  return { how: parts.join(', '), cant, what: plain ? [...labels, intent.text].filter(Boolean) : [] };
}
