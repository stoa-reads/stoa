// Covers never blank, in the browser (sprint 3, DIRECTION §4): the same box scripts/cover-tone.mjs builds at
// build time, for rows drawn here (search results). The subject's dark tone, the title, a hairline, the surname;
// the real cover on top when there is one (site.js fades it in, and takes it away if it fails).

const TONES = new Set(['history', 'lives', 'society', 'politics', 'economics', 'nature', 'science', 'technology', 'health', 'mind', 'philosophy', 'arts', 'business']);
const ALIAS = { biography: 'lives', thinking: 'mind', religion: 'philosophy', stoics: 'philosophy', craft: 'arts', travel: 'nature' };

/**
 * An index row's cover (scripts/index.mjs coverToken) as an image URL, or '': an Open Library cover id,
 * or g<zoom>:<volume id> for a Google Books jacket at its checked zoom, rebuilt here (scripts/covers.mjs).
 */
export const coverSrc = (token = '') =>
  /^[1-9]\d{0,9}$/.test(token)
    ? `https://covers.openlibrary.org/b/id/${token}-M.jpg?default=false`
    : /^g[12]:[A-Za-z0-9_-]{6,20}$/.test(token)
      ? `https://books.google.com/books/content?id=${token.slice(3)}&printsec=frontcover&img=1&zoom=${token[1]}`
      : '';

/** "cvt-history" for a book whose first known subject is History; "cvt-none" with none. */
export const toneClass = (subjects = []) => {
  for (const s of subjects) {
    const k = ALIAS[s] || s;
    if (TONES.has(k)) return `cvt-${k}`;
  }
  return 'cvt-none';
};

/** "Mary Beard" → "Beard": the first author's surname, skipping Jr./Sr./II/III/IV. */
export const surnameOf = (by) => {
  const first = String(by || '')
    .split(/\s*(?:,|&|\band\b|;)\s*/)[0]
    .trim();
  const parts = first.split(/\s+/).filter((p) => !/^(?:jr\.?|sr\.?|ii|iii|iv)$/i.test(p));
  return parts.at(-1) || '';
};

/** "Sapiens: A Brief History" -> "Sapiens": the cover shows the main title (as cover-tone.mjs mainTitle). */
export const mainTitle = (title) => String(title || '').split(/\s*:\s/)[0].trim();

/** A small tile's one letter (UX-27, as cover-tone.mjs coverInitial): the first character after a leading article. */
export const coverInitial = (title) => {
  const t = mainTitle(title).replace(/^(?:the|a|an)\s+/i, '').replace(/^[^\p{L}\p{N}]+/u, '');
  return ([...t][0] || '').toLocaleUpperCase('en-US');
};

/**
 * The title's size step (Juno, WS-63 N2-pre-2; cover-tone.mjs coverStep measures glyphs at build). The rows drawn
 * here are 56 px or hidden, where the title is hidden anyway, so this estimates at 0.62em a letter, wider than any
 * glyph the build tables hold on average: the largest of L 15, M 11.5, S 9cqi that wraps to 5 lines in 80cqi.
 */
export const coverStep = (title) => {
  const words = mainTitle(title).split(/\s+/).filter(Boolean);
  for (const [cls, size] of [['cv-l', 15], ['cv-m', 11.5], ['cv-s', 9]]) {
    const w = (s) => [...s].length * 0.62 * size;
    if (words.some((x) => w(x) > 78.4)) continue;
    let lines = 0;
    let line = '';
    for (const x of words) {
      const next = line ? `${line} ${x}` : x;
      if (line && w(next) > 78.4) {
        lines += 1;
        line = x;
      } else line = next;
    }
    if (lines + (line ? 1 : 0) <= 5) return cls;
  }
  return 'cv-s cv-hy';
};

/**
 * A cover that needs hyphens (cv-hy): each run of letters that can't fit the cover's width on its own, even after
 * breaking at the hyphens it already has, gets a soft hyphen at every point with 3 letters either side (app PR 268), so
 * it breaks at the last point that fits with a real hyphen, even in a browser with no hyphenation dictionary. Runs
 * that fit are left alone, so "Counter-Revolution" still breaks at its own hyphen. `fits` estimates at 0.62em a letter at S (as coverStep).
 */
export const softHyphens = (text, fits = (run) => [...run].length * 0.62 * 9 <= 78.4) =>
  String(text).replace(/\p{L}{10,}/gu, (word) =>
    fits(word) ? word : [...word].map((c, i, ch) => (i >= 3 && i <= ch.length - 3 ? `\u00AD${c}` : c)).join(''),
  );

/** As cover-tone.mjs coverFit, at 0.62em a letter: " cv-wN" when the longest unbreakable word needs a smaller small-cover title. */
export const coverFit = (title) => {
  const step = coverStep(title);
  const t = step.includes('cv-hy') ? softHyphens(mainTitle(title)) : mainTitle(title);
  const runs = t.split(/[\s\-\u2010\u2013\u2014/]+/).filter((r) => r && !r.includes('\u00AD'));
  if (!runs.length) return '';
  const n = Math.floor(78.4 / (Math.max(...runs.map((r) => [...r].length)) * 0.62));
  return n < 17 ? ` cv-w${Math.max(8, n)}` : '';
};

/** The box as an element. `cls` is the box's own classes ("cov cv-box" in Gallery rows). */
export function coverBox({ src, title, by, subjects, width = 56, cls = 'cv-box', alt = null }) {
  const box = document.createElement('span');
  box.className = `${cls} ${toneClass(subjects)}`;
  const block = document.createElement('span');
  block.className = 'cv-none';
  block.setAttribute('aria-hidden', 'true');
  const b = document.createElement('b');
  b.className = coverStep(title) + coverFit(title);
  b.textContent = b.className.includes('cv-hy') ? softHyphens(mainTitle(title)) : mainTitle(title);
  block.append(b);
  const surname = surnameOf(by);
  if (surname) {
    const i = document.createElement('i');
    i.textContent = surname;
    block.append(i);
  }
  const ini = coverInitial(title);
  if (ini) block.append(Object.assign(document.createElement('em'), { className: 'cv-ini', textContent: ini }));
  box.append(block);
  if (src)
    box.append(
      Object.assign(document.createElement('img'), {
        className: 'cv',
        src,
        alt: alt ?? `Cover of ${title}`,
        width,
        height: Math.round(width * 1.5),
        loading: 'lazy',
        decoding: 'async',
      }),
    );
  else {
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', title);
  }
  return box;
}
