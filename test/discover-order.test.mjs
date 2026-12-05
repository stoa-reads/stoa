// Discover opens on one field (UX-05, sprint-6 UX-FIXES): the search bar, then books; Ask sits below Ways in, and If you
// liked's own field opens behind "Start from another book".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GALLERY_ONLY } from './mode.mjs';

test('Discover: one field at the top, Ask below Ways in, the liked field behind its link', { skip: GALLERY_ONLY }, () => {
  const h = readFileSync(new URL('../site/discover/index.html', import.meta.url), 'utf8');
  const at = (s) => h.indexOf(s);
  const hero = h.slice(at('<section class="w rs"'), at('id="dz-all"'));
  assert.equal((hero.match(/<input /g) || []).length, 1, 'one field before the books');
  assert.doesNotMatch(hero, /data-ask-box/);
  // DZ-1: the indexes first, then Ask Stoa as the "none of these fit" route, then the full list's own head.
  assert.ok(at('id="dz-w"') < at('id="genres"') && at('id="genres"') < at('id="dz-l"') && at('id="dz-l"') < at('data-ask-box') && at('data-ask-box') < at('id="dz-a"'), 'Ways in, Genres, If you liked, Ask Stoa, All books');
  assert.match(h, /<section class="dz-s dz-ask" aria-labelledby="ask-h"><h2 class="sh" id="ask-h">Ask Stoa<\/h2><form class="ask" id="ask" data-ask-box action="\/discover#ask"/);
  assert.match(h, /<details class="lp-more"><summary>Start from another book<\/summary><form class="lp-find"/);
  const js = readFileSync(new URL('../shared/discover/like-find.js', import.meta.url), 'utf8');
  assert.match(js, /if \(more\) more\.open = true;/); // a like page's Start from another book lands on the open field
});
