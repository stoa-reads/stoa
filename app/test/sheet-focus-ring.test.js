import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Vera on #395: in the app shell on the one site, the search sheet's field showed two focus rings. menu.css draws the
// ring on the box (.sf:focus-within) and turns the input's off (.sf.sf input:focus-visible), but the one-site header
// rule (0,5,2) outranked it (0,3,1). The input is left out of that rule; every other control in the header keeps it.
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../public/discover/menu.css', import.meta.url), 'utf8');

test('the one-site header focus rule leaves the search sheet field to its own ring', () => {
  assert.match(
    css,
    /:root\[data-one\] > body > header\.hd:not\(\.site-header\) :focus-visible:not\(\.sf input\) \{\s*outline: 2px solid var\(--link\);/,
  );
  assert.doesNotMatch(css, /header\.hd:not\(\.site-header\) :focus-visible \{/);
  assert.match(menu, /\.sf\.sf input:focus-visible\{outline:none\}/);
});
