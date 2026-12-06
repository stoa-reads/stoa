// public/styles-club.css: styles.css without the rules no club page draws on its first paint, for a member opening a
// club page on stoareads.com or stoareads.app (src/share.js). The full styles.css follows it once the page is drawn
// (public/app.js pageCss), in the same place, so what the page ends with is exactly styles.css (first-visit lever 2b).
//
// A rule is left out only when all of these hold:
//   - its selector is in scripts/club-css-unused.json: a sweep of every club page at 320 to 1366 px found nothing it
//     could match, with its pseudo-classes taken out (so a wider match, never a narrower one), and that names a class
//     or id no club page had at any moment while it drew;
//   - it is not about focus, hover, a press, an open sheet, dialog, menu or popover, or a toast, which a fast tap can
//     ask for before the full sheet is in (Atlas); nor a hold, a pending or empty state, a logo, a first-time line or a
//     root or body state, which a page shows for a moment or a club the sweep never saw is in;
//   - every part of it names a class or id that no module a club page can load mentions (clubWords): so a card or
//     state the sweep never drew, such as a new club's setup steps, keeps its rules (Vera, #472);
//   - it isn't inside an @media for motion, forced colours, pointer or hover, which no sweep can see.
// Anything the list doesn't name is kept, so a new rule is never missing from a club page's first paint.
//
//   node scripts/club-css.js           writes public/styles-club.css
//   node scripts/club-css.js --check   exits 1 if it is out of date (npm run asset-version runs it; so do the tests)

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRules, selectorKey, stripComments } from './css-rules.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const SOURCE = at('../public/styles.css');
const OUT = at('../public/styles-club.css');
const UNUSED = at('./club-css-unused.json');
const PUBLIC = at('../public/');

export const KEEP = new RegExp(
  [
    // A tap, a key or an open sheet, dialog, menu or toast can come before the full sheet (Atlas).
    ':(hover|focus|focus-visible|focus-within|active|checked|popover-open|open|modal|target|placeholder-shown|user-invalid|invalid)\\b',
    '::backdrop|\\[open\\]|dialog|popover|sheet|toast|menu|modal|tooltip',
    // A state a club the sweep didn't see can be in, or a page holds for a moment while it draws.
    'hold|held|wait|pending|busy|loading|placeholder|skeleton|empty|logo|first|alone|cancel|invite',
    // Whole-page states, set on the root or body.
    '^(:root|html|body)',
  ].join('|'),
  'i',
);
const KEEP_MEDIA = /prefers-reduced-motion|forced-colors|pointer|hover|print/;

/**
 * The modules a club page can load: app.js and what it imports, and club-pages.js with everything it imports, static
 * or dynamic, and CLUB_LAZY. app.js's own lazy imports of other pages (Discover, My Shelf...) are left out.
 */
// app.js's lazy imports that a club page still draws from the club sheet: the club's own pages, and Settings' card
// (reading-page.js, off the first load since #501; its first paint on stoareads.com is the club sheet's).
const CLUB_LAZY = ['club-pages.js', 'reading-page.js'];

export function clubModules(dir = PUBLIC) {
  const seen = new Set();
  const app = resolve(dir, 'app.js');
  const walk = (f) => {
    if (seen.has(f) || !existsSync(f)) return;
    seen.add(f);
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?:(import\s*\(\s*)|(?:\bfrom|^\s*import)\s*)['"]((?:\.{1,2})?\/[^'"\s]+\.m?js)['"]/gm)) {
      const p = m[2].startsWith('/') ? resolve(dir, `.${m[2]}`) : resolve(dirname(f), m[2]);
      if (f === app && m[1] && !CLUB_LAZY.some((name) => p.endsWith(`/${name}`))) continue;
      walk(p);
    }
  };
  walk(app);
  return [...seen];
}

/** Whether a class or id name is mentioned in these sources: as a word, or after a prefix a template builds on. */
export function clubWords(sources) {
  const text = sources.join('\n');
  const words = new Set(text.match(/[A-Za-z_][\w-]*/g));
  const prefixes = [...new Set([...text.matchAll(/([A-Za-z_][\w-]*-)\$\{/g)].map((m) => m[1]))];
  return (name) => words.has(name) || prefixes.some((p) => name.startsWith(p));
}

/** A selector some part of which a club page's own code could draw. */
const mayDraw = (sel, named) =>
  sel.split(',').some((part) => [...part.matchAll(/[.#]([A-Za-z_][\w-]*)/g)].every((m) => named(m[1])));

/** The club sheet for this styles.css text, list of unused selectors and test of names the club code mentions. */
export function clubCss(css, unused, named = () => false) {
  const drop = new Set(unused);
  const out = [];
  const keepRule = (r) =>
    r.kind !== 'style' || !drop.has(selectorKey(r.prelude)) || KEEP.test(r.prelude) || mayDraw(r.prelude, named);
  for (const r of readRules(css)) {
    if (r.rules && /^@media\b/.test(r.prelude) && !KEEP_MEDIA.test(r.prelude)) {
      const kept = r.rules.filter(keepRule);
      if (kept.length) out.push(`${r.prelude} {\n${kept.map((k) => `  ${clean(css, k)}`).join('\n')}\n}`);
    } else if (keepRule(r)) out.push(clean(css, r));
  }
  return `/* Generated by scripts/club-css.js from styles.css. Do not edit: run \`npm run asset-version\`. */\n${out.join('\n')}\n`;
}

/** A rule's text with its comments out and its lines trimmed. */
const clean = (css, r) =>
  stripComments(css.slice(r.start, r.end))
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

const clubSources = () => [
  ...clubModules().map((f) => readFileSync(f, 'utf8')),
  readFileSync(resolve(PUBLIC, 'index.html'), 'utf8'),
];
export const clubCssNow = () =>
  clubCss(readFileSync(SOURCE, 'utf8'), JSON.parse(readFileSync(UNUSED, 'utf8')), clubWords(clubSources()));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = clubCssNow();
  let now = '';
  try {
    now = readFileSync(OUT, 'utf8');
  } catch {}
  if (process.argv.includes('--check')) {
    if (now !== text) {
      console.error('public/styles-club.css is out of date: run npm run asset-version');
      process.exit(1);
    }
  } else if (now !== text) writeFileSync(OUT, text);
}
