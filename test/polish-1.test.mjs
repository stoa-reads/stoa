// Polish batch 1 (Juno, UX-AUDIT-2 PL1 to PL8): pins the rules each fix depends on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { underDiscover } from '../scripts/reading-room.mjs';
import { siteHeader } from '../shared/discover/site-header.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const GALLERY = process.env.STOA_GALLERY !== '0';

test('PL1: two heading ranks, 30/24 for a page section and 22/20 inside a column; Home rows take the section rank', () => {
  const tokens = read('site/css/tokens.css');
  assert.match(tokens, /--h-section: 24px;\n  --h-sub: 20px;\n  --fs-h2: var\(--h-section\);/);
  assert.match(tokens, /@media \(min-width: 1000px\) \{\n  :root \{\n    --h-section: 30px;\n    --h-sub: 22px;/);
  const g = read('site/css/gallery.css');
  for (const sel of ['.bk-body h2', '.stage h2', '.part-h']) assert.match(g, new RegExp(`${sel.replace('.', '\\.')} \\{[^}]*font-size: var\\(--h-sub\\)`), sel);
  const rr = read('site/css/reading-room.css');
  assert.match(rr, /:root\{--h-section:30px;--h-sub:22px\}\n@media \(max-width:999\.98px\)\{:root\{--h-section:24px;--h-sub:20px\}\}/);
  assert.match(rr, /h2\.sh\{font:500 var\(--h-section\)\/1\.15 Newsreader/);
  assert.match(rr, /--dh-h-section:var\(--h-section\)/);
  assert.match(read('shared/discover/home.css'), /\.dh-best h2\.sh, \.dh-sec h2\.sh \{ font: 500 var\(--dh-h-section, 20px\)/);
});

test('PL2: Home sections share one gap, 64 then 48 on a phone, with no rule', () => {
  const rr = read('site/css/reading-room.css');
  assert.match(rr, /\.dh-home \.sec\{border-top:0;padding-block:0\}/);
  assert.match(rr, /\.dh-home \.sec ~ \.sec\{margin-top:var\(--home-gap\)\}/);
  assert.match(rr, /\.dh-home \.rank\.one li\{border-top:0;padding-block:0\}/);
  assert.match(rr, /\.dh-home\{--home-gap:64px;padding-bottom:var\(--home-gap\)\}\n@media \(max-width:899px\)\{\.dh-home\{--home-gap:48px\}\}/);
});

test('PL3: every page under Discover marks Discover; the Society and the 404 do not', () => {
  for (const n of ['site/book/x/index.html', 'site/subject/business/index.html', 'site/collection/long-reads/index.html', 'site/author/a/index.html', 'site/list/a/index.html', 'site/best/2026/index.html']) assert.ok(underDiscover(n), n);
  for (const n of ['site/about/index.html', 'site/start/index.html', 'site/society/index.html']) assert.ok(!underDiscover(n), n);
  // The wide Discover goes to /discover, as the phone's Discover tab does; Home is the logo's (the bar's Home tab), so
  // Home marks neither (Juno, Dec 9 audit).
  const mark = (current) => siteHeader({ current, app: '' }).includes('<a href="/discover" aria-current="page">Discover</a><button class="hd-dm-b"');
  for (const c of ['list', 'under']) assert.ok(mark(c), c);
  // Browse is its own link from Dec 2: /browse marks Browse, not Discover.
  for (const c of ['discover', 'browse', 'nf', 'society', 'page', '']) assert.ok(!mark(c), c);
  assert.match(siteHeader({ current: 'under', app: '' }), /<a class="pm-a" href="\/discover" aria-current="page">Discover<\/a>/);
  assert.doesNotMatch(siteHeader({ current: 'under', app: '' }), /class="hd hd-noq"/);
  if (GALLERY && existsSync(new URL('../site/subject/business/index.html', import.meta.url)))
    assert.match(read('site/subject/business/index.html'), /<a href="\/discover" aria-current="page">Discover<\/a><button class="hd-dm-b"/);
});

test('PL4: on a phone the Try hints are one 44 px line that scrolls, bleeding to the edge like the rails (Juno on #569)', () => {
  const h = read('shared/discover/home.css');
  assert.match(h, /\.dh-try a \{ display: inline-block; padding: 12px 0;/);
  assert.match(h, /@media \(max-width: 899px\) \{\n  \.dh-try \{ margin-right: -20px; padding-right: 20px; \}\n\}/);
  assert.doesNotMatch(h, /\.dh-try \{ flex-wrap: wrap/);
});

test('PL5: from 900 px the book cover is sticky 88 px down, in a track that ends with the details', () => {
  const s = read('site/css/shell.css');
  assert.match(s, /\.gx article:has\(> \.band > \.bk\)\{display:grid;grid-template-columns:max\(var\(--gut\),calc\(\(100% - var\(--maxw\)\) \/ 2 \+ var\(--gut\)\)\) 260px var\(--s6\) minmax\(0,640px\) 1fr;/);
  assert.match(s, /\.gx article > \.band > \.bk > \.bk-c\{grid-column:2;grid-row:1 \/ 5;position:static;align-self:stretch\}/);
  assert.match(s, /\.gx article > \.band > \.bk > \.bk-c > \*\{position:sticky;top:88px\}/);
});

test('PL6 to PL8: the genre filter is a comma-free row, one rule before a list, and the list one gap under the hero', () => {
  const g = read('site/css/gallery.css');
  assert.doesNotMatch(g, /\.g-subs li:not\(:last-child\)::after/);
  assert.match(g, /\.g-subs strong \{\n  font-weight: 600;\n  color: var\(--band-ink\);/);
  const s = read('site/css/shell.css');
  assert.match(s, /\.gx \.lst-bar:has\(~ \.rows\),\.gx \.sunk-band:has\(> \.person\):has\(\+ \.sec \.rows\)\{border-bottom:0\}/);
  assert.match(s, /\.gx \.band:has\(> \.opener\) \+ \.sec:has\(\.part-h\)\{margin-top:64px\}/);
});

// P1s from the UX audit (Juno, UX-AUDIT-2 PL10, PL14, PL18).
import { tileProofInfo, fitsTile, TILE_SPAN } from '../scripts/tile-proof.mjs';
import { prizeRow } from '../shared/discover/home.mjs';

test('PL18a: a rail proof names the prize only, in two lines where a form fits, and a finalist never reads as a winner', () => {
  const nba = tileProofInfo('Finalist for the National Book Award, 2019');
  assert.equal(nba.text, 'National Book Award finalist');
  assert.ok(fitsTile(nba.text, TILE_SPAN, 2));
  assert.equal(tileProofInfo('Won the Los Angeles Times Book Prize, 2020').text.startsWith('Won the '), true);
  for (const verb of ['Finalist for', 'Shortlisted for', 'Longlisted for']) assert.doesNotMatch(tileProofInfo(`${verb} the National Book Award, 2019`).text, /^Won|winner/);
});

test('R3-78 with F3: a card’s one status control is worded, no tooltips; rows keep their words', { skip: !GALLERY && 'Home is the old shelf page with the gallery off' }, () => {
  for (const [file, pre] of [['shared/discover/rails.css', ':where\\(\\.dh-rails\\) '], ['site/css/shell.css', '\\.gx ']]) {
    const css = read(file);
    assert.match(css, new RegExp(`${pre}\\.card \\.sv-ri\\{[^}]*flex-direction:column;flex-wrap:nowrap;align-items:stretch;gap:0;min-height:44px`), file);
    assert.match(css, new RegExp(`${pre}\\.card :is\\(\\.sv-s,\\.ri\\)\\{position:relative;justify-content:flex-start;gap:8px;width:100%;height:44px;`), file);
    assert.match(css, new RegExp(`${pre}\\.card :is\\(\\.sv-s,\\.ri\\)::after\\{content:"";position:absolute;inset:0\\}`), file);
    assert.doesNotMatch(css, new RegExp(`${pre}\\.card :is\\(\\.sv-s,\\.ri\\)>span\\{position:absolute`), file);
  }
  const home = read('site/_home/00.txt');
  const card = home.match(/<li class="card"[\s\S]*?<\/li>/)[0];
  assert.match(card, /<a class="sv-s" href="[^"]+" aria-label="Want to read [^"]+">[\s\S]*?<span>Want to read<\/span><\/a>/);
  assert.doesNotMatch(card, /class="ri"|I’ve read it/, 'F3: one control');
  assert.doesNotMatch(card, / title="(Want to read|I’ve read it)"/);
  const row = home.match(/<li class="brow"[\s\S]*?<\/li>/)?.[0];
  if (row) assert.doesNotMatch(row, /title="Want to read"/, 'rows keep their labelled actions');
});

test('PL14: Home’s Genres is one sideways row of all 20 tiles with See all', { skip: !GALLERY && 'Home is the old shelf page with the gallery off' }, () => {
  const home = read('site/_home/00.txt');
  assert.match(home, /<h2 class="sh" id="sj">Genres<\/h2><a href="\/discover#genres">See all<\/a>/);
  const i = home.indexOf('<ul class="dh-subj dh-gn dh-wrow" aria-label="Genres">');
  assert.ok(i > 0);
  assert.equal((home.slice(i, home.indexOf('</ul>', i)).match(/<li/g) || []).length, 20);
  assert.doesNotMatch(home, /class="dh-all"/);
  const css = read('shared/discover/home.css');
  assert.match(css, /ul\.dh-wrow \{ display: flex; gap: 12px;[^}]*overflow-x: auto;/);
});

test('PL10: By prize is a row of tiles, short names with the full name in the label; the FT sponsors stay apart', { skip: !GALLERY && 'Home is the old shelf page with the gallery off' }, () => {
  const html = prizeRow([{ name: 'FT and McKinsey', full: 'Financial Times and McKinsey Business Book of the Year', href: '/prize/x/', n: 3 }]);
  assert.match(html, /^<p class="dh-pzl" id="pz">By prize<\/p><ul class="dh-wrow dh-pzr dh-pzg" aria-labelledby="pz">/);
  assert.match(html, /<a class="dh-pz" href="\/prize\/x\/" aria-label="Financial Times and McKinsey Business Book of the Year, 3 books" title="[^"]+"><span class="dh-pm" aria-hidden="true"><\/span><span class="dh-pn">FT and McKinsey<\/span><span class="dh-pc">3 books<\/span><\/a>/);
  const home = read('site/_home/00.txt');
  const names = [...home.matchAll(/<span class="dh-pn">([^<]+)<\/span>/g)].map((m) => m[1]);
  // Home v2 (HOME-DISCOVER-V2): Award winners and By prize leave Home for Ways in and the prize pages.
  if (home.includes('aria-labelledby="fi"')) return assert.equal(names.length, 0);
  assert.ok(names.length >= 1 && names.length <= 6);
  assert.equal(new Set(names).size, names.length, 'no two tiles read alike');
  assert.ok(names.every((n) => !/^Financial Times and/.test(n)));
});

test('R3-81: a prize tile is a plaque with a short rule and no laurel, six or fewer fill the column from 1024px (Juno)', () => {
  const six = prizeRow(Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, href: `/prize/p${i}/`, n: i + 1 })));
  assert.equal((six.match(/<span class="dh-pm" aria-hidden="true"><\/span>/g) || []).length, 6);
  assert.doesNotMatch(six, /laurel|<svg/i, 'a laurel means only a member’s own rating');
  assert.match(six, /class="dh-wrow dh-pzr dh-pzg"/);
  const seven = prizeRow(Array.from({ length: 7 }, (_, i) => ({ name: `P${i}`, href: `/prize/p${i}/`, n: 2 })));
  assert.match(seven, /class="dh-wrow dh-pzr"/);
  for (const f of ['shared/discover/home.css', 'site/css/reading-room.css']) {
    const css = read(f);
    assert.match(css, /\.dh-wrow \.dh-pz \{ grid-template-rows: auto auto 1fr; min-height: 136px; padding: 16px; \}/, f);
    assert.match(css, /\.dh-pc \{[^}]*align-self: end;[^}]*tabular-nums/, f);
    assert.match(css, /\.dh-pm \{ display: block; grid-row: 1; width: 24px; height: 2px; background: var\(--dh-mut\); \}/, f);
    assert.match(css, /@media \(min-width: 1024px\) \{ ul\.dh-wrow\.dh-pzg \{ display: grid;/, f);
  }
});
