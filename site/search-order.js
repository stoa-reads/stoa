// The order of a search's results (SPEC-SEARCH §2): the word search finds the books, Stoa's engine puts them in
// order (site/rec/search-rank.js, argmax's searchOrder: how the words match × the book's standing), and an ask is
// read without its frame ("how to run a startup" searches "startup"). No model, no network: only the typed words
// and public catalog facts from the index core go in, and nothing about a reader.
//
// The page ranks index stubs, not full rows, so each book goes to the engine with the field each word matched
// (search()'s `hits`) and what the core knows of it: its sub-genre, genre and subject names, its tags and its standing.
import { search, shardsFor, topicsOf } from './search-core.js';
import { searchOrder, searchRank, askTerms } from './rec-web/search-rank.js';

const tops = new WeakMap();
const topOf = (core) => tops.get(core) || tops.set(core, new Set(core.top || [])).get(core);

/** A row's standing, from the core: its rank in Stoa's ranking, whether that is the top tier, a pick, on a shelf. */
export function standingOf(core, i) {
  return { rank: core.rank?.[i] ?? null, top: topOf(core).has(i), pick: i < (core.picks || 0), shelf: core.shf?.[i] === '1' };
}

/** A row's topic tags, from the core (scripts/index.mjs tagCore). */
export const tagsOf = (core, i) => (core.tg?.[i] || []).map((k) => core.tagv[k]);

/** The other names for a topic the catalog reads ("ww2" → "second world war"), from the core. */
export const aliasesOf = (core) => core.alias || {};

/**
 * The texts whose word files a search needs: what was typed and, when it reads as an ask, the ask without its
 * frame (or the alias it stands for), whose words may live in other files.
 */
export function orderTexts(core, q) {
  const ask = askTerms(q, aliasesOf(core));
  return ask && ask !== q ? [q, ask] : [q];
}

/** The word files (shard keys) a search for q reads, the ask's included. */
export const orderShards = (core, q) => [...new Set(orderTexts(core, q).flatMap((t) => shardsFor(core, t)))];

/**
 * search(ix, q) in the engine's order. Returns the same list of stubs with the same flags (partial, missed, meant,
 * fixes, exact), plus `ask`: the words the request was read as, when it was. plain: the reader asked for these
 * exact words, so nothing is read as an ask and no typo is forgiven; the order is still the engine's.
 */
export function orderedSearch(core, ix, q, { plain = false } = {}) {
  const lists = new Map();
  const find = (text) => {
    const found = search(ix, text, { exact: plain });
    lists.set(text, found);
    const books = found.map((b) => {
      const tags = tagsOf(core, b.i);
      return { id: b.i, title: ix.titles[b.i] || '', hits: found.hits?.get(b.i) || [], tags, ...topicsOf(core, b.i, tags), subjectWords: b.subjectWords || [], ...standingOf(core, b.i) };
    });
    return { books, partial: Boolean(found.partial), meant: found.meant || null, words: found.words || null };
  };
  let items;
  let ask = null;
  if (plain) {
    const first = find(q);
    items = searchRank({ query: q, books: first.books, words: first.words });
  } else ({ items, ask } = searchOrder({ query: q, find, aliases: aliasesOf(core) }));
  const first = lists.get(q) || [];
  const asked = ask ? lists.get(ask) || [] : null;
  // What the page says about the answer comes from the list the books came from. An ask that found books replaces
  // a typed list that matched only in part or found nothing ("ww2" read as its alias), so "closest" is then said
  // if, and only if, the ask's own list is.
  const from = asked && (first.partial || !first.length) ? asked : first;
  // A list that matches only part of what was typed keeps the word search's own order: there, how much of the
  // query a book matches is the whole answer, and standing would lift well-ranked books that hold one broad word
  // over the book that holds the rare one ("bitcoin startup": The Bitcoin Standard, then The Lean Startup; Vera, #429).
  const kept = new Set(items.map((r) => r.id));
  const out = from.partial ? from.filter((b) => kept.has(b.i)) : items.map((r) => ix.books[r.id]);
  for (const k of ['partial', 'missed']) if (from[k] !== undefined) out[k] = from[k];
  for (const k of ['meant', 'fixes']) if (first[k] !== undefined) out[k] = first[k];
  const shown = new Set(out.map((b) => b.i));
  out.exact = new Set([...(first.exact || []), ...(asked?.exact || [])].filter((i) => shown.has(i)));
  out.exactTitle = new Set([...(first.exactTitle || []), ...(asked?.exactTitle || [])].filter((i) => shown.has(i)));
  if (ask) out.ask = ask;
  return out;
}
