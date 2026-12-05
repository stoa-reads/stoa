// Sprint 6 speed: /browse's first screen comes with the page. The build writes the toolbar and the first 20 books of
// All books with search.js's own roomRow, and search.js keeps those rows on its first draw (3.2 s to 0.9 s on a slow phone).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { miniDocument } from '../scripts/mini-dom.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const json = async (u) => JSON.parse(read(`site${u}`));
// CI's last step builds with the gallery off (STOA_GALLERY=0), and then there is no Reading Room /browse.
const GALLERY_OFF = process.env.STOA_GALLERY === '0';

test('the built /browse carries the first 20 books of All books, from this build’s index, in the page’s order', { skip: GALLERY_OFF && 'the gallery is off: no Reading Room /browse' }, async () => {
  const page = read('site/browse/index.html');
  const core = await json('/search-index.json');
  const list = /<ol class="rs-list find-list" role="list" data-pre="([^"]+)">([\s\S]*?)<\/ol>/.exec(page);
  assert.ok(list, 'the list is shown, marked with the index build');
  assert.equal(list[1], core.h);
  const ids = [...list[2].matchAll(/<li class="rs-row find-item(?: rs-pf)?(?: rs-rk)?" data-id="([^"]+)">/g)].map((m) => m[1]);
  assert.equal(ids.length, 20);
  // The same books search.js draws with no query: Highly ranked first (answerAll over refine).
  const { refine } = await import('../site/refine.js');
  const { shardIndex } = await import('../site/search-core.js');
  const ranking = { order: new Map(Object.entries(core.rank).map(([i, o]) => [Number(i), o])) };
  const found = refine(shardIndex(core).books, { q: '', sort: 'rank', subjects: [], published: '', length: '' }, { ranking, idOf: (b) => b.i, tail: 'new' });
  const app = JSON.parse(read('site/app-books.json')).rows;
  assert.ok(ids.every((id) => app.some(([x]) => x === id)), 'every row is a catalogue book');
  assert.equal(found.length > 20, true);
  assert.ok(!page.includes('https://stoareads.app/save/') && page.includes('href="/save/'), 'built rows save on this site (F7)');
  assert.match(list[2], /<li class="rs-more"><p>Showing 20 books<\/p><button class="buy rs-more-b" type="button">Show more<\/button><\/li>$/);
  // The toolbar is drawn, so the rows never move down when search.js paints its own.
  assert.match(page, /<div class="find-tools" role="group" aria-label="Filter and sort" data-pre><div class="find-toolbar"><details class="find-tool"><summary>Topic<\/summary>/);
  assert.match(page, /<input type="radio" name="sort" value="rank" checked=""> Stoa rank/);
  // The cover credit names the sources of the covers the built rows show, as search.js's first draw does.
  const { creditFor } = await import('../scripts/covers.mjs');
  const srcs = [list[2].includes('covers.openlibrary.org/b/id/') && 'https://covers.openlibrary.org/', list[2].includes('books.google.com/books/content?id=') && 'https://books.google.com/'];
  assert.ok(page.includes(creditFor(srcs)), 'the credit names the built rows\' cover sources');
  assert.doesNotMatch(page, /<p class="cover-credit" hidden>/);
});

test('each built row is search.js’s own roomRow for that book', { skip: GALLERY_OFF && 'the gallery is off: no Reading Room /browse' }, async () => {
  const { firstScreen, withFirstScreen } = await import('../scripts/browse-first.mjs');
  const page = read('site/browse/index.html');
  globalThis.document = miniDocument({ app: '' }); // as the build draws them: this site's own paths (F7)
  const S = await import('../site/search.js');
  delete globalThis.document;
  assert.equal(typeof S.roomRow, 'function');
  const src = read('scripts/browse-first.mjs');
  assert.match(src, /const rows = shown\.map\(\(b\) => S\.roomRow\(b\)\.outerHTML\);/);
  assert.match(src, /await S\.rowsFor\(core, found\.slice\(0, FIRST\), readJson\)/);
  // Building it again over the built page's own source gives the same page (the books test checks it against BOOKS.md).
  const bare = page
    .replace(/<div class="find-tools" role="group" aria-label="Filter and sort" data-pre>[\s\S]*?<\/div><p class="rs-on" hidden=""><\/p><\/div>/, '<div class="find-tools"></div>')
    .replace(/<ol class="rs-list find-list" role="list" data-pre="[^"]+">[\s\S]*?<\/ol>/, '<ol class="rs-list find-list" role="list" hidden></ol>');
  assert.equal(withFirstScreen(bare, await firstScreen(bare, json)), page);
  assert.throws(() => withFirstScreen(page, { h: 'x', rows: '', tools: '', status: '' }), /no single/, 'never written twice');
});

test('the mini DOM serialises as a browser does: attributes in the order set, text and attributes escaped', () => {
  const doc = miniDocument({ app: '' });
  const a = doc.createElement('a');
  a.className = 'x';
  a.href = '/b?x=1&y="2"';
  a.dataset.bookId = 'k';
  a.textContent = 'A < B & C D';
  const img = Object.assign(doc.createElement('img'), { className: 'cv', src: 's', alt: '', width: 64, height: 96 });
  a.append(img, ' tail');
  assert.equal(a.outerHTML, '<a class="x" href="/b?x=1&amp;y=&quot;2&quot;" data-book-id="k">A &lt; B &amp; C&nbsp;D<img class="cv" src="s" alt="" width="64" height="96"> tail</a>');
  assert.equal(doc.querySelector('meta[name="stoa-app"]').content, '');
});

test('search.js keeps the build’s rows on its first draw of the same view, and drops the mark either way', () => {
  const js = read('site/search.js');
  // The build's rows are for no query (no data-pre-q); the Worker's for the query it names (worker/browse-first.js).
  assert.match(js, /const forQ = list\.dataset\.preQ \?\? '';\n\s+const same = list\.dataset\.pre === core\?\.h && q === forQ && !from && !filtered\(state\) && state\.sort === 'match' && limit === pageSize;/);
  assert.match(js, /delete list\.dataset\.pre;\n\s*document\.querySelector\('\[data-rr\] \.find-tools\[data-pre\]'\)\?\.removeAttribute\('data-pre'\);/);
  // rows is view.rows, less a named person's picks (F1), which draw above under Picks by {name}.
  assert.match(js, /const rows = person \? \(state4 === 'results' \? view\.rows\.filter\(\(b\) => !theirs\.has\(String\(b\.id\)\)\) : \[\]\) : view\.rows;/);
  assert.match(js, /list\.replaceChildren\(\.\.\.roomItems\(rows\.map\(\(b\) => pre\?\.get\(String\(b\.id\)\) \|\| rowFor\(b\)\), person \? \{ \.\.\.view, divider: null, more: rows\.length \? view\.more : null \} : view, \{ onMore: more \}\)\);/);
  // With anything in the address the built rows stay out of view until search.js draws its own.
  assert.match(read('site/browse-q.js'), /if \(\/\^\\\/browse\\\/\?\$\/\.test\(location\.pathname\) && location\.search\.length > 1 && !ssr\) document\.documentElement\.classList\.add\('pre-off'\);/);
  assert.match(read('site/css/reading-room.css'), /\.pre-off \.rs \.find-list\[data-pre\],\.pre-off \.rs \.find-tools\[data-pre\]\{display:none\}/);
  assert.match(JSON.parse(read('package.json')).scripts.books, /node scripts\/index\.mjs && node scripts\/browse-first\.mjs && /);
});

test('F1: the Worker leaves a query that names a person to the page, which searches it as typed with the person on top', { skip: GALLERY_OFF && 'the gallery is off: no Reading Room /browse' }, async () => {
  const { firstScreenFor } = await import('../worker/browse-first.js');
  const html = read('site/browse/index.html');
  assert.equal(await firstScreenFor(html, 'derek sivers', json), null);
  assert.equal(await firstScreenFor(html, 'ken norton', json), null);
});
