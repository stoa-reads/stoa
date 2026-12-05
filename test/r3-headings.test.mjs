// R3-8 (Juno, UX audit round 3, P1): one section head size on genre, book and prize pages: 24px under 1000, 30px
// from 1000. Every main h2 there is one of the heads the rule in shell.css sizes; the featured book's title is a card
// title, not a section head. (Computed sizes were measured in Chromium at 375, 999, 1000 and 1366 for the PR.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from '../scripts/books.mjs';

const files = build(undefined, undefined, undefined, { gallery: true, readingRoom: true }).files;
const pages = Object.keys(files).filter((f) => /^site\/(subject|book|prize)\/.+index\.html$/.test(f));
const SIZED = ['part-h', 'sh', 'sec-h', 'srcs', 'why-here', 'book-ev'];

test('every visible main h2 on genre, book and prize pages is a section head the one size rule covers', () => {
  let n = 0;
  for (const f of pages) {
    const html = files[f];
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<dialog[\s\S]*?<\/dialog>/g, '');
    for (const m of main.matchAll(/([\s\S]{0,80}?)<h2([^>]*)>/g)) {
      const [, before, attrs] = m;
      if (/class="vh"/.test(attrs)) continue; // visually hidden, never drawn
      n++;
      const kind = /class="part-h/.test(attrs) ? 'part-h' : /class="sh/.test(attrs) ? 'sh' : /class="sec-h[^"]*">$/.test(before) ? 'sec-h' : /class="srcs"/.test(before) ? 'srcs' : /why-here/.test(before) ? 'why-here' : /class="book-ev"/.test(before) ? 'book-ev' : null;
      assert.ok(kind && SIZED.includes(kind), `${f}: an h2 outside the one size rule: …${before}<h2${attrs}>`);
    }
  }
  assert.ok(n > 500, `checked ${n} heads`);
});

test('the rule: 24px under 1000, 30px from 1000, for every head kind; the featured title is card-title size', () => {
  const css = fs.readFileSync(new URL('../site/css/shell.css', import.meta.url), 'utf8');
  const sel = '.gx main h2.part-h,.gx main .sec-h h2,.gx main h2.sh,.gx main .srcs h2,.gx main .why-here h2,.gx main .book-ev h2';
  assert.ok(css.includes(`${sel}{font-size:24px;line-height:1.2}`));
  assert.ok(css.includes(`@media (min-width:1000px){${sel}{font-size:30px}}`));
  // Nothing after the rule sizes these heads again.
  const rule = `@media (min-width:1000px){${sel}{font-size:30px}}`;
  const after = css.slice(css.indexOf(rule) + rule.length);
  assert.doesNotMatch(after, /(part-h|sec-h h2|h2\.sh|srcs h2|why-here h2|book-ev h2)[^{]*\{[^}]*font(-size)?:/);
  const gallery = fs.readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.match(gallery, /\.spot \.spot-t \{\s*margin: 0;\s*font: 600 16px \/ 22px var\(--sans\);/);
  const history = files['site/subject/history/index.html'];
  assert.match(history, /<div class="spot">[\s\S]*?<p class="spot-t"><a href="\/book\//);
  // The spotlight alone: Recent standouts (#703) can follow it within 2,000 characters with its own h2.
  const at = history.indexOf('<div class="spot">');
  const next = history.indexOf('<section', at);
  assert.doesNotMatch(history.slice(at, next > at ? Math.min(next, at + 2000) : at + 2000), /<h2/);
});

test('R3-24: one page title size from --h-page, 32px under 1000 and 44px from 1000, on every page kind this site draws', () => {
  const tokens = fs.readFileSync(new URL('../site/css/tokens.css', import.meta.url), 'utf8');
  assert.match(tokens, /--h-page: 32px;/);
  assert.match(tokens, /@media \(min-width: 1000px\) \{\s*:root \{\s*--h-page: 44px;/);
  const rr = fs.readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.ok(rr.endsWith(':root{--h-page:32px}@media (min-width:1000px){:root{--h-page:44px}}\n.best h1,.lp h1,.soc h1,.pp h1{font-size:var(--h-page);line-height:1.1}\n'), 'last in reading-room.css, so no earlier size wins');
  const shell = fs.readFileSync(new URL('../site/css/shell.css', import.meta.url), 'utf8');
  assert.ok(shell.includes('.gx main .opener h1,.gx main .bk-h h1,.gx main .lp h1{font-size:var(--h-page);'));
  for (const [f, re] of [
    ['site/subject/history/index.html', /<div class="w opener">\s*<div><h1 /],
    ['site/prize/nbcc-award-nonfiction/index.html', /<div class="w opener">\s*<div><h1 /],
    ['site/book/thinking-fast-and-slow/index.html', /<div class="bk-h">\s*<h1 /],
  ]) assert.match(files[f], re, f);
});

