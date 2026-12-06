// Club /discover (round 5): from 720 px through 1172 px the ten topic chips take two rows, and the empty row holds both,
// so the lists and Pick one for me land without moving the page (CLS 0.021 to 0 at 721 and 1024).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('the empty topic row holds two chip rows between 720 and 1172 px', () => {
  const m = css.match(/@media \(min-width: 720px\) and \(max-width: 1172px\) \{\s*\.topic-chips:empty \{\s*min-height: ([^;]+);/);
  assert.ok(m, 'the two-row hold is there');
  assert.equal(m[1].trim(), 'calc(2 * 44px + var(--s2))');
});

test('the gap it counts is the chip row gap', () => {
  assert.match(css, /\.chips \{\s*display: flex;\s*flex-wrap: wrap;\s*gap: var\(--s2\);/);
});

// Juno (#540): the 720-1172 px band was measured with these nine topics plus All. If the list or a label changes, this
// fails, so the band is measured again (or the chips are drawn in the first paint and the hold goes).
test('the chip hold was measured with these topics: change them and measure the band again', async () => {
  const { DISCOVER_SHELVES } = await import('../src/picks.js');
  assert.deepEqual(
    DISCOVER_SHELVES.map((s) => s.label),
    ['History', 'Science', 'Lives', 'Philosophy', 'The Stoics', 'Character', 'Psychology', 'Work and craft', 'Nature and travel'],
  );
});
