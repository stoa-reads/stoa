// the owner’s P1 on .com's rated rows (site #653): "(only you)" never splits from the stars, and a wrapped rated line
// starts flush left under "Read,", never centred beside the check or run past a 320 px gutter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const src = readFileSync(new URL('../public/read-it.js', import.meta.url), 'utf8');

test('the rated line keeps "Read," with its laurels and "(only you)" whole, and never draws a ★ (R3-99)', () => {
  const fn = src.slice(src.indexOf('export const readLine ='), src.indexOf('const todayLocal'));
  assert.match(fn, /\{ class: 'read-it-line' \}/);
  assert.match(
    fn,
    /\{ class: 'read-it-rated' \}, `\$\{READ\},\\u00A0`, laurelGlyphs\(rating, \{ cls: 'ob-glyphs read-it-laurels' \}\)/,
  );
  assert.match(fn, /\{ class: 'read-it-rated' \}, '\(only\\u00A0you\)'/);
  assert.match(css, /\.read-it-rated \{\s*white-space: nowrap;/);
  assert.match(css, /\.read-it-laurels \.ob-glyph svg \{\s*width: 14px;\s*height: 14px;/);
  assert.ok(!src.replace(/\/\*\*[\s\S]*?\*\//g, '').includes('★'), 'no ★ outside comments');
});

test('a wrapped rated line is flush left, and may wrap in a list row', () => {
  assert.match(css, /\n\.read-it-done \{\s*color: var\(--color-success\);[^}]*text-align: left;/);
  assert.match(css, /\.list-row \.read-it-done\.read-it-reopen \{[^}]*white-space: normal;/);
  assert.match(css, /\.list-row \.read-it-check \{\s*flex: none;/);
});

test('club ratings are laurels too, but never "Your rating"; only your own rating says so (Vera A on #653, Juno R3-99)', () => {
  const talk = readFileSync(new URL('../public/talk.js', import.meta.url), 'utf8');
  assert.ok(!/export function stars\(/.test(talk), 'no ★ rating left');
  const club = talk.slice(talk.indexOf('export function clubLaurels('), talk.indexOf('export const clubAverage'));
  assert.match(club, /g\.setAttribute\('aria-label', label\);/);
  assert.match(
    talk,
    /export function myLaurels\(rating\) \{[\s\S]*?laurelGlyphs\(rating, \{ cls: 'ob-glyphs read-it-laurels' \}\)/,
  );
  for (const f of ['gatherings.js', 'reading.js']) {
    const js = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
    assert.match(js, /myLaurels\((mine|book)\.rating\)/, f);
    assert.ok(!/[^.\w]stars\(/.test(js), `${f} draws no ★`);
  }
});
