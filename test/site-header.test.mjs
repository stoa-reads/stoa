// One header for both sites (SPEC-ONE-HEADER §1, Juno, Nov 13): .com's pages draw shared/discover/site-header.mjs, the
// app's shell pages on stoareads.com draw their synced copy, and both compare against site-header.fixture.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteHeader, tabBar, TAB_OF } from '../shared/discover/site-header.mjs';
import { readingRoomHeader } from '../scripts/reading-room.mjs';
import { fixture } from '../scripts/site-header-fixture.mjs';
import { SERVED, SPLICED } from '../scripts/shared.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const TAB = (current) => TAB_OF[current] || '';

test('the fixture is the shared render with its fixed arguments (regenerate: node scripts/site-header-fixture.mjs)', () => {
  assert.equal(read('shared/discover/site-header.fixture.html'), fixture());
});

test('.com draws its header from the shared render, for every page and both builds', () => {
  for (const current of ['discover', 'browse', 'society', 'mybooks', 'taste', ''])
    for (const signin of [true, false]) {
      const page = readingRoomHeader({ current, signin });
      assert.ok(page.includes(siteHeader({ current, app: '', signin })), `${current} ${signin}`);
      assert.ok(page.startsWith('  <body class="dh-rails">\n    <a class="skip" href="#main">Skip to the books</a>\n    <header class="hd'));
      // menu.css loads in the head, so the header paints styled (R3-76); the bottom bar follows it.
      assert.ok(page.endsWith(`    </header>\n${tabBar({ tab: TAB(current), signin })}`), `${current} ${signin} bar`);
    }
  // A built page carries it as drawn.
  assert.ok(read('site/discover/index.html').includes('<header class="hd hd-noq">'));
});

test('the shared render is pure: no DOM, no fetch, imports only discover-parts', () => {
  const src = read('shared/discover/site-header.mjs');
  assert.deepEqual([...src.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]), ['./discover-parts.mjs']);
  assert.doesNotMatch(src, /\bdocument\b|\bwindow\b|\bfetch\(/);
});

test('app: Settings and the plain Sign in follow the host origin', () => {
  const h = siteHeader({ app: '' });
  assert.match(h, /<div class="dm am" id="am" hidden><a class="am-taste" href="\/taste">Your taste<\/a><a href="\/settings#keys-h">Developer keys<\/a><a href="\/settings">Settings<\/a><button type="button" data-signout>Sign out<\/button><\/div>/);
  assert.match(h, /<a href="\/settings" data-signed-in-only>Settings<\/a>/);
  assert.doesNotMatch(h, /stoareads\.app/);
});

test('SPEC-ONE-HEADER §5: no Sign in on /login, no Create free account on /start, nothing else changes', () => {
  const all = siteHeader({ current: '' });
  const login = siteHeader({ current: '', page: 'login' });
  const start = siteHeader({ current: '', page: 'start' });
  // Sign in is in the header, the phone menu and the bottom bar; none of the three on /login.
  assert.equal((all.match(/>Sign in</g) || []).length, 2 + 1);
  assert.equal((login.match(/>Sign in</g) || []).length, 0);
  assert.equal((all.match(/>Create free account</g) || []).length, 2);
  assert.equal((start.match(/>Create free account</g) || []).length, 0);
  assert.equal(login.replace(/\s/g, '').length < all.replace(/\s/g, '').length, true);
  // Only those elements go.
  // The ways in carry no bottom bar.
  for (const h of [login, start]) assert.doesNotMatch(h, /<nav class="nb"/);
  const strip = (h) => h.replace(/    <nav class="nb"[\s\S]*?<\/nav>\n/, '').replace(/<a [^>]*>(Sign in|Create free account)<\/a>/g, '').replace(/\s+/g, ' ');
  assert.equal(strip(login), strip(all));
  assert.equal(strip(start), strip(all));
  const join = siteHeader({ current: '', page: 'join' }); // the invite page is its own way in (SPEC-LIGHT-JOIN)
  assert.doesNotMatch(join, />Sign in<|>Create free account</);
  assert.equal(strip(join), strip(all));
});

test('the header behaviour and base styles are shared too, and served from the shared copies', () => {
  assert.ok(SERVED.some(([a, b]) => a === 'shared/discover/site-header.js' && b === 'site/site-header.js'));
  for (const host of ['site/css/reading-room.css', 'site/css/shell.css'])
    assert.ok(SPLICED.some(([a, b, n]) => a === 'shared/discover/site-header.css' && b === host && n === 'site-header'), host);
  assert.equal(read('site/site-header.js'), read('shared/discover/site-header.js'));
  const css = read('shared/discover/site-header.css');
  for (const host of ['site/css/reading-room.css', 'site/css/shell.css']) assert.ok(read(host).includes(css), host);
  const js = read('shared/discover/site-header.js');
  assert.match(js, /^import \{ wireClubsMenu \} from '\.\/clubs-menu\.js';$/m);
  assert.match(js, /export function wireSiteHeader\(doc, \{ loadClubs, switchTo, here = '\/clubs', signIn = '\/login', onSignedOut = \(\) => \{\} \} = \{\}\)/);
  assert.doesNotMatch(js, /\bdocument\b|\bfetch\(/);
  const site = read('site/site.js');
  // One read of your clubs per page, shared with Discover's Read with others (P1 #1).
  assert.match(site, /wireSiteHeader\(document, \{\n  loadClubs: \(\) => loadMyClubs\(\),\n  switchTo: \(c\) => postSwitch\(c\),\n  signIn: \(\) => signInHref\(here\(\)\),\n  onSignedOut: \(\) => signOutHere\(\),\n\}\);/);
  assert.match(site, /const mine = \(myClubs \|\|= fetchClubs\(\)\);/);
  assert.doesNotMatch(site, /wireClubsMenu\(|\$\('\.hd-m'\)/);
});

test('the nav\'s gaps are flex gaps, so the gap after the logo is the header gap whatever shows first (App builder, Nov 13; Juno, Dec 9)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../shared/discover/menu.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(min-width:900px\)\{\.hd-nav\{display:flex;align-items:center;flex:none;column-gap:28px;white-space:nowrap\}\}/);
  assert.match(css, /\.hd-nav>\.hd-dm:first-child\+a,:root\[data-one\]\[data-signed-in\] \.hd-nav>\.hd-cm\+\*\{margin-left:-14px\}/);
  assert.doesNotMatch(css, /\.hd-dm ?\+ ?a\{margin|\.hd-nav a ?\+ ?(a|\.hd-dm)\{margin/);
});

test('Dec 9 audit: Discover goes to /discover as the phone tab does; Clubs is marked on its pages; 900 to 1279 px steps down without wrapping', async () => {
  const { readFileSync } = await import('node:fs');
  const h = siteHeader({ current: 'under' });
  assert.match(h, /<span class="hd-dm"><a href="\/discover" aria-current="page">Discover<\/a>/);
  assert.doesNotMatch(siteHeader({ current: 'discover' }), /<span class="hd-dm"><a href="\/discover" aria-current/); // Home is the logo's, as the bar's Home tab
  const c = siteHeader({ current: 'clubs' });
  assert.match(c, /<a href="\/explore" data-signed-out-only aria-current="page">Clubs<\/a>/);
  assert.match(c, /<a href="\/clubs" aria-current="page">Clubs<\/a>/);
  assert.match(h, /<a class="dm-open dm-td" href="\/today">Today’s book<\/a><\/div><\/span>/);
  assert.match(h, /<a class="hd-td" href="\/today">Today’s book<\/a><\/nav>/);
  const css = readFileSync(new URL('../shared/discover/site-header.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(min-width:900px\) and \(max-width:1279\.98px\)\{\n  \.hd-nav>\.hd-td,\.hd \.hd-in>\.hd-taste\{display:none\}\n  \.hd \.dm \.dm-td,\.am \.am-taste\{display:flex\}/);
  assert.match(css, /@media \(min-width:900px\) and \(max-width:1023\.98px\)\{\n  \.hd \.hd-q\{display:none\}/);
  const sf = readFileSync(new URL('../shared/discover/search-field.js', import.meta.url), 'utf8');
  assert.match(sf, /if \(wide\(\) && field\?\.offsetParent\) field\.focus\(\);/);
});

test('an open panel stays 16 px inside the window: moved left off the right edge, never past the left (Vera A P1)', async () => {
  const { onPage, GUTTER } = await import('../shared/discover/site-header.js');
  const panel = (left, w = 780) => ({ style: { left: 'stale' }, getBoundingClientRect: () => ({ left, right: left + w }) });
  const at = (left, width, w) => { const p = panel(left, w); onPage(p, width); return p.style.left; };
  assert.equal(GUTTER, 16);
  assert.equal(at(200, 1366), ''); // room to spare: no move, and a stale move is cleared
  assert.equal(at(213, 900), '-109px'); // 213 + 780 = 993, so 109 px back to end at 884
  assert.equal(at(100, 1024), '');
  assert.equal(at(300, 1024), '-72px');
  assert.equal(at(60, 700), '-44px'); // stops at the left gutter, not past it
  assert.equal(at(20, 600), '-4px');
});
