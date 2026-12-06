// R3-59 (round 4, rows 4 to 12): the small standalone controls on app pages are 44px to the touch, vertically, with
// nothing drawn moved: an unseen ::after centred on each, as R3-56 did for Forgot password?.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const SELECTORS = [
  '.react-pick > div > button',
  '.post-tools > .link-button.small',
  '.note-tools > .link-button.small',
  '.members-more > a',
  '.feature-body > h2 > a',
  '.step-title a',
  '.round-next-slot > p > a',
  '.invite-line > button.small',
  '.invite-or > .link-button',
  '.eyebrow > a',
  '.amazon > a',
  '.site-nav > a',
  '.site-nav > .hd-dm > a',
  'summary.nav-me',
];

test('each small control gets a 44px unseen ::after, vertical only, over later neighbours', () => {
  const at = css.indexOf('/* 44px to the touch, vertical only');
  assert.ok(at > 0);
  const block = css.slice(at, css.indexOf('/* The Me menu', at));
  const [own, after] = block.split(')::after {');
  for (const s of SELECTORS) {
    assert.ok(own.includes(`  ${s},`) || own.includes(`  ${s}\n`), `${s} is positioned`);
    assert.equal(own.split(`  ${s}`).length, 3, `${s} is in both lists`);
  }
  assert.match(own, /\) \{\n {2}position: relative;\n\}/);
  assert.match(after, /^\n {2}content: '';\n {2}position: absolute;\n {2}inset: min\(0px, calc\(\(100% - 44px\) \/ 2\)\) 0;\n/);
  assert.match(after, /z-index: 1;/);
});

test('the Me menu items are 44px themselves, since they stack', () => {
  assert.match(
    css,
    /\.me-menu-panel li > a,\n\.me-menu-panel li > \.link-button \{\n {2}display: flex;\n {2}align-items: center;\n {2}justify-content: flex-start;\n {2}min-height: 44px;\n\}/,
  );
});

test('the header club link clips without hiding its hit area', () => {
  assert.match(
    css,
    /\.site-nav a\.nav-club \{\n {2}max-width: 14rem;\n(?: {2}\/\*[^*]*\*\/\n)? {2}overflow: clip;\n {2}overflow-clip-margin: 7px;/,
  );
});

test('an open reaction picker is never under the next note', () => {
  assert.match(css, /:is\(\.note, \.post\):has\(details\.react-pick\[open\]\) \{\n {2}position: relative;\n {2}z-index: 6;\n\}/);
  assert.match(css, /\.note \{[^}]*animation: rise var\(--move\) var\(--ease\) backwards;/);
});

test('when a row of tools wraps, the hit areas pass under the neighbouring controls (Vera A, #534)', () => {
  assert.match(
    css,
    /:is\(\.note-tools, \.post-tools\) > :not\(\.link-button\.small\) \{\n {2}position: relative;\n {2}z-index: 2;\n\}/,
  );
});
