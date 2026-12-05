// Read next: the small files the status sheet reads when a member marks a book Read.
// For each shelved book, up to READ_NEXT_KEEP of its More like this neighbours in the engine's order (engine 58,
// more-like.json via scripts/more-like.mjs), each as [id, why, grade, coverSrc]. Rhea's rules (Nov 29): the order is
// the engine's, untouched; a neighbour with no real-data why line (a bare "judged" pair) is left out; the page picks
// the first grade 3+ one the member doesn't have. Filed in SHARDS files by the same hash the page uses.
import { SHARDS, shardOf } from '../site/read-next.js';

export const READ_NEXT_KEEP = 5;

/**
 * The shard files: Map(k -> { books: { id: [[nid, why, grade, coverSrc], ...] } }). `ids` are the books to cover,
 * `rowsOf(id)` that book's More like this rows ([{ id, why, coverSrc }], best first), `gradeOf(id)` a tier or null.
 */
export function readNextShards(ids, { rowsOf, gradeOf = () => null, keep = READ_NEXT_KEEP }) {
  const files = new Map();
  for (const id of ids) {
    const cands = [];
    for (const r of rowsOf(id) || []) {
      if (cands.length >= keep) break;
      const why = String(r?.why || '').trim();
      if (!r?.id || r.id === id || !why) continue;
      cands.push([r.id, why, gradeOf(r.id) ?? null, r.coverSrc || null]);
    }
    if (!cands.length) continue;
    const k = shardOf(id);
    if (!files.has(k)) files.set(k, { books: {} });
    files.get(k).books[id] = cands;
  }
  return files;
}

export { SHARDS, shardOf };
