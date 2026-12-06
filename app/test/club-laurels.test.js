// Juno's R3-99 ruling: "How we rated it" and the club average are laurels. A member row reads "Name, [laurels] words"
// with no "(only you)" and no number; the average is "Club average", its laurels to the nearest half, then the exact
// number, named "Club average 3.6 out of 5 laurels". Who sees them is unchanged: sealed until the reveal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ratingWords } from '../public/onboarding/stars.js';

const talk = readFileSync(new URL('../public/talk.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('a member row is "Name," then laurels named by count, then the words', () => {
  const fn = talk.slice(talk.indexOf('export function memberRatings('), talk.indexOf("/** The club's average"));
  assert.match(fn, /if \(data\?\.sealed\) return null;/);
  assert.match(fn, /r\.member\.id === me\.member\.id \? 'You' : r\.member\.name,/);
  assert.match(fn, /h\('span', \{ class: 'member-ratings-comma', 'aria-hidden': 'true' \}, ','\)/);
  assert.match(fn, /clubLaurels\(r\.rating, laurelCount\(r\.rating\)\)/);
  assert.match(fn, /ratingMarkWords\(r\.rating\)\)/);
  assert.ok(!/only you|member-ratings-n'|·/.test(fn));
  assert.match(talk, /if \(half\) return whole \? `\$\{whole\} and a half laurels` : 'half a laurel';/);
});

test('the club average: label, laurels to the nearest half, the exact number, one name for a screen reader', () => {
  assert.match(talk, /h\('span', \{ 'aria-hidden': 'true' \}, 'Club average'\)/);
  assert.match(talk, /clubLaurels\(avg, `Club average \$\{avg\} out of 5 laurels`\)/);
  assert.match(talk, /h\('span', \{ class: 'club-average-n', 'aria-hidden': 'true' \}, String\(avg\)\)/);
  // The reviews head, the opened reveal card and the wall all draw it so; the head still waits out the reveal.
  assert.equal((talk.match(/clubAverage\(/g) || []).length, 2);
  assert.match(talk, /data\.average !== null && !moment\s*\? clubAverage\(/);
  assert.match(talk, /clubLaurels\(b\.average, `Club average \$\{b\.average\} out of 5 laurels`\)/);
});

test('rows keep one shape: one line wide, two lines under 600 px; the average keeps its number; no ★ styles left', () => {
  // Under 600 px: always two lines, the name then its laurels and words, no comma (Juno on #657).
  assert.match(css, /@media \(max-width: 599\.98px\) \{\s*\.member-ratings-body \{\s*flex-direction: column;/);
  assert.match(css, /\.member-ratings-comma \{\s*display: none;/);
  assert.match(css, /\.member-ratings-mark \{[^}]*flex: none;[^}]*white-space: nowrap;/);
  assert.match(css, /\.club-average-mark \{[^}]*white-space: nowrap;/);
  assert.ok(!/\n\.stars \{|\.stars-ink|\.wall \.stars/.test(css));
});

test('a wall card fits its laurels to its width and says "Sealed" when narrow (Juno on #657)', () => {
  assert.match(css, /\.wall-rating \.ob-glyphs \.ob-glyph svg \{\s*width: min\(14px, calc\(\(100cqi - 12px\) \/ 5\)\);/);
  assert.match(css, /@container \(max-width: 100px\) \{\s*\.wall-sealed-long \{\s*display: none;/);
  assert.match(talk, /h\('span', \{ class: 'wall-sealed-short' \}, 'Sealed'\)/);
});

test('beside laurels a half shows just "4½", hidden from screen readers; whole ratings keep their words (Juno on #663)', () => {
  const fn = talk.slice(talk.indexOf('export const ratingMarkWords'), talk.indexOf('export const clubAverage'));
  assert.match(fn, /drawnLaurels\(v\)\.half/);
  assert.match(
    fn,
    /h\('span', \{ class: 'member-ratings-words', 'aria-hidden': 'true' \}, ratingWords\(v\)\.replace\(\/ laurels\?\$\/, ''\)\)/,
  );
  assert.match(fn, /: h\('span', \{ class: 'member-ratings-words' \}, ratingWords\(v\)\);/);
  assert.equal(ratingWords(4.5).replace(/ laurels?$/, ''), '4½');
  assert.equal(ratingWords(0.5).replace(/ laurels?$/, ''), '½');
});
