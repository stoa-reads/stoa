// The fiction shelves retired by D-N1 (Stoa is nonfiction only): every old address answers with a
// permanent redirect, none is built as a page, and none is left in the sitemap or linked from a page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { pages, builtPages } from '../scripts/sitemap.mjs';
import { galleryOn } from '../scripts/gallery.mjs';
import { galleryMove, oldMove } from '../scripts/catalog-redirects.mjs';
import { rules, redirect, matcher, fill } from './redirect-rules.mjs';

export const RETIRED = ['novels', 'short', 'mysteries', 'imagined'];
/** Shelves that split into others: every old book address goes to the book's new page (D-N3). */
export const MOVED = {
  character: {
    shelf: '/books/philosophy',
    books: {
      'four-thousand-weeks': '/books/philosophy/four-thousand-weeks',
      'the-road-to-character': '/books/philosophy/the-road-to-character',
      'letters-to-a-young-poet': '/books/philosophy/letters-to-a-young-poet',
      'being-mortal': '/books/health/being-mortal',
      'when-breath-becomes-air': '/books/health/when-breath-becomes-air',
      'wind-sand-and-stars': '/books/nature/wind-sand-and-stars',
      'the-obstacle-is-the-way': '/book/the-obstacle-is-the-way',
    },
  },
};
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// The site this build makes moves each old address to its own page (scripts/catalog-redirects.mjs).
const move = galleryOn() ? galleryMove : oldMove;

test('each retired shelf and every book under it redirects permanently to a live page', () => {
  const live = new Set(builtPages());
  for (const topic of RETIRED) {
    for (const path of [`/books/${topic}`, `/books/${topic}/`, `/books/${topic}/any-old-book`]) {
      const hit = redirect(path);
      assert.ok(hit, `${path} has no redirect`);
      assert.equal(hit[1], '301', path);
      assert.ok(live.has(hit[0].split('?')[0]), `${path} redirects to ${hit[0]}, which is not a page`);
    }
  }
});

test('a split shelf sends each old book page to that book on its new shelf, and the shelf to one shelf', () => {
  const live = new Set(builtPages());
  for (const [topic, { shelf, books }] of Object.entries(MOVED)) {
    for (const [id, old] of Object.entries(books)) {
      const to = move(old);
      assert.deepEqual(redirect(`/books/${topic}/${id}`), [to, '301'], id);
      assert.ok(live.has(to), `${to} is not a page`);
    }
    // The shelf itself goes to one shelf; old book addresses are all exact rules (no splat, see below).
    assert.deepEqual(redirect(`/books/${topic}`), [move(shelf), '301'], topic);
    assert.ok(live.has(move(shelf)), `${move(shelf)} is not a page`);
  }
});

test('retired shelves are not built, not in the sitemap, and not linked from any page', () => {
  for (const topic of [...RETIRED, ...Object.keys(MOVED)]) assert.ok(!existsSync(new URL(`../site/books/${topic}`, import.meta.url)), topic);
  const list = pages();
  const sitemap = read('site/sitemap.xml');
  for (const topic of [...RETIRED, ...Object.keys(MOVED)]) {
    assert.ok(!list.some((p) => p.startsWith(`/books/${topic}`)), topic);
    assert.doesNotMatch(sitemap, new RegExp(`/books/${topic}(/|<)`), topic);
  }
  for (const p of list) {
    const html = read(`site${p === '/' ? '' : p}/index.html`);
    for (const topic of [...RETIRED, ...Object.keys(MOVED)]) assert.doesNotMatch(html, new RegExp(`href="(https://stoareads\\.com)?/books/${topic}(/|")`), `${p} links to ${topic}`);
  }
});

test('redirects never point at themselves or at another redirect (no loops, no chains)', () => {
  for (const [from, to] of rules()) {
    assert.notEqual(from, to);
    if (to.includes(':')) continue; // a placeholder target is filled per request, not a fixed address
    const next = redirect(to);
    assert.equal(next, null, `${from} -> ${to} -> ${next?.[0]}`);
  }
});

// Live on 2026-11-03, /books/character/* beat the exact /books/character/<book> rules listed above it,
// so every book went to the shelf instead of its new page. So a splat or placeholder rule may match an
// exact rule's address only when it sends it to the same place: then it doesn't matter which one wins.
test('no splat or placeholder rule would send an exact rule\'s address anywhere else (Cloudflare let the splat win live)', () => {
  const all = rules();
  const exact = all.filter(([f]) => !/[*:]/.test(f));
  for (const [from, to] of all.filter(([f]) => /[*:]/.test(f))) {
    const m = matcher(from);
    const clash = exact.filter(([f, t]) => m(f) && fill(to, m(f)) !== t).map(([f, t]) => `${f} -> ${t}, not ${fill(to, m(f))}`);
    assert.deepEqual(clash, [], `${from} would shadow these exact rules`);
  }
});

test('a slashed old address reaches the same place as the slashless one (trailing-slash placeholders)', () => {
  const all = rules().map(([f, t, s]) => `${f} ${t} ${s}`);
  assert.ok(all.includes(`/books/:shelf/:book/ ${galleryOn() ? '/book/:book' : '/books/:shelf/:book'} 301`));
  assert.ok(all.includes('/books/:shelf/ /books/:shelf 301'));
});

test('on the old site, a hand rule to a genre page with no old shelf lands on its old shelf in one hop', () => {
  assert.equal(oldMove('/subject/product-and-design'), '/books/business');
  assert.equal(oldMove('/subject/true-crime'), '/books/society');
  assert.equal(oldMove('/subject/psychology'), '/subject/psychology', 'an old subject address is left as it is');
  assert.equal(galleryMove('/subject/product-and-design'), '/subject/product-and-design');
});
