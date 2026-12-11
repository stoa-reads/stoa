import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteHeader } from '../public/discover/site-header.mjs';
import { siteFooter } from '../public/discover/site-footer.mjs';
import { setPeopleWay, setBest, setLists, setFeature } from '../public/discover/discover-parts.mjs';
import { BEST, LISTS, FEATURE } from '../public/discover-best.js';
import { VT_OPT_IN, oneHeaderArgs, withOneHeader } from '../src/one-header.js';

// One header on stoareads.com (SPEC-ONE-HEADER Phase 1): the app's pages in the one-site mode wear .com's header, drawn
// from the same synced render .com's own pages use. stoareads.app and a club's own address keep the app's header.

const pub = (f) => new URL(`../public${f}`, import.meta.url);
const shell = readFileSync(pub('/index.html'), 'utf8');
const fixture = readFileSync(pub('/discover/site-header.fixture.html'), 'utf8');

test('render match: the synced render draws byte for byte the fixture .com compares against', () => {
  // The fixture is .com's default render, with People off; the app switches People on (src/one-header.js, site #666).
  const body = fixture.replace(/^<!--[\s\S]*?-->\n/, '');
  // It is drawn without Best of the year or the lists, which the app sets from public/discover-best.js.
  setPeopleWay(false);
  setBest(null);
  setLists(null);
  setFeature(null);
  try {
    assert.equal(siteHeader({ current: '', app: '', page: '', signin: true }), body);
  } finally {
    setPeopleWay(true);
    setBest(BEST);
    setLists(LISTS);
    setFeature(FEATURE);
  }
});

test('the header arguments: no app link, sign-in always offered, the current page marked', () => {
  assert.deepEqual(oneHeaderArgs('/settings'), { current: '', app: '', page: '', signin: true, tab: '' });
  // Clubs is marked in the header on its pages too, as in the bottom bar (Dec 9 audit).
  assert.deepEqual(oneHeaderArgs('/clubs/AbC123'), { current: 'clubs', app: '', page: '', signin: true, tab: 'clubs' });
  assert.equal(oneHeaderArgs('/login').page, 'login');
  assert.equal(oneHeaderArgs('/login/link').page, 'login');
  assert.equal(oneHeaderArgs('/login/x').page, '');
  assert.equal(oneHeaderArgs('/me/books/AbC123').current, 'mybooks');
  for (const p of ['/settings', '/clubs/AbC123', '/login', '/signup', '/help']) assert.equal(oneHeaderArgs(p).app, '');
});

test('invite-only: no Create free account in the header or the phone menu on any app page; Sign in kept, except on /login', () => {
  assert.equal(oneHeaderArgs('/explore', { inviteOnly: true }).page, '');
  assert.equal(oneHeaderArgs('/start', { inviteOnly: true }).page, 'start');
  assert.equal(oneHeaderArgs('/login', { inviteOnly: true }).page, 'join');
  for (const path of ['/explore', '/settings', '/start']) {
    const out = withOneHeader(shell, path, { inviteOnly: true });
    assert.doesNotMatch(out, /Create free account/, path);
    assert.match(out, />Sign in</, path);
  }
  assert.doesNotMatch(withOneHeader(shell, '/login', { inviteOnly: true }), /Create free account|class="hd-a"[^>]*>Sign in</);
  assert.match(withOneHeader(shell, '/explore'), /Create free account/, 'off: as before');
});

test('invite-only keeps the bottom bar on every app page but the ways in', () => {
  for (const path of ['/clubs', '/clubs/AbC123', '/clubs/AbC123/gatherings/x1', '/explore', '/settings', '/members']) {
    const out = withOneHeader(shell, path, { inviteOnly: true, signedIn: true });
    assert.match(out, /<nav class="nb" aria-label="Places">/, path);
    assert.match(out, /<body class="has-tabs">/, path);
    assert.doesNotMatch(out, /Create free account/, path);
  }
  for (const path of ['/login', '/start'])
    assert.doesNotMatch(withOneHeader(shell, path, { inviteOnly: true }), /class="nb"/, path);
  assert.match(
    withOneHeader(shell, '/clubs/AbC123', { inviteOnly: true }),
    /<a class="nb-a" href="\/clubs"[^>]*aria-current="page">/,
  );
});

test('the shell: the app header is replaced by .com’s, with the mode and the session marked on <html>', () => {
  assert.match(shell, /<header class="site-header hd">/);
  const out = withOneHeader(shell, '/settings', { signedIn: true });
  assert.doesNotMatch(out, /<header class="site-header hd">/);
  assert.ok(out.includes(siteHeader(oneHeaderArgs('/settings'))));
  assert.equal(out.match(/<header class="hd">/g).length, 1);
  assert.match(out, /<html lang="en" data-one data-signed-in>/);
  assert.match(out, /<link rel="stylesheet" href="\/discover\/site-header\.css" \/>/);
  // The phone menu and the search sheet come with it, once each.
  assert.equal(out.match(/id="pm"/g).length, 1);
  assert.equal(out.match(/<dialog[^>]*id="ss"/g)?.length ?? 0, out.includes('id="ss"') ? 1 : 0);
  // Signed out: no data-signed-in.
  assert.match(withOneHeader(shell, '/login'), /<html lang="en" data-one>/);
  // Everything between the header and the footer is untouched: main, the tab bar and the app's scripts.
  const rest = (h) => h.slice(h.indexOf('<main id="main"'), h.indexOf('</main>'));
  assert.equal(rest(out), rest(shell));
});

test('one footer (UX-14, .com #520): the app footer is replaced by .com’s, with a path to /help (WS-57)', () => {
  assert.match(shell, /<footer class="site-footer">/);
  const out = withOneHeader(shell, '/settings');
  assert.doesNotMatch(out, /<footer class="site-footer">/);
  assert.ok(out.includes(siteFooter({ grades: true })));
  // "How Stoa grades" follows About, as on .com's Home and My Shelf (site #729, club walk 11-28 N3).
  assert.match(out, /<a href="\/about">About<\/a><a href="\/how-stoa-grades">How Stoa grades<\/a><a href="\/help">Help<\/a>/);
  assert.equal(out.match(/<footer class="ft">/g).length, 1);
  // Book of the month leads the footer links (.com #605), and the Society is parked.
  assert.match(out, /<nav aria-label="Footer"><a href="\/book-of-the-month">Book of the month<\/a><a href="\/about">/);
  assert.doesNotMatch(out, /href="\/society"/);
  for (const href of ['/about', '/help', '/privacy', '/terms', 'mailto:hello@stoareads.app'])
    assert.ok(out.includes(`<a href="${href}">`), href);
  assert.match(out, /<link rel="stylesheet" href="\/discover\/site-footer\.css" \/>/);
  // Byte-identical copies of .com's (the sync's manifest checks the hashes; here, the footer is the last thing in body).
  assert.match(out, /<\/footer>\n {2}<\/body>/);
});

test('the footer wears .com’s tokens in the mode only, and .com’s rules come from the synced file', () => {
  const css = readFileSync(pub('/styles.css'), 'utf8');
  const tokens = css.match(/:root\[data-one\] > body > footer\.ft \{([^}]*)\}/)?.[1] || '';
  for (const t of ['--ink: #15171c', '--mut: #5a606b', '--rule: #e2e2dc', '--maxw: 1280px', '--gut: 20px'])
    assert.ok(tokens.includes(t), t);
  assert.match(css, /@media \(min-width: 900px\) \{\s*:root\[data-one\] > body > footer\.ft \{\s*--gut: 40px;/);
  assert.doesNotMatch(css, /(^|\n)\.ft[ {,.]/);
  const ft = readFileSync(pub('/discover/site-footer.css'), 'utf8');
  assert.match(ft, /\.ft nav a\{display:inline-block;min-width:44px;[^}]*padding:12px 6px;margin-inline:-6px\}/);
});

test('a shell with no app header is left as it is', () => {
  const bare = '<html lang="en"><body><main id="main"></main></body></html>';
  assert.equal(withOneHeader(bare, '/settings', { signedIn: true }), bare);
});

test('the worker wears it only in the mode: the default entrypoint never calls it', () => {
  const src = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const uses = [...src.matchAll(/withOneHeader\(/g)].map((m) => m.index);
  assert.equal(uses.length, 1);
  const gateway = src.indexOf('async function oneSitePageOrFile');
  const fetch = src.indexOf('async fetch(request, env, ctx)');
  assert.ok(uses[0] > gateway && uses[0] < fetch);
});

test('Your clubs reads the member when the menu opens, not when the header was wired (Vera, #368)', () => {
  const app = readFileSync(pub('/app.js'), 'utf8');
  const wire = app.slice(app.indexOf('function wireOneHeader('), app.indexOf('function setHeader('));
  // The first wiring can run from setHeader(null), before /api/me answers: nothing about the member is captured.
  assert.match(wire, /^function wireOneHeader\(\) \{/);
  assert.match(wire, /loadClubs: \(\) => clubsOrFail\(currentMember\)/);
  assert.match(app, /if \(!nav\) wireOneHeader\(\);/);
  assert.match(app, /function setHeader\(me[^)]*\) \{\n\s*currentMember = me;/);
});

test('the phone menu foot keeps .com’s muted links in the mode (Juno, #415)', () => {
  const css = readFileSync(pub('/styles.css'), 'utf8');
  assert.match(css, /:root\[data-one\] > body > header\.hd:not\(\.site-header\) \.pm-ft a \{\s*color: var\(--mut\);\s*\}/);
});

test('every page but the ways in carries .com’s bottom bar and the tab bar’s class from the first paint', () => {
  const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const signedIn of [true, false]) {
    const page = withOneHeader(shell, '/settings', { signedIn });
    assert.ok(page.includes('<body class="has-tabs">'));
    assert.equal((page.match(/<nav class="nb" aria-label="Places">/g) || []).length, 1);
  }
  for (const path of ['/login', '/start']) {
    const page = withOneHeader(shell, path);
    assert.ok(!page.includes('has-tabs'), path);
    assert.ok(!page.includes('class="nb"'), path);
  }
});

test('an invite is a way in: the bar is in the page but hidden, with no tab room, signed in or out (Vera, 748)', () => {
  for (const signedIn of [false, true]) {
    const page = withOneHeader(shell, '/join/AbC123', { signedIn });
    assert.ok(page.includes('<body>'));
    assert.ok(!page.includes('has-tabs'));
    assert.equal((page.match(/<nav class="nb" hidden aria-label="Places">/g) || []).length, 1);
  }
  assert.ok(!withOneHeader(shell, '/join').includes('<nav class="nb" hidden'));
  assert.ok(!withOneHeader(shell, '/clubs/join').includes('<nav class="nb" hidden'));
});

test('the bottom bar marks the club pages and My Shelf', () => {
  assert.equal(oneHeaderArgs('/clubs').tab, 'clubs');
  assert.equal(oneHeaderArgs('/clubs/abc/gatherings').tab, 'clubs');
  assert.equal(oneHeaderArgs('/me/shelf').tab, 'shelf');
  assert.equal(oneHeaderArgs('/settings').tab, '');
});

test('R3-113: the fade into an app page is opted in inline, first in the head, exactly as site-header.css opts in', () => {
  // site-header.css's two @view-transition blocks (Safari gate, reduced motion), spaces and comments dropped.
  const css = readFileSync(pub('/discover/site-header.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [...css.matchAll(/@(?:supports|media)[^{]*\{\s*@view-transition\s*\{[^}]*\}\s*\}/g)].map((m) =>
    m[0].replace(/\s+/g, ''),
  );
  assert.equal(blocks.length, 2);
  assert.equal(VT_OPT_IN.replace(/\s+/g, ''), `<style>${blocks.join('')}</style>`);
  const html = withOneHeader(shell, '/explore');
  // Before any stylesheet or script, so the first style update already reads the opt-in.
  const at = html.indexOf(VT_OPT_IN);
  assert.ok(at > 0 && at < html.indexOf('<link') && at < html.indexOf('<script'));
  // A club's own address and stoareads.app keep plain loads: the shell without .com's header has no opt-in.
  assert.ok(!shell.includes('@view-transition'));
});
