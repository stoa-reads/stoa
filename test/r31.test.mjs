// R3-1 (Juno, round 3): every list of books takes search's S7 row under 600 px. F3 (UX audit Nov 28): its one status
// control is labelled under 600 too, as on /browse (Juno's nit on #729), with a 44 px target.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bestProof, BEST_SPAN } from '../scripts/tile-proof.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('gallery lists (genres, prizes, collections, authors): under 600 the labelled control sits on a 40 px line under the title (VB-59, F3)', () => {
  const css = read('site/css/gallery.css');
  const block = css.slice(css.indexOf('/* R3-1'));
  assert.match(block, /@media \(max-width: 599\.98px\) \{/);
  assert.match(block, /li\.row\.row:has\(> \.sv-ri\) \{\n    grid-template-columns: 56px minmax\(0, 1fr\);/);
  assert.match(block, /li\.row\.row > \.sv-ri \{\n    grid-column: 2;\n    grid-row: 2;[^}]*flex-direction: row;[^}]*min-height: 40px;\n    margin: 4px 0 0 -4px;/);
  assert.match(block, /li\.row\.row > \.sv-ri \.sv-s \{\n    display: inline-flex;\n    align-items: center;\n    gap: 8px;\n    height: 44px;\n    min-height: 44px;/);
  assert.doesNotMatch(block.slice(0, block.indexOf('/* Read, rated')), /clip-path: inset\(50%\);/, 'the words show');
});

test('Reading Room lists (people\'s lists, Best of): the same, ranked rows from 372, Today\'s book left alone', () => {
  const css = read('site/css/reading-room.css');
  const block = css.slice(css.indexOf('/* R3-1'));
  assert.match(block, /:not\(\.one\) > li\.brow\.brow:has\(> \.sv-ri\):not\(:has\(> \.n\)\)\{grid-template-columns:64px minmax\(0,1fr\)\}/);
  assert.match(block, /@media \(max-width:599\.98px\)\{\n  li\.brow\.brow:has\(> \.n\):has\(> \.sv-ri\)\{grid-template-columns:32px 64px minmax\(0,1fr\)\}/);
  assert.match(block, /li\.brow\.brow:has\(> \.n\) > \.sv-ri\{grid-column:-2\/-1;grid-row:2;[^}]*flex-direction:row;[^}]*min-height:40px;margin:4px 0 0 -4px\}/);
  assert.match(block, /li\.brow\.brow:has\(> \.n\) > \.sv-ri \.sv-s\{display:inline-flex;align-items:center;gap:8px;height:44px;min-height:44px;/);
});

test('the rows keep their aria-labels', { skip: process.env.STOA_GALLERY === '0' }, () => {
  const html = read('site/collection/prizes/index.html');
  assert.match(html, /<div class="sv-ri"><a class="sv-s" href="[^"]+" aria-label="Want to read [^"]+"/);
  assert.doesNotMatch(html, /<a class="ri" /, 'F3: one control');
});

test('Best of under 372: the rank goes inline before the title, and the icons keep their line under the title', { skip: process.env.STOA_GALLERY === '0' }, () => {
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.brow \.n-in\{display:none\}/);
  assert.match(css, /@media \(max-width:371\.98px\)\{\n  li\.brow\.brow:has\(> \.n\):has\(> \.sv-ri\)\{grid-template-columns:64px minmax\(0,1fr\)\}/);
  assert.match(css, /li\.brow\.brow:has\(> \.sv-ri\) > \.n\{display:none\}/);
  const html = read('site/best/2026/index.html');
  assert.match(html, /<span class="n-in" aria-hidden="true">1 <\/span>/);
});

test('Best of proof lines: strict lead-fit, shorter forms, never clamped', { skip: process.env.STOA_GALLERY === '0' }, () => {
  assert.equal(bestProof('Won the Euler Book Prize, 2017'), 'Won the Euler Book Prize, 2017');
  assert.equal(bestProof('Won the Kirkus Prize for Nonfiction, 2026', { span: 123 }), 'Kirkus Prize winner, 2026');
  assert.equal(bestProof('Shortlisted for the Baillie Gifford Prize for Non-Fiction, 2026, and 1 more prize', { span: 123 }), 'Baillie Gifford shortlist, 2026');
  assert.equal(bestProof('Finalist for the National Book Award for Nonfiction, 2025', { span: 123 }), 'National Book Award finalist', 'then without the year');
  assert.equal(bestProof('Recommended by Antony Beevor'), 'Recommended by Antony Beevor');
  // Two names that don't fit: the count, never surnames (Juno, #687: the names are the proof, else the count).
  assert.equal(bestProof('Recommended by Antony Beevor and Norman Naimark', { span: 140 }), 'Recommended by 2 people', 'then the count');
  assert.equal(bestProof(''), '');
  // The measured span (183 at 320): a lead name and a count fit two lines.
  assert.equal(BEST_SPAN, 183);
  assert.equal(bestProof('Recommended by Lenny Rachitsky and 9 more'), 'Recommended by Lenny Rachitsky and 9 more');
  const html = read('site/best/2026/index.html');
  assert.doesNotMatch(html, /Non-Fiction shortlist|line-clamp/);
  // London Falling (the Baillie Gifford row this used) now leads with a judge's pick (#697), so a still-prize-led row is checked.
  assert.match(html, /<p class="tr"><span class="tr-n">Wainwright Prize shortlist, 2026<\/span><span class="tr-w">Shortlisted for the Wainwright Prize/, 'desktop keeps the fuller line');
  const css = read('site/css/reading-room.css');
  assert.match(css, /@media \(max-width:599\.98px\)\{\.brow \.tr-n\{display:inline\}\.brow \.tr-w\{display:none\}\.brow \.tr-wide\{display:none\}\}/);
});

test('the Society page\'s rows are plain brows with the icon pair, so the S7 row covers them', { skip: process.env.STOA_GALLERY === '0' }, () => {
  const html = read('site/society/index.html');
  assert.match(html, /<ul class="rank soc-list"[^>]*><li class="brow"[^>]*>(?:(?!<\/li>).)*<div class="sv-ri"><a class="sv-s"/s);
  assert.doesNotMatch(html, /<ul class="rank soc-list"[^>]*><li class="brow"[^>]*><span class="n"/, 'unranked, so the 64 | 1fr | 44 row');
});
