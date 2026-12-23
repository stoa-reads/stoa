// First asks for the search box (sprint 4 item 1b; the owner 21:34 UTC Nov 11: "a bunch that we stitch on each
// reload using our algorithm", improved by the reader's preferences). Given the bank of example asks and what
// is known of the reader, pick the few shown on this load. Rules: Juno, sprint-4/SPEC-FIRST-PROMPTS.md.
//
//   pickPrompts(bank, reader, { n, seed, last, recent, tapped }) -> [{ id, text, genre, sub, kind }]
//
// - The first ask is the box's placeholder: always a short line (PROMPTS.short characters or fewer), never a
//   sensitive one, and for a known reader from their own genres. The others follow as links.
// - A known reader (picked genres, or liked books) gets, of four: two asks from their own genres, one from a
//   genre next to theirs (PROMPTS.near), one from outside both, so the box never reads as an echo. A new or
//   signed-out reader gets the default mix: two from the lead genres, one from any genre, one from the others.
// - Varied: no genre twice, at most one ask with no genre, and at least two kinds, while the bank allows it.
// - A sensitive ask (grief, illness, addiction, money trouble, faith; flagged in the bank) is never shown from
//   the reader's own genres or the ones next to them, whichever place is filled, and at most one is in a set.
// - A genre the reader asked to see less of is never one of a new reader's lead picks and is rare elsewhere.
// - A new set on every load: the caller passes a fresh seed per load, the ids it showed last (`last`) and the
//   ids this reader already tapped in this browser (`tapped`); neither is shown again while others are left.
//   `recent` (the ids of the two or three sets before that) is the same rule one step weaker: a place moves to
//   its next side before it repeats one of those, so a reader with one small genre does not see two
//   placeholders take turns.
// - An ask is always the bank's text, word for word. Nothing is composed, and no model is involved.
// - Pure and deterministic: the same bank, reader, seed, last, recent and tapped give the same set. No network, no
//   clock. The reader's signals stay with the caller: it passes genre ids only, never books or ratings.
//
// bank:   [{ id, text, genre?, sub?, kind, sensitive? }] (stoareads-website data/catalog/search-prompts.tsv,
//         Theo). genre is a Genres v2 id, or empty for an ask that fits any reader. kind is the bank's own label
//         and is only mixed here. sensitive: '1' or true.
//         The bank may also carry, for the stored answers below: books ("id|id|id", Theo's answer books for the line)
//         and like (the id of the book a "Like X" line names).
// reader: { genres?: [id] picked genres, liked?: [id] the genre of each book the reader liked (a genre may repeat),
//           less?: [id] genres the reader asked to see less of }. All optional; {} is a new or signed-out reader.

import { PROMPTS } from './config.js';
import { hash32, prng } from './rotate.js';

const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
const flagged = (p) => p.sensitive === true || p.sensitive === 1 || p.sensitive === '1';

/** How strongly each genre is the reader's own: 1 for a picked genre, likedStep per liked book up to likedMax. */
export function readerLean(reader = {}, P = PROMPTS) {
  const less = new Set(reader.less || []);
  const lean = new Map();
  for (const [g, c] of count((reader.liked || []).filter(Boolean))) lean.set(g, Math.min(P.likedMax, c * P.likedStep));
  for (const g of reader.genres || []) if (g) lean.set(g, 1);
  for (const g of less) lean.delete(g);
  // Genres next to the reader's own, by how much of the reader points at them.
  const near = new Map();
  for (const [g, w] of lean) for (const x of P.near[g] || []) if (!lean.has(x) && !less.has(x)) near.set(x, (near.get(x) || 0) + w);
  return { lean, near, less };
}

/** The places of a set, in order: which side each ask is drawn from. */
export function places(n, known, P = PROMPTS) {
  if (!known) {
    const lead = Math.min(n, P.leadPlaces);
    return Array.from({ length: n }, (_, i) => (i < lead ? 'lead' : i === n - 1 && n > lead + 1 ? 'rest' : 'any'));
  }
  const own = Math.min(n, Math.max(1, Math.round(n * P.share)));
  const near = Math.min(n - own, Math.round(n * P.nearShare));
  return Array.from({ length: n }, (_, i) => (i < own ? 'own' : i < own + near ? 'near' : 'out'));
}

export function pickPrompts(bank = [], reader = {}, { n = PROMPTS.n, seed, last = [], recent = [], tapped = [], config: P = PROMPTS } = {}) {
  if (seed === undefined || seed === null || String(seed) === '')
    throw new Error('pickPrompts: a seed is required (a fresh one per load; the same one gives the same set)');
  bank = bank.filter((p) => p && p.id && String(p.text || '').trim()); // a row with no id or no text is not an ask
  const want = Math.max(0, Math.min(Math.floor(n), bank.length));
  if (!want) return [];
  const { lean, near, less } = readerLean(reader, P);
  const known = bank.some((p) => p.genre && lean.has(p.genre));
  const lead = new Set(P.lead);
  const shown = new Set(last);
  const done = new Set(tapped);
  const stale = new Set(recent);
  const rand = prng(hash32(`${seed}|prompts`));
  // Every genre is as likely as its weight says, however many asks the bank holds for it. The placeholder is
  // the exception: each short line counts alike, so a genre with one short line does not show it every time.
  const size = count(bank.map((p) => p.genre || ''));
  const short = (p) => String(p.text || '').length <= P.short;

  // The reader's side of the bank: their own genres and the ones next to them. A sensitive ask from there is
  // never shown, whichever place is being filled.
  const theirs = (p) => !!p.genre && (lean.has(p.genre) || near.has(p.genre));
  // Each side: which asks belong to it and how much each genre weighs there. Sensitive asks are only ever in
  // the general sides, and never the placeholder.
  const general = (p) => (!p.genre ? P.free : less.has(p.genre) ? P.less : lead.has(p.genre) ? P.leadWeight : 1);
  const SIDES = {
    own: { has: (p) => !!p.genre && lean.has(p.genre) && !flagged(p), w: (p) => lean.get(p.genre) },
    near: { has: (p) => !!p.genre && near.has(p.genre) && !flagged(p), w: (p) => near.get(p.genre) },
    out: { has: (p) => !(p.genre && (lean.has(p.genre) || near.has(p.genre))), w: general },
    // A genre the reader turned down is never a lead pick; it can still appear, rarely, in the general places.
    lead: { has: (p) => lead.has(p.genre) && !less.has(p.genre), w: () => 1 },
    rest: { has: (p) => !lead.has(p.genre), w: (p) => (!p.genre ? P.free : less.has(p.genre) ? P.less : 1) },
    any: { has: () => true, w: general },
  };
  // Where a place looks when its own side has nothing left that fits.
  const NEXT = { own: ['near', 'out', 'any'], near: ['out', 'own', 'any'], out: ['near', 'any'], lead: ['any'], rest: ['any'], any: [] };

  const picked = [];
  const used = new Set();
  const weigh = (list, w) => {
    const total = list.reduce((t, p) => t + w(p), 0);
    let u = rand() * total;
    for (const p of list) if ((u -= w(p)) < 0) return p;
    return list[list.length - 1];
  };
  // One ask for a place from one side, or null when no ask of that side passes the rules in force.
  const draw = (side, { first, lastPlace }, { kind = true, older = true, fresh = true, untapped = true, newGenre = true, short: needShort = true }) => {
    const genres = new Set(picked.map((p) => p.genre).filter(Boolean));
    const kinds = count(picked.map((p) => p.kind));
    const free = picked.some((p) => !p.genre);
    const hot = picked.some(flagged);
    const S = SIDES[side];
    const ok = bank.filter(
      (p) =>
        !used.has(p.id) && S.has(p) && !(flagged(p) && (hot || first || theirs(p))) &&
        (!first || !needShort || short(p)) &&
        (!newGenre || (p.genre ? !genres.has(p.genre) : !free)) &&
        (!untapped || !done.has(p.id)) &&
        (!fresh || !shown.has(p.id)) &&
        (!older || !stale.has(p.id)) &&
        (!kind || !(lastPlace && picked.length && kinds.size === 1 && kinds.has(p.kind))),
    );
    return ok.length ? weigh(ok, (p) => (S.w(p) / (first ? 1 : size.get(p.genre || '') || 1)) * P.sameKind ** (kinds.get(p.kind) || 0)) : null;
  };
  // The rules, dropped one at a time and the least important first, each tried on the place's side and then on
  // its fallbacks: so a place moves to the next side before it repeats a line, and repeats a line before it
  // repeats a genre. Two rules are never dropped: one sensitive ask at most, and none as the placeholder.
  const LEVELS = [
    {},
    { kind: false },
    { kind: false, older: false },
    { kind: false, older: false, fresh: false },
    { kind: false, older: false, fresh: false, untapped: false },
    { kind: false, older: false, fresh: false, untapped: false, newGenre: false },
    { kind: false, older: false, fresh: false, untapped: false, newGenre: false, short: false },
  ];

  const plan = places(want, known, P);
  plan.forEach((side, i) => {
    if (i > 0 && !picked.length) return; // no placeholder, no set
    const o = { first: i === 0, lastPlace: i === want - 1 };
    const chain = [side, ...NEXT[side]];
    let p = null;
    for (const level of LEVELS) {
      for (const s of chain) if ((p = draw(s, o, level))) break;
      if (p) break;
    }
    if (p) { used.add(p.id); picked.push(p); }
  });
  // The first ask is the placeholder. If the bank has nothing fit to be one (every line sensitive), show nothing.
  if (!picked.length || flagged(picked[0])) return [];
  return picked.map(({ id, text, genre, sub, kind }) => ({ id, text, genre: genre || '', sub: sub || '', kind: kind || '' }));
}

const idsOf = (v) => (Array.isArray(v) ? v : String(v || '').split('|')).map((x) => String(x).trim()).filter(Boolean);

/**
 * The stored answer of every bank line: the books a tap on the line shows. Made once at build time, so a tap
 * never runs a search and never calls a model (Atlas, 21:39 and 22:14 UTC Nov 11).
 *
 *   promptAnswers(bank, books, { likes }) -> { answers: { [line id]: [book id] }, thin: [{ id, why }] }
 *
 * - A line with `books`: the editor's named books decide which books answer the line; Stoa's ranking decides
 *   their order (ranked books first, by rank; then the unranked ones in the editor's order). A line with fewer
 *   than PROMPTS.answers is topped up from the ranked books of its own sub-genre, never from unranked ones: a
 *   list of unranked books in catalog order is filler.
 * - A "Like X" line (`like`): the first PROMPTS.answers of X's "if you like this" list (`likes[X]`), in its order.
 * - A line that ends with fewer than PROMPTS.answersMin books has no answer: it is in `thin` with the reason and
 *   must not be shown. promptBank(bank, answers) is the bank to hand pickPrompts.
 *
 * books: [{ id, rank?, genre?, sub? }] the live catalog; rank is the place in Stoa's ranking (lower is better),
 *        absent for an unranked book. likes: { [book id]: [book id] }.
 */
export function promptAnswers(bank = [], books = [], { likes = {}, config: P = PROMPTS } = {}) {
  const byId = new Map(books.map((b) => [b.id, b]));
  // A rank is a number, or digits in a string (a TSV or JSON export may carry either); anything else is unranked.
  const rankOf = (b) => (typeof b.rank === 'number' ? b.rank : typeof b.rank === 'string' && /^\d+(\.\d+)?$/.test(b.rank.trim()) ? Number(b.rank) : NaN);
  const ranked = (b) => Number.isFinite(rankOf(b));
  const byRank = books.filter(ranked).sort((a, b) => rankOf(a) - rankOf(b));
  const answers = {};
  const thin = [];
  for (const line of bank) {
    if (!line || !line.id) continue;
    let got = [];
    let why = 'no books and no like';
    if (line.like) {
      // A line that names a book we do not hold has no answer, whatever list is filed under that id.
      got = byId.has(line.like) ? idsOf(likes[line.like]).filter((id) => byId.has(id) && id !== line.like) : [];
      why = byId.has(line.like) ? `like list of ${line.like} has ${got.length}` : `like names ${line.like}, not in the catalog`;
    } else if (idsOf(line.books).length) {
      const named = [...new Set(idsOf(line.books))];
      const live = named.filter((id) => byId.has(id)).map((id) => byId.get(id));
      got = [...live.filter(ranked).sort((a, b) => rankOf(a) - rankOf(b)), ...live.filter((b) => !ranked(b))].map((b) => b.id);
      if (got.length < P.answers && line.genre && line.sub)
        for (const b of byRank) {
          if (got.length >= P.answers) break;
          if (b.genre === line.genre && b.sub === line.sub && !got.includes(b.id)) got.push(b.id);
        }
      why = `${live.length} of ${named.length} named books are in the catalog`;
    }
    got = got.slice(0, P.answers);
    if (got.length >= P.answersMin) answers[line.id] = got;
    else thin.push({ id: line.id, why });
  }
  return { answers, thin };
}

/** The lines that may be shown: the ones with a stored answer. */
export const promptBank = (bank = [], answers = {}) => bank.filter((p) => p && Object.hasOwn(answers, p.id));
