import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// R3-80 (Juno, P2): an author page's rail moved 8 px at 1366 (CLS 0.034) when row-arrows.js added Previous and Next
// to its head. The head now holds their room from the first paint.
test('a Gallery rail head holds the arrows’ room from the first paint', () => {
  for (const f of ['shared/discover/menu.css', 'site/css/menu.css']) {
    const css = read(f);
    const media = css.slice(css.indexOf('@media (min-width:900px) and (hover:hover){\n.sec-h.has-arrows'));
    assert.match(media, /section\[data-rail\]:not\(:has\(\.rail-arrows\)\) > \.sec-h\{min-height:44px;align-items:center\}/, f);
    assert.match(media, /section\[data-rail\]:not\(:has\(\.rail-arrows\)\) > \.sec-h > :first-child\{margin-right:auto\}/, f);
    assert.match(media, /section\[data-rail\]:not\(:has\(\.rail-arrows\)\) > \.sec-h:not\(:has\(> \.row-arrows:not\(\[hidden\]\)\)\)::after\{content:"";flex:none;width:96px\}/, f);
  }
});
