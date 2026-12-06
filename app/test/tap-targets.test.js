// DEVICE-A11Y-FINDINGS A1, A2 (Vera, Nov 13): the header's brand link and the footer's links are 44 px boxes of their
// own, grown by padding that an equal negative margin gives back, so nothing moves (the layer of item 3 didn't count:
// the gate measures the link's own box).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('the brand link is at least 44 x 44, with its padding given back', () => {
  assert.match(
    css,
    /\.brand \{\n {2}min-width: 44px;\n {2}min-height: 44px;\n {2}padding: var\(--s3\);\n {2}margin: calc\(-1 \* var\(--s3\)\);\n\}/,
  );
});

test('the footer links are at least 44 px tall, with the extra height given back', () => {
  assert.match(css, /\.site-footer a \{\n {2}padding-block: var\(--s4\);\n {2}margin-block: calc\(-1 \* var\(--s4\)\);\n\}/);
  assert.doesNotMatch(css, /\.brand::after|\.site-footer a::after/);
});
