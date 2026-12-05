// Gallery Search and browse (/browse, WS-19 PR 4) and pick-covers.tsv (Theo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from '../scripts/books.mjs';
import { parsePickCovers, withPickCovers } from '../scripts/catalog.mjs';
import { coverToken } from '../scripts/index.mjs';
import { coverSrc } from '../site/search.js';
import { trustAt } from '../site/search-core.js';
import { SUBJECTS_V2 } from '../scripts/gallery-subject.mjs';

// The Gallery's /browse (the Reading Room off); the Reading Room's is tested at the end of this file.
// Three whole builds held at once ran past Node's default heap on CI (OOM, #558), so each keeps only the files this
// file reads, and the next build starts after the last one's pages are let go.
const keep = (built, re) => ({ files: Object.fromEntries(Object.entries(built.files).filter(([f]) => re.test(f))) });
const on = keep(build(undefined, undefined, undefined, { gallery: true, readingRoom: false }), /^site\/(browse\/index\.html|404\.html|subject\/[^/]+\/index\.html|subject\/[^/]+\/[^/]+\/index\.html|subject\/history\/)/);
const rr = build(undefined, undefined, undefined, { gallery: true, readingRoom: true }).files['site/browse/index.html'];
const off = keep(build(undefined, undefined, undefined, { gallery: false }), /^site\/(browse\/index\.html|404\.html)$/);
const page = on.files['site/browse/index.html'];

test('/browse is built only with the flag on, noindex, wired to search.js in Gallery mode', () => {
  assert.equal(off.files['site/browse/index.html'], undefined);
  assert.ok(page.includes('/css/gallery.css') && !page.includes('core.css'));
  assert.match(page, /<meta name="robots" content="noindex" \/>/);
  assert.match(page, /<script type="module" src="\/search.js"><\/script>/);
  assert.match(page, /data-search data-gallery data-subjects="\{&quot;biography&quot;:&quot;biography-and-memoir&quot;/);
  // The hero form is the first form inside <main>, a plain GET to /browse with the live count.
  const main = page.slice(page.indexOf('<main'));
  assert.match(main, /^[\s\S]*?<form class="hs" action="\/browse" method="get"[\s\S]*?placeholder="Search books"/); // no total count
  for (const c of ['find-status', 'find-list', 'find-none', 'find-browse']) assert.ok(main.includes(c), c);
});

test('the header search goes to /browse, and no menu is marked current on /browse', () => {
  assert.match(page, /<form class="hd-search" role="search" action="\/browse"/);
  assert.ok(!page.slice(0, page.indexOf('<main')).includes('aria-current'));
});

test('Browse by subject lists the 12 with the same counts as their subject pages', () => {
  for (const s of SUBJECTS_V2) {
    const sp = on.files[`site/subject/${s.id}/index.html`];
    if (!sp) continue;
    const n = sp.match(/<p class="count(?:-l)?"[^>]*>([\d,]+) books?/)[1];
    assert.ok(page.includes(`<a href="/subject/${s.id}">${s.label.replace('&', '&amp;')}<span>${n} book`), s.id);
  }
});

test('pick-covers.tsv: only Open Library ids from exact ISBN-13 rows; a catalog cover always wins', () => {
  const tsv = 'pick_id\tisbn13\tisbn_source\tcover_source\tcover_id\nspqr\t9781631492228\topenlibrary\topenlibrary\t8231856\nbad\t123\tx\topenlibrary\t5\ngb\t9780000000002\tx\tgooglebooks\t7\nneg\t9780000000002\tx\topenlibrary\t-3\n';
  assert.deepEqual(parsePickCovers(tsv), { spqr: { source: 'openlibrary', id: 8231856 } });
  assert.deepEqual(parsePickCovers('nope\n1\t2'), {});
  assert.deepEqual(parsePickCovers(''), {});
  const merged = withPickCovers({ a: { buy: 1, cover: { source: 'openlibrary', id: 1 } }, b: { buy: 2 } }, { a: { source: 'openlibrary', id: 9 }, b: { source: 'openlibrary', id: 8 }, c: { source: 'openlibrary', id: 7 } });
  assert.equal(merged.a.cover.id, 9); // a checked pick-covers row wins over the ingest's choice
  assert.equal(merged.a.buy, 1);
  assert.deepEqual(merged.b, { buy: 2, cover: { source: 'openlibrary', id: 8 } });
  assert.deepEqual(merged.c, { cover: { source: 'openlibrary', id: 7 } });
});

test('search rows carry an Open Library cover id and nothing else as a cover', () => {
  assert.equal(coverToken({ source: 'openlibrary', id: 240727 }), '240727');
  assert.equal(coverToken({ source: 'openlibrary', id: -1 }), '');
  assert.equal(coverToken({ source: 'googlebooks', url: 'https://books.google.com/books/content?id=x' }), '');
  assert.equal(coverSrc('240727'), 'https://covers.openlibrary.org/b/id/240727-M.jpg?default=false');
  for (const bad of ['', '0', 'https://evil.example/x.jpg', '12"><script>']) assert.equal(coverSrc(bad), '', bad);
});

test('a partly matched query offers a broader search: drop the dates and qualifiers, else the last word', async () => {
  const { broaderQuery } = await import('../site/search.js');
  assert.equal(broaderQuery('the cold war, published since 2000'), 'cold war');
  assert.equal(broaderQuery('roman empire'), 'roman');
  assert.equal(broaderQuery('history'), '');
  assert.equal(broaderQuery('best books 2020'), '');
  // A frame is not a topic (Vera, #257): no "Search “art”" for "the art of war".
  assert.equal(broaderQuery('the art of war'), '');
  assert.equal(broaderQuery('the science of happiness'), '');
  assert.equal(broaderQuery('art history'), 'art');
  const { nearShelves, makeIndex, allBooks } = await import('../site/search.js');
  const read = (p) => JSON.parse(fs.readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'));
  const books = allBooks(read);
  const ix = makeIndex(books);
  for (const [q, w] of [['the art of war', 'war'], ['the science of happiness', 'happiness']]) assert.deepEqual(nearShelves(books, q, 3, ix), nearShelves(books, w, 3, ix), q);
});

test('/browse?q= holds its layout until the first results draw (no layout shift)', async () => {
  // browse-q.js runs before the first paint (a classic script, not a module) and only with a query.
  assert.match(page, /<script src="\/browse-q.js"><\/script>\s*<script type="module" src="\/search.js">/);
  const fs = await import('node:fs');
  const pre = fs.readFileSync(new URL('../site/browse-q.js', import.meta.url), 'utf8');
  assert.match(pre, /classList\.add\('q-wait'\)/);
  // An empty toolbar slot sits before the status line, so the toolbar fills it instead of pushing the line down.
  assert.match(page, /<div class="find-tools"><\/div>\s*<p class="find-status"/);
  const css = fs.readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  assert.match(css, /\.q-wait \.brw \.find-tools:empty \{\s*display: block;\s*min-height: 44px;/);
  assert.match(css, /\.q-wait \.brw \.find-browse \{\s*display: none;/);
  const js = fs.readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  assert.match(js, /classList\.remove\('q-wait'(, 'd-wait')?\)/);
  // /discover holds its section and keeps Browse by subject out until the list is in (WS-63 N1b-1).
  assert.match(pre, /classList\.add\('d-wait'\)/);
  assert.match(js, /setTimeout\(settle, 3000\)/); // never hidden for long if the index is slow or fails
  assert.doesNotMatch(css, /\.sec\.brw:has\(/); // no 100svh hold once results are drawn (Juno, #201)
});

test('phone Subject LCP is text (Juno, after Vera on #201): a lazy opener strip, and a genre’s picks are rows, so no hidden tile is preloaded', async () => {
  const fs = await import('node:fs');
  const history = on.files['site/subject/history/index.html'];
  const strip = history.match(/<div class="strip"[\s\S]*?<\/div>/)[0];
  assert.ok(!/fetchpriority/.test(strip) && (strip.match(/loading="lazy"/g) || []).length === (strip.match(/<img/g) || []).length, 'the strip never loads on a phone');
  assert.equal((history.match(/fetchpriority="high"/g) || []).length, 2, 'the spot cover, once in <img> and once in its preload');
  assert.match(history, /<link rel="preload" as="image" href="[^"]+" fetchpriority="high" media="\(min-width: 900px\)" \/>/, 'a phone never preloads the spot cover');
  // Juno (Nov 14, Rhea's speed data): the preload stays wide-only, but the spot cover's own <img> is high priority and
  // eager at every width, so a phone asks for it first without an extra request.
  const spotImg = history.match(/<div class="spot">[\s\S]*?(<img [^>]*>)/)[1];
  assert.match(spotImg, /fetchpriority="high"/);
  assert.doesNotMatch(spotImg, /loading="lazy"/);
  // Genres v2: a page with 12 or more picks has its spot; under 12 it has none (Juno, SPEC-GENRES-SWITCH §3.1). Stoa's
  // picks draw as rows at every width (UX-08, Juno), so the hidden tile grid preloads nothing: the LCP is text.
  // Startups passed 12 picks with the DEPTH-v5 promotions (Nov 22), and Personal growth with shelf v8 (Theo, Nov 23),
  // so the few-books example is the first sub-genre page under 12 picks. Shelf v9 (Theo, Nov 23) took every History
  // sub-genre past 12, so the build keeps every genre's sub-genre pages, not only History's.
  const fewPath = Object.keys(on.files).sort().find((f) => /^site\/subject\/[^/]+\/[^/]+\/index\.html$/.test(f) && !/\/(f|page)\//.test(f) && !on.files[f].includes('class="spot"'));
  assert.ok(fewPath, 'a few-books subject page exists');
  const few = on.files[fewPath];
  // Page size (Juno, Nov 15): a list-view page ships no hidden grid; a few-books page has no Grid at all.
  assert.doesNotMatch(few, /<ul class="grid"/, 'no hidden grid on a few-books page');
  assert.match(history, /<ul class="grid" role="list" data-from-rows><\/ul><script type="application\/json" class="grid-tiles">/, 'Grid is built from the rows when picked');
  const pre = few.slice(0, few.indexOf('</head>')).match(/<link rel="preload" as="image"[^>]*>/g) || [];
  assert.equal(pre.length, 0);
  assert.match(few, /<div class="lst bare" id="list" data-view="list">/);
  assert.match(history, /id="list" data-view="list">/, 'every genre listing opens in List at every width, spot or not (UX-08, Juno)');
  const p2 = Object.keys(on.files).find((f) => /^site\/subject\/history\/page\/2\//.test(f));
  if (p2) assert.match(on.files[p2], /id="list" data-view="list">/, 'every page of a listing (Juno on #226)');
  // Refined pages too: the view never flips between pages of one subject on a phone (Juno on #228).
  const refined = Object.keys(on.files).find((f) => /^site\/subject\/history\/f\/[^/]+\/index\.html$/.test(f));
  assert.match(on.files[refined], /id="list" data-view="list">/, refined);
  const css = fs.readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8');
  const phone = css.slice(css.indexOf('Subject on a phone'));
  assert.match(phone, /\.opener \.strip \{\s*display: none;/);
  assert.match(phone, /\.spot > \.cov \{\s*order: 1;\s*width: 96px;/);
  assert.match(phone, /\.lst\[data-view='auto'\] \.grid \{\s*display: none;/);
  assert.match(phone, /\.lst\[data-view='auto'\] \.rows \{\s*display: block;/);
});

test('a subject page never skips from h1 to the tile h3s: a hidden h2 names the list (Vera on #206)', () => {
  for (const id of ['society', 'history']) {
    const html = on.files[`site/subject/${id}/index.html`];
    const main = html.slice(html.indexOf('<main'));
    const firstTile = main.indexOf('<li class="tile">');
    // A subject page's hidden h2, or a genre page's "Stoa’s picks" (SPEC-GENRES-SWITCH §3.1).
    assert.ok(/<h2 class="(vh|part-h)">/.test(main.slice(0, firstTile)), id);
  }
});

test('the Gallery 404: one line, the hero search, the 11 live subjects (Nature and Design retired, G3); noindex, no canonical (Juno on #226)', () => {
  const html = on.files['site/404.html'];
  assert.ok(html.includes('href="/css/gallery.css"') && !html.includes('core.css'));
  assert.match(html, /<h1 id="title">This page has moved or doesn’t exist\.<\/h1>/);
  assert.match(html, /<form class="hs" action="\/browse" method="get" role="search">/);
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  assert.equal((main.match(/<li><a href="\/subject\/[a-z-]+">/g) || []).length, 11);
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  assert.ok(!html.includes('rel="canonical"') && !html.includes('og:url'));
  assert.equal(off.files['site/404.html'], fs.readFileSync(new URL('../pages/404.html', import.meta.url), 'utf8'), 'flag off: the old page, as written');
});

test('Reading Room /browse (SPEC-RR-SEARCH.md): the home page look, its own field, a title line, no band or tiles', () => {
  assert.ok(rr.includes('/css/reading-room.css') && !rr.includes('gallery.css'));
  assert.match(rr, /<header class="hd hd-noq">/, 'the header field steps aside: the page has its own');
  assert.match(rr, /<meta name="robots" content="noindex" \/>/);
  assert.match(rr, /<script src="\/browse-q.js"><\/script>\s*<script type="module" src="\/search.js"><\/script>/);
  const main = rr.slice(rr.indexOf('<main'), rr.indexOf('</main>'));
  assert.match(main, /data-search data-gallery data-rr /);
  assert.match(main, /<form class="big-q sf" role="search" action="\/browse" method="get">/);
  assert.match(main, /<h1 id="rs-t">All books<\/h1><p class="rs-n find-status" role="status" aria-live="polite"><\/p>/); // no total count
  for (const c of ['find-tools', 'find-list', 'find-none', 'find-amazon', 'find-browse']) assert.ok(main.includes(c), c);
  for (const gone of ['class="band"', 'class="subj', 'Browse by subject']) assert.ok(!main.includes(gone), gone);
  // The topics row waits for "We don't list"; without JavaScript it shows.
  assert.match(main, /<div class="rs-topics find-browse" hidden><p>Or browse a genre<\/p><ul class="topics">/);
  assert.match(main, /<noscript>[\s\S]*<ul class="topics">[\s\S]*<\/noscript>/);
  assert.equal((main.match(/<li><a href="\/subject\//g) || []).length, 40, 'the 20 genres, in the row and in noscript');
});

test('Reading Room search rows: one trust line (cited, else the length, never Editorial pick), never "Not yet ranked"', async () => {
  const { trustFor } = await import('../site/search.js');
  assert.deepEqual(trustFor({ trustText: 'Won the Pulitzer Prize for History, 2005', pick: 1 }), { text: 'Won the Pulitzer Prize for History, 2005', ev: true });
  assert.deepEqual(trustFor({ pick: 1, pages: 300 }), { text: 'Medium, 300 pages', ev: false }, 'no Editorial pick (SPEC-SHELL §3)');
  assert.deepEqual(trustFor({ pick: 0, pages: 293 }), { text: 'Medium, 293 pages', ev: false });
  assert.equal(trustFor({ pick: 0, pages: 0 }), null);
  const js = fs.readFileSync(new URL('../site/search.js', import.meta.url), 'utf8');
  const room = js.slice(js.indexOf('export function roomRow'), js.indexOf('/** One result row (spec §2)'));
  assert.ok(!room.includes('Not yet ranked') && !room.includes('standing'));
  const core = JSON.parse(fs.readFileSync(new URL('../site/search-index.json', import.meta.url), 'utf8'));
  const lines = Array.from({ length: core.count }, (_, i) => trustAt(core, i)).filter(Boolean); // deduplicated core (#694)
  assert.ok(lines.length > 4000, `${lines.length} trust lines`);
  for (const t of lines) assert.match(t, /^(Won|Finalist for|Shortlisted for|Longlisted for) the .+, \d{4}$|^Recommended by /, t);
  assert.equal(core.len.length, core.count);
  const az = JSON.parse(fs.readFileSync(new URL('../site/search/az.json', import.meta.url), 'utf8')).az;
  assert.deepEqual([...az].sort((a, b) => a - b), [...Array(core.count).keys()], 'A to Z holds every row once');
});
