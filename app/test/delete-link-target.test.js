// Audit VB4: Settings' "Delete my account" is a 44 px tap target, held on a club's own address until the owner says yes (#492).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const classes = new Set();
globalThis.document ??= {};
globalThis.document.documentElement ??= {};
globalThis.document.documentElement.classList = {
  toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
  contains: (c) => classes.has(c),
};
const hold = await import('../public/door-hold.js');

test('the 44 px delete link is held on a club’s own address only', () => {
  assert.equal(hold.DOOR_VB4, false);
  hold.holdDoor({});
  assert.equal(classes.has('door-held-vb4'), false, 'stoareads.com gets it');
  hold.holdDoor({ home: { app: 'https://stoareads.com' } });
  assert.equal(classes.has('door-held-vb4'), true, 'cltbb.com keeps today’s link');
  hold.holdDoor({});
});

test('the target is 44 px tall and only applies off the held door; the link keeps its quiet colour everywhere', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.delete-account-link a \{\n\s+color: var\(--color-ink-soft\);\n\}/);
  assert.match(css, /:root:not\(\.door-held-vb4\) \.delete-account-link a \{[^}]*min-height: 44px;/);
});
