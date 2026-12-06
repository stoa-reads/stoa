// The app's small cloth cover is a typeset mini-cover with .com's tiers (R3-93, shared cover-box.css), never a letter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const cover = readFileSync(new URL('../public/cover.js', import.meta.url), 'utf8');
const shared = readFileSync(new URL('../public/discover/cover-box.css', import.meta.url), 'utf8');

const block = (re) => css.match(re)?.[1] || '';

test('the small cover has no letter tile, on the app or on .com', () => {
  assert.doesNotMatch(css, /cover-mark/);
  assert.doesNotMatch(cover, /cover-mark|initialOf/);
  assert.match(shared, /\.cv-box \.cv-none \.cv-ini\{display:none\}/);
});

test('96 to 133 px: the title at 12cqi, up to 5 lines, breaking only with a hyphen', () => {
  const rule = block(/\n\.cover-S\.cover-blank > \.cover-title \{([^}]*)\}/);
  assert.match(rule, /12cqi/);
  assert.match(rule, /-webkit-line-clamp:\s*5/);
  assert.match(rule, /(^|[^-])hyphens:\s*auto/);
  assert.match(rule, /overflow-wrap:\s*normal/);
  assert.match(rule, /word-break:\s*normal/);
  assert.doesNotMatch(rule, /anywhere/);
  assert.match(css, /\.cover-S\.cover-blank > \.cover-author \{\s*display:\s*none;/);
});

test('under 96 px: max(8px, 14cqi) over 4 lines and a hairline; under 64 px: two rules, no type', () => {
  const mid = block(/@container \(max-width: 95\.98px\) \{([\s\S]*?)\n\}\n/);
  assert.match(mid, /max\(8px, 14cqi\)/);
  assert.match(mid, /-webkit-line-clamp:\s*4/);
  assert.match(mid, /\.cover-S\.cover-blank::after \{[^}]*bottom:\s*16cqw[^}]*border-top:\s*1px solid/);
  const small = block(/@container \(max-width: 63\.98px\) \{([\s\S]*?)\n\}\n/);
  assert.match(small, /\.cover-title \{\s*visibility:\s*hidden;/);
  assert.match(small, /::before \{[^}]*border-top:\s*max\(2px, 3cqw\) solid[^}]*border-bottom:\s*1px solid/);
  assert.match(css, /\.cover-S\.cover-blank\.has-art::before,\s*\.cover-S\.cover-blank\.has-art::after \{\s*content:\s*none;/);
});

test('the small cover is a size container, so cq units resolve against the tile', () => {
  const blank = css.match(/\n\.cover-blank \{([^}]*)\}/)?.[1] || '';
  assert.match(blank, /container-type:\s*inline-size/);
});
