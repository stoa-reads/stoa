// The sub-genre row on phones (Juno, #658): one line that scrolls sideways on every genre, with the page gutter at
// both ends, snap points, 44 px targets and no visible scrollbar; desktop keeps the wrapped row.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GALLERY_ONLY } from './mode.mjs';

const css = fs.readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('../site/gallery.js', import.meta.url), 'utf8');
const phone = css.slice(css.indexOf('@media (max-width: 599px) {\n  .opener > div'));

test('on phones the sub-genre row is one scroller with the gutter at both ends', () => {
  assert.ok(phone.length > 0, 'the phone block follows the row rules');
  const block = phone.slice(0, phone.indexOf('\n}\n'));
  for (const rule of [/\.opener > div \{\n    min-width: 0;/, /\.g-subs \{\n    margin-inline: calc\(-1 \* var\(--gut\)\);/,
    /flex-wrap: nowrap;/, /overflow-x: auto;/, /scroll-snap-type: x proximity;/, /scroll-padding-inline: var\(--gut\);/,
    /padding-inline-start: var\(--gut\);/, /scrollbar-width: none;/, /\.g-subs ul::-webkit-scrollbar \{\n    display: none;/,
    /scroll-snap-align: start;/, /\.g-subs li:last-child \{\n    padding-inline-end: var\(--gut\);/]) assert.match(block, rule);
  assert.doesNotMatch(block, /arrow/i, 'no arrows');
  // One fade, on the leading edge, and only once the row is scrolled (Juno, after #733).
  assert.match(block, /\.g-subs ul\[data-back\] \{\n    -webkit-mask-image: linear-gradient\(to right, transparent 0, #000/);
  assert.equal((block.match(/mask-image/g) || []).length, 2, 'the leading edge only');
  // The 44 px line height stays on every item (tap targets).
  assert.match(css, /\.g-subs li \{\n  display: inline-flex;\n  align-items: baseline;\n  line-height: 44px;\n\}/);
});

test('sub-row.js places the row on phones before it first paints, without moving the page (Vera B, VB-65)', () => {
  const row = fs.readFileSync(new URL('../site/sub-row.js', import.meta.url), 'utf8');
  assert.match(row, /function subRow\(root = document\)/);
  assert.match(row, /matchMedia\('\(max-width: 599px\)'\)/);
  assert.match(row, /\n  subRow\(\);\n\}\)\(\);\n$/, 'runs as soon as it loads');
  assert.doesNotMatch(row, /^\s*(import|export)\b/m, 'a classic script, so it runs where the parser meets it');
  assert.doesNotMatch(row, /scrollIntoView|behavior: 'smooth'|window\.scroll/);
  assert.match(row, /ul\.dataset\.placed = ''/);
  assert.doesNotMatch(js, /function subRow|function place\(/, 'gallery.js no longer places the row after first paint');
  // Until it is placed, the row is unseen, and shown after 1 s whatever happens.
  assert.match(phone, /\.g-subs:has\(\[aria-current\]\) ul:not\(\[data-placed\]\) \{\n    visibility: hidden;\n    animation: g-subs-show 0s 1s forwards;/);
  assert.match(css, /@keyframes g-subs-show \{\n  to \{\n    visibility: visible;/);
});

test('genre pages load sub-row.js right after the opener, as a classic script', async () => {
  const src = fs.readFileSync(new URL('../scripts/gallery-subject.mjs', import.meta.url), 'utf8');
  // After the opener closes, not inside it, so the parser never pauses halfway through its grid (Vera B, VB-66).
  assert.match(src, /<\/div><\/section>\$\{[\s\S]{0,300}'<script src="\/sub-row\.js"><\/script>'/);
});

test('a built genre page has sub-row.js after the opener and no script inside it', { skip: GALLERY_ONLY }, () => {
  const page = fs.readFileSync(new URL('../site/subject/history/middle-east-and-islam/index.html', import.meta.url), 'utf8');
  assert.match(page, /<\/div><\/section><script src="\/sub-row\.js"><\/script>/);
  assert.doesNotMatch(page.slice(page.indexOf('class="w opener"'), page.indexOf('</section>', page.indexOf('class="w opener"'))), /<script/);
});

test('sub-row.js waits for the faces the row uses before placing it (Vera B, VB-67)', () => {
  const row = fs.readFileSync(new URL('../site/sub-row.js', import.meta.url), 'utf8');
  assert.match(row, /void ul\.scrollWidth;\n    if \(document\.fonts && document\.fonts\.status !== 'loaded'\) \{\n      document\.fonts\.ready\.then\(/);
});
