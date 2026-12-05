import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { cards, html, manifest, MANIFEST } from '../scripts/og.mjs';

const url = (p) => new URL(`../${p}`, import.meta.url);

test('every book topic has its own link-preview image (run node scripts/og.mjs)', () => {
  const topics = JSON.parse(readFileSync(url('site/books.json'), 'utf8')).topics;
  const list = cards();
  assert.equal(list.length, topics.length);
  for (const card of list) {
    assert.ok(existsSync(url(card.path)), `${card.path} is missing`);
    const bytes = readFileSync(url(card.path));
    assert.equal(bytes[0], 0xff, `${card.path} should be a JPEG`);
    assert.ok(statSync(url(card.path)).size < 200 * 1024, `${card.path} is over 200 KB`);
  }
});

test('the cards on disk say what books.json says now (else run node scripts/og.mjs)', () => {
  assert.equal(readFileSync(url(MANIFEST), 'utf8'), manifest());
});

test('the card promises questions, so every book on a shelf has some', () => {
  const topics = JSON.parse(readFileSync(url('site/books.json'), 'utf8')).topics;
  for (const t of topics) for (const b of t.books) assert.ok(b.questions?.length, `${t.id}/${b.id} has no questions`);
});

test("a card's words come from books.json and are escaped", () => {
  const [card] = cards([{ id: 'x', label: 'A <b> & "c"', books: [{}, {}, {}] }]);
  const page = html(card);
  assert.match(page, /A &lt;b> &amp; &quot;c&quot;/);
  assert.doesNotMatch(page, /<style>g\{color/, "the mark's light-page colour is stripped");
});

test("each topic page shares its own card, and every other page asks for the same version of the site's", async () => {
  const { pages } = await import('../scripts/sitemap.mjs');
  const ids = new Set(cards().map((c) => c.id));
  for (const p of [...pages(), '/404']) {
    const file = p === '/' ? 'site/index.html' : p === '/404' ? 'site/404.html' : `site${p}/index.html`;
    const html = readFileSync(url(file), 'utf8');
    const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    assert.ok(image, `${p} has no og:image`);
    assert.equal(html.match(/<meta name="twitter:image" content="([^"]+)"/)?.[1], image, `${p}: twitter:image differs`);
    const topic = p.match(/^\/books\/([a-z-]+)$/)?.[1];
    if (topic && ids.has(topic)) {
      assert.equal(image, `https://stoareads.com/img/og/${topic}.jpg`, p);
      assert.ok(existsSync(url(`site/img/og/${topic}.jpg`)), `${p}: card missing`);
    } else if (image.includes('/img/og.png')) assert.equal(image, 'https://stoareads.com/img/og.png?v=4', p);
    else assert.ok(existsSync(url(`site${new URL(image).pathname}`)), `${p}: ${image} is missing`);
  }
});
