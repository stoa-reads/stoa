// R3-68 (Juno): every Settings part gets one treatment. On the page under a rule, an h2 on --h-sub in the display face,
// buttons that fit their words from 600 px and run full width below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('Your reading page and the account parts share one ruled, cardless section', () => {
  const m = css.match(/:root \.settings-page \.page-card,\s*:root \.settings-page \.account > \.card \{([^}]*)\}/);
  assert.ok(m);
  for (const d of ['background: none', 'border: 0', 'border-top: 1px solid var(--rule)', 'border-radius: 0', 'box-shadow: none'])
    assert.ok(m[1].includes(d), d);
});

test('each part is headed by an h2 on --h-sub in the display face', () => {
  assert.match(
    css,
    /:root \.settings-page \.page-card > h2,\s*:root \.settings-page \.account > \.card > h2 \{[^}]*font: 500 var\(--h-sub\) \/ var\(--lh-section\) var\(--font-display\)/,
  );
  for (const head of [
    "h('h2', {}, 'Email')",
    "h('h2', { id: 'password-title' }",
    "h('h2', { id: 'devices-title' }",
    "h('h2', {}, 'Email updates')",
    "h('h2', { id: 'in-clubs-title' }",
    "h('h2', { id: 'signin-with-title' }",
  ])
    // Sign in with is off the first load (sign-in-with.js), headed the same way.
    // Password is off the first load too (settings-layout.js, Dec 9).
    assert.ok(
      (
        app +
        readFileSync(new URL('../public/sign-in-with.js', import.meta.url), 'utf8') +
        readFileSync(new URL('../public/settings-layout.js', import.meta.url), 'utf8')
      ).includes(head),
      head,
    );
  assert.doesNotMatch(app, /id: 'account-title', class: 'sr-only'/);
});

test('buttons run full width under 600 px and fit their words from 600 px', () => {
  assert.match(css, /:not\(\.link-button, \.segmented button, \.device-list button\) \{\s*width: 100%;/);
  assert.match(
    css,
    /@media \(min-width: 600px\) \{[^}]*:not\(\.link-button, \.segmented button, \.device-list button\) \{\s*width: auto;\s*justify-self: start;/,
  );
});

test('an empty live region on Settings stays in the accessibility tree, out of sight (Vera, #541)', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.page-card > :empty:not\(\[role='status'\], \[aria-live\]\) \{\s*display: none;/);
  assert.match(css, /\.page-card > :is\(\[role='status'\], \[aria-live\]\):empty,[^{]*\{[^}]*clip-path: inset\(50%\)/);
});
