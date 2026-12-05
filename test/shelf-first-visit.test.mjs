// Sprint 6 speed-app: My Shelf's first visit on a slow phone. The member's books and the catalogue files start with the
// page, the shelf draws after LOOK_WAIT at most, and covers and tones fill in when they come.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('My Shelf starts the books and the catalogue files as its page begins, for a signed-in member only', () => {
  const js = read('site/shelf-early.js');
  // Real fetches, not link preloads: WebKit never uses a fetch preload and asks again (Vera B, #539).
  assert.match(js, /^if \(\/\(\?:\^\|; \)stoa_state=in\(\?:;\|\$\)\/\.test\(document\.cookie\) && !window\.__stoaEarly\) \{$/m);
  // ?page=1: My Shelf's own read, the one where the app makes the member's page (app #704); the key is what my-books.js asks.
  assert.match(js, /'\/api\/me\/books\?page=1': ask\('\/api\/me\/books\?page=1', \{ credentials: 'same-origin' \}\)/);
  assert.match(js, /'\/app-books\.json': ask\('\/app-books\.json'\)/);
  assert.match(js, /'\/search\/look\.json': ask\('\/search\/look\.json'\)/);
  assert.doesNotMatch(js, /search-index/, 'the first draw no longer needs the search index');
  assert.match(js, /const ask = \(url, init\) => fetch\(url, init\)\.catch\(\(\) => null\);/);
  // Only My Shelf loads it, async, before the stylesheets, so it never waits for them.
  const shelf = read('site/me/shelf/index.html');
  assert.match(shelf, /<script src="\/session-state\.js"><\/script>\n    <script src="\/shelf-early\.js" async><\/script>\n    <link rel="stylesheet" href="\/css\/reading-room\.css" \/>/);
  assert.doesNotMatch(read('site/index.html'), /shelf-early/);
  assert.match(read('scripts/reading-room.mjs'), /signinOn\(\) && path === '\/me\/shelf' \? '    <script src="\/shelf-early\.js" async><\/script>\\n' : ''/);
  assert.doesNotMatch(read('site/session-state.js'), /as: 'fetch'|__stoaEarly/);
});

test('my-books.js takes each early answer once, and asks again itself when there is none', async () => {
  globalThis.document ??= { querySelector: () => null }; // my-books.js reads a meta on import
  const { early } = await import('../site/my-books.js');
  const answer = Promise.resolve('books');
  const w = { __stoaEarly: { '/api/me/books': answer } };
  assert.equal(early('/api/me/books', w), answer);
  assert.equal(early('/api/me/books', w), null, 'a body is read once, so a second ask goes to the network');
  assert.equal(early('/search/id/ab.json', w), null);
  const late = {};
  assert.equal(early('/api/me/books', late), null);
  assert.deepEqual(late.__stoaEarly, {}, 'the marker tells a late shelf-early.js not to ask');
  const js = read('site/my-books.js');
  assert.match(js, /\(method === 'GET' && !body && \(await early\(path\)\)\) \|\| await fetch\(path, \{/);
  assert.match(js, /export const SHELF_READ = `\$\{ME\}\?page=1`;/);
  assert.match(js, /const data = await send\('GET', SHELF_READ\);/, 'the library load is the one marked read');
  assert.match(js, /const json = \(url\) => Promise\.resolve\(early\(url\)\)\.then\(\(r\) => r \|\| fetch\(url\)\)/);
});

test('My Shelf asks for the catalogue with the books, waits LOOK_WAIT at most, and draws again when the rest comes', async () => {
  const js = read('site/my-books.js');
  const load = js.slice(js.indexOf('    load: async () => {'), js.indexOf('    patch: (id, body)'));
  assert.ok(load.indexOf('catalogIds();') < load.indexOf("await send('GET', SHELF_READ)"), 'the catalogue starts first');
  assert.ok(load.indexOf('lookFile();') < load.indexOf("await send('GET', SHELF_READ)"));
  assert.match(load, /if \(!\(await within\(looking, LOOK_WAIT\)\)\) looking\.then\(\(\) => drawLate\(site\)\);/);
  assert.match(load, /looking\.then\(\(\) => drawLate\(site\)\)/);
  assert.match(js, /export const LOOK_WAIT = 600;/);
  assert.match(js, /const base = await lookFile\(\);\n(?:\s*\/\/[^\n]*\n)?\s*const all = base && \(await lookFor\(base, want, json, lookH\)\);/);
  // Search's id and row files only when the look file fails.
  assert.match(js, /const rows = await booksById\(await indexFile\(\), want, json\);/);
  // The one function it needs from search, without the search page's modules.
  assert.match(js, /^import \{ booksById \} from '\.\/search-core\.js';$/m);
  assert.doesNotMatch(js, /^import .* from '\.\/search\.js';$/m);
});

test('the shared library gives the site a redraw for what arrives after the books', () => {
  const lib = read('shared/library/library.js');
  assert.match(lib, /let data = null;\n[^\n]*\n\s*site\.redraw = \(\) => data && draw\(\);/);
});

test('a late redraw waits while the reader drags or has a sheet open, and eases the tones in only then', async () => {
  globalThis.document ??= { querySelector: () => null }; // my-books.js reads a meta on import
  const { drawLate, BUSY } = await import('../site/my-books.js');
  assert.equal(BUSY, '.s3-dragging, .lib-dragging, dialog[open]');
  const classes = new Set();
  const slot = { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } };
  let busy = true;
  const doc = { querySelector: (sel) => (sel === BUSY ? (busy ? {} : null) : slot) };
  const timers = [];
  let drawn = 0;
  const site = { redraw: () => (drawn += 1, assert.ok(classes.has('lib-late'), 'drawn under .lib-late')) };
  drawLate(site, doc, (f, ms) => timers.push([f, ms]));
  assert.equal(drawn, 0, 'not while a drag or sheet is open');
  assert.equal(timers.length, 1);
  busy = false;
  timers.shift()[0]();
  assert.equal(drawn, 1);
  timers.shift()[0]();
  assert.ok(!classes.has('lib-late'), 'the class goes after the ease, so later draws snap as before');
  const css = read('shared/library/shelf/shelf.css');
  assert.match(css, /\.lib-late \.sh-sp \{\s*transition:\s*transform 120ms ease-out,\s*background-color 300ms ease-out;/);
  assert.match(css, /@starting-style \{\s*\.lib-late \.sh-sp \{\s*background-color: #2b2b38;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.sh-sp,\s*\.lib-late \.sh-sp \{\s*transition: none;/);
});

test('look.json gives every shelf book its cover, subjects and label, and its shards every search-only book, once (Forge, Nov 21)', async () => {
  const { readdirSync } = await import('node:fs');
  const look = JSON.parse(read('site/search/look.json'));
  const core = JSON.parse(read('site/search-index.json'));
  assert.equal(look.h, core.h, 'from the same build');
  const shardFiles = readdirSync(new URL('../site/search/look/', import.meta.url)).filter((f) => f.endsWith('.json'));
  const shards = shardFiles.map((f) => [f, read(`site/search/look/${f}`)]);
  const { lookKey } = await import('../site/look.js');
  const { idKey } = await import('../site/search-core.js');
  const seen = new Map(Object.keys(look.look).map((id) => [id, 'look.json']));
  for (const [f, text] of shards) {
    assert.ok(Buffer.byteLength(text) < 16_384, `${f} stays under 16 KB`);
    const o = JSON.parse(text);
    assert.equal(o.h, core.h, `${f}: from the same build`);
    for (const id of Object.keys(o.look)) {
      assert.ok(!seen.has(id), `${id}: in ${seen.get(id)} and ${f}`);
      assert.equal(`${lookKey(id)}.json`, f, `${id} is filed by its key`);
      assert.equal(lookKey(id), idKey(id));
      seen.set(id, f);
    }
  }
  const app = JSON.parse(read('site/app-books.json')).rows;
  assert.deepEqual([...seen.keys()].sort(), app.map(([id]) => id).sort(), 'every book on the site, exactly once');
  // look.json holds no search-only book: the genre map's search rows are all in the shards.
  const map = read('data/catalog/genre-map.tsv').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'));
  const [head, ...rows] = map;
  const [ci, cn] = [head.indexOf('id'), head.indexOf('now')];
  const searchOnly = rows.filter((r) => r[cn] === 'search').map((r) => r[ci]);
  assert.ok(searchOnly.length > 100, 'the catalog has search-only books');
  for (const id of searchOnly) assert.ok(!Object.hasOwn(look.look, id) || core.rows.some((r) => r[0] === id), `${id} is search-only, so not in look.json`);
  const { booksById } = await import('../site/search-core.js');
  const readFile = async (u) => JSON.parse(read(`site${u}`));
  const { lookFor } = await import('../site/look.js');
  const some = app.filter((_, i) => i % 97 === 0).map(([id]) => id);
  const rows2 = await booksById(core, some, readFile);
  const all = await lookFor(look.look, some, readFile, look.h);
  for (const id of some) {
    const r = rows2.get(id);
    assert.deepEqual(all[id].slice(0, 3), [r.cover || '', r.subjects || [], r.labels?.[0] || null], id);
  }
  assert.ok(Buffer.byteLength(read('site/search/look.json')) < 420_000, 'stays small (about 88 KB brotli at 5,338 shelf books; Theo, Nov 23 shelf v9)');
});

test('lookFor fills only what look.json lacks, from the right shard, and skips a shard from another build or one that fails', async () => {
  const { lookFor, lookKey } = await import('../site/look.js');
  const asked = [];
  const files = { '/search/look/ab.json': { h: 'x', look: { abc: ['c', ['history'], null] } }, '/search/look/zz.json': { h: 'old', look: { zzz: ['z', [], null] } } };
  const read = async (u) => (asked.push(u), files[u] || Promise.reject(new Error('404')));
  const base = { kept: ['k', [], null] };
  const out = await lookFor(base, ['kept', 'abc', 'zzz', 'qqq', 'abc'], read, 'x');
  assert.deepEqual(out, { kept: ['k', [], null], abc: ['c', ['history'], null] });
  assert.deepEqual(asked.sort(), ['/search/look/ab.json', '/search/look/qq.json', '/search/look/zz.json'], 'one ask per shard, none for a book look.json has');
  assert.deepEqual(base, { kept: ['k', [], null] }, 'look.json\'s map is never changed');
  assert.equal(lookKey('abc'), 'ab');
});

test('with shelf v3 on, My Shelf draws once, with its covers, so no book turns face-out later and nothing moves', () => {
  const js = read('site/my-books.js');
  const load = js.slice(js.indexOf('    load: async () => {'), js.indexOf('    patch: (id, body)'));
  const v3 = load.indexOf("if (globalThis.document?.querySelector('[data-library][data-shelf3]')) await within(looking, LOOK_CAP);");
  assert.ok(v3 > load.indexOf('const looking = lookUp('), 'after the lookup starts');
  assert.ok(v3 < load.indexOf('await within(looking, LOOK_WAIT)'), 'before the LOOK_WAIT race');
  // It waits LOOK_CAP at most, then draws with what is in and never redraws late (Forge on #539).
  assert.match(load.slice(v3), /^if \(globalThis\.document\?\.querySelector\('\[data-library\]\[data-shelf3\]'\)\) await within\(looking, LOOK_CAP\);\n\s*else if \(!\(await within\(looking, LOOK_WAIT\)\)\) looking\.then\(\(\) => drawLate\(site\)\);/);
  assert.match(js, /export const LOOK_CAP = 4000;/);
  // Both ways, search waits for the first draw.
  assert.ok(load.indexOf("new Event('stoa:shelf-drawn')") > load.indexOf('drawLate(site)'));
});

test('a look file that never answers still lets the shelf draw: the wait gives up after its cap (Forge on #539)', async () => {
  const js = read('site/my-books.js');
  const src = js.match(/export const within = (\(p, ms[\s\S]*?\]\);)\n/)[1];
  const within = new Function(`return ${src}`)();
  const timers = [];
  const later = (f, t) => timers.push([f, t]);
  const never = new Promise(() => {});
  const gaveUp = within(never, 4000, later);
  assert.deepEqual(timers.map(([, t]) => t), [4000]);
  timers[0][0]();
  assert.equal(await gaveUp, false);
  assert.equal(await within(Promise.resolve(), 4000, () => {}), true);
});

test('My Shelf loads only what its first draw needs: search waits for the shelf, the rating strip only on Your taste', () => {
  const books = read('site/my-books.js');
  assert.doesNotMatch(books, /^import .* from '\.\/rate-nudge\.js';$/m, 'no rating strip on My Shelf');
  assert.match(books, /Promise\.all\(\[import\('\.\/taste\/taste\.js'\), import\('\.\/rate-nudge\.js'\)\]\)/);
  assert.match(books, /setTimeout\(\(\) => document\.dispatchEvent\(new Event\('stoa:shelf-drawn'\)\), 0\);\s*return data;/);
  const site = read('site/site.js');
  assert.match(site, /const shelfDrawn = libSlot && signedIn\(\)/);
  assert.match(site, /addEventListener\('stoa:shelf-drawn', done, \{ once: true \}\); setTimeout\(done, 8000\);/);
  assert.match(site, /wirePanel\(document, \$\('#ss'\), \{\s*after: shelfDrawn,/);
  const field = read('shared/discover/search-field.js');
  assert.match(field, /\{ load, warm, history = null, tries = null, after = null \} = \{\}/);
  assert.match(field, /if \(tries\) \(after \? Promise\.resolve\(after\)\.catch\(\(\) => \{\}\)\.then\(\(\) => later\(ask\)\) : later\(ask\)\);/);
  // Pointing at a bar still loads search at once.
  assert.match(field, /input\.addEventListener\('pointerenter', warm, \{ once: true \}\);/);
});

test('My Shelf leaves the serif heading face to load in its turn; every other page still preloads it', () => {
  const preload = '<link rel="preload" href="/fonts/newsreader-latin-500-normal.woff2" as="font"';
  assert.ok(!read('site/me/shelf/index.html').includes(preload));
  // With the gallery off (STOA_GALLERY=0), / and /browse/ are the old shelf pages, which never preloaded it.
  if (process.env.STOA_GALLERY !== '0') {
    assert.ok(read('site/index.html').includes(preload));
    assert.ok(read('site/browse/index.html').includes(preload));
  }
  assert.match(read('scripts/reading-room.mjs'), /\$\{path === '\/me\/shelf' \? '' : '    <link rel="preload" href="\/fonts\/newsreader-latin-500-normal\.woff2"/);
  // Until it lands, the headings are set in a face sized to Newsreader 500's widths and baseline (Juno: within 2 px).
  const css = read('site/css/reading-room.css');
  assert.match(css, /@font-face\{font-family:'Newsreader Fallback';src:local\('Times New Roman'\),local\('TimesNewRomanPSMT'\),local\('Liberation Serif'\),local\('LiberationSerif'\);size-adjust:106\.8%;ascent-override:68\.8%;descent-override:24\.8%;line-gap-override:0%\}/);
  assert.match(css, /@font-face\{font-family:'Newsreader Fallback Noto';src:local\('Noto Serif'\),local\('NotoSerif-Regular'\);size-adjust:95%;/);
  assert.match(css, /--lib-display:Newsreader,'Newsreader Fallback','Newsreader Fallback Noto',serif;/);
  // Its section headings (Read, For you) and the signed-out heading take the same stack (Vera B on #544).
  assert.match(css, /\nh2\.sh\.lib-h\{font-family:var\(--lib-display\)\}/);
  // R3-21, R3-24: signed in and out, the title is the page-title token in the same stack.
  assert.match(css, /\.lib-page \.lib-h1\{font:500 var\(--h-page\)\/1\.1 var\(--lib-display\);letter-spacing:-\.02em\}/);
  assert.match(css, /:root\{--h-page:44px\}\n@media \(max-width:999\.98px\)\{:root\{--h-page:32px\}\}/);
  assert.match(css, /\nh2\.sh\.lib-h\{font-size:var\(--h-section\)\}/);
});
