// SP-10 shared-UI a11y P3s: F2-2 (focus under the phone tab bar), S-J08 (skip link), S-J09 (landmark).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (f) => readFile(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('F2-2: on phones every page leaves room for the tab bar when a control gets focus', async () => {
  const css = await read('styles.css');
  assert.match(
    css,
    /@media \(max-width: 720px\) \{\s*html:has\(\.tab-bar\):not\(:has\(\.form-submit\)\) \{\s*scroll-padding-bottom: calc\(var\(--tab-bar\) \+ var\(--s4\)\);/,
  );
  // The roomier form rule still applies on forms with a sticky submit bar.
  assert.match(css, /html:has\(\.form-submit\) \{\s*scroll-padding-bottom: calc\(var\(--tab-bar\) \+ var\(--s9\)\);/);
});

test('S-J08: a fresh load leaves focus alone; moving within the app focuses the new page', async () => {
  const app = await read('app.js');
  assert.match(app, /if \(moved\) main\.focus\(\{ preventScroll: true \}\);/);
  assert.doesNotMatch(app, /\n {2}main\.focus\(\{ preventScroll: true \}\);/);
  assert.match(
    app,
    /function navigate\(path\) \{[^}]*?if \(leavesShell\(path\)\) return;\s*(\/\/[^\n]*\n\s*)?path = clubHref\(path\);\s*(\/\/[^\n]*\n\s*)?(if \(routingTo && path\.split\('#'\)\[0\] === routingTo\) return;\s*)?moved = true;/,
  );
  assert.match(
    app,
    /addEventListener\('popstate', \(\) => \{\s*(\/\/[^\n]*\n\s*)?(if \(doors\(\)\??\.popped\(\)\) return;\s*)?moved = true;/,
  );
});

test('S-J09: the week’s question is a plain block inside the talk, not a nested aside', async () => {
  const talk = await read('talk.js');
  assert.match(talk, /h\(\s*'div',\s*\{ class: 'week-question' \}/);
  assert.doesNotMatch(talk, /'aside',\s*\{ class: 'week-question' \}/);
});
