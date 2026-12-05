// UX-06 (sprint-6/UX-FIXES.md, Rhea's conditions): Home is what's good now, so its Genres block shows the first four lead
// genres in genres-v2 order, then "All genres" (no count to go stale, Juno) to Discover; Discover keeps all eight tiles and the eleven more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { LEAD } from '../shared/discover/genres.mjs';
import { genreTiles } from '../shared/discover/home.mjs';

const parts = { cover: () => '' };
const names = (html) => [...html.matchAll(/class="dh-sl">([^<]*)</g)].map((m) => m[1]);

test('genreTiles: lead cuts to the first lead genres in order; Discover (more) keeps all eight', () => {
  assert.deepEqual(names(genreTiles(new Map(), parts, { lead: 4 })), LEAD.slice(0, 4).map((g) => g.short));
  assert.match(genreTiles(new Map(), parts, { lead: 4 }), /<p class="dh-all"><a href="\/discover#genres">All genres<\/a><\/p>$/);
  assert.match(genreTiles(new Map(), parts), /All genres<\/a><\/p>$/); // the 404 keeps its eight; the link reads "All genres" as on Home (UX-26, Juno)
  assert.equal(names(genreTiles(new Map(), parts)).length, 8);
  assert.equal(names(genreTiles(new Map(), parts, { more: true, lead: 4 })).length, 8);
});

test('the built Home shows all 20 genre tiles in a row; Discover shows all 20 as a grid', { skip: !existsSync(new URL('../site/discover/index.html', import.meta.url)) }, () => {
  const home = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  if (!home.includes('dh-home')) return; // the reading room is off: the gallery home has no Genres block
  const disc = readFileSync(new URL('../site/discover/index.html', import.meta.url), 'utf8');
  // PL14: Home shows all 20 in one sideways row, the lead eight first, with See all on the head.
  const block = home.match(/<ul class="dh-subj dh-gn dh-wrow" aria-label="Genres">[\s\S]*?<\/ul>/)?.[0] || '';
  assert.deepEqual(names(block).slice(0, LEAD.length), LEAD.map((g) => g.short));
  assert.equal(names(block).length, 20);
  assert.doesNotMatch(home, /class="dh-all"/);
  // Ways in is one row on Home (a sideways rail below 1024), every item there (six, or eight with the Best of lists);
  // Discover keeps its grid.
  const ways = (home.match(/<ul class="dh-ways dh-wrow" aria-label="Ways in">[\s\S]*?<\/ul>/)?.[0].match(/class="dh-way"/g) || []).length;
  // Home v2 drops the Recommended in tech tile its first rail repeats (Juno, #693).
  // While a Best of feature band is on (data/home-feature.json), Ways in drops that list's tile: the band above already links it.
  const feat = home.includes('dh-feat') ? 1 : 0;
  assert.equal(ways, (home.includes('aria-labelledby="fi"') ? 7 : home.includes('class="dh-way" href="/best/tech-picks"') ? 8 : 6) - feat);
  assert.doesNotMatch(disc, /dh-wrow/);
  // DZ-1: Discover shows all 20 too, as a grid (dz-gn), lead eight first.
  const grid = names(disc.match(/<ul class="dh-subj dh-gn dz-gn">[\s\S]*?<\/ul>/)?.[0] || '');
  assert.equal(grid.length, 21, 'all 20, then All books (R3-47)');
  assert.equal(grid.at(-1), 'All books');
  assert.deepEqual(grid.slice(0, LEAD.length), LEAD.map((g) => g.short));
});
