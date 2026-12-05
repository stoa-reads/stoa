// R3-91 / VB-45: on /browse?q=, the cover credit stays out until the first results are drawn, then comes in the
// same frame, under them. While browse-q.js's q-wait holds the page it is display:none, so no gap is held for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
const early = readFileSync(new URL('../site/browse-q.js', import.meta.url), 'utf8');
const search = readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');

test('the credit is out of the layout while q-wait holds /browse?q=', () => {
  assert.match(css, /\.q-wait \.rs \.cover-credit\{display:none\}/);
  assert.doesNotMatch(css, /\.q-wait \.rs \.cover-credit\{[^}]*(visibility|min-height|height)/, 'no reserved gap');
});

test('q-wait is set before the first paint and cleared when the first results are drawn', () => {
  assert.match(early, /classList\.add\('q-wait'\)/);
  assert.match(search, /classList\.remove\('q-wait', 'd-wait'\)/);
  assert.match(search, /w\.start\(q, .*\)\.catch\(\(\) => \{\}\)\.finally\(settle\)/);
});

test('filters alone hold /browse too, so the credit never sits under the toolbar for a frame (Vera on #755)', () => {
  assert.match(early, /const held = \/\[\?&\]q=\[\^&\]\/\.test\(location\.search\) \|\| \(\/\^\\\/browse\\\/\?\$\/\.test\(location\.pathname\) && location\.search\.length > 1\);/);
  assert.match(early, /if \(held && !ssr\) \{\n  document\.documentElement\.classList\.add\('q-wait'\);/);
});
