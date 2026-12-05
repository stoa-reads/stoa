import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tileLines, fitsTile, tileProof, tileProofInfo, tileProofClass, TILE_SPAN, PROOF_LINES_CHECKED } from '../scripts/tile-proof.mjs';

// Juno, SPEC-SHELL §7.2a: a tile proof reserves 2 lines and may grow to 3 at the 140 tile; never clipped, never ellipsis.
const shortNames = new Map([
  ['Financial Times and Goldman Sachs Business Book of the Year', 'FT Business Book'],
  ['Baillie Gifford Prize for Non-Fiction', 'Baillie Gifford Prize'],
]);
const surnames = new Map([
  ['Antony Beevor', 'Beevor'],
  ['Norman Naimark', 'Naimark'],
  ['Antulio Echevarria II', 'Echevarria'],
  ['Lynn Hunt', 'Hunt'],
]);
const opts = { shortNames, surnames };

test('the wrap never under-counts Chromium at the 140 tile (292 lines in both fonts, 2026-11-09)', () => {
  // Line counts Chromium gave in the tile span (Public Sans at 14px, the one interface face since SPEC-TYPE-SYSTEM).
  const real = {
    'Shortlisted for the FT Business Book': 2,
    'Finalist for the National Book Award': 3,
    'Shortlisted for the Royal Society Science Book Prize': 3,
    'Shortlisted for the Financial Times and Goldman Sachs Business Book of the Year, 2012': 6,
  };
  for (const [t, n] of Object.entries(real)) assert.ok(tileLines(t) >= n && tileLines(t) <= n + 1, `${t}: ${tileLines(t)}`);
  assert.equal(tileLines('Supercalifragilisticexpialidocious', 125), Infinity);
});

test('prizes: the verb stays, the short name replaces the prize, no year', () => {
  assert.equal(tileProof('Shortlisted for the Financial Times and Goldman Sachs Business Book of the Year, 2012', opts), 'FT Business Book shortlist'); // two lines, not three (PL18a)
  assert.equal(tileProof('Won the Baillie Gifford Prize for Non-Fiction, 2026, and 1 more prize', opts), 'Won the Baillie Gifford Prize');
  // No short name on file: the prize's own name, if it fits.
  assert.equal(tileProof('Won the Hayek Book Prize, 2020', opts), 'Won the Hayek Book Prize'); // no year on a tile (PL18a)
  assert.throws(() => tileProof('Shortlisted for the Financial Times and McKinsey Business Book of the Year, 2015', opts), /doesn't fit/);
});

test('recommenders: the names are the proof, full names when they fit, then the count (Juno, #687)', () => {
  assert.equal(tileProof('Recommended by Antulio Echevarria II', opts), 'Recommended by Antulio Echevarria II');
  assert.equal(tileProof('Recommended by Lynn Hunt and Norman Naimark', opts), 'Recommended by Lynn Hunt and Norman Naimark');
  // Two names too long for the tile: the count, never surnames with a count.
  assert.equal(tileProof('Recommended by Antony Beevor and Norman Naimark', opts), 'Recommended by 2 people');
  assert.equal(tileProof('Recommended by Antony Beevor and 4 more', opts), 'Recommended by Antony Beevor and 4 more');
  assert.equal(tileProof('Recommended by Antony Beevor, Norman Naimark and 3 more', opts), 'Recommended by Antony Beevor and 4 more');
  assert.equal(tileProof('Recommended by Antony Beevor and 4 more', { ...opts, span: 117, lines: 2 }), 'Recommended by 5 people');
  // No surname on file: the full line only if it fits.
  assert.equal(tileProof('Recommended by Joseph Henrich', opts), 'Recommended by Joseph Henrich');
  assert.equal(tileProof('Recommended by Michael Mandelbaum', opts), 'Recommended by Michael Mandelbaum');
  // Too long whole, one recommender: the name's own last word (a verified name with no surname on file).
  assert.equal(tileProof('Recommended by Supercalifragilisticexpialidocious Smith', opts), 'Recommended by Smith');
  assert.throws(() => tileProof('Recommended by Supercalifragilisticexpialidocious', opts), /doesn't fit/);
  // A hyphen is a break, as in the browser; the count form always stands whole.
  assert.equal(tileProof('Recommended by Viktor Mayer-Schönberger', opts), 'Recommended by Viktor Mayer-Schönberger');
  assert.equal(tileProof('Recommended by 12 people', opts), 'Recommended by 12 people');
});

test('3 lines is the hard cap at the 132 tile: a 4-line proof fails, unless its prize is checked (4 lines)', () => {
  assert.equal(TILE_SPAN, 117);
  assert.ok(fitsTile('Won the Royal Society Science Book Prize'));
  assert.ok(!fitsTile('Shortlisted for the Royal Society Science Book Prize'));
  assert.ok(!fitsTile('Won the Los Angeles Times Book Prize, Science & Technology, 2018'));
  const text = 'Shortlisted for the Wainwright Prize for Conservation Writing, 2026';
  assert.throws(() => tileProof(text, { shortNames: new Map(), checked: new Set() }), /doesn't fit 3 lines/);
  // A short name's category goes too (PL18a): "Wainwright Prize, Conservation" reads "Wainwright Prize" on a tile, and in two lines that is the noun form.
  const shortNames = new Map([['Wainwright Prize for Conservation Writing', 'Wainwright Prize, Conservation']]);
  assert.equal(tileProof(text, { shortNames, checked: new Set() }), 'Wainwright Prize shortlist');
  const nature = 'Shortlisted for the Wainwright Prize for Nature Writing, 2026';
  assert.throws(() => tileProof(nature, { shortNames: new Map(), checked: new Set() }), /doesn't fit 3 lines/);
  const p = tileProofInfo(nature, { shortNames: new Map(), checked: new Set(['Wainwright Prize for Nature Writing']) });
  assert.equal(p.text, 'Shortlisted for the Wainwright Prize for Nature Writing');
  assert.equal(p.lines, 4);
  assert.equal(tileProofClass(p), ' class="t4"');
  assert.equal(tileProofClass(tileProofInfo('Won the Hayek Book Prize, 2020')), '');
  assert.equal(PROOF_LINES_CHECKED, 4);
});

test('the proof line wraps in full: no clamp, so a long prize name never ends in an ellipsis (Juno, 09:50 UTC Nov 10)', () => {
  for (const [file, sel] of [['shell.css', '.gx .card .tr span'], ['reading-room.css', '.card .pf .tr span']]) {
    const css = readFileSync(new URL(`../site/css/${file}`, import.meta.url), 'utf8');
    assert.ok(css.includes(`${sel}{text-wrap:pretty;min-width:0}`), file);
    assert.doesNotMatch(css, new RegExp(`${sel.replace(/\./g, '\\.')}[^{]*\\{[^}]*line-clamp`), file);
  }
});

test('a best-of row\'s ", and N more" stays when it fits, else the line before it in its short form', () => {
  assert.equal(tileProof('Recommended by 3 people, and 1 more prize'), 'Recommended by 3 people, and 1 more prize');
  assert.equal(tileProof('Recommended by Sravana Borkataky-Varma, and 1 more prize', { span: 175, lines: 2 }), 'Recommended by Sravana Borkataky-Varma');
  assert.equal(tileProof('Recommended by Sravana Borkataky-Varma, and 1 prize', { span: 175, lines: 2 }), 'Recommended by Sravana Borkataky-Varma');
});
