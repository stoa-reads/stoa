// A club's own site (cltbb.com and any other own domain) keeps the Nov 11 sign-in look: "Forgot password?" sits
// beside the Password label, as before #328. Only stoareads.app (hosted) puts it on its own 44px row. Club-look rule:
// any change that renders on a club's own site goes to the owner first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

const app = appSource();
const forms = app.slice(app.indexOf('function signInForms('), app.indexOf('\n}\n', app.indexOf('function signInForms(')));

test('on a club’s own site Forgot password sits in the label row, plain link-button', () => {
  assert.match(forms, /class: hosted\(\) \? 'link-button forgot-link' : 'link-button',/);
  assert.match(
    forms,
    /: \[h\('div', \{ class: 'label-row' \}, h\('label', \{ for: 'signin-password' \}, 'Password'\), forgot\), passwordInput\]\)/,
  );
});

test('on stoareads.app it keeps its own 44px row under the field', () => {
  assert.match(
    forms,
    /\.\.\.\(hosted\(\)\s*\? \[\s*h\('label', \{ for: 'signin-password' \}, 'Password'\),\s*passwordInput,[^\]]*forgot,\s*\]/,
  );
});

test("the club door's Forgot password? is 44px tall to the touch, between the two fields, with nothing drawn moved (Vera A, R3-56)", () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  // 17px over 17.5px of text and 9.5px under: 44px, from the email field's bottom edge to the password field's top border.
  assert.match(
    css,
    /\.label-row \.link-button::after \{\n {2}content: '';\n {2}position: absolute;\n {2}inset: -17px -8px -9\.5px;\n\}/,
  );
});

test('the door’s two secondary ways in are the same link: Sign in with a code is underlined like Email me a sign-in link (Juno, #532)', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  const rule = css.slice(css.indexOf('\n.signin-code summary {'), css.indexOf('}', css.indexOf('\n.signin-code summary {')));
  assert.match(rule, /text-decoration: underline;/);
  assert.match(rule, /text-underline-offset: 0\.2em;/);
});
