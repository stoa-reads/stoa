// Gallery About pages (WS-19, DESIGN-C §4.7), and no clubs on .com (WS-23).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/books.mjs';

const on = build(undefined, undefined, undefined, { gallery: true });
const off = build(undefined, undefined, undefined, { gallery: false });
const main = (p) => p.slice(p.indexOf('<main'), p.indexOf('</main>'));

test('About is built only with the flag on; without it Privacy and Terms are pages/ byte for byte', () => {
  for (const p of ['site/about/index.html', 'site/about/ranking/index.html']) {
    assert.ok(on.files[p], p);
    assert.equal(off.files[p], undefined, p);
  }
  for (const p of ['privacy', 'terms']) assert.equal(off.files[`site/${p}/index.html`], readFileSync(new URL(`../pages/${p}.html`, import.meta.url), 'utf8'));
});

test('clubs left .com (WS-23): no Clubs page, no club block on any Book page', () => {
  assert.equal(on.files['site/clubs/index.html'], undefined);
  const books = Object.entries(on.files).filter(([p]) => /^site\/book\/[^/]+\/index\.html$/.test(p));
  assert.ok(books.length > 100);
  for (const [p, html] of books) assert.ok(!/id="club"|For your club|Read it with a club|href="\/read\//.test(html), p);
});

test('How we rank keeps its anchors, and book pages never say Not yet ranked', () => {
  const m = main(on.files['site/about/ranking/index.html']);
  for (const id of ['evidence', 'never-counts', 'ranked-on', 'no-evidence', 'moving-up']) assert.ok(m.includes(`id="${id}"`), id);
  // Book pages have no ranking slot any more (SPEC-SHELL §3): no "Not yet ranked" anywhere on them.
  assert.ok(!Object.entries(on.files).some(([p, h]) => p.startsWith('site/book/') && /Not yet ranked|class="rank"/.test(h)));
});

test('Privacy and Terms keep their words in the Gallery look', () => {
  for (const p of ['privacy', 'terms']) {
    const live = readFileSync(new URL(`../pages/${p}.html`, import.meta.url), 'utf8');
    const body = live.match(/<article class="prose">([\s\S]*?)<\/article>/)[1];
    const g = on.files[`site/${p}/index.html`];
    assert.ok(g.includes('/css/gallery.css'));
    assert.ok(g.includes(body), p);
  }
});

test('the menus and footer link to About, and nowhere to clubs (WS-23)', () => {
  for (const p of ['site/about/index.html', 'site/index.html', 'site/404.html', 'site/book/grant/index.html', 'site/subject/history/index.html']) {
    const h = on.files[p];
    // The footer is About, Privacy, Terms, Contact (SPEC-SHELL §4); How we rank is linked from About and from each book's Why it's here.
    for (const href of ['/about', '/privacy', '/terms']) assert.ok(h.includes(`href="${href}"`), `${p} ${href}`);
    // /start is the reading-list sign-up since #238, so "Create free account" may link it (WS-25, Juno).
    // The one exception: Clubs, signed in and in the one-site mode only, where club pages are here,
    // and the bottom bar's Clubs place, the same two links.
    const one = /<span class="hd-dm hd-cm" data-signed-in-only><a href="\/clubs">Clubs<\/a><button class="hd-dm-b" type="button" aria-expanded="false" aria-controls="cm" aria-label="Your clubs" data-one-only>[\s\S]*?<\/button><div class="dm cm" id="cm" hidden><\/div><\/span>|<div class="pm-cl" data-signed-in-only><a class="pm-a" href="\/clubs">Clubs<\/a><button class="pm-cb" type="button" aria-expanded="false" aria-controls="pmc" aria-label="Your clubs" data-one-only><\/button><\/div><div class="pm-cm cm" id="pmc" hidden><\/div>|<a (?:class="pm-a" )?href="\/explore" data-signed-out-only>Clubs<\/a>|<a class="nb-a" href="\/(?:clubs|explore)" data-signed-(?:in|out)-only>(?:(?!<\/a>)[\s\S])*?<span>Clubs<\/span><\/a>/g;
    assert.ok(!/href="\/clubs["#?]|>Clubs<|Start a club|club/i.test(h.replace(/<main[\s\S]*<\/main>/, '').replace(one, '')), `${p}: header and footer`);
  }
  assert.ok(!/club/i.test(main(on.files['site/about/index.html'])));
  assert.ok(main(on.files['site/about/index.html']).includes('href="/about/ranking"'));
});

test('a shelved pick is listed on its genre\'s page (The Box, Economics and finance in Genres v2)', () => {
  const econ = on.files['site/subject/economics/index.html'];
  assert.ok(econ, 'Economics and finance has a page');
  const all = Object.entries(on.files).filter(([p]) => p === 'site/subject/economics/index.html' || p.startsWith('site/subject/economics/page/')).map(([, h]) => h).join('');
  assert.ok(all.includes('href="/book/the-box"'), 'The Box is on the Economics and finance shelf');
});

test('typeset-ok: a ranked book with no checkable jacket is shelved with the typeset tile in its home tone (Juno)', () => {
  const biz = Object.entries(on.files).filter(([p]) => p === 'site/subject/economics/index.html' || p.startsWith('site/subject/economics/page/')).map(([, h]) => h).join('');
  // Genre pages ship rows only; Grid is built from these rows in the browser (page size, Juno Nov 15).
  const card = biz.match(/<li class="row(?: row-rk)?">(?:(?!<\/li>).)*?href="\/book\/capitalism-in-america-greenspan"(?:(?!<\/li>).)*<\/li>/s)?.[0];
  assert.ok(card, 'Capitalism in America is on the Economics and finance shelf');
  assert.match(card, /cv-box cvt-economics/, 'typeset tile in its home-subject tone');
  assert.doesNotMatch(card, /<img/, 'no image');
  assert.doesNotMatch(card, /no cover/i, 'no badge or "no cover" text');
});
