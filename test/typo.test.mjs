// Curled marks in what a reader sees (UX pass #2, Juno's micro nit on #141).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { curl, curlHtml } from '../site/typo.js';
import { OLD_ONLY } from './mode.mjs';

test('apostrophes and quotes curl the way a reader expects', () => {
  assert.equal(curl("America's Bank"), 'America’s Bank');
  assert.equal(curl("Saints' Lives"), 'Saints’ Lives');
  assert.equal(curl("The '90s"), 'The ’90s');
  assert.equal(curl("Rising '44"), 'Rising ’44'); // a year cut to two digits (Theo, W3a)
  assert.equal(curl("'Tis the Season"), '’Tis the Season');
  assert.equal(curl("Rock 'n' Roll"), 'Rock ’n’ Roll');
  assert.equal(curl('The "Simpsons" Forever'), 'The “Simpsons” Forever');
  assert.equal(curl('Already ’curled’'), 'Already ’curled’');
});

test('built HTML curls text only, never tags, attributes, scripts or styles', () => {
  const html = '<p><em>Tatian</em>&#39;s &quot;Diatessaron&quot;</p><a href="/x?q=it\'s" title="it&#39;s">it&#39;s</a><script type="application/ld+json">{"name":"America\'s"}</script>';
  assert.equal(curlHtml(html), '<p><em>Tatian</em>’s “Diatessaron”</p><a href="/x?q=it\'s" title="it&#39;s">it’s</a><script type="application/ld+json">{"name":"America\'s"}</script>');
});

test('text marked data-verbatim keeps its marks exactly', () => {
  const raw = `<p class="book-why" data-verbatim>Smith's study of "the market" and its limits.</p>`;
  assert.equal(curlHtml(raw), raw, 'a raw apostrophe and quotes survive byte for byte');
  assert.equal(curlHtml('<p data-verbatim>a<pre>x</pre>it\'s</p><p>it\'s</p>'), '<p data-verbatim>a<pre>x</pre>it\'s</p><p>it’s</p>', 'only the exact closing tag ends it');
  assert.equal(curlHtml('<p data-verbatim>It&#39;s "as written".</p><p>it&#39;s</p>'), '<p data-verbatim>It&#39;s "as written".</p><p>it’s</p>');
});

test('a catalog subtitle with an apostrophe is curled on its page', { skip: OLD_ONLY }, () => {
  const page = readFileSync(new URL('../site/book/achilles-trap-coll/index.html', import.meta.url), 'utf8');
  assert.match(page, /class="book-sub">[^<]*America’s/);
});

test('search and Keep rows curl the titles they draw', () => {
  for (const f of ['search.js', 'keep.js', 'kept-shared.js']) {
    const src = readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8');
    assert.match(src, /import \{ curl \} from '\.\/typo\.js'/, f);
    assert.match(src, /textContent = curl\(text\)/, f);
  }
});

test('hand-written pages are curled too: every tracked page is already what curlHtml would make it (UX row 4)', async () => {
  // The built pages are git-ignored here (npm run books makes them at deploy), so read what is on disk.
  const { readdirSync } = await import('node:fs');
  const root = new URL('..', import.meta.url);
  const pages = readdirSync(new URL('site', root), { recursive: true })
    .map((f) => `site/${f}`)
    .filter((f) => f.endsWith('.html') && !f.startsWith('site/rec/'));
  assert.ok(pages.length > 100);
  const { existsSync } = await import('node:fs'); // a flag-off pass deletes the Gallery's tracked pages
  const straight = pages.filter((f) => {
    if (!existsSync(new URL(`../${f}`, import.meta.url))) return false;
    const html = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    return curlHtml(html) !== html;
  });
  assert.deepEqual(straight, []);
});
