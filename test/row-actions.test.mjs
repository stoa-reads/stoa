// UX-08 (Juno): Want to read and I've read it sit on one line under every book row below 900 px, across the row's full
// width; Today's book puts them on one line under its text on desktop, with Buy on Amazon beside them; and a genre's
// picks are rows at every width, never a tile grid whose actions stack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const phone = (css) => css.slice(css.indexOf('@media (max-width:899px)'));

test('ranked, list and Society rows: the pair spans the row under 900 px, 12 px below it', () => {
  const rails = read('shared/discover/rails.css');
  assert.match(phone(rails), /:where\(\.dh-rails\) \.rank \.sv-ri\{grid-column:1\/-1;flex-direction:row;gap:0 16px;margin-top:12px\}/);
  assert.match(phone(rails), /:where\(\.dh-rails\) \.rank\.one \.sv-ri,:where\(\.dh-rails\) \.rank\.one \.buy-l\{grid-column:1\/-1\}/);
  const rr = read('site/css/reading-room.css');
  assert.ok(rr.includes(rails.trim().split('\n')[0]), 'rails.css is spliced into reading-room.css');
  assert.match(rr, /@media \(max-width:899px\)\{:where\(\.dh-rails\) \.rank\.lp-list \.sv-ri\{grid-column:1\/-1;gap:0 16px;margin-top:12px\}\}/);
  assert.match(rr, /\.rank\.soc-list \.sv-ri\{grid-column:1\/-1\}/);
});

test('search rows and shell rows (genre, collection, prize): the pair spans the row under 900 px', () => {
  const rr = read('site/css/reading-room.css');
  assert.match(rr, /\.rs-sv\{grid-column:1\/-1\}/);
  assert.match(rr, /\.rs-sv\.sv-ri\{flex-direction:row;flex-wrap:wrap;gap:0 16px;margin:8px 0 -10px\}/);
  const shell = read('site/css/shell.css');
  assert.match(shell, /\.gx \.row>\.sv-ri\{grid-column:1\/-1;flex-direction:row;flex-wrap:wrap;gap:0 16px;margin-top:12px\}/);
  assert.doesNotMatch(shell, /\.gx \.row>\.cov\{grid-row:1\/span 2\}/);
});

test("Today's book on desktop: the pair on one line under the text, Buy beside it", () => {
  const rails = read('shared/discover/rails.css');
  const desk = rails.slice(0, rails.search(/@media \((max|min)-width/));
  assert.match(desk, /\.rank\.one li\{grid-template-columns:72px max-content max-content minmax\(0,1fr\)\}/);
  assert.match(desk, /\.rank\.one \.rt\{grid-column:2\/-1\}/);
  assert.match(desk, /\.rank\.one \.sv-ri\{grid-column:2;flex-direction:row;flex-wrap:nowrap;gap:0 16px;margin-top:12px\}/);
  assert.match(desk, /\.rank\.one \.buy-l\{grid-column:3;margin:12px 0 0\}/);
});

test("a genre's picks open as rows at every width", () => {
  assert.match(read('scripts/books.mjs'), /listHead: PICKS_HEAD, othersLabel: 'Other genres', more: extra, listView: 'list' \};/);
  // Genre pages are built only with the Gallery on (STOA_GALLERY=0 builds none).
  if (fs.existsSync(new URL('../site/subject/business/index.html', import.meta.url))) assert.match(read('site/subject/business/index.html'), /id="list" data-view="list">/);
});

test('UX-29: Best of rows set their titles in the row sans, as every other book row', () => {
  const rr = read('site/css/reading-room.css');
  assert.match(rr, /\n\.best-list h3\{display:block;-webkit-line-clamp:none\}/);
  assert.match(rr, /:where\(\.dh-rails\) \.rank h3\{[^}]*font:600 17px\/24px var\(--dh-sans\)\}/);
  assert.doesNotMatch(rr, /h3\{[^}]*Newsreader/, 'no row title in the serif');
});
