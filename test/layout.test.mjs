import { test } from 'node:test';
import { galleryOn } from '../scripts/gallery.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = ['core', 'home', 'books', 'pages'].map((n) => readFileSync(new URL(`../site/css/${n}.css`, import.meta.url), 'utf8')).join('\n');

test('the one-column .with-aside grid cannot be widened by long lines', () => {
  const base = css.match(/^\.with-aside \{([^}]*)\}/m);
  assert.ok(base, '.with-aside base rule exists');
  assert.match(base[1], /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});

test('code blocks scroll inside themselves', () => {
  const pre = css.match(/^\.prose pre \{([^}]*)\}/m);
  assert.ok(pre);
  assert.match(pre[1], /overflow-x:\s*auto/);
});

test('the retired About page redirects home on the old site; the Gallery has an About page again', () => {
  const r = readFileSync(new URL('../site/_redirects', import.meta.url), 'utf8');
  if (galleryOn()) assert.doesNotMatch(r, /^\/about \/ 301$/m);
  else assert.match(r, /^\/about \/ 301$/m);
});
