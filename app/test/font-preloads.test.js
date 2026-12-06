// Sprint 6 speed-app (Atlas): Stoa preloads Inter and its heading face, not Tenor Sans. Inter stays preloaded because no
// stand-in holds dates and digits within 2 px (Vera, Juno, #441); 'Inter Fallback' is a backstop when it is late.
// A club's own address keeps today's preloads until the owner says yes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { holdSerif, FONT_PRELOADS_ON_CLUB_SITES } from '../src/serif-hold.js';
import { brandCss, FONTS, MATCHED_FONTS } from '../src/brand.js';
import defaults from '../brand/brand.json' with { type: 'json' };

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const preloads = (html) => [...html.matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map((m) => m[1]);

test('Stoa preloads Inter and the heading face, not Tenor Sans', () => {
  assert.deepEqual(preloads(read('public/index.html')), ['/fonts/inter.woff2', '/fonts/literata-text.woff2']);
});

test('a club address keeps the three preloads it has today, in the same order', () => {
  assert.equal(FONT_PRELOADS_ON_CLUB_SITES, false);
  const club = holdSerif(read('public/index.html'), { HOME_CLUB: 'gkqfrNGynQ' });
  assert.deepEqual(preloads(club), ['/fonts/inter.woff2', '/fonts/tenor-sans.woff2', '/fonts/literata.woff2']);
  assert.deepEqual(preloads(holdSerif(read('public/index.html'), {})), ['/fonts/inter.woff2', '/fonts/literata-text.woff2']);
});

test("Inter's stand-in is declared once, from local faces only, and only Stoa's own brand.css asks for it", () => {
  const css = read('public/styles.css');
  const face = [
    '@font-face {',
    "  font-family: 'Inter Fallback';",
    '  src:',
    "    local('Arial'), local('ArialMT'), local('Liberation Sans'), local('LiberationSans'), local('Roboto'), local('Roboto-Regular');",
    '  size-adjust: 107.3%;',
    '  ascent-override: 90.2843%;',
    '  descent-override: 22.48%;',
    '  line-gap-override: 0%;',
    '}',
  ].join('\n');
  assert.ok(css.includes(face));
  // Semibold and bold have their own face, so Chromium doesn't fake bold from the regular one (Vera, #441: 4-5 px).
  const bold = [
    '@font-face {',
    "  font-family: 'Inter Fallback';",
    "  src: local('Arial Bold'), local('Arial-BoldMT'), local('Liberation Sans Bold'), local('LiberationSans-Bold');",
    '  font-weight: 500 900;',
    '  size-adjust: 100.9%;',
    '  ascent-override: 96.0109%;',
    '  descent-override: 23.9049%;',
    '  line-gap-override: 0%;',
    '}',
  ].join('\n');
  assert.ok(css.includes(bold));
  assert.equal((css.match(/font-family: 'Inter Fallback';/g) || []).length, 2);
  assert.doesNotMatch(
    css.match(/@font-face \{\n {2}font-family: 'Inter Fallback';[^}]*\}/g).join(''),
    /url\(/,
    'local faces only',
  );
  assert.match(MATCHED_FONTS.Inter, /^'Inter', 'Inter Fallback', /);
  assert.equal(MATCHED_FONTS.Inter.replace(" 'Inter Fallback',", ''), FONTS.Inter, 'the same stack otherwise');
  assert.match(brandCss(defaults, { matched: true }), /--font-ui: 'Inter', 'Inter Fallback'/);
  assert.doesNotMatch(brandCss(defaults), /Inter Fallback/, 'a club address (matched off) is as today');
  const src = read('src/brand.js');
  assert.match(src, /brandCss\(brand, \{ matched: true \}\)/);
  assert.match(src, /matched: !env\.HOME_CLUB/);
});
