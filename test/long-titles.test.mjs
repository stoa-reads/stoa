// Vera B (Nov 14) and Juno's calls: a book title never cut at 320, decided by measured width; genre h1s fit beside the strip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { titleFit, H1_COLUMN, widestAt22 } from '../scripts/gallery.mjs';

const css = fs.readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');

test('titleFit: as is, a size down, or full width under the cover, by width at 22 px against the 144 px column', () => {
  assert.equal(H1_COLUMN, 144);
  assert.equal(titleFit('Deep Work'), '');
  assert.equal(titleFit('Empowered'), 'long');
  assert.equal(titleFit('Crucial Conversations'), 'long', 'a size down, where a 13-letter rule would leave it at 28');
  assert.equal(titleFit('Superforecasting'), 'long wide');
  assert.equal(titleFit('Acquiring Entrepreneurship'), 'long wide');
  assert.equal(titleFit('Supercommunicators'), 'long wide');
});

test('the CSS: 22 px floor, full width under the cover at the same cover size, wrap with a hyphen rather than cut', () => {
  assert.match(css, /\.bk h1\.long \{\n    font-size: 22px;/);
  assert.match(css, /\.bk:has\(h1\.wide\),\n  \.bk:has\(h1\.tall\) \{\n    grid-template-areas:\n      'cr cr'\n      'cv \.'\n      'hd hd'\n      'rs rs';/);
  assert.match(css, /\.bk h1 \{[^}]*overflow-wrap: break-word;\n  hyphens: auto;/);
  assert.match(css, /@media \(min-width: 900px\) \{\n  \.opener h1\.long \{\n    font-size: var\(--fs-h1\);/);
  assert.match(css, /\.opener h1 \{\n  overflow-wrap: break-word;\n  hyphens: auto;\n\}/);
  if (fs.existsSync(new URL('../site/book/crucial-conversations-patterson/index.html', import.meta.url))) {
    const page = fs.readFileSync(new URL('../site/book/crucial-conversations-patterson/index.html', import.meta.url), 'utf8');
    assert.match(page, /<html lang="en"/, 'the hyphen needs the language');
    if (page.includes('/css/gallery.css')) assert.match(page, /<h1 id="title" class="long">Crucial Conversations<\/h1>/);
  }
});

test('under 300 px a full-width title sizes down against 240, and no built full-width title has a wider word', () => {
  assert.match(css, /@media \(max-width: 299\.98px\) \{\n  \.bk h1\.wide \{\n    font-size: min\(22px, calc\(\(100vw - 2 \* var\(--gut\)\) \* 22 \/ 240\)\);/);
  assert.ok(widestAt22('Supercommunicators') <= 240);
  const dir = new URL('../site/book/', import.meta.url);
  if (!fs.existsSync(dir)) return;
  for (const d of fs.readdirSync(dir)) {
    const f = new URL(`${d}/index.html`, dir);
    if (!fs.existsSync(f)) continue;
    const t = fs.readFileSync(f, 'utf8').match(/<h1 id="title"[^>]*>([^<]*)<\/h1>/)?.[1];
    if (t && titleFit(t) === 'long wide') assert.ok(widestAt22(t) <= 240, `${d}: widest word ${widestAt22(t)} px at 22 px; raise 240 in gallery.css`);
  }
});

test('900 to 1280: a long genre title keeps a column its word fits, the strip shows two covers then three (Vera B on #540)', () => {
  assert.match(css, /@media \(min-width: 900px\) and \(max-width: 1099\.98px\) \{\n  \.opener:has\(h1\.long\) \.strip \.cov:nth-child\(n \+ 3\) \{\n    display: none;/);
  assert.match(css, /@media \(min-width: 1100px\) and \(max-width: 1279\.98px\) \{\n  \.opener:has\(h1\.long\) \.strip \.cov:nth-child\(n \+ 4\) \{\n    display: none;/);
});
