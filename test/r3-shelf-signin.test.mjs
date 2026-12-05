// UX audit round 3 (Juno): R3-10, signed out My Shelf goes on to "Start with these", Stoa's best as the real rail card
// (its Want to read is the app's /save/, which sends a visitor to sign-up); R3-12, "Sign in with a code" is underlined
// like the sign-in page's other links. R3-13 is in light-sign-in-route.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { myBooksMain, RAIL_MAX } from '../scripts/reading-room.mjs';

const row = (i) => ({ id: `b${i}`, title: `Book ${i}: A subtitle`, by: 'A. Writer', path: `/book/b${i}`, saveHref: `https://stoareads.app/save/b${i}?from=/book/b${i}`, coverSrc: null, trust: null });

test('R3-10: signed out, My Shelf ends with Start with these, signed-out only, real rail cards, no member shelf', () => {
  const html = myBooksMain([], Array.from({ length: 9 }, (_, i) => row(i)));
  const out = html.slice(html.indexOf('<div class="lib-out" data-signed-out-only>'));
  assert.match(out, /<section class="sec lib-start" aria-labelledby="lst"><div class="sec-h"><h2 class="sh lib-h" id="lst">Start with these<\/h2><a href="\/discover\?ranked=1">See all<\/a><\/div><ul class="rail">/);
  assert.equal((out.match(/<li class="card"/g) || []).length, RAIL_MAX);
  assert.match(out, /class="sv-s" href="https:\/\/stoareads\.app\/save\/b0\?from=\/book\/b0"/);
  assert.match(out, /<p class="cover-credit">/);
  assert.ok(html.indexOf('lib-start') > html.indexOf('data-signed-out-only'), 'inside the signed-out block');
  assert.doesNotMatch(myBooksMain([], []), /lib-start|cover-credit/);
  const built = readFileSync(new URL('../site/me/shelf/index.html', import.meta.url), 'utf8');
  assert.match(built, /Start with these/);
  assert.doesNotMatch(built, /<div class="wrap"><p class="cover-credit">/);
});

test('R3-12: the code summary is underlined like the links beside it', () => {
  const css = readFileSync(new URL('../scripts/sign-in/page.css', import.meta.url), 'utf8');
  const rule = css.match(/\.signin-code > summary \{[^}]*\}/)[0];
  assert.match(rule, /text-decoration: underline;/);
  assert.match(rule, /text-decoration-color: color-mix\(in srgb, currentColor 35%, transparent\);/);
});
