// Covers never blank (sprint 3, Juno's DIRECTION.md §4). A book with no verified cover, or a cover that fails to
// load, shows a typographic block in its subject's dark tone: the title, a hairline, the author's surname. Drawn in
// HTML and CSS (cover.css rules in gallery.css and reading-room.css), never an image, never the real jacket.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The 13 subjects' tones (same in light and dark); text on them is #f4f4f0, AA on each. */
export const TONES = {
  history: '#3a3f5a',
  lives: '#4a3c52',
  society: '#2f4a4a',
  politics: '#44303d',
  economics: '#2c4a3b',
  nature: '#34492f',
  science: '#234059',
  technology: '#333a44',
  health: '#2d4c55',
  mind: '#3e3d5e',
  philosophy: '#2b2b38',
  arts: '#4a3838',
  business: '#3a4651', // WS-46: its own tone, never Economics' (Juno, DIRECTION §4)
};
// Ids older ingests and the topic list use, onto the 12 (as gallery-subject.mjs SUBJECT_OF).
const ALIAS = { biography: 'lives', thinking: 'mind', religion: 'philosophy', stoics: 'philosophy', craft: 'arts', travel: 'nature' };
export const NO_SUBJECT = 'none'; // #2b2b38, the same as philosophy

export const subjectKey = (id) => {
  const s = ALIAS[id] || id;
  return TONES[s] ? s : null;
};

const key = (t) =>
  String(t || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

let byTitle = null;
/** Title → subject, from the catalog (data/catalog/works.jsonl), read once per build. */
function titles() {
  if (byTitle) return byTitle;
  byTitle = new Map();
  const file = join(fileURLToPath(new URL('..', import.meta.url)), 'data', 'catalog', 'works.jsonl');
  if (!existsSync(file)) return byTitle;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const w = JSON.parse(line);
      const s = subjectKey(w.subjects?.home);
      if (s && w.title && !byTitle.has(key(w.title))) byTitle.set(key(w.title), s);
    } catch {}
  }
  return byTitle;
}

/** The tone class for a row: its own subject when it carries one, else the catalog's subject for its title. */
export function toneOf(r = {}) {
  const own = subjectKey(r.subject) || subjectKey(r.subjects?.home) || subjectKey(r.topic);
  return `cvt-${own || titles().get(key(r.title)) || NO_SUBJECT}`;
}

/** "Mary Beard" → "Beard"; the first author of "A and B" or "A, B"; a trailing "Jr."/"III" is skipped. */
export function surnameOf(by) {
  const first = String(by || '')
    .split(/\s*(?:,|&|\band\b|;)\s*/)[0]
    .trim();
  const parts = first.split(/\s+/).filter((p) => !/^(?:jr\.?|sr\.?|ii|iii|iv)$/i.test(p));
  return parts.at(-1) || '';
}

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The title's size on a typeset cover (Juno, WS-63 N2-pre-2): a fixed scale of three steps in container units of the
 * cover's width, L 15cqi, M 11.5cqi, S 9cqi (21, 16 and 12.6 px at the 140 tile). The cover shows the main title (the
 * part before a colon) at the largest step that wraps to 5 lines or fewer inside the 80cqi text box without splitting a
 * word; when not even S does, S with hyphens. Measured with the glyph tables of both cover fonts (data/cover-glyphs.json)
 * at 98% of the box, so the browser never needs more room than the build gave it.
 */
export const COVER_STEPS = [
  ['cv-l', 15],
  ['cv-m', 11.5],
  ['cv-s', 9],
];
export const COVER_LINES = 5;
const COVER_BOX = 80 * 0.98;
const COVER_FONTS = (() => {
  try {
    const here = fileURLToPath(new URL('.', import.meta.url));
    return Object.values(JSON.parse(readFileSync(join(here, '../data/cover-glyphs.json'), 'utf8')).fonts).map((f) => f.w);
  } catch {
    return [];
  }
})();
const EM_UNKNOWN = 0.75; // a glyph the tables lack: wide enough to err toward the next step down

/** "Sapiens: A Brief History of Humankind" -> "Sapiens". */
export const mainTitle = (title) => String(title || '').split(/\s*:\s/)[0].trim();

/**
 * A small tile's one letter (UX-27, Juno): the short title's first character after a leading article, so The Guns of
 * August shows "G" and 1491 shows "1". Drawn only where a box is under 96 px; the row beside it names the book.
 */
export const coverInitial = (title) => {
  const t = mainTitle(title).replace(/^(?:the|a|an)\s+/i, '').replace(/^[^\p{L}\p{N}]+/u, '');
  return ([...t][0] || '').toLocaleUpperCase('en-US');
};

/** Lines `text` wraps to at `size` cqi in the wider cover font, breaking only at spaces; Infinity if a word won't fit. */
export function coverLines(text, size) {
  const words = String(text).split(/\s+/).filter(Boolean);
  return Math.max(
    0,
    ...COVER_FONTS.map((em) => {
      // The build's typography pass may turn ' into ’ (and " into “ ”) after this runs: each counts as the wider.
      const q = (ch) => (/['’‘]/.test(ch) ? Math.max(em["'"] ?? 0, em['’'] ?? 0, em['‘'] ?? 0) : /["“”]/.test(ch) ? Math.max(em['"'] ?? 0, em['“'] ?? 0, em['”'] ?? 0) : undefined);
      const w = (s) => [...s].reduce((n, ch) => n + (q(ch) || em[ch] || EM_UNKNOWN), 0) * size;
      let lines = 0;
      let line = '';
      for (const word of words) {
        if (w(word) > COVER_BOX) return Infinity;
        const next = line ? `${line} ${word}` : word;
        if (line && w(next) > COVER_BOX) {
          lines += 1;
          line = word;
        } else line = next;
      }
      return lines + (line ? 1 : 0);
    }),
  );
}

/**
 * A cover that needs hyphens (cv-hy): each run of letters that can't fit the cover's width on its own, even after
 * breaking at the hyphens it already has, gets a soft hyphen at every point with 3 letters either side (app PR 268), so
 * it breaks at the last point that fits with a real hyphen, even in a browser with no hyphenation dictionary. Runs
 * that fit are left alone, so "Counter-Revolution" still breaks at its own hyphen. `fits` defaults to the S step's measure.
 */
export const softHyphens = (text, fits = (run) => coverLines(run, COVER_STEPS.at(-1)[1]) !== Infinity) =>
  String(text).replace(/\p{L}{10,}/gu, (word) =>
    fits(word) ? word : [...word].map((c, i, ch) => (i >= 3 && i <= ch.length - 3 ? `\u00AD${c}` : c)).join(''),
  );

/**
 * A small cover's fit class (R3-93 follow-up, Juno): where the title's longest unbreakable word would not fit the small
 * tiers' sizes, " cv-wN" names the largest whole cqi N (8 to 16) at which it fits, so cover-box.css steps that title
 * down instead of clipping it or splitting the word; in a box under 800/N px even the 8 px floor is too big, so the
 * cover shows the title-block mark instead (Juno). Words a cv-hy title carries soft hyphens in can break; they don't count.
 */
export function coverFit(title) {
  const step = coverStep(title);
  const t = step.includes('cv-hy') ? softHyphens(mainTitle(title)) : mainTitle(title);
  const runs = t.split(/[\s\-\u2010\u2013\u2014/]+/).filter((r) => r && !r.includes('\u00AD'));
  if (!runs.length || !COVER_FONTS.length) return '';
  // As coverLines: the typography pass may turn ' into ’ (and " into “ ”) after this runs, so each counts as the wider.
  const q = (f, ch) => (/['’‘]/.test(ch) ? Math.max(f["'"] ?? 0, f['’'] ?? 0, f['‘'] ?? 0) : /["“”]/.test(ch) ? Math.max(f['"'] ?? 0, f['“'] ?? 0, f['”'] ?? 0) : undefined);
  const em = Math.max(...COVER_FONTS.map((f) => Math.max(...runs.map((r) => [...r].reduce((n, ch) => n + (q(f, ch) || f[ch] || EM_UNKNOWN), 0)))));
  const n = Math.floor(COVER_BOX / em);
  return n < 17 ? ` cv-w${Math.max(8, n)}` : '';
}

/** The class for a title's step: "cv-l", "cv-m", "cv-s", or "cv-s cv-hy" when S needs hyphens to fit. */
export function coverStep(title) {
  const t = mainTitle(title);
  for (const [cls, size] of COVER_STEPS) if (coverLines(t, size) <= COVER_LINES) return cls;
  return 'cv-s cv-hy';
}

/**
 * The typographic block, under the image when there is one (aria-hidden), or standing in for it (role="img").
 * `cls` is the box's own class list (".cov" in the Gallery, so its sizing rules still apply).
 */
export function coverBox({ src, title, by, tone, width = 184, priority = false, eager = false, cls = 'cv-box', imgCls = 'cv' }) {
  const block = (attrs) =>
    `<span class="cv-none"${attrs}><b class="${coverStep(title)}${coverFit(title)}">${esc(coverStep(title).includes('cv-hy') ? softHyphens(mainTitle(title)) : mainTitle(title))}</b>${surnameOf(by) ? `<i>${esc(surnameOf(by))}</i>` : ''}${coverInitial(title) ? `<em class="cv-ini">${esc(coverInitial(title))}</em>` : ''}</span>`;
  if (!src) return `<span class="${cls} ${tone}" role="img" aria-label="${esc(title)}">${block(' aria-hidden="true"')}</span>`;
  const h = Math.round(width * 1.5);
  const load = priority ? ' fetchpriority="high"' : eager ? '' : ' loading="lazy"';
  return `<span class="${cls} ${tone}">${block(' aria-hidden="true"')}<img class="${imgCls}" src="${esc(src)}" alt="Cover of ${esc(title)}" width="${width}" height="${h}"${load} decoding="async" /></span>`;
}

/** The CSS for the tones, one rule a subject (appended to gallery.css and reading-room.css by hand; a test keeps them in step). */
export const toneCss = () =>
  [...Object.entries(TONES), [NO_SUBJECT, '#2b2b38']].map(([k, v]) => `.cvt-${k}{background:${v}}`).join('\n');

/** A tile's author (SPEC-SHELL §7.2): the first author, "and others" when there are more. */
export const firstAuthor = (by) => {
  const names = String(by || '').split(/\s*(?:,|;|&|\band\b)\s*/).map((x) => x.trim()).filter((x) => x && !/^(?:jr\.?|sr\.?|ii|iii|iv)$/i.test(x));
  return names.length > 1 ? `${names[0]} and others` : names[0] || '';
};
