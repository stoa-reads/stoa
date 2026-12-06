import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

// UX-020: on a phone a failed submit showed its error below the fold, behind the sticky button.
test('a form with a sticky submit bar shows its message inside the bar', () => {
  const form = ui.slice(ui.indexOf('export function form('), ui.indexOf('export function showMessage('));
  assert.match(form, /querySelector\('\.form-submit'\)\?\.prepend\(status\)/);
  assert.match(form, /showMessage\(status\)/, 'errors are scrolled into view when off-screen');
});

test('the message in the sticky bar has a solid backdrop', () => {
  assert.match(css, /\.form-submit \.form-status:not\(:empty\) \{[^}]*background: var\(--raised\)/);
});
