// On an iPhone: a rated book on a genre page squeezed "Your rating: Loved it (only you)" into the 44 px icon
// column beside a squashed check. Read, rated or rating it, a row's line now sits under the title, whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const under600 = (css, from) => css.slice(css.indexOf('@media (max-width: 599.98px)', from));

test('genre and Best-of rows (li.row): a read or rated line takes the same 40 px slot under the title as the icons', () => {
  const css = read('site/css/gallery.css');
  const at = css.indexOf('li.row.row > .sv-ri:has(> .ri-wrap:not(:empty))');
  assert.ok(at > css.indexOf('li.row.row > .sv-ri :is(.sv-s, .ri) > span {'), 'after the icon rules, so it wins');
  assert.ok(under600(css, css.indexOf('R3-1 (Juno, round 3)')).includes('li.row.row > .sv-ri:has(> .ri-wrap:not(:empty))'), 'under 600 only');
  assert.match(css.slice(at, at + 200), /\{\n\s+justify-self: stretch;\n\s+margin: 4px 0 0;\n\s+\}/);
  assert.match(css, /li\.row\.row > \.sv-ri > \.ri-wrap > \.ri-done \{[^}]*min-height: 40px;/);
});

test('list rows (li.brow): the hidden icons stay hidden, and the line spans the title’s column and the icon column', () => {
  const css = read('site/css/reading-room.css');
  assert.match(css, /li\.brow\.brow > \.sv-ri :is\(\.sv-s,\.ri\)\[hidden\]\{display:none !important\}/);
  assert.match(css, /li\.brow\.brow > \.sv-ri:has\(> \.ri-wrap:not\(:empty\)\)\{grid-column:-2\/-1;grid-row:2;/);
  assert.ok(css.indexOf('li.brow.brow > .sv-ri:has(> .ri-wrap:not(:empty))') > css.indexOf('@media (max-width:371.98px){\n  li.brow.brow:has(> .n)'), 'after every icon-column rule');
});

test('the filled check never squashes beside words, and two lines read from the left, on both stylesheets', () => {
  assert.match(read('site/css/reading-room.css'), /\.ri-done>\.ri-check\{flex:none\}button\.ri-reopen\{text-align:left\}/);
  const g = read('site/css/gallery.css');
  assert.match(g, /\.ri-done > \.ri-check \{\n\s+flex: none;\n\}/);
  assert.match(g, /button\.ri-reopen \{\n\s+text-align: left;\n\}/);
});

test('"(only you)" holds together, and the rating’s own words still wrap in a narrow card', () => {
  const js = read('site/read-it.js');
  assert.match(js, /export const readLine = \(rating\) => \(rating \? yourRating\(rating\)\.replace\(' \(only you\)', ' \(only\\u00A0you\)'\) : 'Read'\);/);
  // No regex lookbehind anywhere the site ships: Safari before 16.4 fails to parse the whole module (Forge on #653).
  for (const f of ['site/read-it.js', 'site/site.js', 'site/my-books.js', 'shared/library/library.js']) assert.ok(!/\(\?<[=!]/.test(read(f)), f);
  assert.equal('Your rating: Really liked it (only you)'.replace(' (only you)', ' (only\u00A0you)'), 'Your rating: Really liked it (only\u00A0you)');
});

// On an iPhone: on a Home card "Your rating: Loved it (only you)" ran three green lines beside a
// mid-block check, 8 px under the unrated cards' "Want to read". A card now says it in one line on the pair's first row.
test('a rated card: one line, the check and the rating’s words, level with the unrated pair; the long words stay off the card face', () => {
  const js = read('site/read-it.js');
  assert.match(js, /const card = Boolean\(wrap\.closest\('\.card'\)\);/);
  assert.match(js, /class: card \? 'ri-done ri-reopen ri-card' : 'ri-done ri-reopen'/);
  assert.match(js, /card \? el\('span', \{ class: 'ri-words' \}, ratingWords\(r\)\) : readLine\(r\)/);
  // The button's name and title still say whose it is.
  assert.match(js, /'aria-label': `Read\. Your rating: \$\{ratingWords\(r\)\}, only you see it\. Change your rating`/);
  assert.match(js, /title: card \? `Your rating: \$\{ratingWords\(r\)\}\. Only you see it\.` : null/);
  for (const f of ['site/css/reading-room.css', 'site/css/shell.css', 'shared/discover/rails.css'])
    assert.match(read(f), /\.card \.ri-wrap > button\.ri-card\{color:var\(--(dh-)?ink\);white-space:nowrap\}/, f);
  // Home's best rail: the action box holds the pair's 76 px under its 8 px either way, so a single line sits on row one.
  assert.match(read('site/css/reading-room.css'), /main\.dh-home \.dh-best \.rail \.card \.sv-ri\{align-self:stretch;margin-top:auto;padding-top:8px;min-height:52px\}/);
});
