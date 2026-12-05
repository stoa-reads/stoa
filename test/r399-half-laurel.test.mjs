// R3-99 (Juno): a member's rating never shows as stars, and an old half value (3.5) draws as it is stored: three
// laurels and a half, named "3 and a half laurels". New ratings stay whole. R3-99b: its words agree with its glyphs
// ("3½ laurels"), and My Shelf groups it under the whole laurel below (3.5 under Liked it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { drawnLaurels, laurelGlyphsHtml, ratingGroup, ratedWords, ratingWords, shownLaurels } = await import('../shared/onboarding/stars.js');

test('a stored rating is drawn as stored: whole laurels, and a half laurel only for a half value', () => {
  assert.deepEqual(drawnLaurels(3.5), { whole: 3, half: true });
  assert.deepEqual(drawnLaurels(4), { whole: 4, half: false });
  assert.deepEqual(drawnLaurels(0.5), { whole: 0, half: true });
  assert.deepEqual(drawnLaurels(5), { whole: 5, half: false });
  assert.deepEqual(drawnLaurels(0), { whole: 0, half: false });
  assert.deepEqual(drawnLaurels(null), { whole: 0, half: false });
  // Rating it again starts from the next laurel up; its words say what it draws; its shelf group is the one below.
  assert.equal(shownLaurels(3.5), 4);
  assert.equal(ratingWords(3.5), '3½ laurels');
  assert.equal(ratingWords(0.5), '½ laurel');
  assert.equal(ratingWords(4), 'Really liked it');
  assert.equal(ratingWords(0), '');
  assert.equal(ratedWords(3.5), '3½ laurels (only you)');
  assert.deepEqual([0, 0.5, 1, 3.5, 4, 4.5, 5].map(ratingGroup), [0, 1, 1, 3, 4, 4, 5]);
});

test('laurelGlyphsHtml: three on, one half (its left half drawn over a dimmed laurel), one off, and the half read out', () => {
  const html = laurelGlyphsHtml(3.5);
  assert.match(html, /aria-label="Your rating: 3 and a half laurels"/);
  const glyphs = html.match(/<span class="ob-glyph(?: [^"]*)?"/g);
  assert.deepEqual(glyphs, ['<span class="ob-glyph on"', '<span class="ob-glyph on"', '<span class="ob-glyph on"', '<span class="ob-glyph on ob-half"', '<span class="ob-glyph"']);
  assert.equal((html.match(/class="ob-half-on"/g) || []).length, 1);
  assert.match(html, /<svg viewBox="0 0 12 24" aria-hidden="true" class="ob-half-on">/);
  assert.doesNotMatch(html, /★|star/i);
  // A whole rating is unchanged.
  assert.match(laurelGlyphsHtml(4), /aria-label="Your rating: Really liked it"/);
  assert.doesNotMatch(laurelGlyphsHtml(4), /ob-half/);
});

test('both stylesheets that draw glyphs draw the half: the dimmed laurel under, the left half over at 50% width', () => {
  const ob = readFileSync(new URL('../shared/onboarding/onboarding.css', import.meta.url), 'utf8');
  const gal = readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  for (const [css, pre] of [[ob, '.ob-glyphs .ob-glyph.ob-half'], [gal, '.bk .ri-rated .ob-glyph.ob-half']]) {
    assert.ok(css.includes(`${pre} > svg:first-child {\n  opacity: var(--laurel-off, 0.3);`), pre);
    assert.ok(css.includes(`${pre} > svg.ob-half-on {\n  position: absolute;\n  top: 0;\n  left: 0;\n  width: 50%;`), pre);
  }
});
