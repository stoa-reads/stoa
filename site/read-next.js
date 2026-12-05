// Read next: when a member marks a book Read, the status sheet suggests one book to pick up
// next, and says why. The candidates are the book's "More like this" neighbours from engine 58 (argmax more-like.json),
// in the engine's own order, built into small files at /read-next/<k>.json by scripts/read-next.mjs. Rhea's rules
// (Nov 29): no extra tie-break (the order already weighs grade and recommender strength); a neighbour whose reason is a
// bare "judged" has no real-data line and was left out at build time; the pick is the first grade 3+ candidate not on
// the member's shelf, otherwise the first not on it. Personal ranking (For you) stays in the app; nothing about the
// member leaves the page: the shelf check happens here.
// No libraries; no inline styles beyond CSSOM custom properties (CSP style-src 'self').

export const SHARDS = 128;

/** The file a book's candidates are in: FNV-1a of the id, mod SHARDS. scripts/read-next.mjs files them the same way. */
export function shardOf(id) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % SHARDS;
}

/**
 * The one book to suggest from `cands` ([[id, why, grade, coverSrc], ...] in the engine's order), skipping the book
 * itself and anything `onShelf(id)` says the member already has. The first grade 3+ one, else the first; null if none.
 */
export function pickNext(cands, { self, onShelf = () => false } = {}) {
  const open = (cands || []).filter((c) => Array.isArray(c) && c[0] && c[0] !== self && !onShelf(c[0]));
  return open.find((c) => Number(c[2]) >= 3) || open[0] || null;
}

const cache = new Map();
/** A book's candidates, or [] (no file, no entry, or offline). */
export async function candidatesFor(id, read = (u) => fetch(u, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null))) {
  const k = shardOf(id);
  if (!cache.has(k)) cache.set(k, read(`/read-next/${k}.json`).catch(() => null));
  const file = await cache.get(k);
  return Array.isArray(file?.books?.[id]) ? file.books[id] : [];
}
