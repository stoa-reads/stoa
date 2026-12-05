// Search speed (SEARCH-DIAGNOSIS.md fixes 1 and 2): /browse asks for search.js's whole module graph at once, and a
// query's index and word shards start before the stylesheet has arrived.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { moduleGraph } from '../scripts/module-graph.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('module graph: every static import from the roots, each once, roots first', () => {
  const g = moduleGraph(['/search.js', '/rec-web/prompts.js']);
  assert.equal(g[0], '/search.js');
  assert.equal(new Set(g).size, g.length);
  for (const m of ['/search-core.js', '/search-sheet.js', '/refine.js', '/index-rows.js', '/rec-web/search-rank.js', '/rec-web/config.js', '/rec-web/prompts.js', '/rec-web/rotate.js', '/rec-web/work.js'])
    assert.ok(g.includes(m), m);
  // Each module listed exists, and every relative static import of each one is listed too.
  for (const p of g) for (const [, spec] of read(`site${p}`).matchAll(/^\s*import\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+\.js)['"]/gm)) {
    const to = new URL(spec, `file://${p}`).pathname;
    assert.ok(g.includes(to), `${p} imports ${to}`);
  }
});

test('/browse preloads the search graph (not search.js itself, which has its own tag) and starts the early fetches first', (t) => {
  // With the gallery off (STOA_GALLERY=0) the build writes no Reading Room /browse.
  if (!existsSync(new URL('../site/browse/index.html', import.meta.url))) return t.skip('no Reading Room /browse in this build');
  const html = read('site/browse/index.html');
  const head = html.slice(0, html.indexOf('</head>'));
  const pre = [...head.matchAll(/<link rel="modulepreload" href="([^"]+)" \/>/g)].map((m) => m[1]);
  assert.deepEqual(pre, moduleGraph(['/search.js', '/rec-web/prompts.js']).filter((p) => p !== '/search.js'));
  assert.match(head, /<script type="module" src="\/search\.js"><\/script>/);
  // The early script comes before the stylesheet, inline (scripts/browse-inline.mjs), so it runs before the CSS arrives.
  const early = head.indexOf(`<script>${read('site/search-early.js').trimEnd()}</script>`);
  assert.ok(early > 0 && early < head.indexOf('<link rel="stylesheet" href="/css/reading-room.css" />'));
  // Discover has the module preloads but not the early index (it doesn't search on load).
  const d = read('site/discover/index.html');
  assert.ok(d.includes('<link rel="modulepreload" href="/search-core.js" />'));
  assert.ok(!d.includes('search-early.js'));
});

test('search-early.js names the same files search-core.js would: the index, and each word’s two-letter shard', async () => {
  const src = read('site/search-early.js');
  const { normalize } = await import('../site/search-core.js');
  const run = (search) => {
    const fetched = [];
    const window = {};
    const ctx = {
      location: { pathname: '/browse', search },
      URLSearchParams,
      window,
      fetch: (href, opts) => (fetched.push(href), assert.equal(opts.priority, 'high'), Promise.resolve({ href })),
    };
    new Function(...Object.keys(ctx), src)(...Object.values(ctx));
    // Real fetches, parked by address for search.js; never a preload link (WebKit fetched those twice, Vera B).
    assert.deepEqual(Object.keys(window.__stoaEarly || {}), fetched);
    return fetched;
  };
  assert.deepEqual(run('?q=stoicism'), ['/search-index.json', '/search/w/st.json']);
  assert.deepEqual(run('?q=Seneca%27s%20Letters%20%26%20Essays'), ['/search-index.json', '/search/w/se.json', '/search/w/le.json', '/search/w/an.json', '/search/w/es.json']);
  assert.deepEqual(run('?q=%C3%89mile'), ['/search-index.json', '/search/w/em.json']);
  assert.deepEqual(run('?q=9780141441146'), ['/search-index.json']);
  assert.deepEqual(run('?q='), []);
  assert.deepEqual(run(''), []);
  // The same normalising as the search itself.
  for (const s of ['Seneca’s Letters & Essays', 'Émile', 'd’une vie', 'SPQR: A History'])
    assert.equal(run(`?q=${encodeURIComponent(s)}`).length - 1, Math.min(4, new Set(normalize(s).split(' ').filter((w) => w.length > 1).map((w) => w.slice(0, 2))).size), s);
});

test('search.js takes the early response for an address once, and fetches afresh otherwise (Vera B on #567)', async () => {
  const src = read('site/search.js');
  const body = src.slice(src.indexOf('const early = (url) => {'), src.indexOf('};', src.indexOf('const early = (url) => {')) + 2);
  const early = new Function('globalThis', `${body}; return early;`);
  const g = {};
  const take = early(g);
  const parked = Promise.resolve('r');
  g.__stoaEarly = { '/search-index.json': parked };
  assert.equal(take('/search-index.json'), parked, 'the parked response');
  assert.equal(take('/search-index.json'), null, 'taken: a retry fetches afresh');
  // search.js asked first (the early script is async): marked taken, so the early script skips it.
  assert.equal(take('/search/w/st.json'), null);
  assert.equal(g.__stoaEarly['/search/w/st.json'], 'taken');
  assert.match(src, /\(p \|\|= \(early\(url\) \|\| fetch\(url\)\)/);
  const es = read('site/search-early.js');
  assert.match(es, /if \(early\[href\]\) continue;/);
  assert.ok(!es.includes("rel = 'preload'"), 'no preload links');
});
