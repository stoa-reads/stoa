// "I've read it" with a private half-star rating (WS-36, Juno's SPEC-ALREADY-READ.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('"How was it?" is the shared laurel radiogroup, whole laurels, and the read row says the rating is yours alone (R3-99)', () => {
  const src = read('read-it.js');
  assert.match(src, /import \{ laurelRate \} from '\.\/laurel-rate\.js';/);
  assert.match(src, /const picker = laurelRate\(book\.title, rated\(\) \|\| 0, pick\);/);
  assert.ok(!/ratingName|read-it-star|halves/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), 'no half-star picker left');
  assert.match(src, /\(only\\u00A0you\)/);
  assert.match(src, /'Only you see your rating\.'/);
});

test('it is everywhere a book is: the sheet, rows, rails, Society, My books and Home; "I finished it" is gone', () => {
  for (const f of ['discover.js', 'society.js', 'reading.js', 'lobby.js']) assert.match(read(f), /readIt\(/, f);
  for (const f of ['reading.js', 'lobby.js']) assert.ok(!read(f).includes("'I finished it'"), f);
  // Loaded when first used (speed, step 2): Home and the finished page ask for it.
  assert.match(appSource(), /const readItMod = withPanel\(\(\) => import\('\.\/read-it\.js'\)\);/);
  assert.match(read('sw.js'), /'\/read-it\.js',/);
});

test('the prompt opens only after your own tap: nothing calls it on load', () => {
  const src = read('read-it.js');
  // prompt() is reached only from markRead (the tap) and from click handlers: the rated rows and "Rate it".
  const calls = src.match(/\bprompt\(/g).length;
  const onTap = src.match(/onclick: \(\) => prompt\(\)/g).length;
  assert.equal(calls - onTap, 1, 'only markRead; every other call is a click handler');
  assert.match(src, /const markRead = async[\s\S]*?prompt\(\{ undo \}\)/);
  assert.ok(!/localStorage|setInterval|Notification/.test(src));
});

test('/finished always offers the way back to the book on stoareads.com, carried or not (Juno, Vera)', () => {
  const src = appSource();
  assert.match(src, /href: onSite\(from \|\| `\/book\/\$\{id\}`\)/);
});

test('a tap shows "Saved: Liked it" in words, never ★ (R3-99), with Undo before the prompt folds, and Escape closes it (Vera R2, R7, R8)', () => {
  const src = read('read-it.js');
  assert.match(src, /const SAVED_MS = 4000;/);
  assert.match(src, /value \? `Saved: \$\{ratingWords\(value\)\}` : 'Rating removed\.'/);
  assert.match(src, /shut = setTimeout\(\(\) => close\(\{ focus: true, quiet: !keyboard \}\), SAVED_MS\);/);
  assert.match(src, /document\.addEventListener\('keydown', escape\);/);
  assert.match(src, /document\.removeEventListener\('keydown', escape\);/);
});

test('the prompt keeps the read Undo beside Skip, and Undo after two taps goes back to before the first (Vera #230)', () => {
  const src = read('read-it.js');
  // baseTools() runs before the box is in the page, so it must not ask whether the box is connected.
  assert.match(src, /undo && !box\.dataset\.undoGone\s*\?/);
  assert.ok(!src.includes('box.isConnected'));
  assert.match(src, /if \(undoTo === undefined\) undoTo = before \?\? null;/);
  assert.match(src, /await save\(\{ rating: undoTo \}\);/);
});

test('a rated cover card is one line: the check and the rating’s words, in ink, full wording in its name (the owner’s iPhone, site #708)', () => {
  const src = readFileSync(new URL('../public/read-it.js', import.meta.url), 'utf8');
  assert.match(src, /class: card \? 'read-it-done read-it-reopen read-it-card' : 'read-it-done read-it-reopen'/);
  assert.match(src, /card \? h\('span', \{ class: 'read-it-words' \}, ratingWords\(r\)\) : words\(readLine\(r\)\)/);
  assert.match(src, /'aria-label': `Read\. Your rating: \$\{ratingWords\(r\)\}, only you see it\. Change your rating`/);
  assert.match(src, /title: `Your rating: \$\{ratingWords\(r\)\}\. Only you see it\.`/);
  assert.match(
    readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8'),
    /readIt\(book, mine, readOpts\(\{ card: true,/,
  );
  for (const f of ['styles.css', 'styles-club.css']) {
    const css = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
    assert.match(css, /\.read-it-done\.read-it-card \{\n\s*color: var\(--color-ink\);\n\s*white-space: nowrap;\n\}/, f);
  }
});
