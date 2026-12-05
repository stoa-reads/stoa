import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');
// The page is built only on the old site now (/open-source 301s to /about, N1-6); its source is the same bytes.
const os = readFileSync(new URL('../pages/open-source.html', import.meta.url), 'utf8');
const css = ['core', 'home', 'books', 'pages'].map((n) => read(`css/${n}.css`)).join('\n');
const js = read('site.js');

// UX-003: Open source shouldn't read like a markdown document.
test('Open source shows hosting as tiles and setup as numbered steps with copyable commands', () => {
  assert.match(os, /<ul class="tiles" role="list">/);
  assert.match(os, /<ol class="steps">/);
  assert.equal((os.match(/<pre data-copy[ >]/g) || []).length, 2);
  assert.match(js, /pre\[data-copy\]/);
});

test('steps and code blocks can’t widen the page on a phone', () => {
  assert.match(css, /\.steps li \{[^}]*min-width: 0;/);
  assert.match(css, /\.prose \.steps pre \{[^}]*max-width: 100%;/);
});
