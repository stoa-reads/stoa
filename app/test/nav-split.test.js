// App UX sprint, PR 1: personal and club, apart. A tab, menu or sheet holds personal items or club items,
// never both (IA-juno.md section 3), and every place today's menus led to can still be reached.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appSource } from './app-source.js';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const app = appSource();
const mobile = read('mobile.js');
const lobby = read('lobby.js');

/** The source of one function, from its declaration to the next top-level one. */
function body(src, name) {
  const start = src.search(new RegExp(`^(export )?(async )?function ${name}\\(`, 'm'));
  assert.ok(start >= 0, `${name} not found`);
  const next = src.slice(start + 1).search(/^(export )?(async )?function |^\/\*\*|^\/\/ ----/m);
  return next < 0 ? src.slice(start) : src.slice(start, start + 1 + next);
}

/** The places a menu links to: item('/x'), link('/x'), room('/x'), tab('/x'), href: '/x'. */
// shelfPath() is the shelf's address (/me/shelf, or /me/books held on a club's own address). yourPage() is /me there
// too (My Shelf on stoareads.com, which has no /me: base.js).
const targets = (code) =>
  [
    ...code
      .replace(/shelfPath\(\)/g, "'/me/shelf'")
      .replace(/yourPage\(\)/g, "'/me'")
      .matchAll(/(?:item|link|room|tab)\(\s*'([^']+)'|href: '(\/[^']*)'/g),
  ].map((m) => m[1] || m[2]);

const PERSONAL = /^\/(me|settings|help|discover|for-you)(\/|$)|^\/me\/books/;
const CLUB = /^\/(club|gatherings|shelf|members|explore|clubs)(\/|$)/;
const kind = (href) => (PERSONAL.test(href) ? 'personal' : CLUB.test(href) ? 'club' : 'other');

test('the Me sheet and the avatar menu hold personal items only', () => {
  for (const [name, code] of [
    ['phone Me sheet', body(mobile, 'openMe')],
    ['desktop avatar menu', body(app, 'meMenu')],
  ]) {
    const hrefs = targets(code);
    assert.deepEqual(hrefs, ['/me', '/settings', '/help'], name);
    assert.ok(/'Sign out'/.test(code), `${name} signs out`);
    assert.ok(!/clubSwitcher|openClubSheet|Club settings|Members|Explore|Join|Start a club/.test(code), `${name}: no club items`);
  }
});

test('the club sheet and the club row hold club items only', () => {
  const sheet = body(mobile, 'openClubSheet');
  assert.deepEqual(targets(sheet), ['/clubs/new', '/club/settings', '/explore', '/clubs/join']);
  assert.match(sheet, /clubSwitcher\(me, \{ inSheet: true, away, always: true/, 'Your clubs, even with one club');
  const row = body(app, 'clubNav');
  assert.deepEqual(targets(row), ['/gatherings', '/shelf', '/club/about']);
  assert.match(row, /room\(to\.club, label\.home/, 'the Porch is the first room');
  for (const href of [...targets(sheet), ...targets(row)]) assert.equal(kind(href), 'club', href);
});

test('the tab bar is five places, the same in every state, with no Create button', () => {
  const bar = body(mobile, 'tabBar');
  const labels = [...bar.matchAll(/tab\([^,]+, '[a-z]+', (?:hosted \? )?(?:'([^']+)'|(myShelf\(\)))/g)].map((m) => m[1] || m[2]);
  // "Clubs" on stoareads.app, the same word as the desktop bar; a club's own site keeps "Club".
  assert.deepEqual(labels, ['Home', 'Clubs', 'Discover', 'myShelf()']);
  assert.match(bar, /hosted \? 'Clubs' : 'Club'/);
  assert.match(bar, /h\('span', \{\}, 'Me'\)/);
  assert.match(bar, /onclick: \(\) => openMe\(me, \{ signOut \}\)/);
  assert.doesNotMatch(mobile, /openCreate|tab-create|openStart/);
  assert.doesNotMatch(bar, /inClub/, 'the bar never changes shape');
});

test('the desktop header matches the bar: Home, the club, Discover, My books, then you', () => {
  const header = body(app, 'setHeader');
  assert.match(
    header,
    /link\(to\.home, 'Home'[\s\S]*link\(to\.club, clubName \|\| labels\(\)\.home[\s\S]*link\('\/discover', 'Discover'[\s\S]*link\(shelfPath\(\), myShelf\(\)[\s\S]*meMenu\(me, here\)/,
  );
  assert.doesNotMatch(header, /'Find a book'|'For you'|'Start a club'|'Explore clubs'/);
});

test('the header never prints "null": absent items are dropped before they reach the DOM (Juno, #187)', () => {
  const header = body(app, 'setHeader');
  assert.match(header, /nav\.replaceChildren\(\s*\.\.\.\(me\s*\?[\s\S]*?: \[\]\s*\)\.filter\(Boolean\),\s*\);/);
  // With no club the club item is a plain "Clubs" link, not a missing caret button.
  assert.match(header, /: link\(to\.club, 'Clubs'/);
});

test('every place the old menus reached is still one the new ones reach', () => {
  const reach = new Set([
    ...targets(body(mobile, 'openMe')),
    ...targets(body(mobile, 'openClubSheet')),
    ...targets(body(mobile, 'tabBar')),
    ...targets(body(app, 'clubNav')),
    ...targets(body(app, 'setHeader')),
    '/members', // About (/club/about) is the members page; /members still opens it
    '/', // Home (to.home) and the Porch (to.club)
  ]);
  // From today's You sheet, avatar menu and Create sheet (IA-juno.md section 1). Actions that left the
  // Create sheet live on their pages: nominating and starting a vote on the Shelf, planning a gathering
  // on Gatherings, posting on the Porch, inviting on Members.
  for (const href of [
    '/me',
    '/me/shelf',
    '/discover',
    '/settings',
    '/club/settings',
    '/members',
    '/explore',
    '/clubs/join',
    '/clubs/new',
    '/help',
    '/gatherings',
    '/shelf',
  ])
    assert.ok(reach.has(href), `${href} is no longer in any menu`);
  assert.match(read('discover.js'), /href: '\/for-you'/, 'For you is reached from Discover');
  assert.match(read('shelf.js'), /href: '\/shelf\/nominate'/);
  assert.match(read('shelf.js'), /href: '\/rankings'/);
  assert.match(read('gatherings.js'), /href: '\/gatherings\/new'/);
});

test('stoareads.app opens on your Home; a club’s own address still opens on its Porch', () => {
  assert.match(
    mobile,
    /export const paths = \(hosted\) => \(\{ home: hosted \? '\/' : '\/home', club: hosted \? '\/club' : '\/' \}\);/,
  );
  assert.match(app, /const hosted = \(\) => Boolean\(config\.site\) && !config\.home;/);
  const router = body(app, 'routeTo');
  assert.match(router, /if \(path === to\.home\) return \(await lobbyMod\(\)\)\.memberHome\(me, pages\);/);
  assert.match(router, /if \(path === '\/club'\) return \(await lobbyMod\(\)\)\.noClubPage\(me, pages\);/);
  assert.match(router, /return await porch\(me\);/);
  // Home leads with what you're reading, straight under the hero, then your clubs, each one tap in (SPEC-HOME §1;
  // Juno on the app home, Nov 10).
  const home = body(lobby, 'memberHome');
  assert.ok(home.indexOf('homeBooks(navigate)') < home.indexOf('clubsCard(me'));
  assert.match(body(lobby, 'clubsCard'), /'Your clubs'/);
  assert.match(body(lobby, 'clubsCard'), /location\.assign\(path\)/);
  assert.match(body(lobby, 'clubsCard'), /open\(c, '\/club'\)/);
  // C9: on stoareads.com a switch lands on that club's own home, since /clubs alone is Your clubs.
  assert.match(read('clubs.js'), /location\.assign\(then \|\| \(BASE \? `\/clubs\/\$\{club\.clubId\}` : '\/club'\)\)/);
});

test('links that say "the porch" go to the club’s space, not Home (Vera, #187)', () => {
  assert.match(app, /href: paths\(hosted\(\)\)\.club, 'data-link': true \}, 'Go to your club'/);
  // Right after joining: the club's own space, with ?joined for the one-time line (Juno, PR 3).
  assert.match(app, /me\.club \? `\$\{paths\(hosted\(\)\)\.club\}\?joined` : yourPage\(\)/);
  assert.doesNotMatch(app, /href: '\/', 'data-link': true \}, '(Go to|Open) the porch'/);
});

test('no copy sends anyone to the account menu for their clubs', () => {
  for (const f of ['app.js', 'explore.js', 'lobby.js', 'clubs.js', 'mobile.js'])
    assert.doesNotMatch(read(f), /account menu|in your menu/, f);
});
