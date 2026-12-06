// Vera A on #635: the opened reveal card printed "null" when the book had no place in the club ranking, because
// native replaceChildren writes a null child as text. The card now drops its missing parts before drawing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/talk.js', import.meta.url), 'utf8');

test('the opened reveal card never hands replaceChildren a null', () => {
  const fn = src.slice(src.indexOf('function revealMoment('), src.indexOf('Each member’s rating of a club book'));
  const call = fn.slice(fn.indexOf('box.replaceChildren('), fn.indexOf('box.classList.add'));
  assert.match(call, /box\.replaceChildren\(\s*\.\.\.\[[\s\S]*\]\.filter\(Boolean\),\s*\);/);
  assert.match(call, /place \? h\('p', \{ class: 'book-reveal-place' \}, place\) : null/);
  assert.match(call, /data\.average != null/);
});
