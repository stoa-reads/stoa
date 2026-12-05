// Vera B's live pass on #574 (Juno, R3-45 to R3-48): Discover's fans show real covers, counts share a baseline, the
// Genres grid closes on an All books tile, and one cover credit per page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const url = new URL('../site/discover/index.html', import.meta.url);
const built = existsSync(url) && /class="dh-fan"/.test(readFileSync(url, 'utf8'));
const html = built ? readFileSync(url, 'utf8') : '';
const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');

test('R3-45: no fan card can ship blank: each has a cover src or its title text', { skip: !built }, () => {
  const cards = html.match(/<span class="dh-fc[^"]*">(?:(?!<span class="dh-fc|<\/span><\/span><span class="dh-wl").)*/gs) || [];
  assert.ok(cards.length >= 20, `${cards.length} fan cards`);
  for (const c of cards) assert.ok(/<img class="cv" src="https:\/\/[^"]+"/.test(c) || /<b class="cv-[lms][^"]*">[^<]+<\/b>/.test(c), c.slice(0, 200));
  // A typeset card in a fan is never blank: it draws the title-block mark, and never its title, which the next cover would clip (Juno, R3-93 follow-up).
  assert.match(css, /:is\(\.dh-fc, \.dh-hc\) \.cv-none :is\(b, i, \.cv-ini\) \{ visibility: hidden; \}/);
  assert.match(css, /:is\(\.dh-fc,\.dh-hc\) \.cv-box:not\(:has\(> img\)\) \.cv-none::before\{content:'';position:absolute;[^}]*border-top:max\(2px,3cqw\)/);
  assert.doesNotMatch(css, /\.dh-fc \.cv-box:not\(:has\(> img\)\) \.cv-none b\[class\] \{ visibility: visible; \}/);
});

test('R3-45: a person\'s fan draws its real covers, and Today’s book fans three', { skip: !built }, () => {
  const tile = (label) => { const i = html.indexOf(`<span class="dh-wl">${label}</span>`); return html.slice(html.lastIndexOf('<li>', i), i); };
  const people = html.match(/<a class="dh-way" href="\/list\/[^"]+"(?:(?!<\/li>).)*<\/li>/gs) || [];
  for (const p of people) assert.ok((p.match(/<img class="cv"/g) || []).length >= 1, p.slice(0, 120));
  assert.equal((tile('Today’s book').match(/class="dh-fc/g) || []).length, 3);
});

test('R3-46: a Ways-in label keeps two lines, so the counts in a row line up', () => {
  assert.match(css, /\.dh-way:has\(\.dh-wn\)\{grid-template-rows:72px minmax\(40px,auto\) auto\}/);
  assert.match(css, /@media \(min-width:1024px\)\{\.dh-way:has\(\.dh-wn\)\{grid-template-rows:84px minmax\(40px,auto\) auto\}\}/);
});

test('R3-47: the Genres grid ends on All books, to /browse, with a real cover', { skip: !built }, () => {
  const grid = html.match(/<ul class="dh-subj dh-gn dz-gn">(?:(?!<\/ul>).)*<\/ul>/s)[0];
  assert.equal((grid.match(/<li>/g) || []).length, 21);
  assert.match(grid, /<li><a class="dh-sj" href="\/browse"><span class="dh-sc" aria-hidden="true"><span class="cv-box[^"]*">(?:(?!<\/li>).)*<img class="cv" src="https:[^"]+"(?:(?!<\/li>).)*<span class="dh-sl">All books<\/span><\/a><\/li><\/ul>$/s);
});

test('R3-48: one cover credit on Discover, at the end of the page body', { skip: !built }, () => {
  assert.equal((html.match(/class="cover-credit/g) || []).length, 1);
  assert.match(html, /<div class="wrap"><p class="cover-credit">Covers from [\s\S]*?<\/p><\/div>\s*<\/main>/);
});
