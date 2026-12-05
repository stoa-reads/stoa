// A member's rating in laurels (SPEC-STOA-GRADE, update 18:30 Nov 15; laurels replace stars): five whole
// laurels with their words, a radiogroup named "Rate it", and the confirmation (Vera R2) with Undo before it folds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WORDS, shownLaurels, ratingWords, laurelName, valueText, yourRating, STEP } from '../shared/onboarding/stars.js';

test('five whole laurels, each with its words; "Not for me" is never a rating word', () => {
  assert.equal(STEP, 1);
  assert.deepEqual(Object.values(WORDS), ['Didn’t like it', 'It was all right', 'Liked it', 'Really liked it', 'Loved it']);
  assert.ok(!Object.values(WORDS).includes('Not for me'));
  assert.equal(laurelName(1), '1 laurel, Didn’t like it');
  assert.equal(laurelName(5), '5 laurels, Loved it');
  assert.equal(valueText(0), 'Not rated');
});

test('an old half rating keeps its value, rates again from the next whole laurel up, and says what it draws', () => {
  assert.equal(shownLaurels(3.5), 4);
  assert.equal(shownLaurels(0.5), 1);
  assert.equal(shownLaurels(4), 4);
  assert.equal(ratingWords(3.5), '3½ laurels');
  assert.equal(yourRating(3.5), 'Your rating: 3½ laurels (only you)');
  assert.equal(yourRating(4), 'Your rating: Really liked it (only you)');
  assert.equal(yourRating(null), '');
});

test('the prompt is a "Rate it" radiogroup, confirms "Your rating: Liked it (only you)" with Change and Undo (never "Saved"), closes on Escape; no star is left', () => {
  const js = readFileSync(new URL('../site/read-it.js', import.meta.url), 'utf8');
  assert.match(js, /role: 'radiogroup', 'aria-label': 'Rate it'/);
  assert.match(js, /class: 'ri-your vh', role: 'status' \}, yourRating\(r\)\)/);
  assert.match(js, /class: 'ri-link ri-change'/);
  assert.doesNotMatch(js, /`Saved: /, 'Saved belongs to Want to read only');
  assert.match(js, /r \? null : el\('p', \{ class: 'ri-private' \}, ONLY_YOU\)/, 'the open prompt alone carries Only you see');
  assert.match(js, /box\.querySelector\('\.ri-private'\)\?\.remove\(\)/);
  assert.match(js, /const SAVED_MS = 4000;/);
  assert.match(js, /document\.addEventListener\('keydown', escape\);/);
  assert.doesNotMatch(js, /★|role: 'slider'/);
  for (const f of ['reading-room', 'gallery']) {
    const css = readFileSync(new URL(`../site/css/${f}.css`, import.meta.url), 'utf8');
    assert.match(css, /\.ri-star\{position:relative;display:inline-flex;flex:1 1 0;min-width:28px;height:44px/, f);
    assert.match(css, /\.ri-stars\{display:flex;gap:0;width:220px;/, f);
    assert.match(css, /--laurel:#3e6b3a/, `${f}: the laurel green`);
    assert.match(css, /--laurel:#8fbf86/, `${f}: the laurel green, dark`);
  }
  const shared = readFileSync(new URL('../shared/onboarding/stars.js', import.meta.url), 'utf8');
  assert.match(shared, /role: 'radiogroup',\n\s+'aria-label': 'Rate it'/);
  assert.doesNotMatch(shared, /role: 'slider'|★/);
});

test('the prompt never writes "null": Skip without Undo drops the empty slot, and unrated laurels read at 50% on dark', () => {
  const js = readFileSync(new URL('../site/read-it.js', import.meta.url), 'utf8');
  for (const m of js.matchAll(/replaceChildren\(\.\.\.baseTools\(\)[^)]*\)\)/g)) assert.match(m[0], /\.flat\(\)\.filter\(Boolean\)/);
  assert.ok([...js.matchAll(/replaceChildren\(\.\.\.baseTools\(\)/g)].length >= 2);
  for (const f of ['reading-room', 'gallery']) {
    const css = readFileSync(new URL(`../site/css/${f}.css`, import.meta.url), 'utf8');
    assert.match(css, /:root\{--laurel:#3e6b3a;--laurel-off:\.3\}@media \(prefers-color-scheme:dark\)\{:root\{--laurel:#8fbf86;--laurel-off:\.4\}\}/, f);
    assert.match(css, /\.ri-star:not\(\.on\) svg\{opacity:var\(--laurel-off\)\}/, f);
  }
});

test('under 600 a rating takes its own full-width row, with Change and Undo on the row below (Juno, laurels v2)', () => {
  for (const f of ['reading-room', 'gallery']) {
    const css = readFileSync(new URL(`../site/css/${f}.css`, import.meta.url), 'utf8');
    assert.match(css, /@media \(max-width:599\.98px\)\{\.ri-tools:has\(\.ri-change\)\{flex-wrap:wrap;row-gap:12px\}\.ri-tools:has\(\.ri-change\) \.ri-your\{flex:1 0 100%;text-wrap:pretty\}\}/, f);
  }
});

test("the laurel is Juno's v2: stroked stems and filled leaves, dimmed when not given; small laurels 18 px, 3 px apart", () => {
  const js = readFileSync(new URL('../shared/onboarding/stars.js', import.meta.url), 'utf8');
  assert.match(js, /const LAUREL_STEM = 'M10\.34 19\.63A8\.0 8\.0 0 0 1 7\.07 5\.50M13\.66 19\.63/);
  assert.doesNotMatch(js, /ellipse/);
  const ob = readFileSync(new URL('../shared/onboarding/onboarding.css', import.meta.url), 'utf8');
  assert.match(ob, /\.ob-glyphs \{\n  display: inline-flex;\n  gap: 3px;/);
  assert.match(ob, /\.ob-glyph svg \{\n  display: block;\n  width: 18px;\n  height: 18px;/);
  assert.match(ob, /\.lr-leaf \{\n  fill: currentColor;/);
  assert.match(ob, /@media \(prefers-color-scheme: dark\) \{\n  :where\(:root\) \{\n    --laurel-off: 0\.4;/, 'onboarding.css dims to 40% in dark on its own');
  for (const f of ['reading-room', 'gallery']) {
    const css = readFileSync(new URL(`../site/css/${f}.css`, import.meta.url), 'utf8');
    assert.match(css, /\.ri-laurel \.lr-leaf\{fill:currentColor;stroke:none\}/, f);
  }
});

test('My Shelf laurels: 3 px apart always, 18 px on a tile from 124 px, 14 px below, with the heart on a kept second line (Juno, #606)', () => {
  for (const f of ['shared/library/library.css', 'site/library/library.css']) {
    const css = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(css, /\.lib-tile \{\n  position: relative;\n  min-width: 0;\n  container-type: inline-size;/, f);
    assert.match(css, /\.lib-glyphs \{\n  display: inline-flex;\n  gap: 3px;\n\}/, f);
    assert.doesNotMatch(css, /\.lib-glyphs \{[^}]*gap: 1px/, f);
    assert.match(css, /@container \(min-width: 124px\) \{\n  \.lib-glyphs \.ob-glyph svg \{\n    width: 18px;\n    height: 18px;/, f);
    assert.match(css, /@container \(max-width: 123\.98px\) \{\n  \.lib-under \{\n    display: grid;\n    grid-template-rows: 1\.25rem 1\.25rem;/, f);
  }
});

test('laurelGlyphsHtml gives the laurelGlyphs markup as a string, with no document (the app collections page uses it)', async () => {
  const { laurelGlyphsHtml, laurelSvgHtml } = await import('../shared/onboarding/stars.js');
  const html = laurelGlyphsHtml(4, { cls: 'ob-glyphs lib-glyphs' });
  assert.match(html, /^<span class="ob-glyphs lib-glyphs" role="img" aria-label="Your rating: Really liked it">/);
  assert.equal(html.match(/class="ob-glyph on"/g).length, 4);
  assert.equal(html.match(/class="ob-glyph"/g).length, 1);
  assert.equal(html.match(/<svg /g).length, 5);
  // An old half value draws as stored, three and a half (R3-99, Juno): one more svg, the half laurel's left half.
  const half = laurelGlyphsHtml(3.5, { cls: 'ob-glyphs lib-glyphs' });
  assert.match(half, /aria-label="Your rating: 3 and a half laurels"/);
  assert.equal(half.match(/class="ob-glyph on"/g).length, 3);
  assert.equal(half.match(/class="ob-glyph on ob-half"/g).length, 1);
  assert.equal(half.match(/<svg /g).length, 6);
  assert.match(html, /<\/span>$/);
  assert.match(laurelGlyphsHtml(0), /aria-label="Your rating: not rated"/);
  assert.doesNotMatch(laurelGlyphsHtml(0), /ob-glyph on/);
  assert.match(laurelSvgHtml(), /class="lr-stem" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/);
  assert.match(laurelSvgHtml(), /class="lr-leaf" fill="currentColor"/);
  assert.match(laurelGlyphsHtml(1, { cls: 'a"b' }), /class="a&quot;b"/);
  const shared = readFileSync(new URL('../shared/onboarding/stars.js', import.meta.url), 'utf8');
  assert.equal(readFileSync(new URL('../site/onboarding/stars.js', import.meta.url), 'utf8'), shared);
});

test('Undo and × fold the rating prompt on the tap, not when the write returns; a failed write brings it back with the error (R3-88)', () => {
  const js = readFileSync(new URL('../site/read-it.js', import.meta.url), 'utf8');
  assert.match(js, /entry = \{ \.\.\.entry, rating: undoTo \};\n\s+close\(\{ focus: true \}\);\n\s+try \{\n\s+await save\(\{ rating: undoTo \}\);\n\s+\} catch \{\n\s+entry = was;\n\s+prompt\(\);\n\s+fail\(\);/);
  assert.match(js, /entry = \{ \.\.\.entry, rating: null \};\n\s+close\(\{ focus: true \}\);\n\s+try \{\n\s+await save\(\{ rating: null \}\);/);
  assert.match(js, /undone = true;\n\s+idle\(\);/, 'the read Undo puts the link back first');
  assert.match(js, /if \(undone\) return; \/\/ already undone on the tap/);
  assert.doesNotMatch(js, /await save\(\{ rating: (undoTo|null) \}\);\n\s+close\(/);
  assert.match(js, /box\.append\(\.\.\.\[stars\(.*\]\.filter\(Boolean\)\);/, 'null never reaches append');
});

test('a rating\'s words show once, in the row line; the tools line holds actions only and "Remove rating" is words, never a lone × (R3-90)', () => {
  const js = readFileSync(new URL('../site/read-it.js', import.meta.url), 'utf8');
  assert.match(js, /class: 'ri-link ri-remove',/);
  assert.match(js, /'Remove rating',\n\s+\),\n\s+\]/);
  assert.doesNotMatch(js, /'×'|ri-x'/, 'no icon-only remove');
  assert.doesNotMatch(js, /el\('span', \{ class: 'ri-your' \}, yourRating\(r\)\)/, 'no visible repeat of the words in the tools line');
  assert.match(js, /row\(\{ prompting: true \}\);\n\s+wrap\.append\(box\);\n\s+if \(had && box\.contains\(had\)\) had\.focus\(\{ preventScroll: true \}\);/);
  assert.match(js, /el\('span', \{ class: 'ri-your vh', role: 'status' \}, yourRating\(r\)\)/);
});

test('the error line sits 4 px under the tools line (R3-90, Juno)', () => {
  assert.match(readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8'), /\.ri-error \{\n  flex-basis: 100%;\n  margin-top: 4px;/);
  assert.match(readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8'), /\.ri-error\{flex-basis:100%;margin-top:4px;/);
});

test('R3-95: My Shelf’s sheet rates with the book page’s words and Remove rating, from the one shared block', () => {
  const stars = readFileSync(new URL('../shared/onboarding/stars.js', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../shared/library/library.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../shared/onboarding/onboarding.css', import.meta.url), 'utf8');
  // One block: the laurels, then one line with the book page's words; Remove rating in words, never an icon alone.
  assert.match(stars, /export const ONLY_YOU = 'Only you see your rating\.';/);
  assert.match(stars, /export function rateBlock\(title, current, onSet, \{ size = 32 \} = \{\}\)/);
  assert.match(stars, /export const ratedWords = \(v\) => \(v \? `\$\{ratingWords\(v\)\} \(only you\)` : ''\);/);
  assert.match(stars, /words\.textContent = ratedWords\(value\);/);
  assert.match(stars, /const btn = h\('button', \{ type: 'button', class: 'ob-rated-rm' \}, 'Remove rating'\);/);
  // Remove clears through onSet, as a second tap on the laurel does; Undo is the same button, on the same line, untimed
  // (Juno 16:33 Nov 21, Vera B's P2 on #629): no toast under the sheet, focus stays put, a polite status says it.
  assert.match(stars, /row\.show\(0\);\n\s*draw\(0, before\);\n\s*onSet\(null, before \|\| null\);/);
  assert.match(stars, /row\.show\(back\);\n\s*draw\(back\);\n\s*onSet\(back, null\);/);
  assert.match(stars, /export const REMOVED = 'Rating removed\.';/);
  assert.match(stars, /h\('span', \{ class: 'ob-vh' \}, ' Undo available\.'\)/);
  assert.match(stars, /btn\.textContent = 'Undo';/);
  assert.doesNotMatch(stars.slice(stars.indexOf('export function rateBlock')), /setTimeout|focusIn\(\{/, 'no timer, no focus move');
  // The shelf sheet uses the shared block, not a copy, and its rating raises no toast.
  assert.match(lib, /import \{ rateBlock, [^}]*\} from '\.\.\/onboarding\/stars\.js';/);
  assert.match(lib, /const rate = rateBlock\(\n\s*fresh\.title,/);
  assert.doesNotMatch(lib, /`Cleared your rating\.`/);
  assert.doesNotMatch(lib, /\bstars\(/);
  // One 44 px row at every width, so nothing below moves (Juno): the longest words and the button fit 288 px.
  assert.match(css, /\.ob-rated \{\n  display: flex;\n  flex-wrap: wrap;[^}]*column-gap: 12px;\n  min-height: 44px;/);
  assert.match(css, /\.ob-rated > \* \{\n  white-space: nowrap;/);
  assert.doesNotMatch(css, /min-height: 64px/);
  assert.match(css, /\.ob-rated-rm \{\n  min-width: 44px;\n  min-height: 44px;/);
});
