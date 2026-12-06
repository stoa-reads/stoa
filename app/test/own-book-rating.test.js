// Personal sweep F4 (sprint-6/personal-e2e/FINDINGS.md): a book you put down takes stars, as SPEC-EASY-RATING says;
// the date you finished and "One of your favorites" stay on Read only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');
const page = src.slice(src.indexOf('export async function myBookPage'), src.indexOf('// ---- A reader’s public page'));

test('F4: the stars show on Read and on Did not finish', () => {
  assert.match(page, /const rated = \(s\) => s === 'read' \|\| s === 'dnf';/);
  assert.match(
    page,
    /\{ class: 'read-fields', hidden: !rated\(shelf\) \},\n\s+h\('div', \{ class: 'field' \}, h\('span', \{ class: 'label', id: 'my-rating-label' \}, 'Your rating'\), rating\),/,
  );
  assert.match(page, /readOnly\.hidden = !rated\(s\);\n\s+finishedOnly\.hidden = s !== 'read';/);
});

test('F4: the finished date and favourite stay on Read only', () => {
  assert.match(
    page,
    /const finishedOnly = h\(\n\s+'div',\n\s+\{ class: 'read-fields', hidden: shelf !== 'read' \},\n\s+field\('Finished on', when\),/,
  );
});

test('F4: saving sends the rating for a dropped book, and the date and favourite only for a read one', () => {
  assert.match(page, /\.\.\.\(rated\(shelf\) \? \{ rating: Number\(data\.rating\) \|\| null \} : \{\}\),/);
  assert.match(
    page,
    /\.\.\.\(shelf === 'read' \? \{ finishedOn: data\.finishedOn \|\| null, favourite: Boolean\(data\.favourite\) \} : \{\}\),/,
  );
});

test('F4: the rating field is the shared laurel picker, with no readout to push a 320 px page sideways (Vera #515, R3-99)', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.star-input \{\n\s+display: block;\n\}/);
  assert.ok(!css.includes('.star-input button'), 'no star buttons left');
});
