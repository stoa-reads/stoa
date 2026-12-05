// Related books: books close in meaning, under a short word list (argmax engine 39, fillShort).
// The words always come first. Only when they find fewer than five books, none named by the query, does the page
// ask Stoa's meaning search (stoareads-app POST /api/search/meaning) for the nearest rows of this index build.
// The engine keeps only Stoa's shelf books that share a topic with a found book (or, when the words found nothing,
// very close ones), at most five. Slow, capped or down: nothing is added and nothing is said.
import { fillShort, MEANING } from './rec-web/meaning.js';
import { topicsOf, isbn13, words } from './search-core.js';
import { standingOf, tagsOf } from './search-order.js';

export const MEANING_URL = '/api/search/meaning';
export const MEANING_MS = 2000;

/** Whether a search's word list is short enough to ask meaning: never for an ISBN, the plain word search, a filtered list, a named book or a failed load. */
export function wantsMeaning(q, found, { plain = false, filtered = false, failed = false } = {}) {
  if (!q || isbn13(q) || plain || filtered || failed) return false;
  if (!words(q).length || found.exact?.size) return false;
  return found.length < MEANING.fillUnder;
}

/** Index positions to add after the word list, from the endpoint's [[position, cosine]] pairs. */
export function meaningRows(core, found, near) {
  return fillShort(
    found.map((b) => b.i),
    (near || []).filter((p) => Array.isArray(p) && Number.isInteger(p[0]) && p[0] >= 0 && p[0] < core.count && Number.isFinite(p[1])),
    {
      named: Boolean(found.exact?.size),
      onShelf: (i) => {
        const s = standingOf(core, i);
        return Boolean(s.top || s.rank != null || s.pick || s.shelf);
      },
      topicsOf: (i) => topicsOf(core, i, tagsOf(core, i)).topics,
    },
  );
}

/** The endpoint's nearest rows for this build, or [] (words only, a timeout, another build, any error). */
export async function fetchNear(q, h, { fetchImpl = fetch, ms = MEANING_MS } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetchImpl(MEANING_URL, { method: 'POST', body: JSON.stringify({ q, h }), headers: { 'content-type': 'text/plain' }, credentials: 'omit', signal: ctl.signal });
    const j = r.ok ? await r.json() : null;
    return j && j.used === 'meaning' && j.h === h && Array.isArray(j.near) ? j.near : [];
  } catch {
    return [];
  } finally {
    clearTimeout(t);
  }
}
