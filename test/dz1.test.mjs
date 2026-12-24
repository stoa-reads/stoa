// DZ-1 and DZ-6 part 1 (Juno, DISCOVER-REVIEW.md): Discover's new order, Ways in as ten counted tiles with the Stoa
// Society last, all 20 genres as tiles, Ask Stoa, the full list's own head, and Read with others closing the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { GALLERY_ONLY } from './mode.mjs';
import { coverSrc } from '../shared/discover/cover-box.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const built = existsSync(new URL('../site/discover/index.html', import.meta.url));

test('Ways in is ten tiles, each with its count, Today’s book last at "New each day"', { skip: GALLERY_ONLY || !built }, () => {
  const h = read('site/discover/index.html');
  const ways = h.match(/<ul class="dh-ways dz-ways">([\s\S]*?)<\/ul>/)[1];
  const tiles = [...ways.matchAll(/<a class="dh-way" href="([^"]+)" aria-description="[^"]+">[\s\S]*?<span class="dh-wl">([^<]+)<\/span>(?:<span class="dh-wn">([^<]*)<\/span>)?<\/a>/g)];
  assert.equal(tiles.length, 10, 'two rows of five, five rows of two: no row half empty');
  for (const [, href, label, n] of tiles) assert.match(n || '', /^(\d[\d,]* books?|New each day)$/, `${label} (${href}) has a count`);
  assert.doesNotMatch(h, /<!--dz-n:/, 'browse-first.mjs filled the index count');
  const last = tiles.at(-1);
  assert.deepEqual([last[1], last[2], last[3]], ['/today', 'Today’s book', 'New each day']);
  assert.doesNotMatch(h, /href="\/society"/, 'the Society is parked');
  // The Best of lists fill Ways in; without them The Stoics and Start here join as tiles.
  const lists = tiles.some((t) => t[1].startsWith('/best/') && !/^\/best\/\d+$/.test(t[1]));
  for (const href of ['/collection/the-stoics', '/collection/start-here']) assert.equal(tiles.some((t) => t[1] === href), !lists, href);
  for (const href of ['/collection/prizes', '/collection/long-reads', '/discover?ranked=1']) assert.equal(tiles.some((t) => t[1] === href), !lists, href);
  assert.doesNotMatch(h, /More collections|id="dz-c"/);
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.dz-all \.dz-ways\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\n@media \(min-width:1000px\)\{\.dz-all \.dz-ways\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)\}\}/);
});

test('the Today’s book tile fans the day’s book in front and the next two behind, from /today’s own list', { skip: GALLERY_ONLY || !built }, () => {
  const h = read('site/discover/index.html');
  const tile = h.match(/<a class="dh-way" href="\/today"[\s\S]*?<\/a>/)[0];
  const fans = JSON.parse(read('site/_home/dfan.json'));
  const today = read('site/_home/today.txt').split('\n').filter(Boolean);
  assert.equal(fans.length, today.length, 'one fan a day of the cycle, as /today');
  assert.equal(tile.match(/<!--tf-->([\s\S]*?)<!--\/tf-->/)[1], fans[0], 'the static page carries day 0’s');
  const rows = JSON.parse(read('site/home-rows.json'));
  fans.forEach((f, i) => {
    assert.equal((f.match(/class="dh-fc"/g) || []).length, 3, `day ${i}: three covers`);
    const front = rows.rows[rows.homes[i].lead];
    assert.equal(`/book/${front.id}`, today[i]);
    assert.ok(f.slice(f.lastIndexOf('class="dh-fc"')).includes(coverSrc(String(front.cover)).replace(/&/g, '&amp;')), `day ${i}: ${front.title} is in front (drawn last)`);
  });
  assert.match(tile, /aria-description="One of Stoa’s best, a new one each day\."/);
});

test('Genres, If you liked, Ask Stoa, then "All books, ranked"; Read with others after the list', { skip: GALLERY_ONLY || !built }, () => {
  const h = read('site/discover/index.html');
  assert.equal((h.match(/<ul class="dh-subj dh-gn dz-gn">[\s\S]*?<\/ul>/)[0].match(/class="dh-sj" href="\/subject\//g) || []).length, 20);
  assert.match(h, /<section class="dz-s dz-rank" aria-labelledby="dz-a"><h2 class="sh" id="dz-a">All books, ranked<\/h2><p class="dz-rank-l">Every book on Stoa’s shelf, best evidence first\. <a href="\/about\/ranking">How we rank<\/a><\/p><\/section>/);
  assert.ok(h.indexOf('id="dz-a"') < h.indexOf('class="find-tools') && h.indexOf('class="find-list') < h.indexOf('id="dz-r"'));
  const css = read('site/css/reading-room.css');
  assert.match(css, /\.dz-ask \.ask\{max-width:640px\}\n\.dz-ask \.ask-try li\{height:44px\}/);
  assert.match(css, /\.dz-all \.lp-liked li\+li\{border-top:1px solid var\(--rule\)\}\n\.dz-all \.lp-liked a\{display:flex;min-height:44px\}/);
});

test('New and worth reading counts what its view lists, from the same index and refine()', { skip: GALLERY_ONLY || !built }, async () => {
  const h = read('site/discover/index.html');
  // With the Best of lists on, Best of the 2020s takes its tile and counts its own page's rows.
  if (h.includes('href="/best/2020s"')) {
    const n = JSON.parse(read('site/best/2020s/rows.json')).rows.length;
    assert.match(h, new RegExp(`Best of the 2020s</span><span class="dh-wn">${n} books</span>`));
    return;
  }
  const { recentCount } = await import('../scripts/browse-first.mjs');
  const n = await recentCount(JSON.parse(read('site/search-index.json')));
  assert.match(h, new RegExp(`New and worth reading</span><span class="dh-wn">${n} books</span>`));
});

test('below 372 Discover’s Genres stays two columns, the tiles without their covers (Juno, option c)', () => {
  const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  const block = css.match(/@media \(max-width:371\.98px\)\{([^}]*\}){3}\s*\}/)?.[0] || '';
  assert.match(block, /\.dz-all \.dh-subj\.dz-gn\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
  assert.match(block, /\.dz-gn \.dh-sc\{display:none\}/);
  assert.match(block, /\.dz-gn \.dh-sj\{height:56px;/);
  assert.match(css, /@media \(max-width:899\.98px\)\{\.dz-all \.dz-gn li:last-child:nth-child\(odd\)\{grid-column:1\/-1\}\}/);
});

test('a page shows one cover credit, its last, naming every cover source drawn (DZ-5, Juno and Vera B)', () => {
  const js = read('site/search.js');
  assert.match(js, /const all = G \? \[\.\.\.document\.querySelectorAll\('\[data-gallery\] \.cover-credit'\)\] : \[\];\n  const c = all\.at\(-1\);/);
  assert.match(js, /for \(const e of all\.slice\(0, -1\)\) e\.hidden = true;/);
  assert.match(js, /querySelectorAll\('\[data-gallery\] img\.cov, \[data-gallery\] img\.cv'\)\]\.filter\(\(i\) => i\.getClientRects\(\)\.length\)/);
});

test('S6: a corrected search says what it showed, then the way back (Juno, DZ-5)', () => {
  const js = read('site/search.js');
  assert.match(js, /undo\.append\('Showing results for ', el\('strong', null, found\.meant\), '\. '\);/);
  assert.match(js, /button\.append\('Search for ', el\('em', null, q\), ' instead'\);/);
});

test('S7 with R3-78: under 600 a result row has no icon column; its worded pair sits under the proof line', () => {
  const css = read('site/css/reading-room.css');
  const block = css.slice(css.indexOf('/* S7 (Juno, DZ-5)'));
  assert.match(block, /@media \(max-width:599\.98px\)\{\n  \.rs-row\{grid-template-columns:64px minmax\(0,1fr\);/);
  assert.match(block, /\.rs-sv\.sv-ri\{grid-column:2;grid-row:3;[^}]*flex-direction:row;/);
  assert.match(block, /:is\(\.sv-s,\.ri\)\{position:relative;display:inline-flex;[^}]*height:32px;/);
  assert.match(block, /:is\(\.sv-s,\.ri\)::after\{content:"";position:absolute;inset:-6px 0\}/);
  assert.doesNotMatch(block.slice(0, block.indexOf('\n}\n')), /clip-path:inset\(50%\)/);
  const js = read('site/search.js');
  assert.doesNotMatch(js, /save\.title = |ri\.title = /);
  assert.match(js, /save\.append\(el\('span', null, 'Want to read'\)\);/);
  // F3: one status control, so the row has no "I've read it" beside it.
  assert.doesNotMatch(js, /I’ve read it/);
});

test('S2: a sentence search opens with Ask Stoa, then the word matches under their own heading (Juno, DZ-5)', () => {
  const js = read('site/search.js');
  // In roomView, shared with the Worker (W), whose `home` is this page's HOME.
  assert.match(js, /const sentence = Boolean\(q\) && !home\.startsWith\('\/discover'\) && sq\.split\(\/\\s\+\/\)\.filter\(Boolean\)\.length >= 4 && !found\.exact\?\.size && !found\.meant/);
  assert.match(js, /box\.append\(Object\.assign\(el\('a', 'dz-btn2 rs-askq-b', `Ask Stoa: “\$\{sq\}”`\), \{ href: askHref\(q\) \}\)\);/);
  assert.match(js, /`\$\{plural\(found\.length\)\} that mention these words`/);
  assert.match(read('site/css/reading-room.css'), /\.rs-askq \.rs-askq-b\{height:auto;min-height:44px;/);
});

test('S2 in roomView: four words with no title or author hit is a sentence on /browse, never on Discover', async () => {
  const { roomView } = await import('../site/search.js');
  const a = (n, extra = {}) => ({ found: Object.assign(Array.from({ length: n }, (_, i) => ({ i })), extra), shown: [], failed: false, unchecked: false });
  const v = roomView('books about running a company', a(7), { sort: 'match', home: '/browse' });
  assert.equal(v.sentence, true);
  assert.equal(v.title, '7 books that mention these words');
  assert.equal(roomView('books about running a company', a(7), { sort: 'match', home: '/discover' }).sentence, false);
  assert.equal(roomView('books about running a company', a(7, { exact: new Set([0]) }), { sort: 'match', home: '/browse' }).sentence, false);
  assert.equal(roomView('deep work', a(3), { sort: 'match', home: '/browse' }).sentence, false);
});

test('S10: each filter option shows its count for the query; a 0 is disabled in place, not hidden (Vera B, DZ-5)', () => {
  const js = read('site/search.js');
  assert.match(js, /found\.countWith = \(change\) => refine\(base, \{ \.\.\.state, \.\.\.change, sort: 'az' \}, how\)\.length;/);
  assert.match(js, /lab\.append\(el\('span', 'find-n', n\.toLocaleString\('en-US'\)\)\);/);
  assert.match(js, /if \(!n && !inp\.checked\) \{\n\s+inp\.disabled = true;\n\s+lab\.setAttribute\('aria-disabled', 'true'\);/);
  assert.match(js, /by && \(\(slug\) => by\(\{ subjects: topicIds\(slug\) \}\)\)/);
  assert.match(read('site/css/reading-room.css'), /\.rs \.find-menu \.find-zero\{color:var\(--mut\);cursor:default\}/);
});

test('S10: Length shows only when the catalog knows the pages of 60% of the query’s books (Juno, DZ-5)', () => {
  const js = read('site/search.js');
  assert.match(js, /return all > 0 && known \/ all >= 0\.6;/);
  assert.match(js, /\.\.\.\(lengthKnown\(\) \? \[menu\('Length'/);
});

test('R3-8: Discover\'s Ask Stoa and All books heads take the shared section size, like their neighbours', () => {
  const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.match(css, /\n\.dz-s h2\.sh\{margin:0 0 8px\}/);
  assert.doesNotMatch(css, /\.dz-s h2\.sh\{font-size/);
});

test('R3-24: Discover and Browse titles take the one page-title size, 32 under 1000 and 44 from 1000', () => {
  const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.match(css, /:root\{--h-page:32px\}\n?@media \(min-width:1000px\)\{:root\{--h-page:44px\}\}/);
  assert.match(css, /\.rs-head h1\{font:500 var\(--h-page\)\/1\.1 Newsreader,serif;/);
  assert.doesNotMatch(css, /\.rs-head h1\{font-size:30px\}/);
});

test('R3-40: Discover\'s "Your clubs" heading is a .dz-s section h2, so it takes the section size like its neighbours', () => {
  const js = readFileSync(new URL('../site/my-clubs.js', import.meta.url), 'utf8');
  assert.match(js, /el\(doc, 'section', home \? 'w sec ycr' : 'dz-s ycr'\)/); // Home's copy takes Home's column (R3-92)
  assert.match(js, /el\(doc, 'h2', 'sh', 'Your clubs'\)/);
  const css = readFileSync(new URL('../site/css/reading-room.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.ycr[^{]*h2[^{]*\{[^}]*font/, 'no size of its own');
});

test('Discover preloads its signed-in rows, each module once (first-visit watch, Dec 23)', { skip: GALLERY_ONLY || !built }, () => {
  const h = read('site/discover/index.html');
  const preloads = [...h.matchAll(/<link rel="modulepreload" href="([^"]+)" \/>/g)].map((m) => m[1]);
  for (const p of ['/my-clubs.js', '/discover-for-you.js']) assert.ok(preloads.includes(p), `${p} is preloaded`);
  assert.equal(new Set(preloads).size, preloads.length, 'no module is preloaded twice');
  assert.ok(!preloads.includes('/site.js') && !preloads.includes('/clubs-menu.js'), 'nothing site.js already imports statically');
});
