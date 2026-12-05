// Discover on the phone's top line, not only in the menu: the header's own link beside the logo under
// 900 px; under 390 the account link gives it the room and stays in the menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { siteHeader } from '../shared/discover/site-header.mjs';
import { GALLERY_ONLY } from './mode.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the header carries Discover right after the logo, marked only on Discover itself', () => {
  const home = siteHeader({ current: 'discover', app: '', signin: true });
  assert.match(home, /<a class="logo" href="\/" aria-label="StoaReads">[^]*?<\/a>\n\s*<a class="hd-dz" href="\/discover">Discover<\/a>/);
  // /discover passes 'list' (with /people and /best); Browse is its own link from Dec 2 and leaves Discover unmarked.
  assert.match(siteHeader({ current: 'list', app: '', signin: true }), /<a class="hd-dz" href="\/discover" aria-current="page">Discover<\/a>/);
  assert.match(siteHeader({ current: 'browse', app: '', signin: true }), /<a class="hd-dz" href="\/discover">Discover<\/a>/);
});

test('phone CSS: shown under 900, the account link goes under 390, in both built stylesheets', () => {
  for (const f of ['shared/discover/site-header.css', 'site/css/reading-room.css', 'site/css/shell.css']) {
    const css = read(f);
    assert.match(css, /\.hd-dz\{display:none\}\n@media \(max-width:899px\)\{\n  \.hd-dz\{display:inline-flex;[^}]*min-height:44px/, f);
    assert.match(css, /@media \(max-width:389\.98px\)\{\n  \.hd-in>\.hd-a\{display:none\}/, f);
  }
});

// The flag-off build keeps the first site's header, so this runs in the default pass only.
test('the built home page has the link', { skip: GALLERY_ONLY || !existsSync(new URL('../site/index.html', import.meta.url)) }, () => {
  assert.match(read('site/index.html'), /<a class="hd-dz" href="\/discover">Discover<\/a>/);
});

test('the account link leads the phone menu (Juno on #736): My Shelf signed in, Sign in signed out', () => {
  for (const signin of [true, false]) {
    const h = siteHeader({ current: 'discover', app: '', signin });
    const nav = h.slice(h.indexOf('<nav class="pm-nav"'));
    const first = nav.match(/<a class="pm-a"[^>]*>([^<]*)<\/a>/)[1];
    assert.equal(first, signin ? 'My Shelf' : 'Sign in', String(signin));
    if (signin) assert.match(nav, /^<nav class="pm-nav" aria-label="Menu">\n\s*<a class="pm-a" href="\/me\/shelf" data-signed-in-only>My Shelf<\/a>\n\s*<a class="pm-a" href="\/api\/session\/start\?to=%2F" data-session-signin data-signed-out-only>Sign in<\/a>/);
  }
});

test('the phone top line is one group after the logo: words first, then search and the menu', () => {
  for (const signin of [true, false]) {
    const h = siteHeader({ current: 'discover', app: '', signin });
    const line = h.slice(h.indexOf('<div class="hd-in">'), h.indexOf('<dialog'));
    const at = (s) => line.indexOf(s);
    assert.ok(at('class="hd-dz"') < at('class="hd-a"'), 'Discover before the account link');
    assert.ok(at('class="hd-a"') < at('class="hd-s"'), 'account link before search');
    assert.ok(at('class="hd-s"') < at('class="hd-m"'), 'search before the menu');
  }
  for (const f of ['shared/discover/site-header.css', 'site/css/reading-room.css', 'site/css/shell.css']) {
    const css = read(f);
    assert.match(css, /\.hd-dz\{display:inline-flex;[^}]*margin-left:auto;padding:12px 0/, f);
    assert.match(css, /\.hd \.hd-in>\.hd-a\{margin-left:18px;padding:12px 0\}\n  \.hd \.hd-in>\.hd-s\{margin-left:2px\}\n  \.hd \.hd-in>\.hd-m\{margin-left:-6px;margin-right:-14px\}/, f);
  }
});
