import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SESSION_COOKIE } from '../src/auth.js';
import { MEMBER_CLUB_FALLBACK, MEMBER_FALLBACK, clubNameAt, clubNavHold, withShare } from '../src/share.js';
import { ONE_SITE_HEADER } from '../src/one-site.js';
import { siteGateway } from '../src/worker.js';

// UX-02, Juno's rulings on #380: a club name that wraps held one line's room and the page dropped 60 px at 375; the
// Worker now draws the club's row with its name in the first paint (names wrap, never cut). And on the one site the
// footer starts below the fold, so it doesn't come in at the bottom edge as a short page fills (0.019 at 1366).

const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
const env = { SITE_URL: 'https://stoareads.com' };
const NAME = 'The Thursday Evening Society for Unhurried & <Argumentative> Readers';

test('with the club’s name, the first paint draws its row before the page, with the name escaped and nothing live', () => {
  const html = withShare(shell, card, env, { signedIn: true, clubMember: true, clubName: NAME });
  const nav = clubNavHold(NAME);
  assert.ok(html.includes(nav));
  assert.ok(html.indexOf(nav) < html.indexOf('<div class="cornice"'), 'after the header, where app.js puts the row');
  assert.ok(html.indexOf('</header>') < html.indexOf(nav));
  assert.match(
    nav,
    /<span class="club-mast-name">The Thursday Evening Society for Unhurried &amp; &lt;Argumentative&gt; Readers<\/span>/,
  );
  assert.doesNotMatch(nav, /<Argumentative>/);
  // The same classes clubNav gives the real row, so it has the real row's height; inert, and its button out of reach.
  assert.match(nav, /^<nav class="club-nav club-nav-hold" aria-label="Club" inert>/);
  for (const c of [
    'club-nav-inner',
    'club-nav-name club-mast',
    'club-mast-initial',
    'club-mast-kick',
    'club-mast-facts',
    'club-rooms',
  ])
    assert.ok(nav.includes(`class="${c}"`), c);
  assert.match(nav, /tabindex="-1"/);
  assert.equal((nav.match(/class="club-room"/g) || []).length, 4);
  assert.doesNotMatch(nav, /href=/, 'no links in the held row');
  // The room is the row's now, not the main's margin.
  assert.ok(html.includes(MEMBER_FALLBACK) && !html.includes('club-first'));
});

test('a $ pattern in the name is printed as it is, not read as a replacement', () => {
  const name = 'Money $& Meaning $$ Club $1';
  const html = withShare(shell, card, env, { signedIn: true, clubMember: true, clubName: name });
  assert.ok(html.includes(clubNavHold(name)));
  assert.match(clubNavHold(name), /Money \$&amp; Meaning \$\$ Club \$1/);
  assert.equal(html.split('<div class="cornice"').length, 2, 'the shell is not copied into itself');
});

test('without a name, signed out, or on a club’s own address, the first paint is as it was', () => {
  const plain = withShare(shell, card, env, { signedIn: true, clubMember: true, clubName: '' });
  assert.ok(plain.includes(MEMBER_CLUB_FALLBACK) && !plain.includes('club-nav-hold'));
  assert.ok(!withShare(shell, card, env, { signedIn: false, clubMember: true, clubName: NAME }).includes('club-nav-hold'));
  assert.ok(!withShare(shell, card, env, { signedIn: true, clubMember: false, clubName: NAME }).includes('club-nav-hold'));
  const own = withShare(shell, card, { ...env, HOME_CLUB: 'x' }, { signedIn: true, clubMember: true, clubName: NAME });
  assert.ok(!own.includes('club-nav-hold') && !own.includes('club-first'), 'cltbb.com unchanged');
});

test('clubNameAt: the open club’s name for a live session in a club on a club page, else null', async () => {
  const now = 1_800_000_000_000;
  const row = { created_at: now - 1000, last_seen_at: now - 1000, club_id: 'c1', name: 'Night Owls' };
  let asked = '';
  const db = (found) => ({ first: async (sql) => ((asked = sql), found) });
  const req = (cookie) => new Request('https://stoa.test/club', { headers: cookie ? { cookie } : {} });
  const cookie = `${SESSION_COOKIE}=abc`;
  assert.equal(await clubNameAt(db(row), req(cookie), '/club', now), 'Night Owls');
  assert.match(
    asked,
    /LEFT JOIN clubs c ON c\.id = m\.club_id\s+LEFT JOIN brand_settings b ON b\.club_id = m\.club_id WHERE s\.token_hash = \?/,
  );
  assert.equal(await clubNameAt(db(row), req(cookie), '/gatherings/x', now), 'Night Owls');
  assert.equal(await clubNameAt(db(row), req(cookie), '/me/books', now), null);
  assert.equal(await clubNameAt(db(row), req(null), '/club', now), null);
  assert.equal(await clubNameAt(db(null), req(cookie), '/club', now), null);
  assert.equal(await clubNameAt(db({ ...row, club_id: '' }), req(cookie), '/club', now), null);
  assert.equal(await clubNameAt(db({ ...row, last_seen_at: 0, created_at: 0 }), req(cookie), '/club', now), null);
  assert.equal(await clubNameAt(db({ ...row, name: null }), req(cookie), '/club', now), '', 'no name: held by height');
  // The address names another club (one site, /clubs/<id>): its name isn't known yet, so the room is held by height.
  assert.equal(await clubNameAt(db(row), req(cookie), '/club', now, 'c2'), '', 'another club: held by height');
  assert.equal(await clubNameAt(db(row), req(cookie), '/club', now, 'c1'), 'Night Owls');
  const broken = { first: async () => Promise.reject(new Error('D1 down')) };
  assert.equal(await clubNameAt(broken, req(cookie), '/club', now), null);
});

test('in the mode, /clubs and a club’s pages draw the named row first for a member in a club', async () => {
  const now = Date.now();
  const row = { created_at: now - 1000, last_seen_at: now - 1000, club_id: 'AbCdEfGh12', name: 'Night Owls' };
  const b = { first: async () => row, all: async () => ({ results: [] }), run: async () => ({ results: [] }) };
  const DB = { prepare: () => ({ ...b, bind: () => b }), batch: async () => [], exec: async () => {} };
  const ASSETS = {
    fetch: async (u) =>
      new URL(typeof u === 'string' || u instanceof URL ? u : u.url).pathname === '/'
        ? new Response(shell, { headers: { 'content-type': 'text/html' } })
        : new Response('nf', { status: 404 }),
  };
  const page = async (path) =>
    (
      await siteGateway(
        new Request(`https://stoareads.com${path}`, { headers: { [ONE_SITE_HEADER]: '1', cookie: `${SESSION_COOKIE}=abc` } }),
        { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app', ONE_SITE: 'on', ASSETS, DB },
        { waitUntil() {} },
      )
    ).text();
  // C9: /clubs alone is Your clubs (no one club's row); /clubs?joined goes on to the club.
  assert.ok(!(await page('/clubs')).includes(clubNavHold('Night Owls')), '/clubs alone');
  for (const p of ['/clubs?joined', '/clubs/AbCdEfGh12', '/clubs/AbCdEfGh12/gatherings']) {
    const html = await page(p);
    assert.ok(html.includes(clubNavHold('Night Owls')), p);
    assert.ok(html.indexOf('club-nav-hold') < html.indexOf('<main id="main" class="club-space"'), p);
  }
  // Another club's address: the app switches to it, so the first paint never names the open club there (Juno, #397).
  for (const p of ['/clubs/ZyXwVuTs98', '/clubs/ZyXwVuTs98/gatherings']) {
    const html = await page(p);
    assert.ok(!html.includes('Night Owls'), p);
    assert.ok(!html.includes('club-nav-hold'), p);
    assert.ok(html.includes(MEMBER_CLUB_FALLBACK), p);
  }
});

test('app.js takes the held row as its own and makes it live', () => {
  const fn = app.slice(app.indexOf('function clubNav('));
  assert.match(fn, /row\?\.classList\.remove\('club-nav-hold'\);\s*\/\/[^\n]*\n\s*row\?\.removeAttribute\('inert'\);/);
  assert.match(fn, /let row = document\.querySelector\('\.club-nav'\);/);
});

test('on the one site the page fills the screen under the header; stoareads.app and club addresses unchanged', () => {
  assert.match(css, /--one-hd-h: 4\.0625rem;/);
  assert.match(css, /html\[data-one\] main \{\s*min-height: calc\(100dvh - var\(--one-hd-h\)\);/);
  assert.doesNotMatch(css, /^main \{[^}]*min-height/m);
});
