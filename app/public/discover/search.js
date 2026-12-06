// The app's own side of the shared search sheet (SPEC-DISCOVER-SYSTEM §4-5, §10): search-sheet.js, copied from
// stoareads-website, imports sheetFind from './search.js'. On stoareads.com that is the site's runtime over its
// sharded index; here it is this adapter over the app's copy of the same index (public/search/books.json), with the
// same search core and the same answer shape. This file is the app's, not a copy: it is not in MANIFEST.json.

import { loadIndex } from '../discover-search.js';
import { orderedSearch } from '../search/search-order.js';
import { authorsIn } from './search-sheet.js';

/**
 * A row's proof line from the index core, in both core formats: since stoareads-website #694 the core keeps trust[i]
 * only where it differs from basis[i] (tb: 1, and 0 means none); an older core holds every line in trust. This is
 * site/search-core.js trustAt, kept here so it works whichever search-core.js the app has vendored.
 */
export function trustAt(c, i) {
  const t = c?.trust?.[i];
  if (t !== undefined || !c?.tb) return t || '';
  return c.basis?.[i] || '';
}

/**
 * The sheet's groups for a query: the first `max` books with their proof line, how many match in all, and up to three
 * authors whose names hold every word typed. The same index and ranking as Discover's results, so the sheet's first
 * book is what Enter shows first.
 */
export async function sheetFind(q, max = 5) {
  const { core, ix } = await loadIndex();
  if (String(q || '').trim().length < 2) return { books: [], total: 0, authors: [], partial: false, readLine: '' };
  const found = orderedSearch(core, ix, q);
  const rows = found.slice(0, 40).map((b) => ({ ...b, ranked: Boolean(core.rank?.[b.i]), trustText: trustAt(core, b.i) }));
  // Search step 4 (SPEC-SEARCH-BAR §4), as .com's sheetFind says them: a word read as its closest spelling, once
  // ("Showing results for sapiens"), and a Top result only when the title or the author is what was typed.
  const meant = found.fixes?.length && found.meant ? found.meant : '';
  const strong = Boolean(rows.length && found.exact?.has(rows[0].i) && !found.partial);
  return {
    books: rows.slice(0, max),
    total: found.length,
    authors: authorsIn(q, rows, 3),
    partial: Boolean(found.partial || found.missed?.length),
    readLine: '',
    meant,
    strong,
  };
}

/**
 * A person's picks for the search sheet (F1, site #728): their rows by id from the same index, in the order given,
 * each with its proof line, as .com's sheetBooks returns them. An id that isn't in the app's index is left out.
 */
export async function sheetBooks(ids) {
  const { core, books } = await loadIndex();
  const want = new Set(ids);
  const by = new Map(books.filter((b) => want.has(b.id)).map((b) => [b.id, b]));
  return ids.filter((id) => by.has(id)).map((id) => ({ ...by.get(id), trustText: trustAt(core, by.get(id).i) }));
}
