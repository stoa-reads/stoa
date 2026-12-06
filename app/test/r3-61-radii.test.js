// R3-61: Stoa's own pages use stoareads.com's two radii (8 px controls, 12 px cards); a club's own address keeps its Brand radius.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markOwnClub } from '../src/share.js';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('off a club address, controls are 8 px and cards 12 px', () => {
  const rule = css.match(/:root:not\(\.own-club\),\s*:root:not\(\.own-club\) \.club-space\s*\{([^}]*)\}/);
  assert.ok(rule, 'the override names :root and .club-space, which re-declares the tokens');
  assert.match(rule[1], /--r-control:\s*8px/);
  assert.match(rule[1], /--r-card:\s*12px/);
});

test("a club's own address still takes its corners from its Brand radius, and pills stay round", () => {
  assert.match(css, /--r-control:\s*calc\(var\(--radius\) \* 0\.625\)/);
  assert.match(css, /--r-card:\s*var\(--radius\)/);
  assert.match(css, /--r-pill:\s*999px/);
});

test('only a club home address is marked own-club', () => {
  const html = '<html lang="en"><head></head></html>';
  assert.doesNotMatch(markOwnClub(html, {}), /own-club/);
  assert.match(markOwnClub(html, { HOME_CLUB: 'x' }), /class="own-club"/);
});

test('no card or control rule reaches for the raw Brand radius', () => {
  assert.doesNotMatch(css, /border-radius:\s*var\(--radius\)\s*;/);
});
