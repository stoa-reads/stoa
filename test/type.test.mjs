import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = ['core', 'home', 'books', 'pages'].map((n) => readFileSync(new URL(`../site/css/${n}.css`, import.meta.url), 'utf8')).join('\n');

// UX-002: no all-caps labels on the site (brand rule).
test('the site never transforms text to capitals', () => {
  assert.doesNotMatch(css, /text-transform:\s*uppercase/);
});
