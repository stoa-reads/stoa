// Juno's Nov 23 My Shelf and Clubs audit, the site's part: S1 one "Find on my shelf", S2 44 px card buttons, C9 a club's
// row in the Clubs menu opens that club's own home.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drawClubs } from '../shared/discover/clubs-menu.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('S1: under 1000 px the lead under the h1 is the one Find; Read’s field opens when it is tapped', () => {
  const lib = read('shared/library/library.js');
  assert.match(lib, /const lead = hasV3 && !asList && on\('read'\)\.length >= FIND_FROM;/);
  assert.match(lib, /class: `lib-sec lib-read\$\{lead && !findOpen \? ' lib-find-shut' : ''\}`/);
  assert.match(lib, /findOpen = true;\n\s+f\.closest\('\.lib-read'\)\?\.classList\.remove\('lib-find-shut'\);/);
  assert.match(lib, /if \(!e\.target\.matches\?\.\('\.s3-find'\) \|\| e\.target\.value\) return;/, 'left empty, it closes again');
  const css = read('shared/library/library.css');
  assert.match(css, /@media \(max-width: 999\.98px\) \{\n  \.lib-find-shut \.s3-find-l,\n  \.lib-find-shut \.s3-find \{\n    display: none;/);
  assert.equal(read('site/library/library.js'), lib, 'the site copy is the shared file');
});

test('S2 with F3: a rail card’s one status control is a 44 px button itself, on Home, My Shelf and the shell', () => {
  for (const [file, pre] of [['shared/discover/rails.css', ':where\\(\\.dh-rails\\) '], ['site/css/shell.css', '\\.gx ']]) {
    const css = read(file);
    assert.match(css, new RegExp(`${pre}\\.card :is\\(\\.sv-s,\\.ri\\)\\{[^}]*height:44px;min-height:44px;`), file);
    assert.match(css, new RegExp(`${pre}\\.card \\.sv-ri\\{[^}]*gap:0;min-height:44px`), file);
  }
});

test('C9: a club’s row opens that club’s home on stoareads.com; Open your clubs is the list', () => {
  const header = read('shared/discover/site-header.js');
  assert.match(header, /const homeOf = \(c\) => \(c\?\.clubId \? `\/clubs\/\$\{encodeURIComponent\(c\.clubId\)\}` : here\);/);
  const el = (tag) => ({ tag, kids: [], className: '', attrs: {}, append(...k) { this.kids.push(...k); }, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {}, replaceChildren(...k) { this.kids = k; } });
  const box = el('div');
  box.ownerDocument = { createElement: el };
  drawClubs(box, { clubs: [{ club: 'Elm', clubId: 'eNVKEZthUY', memberId: 'm1', current: true }] }, { here: '/clubs', homeOf: (c) => `/clubs/${c.clubId}` });
  const find = (n) => (n?.className === 'cm-row' ? n : (n?.kids || []).map(find).find(Boolean));
  assert.equal(find(box).href, '/clubs/eNVKEZthUY');
});
