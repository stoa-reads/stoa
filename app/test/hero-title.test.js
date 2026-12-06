// Vera A on #658: headless WebKit broke "Neoconservatism" as "Neocons / ervatis / m" in the book page hero. The title
// now shrinks until its longest word fits (down to the section size) and past that breaks at a soft hyphen with 3
// letters either side, as the typeset cover does, so it never breaks mid-word or orphans a letter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

class El {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attrs = {};
    this.props = {};
    this.style = { setProperty: (k, v) => (this.props[k] = v) };
  }
  setAttribute(k, v) {
    this.attrs[k] = v;
  }
  addEventListener() {}
  append(...c) {
    this.children.push(...c);
  }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  }
}
globalThis.Node ??= El;
globalThis.document ??= { createElement: (t) => new El(t) };

const { heroTitle } = await import('../public/cover.js');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('a long word gets soft hyphens with 3 letters either side, and its length sizes the title', () => {
  const h1 = heroTitle('Neoconservatism');
  assert.equal(h1.tag, 'h1');
  assert.equal(h1.textContent.replace(/\u00AD/g, '-'), 'Neo-c-o-n-s-e-r-v-a-t-ism');
  assert.equal(h1.props['--hero-run'], '15');
});

test('short titles are left alone, and straight apostrophes still curl', () => {
  const h1 = heroTitle("Poor Charlie's Almanack");
  assert.equal(h1.textContent, 'Poor Charlie’s Almanack');
  assert.equal(h1.props['--hero-run'], '9');
  assert.equal(heroTitle('Sapiens').props['--hero-run'], undefined);
});

test('the hero h1 shrinks to its longest word, and the tab title drops the soft hyphens', () => {
  assert.match(css, /\.book-hero-text \{\s*min-width: 0;\s*container-type: inline-size;/);
  assert.match(
    css,
    /\.book-hero-text h1 \{\s*--hero-max: var\(--t-display\);[^}]*font-size: max\(var\(--t-section\), min\(var\(--hero-max\), 100cqi \/ \(var\(--hero-run, 1\) \* 0\.6\)\)\);/,
  );
  assert.match(css, /\.book-hero-text h1 \{\s*--hero-max: var\(--t-title\);/);
  assert.equal(app.match(/main h1'\)\?\.textContent\.replace\(\/\\u00AD\/g, ''\)/g).length, 2);
});
