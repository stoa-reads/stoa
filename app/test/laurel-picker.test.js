// R3-99 picker (Juno's rules, Forge's condition): "How was it?", the club review form and a book's edit page use the
// shared laurel radiogroup, whole laurels only. A stored half is never rewritten: it checks no laurel, shows as it
// stands above them, and is written only if a laurel is picked. Undo puts back exactly what was stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('one picker module, free of Discover, built on the shared stars.js radiogroup', () => {
  const src = read('laurel-rate.js');
  assert.match(src, /import \{ ratingWords, stars as laurelPicker \} from '\.\/onboarding\/stars\.js';/);
  assert.ok(!/from '\.\/discover/.test(src), 'a club page loads it without Discover');
  for (const f of ['read-it.js', 'talk.js']) assert.match(read(f), /import \{ laurelRate \} from '\.\/laurel-rate\.js';/, f);
});

test('a stored half checks no laurel; the Now line keeps its slot and says the rating in words (Juno on #655)', () => {
  const src = read('laurel-rate.js');
  assert.match(src, /const half = current > 0 && !Number\.isInteger\(current\);/);
  assert.match(src, /laurelPicker\(title, half \? 0 : current \|\| 0,/);
  // "Now" unless a caller names it ("Your rating", rounds.js); with no rating the slot holds a space, or that name.
  assert.match(src, /const \{ prefix = 'Now' \} = opts \|\| \{\};/);
  assert.match(
    src,
    /now\.textContent = v \? `\$\{prefix\}:\\u00A0\$\{ratingWords\(v\)\}` : prefix === 'Now' \? '\\u00A0' : prefix/,
  );
  assert.match(src, /\(next\) => \{\s*say\(next\);/);
  assert.ok(!src.includes('.remove()'), 'the line is never taken out');
  assert.ok(!src.includes('laurelGlyphs'), 'no rounded-up laurels on the Now line');
});

test('nothing is written unless a laurel is picked; Undo restores the stored value exactly', () => {
  // The shared picker calls onSet only on a change; read-it saves only from pick(), and Undo saves undoTo, the
  // rating as stored before the first pick (3.5 stays 3.5).
  const shared = read('onboarding/stars.js');
  assert.match(shared, /if \(next === value\) return paint\(value\);/);
  const src = read('read-it.js');
  assert.match(src, /if \(undoTo === undefined\) undoTo = before \?\? null;/);
  assert.match(src, /await save\(\{ rating: undoTo \}\);/);
  // The form keeps the stored value in its hidden field until a laurel is picked.
  const talk = read('talk.js');
  assert.match(talk, /h\('input', \{ type: 'hidden', name: 'rating', value: stored \|\| '' \}\)/);
  assert.match(talk, /laurelRate\(title, stored, \(next\) => \(value\.value = next \|\| ''\)\)/);
});

test('the club form says the club sees it; a book page keeps "only you"', () => {
  const talk = read('talk.js');
  assert.match(talk, /seen: data\.sealed \? CLUB_SEES_AT_REVEAL : CLUB_SEES/);
  assert.match(talk, /if \(seen\) row\.setAttribute\('aria-description', seen\);/);
  assert.ok(!talk.includes("'★'"), 'no star glyph in the form');
  assert.match(read('reading.js'), /starInput\(book\.rating \?\? 0, 'my-rating-label', \{ title: book\.title \}\)/);
});

test('after a pick, "Saved:" and Undo scroll clear of the phone tab bar (Vera A on #655)', () => {
  const src = read('read-it.js');
  assert.match(src, /tools\.scrollIntoView\?\.\(\{ block: 'nearest' \}\);\s*shut = setTimeout/);
  const css = read('styles.css');
  assert.match(
    css,
    /html:has\(\.tab-bar\):not\(:has\(\.form-submit\)\) \{\s*scroll-padding-bottom: calc\(var\(--tab-bar\) \+ var\(--s4\)\);/,
  );
});
