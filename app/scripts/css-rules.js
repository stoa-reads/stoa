// A small reader for Stoa's own stylesheets (no dependency): the top-level and @media rules of a sheet, each with its
// selector or prelude and where it sits in the text. Comments and strings are skipped, so a brace inside either never
// counts. It reads plain CSS only (no nesting), which is all public/ has; test/club-css.test.js checks styles.css.

/** Skips a comment or a string at i, or returns i unchanged. */
function skip(css, i) {
  if (css[i] === '/' && css[i + 1] === '*') {
    const end = css.indexOf('*/', i + 2);
    return end < 0 ? css.length : end + 2;
  }
  if (css[i] === '"' || css[i] === "'") {
    const q = css[i];
    for (let j = i + 1; j < css.length; j++) {
      if (css[j] === '\\') j++;
      else if (css[j] === q) return j + 1;
    }
    return css.length;
  }
  return i;
}

/** The index of the brace that closes the one opened just before `from`. */
function closing(css, from) {
  let depth = 1;
  for (let i = from; i < css.length;) {
    const j = skip(css, i);
    if (j !== i) {
      i = j;
      continue;
    }
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return i;
    i++;
  }
  throw new Error('unclosed {');
}

/**
 * The rules in css[from, to): { kind: 'style' | 'at', prelude, start, end, rules? } where start is the prelude's first
 * character and end is just past the closing brace (or the ;). @media and @supports blocks carry their own rules.
 */
export function readRules(css, from = 0, to = css.length) {
  const out = [];
  let i = from;
  let start = -1;
  while (i < to) {
    const j = skip(css, i);
    if (j !== i) {
      i = j;
      continue;
    }
    const c = css[i];
    if (start < 0 && !/\s/.test(c)) start = i;
    if (c === ';' && start >= 0) {
      out.push({ kind: 'at', prelude: css.slice(start, i).trim(), start, end: i + 1 });
      start = -1;
    } else if (c === '{') {
      const close = closing(css, i + 1);
      const prelude = stripComments(css.slice(start, i)).trim();
      const rule = { kind: prelude.startsWith('@') ? 'at' : 'style', prelude, start, end: close + 1 };
      if (/^@(media|supports)\b/.test(prelude)) rule.rules = readRules(css, i + 1, close);
      out.push(rule);
      start = -1;
      i = close + 1;
      continue;
    }
    i++;
  }
  return out;
}

/** The text with its comments taken out (strings kept as they are). */
export function stripComments(css) {
  let out = '';
  for (let i = 0; i < css.length;) {
    if (css[i] === '/' && css[i + 1] === '*') {
      i = skip(css, i);
      continue;
    }
    const j = skip(css, i);
    if (j !== i) {
      out += css.slice(i, j);
      i = j;
    } else out += css[i++];
  }
  return out;
}

/** One spelling for a selector, whatever its line breaks and spacing. */
export const selectorKey = (s) => s.replace(/\s+/g, ' ').trim();
