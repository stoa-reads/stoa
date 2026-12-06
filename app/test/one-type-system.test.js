// One type system on stoareads.com (SPEC-TYPE-SYSTEM, Juno, Nov 14): the app's pages there are set in Newsreader 500
// and Public Sans 400 and 600, and Literata and Inter are not loaded; stoareads.app and club addresses are unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { withOneHeader } from '../src/one-header.js';
import { withShare } from '../src/share.js';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const shell = pub('index.html');
const css = pub('styles.css');
const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
const preloads = (html) => [...html.matchAll(/<link rel="preload" href="\/fonts\/([^"]+)\.woff2"/g)].map((m) => m[1]);

test('on stoareads.com the shell preloads the one system and none of the app’s faces', () => {
  const one = withOneHeader(
    withShare(shell, card, { SITE_URL: 'https://stoareads.com' }, { signedIn: true, path: '/club' }),
    '/clubs/x',
    { signedIn: true },
  );
  assert.deepEqual(preloads(one).sort(), [
    'newsreader-latin-500-normal',
    'public-sans-latin-400-normal',
    'public-sans-latin-600-normal',
  ]);
  assert.match(one, /<html lang="en" data-one data-signed-in>/);
  // The wordmark is an SVG (.com #556): nothing asks for Newsreader 600 any more.
  assert.doesNotMatch(one, /newsreader-latin-600/);
  assert.doesNotMatch(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8'), /newsreader-latin-600/);
});

test('stoareads.app and a club’s own address keep Literata and Inter, untouched', () => {
  assert.deepEqual(preloads(withShare(shell, card, { SITE_URL: 'https://stoareads.com' }, { path: '/club' })), [
    'inter',
    'literata-text',
  ]);
  const club = withShare(shell, card, { SITE_URL: 'https://stoareads.com', HOME_CLUB: 'x' }, { path: '/club' });
  assert.ok(preloads(club).includes('literata') && preloads(club).includes('inter'), preloads(club).join());
  assert.doesNotMatch(club, /data-one/);
});

test('the tokens change only under data-one, above /api/brand.css, with one file per role', () => {
  const block = css.slice(
    css.indexOf('/* ==== One type system on stoareads.com'),
    css.indexOf(':root[data-one] > body > header.hd'),
  );
  assert.match(
    block,
    /:root\[data-one\],\s*:root\[data-one\] \.club-space \{\s*--font-display: 'Stoa Display'[^;]*;\s*--font-body: 'Stoa Sans'[^;]*;\s*--font-ui: 'Stoa Sans'[^;]*;\s*--font-mark: 'Stoa Display'/,
  );
  const faces = [...block.matchAll(/@font-face \{([^}]+)\}/g)].map((m) => m[1]);
  const face = (fam, file) => faces.find((f) => f.includes(`'${fam}'`) && f.includes(file));
  assert.match(face('Stoa Display', 'newsreader-latin-500-normal'), /font-weight: 100 900;\s*font-style: normal;/);
  assert.match(face('Stoa Display', 'newsreader-latin-400-italic'), /font-style: italic;/);
  // .com's four weights, so 500 is 500 and 700 is 700, as on its own pages (R3-109).
  assert.match(face('Stoa Sans', 'public-sans-latin-400-normal'), /font-weight: 100 449;/);
  assert.match(face('Stoa Sans', 'public-sans-latin-500-normal'), /font-weight: 450 549;/);
  assert.match(face('Stoa Sans', 'public-sans-latin-600-normal'), /font-weight: 550 649;/);
  assert.match(face('Stoa Sans', 'public-sans-latin-700-normal'), /font-weight: 650 900;/);
  for (const f of faces)
    for (const [, file] of f.matchAll(/url\('([^']+)'\)/g))
      assert.ok(existsSync(new URL(`../public/${file.replace(/^\//, '')}`, import.meta.url)), file);
  // Nothing outside the block names Newsreader or Public Sans for the app's own text: the tokens carry it.
  assert.doesNotMatch(css.slice(0, css.indexOf('/* ==== One type system')), /'Stoa (Display|Sans)'/);
});
