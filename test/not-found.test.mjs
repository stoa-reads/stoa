// The 404 page (UX-03, sprint-6 UX-FIXES): "Page not found", the search bar every page shares, and the Genres v2
// lead eight as Home's tiles with "All genres". No old subjects, never indexed, no canonical.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GALLERY_ONLY } from './mode.mjs';

const html = () => readFileSync(new URL('../site/404.html', import.meta.url), 'utf8');

test('the 404: Page not found, the shared bar, the lead eight genres; no old subjects; noindex', { skip: GALLERY_ONLY }, () => {
  const h = html();
  if (!h.includes('class="rr"')) return; // the Reading Room build only (the old site keeps its own hand-written 404)
  const main = h.slice(h.indexOf('<main'), h.indexOf('</main>'));
  assert.match(main, /<h1 id="title">Page not found<\/h1>/);
  assert.match(main, /<form class="big-q sf" role="search" action="\/browse" method="get">/);
  assert.deepEqual([...main.matchAll(/<span class="dh-sl">([^<]+)<\/span>/g)].map((m) => m[1]), ['Startups', 'Business', 'Leadership', 'Product', 'AI', 'Economics', 'Productivity', 'Health']);
  assert.match(main, /All genres<\/a>/);
  assert.doesNotMatch(main, /Subjects|class="hs"|\/subject\/(history|society)"/);
  assert.match(h, /<header class="hd hd-noq">/); // one search field on a wide screen: the page's
  assert.match(h, /<meta name="robots" content="noindex" \/>/);
  assert.ok(!h.includes('rel="canonical"') && !h.includes('og:url'));
});
