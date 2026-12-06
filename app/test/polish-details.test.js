import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('Discover rows show author and year, with a prize on its own line', () => {
  const discover = read('discover.js');
  assert.match(discover, /\[authorOf\(book\), yearOf\(book\)\]/);
  assert.doesNotMatch(discover, /\[authorOf\(book\), book\.prize\]/);
  assert.match(discover, /pick-row-prize/);
});

test('"How we pick" states a rule, the same words as stoareads.com', () => {
  const discover = read('discover.js');
  assert.match(discover, /A person picks every book on these lists, and each one says why\./);
  assert.doesNotMatch(discover, /hand a friend/);
});

test('starting a club sits with the clubs, not in the Me menu', () => {
  assert.match(read('mobile.js'), /hosted \? item\('\/clubs\/new', 'Start a club'\) : null/);
  assert.doesNotMatch(read('app.js'), /item\('\/clubs\/new'/);
});

test('touch screens get 44px small buttons and tap-sized link buttons', () => {
  const css = read('styles.css');
  const coarse = css.slice(css.lastIndexOf('@media (pointer: coarse)'));
  assert.match(coarse, /button\.small[\s\S]*min-height: 2\.75rem/);
  assert.match(coarse, /\.link-button\.tap/);
});

test('Public and Only my clubs on the reader page are 44px on touch, on stoareads.com only (VA3)', () => {
  const css = read('styles.css');
  const coarse = css.slice(css.indexOf('/* On touch screens every control is at least 44px tall. */'));
  assert.match(coarse, /:root\[data-one\] \.page-card \.segmented button \{\s*min-height: 2\.75rem;/);
  assert.match(read('reading-page.js'), /seg\(true, 'Public'\),\s*seg\(false, 'Only my clubs'\),/);
});

test('one heading scale with stoareads.com: sections 30/24 px, sub-sections 22/20 px (PA1; every address since R3-60)', () => {
  const css = read('styles.css');
  assert.match(css, /\n:root \{\s*--h-section: 1\.5rem;\s*--h-sub: 1\.25rem;\s*\}/);
  assert.match(css, /@media \(min-width: 900px\) \{\s*:root \{\s*--h-section: 1\.875rem;\s*--h-sub: 1\.375rem;/);
  assert.match(css, /:root\[data-one\] \.shelf-section > h2 \{\s*font: 500 var\(--h-section\)/);
  assert.match(
    css,
    /:root\[data-one\] \.settings-page \.page-card h2,\s*:root\[data-one\] \.settings-page \.account > h2 \{\s*font: 500 var\(--h-sub\)/,
  );
  // Every rule that uses them starts at :root: data-one for stoareads.com's face, or :root for the size alone on a
  // club's own address, which keeps its own fonts (R3-60, test/r3-60-heading-scale.test.js).
  for (const m of css.matchAll(/^([^\n{]*)\{[^}]*var\(--h-(?:section|sub)\)/gm))
    // A selector list starts at :root on its own line; a wrapped :is( list ends on its closing ")".
    assert.match(m[1].trim(), /^(?::root\b|\)$)/, m[1]);
});

test('the Me tab label sits on the line of the others: the photo takes the icon pill height (VA12)', () => {
  assert.match(read('styles.css'), /:root\[data-one\] \.tab-me > \.avatar \{\s*margin-block: 3px;/);
});

test('the round card: its label stays small and the round name under it is the sub-section heading (Juno, #498)', () => {
  const css = read('styles.css');
  assert.match(
    css,
    /:root\[data-one\] \.porch-aside > section > h2:not\(:has\(\+ \.round-theme\)\),\s*:root\[data-one\] \.card\.round \.round-theme,/,
  );
  assert.match(css, /:root\[data-one\] \.card\.round > h2:has\(\+ \.round-theme\) \{\s*color: var\(--color-ink-soft\);/);
});

test('For you: the footer waits unseen while the picks load, so the rows never push it down (R3-19)', () => {
  assert.match(read('foryou.js'), /h\('p', \{ class: 'muted for-you-wait' \}, 'Finding your picks…'\)/);
  assert.match(read('styles.css'), /body:has\(\.for-you-wait\) \.site-footer \{\s*visibility: hidden;\s*\}/);
});

test('R3-22: Discover holds what sits under its lists while they load, and the topic row its height', () => {
  const discover = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  assert.match(discover, /h\('p', \{ class: me \? 'muted discover-wait' : 'muted' \}, 'Opening the lists…'\)/);
  for (const file of ['styles.css', 'styles-club.css']) {
    const css = readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
    assert.match(
      css,
      /body:has\(\.discover-wait\) :is\(\.site-footer, \.how-we-pick, \.discover-foot\) \{\s*visibility: hidden;/,
      file,
    );
    assert.match(css, /\.topic-chips:empty \{\s*min-height: calc\(44px \+ var\(--s1\)\);/, file);
    assert.match(css, /@media \(min-width: 720px\) \{[^@]*\.topic-chips:empty \{\s*min-height: 44px;/, file);
  }
});
