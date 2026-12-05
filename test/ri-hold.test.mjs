// Vera B's follow-up on #647: a card's laurel prompt folding away no longer shrinks its rail under the reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../site/read-it.js', import.meta.url), 'utf8');

test('the prompt folding away keeps its rail’s height, measured before the row folds', () => {
  assert.match(js, /closePrompt = \(\) => \{\};\n\s*holdRail\(wrap\);\n\s*row\(opts\);/);
  const fn = js.slice(js.indexOf('const holdRail = (wrap) => {'), js.indexOf('io.observe(rail);'));
  assert.match(fn, /const rail = wrap\.closest\?\.\('\.rail'\);\n\s*if \(!rail \|\| rail\.hasAttribute\('data-ri-hold'\)\) return;/, 'only in a rail; the book page is untouched');
  // Through the CSSOM, never a style attribute (the sites' CSP has no 'unsafe-inline' for styles).
  assert.match(fn, /rail\.style\.setProperty\('--ri-hold', `\$\{rail\.getBoundingClientRect\(\)\.height\}px`\);/);
  assert.match(readFileSync(new URL('../site/css/shell.css', import.meta.url), 'utf8'), /\.rail\[data-ri-hold\]\{min-height:var\(--ri-hold\)\}/);
});

test('the rail lets its height go only once it is wholly below the screen, where nothing seen moves', () => {
  const fn = js.slice(js.indexOf('const holdRail = (wrap) => {'), js.indexOf('io.observe(rail);') + 20);
  assert.match(fn, /if \(e\.isIntersecting \|\| !e\.rootBounds \|\| e\.boundingClientRect\.top < e\.rootBounds\.bottom\) return;/);
  assert.match(fn, /io\.disconnect\(\);\n\s*rail\.style\.removeProperty\('--ri-hold'\);\n\s*rail\.removeAttribute\('data-ri-hold'\);/);
});
