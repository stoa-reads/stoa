import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pages, sitemap } from '../scripts/sitemap.mjs';
import { GALLERY_SITE } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('sitemap.xml lists every public page (run node scripts/sitemap.mjs)', () => {
  assert.equal(read('site/sitemap.xml'), sitemap());
  const list = pages();
  const want = GALLERY_SITE
    ? ['/', '/subject/history', '/subject/biography-and-memoir', '/collection/the-stoics', '/about', '/changelog', '/privacy', '/terms']
    : ['/', '/books', '/books/philosophy', '/changelog', '/open-source', '/privacy', '/terms'];
  for (const p of want)
    assert.ok(list.includes(p), p);
  // Clubs left .com in WS-23: the Gallery lists no club page (they 301 to the app).
  // /open-source redirects (to /about since N1-6, to the public repo since Dec 20), so it is never in the sitemap.
  if (GALLERY_SITE) for (const p of ['/clubs', '/open-source']) assert.ok(!list.includes(p), p);
  // /start is the reading-list sign-up, not a discovery page (WS-23): noindex, so out of the sitemap.
  assert.ok(!list.includes('/start'), '/start');
  // A path segment, not any "404" (an author page's Open Library id can hold it: david-van-reybrouck-ol7534049a).
  assert.ok(!list.some((p) => /(^|\/)404(\.html)?(\/|$)/.test(p)), 'the 404 page is not a page to index');
});

test("each sitemap address is that page's own canonical address", () => {
  for (const p of pages()) {
    const html = read(`site${p === '/' ? '' : p}/index.html`);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    assert.equal(canonical, `https://stoareads.com${p}`, p);
  }
});

test('robots.txt allows everything and points at the sitemap', () => {
  const robots = read('site/robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.doesNotMatch(robots, /^Disallow: \/\s*$/m);
  assert.match(robots, /^Sitemap: https:\/\/stoareads\.com\/sitemap\.xml$/m);
});
