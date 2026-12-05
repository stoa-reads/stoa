// Page size (Juno, Nov 15): prize pages page by whole years, and genre pages ship rows only, with the Grid view built
// from those rows in the browser. Both keep every page under the 100 KB HTML limit as the catalog grows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from '../scripts/books.mjs';
import { prizePages, yearSpan, yearPager, PRIZE_PER_PAGE } from '../shared/collections/collections.mjs';

const yrs = (...counts) => counts.map((n, i) => ({ year: 2025 - i, rows: Array.from({ length: n }, (_, j) => ({ id: `w${i}-${j}` })) }));

test('prizePages: whole years, newest first, about 25 rows a page, a year never split', () => {
  assert.equal(PRIZE_PER_PAGE, 25);
  assert.deepEqual(prizePages(yrs(5, 5, 5)).map((g) => g.map((y) => y.year)), [[2025, 2024, 2023]], 'one page when it fits');
  const g = prizePages(yrs(10, 10, 10, 10));
  assert.deepEqual(g.map((p) => p.map((y) => y.year)), [[2025, 2024], [2023, 2022]], 'the third year would run over, so it starts page 2');
  assert.deepEqual(prizePages(yrs(40, 3)).map((p) => p.length), [1, 1], 'one big year alone on its page, never split');
  assert.equal(prizePages(yrs(40, 3))[0][0].rows.length, 40);
  assert.deepEqual(prizePages([]), [[]], 'a prize with no years still has its one page');
});

test('yearSpan and yearPager: year-range labels, current page marked, nothing for one page', () => {
  assert.equal(yearSpan(yrs(1, 1, 1)), '2025 to 2023');
  assert.equal(yearSpan(yrs(1)), '2025');
  const groups = prizePages(yrs(10, 10, 10, 10, 10));
  assert.equal(yearPager('/prize/x', 1, [groups[0]]), '');
  const nav = yearPager('/prize/x', 2, groups);
  assert.match(nav, /^<nav class="pager yp" aria-label="Pages by year">/);
  assert.match(nav, /<a class="nx" href="\/prize\/x#list" rel="prev">Previous<\/a>/, 'page 1 is the bare path');
  assert.match(nav, /<a class="yr" href="\/prize\/x\/page\/2#list" aria-current="page">2023 to 2022<\/a>/);
  assert.match(nav, /<a class="nx" href="\/prize\/x\/page\/3#list" rel="next">Next<\/a>/);
  assert.equal((nav.match(/class="yr"/g) || []).length, groups.length);
  assert.match(nav, /rel="prev">Previous<\/a><span class="yp-now"><b>2023 to 2022,<\/b> <b>2 of 3<\/b><\/span>/, 'a phone reads one line of text between Previous and Next (Juno on #577)');
  const css = fs.readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width: 759px)', css.indexOf('.pager .yp-now')));
  assert.match(phone, /\.pager\.yp \.yr \{\s*display: none;/);
  assert.match(phone, /\.pager\.yp \.yp-now \{\s*display: block;/);
  assert.match(phone, /\.subj-pz \{\s*grid-template-columns: minmax\(0, 1fr\);/);
});

const files = build(undefined, undefined, undefined, { gallery: true, readingRoom: true }).files;

test('every prize page lists only its own years, each year whole, and all pages together list every year once', () => {
  const rowsJson = Object.keys(files).filter((f) => /^site\/prize\/[^/]+\/rows\.json$/.test(f));
  assert.ok(rowsJson.length > 0);
  for (const rj of rowsJson) {
    const base = rj.replace(/\/rows\.json$/, '');
    const pages = Object.keys(files).filter((f) => f === `${base}/index.html` || f.startsWith(`${base}/page/`)).filter((f) => f.endsWith('index.html'));
    const want = JSON.parse(files[rj]).years.map((y) => String(y.year));
    const got = [];
    for (const f of pages.sort((a, b) => (a.length - b.length) || a.localeCompare(b, 'en', { numeric: true }))) {
      const html = files[f];
      assert.ok(Buffer.byteLength(html) <= 100 * 1024, `${f} is over 100 KB`);
      if (pages.length > 1) assert.match(html, /<nav class="pager yp" aria-label="Pages by year">/, f);
      else assert.doesNotMatch(html, /class="pager yp"/, f);
      for (const [, a] of html.matchAll(/<ul class="subj subj-pz" role="list">([\s\S]*?)<\/ul>/g)) for (const [, name] of a.matchAll(/">([^<]*(?:<wbr>[^<]*)*)<\/a>/g)) assert.doesNotMatch(name.replace(/\/<wbr>/g, ''), /\//, `${f}: every slash in a category name is a break point`);
      for (const [, y] of html.matchAll(/<h2 id="y-(\d{4})"/g)) got.push(y);
    }
    assert.deepEqual(got, [...new Set(want)], `${base}: every year once, newest first`);
  }
});

test('genre pages in List ship no hidden grid: the Grid view is built from the rows, one tile per row, same order', () => {
  const pages = Object.keys(files).filter((f) => /^site\/subject\/[^/]+\/(page\/\d+\/)?index\.html$/.test(f));
  let seen = 0;
  for (const f of pages) {
    const html = files[f];
    if (!/id="list" data-view="list">/.test(html)) continue;
    const json = html.split('<script type="application/json" class="grid-tiles">')[1];
    if (!json) {
      assert.doesNotMatch(html, /<ul class="grid"/, `${f}: no grid at all when there is no Grid view`);
      continue;
    }
    seen++;
    assert.match(html, /<button type="button" data-view="grid" aria-pressed="false">Grid<\/button><button type="button" data-view="list" aria-pressed="true">List<\/button>/, `${f}: List is pressed, as it shows (Vera B on #577)`);
    assert.doesNotMatch(html, /<ul class="grid" role="list">[^<]/, `${f}: the grid ships empty`);
    const tiles = JSON.parse(json.split('</script>')[0]);
    const rows = html.split('<ul class="rows"')[1].split('</ul>')[0];
    const hrefs = [...rows.matchAll(/<a class="row-t" href="\/book\/([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(tiles.map((t) => t[0]), hrefs, `${f}: one tile per row, in row order`);
  }
  assert.ok(seen > 10, `checked ${seen} genre pages`);
});

test('fillGrid builds the cards on demand, and the view switch calls it before showing Grid', () => {
  const js = fs.readFileSync(new URL('../site/gallery.js', import.meta.url), 'utf8');
  assert.match(js, /export function fillGrid\(lst, doc = document\)/);
  assert.match(js, /if \(v === 'grid'\) fillGrid\(lst\);/);
  assert.match(js, /stoa:rows/, 'saved state is marked on the new cards');
});

test('Home stays under the 100 KiB page budget, and the covers home.mjs draws in aria-hidden boxes carry an empty alt (Forge, Nov 23)', () => {
  const html = files['site/index.html'];
  assert.ok(html, 'Home is built');
  assert.ok(Buffer.byteLength(html) <= 100 * 1024, `site/index.html is ${Buffer.byteLength(html)} bytes, over 100 KiB`);
  const fans = [...html.matchAll(/<span class="dh-fan" aria-hidden="true">([\s\S]*?)<\/span><span class="dh-wl">/g)].map((m) => m[1]);
  assert.ok(fans.length >= 6, 'the Ways in cards are on Home');
  for (const f of fans) assert.doesNotMatch(f, / alt="[^"]+"/, 'a Ways in fan cover has an empty alt');
});
