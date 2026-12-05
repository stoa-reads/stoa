// Technical SEO guards for the whole built site (PLAN row 10). They hold at 85 books and must still
// hold when the catalog tier adds thousands of pages: canonicals, schema.org data, sitemap limits,
// and Open Library covers used only the way its covers API asks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allBooks } from '../site/search.js';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pages } from '../scripts/sitemap.mjs';
import { coverUrl, creditFor } from '../scripts/covers.mjs';
import { OLD_ONLY } from './mode.mjs';

const ORIGIN = 'https://stoareads.com';
const site = fileURLToPath(new URL('../site', import.meta.url));

/** Every built page: [address, html], 404 page included. */
function built(dir = site, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) built(path, out);
    else if (name.endsWith('.html')) {
      const rel = relative(site, path).split('\\').join('/').replace(/(^|\/)index\.html$/, '');
      out.push([`/${rel}`.replace(/\/$/, '') || '/', readFileSync(path, 'utf8')]);
    }
  }
  return out;
}

const all = built();
const indexable = new Set(pages());
const noindex = (html) => /<meta name="robots" content="[^"]*noindex/.test(html);
const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const rows = new Map(allBooks((p) => JSON.parse(readFileSync(join(site, p), 'utf8'))).map((b) => [b.id, b]));
// Catalog works (/book/<id>, PLAN row 2) carry their first publication in data/catalog/works.jsonl.
const catalogFile = fileURLToPath(new URL('../data/catalog/works.jsonl', import.meta.url));
const firstPub = new Map();
if (existsSync(catalogFile))
  for (const line of readFileSync(catalogFile, 'utf8').split('\n')) {
    try {
      const w = JSON.parse(line);
      // An edition-level date isn't a first publication, so such a work carries no datePublished.
      if (w?.id && w.first_published) firstPub.set(w.id, w.first_published.level === 'edition' ? null : String(w.first_published.year));
    } catch {}
  }
/** The first-publication year a page's book should carry: the search index's, else the catalog's. */
const firstYear = (p) => {
  const id = p.split('/').pop();
  if (firstPub.has(id) && p.startsWith('/book/')) return firstPub.get(id);
  return rows.get(id)?.year || firstPub.get(id);
};

test('every page has at most one canonical, on stoareads.com; indexable pages point at themselves', () => {
  for (const [p, html] of all) {
    const found = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(found.length <= 1, `${p}: ${found.length} canonicals`);
    if (found[0]) assert.ok(found[0].startsWith(`${ORIGIN}/`) || found[0] === ORIGIN, `${p}: ${found[0]}`);
    if (indexable.has(p)) assert.equal(found[0], `${ORIGIN}${p}`, p);
  }
});

test('a noindex page never points its canonical at another page (that would ask to index it there)', { skip: OLD_ONLY }, () => {
  for (const [p, html] of all) {
    const c = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    if (noindex(html) && c) assert.equal(c.slice(ORIGIN.length) || '/', p, p);
  }
});

test('schema.org data parses on every page and names schema.org', () => {
  for (const [p, html] of all)
    for (const raw of ld(html)) {
      const data = JSON.parse(raw);
      assert.equal(data['@context'], 'https://schema.org', p);
      assert.ok(data['@type'], p);
      assert.doesNotMatch(raw, /<\/script/i, p);
    }
});

test('Book data: name, author and its own url; the date is the first publication, never an edition', { skip: OLD_ONLY }, () => {
  let books = 0;
  for (const [p, html] of all)
    for (const data of ld(html).map((r) => JSON.parse(r)).filter((d) => d['@type'] === 'Book')) {
      books++;
      const authors = [data.author].flat();
      assert.ok(data.name && authors.length && authors.every((a) => a?.name), p);
      assert.equal(data.url, `${ORIGIN}${p}`, p);
      if (p.startsWith('/book/') && firstPub.get(p.split('/').pop()) === null)
        assert.equal(data.datePublished, undefined, `${p}: an edition-level date is shown as datePublished`);
      if (data.datePublished) {
        assert.match(data.datePublished, /^\d{4}(-\d{2}(-\d{2})?)?$/, p);
        const year = firstYear(p);
        assert.ok(year, `${p}: no first-publication year in the search index or the catalog`);
        assert.equal(data.datePublished.slice(0, 4), year, `${p}: datePublished isn't the first-publication year`);
      }
    }
  assert.ok(books >= 50, `only ${books} pages carry Book data`);
});

test('ItemList data lists only indexable pages, in order', () => {
  for (const [p, html] of all)
    for (const data of ld(html).map((r) => JSON.parse(r)).filter((d) => d['@type'] === 'ItemList')) {
      data.itemListElement.forEach((item, i) => {
        assert.equal(item.position, i + 1, p);
        assert.ok(indexable.has(item.url.slice(ORIGIN.length)), `${p} lists ${item.url}, which isn't an indexable page`);
      });
    }
});

test('the sitemap stays a single file: under 50,000 addresses and 50 MB', () => {
  const xml = readFileSync(join(site, 'sitemap.xml'), 'utf8');
  assert.ok((xml.match(/<loc>/g) || []).length < 50000);
  assert.ok(Buffer.byteLength(xml) < 50 * 1024 * 1024);
});

test('Open Library covers: by cover id only, sized, lazy, and credited on the page', { skip: OLD_ONLY }, () => {
  for (const [p, html] of all) {
    const imgs = [...html.matchAll(/<img\b[^>]*covers\.openlibrary\.org[^>]*>/g)].map((m) => m[0]);
    if (!imgs.length) continue;
    for (const img of imgs) {
      assert.match(img, /src="https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-[SML]\.jpg\?default=false"/, `${p}: ${img}`);
      assert.match(img, /\bwidth="\d+"/, p);
      assert.match(img, /\bheight="\d+"/, p);
      assert.match(img, /\bloading="lazy"/, p);
    }
    const gb = /<img\b[^>]*books\.google\.com\/books\/content/.test(html) ? ['https://books.google.com/'] : [];
    assert.ok(html.includes(creditFor(['https://covers.openlibrary.org/', ...gb])), `${p} shows Open Library covers without the right credit`);
  }
  assert.ok(!all.some(([, html]) => /covers\.openlibrary\.org\/b\/(isbn|oclc|lccn)\//i.test(html)), 'a cover is fetched by ISBN, which is rate limited');
});

test('Google Books covers: rebuilt from a volume id only, sized, and credited on the page', () => {
  for (const [p, html] of all) {
    const imgs = [...html.matchAll(/<img\b[^>]*books\.google\.com[^>]*>/g)].map((m) => m[0]);
    if (!imgs.length) continue;
    for (const img of imgs) {
      assert.match(img, /src="https:\/\/books\.google\.com\/books\/content\?id=[A-Za-z0-9_-]{6,20}&amp;printsec=frontcover&amp;img=1&amp;zoom=[123]"/, `${p}: ${img}`);
      assert.match(img, /\bwidth="\d+"/, p);
      assert.match(img, /\bheight="\d+"/, p);
    }
    const ol = /<img\b[^>]*covers\.openlibrary\.org/.test(html) ? ['https://covers.openlibrary.org/'] : [];
    assert.ok(html.includes(creditFor(['https://books.google.com/', ...ol])), `${p} shows Google Books covers without the right credit`);
  }
});

test('coverUrl builds id URLs only', () => {
  assert.equal(coverUrl(240727), 'https://covers.openlibrary.org/b/id/240727-M.jpg?default=false');
  assert.equal(coverUrl('240727', 'S'), 'https://covers.openlibrary.org/b/id/240727-S.jpg?default=false');
  for (const bad of [0, -1, 'abc', '9780385472579x', null, undefined, 1.5]) assert.equal(coverUrl(bad), '', String(bad));
  assert.throws(() => coverUrl(1, 'XL'));
});
