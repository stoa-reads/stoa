// Sprint 6 P3 (UX-AUDIT.md UX-16 to UX-19, accepted in UX-FIXES.md §9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('UX-16, superseded by PL4 (Juno on #569): on a phone Try and its suggestions are one scrolling line, never wrapped', () => {
  const css = read('shared/discover/home.css');
  assert.match(css, /\.dh-try \{ position: relative; display: flex; [^}]*overflow-x: auto;/);
  assert.doesNotMatch(css, /\.dh-try \{ flex-wrap: wrap/);
  assert.doesNotMatch(css, /\.dh-try ul \{ display: contents; \}/);
  assert.ok(read('site/css/reading-room.css').includes('.dh-try { margin-right: -20px; padding-right: 20px; }'), 'spliced into reading-room.css');
});

test('UX-17: the phone menu focuses its first visible row, never the logo', () => {
  const js = read('shared/discover/site-header.js');
  assert.match(js, /\[\.\.\.d\.querySelectorAll\('\.pm-a'\)\]\.find\(\(a\) => a\.getClientRects\(\)\.length\)\?\.focus\(\{ preventScroll: true, focusVisible: e\.detail === 0 \}\)/);
  assert.ok(!js.includes("d.querySelector('.pm-a')?.focus("), 'not the first .pm-a, which is hidden when signed out');
});

test('UX-18: an empty shelf shows no ledge below 1024 px', () => {
  const css = read('shared/library/shelf/shelf.css');
  assert.match(css, /@media \(max-width: 1023\.98px\) \{\s*\.sh-bay:has\(> \.sh-row-empty\) \{\s*display: none;/);
});

test('UX-19: a tile on a rail is its title link, so a short title is never a small target', () => {
  const css = read('shared/discover/rails.css');
  assert.match(css, /:where\(\.dh-rails\) :is\(\.card,\.path li,\.rank li\)\{position:relative\}/);
  assert.match(css, /:where\(\.dh-rails\) :is\(\.card,\.path li,\.rank li\) \.t-a::after\{content:"";position:absolute;inset:0\}/);
  assert.match(css, /:where\(\.dh-rails\) :is\(\.card,\.path li,\.rank li\) \.sv-ri\{position:relative;z-index:1\}/);
});
