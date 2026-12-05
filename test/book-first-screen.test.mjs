// UX pass #1 (Juno): a catalog book page's first screen carries one sourced proof line, and nothing
// when there is no proof. Broken covers never show the browser's broken-image icon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { proofLine, build, readOverlay } from '../scripts/books.mjs';
import { OLD_ONLY } from './mode.mjs';

const prize = (status, year, prizeName = 'Fixture Prize') => ({ status, year, prize: prizeName, url: `https://example.com/${status}-${year}`, checked: 'Nov 2026' });
const evWith = (...lines) => ({ byWork: new Map([['w', lines]]) });
const rec = (type, show, published) => ({ type, show, published, url: `https://example.com/${show}` });

test('proof is the strongest prize, linked to its source', () => {
  const html = proofLine({ id: 'w', recognition: [prize('longlist', 2020), prize('winner', 2019)] }, null);
  assert.match(html, /^<a href="https:\/\/example\.com\/winner-2019">Winner of the 2019 Fixture Prize<span aria-hidden="true">&nbsp;↗<\/span><\/a>$/);
});

test('without a prize, the newest recommendation; readings and discussion never count', () => {
  const ev = evWith(rec('neutral_discussion', 'Talk', '2026-03-01'), rec('explicit_recommendation', 'Older Show', '2024-01-01'), rec('editorial_pick', 'Newer Show', '2025-01-01'));
  assert.match(proofLine({ id: 'w' }, ev), />Recommended on Newer Show</);
  assert.equal(proofLine({ id: 'w' }, evWith(rec('stated_reading', 'Talk', '2026-01-01'), rec('author_interview', 'Talk', '2026-01-01'))), '');
});

test('a recommendation without a date is skipped, never a crash (Vera, #141)', () => {
  const ev = evWith(rec('explicit_recommendation', 'Undated Show', undefined), rec('editorial_pick', 'Dated Show', '2025-01-01'));
  assert.match(proofLine({ id: 'w' }, ev), />Recommended on Dated Show</);
  assert.equal(proofLine({ id: 'w' }, evWith(rec('explicit_recommendation', 'Undated Show', undefined))), '');
});

test('no proof, no line: nothing is generated', { skip: OLD_ONLY }, () => {
  assert.equal(proofLine({ id: 'w' }, null), '');
  const { files } = build(undefined, undefined, readOverlay());
  const pages = Object.entries(files).filter(([f]) => /^site\/book\/[^/]+\/index\.html$/.test(f));
  const withProof = pages.filter(([, h]) => h.includes('class="book-proof"'));
  assert.ok(withProof.length > 0);
  for (const [f, h] of withProof) {
    const shown = h.match(/class="book-proof"><a [^>]*>([^<]+)</)[1];
    const below = h.slice(h.indexOf('class="book-main"'));
    assert.ok(!below.includes(`>${shown}<`), `${f}: the proof line's prize is not repeated below (Juno nit 1)`);
  }
  // On a phone the Keep slot comes straight after the head, before recognition and Read next.
  const css = ['core', 'home', 'books', 'pages'].map((n) => readFileSync(new URL(`../site/css/${n}.css`, import.meta.url), 'utf8')).join('\n');
  assert.match(css, /'cover head'\s*'lede lede'\s*'act act'\s*'main main'\s*'more more'\s*'extra extra'\s*'src src'/);
});

test('a cover that fails to load is dropped, so the drawn cover shows (Juno)', () => {
  const js = readFileSync(new URL('../site/site.js', import.meta.url), 'utf8');
  assert.match(js, /const COVER = 'img\.book-cover, img\.find-cover, \.cover img, \.cv-box img\.cv'/);
  assert.match(js, /addEventListener\('error', [^\n]*, true\)/);
  assert.match(js, /img\.complete && img\.naturalWidth === 0/);
});
