// Tile proof lines (Juno, option B after #315; SPEC-SHELL §7.2a): a tile's proof reserves 2 lines and may grow to 3 at
// the 140 tile; nothing is ever clipped. The full line stays on book pages, in rows and in data-proof; tiles get the
// longest true short form that fits, from Theo's prize short names and the register's surnames. Fit is word wrap, so
// it is measured, not counted.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FONTS = Object.values(JSON.parse(readFileSync(join(root, 'data/tile-glyphs.json'), 'utf8')).fonts).map((f) => f.w);
const AVG = 7.5; // a character the table lacks: wide enough to err toward "doesn't fit"

/**
 * The proof span's width at the narrowest tile, 132 px in the 320 Grid view (132 less the 7 px dot and 8 px gap;
 * Juno, N3-1: every tile rule is sized to 132). Checked against Chromium on 292 lines
 * in both fonts (2026-11-09): Public Sans matched every line count, Manrope matched or erred one line long (safe).
 * The span sets text-wrap: pretty (no lone last word, Juno #320); on 297 lines in both fonts it never changed a count.
 */
export const TILE_SPAN = 117;
/** The slot reserves 2 lines and grows to 3 when a row needs it, never more (Juno, §7.2a). */
export const TILE_LINES = 3;

const widthIn = (glyphs) => (s) => [...s].reduce((n, ch) => n + (glyphs[ch] ?? AVG), 0);

/** Lines `text` wraps to at `span` px in the wider of the tile fonts. */
export function tileLines(text, span = TILE_SPAN) {
  return Math.max(...FONTS.map((g) => wrapLines(text, span, widthIn(g))));
}

/**
 * Lines at `span` px, breaking at spaces the way the browser does, and after a hyphen inside a word ("Mayer-" then
 * "Schönberger"), as Chrome and Safari do; a piece wider than the line counts as overflow.
 */
function wrapLines(text, span, width) {
  // Each piece remembers whether a space comes before it (a new word) or not (the rest of a hyphenated one).
  const pieces = String(text).split(/\s+/).filter(Boolean).flatMap((w) => w.split(/(?<=[^\s-]-)(?=[^\s-])/).map((p, i) => ({ p, sp: i === 0 })));
  let lines = 0;
  let line = '';
  for (const { p, sp } of pieces) {
    if (width(p) > span) return Infinity;
    const next = line ? `${line}${sp ? ' ' : ''}${p}` : p;
    if (line && width(next) > span) {
      lines += 1;
      line = p;
    } else line = next;
  }
  return lines + (line ? 1 : 0);
}

export const fitsTile = (text, span = TILE_SPAN, lines = TILE_LINES) => tileLines(text, span) <= lines;
/** A prize Theo checked and found no shorter form of its own: its proof may take 4 lines (Juno, N3-1). */
export const PROOF_LINES_CHECKED = 4;

const VERBS = ['Won', 'Finalist for', 'Shortlisted for', 'Longlisted for'];
const NOUNS = { Won: 'winner', 'Finalist for': 'finalist', 'Shortlisted for': 'shortlist', 'Longlisted for': 'longlist' };
const PRIZE_RE = new RegExp(`^(${VERBS.join('|')}) the (.+?), (\\d{4})(?:, and \\d+ more(?: prizes?| recommendations?)?)?$`);
const REC_RE = /^Recommended by (.+)$/;
// The card's count form (PEOPLE-AND-LISTS §4): "Recommended by 6 people". It always fits; it is never shortened.
const COUNT_RE = /^\d+ people$/;
/** A name's last word, for one recommender with no surname on file ("Viktor Mayer-Schönberger" → "Mayer-Schönberger"). */
const lastName = (n) => String(n).trim().split(/\s+/).filter((w) => !/^(?:Jr\.?|Sr\.?|II|III|IV)$/.test(w)).pop() || null;

function readTsv(path) {
  try {
    // Lines starting with "#" are notes (Theo's files carry a header comment).
    const [head, ...rows] = readFileSync(path, 'utf8').trim().split('\n').filter((l) => !l.startsWith('#'));
    const cols = head.split('\t');
    return rows.map((r) => Object.fromEntries(r.split('\t').map((v, i) => [cols[i], v])));
  } catch {
    return [];
  }
}

/** Theo's short prize names (prize -> short_name), only rows with a source. */
export function readShortNames(path = join(root, 'data/catalog/prize-short-names.tsv')) {
  return new Map(readTsv(path).filter((r) => r.prize && r.short_name && r.source_url).map((r) => [r.prize, r.short_name]));
}
/** Prizes Theo checked at source with no shorter form of the prize's own (status 'checked, no short form'). */
export function readCheckedPrizes(path = join(root, 'data/catalog/prize-short-names.tsv')) {
  return new Set(readTsv(path).filter((r) => r.prize && r.source_url && r.status === 'checked, no short form').map((r) => r.prize));
}

/** The register's display surnames (full name -> surname), only people the register gives one. */
export function readSurnames(path = join(root, 'data/evidence/published/people.jsonl')) {
  const out = new Map();
  try {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const p = JSON.parse(line);
      if (p.name && p.surname) out.set(p.name, p.surname);
    }
  } catch {
    /* no register: no surnames */
  }
  return out;
}

/** "A, B and 3 more" / "A and B" / "A" -> { names, total }. */
function splitNames(who) {
  const more = who.match(/^(.*) and (\d+) more$/);
  if (more) {
    const names = more[1].split(', ');
    return { names, total: names.length + Number(more[2]) };
  }
  return { names: joinNamed(who.split(/, | and /)), total: joinNamed(who.split(/, | and /)).length };
}
// A recommender whose own name holds "and" ("Thom and Beth Atkinson", "Basil Jones and Adrian Kohler") is one person
// in the register: rejoin two parts that are a filed name together (Theo, Nov 23).
function joinNamed(parts) {
  const known = typeof SURNAMES !== 'undefined' ? SURNAMES : new Map();
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const two = i + 1 < parts.length ? `${parts[i]} and ${parts[i + 1]}` : null;
    if (two && known.has(two) && !known.has(parts[i])) { out.push(two); i++; } else out.push(parts[i]);
  }
  return out;
}

/**
 * The proof a tile shows for the full proof line `text`: prizes as "{verb} the {short name}" (no year), recommenders
 * by surname ("Beevor and Naimark", then "Beevor and 1 more"). With no short form on file (no short name or surname)
 * the full line shows if it fits. Anything that doesn't fit throws, so the build fails rather than clips (Juno, §7.2a).
 */
export function tileProof(text, opts = {}) {
  return tileProofInfo(text, opts).text;
}
/** The tile proof and the lines it takes at `span` (3, or 4 for a checked prize). */
export function tileProofInfo(text, opts = {}) {
  const line = tileProofLine(text, opts);
  return { text: line, lines: line ? tileLines(line, opts.span ?? TILE_SPAN) : 0 };
}
/**
 * Rows (Highly ranked, Today's book, the Society preview) follow the tile rule too (Juno, N3-4): the §7.2a short form,
 * at most 2 lines at the row's narrowest proof span, never an ellipsis. 175 px: the narrowest measured, at 320
 * (177 px in Chromium, 2 px under for safety). A line that doesn't fit throws, so the build fails rather than clips.
 */
export const ROW_SPAN = 175;
export const ROW_LINES = 2;
export const rowProofInfo = (text, opts = {}) => tileProofInfo(text, { span: ROW_SPAN, lines: ROW_LINES, ...opts });
/**
 * A row that shows the full proof (R3-9, the Society preview): the full line, as Discover draws it, when it fits the
 * row's 2 lines at the narrowest phone; otherwise the next true form down (Iris's R3-1 chain). A prize: with its year,
 * then without it, then the short form. Recommenders: full names, then surnames, then no line ('').
 */
export function rowFullProof(text, { span = ROW_SPAN, lines = ROW_LINES, surnames = SURNAMES, ...opts } = {}) {
  if (!text) return '';
  const fits = (l) => fitsTile(l, span, lines);
  if (fits(text)) return text;
  const prize = String(text).match(PRIZE_RE);
  if (prize) {
    const noYear = `${prize[1]} the ${prize[2]}`;
    return fits(noYear) ? noYear : tileProofLine(text, { surnames, span, lines, ...opts });
  }
  const rec = String(text).match(REC_RE);
  if (rec) {
    if (COUNT_RE.test(rec[1])) return '';
    const { names, total } = splitNames(rec[1]);
    const forms = total > 1 ? [`${total} people`] : [surnames.get(names[0])].filter(Boolean);
    return forms.map((f) => `Recommended by ${f}`).find(fits) || '';
  }
  return tileProofLine(text, { surnames, span, lines, ...opts });
}
/**
 * Best of's ranked rows (Juno, round 3): the full proof line when it fits 2 lines at the row's narrowest proof span,
 * then without ", and N more …", then the prize's short name as a noun with its year ("Kirkus Prize winner, 2026", or
 * "Baillie Gifford shortlist, 2026" when that is still too long), then no line. Never clamped. 123 px: the proof span at 320 once the rank sits inline (140 px text
 * column, less the 7 px dot and 8 px gap, 2 px under for safety).
 */
// Re-measured on #687 (Chromium, built site): the proof span is 185 px at 320 and 189 px at 372 (where the rank leaves
// its column), on /best/<year> and the Best of lists alike; 183 keeps 2 px in hand. At 123 a list read "Recommended by
// 10 people" where "Recommended by Lenny Rachitsky and 9 more" fits two lines (Juno, #687).
export const BEST_SPAN = 183;
export function bestProof(text, { shortNames = SHORT, surnames = SURNAMES, span = BEST_SPAN, lines = ROW_LINES } = {}) {
  if (!text) return '';
  const bare = String(text).replace(/, and \d+ (?:more(?: prizes?| recommendations?)?|prizes?)$/, '');
  const forms = [String(text), bare];
  const prize = bare.match(PRIZE_RE);
  if (prize) {
    const base = prize[2].replace(/, .*$/, '');
    const short = (shortNames.get(prize[2]) || shortNames.get(base) || base).replace(/, .*$/, '');
    forms.push(`${short} ${NOUNS[prize[1]]}, ${prize[3]}`);
    const plain = short.replace(/ Prize$/, '');
    const names = plain !== short && plain.split(' ').length > 1 ? [short, plain] : [short];
    if (names.length > 1) forms.push(`${plain} ${NOUNS[prize[1]]}, ${prize[3]}`);
    // Then without the year (Juno, round 3): "National Book Award finalist". The prize's name is never cut further.
    for (const n of names) forms.push(`${n} ${NOUNS[prize[1]]}`);
  }
  const rec = COUNT_RE.test(bare.match(REC_RE)?.[1] || '') ? null : bare.match(REC_RE);
  if (rec) {
    // A recommendation's full names first (R3-9), then the recommenders' surnames on file (one recommender: else the
    // name's own last word), then no line.
    const { names, total } = splitNames(rec[1]);
    if (total === 1) forms.push(`Recommended by ${surnames.get(names[0]) || lastName(names[0])}`);
    if (total === 2) forms.push(`Recommended by 2 people`);
    // Three or more (the Best of lists, Nov 23): the first full name and the rest counted, then the count alone, so a
    // well-recommended book keeps its social proof on a phone (HOME-DISCOVER-V2 v2.1: "Recommended by N people"). Never
    // a bare surname with a count (Juno, #679).
    if (total > 2) {
      forms.push(`Recommended by ${names[0]} and ${total - 1} more`);
      forms.push(`Recommended by ${total} people`);
    }
  }
  return forms.find((f) => fitsTile(f, span, lines)) || '';
}

/** ` class="t4"` on the proof span when it takes 4 lines. */
export const tileProofClass = (p) => (p.lines > TILE_LINES ? ` class="t${p.lines}"` : '');

function tileProofLine(text, { shortNames = SHORT, surnames = SURNAMES, checked = CHECKED_PRIZES, span = TILE_SPAN, lines = TILE_LINES } = {}) {
  if (!text) return '';
  // A best-of row's ", and 1 more prize" (gallery-best withMore) stays when it fits; else the line before it, shortened
  // as its own kind is (recommenders now lead, so a prize can stand behind a name: PEOPLE-AND-LISTS §4).
  const more = String(text).match(/^(.+), and \d+ (?:more(?: prizes?| recommendations?)?|prizes?)$/);
  if (more) return fitsTile(text, span, lines) ? text : tileProofLine(more[1], { shortNames, surnames, checked, span, lines });
  const prize = String(text).match(PRIZE_RE);
  if (prize) {
    // A tile names the prize, not its category or year (Juno, polish PL18): "Won the LA Times Book Prize", never
    // "…, Current Interest". The full line stays on the book page and in data-proof, so the claim stays whole there.
    const base = prize[2].replace(/, .*$/, '');
    const short = (shortNames.get(prize[2]) || shortNames.get(base) || base).replace(/, .*$/, '');
    // Two lines at most where a form fits (PL18a): "Finalist for the National Book Award" takes three, so it reads
    // "National Book Award finalist", the same claim. A name too long for either keeps the verb form.
    const verbForm = `${prize[1]} the ${short}`;
    const nounForm = `${short} ${NOUNS[prize[1]]}`;
    const line = fitsTile(verbForm, span, 2) || !fitsTile(nounForm, span, 2) ? verbForm : nounForm;
    if (!fitsTile(line, span, checked.has(prize[2]) ? lines + 1 : lines)) throw new Error(`proof doesn't fit ${lines} lines at ${span} px: "${line}" (from "${text}")`);
    return line;
  }
  // A like list's prize reason (SPEC-LIST-PAGES §2.2) takes the prize's short name on file, as a prize line does.
  const also = String(text).match(/^Also recognized by the (.+)$/);
  if (also && shortNames.get(also[1])) return fit(`Also recognized by the ${shortNames.get(also[1])}`, span, lines);
  const rec = String(text).match(REC_RE);
  if (rec && COUNT_RE.test(rec[1])) return fit(text, span, lines); // "Recommended by 6 people" (PEOPLE-AND-LISTS §4)
  if (rec) {
    const { names, total } = splitNames(rec[1]);
    // The names are the proof (Juno, #687): the full line when it fits; one recommender then by surname (on file, else the
    // name's own last word); two or more then the count, never a bare surname with a count.
    const forms = [rec[1]];
    if (total === 1) forms.push(surnames.get(names[0]) || lastName(names[0]));
    else {
      if (total > 2 && names.length > 1) forms.push(`${names[0]} and ${total - 1} more`);
      forms.push(`${total} people`);
    }
    // A browser breaks a hyphenated surname after its hyphen ("Mayer-Schönberger"), so measure it that way.
    const fitsHy = (l) => fitsTile(l, span, lines) || fitsTile(l.replace(/(\p{L})-(?=\p{L})/gu, '$1- '), span, lines);
    const line = forms.filter(Boolean).map((f) => `Recommended by ${f}`).find(fitsHy);
    if (!line) throw new Error(`proof doesn't fit ${lines} lines at ${span} px: "${text}"`);
    return line;
  }
  return fit(text, span, lines);
}

function fit(text, span = TILE_SPAN, lines = TILE_LINES) {
  if (!fitsTile(text, span, lines)) throw new Error(`proof doesn't fit ${lines} lines at ${span} px and has no short form on file: "${text}"`);
  return text;
}

const SHORT = readShortNames();
const CHECKED_PRIZES = readCheckedPrizes();
const SURNAMES = readSurnames();

// `node scripts/tile-proof.mjs`: every prize and status in recognitions.tsv, and every register name, that has no tile
// line that fits yet (Theo: add or shorten its row in prize-short-names.tsv, or its surname in people.jsonl).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const VERB_OF = { winner: 'Won', finalist: 'Finalist for', shortlist: 'Shortlisted for', longlist: 'Longlisted for' };
  const seen = new Set();
  let misses = 0;
  for (const r of readTsv(join(root, 'data/catalog/recognitions.tsv'))) {
    const verb = VERB_OF[r.status];
    if (!verb || seen.has(`${verb}|${r.prize}`)) continue;
    seen.add(`${verb}|${r.prize}`);
    try {
      tileProof(`${verb} the ${r.prize}, ${r.year || 2000}`);
    } catch {
      misses += 1;
      console.log(`prize\t${r.prize}\t${verb}\t${SHORT.get(r.prize) || '(no short name)'}`);
    }
  }
  for (const line of readFileSync(join(root, 'data/evidence/published/people.jsonl'), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const p = JSON.parse(line);
    try {
      tileProof(`Recommended by ${p.name}`);
    } catch {
      misses += 1;
      console.log(`person\t${p.name}\t${p.person_id}\t${SURNAMES.get(p.name) || '(no surname)'}`);
    }
  }
  console.log(`${misses} without a tile line that fits 3 lines at 140 px`);
  process.exitCode = misses ? 1 : 0;
}

// Tile bylines (Juno, WS-63 N2-pre-1, option B): never an ellipsis. The byline row reserves 1 line at 15 px and grows
// to 2 when a rail needs it, clamped at 2, on the same subgrid as the proof. Full names show whenever they fit 2 lines;
// past that the tile gets the longest true short form that fits: without middle initials, then surnames ("Banerjee and
// Duflo"), then "Banerjee and 1 more", then the first surname. The title attribute keeps the full line.
// Where it breaks (Juno): between authors first, then between given names and surname, never inside a name, except a
// hyphenated surname at its own hyphen. Each name that fits a line is one no-wrap span; a name that doesn't is two
// (given names, surname); a surname wider than a line keeps only its hyphen as a break.
/** 130 px at 15 px (2 px under the 132 tile, the 320 Grid view: on 156 names the tables erred up to 1.9 px narrow). */
export const BYLINE_SPAN = (130 * 14) / 15;
/** The byline row grows to 2 lines, never more. */
export const BYLINE_LINES = 2;
const SUFFIX = /^(?:jr\.?|sr\.?|ii|iii|iv)$/i;
const FONT_WIDTHS = FONTS.map(widthIn);
const widest = (s) => Math.max(...FONT_WIDTHS.map((w) => w(s)));

/** Theo's author surnames (name -> surname) for names the last word gets wrong ("Black Elk"), only rows with a source. */
export function readAuthorSurnames(path = join(root, 'data/catalog/author-surnames.tsv')) {
  return new Map(readTsv(path).filter((r) => r.name && r.surname && r.source_url).map((r) => [r.name, r.surname]));
}
const AUTHOR_SURNAMES = readAuthorSurnames();

/** "A, B and C" / "A & B" / "A; B" -> names; a ", Jr." stays on its own name. */
export function authorNames(by) {
  return String(by || '')
    .split(/\s*(?:;|&|\band\b)\s*|,(?!\s*(?:Jr|Sr|II|III|IV)\b)\s*/i)
    .map((x) => x.trim())
    .filter((x) => x && !SUFFIX.test(x.replace(/,/g, '')));
}

/** "Abhijit V. Banerjee" -> "Banerjee"; "Vincent van Gogh" -> "van Gogh"; a "Jr." is skipped; Theo's file wins. */
export function authorSurname(name, surnames = AUTHOR_SURNAMES) {
  if (surnames.has(name)) return surnames.get(name);
  const words = name.replace(/,/g, '').split(/\s+/).filter((w) => !SUFFIX.test(w));
  let i = words.length - 1;
  while (i > 1 && /^(?:van|von|der|den|ter)$/i.test(words[i - 1])) i -= 1;
  return words.slice(i).join(' ');
}

/** "Abhijit V. Banerjee" -> "Abhijit Banerjee", "Martin Luther King Jr." -> "Martin Luther King": no middle initials or
 *  suffix (a true form, nothing invented). */
const noInitials = (name) => {
  const w = name.replace(/,/g, '').split(/\s+/).filter((x) => !SUFFIX.test(x));
  return w.filter((x, i) => i === 0 || i === w.length - 1 || !/^(?:[A-Z]\.)+$/.test(x)).join(' ');
};

/** One name as layout pieces: [{ t, nb }] where nb is a no-wrap span; `glue` joins a piece with no space before it. */
function namePieces(name, span, surnames) {
  if (widest(name) <= span) return [{ t: name, nb: true }];
  // Given names, then the surname with any suffix after it ("King, Jr."): the break between them is the only one.
  const sur = authorSurname(name, surnames);
  const at = name.lastIndexOf(sur);
  const given = at > 0 ? name.slice(0, at).trim() : '';
  const last = at >= 0 ? name.slice(at) : name;
  const out = [];
  if (given) out.push(...(widest(given) <= span ? [{ t: given, nb: true }] : given.split(/\s+/).map((t) => ({ t, nb: false }))));
  if (widest(last) <= span) out.push({ t: last, nb: true });
  else last.split(/(?<=-)|\s+/).forEach((t, i) => out.push({ t, nb: true, glue: i > 0 && !/\s/.test(last[last.indexOf(t) - 1] || '') }));
  return out;
}

/** A form's pieces: names joined by "and" (which goes with the next name), or the first name and "and N more". */
function formPieces(names, tail, span, surnames) {
  const out = [];
  names.forEach((n, i) => {
    if (i) out.push({ t: 'and', nb: false, join: true }); // held to the next name by a no-break space (R3-29)
    out.push(...namePieces(n, span, surnames));
  });
  if (tail) out.push(...tail.split(' ').map((t) => ({ t, nb: false })));
  return out;
}

/** The pieces as they wrap: a join ("and") and the piece after it are one, as the no-break space between them makes them. */
const held = (pieces) =>
  pieces.reduce((out, p) => {
    const prev = out[out.length - 1];
    if (prev?.join) out[out.length - 1] = { ...p, t: `${prev.t} ${p.t}` };
    else out.push(p);
    return out;
  }, []);

/** Lines the pieces wrap to at `span` in the wider tile font; a piece wider than the line is overflow. */
function pieceLines(pieces, span) {
  return Math.max(
    ...FONT_WIDTHS.map((width) => {
      let lines = 0;
      let line = '';
      for (const p of held(pieces)) {
        if (width(p.t) > span) return Infinity;
        const next = line ? `${line}${p.glue ? '' : ' '}${p.t}` : p.t;
        if (line && width(next) > span) {
          lines += 1;
          line = p.t;
        } else line = next;
      }
      return lines + (line ? 1 : 0);
    }),
  );
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// What goes before piece i: nothing for a glued piece, a no-break space after a join, else a space (R3-29: a name wraps
// between its words, so it is never cut at a tile's edge, and never starts a line without its "and").
const gap = (pieces, i) => (!i || pieces[i].glue ? '' : pieces[i - 1].join ? '\u00a0' : ' ');
const render = (pieces) => pieces.map((p, i) => `${gap(pieces, i)}${escHtml(p.t)}`).join('');

/**
 * The byline a tile shows for `by`: { text, html, parts }, plain text that wraps between words. Throws when not even the first surname
 * fits 2 lines, so the build fails rather than clips.
 */
export function tileByline(by, { surnames = AUTHOR_SURNAMES, span = BYLINE_SPAN } = {}) {
  const names = authorNames(by);
  if (!names.length) return { text: '', html: '', parts: [] };
  const sur = names.map((n) => authorSurname(n, surnames));
  const short = names.map(noInitials);
  const n = names.length;
  const forms =
    n === 1
      ? [[[names[0]]], [[short[0]]], [[sur[0]]]]
      : n === 2
        ? [[names], [short], [sur], [[sur[0]], 'and 1 more'], [[sur[0]]]]
        : [[[names[0]], `and ${n - 1} more`], [[short[0]], `and ${n - 1} more`], [[sur[0]], `and ${n - 1} more`], [[sur[0]]]];
  for (const [ns, tail] of forms) {
    const pieces = formPieces(ns, tail, span, surnames);
    if (pieceLines(pieces, span) <= BYLINE_LINES) return { text: pieces.map((p, i) => `${gap(pieces, i)}${p.t}`).join(''), html: render(pieces), parts: pieces.map((p, i) => [gap(pieces, i) === ' ' ? ' ' : '', p.join ? `${p.t}\u00a0` : p.t, 0]) };
  }
  throw new Error(`tile byline doesn't fit 2 lines: "${by}"`);
}

// Tile titles (Juno, WS-63 N3-1): never an ellipsis, never a smaller step. The title row (.card h3, 600 16/22) reserves 2
// lines and grows to 3 when a rail needs it, on the tile subgrid. A tile shows the main title: the part before a colon,
// without a trailing "(…)". A main title that won't fit 3 lines takes Theo's sourced short title
// (data/catalog/short-titles.tsv: title, short_title, source_url, status), a form in established use (publisher,
// library uniform title, series listing), never one made up here. A long title Theo has checked and found no short form
// for (status "checked, no short form", short_title empty) may take 4 or 5 lines (class "t4" / "t5"). A single word wider than the tile
// breaks only where data/catalog/title-breaks.tsv puts a soft hyphen at a morpheme boundary ("Super|Freakonomics").
// Anything else fails the build rather than clip. The h3's title attribute keeps the full title.
const TITLE_FONTS = Object.values(JSON.parse(readFileSync(join(root, 'data/tile-title-glyphs.json'), 'utf8')).fonts).map((f) => f.w);
/** 130 px: 2 px under the narrowest tile (132, the 320 Grid view). At 138 on 1,470 titles in both fonts the tables
 * never under-counted Chromium's lines. */
export const TITLE_SPAN = 130;
export const TITLE_LINES = 3;
/** The most a checked long title may take (Juno: 4, then 5 for the few that need it). */
export const TITLE_LINES_MAX = 5;
const SHY = '\u00AD';

/** Lines a tile title wraps to at `span` px in the wider tile font, breaking at spaces, after a hyphen or dash, and at a
 *  soft hyphen (measured as "- ", so a break there counts its hyphen). */
export function titleLines(text, span = TITLE_SPAN) {
  const t = String(text).replace(/([-–—])(?=\S)/g, '$1 ').replace(new RegExp(SHY, 'g'), '- ');
  return Math.max(...TITLE_FONTS.map((g) => wrapLines(t, span, (s) => [...s].reduce((n, ch) => n + (g[ch] ?? 10), 0))));
}

/** Theo's status for a long title he checked and found no established short form for. */
export const NO_SHORT_FORM = 'checked, no short form';
/** Theo's short-title rows: title -> { short, checked }, only rows with a source. */
export function readShortTitles(path = join(root, 'data/catalog/short-titles.tsv')) {
  return new Map(
    readTsv(path)
      .filter((r) => r.title && r.source_url && (r.short_title || r.status === NO_SHORT_FORM))
      .map((r) => [r.title, { short: r.short_title || '', checked: r.status === NO_SHORT_FORM }]),
  );
}
/** Soft-hyphen points for words wider than a tile: word -> the word with "|" at each allowed break. */
export function readTitleBreaks(path = join(root, 'data/catalog/title-breaks.tsv')) {
  return new Map(readTsv(path).filter((r) => r.word && r.breaks && r.breaks.replace(/\|/g, '') === r.word).map((r) => [r.word, r.breaks]));
}
const SHORT_TITLES = readShortTitles();
const TITLE_BREAKS = readTitleBreaks();

/** "Sapiens: A Brief History" -> "Sapiens"; "The End of Everything (Astrophysically Speaking)" -> "The End of Everything". */
export const tileMainTitle = (title) =>
  String(title || '')
    .split(/\s*:\s/)[0]
    .replace(/\s*\([^()]*\)\s*$/, '')
    .trim();

const withBreaks = (text, breaks) => text.split(' ').map((w) => (breaks.has(w) ? breaks.get(w).replace(/\|/g, SHY) : w)).join(' ');

/** The title a tile shows: { text, lines } (lines > 3 only for a checked long title). Throws when nothing on file fits. */
export function tileTitle(title, { shortTitles = SHORT_TITLES, breaks = TITLE_BREAKS, span = TITLE_SPAN } = {}) {
  if (!title) return { text: '', lines: 0 };
  const main = withBreaks(tileMainTitle(title) || String(title), breaks);
  const n = titleLines(main, span);
  if (n <= TITLE_LINES) return { text: main, lines: n };
  const row = shortTitles.get(title) || shortTitles.get(tileMainTitle(title));
  if (row?.short) {
    const short = withBreaks(row.short, breaks);
    if (titleLines(short, span) <= TITLE_LINES) return { text: short, lines: titleLines(short, span) };
  }
  if (row?.checked && !row.short && n <= TITLE_LINES_MAX) return { text: main, lines: n };
  throw new Error(`tile title takes ${n} lines and has no short title (or checked long row) on file: "${title}"`);
}

/** The h3's class for a title: "t4" or "t5" for a checked long title, else none. */
export const tileTitleClass = (t) => (t.lines > TITLE_LINES ? ` class="t${t.lines}"` : '');

/**
 * A Best of row's proof line from 600 px up (Juno on #679): the whole line when it fits; two or more recommenders read "Recommended by {full name}
 * and N more" when that fits the row's 2 lines, else "Recommended by N people"; never a bare surname with a count.
 * Anything else takes the row's usual line (`fallback`).
 */
export function bestRowProof(text, fallback, { span = ROW_SPAN, lines = ROW_LINES } = {}) {
  const rec = String(text || '').match(REC_RE);
  if (!rec) return fallback;
  const { names, total } = splitNames(rec[1]);
  if (total < 2) return fallback;
  if (fitsTile(text, span, lines)) return text;
  const full = `Recommended by ${names[0]} and ${total - 1} more`;
  return fitsTile(full, span, lines) ? full : `Recommended by ${total} people`;
}
