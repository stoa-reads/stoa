// PLAN row 9: "Keep on this device". A list in this browser only, with nothing sent anywhere,
// an honest note, and a way into an account for Stoa picks the app knows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { keepButton, keepRowButton, KEPT_NOTE, KEPT_LIMITS } from '../scripts/keep.mjs';
import { build, inApp } from '../scripts/books.mjs';
import { OLD_ONLY } from './mode.mjs';

const site = new URL('../site/', import.meta.url).pathname;
const read = (p) => readFileSync(join(site, p), 'utf8');
const js = read('keep.js');

test('keep.js sends nothing anywhere: no network, no cookies', () => {
  for (const banned of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'document.cookie', 'import('])
    assert.ok(!js.includes(banned), `keep.js must not use ${banned}`);
  assert.match(js, /localStorage/);
  assert.ok(!js.includes('textContent = kept'), 'the toggle never rewrites its label');
});

test('book pages lead with Buy and Save, not Keep (Juno SPEC §2); /kept stays for books already kept', { skip: OLD_ONLY }, () => {
  const { topics } = build();
  let n = 0;
  for (const t of topics)
    for (const b of t.books) {
      const html = read(`books/${t.id}/${b.id}/index.html`);
      assert.ok(!html.includes('data-keep-box') && !html.includes('Keep it on this device'), `${b.id}: no Keep on the book page`);
      const pair = html.match(/<p class="book-pair">([\s\S]*?)<\/p>/)?.[1] || '';
      assert.match(pair, /<a class="button buy" [^>]*data-buy="(direct|search)"/, `${b.id}: Buy first, filled`);
      assert.match(pair, new RegExp(`<a class="button secondary book-save" href="/save/${b.id}\\?from=/books/${t.id}/${b.id}" aria-label="Want to read [^"]+">`), `${b.id}: Want to read, outlined`);
      assert.ok(pair.indexOf('button buy') < pair.indexOf('book-save'), `${b.id}: Buy, then Save`);
      n++;
    }
  assert.ok(n >= 80, `checked ${n} pages`);
  assert.ok(read('kept/index.html').includes('data-kept'), '/kept still lists what was kept');
});

test('/kept is a noindex page that keep.js fills, and it is not in the sitemap', () => {
  const html = read('kept/index.html');
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  assert.match(html, /src="\/keep.js"/);
  assert.match(html, /data-kept/);
  assert.ok(html.includes(KEPT_NOTE));
  assert.ok(!read('sitemap.xml').includes('/kept'));
  // K1: says plainly what clears the list; K2: the CSV button names no service.
  assert.ok(html.includes(KEPT_LIMITS));
  assert.match(html, /<p class="kept-tools" hidden><button type="button" class="link-button" data-kept-share>Share this list<\/button> <button type="button" class="link-button" data-kept-csv>Download as CSV<\/button> <span class="kept-share-status" role="status" aria-live="polite"><\/span><\/p>/);
  for (const name of ['Goodreads', 'StoryGraph', 'Hardcover', 'Open Library', 'LibraryThing'])
    assert.ok(!html.includes(name), `/kept names no service (${name})`);
});

test('the helpers refuse bad ids and paths, and escape titles', () => {
  const ok = { id: 'spqr', title: 'A "B" <C>', author: 'Mary Beard', year: '2015', path: '/books/history/spqr' };
  assert.match(keepButton(ok), /data-title="A &quot;B&quot; &lt;C&gt;"/);
  assert.match(keepButton(ok, '', { filled: true }), /class="button" data-keep/);
  assert.match(keepRowButton(ok), /aria-label="Keep A &quot;B&quot; &lt;C&gt; on this device"/);
  // K5: a toggle keeps one label; aria-pressed carries the state (WAI-ARIA APG).
  assert.ok(!keepButton(ok).includes('data-on'), 'no second label to swap in');
  assert.match(keepRowButton(ok), /aria-pressed="false"/);
  // Rows hold their width until keep.js runs (Iris, #83): invisible by CSS, not `hidden`.
  assert.ok(!/\shidden[\s>]/.test(keepRowButton(ok)), 'row Keep is not hidden in the HTML');
  assert.throws(() => keepButton({ ...ok, id: 'SPQR!' }));
  assert.throws(() => keepButton({ ...ok, path: 'https://elsewhere.example/' }));
  assert.throws(() => keepButton({ ...ok, path: '/search?q=rome' }));
});

test('readKept drops anything malformed in storage', async () => {
  const data = new Map();
  globalThis.localStorage = {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
  globalThis.document = { querySelector: () => null, querySelectorAll: () => [] };
  const { readKept } = await import('../site/keep.js');
  data.set('stoa:kept', 'not json');
  assert.deepEqual(readKept(), []);
  data.set(
    'stoa:kept',
    JSON.stringify({
      v: 1,
      books: [
        { id: 'spqr', title: 'SPQR', author: 'Mary Beard', year: 2015, path: '/books/history/spqr', app: true, at: '2026-11-03' },
        { id: 'spqr', title: 'dupe', path: '/books/history/spqr' },
        { id: 'x', title: 'bad path', path: 'javascript:alert(1)' },
        { id: '<img>', title: 'bad id', path: '/books' },
        null,
        { id: 'the-gene', title: 'The Gene', path: '/books/science/the-gene', app: 'yes' },
      ],
    }),
  );
  const kept = readKept();
  assert.deepEqual(kept.map((b) => b.id), ['spqr', 'the-gene']);
  assert.equal(kept[0].year, '2015');
  assert.equal(kept[1].app, false, 'app must be exactly true');
});

test('K3: where a book was kept is read back only when it is a path on this site', async () => {
  const { readKept } = await import('../site/keep.js');
  localStorage.setItem(
    'stoa:kept',
    JSON.stringify({
      v: 1,
      books: [
        { id: 'a', title: 'A', path: '/book/a', at: '2026-11-03', from: '/books/history/page/2', fromName: 'History books' },
        { id: 'b', title: 'B', path: '/book/b', at: 'yesterday', from: 'https://elsewhere.example/', fromName: 'x' },
        { id: 'c', title: 'C', path: '/book/c', at: '2026-11-01', from: '/book/c', fromName: 'C' },
      ],
    }),
  );
  const [a, b, c] = readKept();
  assert.equal(a.from, '/books/history/page/2');
  assert.equal(a.fromName, 'History books');
  assert.deepEqual([b.from, b.fromName, b.at], ['', '', ''], 'off-site from and a bad date are dropped');
  assert.equal(c.from, '', 'kept on its own page says no "from"');
});

test('K2: the CSV has the reading-list columns, quotes safely and defuses formulas', async () => {
  const { keptCsv } = await import('../site/keep.js');
  const csv = keptCsv([
    { id: 'a', title: 'Guns, Germs, and "Steel"', author: 'Jared Diamond', at: '2026-11-03' },
    { id: 'b', title: '=HYPERLINK("x")', author: '', at: '' },
  ]);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'Title,Author,My Rating,Date Added,Exclusive Shelf,Read Count');
  assert.equal(lines[1], '"Guns, Germs, and ""Steel""",Jared Diamond,0,2026/11/03,to-read,0');
  assert.ok(lines[2].startsWith(`"'=HYPERLINK(""x"")"`), lines[2]);
});

// K4 (Juno's spec): sharing a kept list as a link. Ids only, in the fragment, and the page that opens
// it fetches nothing but this site's own static index files.
test('K4: /kept/shared is a noindex static page with a generic preview and an honest no-script line', () => {
  const html = read('kept/shared/index.html');
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/stoareads.com\/kept\/shared" \/>/);
  assert.match(html, /<meta property="og:title" content="A reading list on Stoa" \/>/);
  assert.match(html, /<meta property="og:description" content="Books someone kept on Stoa. Open the link to see them." \/>/);
  assert.match(html, /<script type="module" src="\/kept-shared.js"><\/script>/);
  assert.match(html, /<h1 id="title" data-keep-from-name="A shared list">A shared reading list<\/h1>/);
  assert.ok(html.includes('This list needs JavaScript to read the link.'));
  assert.ok(html.indexOf('shared-list') < html.indexOf('data-shared-keep-all'), 'Keep all comes after the books');
  assert.ok(!read('sitemap.xml').includes('/kept'), 'not in the sitemap');
  for (const word of ['private', 'secure']) assert.ok(!html.toLowerCase().includes(word), `no "${word}"`);
});

test('K4: the shared page reads only the fragment and same-origin index files; keep.js still fetches nothing', async () => {
  const shared = read('kept-shared.js');
  const urls = [...shared.matchAll(/json\(([^)]*)\)/g)].map((m) => m[1]).filter(Boolean);
  assert.match(shared, /fetch\(path, \{ credentials: 'omit' \}\)/);
  assert.equal((shared.match(/fetch\(/g) || []).length, 1, 'one fetch, through json()');
  assert.deepEqual(urls, ['path']);
  assert.match(shared, /return await booksById\(await read\('\/search-index\.json'\), ids, read\);/);
  assert.match(shared, /export async function lookUp\(ids, read = json\)/);
  // booksById asks only for id files and row chunks, by path, never with a query string.
  const search = read('search-core.js');
  const body = search.slice(search.indexOf('export async function booksById'), search.indexOf('export function shardsFor'));
  assert.deepEqual([...body.matchAll(/read\(`([^`]*)`\)/g)].map((m) => m[1]), ['/search/id/${k}.json', '/search/r/${c}.json']);
  for (const banned of ['XMLHttpRequest', 'sendBeacon', 'WebSocket', 'document.cookie', 'innerHTML', 'location.search', 'location.href ='])
    assert.ok(!shared.includes(banned), `kept-shared.js must not use ${banned}`);
  assert.match(js, /\/kept\/shared#v1:/);
  assert.ok(!js.includes('fetch('), 'sharing is built in the browser');
});

test('K4: a shared link holds ids only, newest first, at most 50; bad fragments give no ids', async () => {
  globalThis.document = { querySelector: () => null, querySelectorAll: () => [] };
  globalThis.location = { origin: 'https://stoareads.com', hash: '', pathname: '/' };
  const { shareUrl, SHARE_MAX } = await import('../site/keep.js');
  const { parseShared, MAX } = await import('../site/kept-shared.js');
  assert.equal(SHARE_MAX, 50);
  assert.equal(MAX, 50);
  const books = Array.from({ length: 51 }, (_, i) => ({ id: `book-${i}`, title: `T<${i}>`, author: 'A, B' }));
  const url = shareUrl(books);
  assert.match(url, /^https:\/\/stoareads\.com\/kept\/shared#v1:book-0,book-1,/);
  const ids = url.split('#v1:')[1].split(',');
  assert.equal(ids.length, 50);
  assert.ok(!url.includes('T<') && !url.includes('A, B'), 'no titles or authors in the link');
  assert.deepEqual(parseShared(new URL(url).hash), ids, 'the recipient reads back the same ids');
  for (const bad of ['', '#', '#v1:', '#v2:spqr', '#v1:<script>', '#v1:,,', 'x'.repeat(5000), '#v1:' + 'a'.repeat(81)])
    assert.deepEqual(parseShared(bad), [], JSON.stringify(bad).slice(0, 30));
  assert.deepEqual(parseShared('#v1:a,,b,a,B,c'), ['a', 'b', 'c'], 'empty, repeated and bad ids drop out');
  assert.equal(parseShared('#v1:' + Array.from({ length: 60 }, (_, i) => `x${i}`).join(',')).length, 50);
  delete globalThis.document;
  delete globalThis.location;
});

test('K4: a shared link finds picks and catalog works alike under index v3, and leaves out unknown ids', async () => {
  globalThis.document = { querySelector: () => null, querySelectorAll: () => [] };
  globalThis.location = { origin: 'https://stoareads.com', hash: '', pathname: '/' };
  const { lookUp } = await import('../site/kept-shared.js');
  const { allBooks } = await import('../site/search.js');
  const site = (p) => JSON.parse(read(p.replace(/^\//, '')));
  const core = site('search-index.json');
  const all = allBooks(site);
  const pick = all[0];
  const work = all[core.picks + 3];
  assert.equal(work.pick, 0, 'a catalog work, not in the core');
  const asked = [];
  const reader = async (p) => (asked.push(p), site(p));
  const only = await lookUp([work.id], reader);
  assert.equal(only.get(work.id)?.title, work.title, 'a link with only a catalog work resolves');
  const mixed = await lookUp([work.id, 'no-such-book', pick.id], reader);
  assert.deepEqual([...mixed.keys()].sort(), [pick.id, work.id].sort());
  assert.equal(mixed.get(pick.id).path, pick.path);
  assert.ok(asked.every((p) => /^\/(search-index|search\/id\/[a-z0-9-]+|search\/r\/\d+)\.json$/.test(p)), asked.join(' '));
  delete globalThis.document;
  delete globalThis.location;
});
