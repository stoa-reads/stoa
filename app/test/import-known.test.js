// Personal sweep F3 (sprint-6/personal-e2e/FINDINGS.md): importing a file you already brought in never offers to add
// nothing. The preview counts the books already on your shelf by the server's own rule, the same title and authors
// or the same ISBN, and sends only the new ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { splitKnown } = await import('../public/import.js');
const src = readFileSync(new URL('../public/import.js', import.meta.url), 'utf8');

const mine = [
  { title: 'Grant', authors: ['Ron Chernow'], isbn: null },
  { title: 'Deep Work: Rules for Focused Success in a Distracted World', authors: ['Cal Newport'], isbn: '9781455586691' },
];

test('F3: same title and authors, any case, is already on your shelf', () => {
  const { fresh, known } = splitKnown([{ title: 'GRANT ', authors: ['Ron Chernow'] }], mine);
  assert.equal(known, 1);
  assert.deepEqual(fresh, []);
});

test('F3: the same ISBN is already on your shelf, whatever the title says', () => {
  assert.equal(splitKnown([{ title: 'Deep Work', authors: ['Cal Newport'], isbn: '9781455586691' }], mine).known, 1);
});

test('F2: a file title with its subtitle is the clean title your shelf shows', () => {
  const shown = [{ title: 'Deep Work', authors: ['Cal Newport'] }];
  const file = [{ title: 'Deep Work: Rules for Focused Success in a Distracted World', authors: ['Cal Newport'] }];
  assert.equal(splitKnown(file, shown).known, 1);
  assert.equal(splitKnown([{ title: 'Deep Work: Rules', authors: ['Someone Else'] }], shown).known, 0);
});

test('F3: a different author or a new book is new, and a repeat inside the file counts once', () => {
  const books = [
    { title: 'Grant', authors: ['Someone Else'] },
    { title: 'The Scout Mindset', authors: ['Julia Galef'] },
    { title: 'The Scout Mindset', authors: ['Julia Galef'] },
  ];
  const { fresh, known } = splitKnown(books, mine);
  assert.deepEqual(
    fresh.map((b) => b.authors[0]),
    ['Someone Else', 'Julia Galef'],
  );
  assert.equal(known, 1);
});

test('F3: nothing new shows one Done button; a partial file says how many are new', () => {
  assert.match(src, /`All \$\{plural\(found\.books\.length, 'book'\)\} are already on your shelf\.`/);
  assert.match(src, /allKnown \? h\('a', \{ class: 'button', href: shelfPath\(\), 'data-link': true \}, 'Done'\) : go,/);
  assert.match(src, /known \? `Add \$\{plural\(fresh\.length, 'new book'\)\}` : `Add \$\{plural\(fresh\.length, 'book'\)\}`,/);
  assert.match(
    src,
    /known \? `\$\{known\.toLocaleString\(\)\} \$\{known === 1 \? 'is' : 'are'\} already on your shelf\. ` : '',/,
  );
  assert.match(src, /for \(let i = 0; i < fresh\.length; i \+= 100\)/);
  // The hidden Choose the file takes its sr-only input with it, so axe finds no unlabelled control (Vera, #517).
  assert.match(src, /if \(allKnown\) pickButton\.hidden = input\.hidden = true;/);
});
