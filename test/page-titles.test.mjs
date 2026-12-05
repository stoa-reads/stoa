// UX-11 (Juno): one page-title pattern, "<Page>, StoaReads", with the home page's tagline the one exception.
// og:title and twitter:title follow <title>. A sample from each page type, from the built site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { brandTitle, HOME_TITLE } from '../scripts/page-title.mjs';
import { GALLERY_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');
const titleOf = (html) => /<title>([^<]*)<\/title>/.exec(html)?.[1];

test('brandTitle: one pattern, old endings swapped, the brand never twice', () => {
  assert.equal(brandTitle('Stoa: nonfiction worth your time'), HOME_TITLE);
  assert.equal(brandTitle('Stoa: where great minds meet'), HOME_TITLE);
  assert.equal(HOME_TITLE, 'StoaReads: Where great minds meet');
  assert.equal(brandTitle('StoaReads · Where great minds meet'), HOME_TITLE); // the old middle-dot title (R3-101)
  assert.equal(brandTitle('Long reads: nonfiction on Stoa'), 'Long reads, StoaReads');
  assert.equal(brandTitle('Baillie Gifford Prize for Non-Fiction: books on Stoa'), 'Baillie Gifford Prize for Non-Fiction, StoaReads');
  assert.equal(brandTitle('Privacy policy, Stoa'), 'Privacy policy, StoaReads');
  assert.equal(brandTitle('Search | Stoa'), 'Search, StoaReads');
  assert.equal(brandTitle('About Stoa'), 'About, StoaReads');
  assert.equal(brandTitle('Page not found, StoaReads'), 'Page not found, StoaReads');
  assert.equal(brandTitle('Sign in to StoaReads'), 'Sign in to StoaReads');
  assert.equal(brandTitle('The Stoa Society'), 'The Stoa Society, StoaReads');
  assert.equal(brandTitle('Meditations by Marcus Aurelius'), 'Meditations by Marcus Aurelius, StoaReads');
});

test('every built page follows it, with og:title and twitter:title in step', { skip: GALLERY_ONLY }, () => {
  const sample = {
    'index.html': HOME_TITLE,
    'discover/index.html': 'Discover nonfiction books, StoaReads',
    'about/index.html': 'About, StoaReads',
    'society/index.html': 'The Stoa Society, StoaReads',
    'list/ken-norton/index.html': 'Books recommended by Ken Norton, StoaReads',
    'prize/baillie-gifford-prize-for-non-fiction/index.html': 'Baillie Gifford Prize for Non-Fiction, StoaReads',
    '404.html': 'Page not found, StoaReads',
    'sign-in/index.html': 'Sign in to StoaReads',
  };
  for (const [p, want] of Object.entries(sample)) {
    if (!existsSync(new URL(`../site/${p}`, import.meta.url))) continue;
    const html = read(p);
    assert.equal(titleOf(html), want, p);
    for (const m of html.matchAll(/<meta (?:property="og:title"|name="twitter:title") content="([^"]*)"/g)) assert.equal(m[1], want, `${p} ${m[0]}`);
  }
  const book = read('book/101-essays-that-will-change-the-way-you-wiest/index.html');
  assert.match(titleOf(book), / by .+, StoaReads$/);
  assert.match(read('search.js'), /document\.title = q \? `Search: \$\{q\}, StoaReads`/);
});

test('a book page title names the year only when two works share a title and author (Juno)', async () => {
  const { sharesName } = await import('../scripts/books.mjs');
  const a = { id: 'a', title: 'Essays', authors: [{ name: 'X' }] };
  const b = { id: 'b', title: 'essays', authors: [{ name: 'X' }] };
  const c = { id: 'c', title: 'Letters', authors: [{ name: 'X' }] };
  const byAuthor = new Map([['X', [a, b, c]]]);
  assert.equal(sharesName(a, byAuthor), true);
  assert.equal(sharesName(c, byAuthor), false);
});
