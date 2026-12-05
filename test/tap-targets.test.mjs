// Tap targets of 44 px on .com (Vera's device pass, sprint-5/DEVICE-A11Y-FINDINGS.md items 2, 4 and 5, Nov 12),
// and the gap above a person's list (Juno on #462).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('sub-genre links are 44 px tall, the rows of links have no extra gap', () => {
  const css = read('site/css/gallery.css');
  assert.match(css, /\.g-subs ul \{\n  display: flex;\n  flex-wrap: wrap;\n  gap: 0 24px;/);
  assert.match(css, /\.g-subs li \{\n  display: inline-flex;\n  align-items: baseline;\n  line-height: 44px;\n\}/);
  assert.match(css, /\.g-subs a \{\n  display: inline-block;\n\}/);
});

test('a genre row title stretches over its whole row, so the row is the target', () => {
  const css = read('site/css/gallery.css');
  assert.match(css, /\.row \{\n  position: relative;\n\}/);
  assert.match(css, /\.row-t::after \{\n  content: '';\n  position: absolute;\n  inset: 0;\n\}/);
});

test('the search button is 44 by 44, in the shared source and the served copy', () => {
  for (const p of ['shared/discover/menu.css', 'site/css/menu.css']) assert.match(read(p), /\.sf-go\{width:44px;height:44px;/, p);
  // The header bar's buttons are 44 × 44 boxes themselves (Vera S1, Nov 13), over the bar's 1 px border so its height
  // holds; the arrow's 34 px square is drawn inside by ::before, where it was.
  for (const p of ['shared/discover/menu.css', 'site/css/menu.css']) {
    assert.match(read(p), /\.sf-hd \.sf-go\{position:relative;width:44px;height:44px;margin:-1px -4px -1px 0;/, p);
    assert.match(read(p), /\.sf-hd \.sf-go::before\{content:'';position:absolute;inset:5px 4px 5px 6px;border-radius:var\(--r-control,8px\);background:var\(--sf-go\)\}/, p);
    assert.match(read(p), /\.sf-hd \.sf-x\{height:44px;margin:-1px 4px -1px 0\}/, p);
    assert.doesNotMatch(read(p), /\.sf-hd \.sf-go::after/, p);
  }
});

test('the footer logo is 44 px tall and footer links at least 44 px wide', () => {
  const shell = read('site/css/shell.css');
  assert.match(shell, /\.ft-in \.logo\{min-height:44px;align-items:center\}/);
  // 6 px of padding each side, taken back by the margin, so every gap is the nav's 24 px whatever a word's width (Juno, #520).
  for (const p of ['site/css/shell.css', 'site/css/reading-room.css', 'shared/discover/site-footer.css']) assert.match(read(p), /\.ft nav a\{display:inline-block;min-width:44px;[^}]*padding:12px 6px;margin-inline:-6px\}/, p);
});

test('a person page starts its list 40px under the count line, the genre page gap (Juno on #581)', () => {
  const css = read('site/css/gallery.css');
  assert.match(css, /\.sunk-band:has\(> \.person\):has\(\+ \.sec \.rows\) > \.person \{\n  padding-bottom: 0;\n\}/);
  assert.match(css, /\.sunk-band:has\(> \.person\) \+ \.sec:has\(> #list\) \{\n  margin-top: 40px;\n\}/);
  assert.doesNotMatch(css, /\.sunk-band:has\(> \.person\) \+ \.sec:has\(> #list\) \{\n\s*margin-top: var/);
  assert.match(css, /\.opener \{\n    grid-template-columns: minmax\(0, 1fr\) auto;\n    align-items: end;\n    padding-top: var\(--s5\);\n    padding-bottom: var\(--s6\);/);
});
