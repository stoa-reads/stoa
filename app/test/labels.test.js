import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');

// UX-015: a label must point at the control, not at a wrapper around it (the page address field).
test('field() labels the input inside a wrapper, not the wrapper', () => {
  const field = ui.slice(ui.indexOf('export function field('), ui.indexOf('export function initials('));
  assert.match(field, /querySelector\('input, select, textarea'\)/);
  assert.match(field, /control\.id = id/);
  assert.doesNotMatch(field, /input\.id = id/);
});
