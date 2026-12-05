// L2-03: /guide, "How to run a book club".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { OLD_ONLY } from './mode.mjs';
import { build, parseBooks, siteTopics, bookLength, shortBooks } from '../scripts/books.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const page = OLD_ONLY ? '' : read('site/guide/index.html'); // the Gallery has no /guide (it 301s to a collection)
const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'));

test('the guide has its own title, description and canonical', { skip: OLD_ONLY }, () => {
  assert.match(page, /<title>How to run a book club \| Stoa<\/title>/);
  assert.match(page, /<meta name="description" content="Five steps, from the first invite to the tenth meeting." \/>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/stoareads.com\/guide" \/>/);
  assert.equal((page.match(/<h1/g) || []).length, 1);
  assert.match(read('site/sitemap.xml'), /<loc>https:\/\/stoareads.com\/guide<\/loc>/);
});

test('five steps, each with a strip link, an h2 and one answer', { skip: OLD_ONLY }, () => {
  const ids = ['gather', 'choose', 'meet', 'talk', 'keep-going'];
  for (const id of ids) {
    assert.match(main, new RegExp(`<li><a href="#${id}">`), `${id} in the strip`);
    const at = main.indexOf(`<section class="guide-step" id="${id}"`);
    assert.ok(at > 0, `${id} section`);
    const section = main.slice(at, main.indexOf('</section>', at));
    assert.match(section, /<h2 id="[a-z-]+-title">/);
    assert.equal((section.match(/class="guide-answer"/g) || []).length, 1, `${id} has one answer`);
    assert.ok((section.match(/class="guide-figure"/g) || []).length <= 1, `${id} has at most one figure`);
    assert.equal((section.match(/class="guide-stoa"/g) || []).length, 1, `${id} says once where Stoa helps`);
  }
  assert.match(main, /<nav class="guide-steps" aria-label="Steps">/);
});

test('every figure and research line links to its source', { skip: OLD_ONLY }, () => {
  for (const fig of main.match(/<p class="guide-(figure|source)">.*?<\/p>/g)) {
    assert.match(fig, /href="https:\/\/www\.bookbrowse\.com\//, fig);
  }
});

test('the question set: an anchor, 6 to 8 open questions, and a Copy button hidden without scripts', { skip: OLD_ONLY }, () => {
  const box = main.slice(main.indexOf('id="questions"'), main.indexOf('</div>', main.indexOf('id="questions"')));
  const qs = [...box.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
  assert.ok(qs.length >= 6 && qs.length <= 8);
  for (const q of qs) assert.ok(q.endsWith('?') && q.length <= 140, q);
  assert.match(box, /<p class="guide-copy" hidden><button class="button secondary" type="button" data-copy-questions>/);
  // Book pages point here from their own questions.
  assert.match(read('site/books/history/spqr/index.html'), /href="\/guide#questions"/);
});

test('the short books row is built from sourced lengths and links to book pages', { skip: OLD_ONLY }, () => {
  const topics = build().topics;
  const short = shortBooks(topics);
  assert.ok(short.length >= 3);
  for (const { t, b, pages } of short) {
    assert.ok(pages < 300 && bookLength(b.notes).pages === pages);
    assert.ok(main.includes(`href="/books/${t.id}/${b.id}"`), b.id);
    assert.ok(existsSync(new URL(`../site/books/${t.id}/${b.id}/index.html`, import.meta.url)));
  }
  assert.equal(build().files['site/guide/index.html'], page, 'run node scripts/books.mjs');
});

test('one filled button, no Clubs in any header, and the home card still links the guide', { skip: OLD_ONLY }, () => {
  assert.equal((main.match(/class="button( large)?"/g) || []).length, 1);
  assert.doesNotMatch(page, />Clubs<\/a>/, 'no Clubs in the header since #270');
  const pages = ['site/index.html', 'site/404.html', ...readdirSync(new URL('../site', import.meta.url), { withFileTypes: true })
    // /start is the reading-list sign-up and links no club page (WS-23); /session only finishes a sign-in (WS-25).
    .filter((d) => d.isDirectory() && !['start', 'session'].includes(d.name) && existsSync(new URL(`../site/${d.name}/index.html`, import.meta.url)))
    .map((d) => `site/${d.name}/index.html`)];
  for (const p of pages) {
    const html = read(p);
    // Clubs left the .com header and menus with the one sign-in (#270, WS-26: clubs live on stoareads.app); the
    // guide is still served and the home card links it.
    assert.doesNotMatch(html, /<nav class="site-nav" aria-label="Main">[^\n]*href="\/guide"/, `${p} header`);
  }
});
