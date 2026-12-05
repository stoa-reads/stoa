// R3-39 (Vera B VB-21): one site is live, so nothing the site draws links to stoareads.app/<path>. The app's pages live
// on stoareads.com; a link through stoareads.app's forward costs a hop and, signed in, leaves the visitor on .app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteHeader } from '../shared/discover/site-header.mjs';

const root = fileURLToPath(new URL('../site/', import.meta.url));
const APP_HREF = /\bhref\s*=\s*["'`][^"'`]*stoareads\.app\//i;

function* files(dir, ext) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) {
      if (n !== 'rec') yield* files(p, ext);
    } else if (n.endsWith(ext)) yield p;
  }
}

test('R3-39: no href in the built site goes to stoareads.app/', () => {
  const bad = [];
  for (const f of files(root, '.html')) {
    const html = readFileSync(f, 'utf8');
    if (APP_HREF.test(html)) bad.push(f.slice(root.length));
    if (bad.length > 5) break;
  }
  assert.deepEqual(bad, []);
});

test('R3-39: nor any link the page scripts draw, and the page modules read an empty app address', () => {
  for (const f of files(root, '.js')) assert.doesNotMatch(readFileSync(f, 'utf8'), APP_HREF, f.slice(root.length));
  const home = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(home, /<meta name="stoa-app" content="" \/>/);
  assert.doesNotMatch(home, /content="https:\/\/stoareads\.app"/);
});

test('R3-39: the header and the phone menu send Settings and My Shelf to this site', () => {
  const h = siteHeader({ current: 'discover' });
  assert.match(h, /<a href="\/settings" data-signed-in-only>Settings<\/a>/);
  assert.doesNotMatch(h, /stoareads\.app\//);
});
