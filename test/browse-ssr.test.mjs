// W (search speed round 4): the Worker draws /browse?q=…'s first screen with search.js's own code over this build's
// index (worker/browse-first.js). These run it over the built site/ as env.ASSETS would serve it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { browseFirst, cacheQuery, firstScreenFor, plainQuery, sheetOf, titleFor, withQueryScreen, FIRST } from '../worker/browse-first.js';
import worker, { BROWSE_HEADERS } from '../worker/site.js';
import { BROWSE_CSP } from '../worker/browse-csp.js';

const SITE = new URL('../site/', import.meta.url);
const skip = !existsSync(new URL('browse/index.html', SITE)) || process.env.STOA_GALLERY === '0' ? 'the gallery is off: no Reading Room /browse' : false;
const file = (p) => new URL(p === '/browse' ? 'browse/index.html' : p.replace(/^\//, ''), SITE);
const ASSETS = {
  calls: [],
  async fetch(req) {
    const p = new URL(req.url).pathname;
    this.calls.push(p);
    if (!existsSync(file(p))) return new Response('not found', { status: 404 });
    const body = readFileSync(file(p));
    return new Response(body, { headers: { etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 16)}"`, link: '</fonts/x.woff2>; rel=preload' } });
  },
};
const limiter = (success = true) => ({ keys: [], async limit({ key }) { this.keys.push(key); return { success }; } });
const on = { BROWSE_SSR: 'on', ASSETS, BROWSE_SSR_LIMIT: limiter() };
const read = (p) => ASSETS.fetch(new Request(new URL(p, 'https://stoareads.com'))).then((r) => (r.ok ? r.json() : Promise.reject(new Error(p))));
const html = () => readFileSync(file('/browse'), 'utf8');
const memo = () => {
  const m = new Map();
  return { match: async (k) => m.get(k.url)?.clone(), put: async (k, r) => void m.set(k.url, r.clone()), m };
};
const get = (q, extra = '') => new Request(`https://stoareads.com/browse?q=${encodeURIComponent(q)}${extra}`);

// A fixed set of plain queries, the kinds readers type: a topic, a name, a title, two words.
const QUERIES = ['stoicism', 'leadership', 'history of rome', 'kahneman', 'deep work', 'startups', 'philosophy', 'negotiation'];

test('only a plain GET /browse?q= is drawn; anything else is the static page', () => {
  assert.equal(plainQuery(get('stoicism')), 'stoicism');
  assert.equal(plainQuery(get('  stoicism  ')), 'stoicism');
  assert.equal(plainQuery(get('')), null);
  assert.equal(plainQuery(get('stoicism', '&sort=new')), null);
  assert.equal(plainQuery(get('stoicism', '&subject=philosophy')), null);
  assert.equal(plainQuery(new Request('https://stoareads.com/browse')), null);
  assert.equal(plainQuery(new Request('https://stoareads.com/browse/?q=x')), null);
  assert.equal(plainQuery(new Request('https://stoareads.com/discover?q=x')), null);
  assert.equal(plainQuery(new Request('https://stoareads.com/browse?q=x', { method: 'HEAD' })), null);
  assert.equal(plainQuery(get('x'.repeat(140))), 'x'.repeat(100), 'as readState trims it');
});

test('off draws nothing, and the Worker serves the static page as before; production runs it on (one line to revert)', { skip }, async () => {
  assert.equal(await browseFirst(get('stoicism'), { ASSETS }), null);
  assert.equal(await browseFirst(get('stoicism'), { ASSETS, BROWSE_SSR: 'off' }), null);
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /\nBROWSE_SSR = "on"\n/);
  assert.match(toml, /^run_worker_first = \[.*, "\/browse",.*\]$/m);
});

test('off, the Worker serves the static /browse with its six headers, keeping the asset’s Link, ETag and cache (Forge on #631)', async () => {
  const link = '</fonts/newsreader-latin-500-normal.woff2>; rel=preload; as=font';
  const assets = { fetch: async () => new Response('<!doctype html><p>static', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', etag: '"abc"', 'cache-control': 'public, max-age=0, must-revalidate', link, 'content-security-policy': "script-src 'none'" } }) };
  for (const [method, BROWSE_SSR] of [['GET', 'off'], ['GET', undefined], ['HEAD', 'off']]) {
    const res = await worker.fetch(new Request('https://stoareads.com/browse?q=stoicism', { method }), { ASSETS: assets, BROWSE_SSR });
    assert.equal(res.status, 200);
    for (const [k, v] of Object.entries(BROWSE_HEADERS)) assert.equal(res.headers.get(k), v, `${method} ${k}`);
    assert.equal(res.headers.get('content-security-policy'), BROWSE_CSP);
    assert.equal(res.headers.get('etag'), '"abc"');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
    assert.equal(res.headers.get('link'), link);
    assert.equal(await res.text(), method === 'HEAD' ? '' : '<!doctype html><p>static');
  }
  assert.equal(Object.keys(BROWSE_HEADERS).length, 6);
});

test('the sheet’s sources read from the page’s HTML are what sheetSources reads from its DOM', { skip }, async () => {
  const { sheetSources } = await import('../site/search-sheet.js');
  const page = html();
  const { subjects, lists } = sheetSources(sheetOf(page));
  // Each Browse subject in the sheet, with its words and count, in the page's order.
  const sj = [...page.slice(page.indexOf('id="ss-s"')).split('</div>')[0].matchAll(/<a href="([^"]+)" data-words="([^"]+)" data-n="([\d,]+)"><span>([^<]+)<\/span>/g)];
  assert.ok(sj.length >= 10);
  assert.deepEqual(subjects.map((s) => [s.href, s.label, s.n]), sj.map((m) => [m[1], m[4].replace(/&amp;/g, '&'), Number(m[3].replace(/,/g, ''))]));
  assert.ok(subjects.every((s) => s.words.length && s.words.every((w) => w.length >= 3)));
  const ls = [...page.slice(page.indexOf('<ul class="ss-lists"')).split('</ul>')[0].matchAll(/<a href="([^"]+)" data-words="[^"]*" data-n="([\d,]+)"( data-path="")?>([^<]+)<\/a>/g)];
  assert.ok(ls.length >= 3);
  assert.deepEqual(lists.map((l) => [l.href, l.label, l.n, l.path]), ls.map((m) => [m[1], m[4].replace(/&amp;/g, '&'), Number(m[2].replace(/,/g, '')), Boolean(m[3])]));
});

test('the drawn screen is search.js’s own answer: the same books in the same order, its heading, Go to and rows', { skip }, async () => {
  const S = await import('../site/search.js');
  const R = await import('../site/refine.js');
  const core = await read('/search-index.json');
  let drawn = 0;
  for (const q of QUERIES) {
    const f = await firstScreenFor(html(), q, read);
    if (!f) continue;
    drawn++;
    const state = R.readState(new URLSearchParams({ q }), Object.keys(core.subjects), { ranked: Boolean(core.rank) });
    const a = await S.answerQuery(core, q, { max: FIRST, state, rr: true, order: { titleOrder: null, tail: 'new' }, read, retry: false });
    const ids = [...f.rows.matchAll(/<li class="rs-row find-item(?: rs-pf)?" data-id="([^"]+)">/g)].map((m) => m[1]);
    assert.deepEqual(ids, a.shown.map((b) => String(b.id)), q);
    assert.ok(ids.length > 0 && ids.length <= FIRST, q);
    assert.equal(f.h, core.h);
    assert.match(f.title, new RegExp(`(books?|Every book) for “`), q);
    assert.ok(!/stoareads\.app\/(save|finished)/.test(f.rows), `${q}: this site's own save links (F7)`);
    // Related topics after the fifth book at most, as relatedAt places it.
    const rel = f.rows.indexOf('<li class="rs-rel">');
    if (rel > 0) assert.ok([...f.rows.slice(0, rel).matchAll(/class="rs-row find-item[ "]/g)].length <= 5, q);
  }
  assert.ok(drawn >= QUERIES.length - 2, `drew ${drawn} of ${QUERIES.length}`);
});

test('a query it can’t draw whole is the static page: no match, an ISBN, my shelf, a slip it would correct', { skip }, async () => {
  for (const q of ['zzzqxv', '9780141036144', 'my books', 'my shelf', 'pschology']) assert.equal(await firstScreenFor(html(), q, read), null, q);
});

test('the page it serves: marked for search.js and browse-q.js, the heading and Go to in place, /browse’s headers', { skip }, async () => {
  const cache = memo();
  const res = await browseFirst(get('stoicism'), on, { headers: BROWSE_HEADERS, cache });
  assert.ok(res, 'drawn');
  const page = await res.text();
  assert.match(page, /^<!doctype html>\n<html lang="en" class="rr" data-ssr>/i);
  assert.match(page, /<title>Search: stoicism, StoaReads<\/title>/);
  assert.match(page, /<div class="rs-head rs-q"><h1 id="rs-t" class="vh">Search results<\/h1><p class="rs-ql">[\d,]+ books for “stoicism”<\/p><p class="rs-n find-status sr-only" role="status" aria-live="polite">[\d,]+ books for “stoicism”<\/p><\/div>/);
  assert.match(page, /<ol class="rs-list find-list" role="list" data-pre="[0-9a-f]{12}" data-pre-q="stoicism"><li class="rs-row find-item[ "]/);
  assert.match(page, /<ul class="rs-go" aria-label="Go to">[\s\S]*?<\/ul>\s*<div class="find-tools" role="group"/);
  assert.equal(res.headers.get('content-security-policy'), BROWSE_HEADERS['content-security-policy']);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('link'), '</fonts/x.woff2>; rel=preload', "the static page's Early Hints");
  assert.equal(res.headers.get('set-cookie'), null);
  // The inline head scripts are the page's own, so their hashes still hold.
  const { sha256 } = await import('../scripts/browse-inline.mjs');
  for (const m of page.slice(0, page.indexOf('</head>')).matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.ok(BROWSE_HEADERS['content-security-policy'].includes(sha256(m[1])));
  // Kept for 10 minutes by the page's ETag and the query; the second ask reads no index file.
  assert.equal(cache.m.size, 1);
  const [key] = cache.m.keys();
  assert.match(key, /^https:\/\/stoareads\.com\/_browse-first\/[0-9a-f]{16}\?q=stoicism$/);
  assert.equal(cache.m.get(key).headers.get('cache-control'), 'public, max-age=600');
  assert.equal(cache.m.get(key).headers.get('content-type'), 'application/json');
  ASSETS.calls.length = 0;
  const again = await browseFirst(get('stoicism'), on, { headers: BROWSE_HEADERS, cache });
  assert.equal(await again.text(), page);
  assert.deepEqual(ASSETS.calls, ['/browse']);
});

test('any trouble is the static page: a missing index file, a page not as expected, an index from another build', { skip }, async () => {
  const broken = { ...on, ASSETS: { fetch: (req) => (new URL(req.url).pathname === '/search-index.json' ? new Response('', { status: 500 }) : ASSETS.fetch(req)) } };
  assert.equal(await browseFirst(get('stoicism'), broken, { headers: BROWSE_HEADERS, cache: memo() }), null);
  const thrown = { ...on, ASSETS: { fetch: () => Promise.reject(new Error('down')) } };
  assert.equal(await browseFirst(get('stoicism'), thrown, { headers: BROWSE_HEADERS, cache: memo() }), null);
  const stale = { ...on, ASSETS: { fetch: async (req) => (new URL(req.url).pathname.startsWith('/search/w/') ? new Response(JSON.stringify({ h: 'another', w: {} })) : ASSETS.fetch(req)) } };
  assert.equal(await browseFirst(get('stoicism'), stale, { headers: BROWSE_HEADERS, cache: memo() }), null);
  assert.throws(() => withQueryScreen('<html lang="en">', { q: 'x', title: 't', h: 'h', rows: '', go: '' }), /the page has 0/);
  assert.equal(globalThis.document, undefined, 'the mini DOM never outlives a draw');
});

test('the cache holds a query in any case and spacing once: the same rows, each spelling with its own heading', { skip }, async () => {
  assert.equal(cacheQuery('  Stoicism'.trim()), 'stoicism');
  assert.equal(cacheQuery('History  of\tRome'), 'history of rome');
  for (const q of QUERIES) {
    const a = await firstScreenFor(html(), q, read);
    if (!a) continue;
    for (const v of [q.toUpperCase(), q.replace(/ /g, '   '), q[0].toUpperCase() + q.slice(1)]) {
      const b = await firstScreenFor(html(), v, read);
      assert.ok(b, v);
      assert.deepEqual([b.h, b.n, b.rows, b.go], [a.h, a.n, a.rows, a.go], `${v}: what's drawn doesn't depend on the spelling`);
      assert.equal(await titleFor(v, b), b.title, `${v}: the cached heading is roomView's`);
    }
  }
  const cache = memo();
  const one = await (await browseFirst(get('stoicism'), on, { headers: BROWSE_HEADERS, cache })).text();
  ASSETS.calls.length = 0;
  const two = await (await browseFirst(get('Stoicism'), on, { headers: BROWSE_HEADERS, cache })).text();
  assert.equal(cache.m.size, 1);
  assert.deepEqual(ASSETS.calls, ['/browse'], 'a hit reads no index file');
  assert.match(two, /<p class="rs-ql">[\d,]+ books for “Stoicism”<\/p>/);
  assert.match(two, /data-pre-q="Stoicism"/);
  assert.match(two, /<title>Search: Stoicism, StoaReads<\/title>/);
  assert.equal(two, one.replaceAll('“stoicism”', '“Stoicism”').replace('data-pre-q="stoicism"', 'data-pre-q="Stoicism"').replace('Search: stoicism,', 'Search: Stoicism,'));
  // A query it doesn't draw is kept as well, so a crawler's spellings cost one draw each.
  assert.equal(await browseFirst(get('zzzqxv'), on, { headers: BROWSE_HEADERS, cache }), null);
  ASSETS.calls.length = 0;
  assert.equal(await browseFirst(get('ZZZQXV'), on, { headers: BROWSE_HEADERS, cache }), null);
  assert.deepEqual(ASSETS.calls, ['/browse']);
});

test('signed in or out, the page is byte for byte the same: no cookie is read (Forge)', { skip }, async () => {
  const plain = await (await browseFirst(get('leadership'), on, { headers: BROWSE_HEADERS, cache: memo() })).text();
  const cookie = 'stoa_state=in; stoa_one_on=1; __Host-stoa_session=abc123';
  const signedIn = await browseFirst(new Request(get('leadership').url, { headers: { cookie } }), on, { headers: BROWSE_HEADERS, cache: memo() });
  assert.equal(await signedIn.text(), plain);
  assert.equal(signedIn.headers.get('set-cookie'), null);
  assert.ok(!readFileSync(new URL('../worker/browse-first.js', import.meta.url), 'utf8').includes("headers.get('cookie')"));
});

test('the reader’s query is only ever text: escaped in the heading, the title and the mark, never in a row (Forge)', { skip }, async () => {
  const q = '"><img src=x onerror=alert(1)>';
  const page = withQueryScreen(html(), { h: 'abc', q, title: `3 books for “${q}”`, rows: '<li class="rs-row find-item" data-id="x"></li>', go: '' });
  assert.ok(!page.includes('<img src=x onerror'), 'never as markup');
  assert.ok(page.includes('data-pre-q="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;"'));
  assert.ok(page.includes('<p class="rs-ql">3 books for “&quot;&gt;&lt;img src=x onerror=alert(1)&gt;”</p>'));
  assert.ok(page.includes('<title>Search: &quot;&gt;&lt;img src=x onerror=alert(1)&gt;, StoaReads</title>'));
  // End to end such a query matches nothing, so it is the static page.
  assert.equal(await browseFirst(get(q), on, { headers: BROWSE_HEADERS, cache: memo() }), null);
  // The rows are the catalogue's, the same whatever else the query carries.
  const f = await firstScreenFor(html(), 'stoicism', read);
  assert.ok(!f.rows.includes('stoicism”') && !/<script|onerror|javascript:/i.test(f.rows + f.go));
});

test('the spend guard: a cache miss over the visitor’s limit, or with no limiter, is the static page; a hit never asks (Forge, #634)', { skip }, async () => {
  const ip = (q) => new Request(get(q).url, { headers: { 'cf-connecting-ip': '203.0.113.7' } });
  // Over the limit: the static page, and nothing kept, so the next allowed ask still draws it.
  const refused = limiter(false);
  const cache = memo();
  ASSETS.calls.length = 0;
  assert.equal(await browseFirst(ip('stoicism'), { ...on, BROWSE_SSR_LIMIT: refused }, { headers: BROWSE_HEADERS, cache }), null);
  assert.deepEqual(refused.keys, ['203.0.113.7'], 'keyed by the visitor’s IP');
  assert.deepEqual(ASSETS.calls, ['/browse'], 'no index file read');
  assert.equal(cache.m.size, 0);
  // No binding: fails closed.
  const { BROWSE_SSR_LIMIT, ...bare } = on;
  assert.equal(await browseFirst(ip('stoicism'), bare, { headers: BROWSE_HEADERS, cache }), null);
  assert.equal(await browseFirst(ip('stoicism'), { ...bare, BROWSE_SSR_LIMIT: {} }, { headers: BROWSE_HEADERS, cache }), null);
  // Allowed: drawn once (one ask), then a hit is served without asking, even by a visitor now over the limit.
  const ok = limiter(true);
  assert.ok(await browseFirst(ip('stoicism'), { ...on, BROWSE_SSR_LIMIT: ok }, { headers: BROWSE_HEADERS, cache }));
  assert.equal(ok.keys.length, 1);
  const after = limiter(false);
  assert.ok(await browseFirst(ip('Stoicism '), { ...on, BROWSE_SSR_LIMIT: after }, { headers: BROWSE_HEADERS, cache }), 'a hit is drawn');
  assert.equal(after.keys.length, 0, 'a hit never calls the limiter');
  // A kept "doesn't draw" answer is a hit too.
  await browseFirst(ip('zzzqxv'), { ...on, BROWSE_SSR_LIMIT: ok }, { headers: BROWSE_HEADERS, cache });
  assert.equal(await browseFirst(ip('zzzqxv'), { ...on, BROWSE_SSR_LIMIT: after }, { headers: BROWSE_HEADERS, cache }), null);
  assert.equal(after.keys.length, 0);
  // Production binds it: 30 a minute.
  assert.match(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /\[\[ratelimits\]\]\nname = "BROWSE_SSR_LIMIT"\nnamespace_id = "1001"\nsimple = \{ limit = 30, period = 60 \}\n/);
});
