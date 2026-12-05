import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bookCard, bookActs } from '../scripts/gallery.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const m = { href: '/book/x', title: 'Bad Science: Quacks', by: 'Ben Goldacre', saveHref: '/save/abc?from=/' };

// R3-78 (SPEC-CARD-ACTIONS): one wording everywhere, words not tooltips.
test('a card and a row draw the same one status control (F3) with one aria wording and no tooltip', () => {
  for (const html of [bookCard(m), bookActs(m)]) {
    assert.match(html, /aria-label="Want to read Bad Science">[\s\S]*?<span>Want to read<\/span>/);
    assert.doesNotMatch(html, /I’ve read it|\/finished\//, 'one control: Read is a state in its sheet');
    assert.doesNotMatch(html, / title="(Want to read|I’ve read it)"/);
  }
});

test('the retired "Save <title> in Stoa" labels and card tooltips are gone from the build and the client', () => {
  for (const f of ['scripts/gallery-subject.mjs', 'scripts/gallery-people.mjs', 'scripts/home.mjs', 'scripts/reading-room.mjs', 'scripts/gallery.mjs', 'site/gallery.js', 'site/search.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /aria-label="Save \$\{esc\(/, f);
    assert.doesNotMatch(src, /in Stoa">/, f);
    assert.doesNotMatch(src, /title="Want to read"|'title', 'Want to read'|title = 'Want to read'/, f);
  }
});

test('after a tap Want to read shows the book’s state, keeping its width (F3: the state words, never "Saved")', () => {
  const js = read('site/status.js');
  assert.match(js, /a\.style\.minWidth = `\$\{a\.getBoundingClientRect\(\)\.width\}px`;/);
  assert.doesNotMatch(js, /On your list|is on your reading list|'Saved'/);
  assert.match(js, /a\.setAttribute\('aria-label', `\$\{word\}: \$\{name\}\. Change`\);/);
  assert.match(js, /a\.setAttribute\('aria-haspopup', 'dialog'\);/);
});

test('a For you skeleton holds the new action height', () => {
  assert.match(read('site/css/reading-room.css'), /\.fy \.fy-sk > span:nth-child\(5\)\{height:44px;/);
});
