import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// S-J02: a failed submit moves focus to the field the error is about (never <body>), marks it
// invalid, ties it to the message, and announces the message as an alert. S-J03: valid autocomplete.

const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const formFn = ui.slice(ui.indexOf('export function form('), ui.indexOf('export function showMessage('));

test('form() announces an error as an alert and focuses the field it names', () => {
  const caught = formFn.slice(formFn.indexOf('} catch (err) {'));
  assert.ok(caught.indexOf("setAttribute('role', 'alert')") < caught.indexOf('status.textContent = inPlainWords(err)'));
  assert.match(caught, /const bad = invalidField\(el, err\.message(, err\.field)?\)/);
  assert.match(caught, /bad\.setAttribute\('aria-invalid', 'true'\)/);
  assert.match(caught, /aria-describedby/);
  assert.match(caught, /bad\.focus\(\)/);
  // Re-enabled before focusing, so a disabled button never leaves focus on <body>.
  assert.ok(caught.indexOf('button.disabled = false') < caught.indexOf('bad.focus()'));
  assert.match(caught, /document\.activeElement === document\.body/);
});

test('invalidField prefers the field the server message names, then the browser-invalid one', () => {
  const fn = formFn.slice(formFn.indexOf('export function invalidField('));
  assert.match(fn, /text\.startsWith\(label\)/);
  assert.match(fn, /return named \|\| controls\.find\(\(c\) => !c\.validity\.valid\) \|\| null/);
});

test('editing a field clears its invalid mark', () => {
  assert.match(formFn, /addEventListener\('input', \(e\) => e\.target\.removeAttribute\?\.\('aria-invalid'\)\)/);
});

test('sign-in email uses a valid autocomplete token', () => {
  assert.doesNotMatch(app, /autocomplete: 'username email'/);
});

test('an empty writing box says "Write something first." and is focused, before anything is sent (lifecycle #9)', () => {
  assert.match(ui, /export const WRITE_FIRST = 'Write something first\.';/);
  const tried = formFn.slice(formFn.indexOf('try {'), formFn.indexOf('} catch (err) {'));
  assert.ok(tried.indexOf('textarea[required]') < tried.indexOf('await onsubmit('), 'checked before the request');
  assert.match(tried, /!t\.value\.trim\(\)/, 'spaces alone count as empty');
  assert.match(tried, /throw Object\.assign\(new Error\(WRITE_FIRST\), \{ field: blank\.name \}\)/);
});

test('authors are joined once each, wherever a page joins them (Juno, lifecycle #4)', async () => {
  const { authorList } = await import('../public/ui.js');
  assert.equal(authorList(['Charles T. Munger', 'Charles T. Munger']), 'Charles T. Munger');
  assert.equal(authorList([' Ann ', 'Bo', 'Ann'], ' and '), 'Ann and Bo');
  assert.equal(authorList(undefined), '');
  // No page joins an author list any other way.
  const { readdirSync } = await import('node:fs');
  for (const f of readdirSync(new URL('../public/', import.meta.url)).filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /authors\??\.join\(|authors \|\| \[\]\)\.join\(/, f);
  }
});
