// R3-69 (Juno): Settings and Club settings are one document. Every part's closing button sits 24 px (--s5) under what
// is above it; the segmented control's buttons are 44 px; Club settings' parts sit on the page under h2s.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const brand = readFileSync(new URL('../public/brand.js', import.meta.url), 'utf8');
const tokens = Object.fromEntries([...css.matchAll(/--(s\d):\s*([\d.]+)rem;/g)].map(([, k, v]) => [k, Number(v) * 16]));
const tail = css.slice(css.indexOf('/* R3-69 (a)'));

test('a closing button sits 24 px under what is above it, the grid gap included', () => {
  assert.equal(tokens.s5, 24);
  assert.match(tail, /margin-top: calc\(var\(--s5\) - var\(--closer-gap\)\);/);
  // The gap the sum takes off is each part's own grid gap: a grid part sets --s2, which is its gap; a block form, 0.
  assert.match(tail, /\) \{\s*--closer-gap: var\(--s2\);/);
  assert.match(tail, /\) \{\s*--closer-gap: 0px;/);
  assert.match(css, /:root \.settings-page > :is\(\.settings-section, section\.card\) \{[^}]*gap: var\(--s2\);/);
  assert.match(css, /:root \.settings-page \.page-card,\s*:root \.settings-page \.account > \.card \{[^}]*gap: var\(--s2\);/);
  // What sits right above the button gives up its own bottom margin, so only the 24 px count.
  assert.match(tail, /> :has\(\+ :is\(button:not\(\.link-button\)[^{]*> :last-child \{\s*margin-bottom: 0;/);
  assert.match(css, /:root \.settings-page \.another-device \{\s*padding-top: 0;\s*border-top: 0;/);
});

test('the segmented control’s buttons are 44 px tap targets', () => {
  assert.match(css, /:root \.settings-page \.segmented button \{\s*min-height: 44px;/);
});

test('Club settings’ parts are h2s on the page, one column, like Settings', () => {
  for (const t of ['The club', 'Who can join', 'Choosing the next book']) assert.ok(app.includes(`h('h2', {}, '${t}')`), t);
  assert.ok(brand.includes("h('h2', {}, 'Club look')"));
  assert.ok(!/h\('h3', \{\}, '(The club|Who can join|Choosing the next book|Club look)'\)/.test(app + brand));
  assert.match(css, /:root \.settings-page > :is\(\.settings-section, section\.card\) > \* \{\s*grid-column: 1;/);
  assert.match(
    css,
    /:root \.settings-page > :is\(\.settings-section, section\.card\) > h2 \{[^}]*font: 500 var\(--h-sub\) \/ var\(--lh-section\) var\(--font-display\);/,
  );
  assert.match(
    css,
    /:root \.settings-page > :is\(\.settings-section, section\.card\) \{[^}]*background: none;[^}]*box-shadow: none;/,
  );
});

test('Club look’s last field and the next-book choices leave the 24 px to the button alone (Vera, #543)', () => {
  assert.match(css, /\.club-look form > fieldset:last-of-type > \.grid > \.field \{\s*margin-bottom: 0;/);
  assert.match(css, /\.club-look form > fieldset:last-of-type > \.grid \{\s*row-gap: calc\(var\(--s4\) \+ var\(--s1\)\);/);
  assert.match(css, /:root \.settings-page fieldset\.pick-modes \{\s*margin: 0;\s*padding: 0;\s*border: 0;/);
  const club = readFileSync(new URL('../public/styles-club.css', import.meta.url), 'utf8');
  assert.ok(club.includes('fieldset.pick-modes'), 'the club sheet carries the reset too');
});
