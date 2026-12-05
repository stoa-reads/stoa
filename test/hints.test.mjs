// Early Hints: Link headers only for what a page itself declares,
// public and page-static. The static templates' rules in site/_headers must equal their own <head> font preloads,
// and the Worker's home and Society carry that day's own head hints, its first cover included.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import worker, { hintsFrom } from '../worker/site.js';
import { GALLERY_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const rules = () => {
  const out = new Map();
  for (const block of read('site/_headers').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l && !l.startsWith('#'));
    if (!lines.length) continue;
    const link = lines.slice(1).map((l) => l.trim().match(/^Link:\s*(.+)$/i)?.[1]).find(Boolean);
    if (link) out.set(lines[0].trim(), link);
  }
  return out;
};
const fontsOf = (html) => hintsFrom(html).split(', ').filter((x) => x.includes('as=font'));
const firstPage = (dir) => {
  const at = new URL(`../site/${dir}/`, import.meta.url);
  if (!existsSync(at)) return null;
  if (existsSync(new URL('index.html', at))) return read(`site/${dir}/index.html`);
  const sub = readdirSync(at, { withFileTypes: true }).find((d) => d.isDirectory() && existsSync(new URL(`${d.name}/index.html`, at)));
  return sub ? read(`site/${dir}/${sub.name}/index.html`) : null;
};

test('every page is told to preconnect the two cover hosts, and nothing else is in the site-wide Link', () => {
  assert.equal(rules().get('/*'), '<https://covers.openlibrary.org>; rel=preconnect, <https://archive.org>; rel=preconnect');
});

test('each template rule preloads exactly the fonts its pages preload, and no rule preloads an image', { skip: GALLERY_ONLY }, () => {
  for (const [path, link] of rules()) {
    assert.doesNotMatch(link, /as=image/, path);
    if (path === '/*') continue;
    const html = firstPage(path.replace(/^\/|\/\*$/g, ''));
    if (!html) continue; // a template the gallery-off build doesn't make
    assert.deepEqual(link.split(', '), fontsOf(html), path);
  }
});

test("the page's own head hints, once each, in order: preconnects, its first cover, its fonts", () => {
  const html = `<html><head>
    <link rel="preconnect" href="https://covers.openlibrary.org" />
    <link rel="preconnect" href="https://archive.org" />
    <link rel="preconnect" href="https://archive.org" />
    <link rel="preload" href="/fonts/a-b.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" as="image" href="https://covers.openlibrary.org/b/id/123-M.jpg?default=false" fetchpriority="high" />
    <link rel="preload" as="image" href="https://evil.example/x.jpg" />
    <link rel="stylesheet" href="/css/x.css" />
  </head><body><link rel="preload" as="font" href="/fonts/late.woff2" /></body></html>`;
  assert.equal(
    hintsFrom(html),
    '<https://covers.openlibrary.org>; rel=preconnect, <https://archive.org>; rel=preconnect, <https://covers.openlibrary.org/b/id/123-M.jpg?default=false>; rel=preload; as=image; fetchpriority=high, </fonts/a-b.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin',
  );
  assert.equal(hintsFrom('<p>no head</p>'), '');
});

test("home sends that day's own hints as a Link header, body unchanged", { skip: GALLERY_ONLY }, async () => {
  if (!existsSync(new URL('../site/_home/n.txt', import.meta.url))) return;
  const env = { ASSETS: { fetch: async (req) => new Response(readFileSync(new URL(`../site${new URL(req.url).pathname}`, import.meta.url))) } };
  const r = await worker.fetch(new Request('https://stoareads.com/'), env);
  const body = await r.text();
  const link = r.headers.get('link');
  assert.equal(link, hintsFrom(body, { image: false }));
  assert.match(link, /^<https:\/\/covers\.openlibrary\.org>; rel=preconnect, <https:\/\/archive\.org>; rel=preconnect, (<https:\/\/books\.google\.com>; rel=preconnect, )?<\/fonts\//); // the hero's cover host (R3-96)
  // A date-rotating page never hints its cover (a cached 103 could name yesterday's), but keeps it in the HTML.
  assert.doesNotMatch(link, /as=image/);
  assert.match(body, /<link rel="preload" as="image" href="https:\/\/(covers\.openlibrary\.org|books\.google\.com)\//);
  for (const path of ['/society']) {
    const r2 = await worker.fetch(new Request(`https://stoareads.com${path}`), env);
    assert.doesNotMatch(r2.headers.get('link') || '', /as=image/, path);
  }
  // A book's cover doesn't change by date: its own head hints keep it.
  assert.match(hintsFrom(read('site/book/bloodlands-snyder/index.html')), /as=image/);
});
