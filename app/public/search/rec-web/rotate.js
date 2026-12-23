// For you rotation (the owner, 18:59 UTC Nov 8: "The "for you" should also rotate for users").
//
// The reader's ranked list (recommend() in mode 'personal', already MMR-diversified) goes in; the day's set
// comes out. Pure and deterministic: no model, no network, no clock. The caller passes the day.
//
//   rotate(items, { seed, day, k, authorsOf, explore }) -> { picks: [{ item, sticky }], more: [item] }
//   refill(shownItems, more) -> the item that replaces a dismissed pick, or null
//   todaysBook(items, { day, authorsOf }) -> the home's Today's book for that UTC day, or null (WS-52)
//
// Rules (ROTATION in config.js):
// - Steady: `steady` picks stay for `steadyDays` days. They are drawn from the top `steadyPool` of the list,
//   seeded by (seed, period), so a reader's best picks lead for a few days and then change.
// - The rest change daily: drawn without replacement from the remaining top `pool`, seeded by (seed, day),
//   with weight decaying by rank (`decay` per place), so better-ranked books come up more often.
// - At most `maxExplore` picks for which explore(item) is true (the caller marks adjacent-subject books), and
//   never as a steady pick.
// - Never two books by the same author in one set. Books the reader has read, saved or set aside never reach
//   this function (the caller excludes them before ranking).
// - The same seed and day always give the same set, so a reload shows the same books.
//
// The seed is an opaque per-reader string the caller derives on the Worker. It never leaves the Worker and
// is not stored here.

import { ROTATION, TODAY } from './config.js';
import { fnv } from './work.js';

/** A stable 32-bit seed from a string (work.js fnv, FNV-1a). */
export const hash32 = (s) => parseInt(fnv(String(s)), 16) >>> 0;

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whole UTC days since the epoch, from a millisecond time. */
export const dayOf = (ms) => Math.floor(Number(ms) / 86400000);

/** Weighted draw without replacement: up to n entries of `list` (with their rank), skipping `blocked`. */
function draw(list, n, rand, decay, blocked) {
  const left = list.map((x, r) => ({ x, w: Math.pow(decay, r) }));
  const out = [];
  while (out.length < n && left.length) {
    const ok = left.filter((e) => !blocked(e.x));
    if (!ok.length) break;
    const total = ok.reduce((t, e) => t + e.w, 0);
    let u = rand() * total;
    let pick = ok[ok.length - 1];
    for (const e of ok) if ((u -= e.w) < 0) { pick = e; break; }
    out.push(pick.x);
    left.splice(left.indexOf(pick), 1);
  }
  return out;
}

export function rotate(items = [], { seed = '', day = 0, k = ROTATION.k, authorsOf = (x) => x.authors || [], explore = () => false, config = ROTATION } = {}) {
  const keyOf = (a) => String(a || '').trim().toLowerCase();
  const used = new Set();
  const take = (x) => { for (const a of authorsOf(x)) used.add(keyOf(a)); };
  const clash = (x) => authorsOf(x).some((a) => used.has(keyOf(a)));
  const list = items.slice(0, config.pool);
  let explored = 0;
  const allowed = (x) => !clash(x) && (!explore(x) || explored < config.maxExplore);
  const add = (x, out) => { out.push(x); take(x); if (explore(x)) explored++; };

  // Steady picks: drawn from the top steadyPool, the same for every day of the period. Exploration picks are
  // never steady.
  if (!String(seed)) throw new Error('rotate: a per-reader seed is required (an empty one gives every reader the same set)');
  // Each reader's sticky period starts on their own day, so sticky picks don't all change on one UTC day (Vera, #66).
  const period = Math.floor((day + (hash32(`${seed}|offset`) % config.steadyDays)) / config.steadyDays);
  const steady = [];
  const steadyPool = list.slice(0, config.steadyPool).filter((x) => !explore(x));
  for (const x of draw(steadyPool, steadyPool.length, prng(hash32(`${seed}|steady|${period}`)), config.decay, () => false)) {
    if (steady.length >= Math.min(config.steady, k)) break;
    if (allowed(x)) add(x, steady);
  }
  // The rest of the day: drawn from the remaining top `pool`, weighted by rank, seeded by the day.
  const daily = [];
  const rest = list.filter((x) => !steady.includes(x));
  for (const x of draw(rest, rest.length, prng(hash32(`${seed}|day|${day}`)), config.decay, () => false)) {
    if (steady.length + daily.length >= k) break;
    if (allowed(x)) add(x, daily);
  }
  daily.sort((a, b) => items.indexOf(a) - items.indexOf(b)); // the engine's order among the day's picks
  const shown = new Set([...steady, ...daily]);
  return {
    picks: [...steady.map((x) => ({ item: x, sticky: true })), ...daily.map((x) => ({ item: x, sticky: false }))],
    // Everything not shown, in the engine's order: the Discover quick start reads the first `more` of it, and a
    // dismissed pick is refilled from its first book whose author is not already shown (refill below).
    more: items.filter((x) => !shown.has(x)).slice(0, config.more),
  };
}

/** The book that replaces a dismissed pick: the first of `more` whose authors are not among the shown picks. */
export function refill(shown = [], more = [], { authorsOf = (x) => x.authors || [] } = {}) {
  const keyOf = (a) => String(a || '').trim().toLowerCase();
  const used = new Set(shown.flatMap((x) => authorsOf(x).map(keyOf)));
  return more.find((x) => !shown.includes(x) && !authorsOf(x).some((a) => used.has(keyOf(a)))) || null;
}

/**
 * The home's Today's book (WS-52): one ranked book per UTC day, the same for every reader. `items` is the shared
 * ranking, best first, already limited to what the home may show (top tier, real cover). Every TODAY.cycle days,
 * rotate() draws a cycle's books from the top TODAY.pool; they show one a day in a seeded order. No book twice in a
 * cycle, and the first day of a cycle never repeats the last day of the one before.
 */
export function todaysBook(items = [], { day = 0, authorsOf = (x) => x.authors || [], idOf = (x) => x.id, config = TODAY } = {}) {
  const cfg = { ...ROTATION, pool: config.pool, steady: 0, maxExplore: 0, more: 0 };
  const cycle = (c) => rotate(items, { seed: config.seed, day: c, k: config.cycle, authorsOf, config: cfg }).picks
    .map((p) => p.item)
    .sort((a, b) => hash32(`${c}|${idOf(a)}`) - hash32(`${c}|${idOf(b)}`) || items.indexOf(a) - items.indexOf(b));
  const c = Math.floor(day / config.cycle), i = day - c * config.cycle;
  const xs = cycle(c);
  if (!xs.length) return null;
  // Two books or fewer: alternate them in the engine's order, so no day repeats the one before.
  if (xs.length <= 2) return xs.sort((a, b) => items.indexOf(a) - items.indexOf(b))[day % xs.length];
  // A cycle wraps when it has fewer books than days, so its last day shows xs[(cycle - 1) % length]. That day is
  // never changed below, so the previous cycle's last book needs no look further back. If this cycle would open
  // on it, its first two days swap; with 3 or more books, day 2 still differs from day 1.
  const prev = cycle(c - 1);
  const last = prev.length <= 2
    ? prev.sort((a, b) => items.indexOf(a) - items.indexOf(b))[(day - i - 1) % prev.length]
    : prev[(config.cycle - 1) % prev.length];
  if (xs[0] === last && i < 2) return xs[1 - i];
  return xs[i % xs.length];
}
