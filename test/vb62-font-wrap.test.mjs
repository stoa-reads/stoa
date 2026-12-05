// VB-62 (Vera B on #659): on /list/ken-norton at 320 a title wrapped 4 lines, then 3, when Public Sans 600 landed
// (CLS 0.0051). List, like and Best-of pages preload it, and the Reading Room sets Public Sans' fallback on its widths
// and baseline, as tokens.css does for gallery pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the Reading Room falls back to Public Sans metrics in every literal stack', () => {
  const r = read('site/css/reading-room.css');
  assert.ok(r.includes("@font-face{font-family:'Public Sans Fallback';src:local('Arial'),local('ArialMT'),local('Liberation Sans'),local('LiberationSans');font-weight:400;size-adjust:103.9%;ascent-override:91.4%;descent-override:21.6%;line-gap-override:0%}"));
  assert.ok(r.includes("@font-face{font-family:'Public Sans Fallback';src:local('Arial Bold'),local('Arial-BoldMT'),local('Liberation Sans Bold'),local('LiberationSans-Bold');font-weight:600;size-adjust:98.5%;ascent-override:96.5%;descent-override:22.8%;line-gap-override:0%}"));
  assert.doesNotMatch(r, /'Public Sans',(system-ui,)?sans-serif(?!\))/);
});

test('list, like and Best-of pages preload Public Sans 600, and the Best-of hint says so too', () => {
  const tpl = read('scripts/reading-room.mjs');
  assert.match(tpl, /const ROW_PAGES = \/\^\\\/\(list\|like\|best\)\(\\\/\|\$\)\/;/);
  assert.match(tpl, /\$\{ROW_PAGES\.test\(path\) \? '    <link rel="preload" href="\/fonts\/public-sans-latin-600-normal\.woff2" as="font" type="font\/woff2" crossorigin \/>\\n' : ''\}/);
  const best = read('site/_headers').split('/best/*\n')[1].split('\n')[0];
  assert.match(best, /<\/fonts\/public-sans-latin-600-normal\.woff2>; rel=preload; as=font; type="font\/woff2"; crossorigin$/);
});
