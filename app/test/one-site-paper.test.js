import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const header = (scheme) => {
  // .com's header tokens as the app's stylesheet draws them in the mode (light, then the dark block).
  const blocks = [...css.matchAll(/:root\[data-one\] > body > header\.hd:not\(\.site-header\) \{([^}]*)\}/g)].map((m) => m[1]);
  const block = scheme === 'dark' ? blocks.find((b) => /--bg:\s*#111215/.test(b)) : blocks[0];
  return block.match(/--bg:\s*(#[0-9a-f]{6})/i)[1].toLowerCase();
};
const paper = (scheme) => {
  const light = css.match(/:root\[data-one\] \{\s*--one-paper:\s*(#[0-9a-f]{6});\s*--color-background:\s*var\(--one-paper\);/i);
  const dark = css.match(/@media \(prefers-color-scheme: dark\) \{\s*:root\[data-one\] \{\s*--one-paper:\s*(#[0-9a-f]{6});/i);
  return (scheme === 'dark' ? dark[1] : light[1]).toLowerCase();
};

// UX-10: in the one-site mode the page under .com's header takes the header's paper, light and dark, so no seam
// shows where the header ends. stoareads.app (no data-one) keeps its own background.
test("in the mode the page background is the header's, light and dark", () => {
  assert.equal(paper('light'), header('light'));
  assert.equal(paper('dark'), header('dark'));
  assert.equal(paper('light'), '#fbfbf9');
  assert.equal(paper('dark'), '#111215');
});

test('the app keeps its own background outside the mode', () => {
  assert.match(css, /--color-background: #f7f8fa;/);
});

// Juno, #405: the club's band (mark, name, tabs) stands on the page paper in the mode, not on --color-surface. It is a
// .club-space, whose --color-background is the club's, so it names the mode's paper.
test('in the mode the club band takes the page paper, and keeps its rule', () => {
  assert.match(css, /:root\[data-one\] \.club-nav \{\s*background: var\(--one-paper\);\s*\}/);
  assert.match(css, /\.club-nav \{[^}]*border-bottom: 1px solid var\(--edge\);/);
});
