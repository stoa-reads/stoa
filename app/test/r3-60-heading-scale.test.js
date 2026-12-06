import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const gatherings = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');

test('one heading scale on every address, stepping up at the site’s 900 px (R3-60)', () => {
  assert.match(css, /\n:root \{\n {2}--h-section: 1\.5rem;\n {2}--h-sub: 1\.25rem;\n\}/);
  assert.match(
    css,
    /@media \(min-width: 900px\) \{\n {2}:root \{\n {4}--h-section: 1\.875rem;\n {4}--h-sub: 1\.375rem;\n {2}\}\n\}/,
  );
  assert.doesNotMatch(css, /:root\[data-one\] \{\n {4}--h-section/);
});

test('page sections take --h-section and sections in a column or card take --h-sub, outside .com too', () => {
  assert.match(
    css,
    /:root :is\(\.porch-main h2, \.shelf-section > h2, \.me-reading > h2, \.me-books > h2\) \{\n {2}font-size: var\(--h-section\);/,
  );
  const end = css.indexOf('  ) {\n  font-size: var(--h-sub);');
  assert.ok(end > 0, 'the --h-sub rule');
  const sub = [null, css.slice(css.lastIndexOf(':root\n  :is(', end), end)];
  for (const s of [
    '.gathering h2',
    '.s3-h',
    '.members-page h2',
    '.settings-page .card > h2',
    '.calendar-feed > h2',
    '.home-clubs > h2',
    '.card.round .round-theme',
  ])
    assert.ok(sub[1].includes(s), s);
  assert.match(gatherings, /\{ class: 'card calendar-feed' \},\n {6}h\('h2', \{\}, 'Add every gathering to your calendar'\)/);
});

test('the side column’s headings are headings, in the club’s display face, not small labels', () => {
  assert.match(
    css,
    /:root \.porch-aside > section > h2:not\(:has\(\+ \.round-theme\)\) \{\n {2}font-family: var\(--font-display\);\n {2}font-weight: 500;/,
  );
});
