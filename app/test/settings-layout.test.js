import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Settings, laid out (public/settings-layout.js; Juno, UX audit Dec 9): sections in a fixed order, a list of them
// beside the page from 900 px and a row of jump links on a phone, and every part flat under a rule.
const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const layout = pub('settings-layout.js');
const app = pub('app.js');
const css = pub('styles.css');
const sw = pub('sw.js');

test('Settings opens with your profile and lists its sections from the headings it drew', () => {
  assert.match(app, /const layout = import\('\.\/settings-layout\.js'\);/);
  assert.match(
    app,
    /sl\.profileSection\(me\),\s*\/\/[^\n]*\n\s*readingPageSection\(me, reader\),\s*sl\.tasteSection\(\),\s*accountSection\(/,
  );
  assert.match(layout, /h\('h2', \{ id: 'profile' \}, 'Your profile'\)/);
  assert.match(layout, /body\.querySelectorAll\('h2'\)/);
  // A jump doesn't push a history entry: a fragment move fires popstate and the router would draw the page again.
  assert.match(layout, /e\.preventDefault\(\);/);
  assert.match(layout, /history\.replaceState\(/);
  // The bare Your taste link over the page is gone; it's a section like the rest.
  assert.doesNotMatch(app, /'club-settings-link' \},\s*h\('a', \{ href: '\/taste'/);
});

test('the layout module is off the first load and in the offline copy', () => {
  assert.doesNotMatch(app, /^import[^\n]*settings-layout/m);
  assert.match(sw, /'\/settings-layout\.js',/);
});

test('the email hint names organizers only to a member of a club', () => {
  assert.match(app, /emailCard\(m, Boolean\(me\.club\)\)/);
  assert.match(app, /'Only you see it\. Used for sign-in links\. A new address works once you confirm it\.'/);
});

test('no Settings button is the page’s one blue button, and Invite friends sits flat like every part', () => {
  assert.match(app, /\{ class: 'another-device' \},\s*h\(\s*'button',\s*\{\s*type: 'button',\s*class: 'secondary',/);
  assert.match(
    css,
    /:root \.settings-page\.sl :is\(\.keys-card, \.settings-section\) \{[^}]*border-top: 1px solid var\(--rule\);[^}]*box-shadow: none;/,
  );
  assert.match(css, /@media \(min-width: 900px\) \{\s*\.sl-grid \{\s*grid-template-columns: 12rem minmax\(0, 1fr\);/);
});
