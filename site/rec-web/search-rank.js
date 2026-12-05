// Search ranking without a model (Rhea, rhea-baseline-21; sprint 4 item 1, SPEC-SEARCH §2): match strength ×
// Stoa standing. The word search (Stoa's shared search) finds the books and reads typos; this file reads an
// ask without its frame ("how to run a startup" asks about startups) and puts what it found in order:
//   1. a book or an author named outright stays first,
//   2. then how the words match: the book's own topic (sub-genre, its other names, topic tags) beats a word
//      that only happens to be in a title, which beats the genre alone; a word of a pick's why line counts only
//      toward a part match,
//   3. times a lift for standing: top tier, ranked, a Stoa pick, on a shelf, in that order.
// Pure: no I/O, no model, no clock. Only public catalog facts and the typed words go in; nothing about a reader.
import { SEARCH_RANK } from './config.js';

/** Lower case, accents off, punctuation to spaces: the same reading as Stoa's word search (site/search-core.js). */
export const normalize = (s = '') =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’‘]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const words = (s) => (s ? normalize(Array.isArray(s) ? s.join(' ') : s).split(' ').filter(Boolean) : []);
const ENDINGS = ['ians', 'ian', 'ans', 'ics', 'ism', 'ists', 'ist', 'ies', 'ing', 'an', 'ic', 'es', 'ed', 'al', 'y', 's', 'e'];
const stems = (w) => {
  const out = new Set([w]);
  for (const end of ENDINGS) if (w.endsWith(end) && w.length - end.length >= 3) out.add(w.slice(0, -end.length));
  return out;
};
const sameStem = (a, b) => {
  const sa = stems(a);
  for (const x of stems(b)) if (sa.has(x)) return true;
  return false;
};
const has = (w, list) => list.some((x) => x === w || sameStem(x, w));
const exact = (w, list) => list.includes(w); // names do not inflect: "rome" is not the author Roman

const ASK = new Set(SEARCH_RANK.ask);
const SMALL = new Set(SEARCH_RANK.small);
const TAIL = new Set(SEARCH_RANK.askTail);

// The catalog's name for another name, or null. Only text counts: a row with no words is no alias.
const aliasOf = (aliases, text) => (Object.hasOwn(aliases, text) && typeof aliases[text] === 'string' && normalize(aliases[text]) ? normalize(aliases[text]) : null);

/**
 * What an ask is about, without its frame: "how to run a startup" → "startup", "books on better decisions" →
 * "decisions", "history of mathematics" → "mathematics". aliases maps another name for a topic to the one the
 * catalog uses ({ "ww2": "second world war" }). Null when the words are no frame and no alias.
 */
export function askTerms(query, aliases = {}) {
  const q = words(query);
  const alias = (text) => aliasOf(aliases, text);
  // Only the words that lead in or trail off are a frame: "born to run" is a title, "how to run a startup" an ask.
  // askAfter: a word that is a frame only after another one ("how to make …"; "make it stick" is a title).
  const frame = (w, k) => ASK.has(w) && (!SEARCH_RANK.askBefore[w] || q[k + 1] === SEARCH_RANK.askBefore[w]) && (!SEARCH_RANK.askAfter.includes(w) || q.slice(0, k).some((x) => ASK.has(x) && !SEARCH_RANK.askAfter.includes(x)));
  let from = 0;
  let to = q.length;
  while (from < to && (frame(q[from], from) || SMALL.has(q[from]))) from++;
  while (to > from && TAIL.has(q[to - 1])) to--;
  if (to < q.length) while (to > from && SMALL.has(q[to - 1])) to--;
  const framed = from < to && (to < q.length || q.slice(0, from).some(frame));
  const ask = framed ? q.slice(from, to).join(' ') : null;
  // A known phrase at the end of an ask, after frame words only ("how to start a company": "start a company" is
  // another name for startups), is read before the frame is taken off, which would leave the bare "company".
  for (let k = 0; k < q.length - 1 && (k === 0 || frame(q[k - 1], k - 1) || SMALL.has(q[k - 1])); k++) {
    const tail = alias(q.slice(k).join(' '));
    if (tail) return tail;
  }
  return alias(ask ?? q.join(' ')) ?? ask;
}

/**
 * The genre an ask's frame names, or null: "history of rome" asks for history books about Rome, so among books that
 * match "rome" equally a history book comes first. Only frames listed in SEARCH_RANK.askGenre, and only where the
 * frame word counts as a frame (askBefore).
 */
export function askGenre(query) {
  const q = words(query);
  for (let k = 0; k < q.length; k++) {
    const g = SEARCH_RANK.askGenre[q[k]];
    if (g && (!SEARCH_RANK.askBefore[q[k]] || q[k + 1] === SEARCH_RANK.askBefore[q[k]])) return g;
    if (!ASK.has(q[k]) && !SMALL.has(q[k])) return null; // past the frame
  }
  return null;
}

/** A book's standing, 0..1: top tier, ranked, a Stoa pick, on a shelf, else search-only. */
export function standingOf(b) {
  const S = SEARCH_RANK.standing;
  if (b?.rank != null) return b.top ? S.top : S.ranked;
  return b?.pick ? S.pick : b?.shelf ? S.shelf : 0;
}

/**
 * The books best first, each with the parts of its score.
 *   query  what was typed (after the word search's typo reading)
 *   ask    askTerms(query), when the words were read as an ask; the match is then judged on it
 *   genre  askGenre(query), when the ask's frame names a genre: a book of that genre, or one with the frame word
 *          in its title or subtitle ("A Little History of Philosophy"), has its match raised by askGenreLift.
 *          The kind of match is unchanged, so a book with the asked words in its title still leads one that
 *          matched only in other text
 *   books  the word search's books, in its order: { id, title, alt?, subtitle?, authors, topics?, tags?,
 *          genreWords?, subjectWords?, why?, rank?, top?, pick?, shelf? }. topics: the sub-genre's name and its
 *          other names; genreWords: the genre's; why: a pick's why line. rank and top come from the ranking
 *          export, shelf from the genre map.
 *   words  for a search that ranks over index stubs with no title or author text: the content words the word
 *          search matched on. Each book then carries hits, one per word: the best field the word matched
 *          ('title', 'alt', 'author', 'subtitle', 'tags', 'subject', 'why', another field, or null). The match is
 *          read from hits instead of the text; topics and genreWords are still read as words, and title (when the
 *          stub knows it) still decides a named or typed-in title.
 * Returns [{ id, named, lead, how, match, standing, score, rank }] (rank: the export rank, Infinity when unranked). Ties keep the better rank, then the word search's order.
 */
/** The subject's own books first, in evidence order: top tier and ranked by rank, then picks, then the shelf. */
const byLead = (x, y) => (y.lead ? 1 : 0) - (x.lead ? 1 : 0) || (x.lead && y.lead ? y.standing - x.standing || x.rank - y.rank : 0);

export function searchRank({ query = '', ask = null, genre: askedGenre = null, books = [], words: matched = null } = {}) {
  const M = SEARCH_RANK.match;
  const typed = words(query);
  const content = typed.filter((w) => !SMALL.has(w));
  const raw = matched || (content.length ? content : typed);
  const ws = matched || (ask ? words(ask) : raw);
  const phrase = typed.join(' ');
  const all = ws.length;
  // One typed word that is both a surname and a word of some title ("power": Samantha Power, The Power Broker):
  // the word does not name the author, so her books do not lead as named; they score just under a title match (authorShared).
  const inTitle = (b, w, k) => (matched && Array.isArray(b.hits) ? b.hits[k] === 'title' || b.hits[k] === 'alt' : has(w, words([b.title, ...(b.alt || [])])));
  // The words a name is read from: as typed, or the ask's when it is a whole name of two words or more ("andy
  // grove" is filed as "andrew grove": Grove's own books match as by their author, above Daughters of the Bamboo
  // Grove; Vera, site #437). One ask word is a topic, never a surname ("books about power" is not Samantha Power).
  const nameWords = ask ? (ws.length > 1 ? ws : []) : raw;
  const shared = nameWords.length === 1 && books.some((b) => inTitle(b, nameWords[0], 0));
  // The words as a whole name a genre, a sub-genre, a topic tag or one of their other names ("leadership", "ai",
  // "stoicism"): the reader asked for the subject, so its books with standing lead, in Stoa's evidence order, ahead
  // of books that only carry the word in their titles (search-1114, DISCOVER-REVIEW S1).
  const key = ask ? normalize(ask) : typed.join(' ');
  // A sub-genre's name is the closer reading: "ai" is the Artificial intelligence sub-genre before the AI and
  // computing genre, so a history of computing does not lead it. The genre's names count only when no sub-genre has it.
  const named_ = (list) => (b) => (b[list] || []).map(normalize).includes(key);
  const onTopic = named_('topics');
  const onGenre = named_('genreWords');
  const level = key === '' || !SEARCH_RANK.subjectLead || SEARCH_RANK.subjectLeadSkip.includes(key) ? null : books.some(onTopic) ? onTopic : books.some(onGenre) ? onGenre : null;
  const subject = Boolean(level);
  let floors = null;
  return books
    .map((b, pos) => {
      const hits = matched && Array.isArray(b.hits) ? b.hits : null;
      const t = normalize(b.title);
      const bare = t.replace(/^(the|a|an) /, '');
      const title = words([b.title, ...(b.alt || [])]);
      const topics = words([...(b.topics || []), ...(b.tags || [])]);
      const sub = words(b.subtitle);
      const genre = words([...(b.genreWords || []), ...(b.subjectWords || [])]);
      const author = words(b.authors);
      const why = words(b.why);
      // Where word k matches: read from the text, or from the word search's own answer for a stub.
      const at = {
        title: (w, k) => (hits ? hits[k] === 'title' || hits[k] === 'alt' : has(w, title)),
        topics: (w, k) => has(w, topics) || (hits ? hits[k] === 'tags' : false),
        sub: (w, k) => (hits ? hits[k] === 'subtitle' : has(w, sub)),
        genre: (w, k) => has(w, genre) || (hits ? hits[k] === 'subject' : false),
        author: (w, k) => (hits ? hits[k] === 'author' : exact(w, author)),
        // A pick's why line, which Stoa writes about the book: weak evidence, so it counts only toward a part match,
        // under every title, topic and genre match ("london": The Ghost Map; "new york": The Power Broker; #448).
        // A place heading alone still scores nothing here, so those books keep the word search's own order, which
        // weighs how the place matched (scoring places too, with standing, dropped Inside Aso Rock from "nigeria").
        why: (w, k) => (hits ? hits[k] === 'why' : has(w, why)),
      };
      const count = (...fields) => ws.filter((w, k) => fields.some((f) => at[f](w, k))).length;
      const byAuthor = nameWords.length > 0 && nameWords.every((w, k) => at.author(w, k));
      const standing = standingOf(b);
      const ofSubject = subject && level(b);
      // One word that is the whole title of an unranked book and also that book's own subject ("Investing", filed under
      // investing) names the subject more than the book: it is not named, and is scored as the topic match it is.
      const generic = typed.length === 1 && standing === 0 && ofSubject;
      const titled = t !== '' && (t === phrase || bare === phrase) && !generic;
      const named = phrase !== '' && (titled || (byAuthor && !shared && !ask));
      // "kahneman thinking": every word is the author's name or in the title, with at least one of each.
      const authorTitle = !ask && raw.length > 1 && raw.every((w, k) => at.author(w, k) || at.title(w, k)) && raw.some((w, k) => at.author(w, k)) && raw.some((w, k) => !at.author(w, k) && at.title(w, k));
      let how;
      if (!all) how = 'none';
      else if (titled) how = 'titleExact';
      else if (count('topics') === all) how = count('title') ? 'topicTitle' : 'topic';
      else if (typed.length > 1 && (t.startsWith(`${phrase} `) || bare.startsWith(`${phrase} `))) how = 'titleStart';
      else if (typed.length > 1 && ` ${t} `.includes(` ${phrase} `)) how = 'titlePhrase';
      else if (count('genre') === all && count('title')) how = 'genreTitle';
      else if (count('title') === all) how = 'title';
      else if (count('sub') === all) how = 'subtitle';
      else if (count('title', 'topics', 'sub') === all) how = 'mixed';
      else if (count('genre') === all) how = 'genre';
      else how = 'part';
      // A why-line word counts toward a part match only: it never makes a kind of match of its own.
      let match = how === 'part' ? M.part * (count('title', 'topics', 'sub', 'genre', 'why') / all) : (M[how] ?? 0);
      if (byAuthor && match < M.author) [how, match] = ['author', shared ? M.authorShared : M.author];
      if (authorTitle && match < M.authorTitle) [how, match] = ['authorTitle', M.authorTitle];
      // "history of rome": among books that match "rome" the same way, a history book (or one that calls itself a
      // history) comes first. A nudge only: it never changes how the words matched (Vera's held-out set 2).
      const ofGenre = Boolean(ask && askedGenre && (has(askedGenre, genre) || has(askedGenre, title) || has(askedGenre, sub)));
      if (ofGenre) match *= 1 + SEARCH_RANK.askGenreLift;
      const lead = ofSubject && standing >= SEARCH_RANK.subjectLeadMin;
      return { id: b.id, pos, named, lead, how, match, standing, score: match * (1 + SEARCH_RANK.lift * standing), rank: b.rank ?? Infinity };
    })
    .map((r, _, rows) => {
      // A shared surname never lifts its author's books over a title that holds the word ("london": London Orbital
      // before The Cruise of the Snark by Jack London; Theo, site W1): standing raises them only up to just under
      // the lowest title match, never past it, and among themselves they keep their standing order. Engine 28 had
      // this only at equal standing.
      if (!shared || r.how !== 'author') return r;
      floors ??= sharedFloors(rows);
      return Number.isFinite(floors.title) && r.score >= floors.title ? { ...r, score: floors.title * (1 - 1e-6) - (floors.author - r.score) * 1e-9 } : r;
    })
    .sort((x, y) => (y.named ? 1 : 0) - (x.named ? 1 : 0) || byLead(x, y) || y.score - x.score || x.rank - y.rank || x.pos - y.pos)
    .map(({ pos, ...r }) => r);
}

/** The kinds of match where the typed word is in the title. */
const TITLE_KINDS = new Set(['titleExact', 'topicTitle', 'titleStart', 'titlePhrase', 'genreTitle', 'title']);
/** The lowest title-match score (Infinity when none) and the highest author-match score, computed once per search. */
const sharedFloors = (rows) => ({
  title: Math.min(...rows.filter((o) => TITLE_KINDS.has(o.how)).map((o) => o.score)),
  author: Math.max(...rows.filter((o) => o.how === 'author').map((o) => o.score)),
});

/**
 * One search, start to finish. find(text) is the word search: it returns { books, partial?, meant?, words? }
 * (books in its order; partial: not every word matched; meant: the typed words with typos read; words: see
 * searchRank, for a search over stubs). A named book or author wins as typed; otherwise an ask is searched
 * without its frame; each list is judged on its own words and the two are merged by score (a book in both
 * keeps its better one). A typed list that matched only in part is dropped once the ask finds books.
 * Returns { items, ask, meant }.
 */
export function searchOrder({ query = '', find, aliases = {} } = {}) {
  const first = find(query) || { books: [] };
  const meant = first.meant || query;
  const typed = searchRank({ query: meant, books: first.books || [], words: first.words || null });
  // The query is another name the catalog knows ("ussr"), alone, after "the", or inside an ask's frame ("books about
  // the ussr"): read it before the word search's guess at a typo ("user") and whatever that named. Looked up as
  // typed, not as meant.
  const q = words(query);
  const key = q.join(' ');
  let lead = 0;
  while (lead < q.length - 1 && SMALL.has(q[lead])) lead++;
  const bare = [key, q.slice(lead).join(' '), askTerms(query) || ''].find((text) => aliasOf(aliases, text)) ?? null;
  const known = bare === null ? null : aliasOf(aliases, bare);
  const ask = known || (typed.some((r) => r.named) ? null : askTerms(meant, aliases));
  if (!ask) return { items: typed, ask: null, meant };
  const more = find(ask) || { books: [] };
  if (!(more.books || []).length) return { items: typed, ask: null, meant };
  const genre = askGenre(meant);
  const asked = searchRank({ query: meant, ask, genre, books: more.books, words: more.words || null });
  // A typed list read through a typo of a known name is the wrong reading: the name's own books replace it.
  const misread = known && words(meant).join(' ') !== key;
  // Once the ask finds books, the words as typed keep only the books they name or whose title holds them as typed:
  // "how to start a company" is about startups, not every title with "start" or "company" in it (S2).
  // A whole query that is another name ("ww2", "cia") keeps its title hits as typed: it names something, not a frame.
  const rest = first.partial || misread ? [] : known ? typed : typed.filter((r) => r.named || SEARCH_RANK.typedKeeps.includes(r.how));
  // The name inside a frame may also be a title ("books about the prince", prince = machiavelli): the words as typed
  // are searched too, unless the word search reads them as a typo or matches them only in part.
  let own = [];
  if (known && bare !== key) {
    const got = find(bare) || { books: [] };
    const asTyped = !got.meant || words(got.meant).join(' ') === bare;
    if (asTyped && !got.partial) own = searchRank({ query: meant, ask: bare, genre, books: got.books || [], words: got.words || null });
  }
  // A book in more than one list keeps its better score. Stable: on equal scores the ask's books stay ahead.
  const best = new Map();
  [...asked, ...own, ...rest].forEach((r, pos) => {
    const had = best.get(r.id);
    if (!had || r.score > had.r.score) best.set(r.id, { r, pos: had ? had.pos : pos });
  });
  const items = [...best.values()].sort((x, y) => (y.r.lead ? 1 : 0) - (x.r.lead ? 1 : 0) || (x.r.lead && y.r.lead ? y.r.standing - x.r.standing || x.r.rank - y.r.rank : 0) || y.r.score - x.r.score || x.pos - y.pos).map((x) => x.r);
  return { items, ask, meant };
}
