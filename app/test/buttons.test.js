import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

// UX-029: after a tap in dark mode the primary button turned pale (#c3d0fa) with white text, 1.5:1.
test('the primary button hover darkens the brand color and only applies with a pointer', () => {
  assert.match(css, /--button-hover: color-mix\(in oklab, var\(--color-brand\) \d+%, black\);/);
  const hover = css.slice(css.search(/@media \(hover: hover\) \{\n {2}button(:not\(:where\((?:[^()]|\([^()]*\))*\)\))?:hover,/));
  assert.ok(hover.length > 0, 'hover sits inside @media (hover: hover)');
  assert.match(hover.slice(0, 260), /background: var\(--button-hover\)/);
  assert.doesNotMatch(css, /button:hover,\s*\.button:hover \{[^}]*--color-primary-deep/);
});
