// Small helpers shared by the engine stages (Rhea). Pure: no DOM, no network.

/** A book_ref ('w:1491', 'p:spqr') or a bare catalog id, as the bare id. 't:' fallback refs stay as they are. */
export function bareId(ref = '') {
  const s = String(ref);
  return /^[wp]:/.test(s) ? s.slice(2) : s;
}

/** A catalog work's authors as lower-case names, whatever shape the row gave them in. */
export function authorsOf(work) {
  const a = work?.authors;
  if (!a) return [];
  const list = Array.isArray(a) ? a.map((x) => (typeof x === 'string' ? x : x?.name || '')) : String(a).split(', ');
  return list.map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** Display names of a work's authors, in catalog order. */
export function authorNames(work) {
  const a = work?.authors;
  if (!a) return [];
  return (Array.isArray(a) ? a.map((x) => (typeof x === 'string' ? x : x?.name || '')) : String(a).split(', ')).filter(Boolean);
}

export const subjectsOf = (work) => (Array.isArray(work?.subjects) ? work.subjects.filter(Boolean) : []);
export const homeSubject = (work) => subjectsOf(work)[0] || null;

/** First-published year as a number, or null when the catalog doesn't know it. */
export function yearOf(work) {
  const y = parseInt(work?.year ?? work?.first_published?.year, 10);
  return Number.isFinite(y) ? y : null;
}

/** Page count when the catalog has one, else null (never guessed). */
export function pagesOf(work) {
  const p = parseInt(work?.pages, 10);
  return Number.isFinite(p) && p > 0 ? p : null;
}

export const isPick = (work) => work?.pick === 1 || work?.pick === true;

/** Works given as a Map, an array or an object keyed by id, as a Map. */
export function asWorkMap(works) {
  if (works instanceof Map) return works;
  if (Array.isArray(works)) return new Map(works.map((w) => [w.id, w]));
  return new Map(Object.entries(works || {}));
}

/** A short deterministic hash (FNV-1a, 32 bit, hex). Not for security: only for ids like rec_id. */
export function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
