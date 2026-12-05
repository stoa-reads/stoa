// The bottom bar: one bar of five places on every stoareads.com page under 900 px, the site's and the
// app's alike, drawn with the shared header (shared/discover/site-header.mjs tabBar, styled in site-header.css).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteHeader, tabBar } from '../shared/discover/site-header.mjs';
import { galleryOn } from '../scripts/gallery.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const labels = (html) => [...html.matchAll(/<a class="nb-a" href="([^"]*)"([^>]*)>[\s\S]*?<span>([^<]+)<\/span><\/a>/g)].map((m) => [m[1], m[3], m[2]]);

test('five places in a fixed order; signed out the last is Sign in, signed in it is My Shelf', () => {
  const bar = tabBar();
  const all = labels(bar);
  const out = all.filter(([, , attrs]) => !attrs.includes('data-signed-in-only')).map(([h, l]) => `${l} ${h}`);
  const inn = all.filter(([, , attrs]) => !attrs.includes('data-signed-out-only')).map(([h, l]) => `${l} ${h}`);
  assert.deepEqual(out, ['Home /', 'Discover /discover', 'Browse /browse', 'Clubs /explore', 'Sign in /api/session/start?to=%2F']);
  assert.deepEqual(inn, ['Home /', 'Discover /discover', 'Browse /browse', 'Clubs /clubs', 'My Shelf /me/shelf']);
  // Without sign-in on the build: one state, the plain sign-in page.
  assert.deepEqual(labels(tabBar({ signin: false, app: '' })).map(([h, l]) => `${l} ${h}`), ['Home /', 'Discover /discover', 'Browse /browse', 'Clubs /explore', 'Sign in /login']);
});

test('the current place is marked once, and Discover marks for everything under it', () => {
  for (const [tab, label] of [['home', 'Home'], ['discover', 'Discover'], ['browse', 'Browse'], ['shelf', 'My Shelf']]) {
    const marked = labels(tabBar({ tab })).filter(([, , a]) => a.includes('aria-current="page"')).map(([, l]) => l);
    assert.deepEqual(marked, [label], tab);
  }
  assert.equal(labels(tabBar({ tab: 'clubs' })).filter(([, , a]) => a.includes('aria-current')).length, 2); // one per state
  assert.doesNotMatch(tabBar(), /aria-current/);
  for (const current of ['under', 'list']) assert.match(siteHeader({ current }), /href="\/discover" aria-current="page"><svg[^>]*><path/);
  assert.match(siteHeader({ current: 'browse' }), /href="\/browse" aria-current="page"><svg[^>]*><path/);
  assert.match(siteHeader({ current: 'mybooks' }), /href="\/me\/shelf" data-signed-in-only aria-current="page"><svg/);
});

test('the header carries the bar, except on the ways in (sign in, sign-up, an invite)', () => {
  assert.equal((siteHeader().match(/<nav class="nb" aria-label="Places">/g) || []).length, 1);
  for (const page of ['login', 'start', 'join']) assert.doesNotMatch(siteHeader({ page }), /class="nb"/, page);
  assert.doesNotMatch(read('site/start/index.html'), /class="nb"/);
  assert.doesNotMatch(read('site/sign-in/index.html'), /class="nb"/);
  // Built pages: home marks Home, /discover Discover, /browse Browse, a book page Discover. With the gallery off (CI's
  // gallery-off build) these pages aren't built (/ is the old home page, with no bar), so there is nothing to check.
  if (galleryOn()) for (const [p, label] of [['site/index.html', 'Home'], ['site/discover/index.html', 'Discover'], ['site/browse/index.html', 'Browse'], ['site/book/1873-ahamed/index.html', 'Discover']]) {
    const nav = read(p).match(/<nav class="nb"[\s\S]*?<\/nav>/)?.[0] || '';
    assert.deepEqual(labels(nav).filter(([, , a]) => a.includes('aria-current')).map(([, l]) => l), [label], p);
  }
});

test('styles: phones and tablets only, opaque, room kept below the page, no pill and no motion', () => {
  const css = read('shared/discover/site-header.css');
  assert.match(css, /^\.nb\{display:none\}$/m);
  // The bar's own rules, up to the page-change rules after them (R3-110), which hold the bar still.
  const phone = css.slice(css.indexOf('.nb{display:none}'), css.indexOf('/* Smooth page changes'));
  assert.match(phone, /@media \(max-width:899px\)\{/);
  assert.match(phone, /\.nb\{position:fixed;[^}]*bottom:0;[^}]*background:var\(--bg\)/);
  assert.match(phone, /body\{padding-bottom:calc\(var\(--nb-h\) \+ env\(safe-area-inset-bottom,0px\)\)\}/);
  assert.match(phone, /--lib-bottom:calc\(var\(--nb-h\)/);
  assert.match(phone, /\.nb\[hidden\],/);
  assert.match(phone, /\.nb-typing \.nb,\.typing \.nb\{display:none\}/);
  assert.doesNotMatch(phone, /border-radius:\s*(999|9999|50px|100px)|transition|backdrop-filter|text-overflow/);
  // The phone's top line gives Discover and the account link to the bar.
  assert.match(phone, /\.hd \.hd-in>\.hd-dz,\.hd \.hd-in>\.hd-a\{display:none\}/);
});

test('the Undo keeps clear of the bar: the phone --lib-bottom outranks every later plain :root token block (Vera, 748)', () => {
  for (const file of ['site/css/reading-room.css', 'site/css/shell.css']) {
    const css = read(file);
    const phone = css.indexOf('html:root{--nb-h:4.25rem;--lib-bottom:calc(var(--nb-h) + 12px)}');
    assert.ok(phone > -1, `${file}: the phone rule is html:root, so it wins over :root whatever the order`);
    // Any other --lib-bottom must sit on a selector no stronger than :root (one pseudo-class).
    for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{[^{}]*--lib-bottom:/g)) {
      if (m[1].trim() === 'html:root') continue;
      assert.match(m[1].trim(), /^:root$/, `${file}: ${m[1].trim()} sets --lib-bottom`);
    }
  }
});

test('the invite-only landing at / marks Home, as Home does (Vera, #748 P3)', () => {
  const src = read('scripts/landing.mjs');
  assert.match(src, /readingRoomHeader\(\{ current: '', tab: 'home' \}\)/);
  for (const f of ['site/_welcome/00.txt', 'site/_welcome/15.txt']) {
    assert.match(read(f), /<a class="nb-a" href="\/" aria-current="page"><svg[^>]*>[\s\S]*?<span>Home<\/span>/, f);
  }
});

test('page changes: the page cross-fades in 150 ms, the header and bar hold still, none under reduced motion (R3-110)', () => {
  const css = read('shared/discover/site-header.css');
  const vt = css.slice(css.indexOf('/* Smooth page changes'));
  // Never in Safari (hanging-punctuation is its alone): its fade flickered new, old, new (Juno on #757).
  assert.match(vt, /@supports not \(hanging-punctuation:first\)\{\s*@view-transition\{navigation:auto\}\s*\}/);
  assert.equal((vt.match(/@view-transition\{navigation:auto\}/g) || []).length, 1);
  assert.match(vt, /header\.hd\{view-transition-name:stoa-hd\}/);
  assert.match(vt, /nav\.nb\{view-transition-name:stoa-nb\}/);
  assert.match(vt, /::view-transition-new\(root\)\{animation-duration:150ms\}/);
  assert.match(vt, /::view-transition-group\(stoa-hd\),::view-transition-group\(stoa-nb\)\{animation-duration:0s\}/);
  assert.match(vt, /@media \(prefers-reduced-motion:reduce\)\{\s*@view-transition\{navigation:none\}\s*\}/);
  // Spliced into both of the site's stylesheets, so every page here takes part.
  for (const f of ['site/css/reading-room.css', 'site/css/shell.css']) assert.ok(read(f).includes('@supports not (hanging-punctuation:first){\n  @view-transition{navigation:auto}'), f);
});
