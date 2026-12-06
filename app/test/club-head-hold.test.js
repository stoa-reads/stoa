import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withShare, clubMemberAt, MEMBER_FALLBACK, MEMBER_CLUB_FALLBACK, HOSTED_FALLBACK } from '../src/share.js';
import { SESSION_COOKIE } from '../src/auth.js';

const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
const env = { SITE_URL: 'https://stoareads.com' };

test('a club member’s first paint holds the club header’s room; other members and visitors get none', () => {
  assert.ok(withShare(shell, card, env, { signedIn: true, clubMember: true }).includes(MEMBER_CLUB_FALLBACK));
  const plain = withShare(shell, card, env, { signedIn: true });
  assert.ok(plain.includes(MEMBER_FALLBACK) && !plain.includes('club-first'));
  const out = withShare(shell, card, env, { signedIn: false, clubMember: true });
  assert.ok(out.includes(HOSTED_FALLBACK) && !out.includes('club-first'));
  // A club's own site keeps its shell as it is.
  assert.ok(!withShare(shell, card, { ...env, HOME_CLUB: 'x' }, { signedIn: true, clubMember: true }).includes('club-first'));
});

test('the room is held only on a club address, for a live session whose member is in a club (Vera, #301)', async () => {
  const now = 1_800_000_000_000;
  const row = { created_at: now - 1000, last_seen_at: now - 1000, club_id: 'c1' };
  const db = (found) => ({ first: async () => found });
  const req = (cookie) => new Request('https://stoa.test/club', { headers: cookie ? { cookie } : {} });
  const cookie = `${SESSION_COOKIE}=abc`;
  assert.equal(await clubMemberAt(db(row), req(cookie), '/club', now), true);
  assert.equal(await clubMemberAt(db(row), req(cookie), '/gatherings/x', now), true);
  assert.equal(await clubMemberAt(db(row), req(cookie), '/me/books', now), false);
  assert.equal(await clubMemberAt(db(row), req(null), '/club', now), false);
  assert.equal(await clubMemberAt(db(null), req(cookie), '/club', now), false, 'an unknown cookie');
  assert.equal(await clubMemberAt(db({ ...row, club_id: '' }), req(cookie), '/club', now), false, 'no club');
  const old = { ...row, created_at: now - 400 * 864e5, last_seen_at: now - 400 * 864e5 };
  assert.equal(await clubMemberAt(db(old), req(cookie), '/club', now), false, 'an expired session');
  const broken = { first: async () => Promise.reject(new Error('db')) };
  assert.equal(await clubMemberAt(broken, req(cookie), '/club', now), false);
});

test('the app hands the held room to the header’s own row, and keeps it until the session is read', () => {
  assert.match(app, /held\.classList\.remove\('club-first'\);/);
  assert.match(app, /class: 'club-nav club-nav-hold'/);
  assert.match(app, /classList\.contains\('club-nav-hold'\) && !routerDrewHeader \? undefined : row\?\.remove\(\)/);
  // A brand change's redraw, before the router's first, keeps the held row (UX-02 one-frame jump).
  assert.match(
    app,
    /addEventListener\('brandchange', \(\) => setHeader\(currentMember, inClub, pickMode, currentClubName, true\)\)/,
  );
  assert.match(app, /if \(!fromBrand\) routerDrewHeader = true;/);
  // A page that fails before its header is drawn drops the held row (Forge, #397).
  assert.match(
    app,
    /document\.querySelector\('\.club-nav-hold'\)\?\.remove\(\);\s*(\/\/[^\n]*\n\s*)*const why = [^\n]*\n\s*render\(\s*h\(\s*'section',\s*\{ class: 'narrow' \},\s*h\('h1', \{\}, 'Something went wrong'\)/,
  );
});

test('the shell is private to its reader, and its two reads run together (Forge, #303)', async () => {
  const { readFileSync } = await import('node:fs');
  const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(worker, /headers\.set\('cache-control', 'private, no-cache'\);/);
  assert.match(
    worker,
    /await Promise\.all\(\[\s*shareFor\(db, request\.url, siteEnv\),\s*clubHoldAt\(db, request, ownHoldPath\(siteEnv, url\.pathname\), Date\.now\(\), siteEnv\.HOME_CLUB \|\| null\),?\s*\]\)/,
  );
});

test('a club’s own address holds its sign-in layout from the first paint, only for a reader with no session', async () => {
  const { OWN_DOOR, withShare: share, FALLBACK_START, FALLBACK_END } = await import('../src/share.js');
  const shell = `<main>${FALLBACK_START}<section class="porch"><h1>A porch for your book club.</h1></section>${FALLBACK_END}</main>`;
  const own = { HOME_CLUB: 'abc' };
  const held = share(shell, {}, own, { signedIn: false, path: '/' });
  assert.match(held, /<section class="auth auth-first" aria-hidden="true"><\/section>/);
  // The shell's welcome is still there, held back: it shows if app.js never runs, and at once with JavaScript off
  // (Vera, #312: a failed app.js must not leave a blank page).
  assert.match(held, /<div class="own-wait"><section class="porch"><h1>A porch for your book club\.<\/h1><\/section><\/div>/);
  assert.match(held, /<noscript><style>[^<]*animation-duration: 0s !important;[^<]*<\/style><\/noscript>/);
  const styles = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const rule of [
    /body:has\(main > \.auth-first\) \.site-header \{\s*animation: own-door-header 4s step-end forwards;/,
    /body:has\(main > \.auth-first\) \.site-footer \{\s*animation: own-door-footer 4s step-end forwards;/,
    /\.auth-first \{\s*animation: own-door-held 4s step-end forwards;/,
    /\.own-wait \{\s*animation: own-door-welcome 4s step-end forwards;/,
  ])
    assert.match(styles, rule);
  // The held room never hides the header for good: an element with display: none runs no animation (Vera, #312).
  assert.match(styles, /body:has\(main > \.auth:not\(\.auth-first\)\) \.site-header,/);
  assert.doesNotMatch(
    styles,
    /body:has\(main > \.auth-first\) \.site-footer \{\s*visibility: hidden;/,
    'the footer is never hidden for good',
  );
  // A session cookie, a page that is not the sign-in, another kind of site: the shell as it was.
  // A session cookie: the member's own empty hold, never the signed-out welcome (round 4: cltbb /gatherings painted
  // "A porch for your book club" for a moment, then moved the footer, 0.043 at 375).
  const { MEMBER_FALLBACK, MEMBER_CLUB_FALLBACK } = await import('../src/share.js');
  for (const path of ['/', '/gatherings', '/settings', '/me/shelf/abc']) {
    const member = share(shell, {}, own, { signedIn: true, path });
    assert.ok(member.includes(MEMBER_FALLBACK) && !/A porch/.test(member), path);
  }
  // A member whose club name isn't known yet holds the club row's room on the club's own pages.
  assert.ok(share(shell, {}, own, { signedIn: true, clubMember: true, path: '/shelf' }).includes(MEMBER_CLUB_FALLBACK));
  assert.ok(!share(shell, {}, own, { signedIn: true, clubMember: true, path: '/settings' }).includes(MEMBER_CLUB_FALLBACK));
  // Its footer waits unseen while the page is held, and shows after 4 s if app.js never runs.
  assert.match(
    styles,
    /body:has\(main > \.hosted-first\) \.site-footer \{\s*animation: member-hold-footer 4s step-end forwards;/,
  );
  assert.match(styles, /@keyframes member-hold-footer \{\s*from \{\s*visibility: hidden;\s*\}\s*to \{\s*visibility: visible;/);
  assert.equal(share(shell, {}, own, { signedIn: false, path: '/help' }), shell);
  assert.equal(share(shell, {}, own, { signedIn: false, path: '/join/abc' }), shell);
  assert.equal(share(shell, {}, {}, { signedIn: false, path: '/' }), shell);
  for (const p of [
    '/',
    '/login',
    '/club',
    '/club/about',
    '/club/settings',
    '/gatherings',
    '/gatherings/X4x49scKHh',
    '/shelf',
    '/rankings',
    '/members',
    '/books/a-book',
    '/settings',
    '/me/books',
  ])
    assert.ok(OWN_DOOR.test(p), p);
  for (const p of ['/help', '/join/abc', '/votes', '/nope', '/auth', '/login/link', '/discover']) assert.ok(!OWN_DOOR.test(p), p);
});

test('on stoareads.com in the mode, a member opening /clubs/<id> gets the same held room (one header, Phase 1)', async () => {
  const { siteGateway } = await import('../src/worker.js');
  const { ONE_SITE_HEADER } = await import('../src/one-site.js');
  const now = Date.now();
  const row = { created_at: now - 1000, last_seen_at: now - 1000, club_id: 'c1' };
  const stmt = (sql) => {
    const found = /sessions?\b/i.test(sql) ? row : null;
    const b = { first: async () => found, all: async () => ({ results: [] }), run: async () => ({ results: [] }) };
    return { ...b, bind: () => b };
  };
  const DB = { prepare: stmt, batch: async () => [], exec: async () => {} };
  const ASSETS = {
    fetch: async (u) =>
      new URL(typeof u === 'string' || u instanceof URL ? u : u.url).pathname === '/'
        ? new Response(shell, { headers: { 'content-type': 'text/html' } })
        : new Response('nf', { status: 404 }),
  };
  const page = async (path, cookie) =>
    (
      await siteGateway(
        new Request(`https://stoareads.com${path}`, { headers: { [ONE_SITE_HEADER]: '1', ...(cookie ? { cookie } : {}) } }),
        { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app', ONE_SITE: 'on', ASSETS, DB },
        { waitUntil() {} },
      )
    ).text();
  const cookie = `${SESSION_COOKIE}=abc`;
  assert.ok((await page('/clubs/AbCdEfGh12', cookie)).includes(MEMBER_CLUB_FALLBACK));
  assert.ok((await page('/clubs/AbCdEfGh12/shelf', cookie)).includes(MEMBER_CLUB_FALLBACK));
  const settings = await page('/settings', cookie);
  assert.ok(
    settings.includes('<div class="hosted-first"><section class="narrow settings-page">') && !settings.includes('club-first'),
  );
  assert.ok(!(await page('/clubs/AbCdEfGh12')).includes('club-first'));
});

test("a club's own door asks for its mark with the shell and lets the hidden header logo wait (goal 6, cltbb.com)", async () => {
  const { withShare: share, DOOR_MARK_PRELOAD } = await import('../src/share.js');
  const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const card = { title: 'B', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'B' };
  const env = { SITE_URL: 'https://stoareads.com', HOME_CLUB: 'gkqfrNGynQ' };
  const door = share(shell, card, env, { signedIn: false, path: '/' });
  assert.equal(door.split(DOOR_MARK_PRELOAD).length, 2, 'one preload');
  assert.ok(door.indexOf(DOOR_MARK_PRELOAD) < door.indexOf('</head>'));
  assert.match(door, /<img src="\/api\/brand\/logo\.svg" loading="lazy"/);
  // The address the door's img asks for, so the preload is the answer it uses.
  const src = readFileSync(new URL('../public/signed-out.js', import.meta.url), 'utf8');
  assert.match(src, /class: 'auth-mark', src: '\/api\/brand\/icon\.svg'/);
  assert.match(DOOR_MARK_PRELOAD, /href="\/api\/brand\/icon\.svg"/);
  // Signed in, on stoareads.com itself, and off the door: the shell as it was.
  for (const [e, o] of [
    [env, { signedIn: true, path: '/' }],
    [{ SITE_URL: 'https://stoareads.com' }, { signedIn: false, path: '/' }],
    [env, { signedIn: false, path: '/help' }],
  ]) {
    const html = share(shell, card, e, o);
    assert.ok(!html.includes(DOOR_MARK_PRELOAD), JSON.stringify(o));
    assert.ok(!html.includes('loading="lazy"'), JSON.stringify(o));
  }
});

test("a club's own door, signed out, leaves the page sheets for after the sign-in is drawn (goal 6, cltbb.com)", async () => {
  const { withShare: share, LATER_CSS } = await import('../src/share.js');
  const shell = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const card = { title: 'B', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'B' };
  const env = { SITE_URL: 'https://stoareads.com', HOME_CLUB: 'gkqfrNGynQ' };
  const sheet = (f) => `<link rel="stylesheet" href="/${f}" />`;
  const door = share(shell, card, env, { signedIn: false, path: '/' });
  for (const f of LATER_CSS) assert.ok(!door.includes(sheet(f)), f);
  assert.ok(door.includes(sheet('styles.css')), 'styles.css stays');
  // Signed in, and off the door: as before.
  for (const o of [
    { signedIn: true, path: '/' },
    { signedIn: false, path: '/help' },
  ]) {
    const html = share(shell, card, env, o);
    for (const f of LATER_CSS) assert.ok(html.includes(sheet(f)), `${f} ${JSON.stringify(o)}`);
  }
});

test('the Node server draws the named club row in the first paint, as the Worker does (R3-19)', async () => {
  const { readFileSync } = await import('node:fs');
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(server, /clubHoldAt\(db, request, ownHoldPath\(siteEnv, path\), Date\.now\(\), siteEnv\.HOME_CLUB \|\| null\)/);
  assert.match(server, /clubName: hold\?\.name \|\| '',\s*clubLogo: Boolean\(hold\?\.logo\),/);
});

test("a club's own address draws its own row for a member on its club pages, with its labels (R3-19b, cltbb)", async () => {
  const { clubNavHold, roomLabelsFor, ownHoldPath, OWN_ROW, clubHoldAt } = await import('../src/share.js');
  const home = { ...env, HOME_CLUB: 'c1' };
  const opts = {
    signedIn: true,
    clubMember: true,
    clubName: 'Books & $& Bourbon',
    clubLabels: { home: 'Porch', shelf: 'Stacks' },
  };
  for (const path of ['/', '/gatherings', '/shelf', '/club/about', '/members', '/books/x']) {
    const out = withShare(shell, card, home, { ...opts, path });
    assert.ok(out.includes('club-nav-hold club-nav-own'), path);
    // The row app.js draws there: the rooms alone (the header carries the name, R3-58), no masthead or facts line,
    // rooms by the club's labels.
    assert.ok(out.includes('<div class="club-nav-inner"><div class="club-rooms">'), path);
    assert.ok(!out.includes('club-nav-name'), path);
    assert.ok(!out.includes('club-mast-kick') && !out.includes('club-mast-facts'), path);
    // "Porch" is the old default and reads as unset, as public/brand.js labels() reads it.
    assert.ok(
      out.includes(
        '<span class="club-room">Home</span><span class="club-room">Gatherings</span><span class="club-room">Stacks</span>',
      ),
      path,
    );
  }
  for (const path of ['/settings', '/me/shelf', '/discover'])
    assert.ok(!withShare(shell, card, home, { ...opts, path }).includes('club-nav-hold'), path);
  // No name (a session on another club), no session, or signed out: nothing is drawn.
  assert.ok(!withShare(shell, card, home, { ...opts, clubName: '', path: '/' }).includes('club-nav-hold'));
  assert.ok(!withShare(shell, card, home, { signedIn: false, path: '/' }).includes('club-nav-hold'));
  assert.ok(OWN_ROW.test('/') && !OWN_ROW.test('/for-you'));
  assert.equal(ownHoldPath(home, '/'), '/club');
  assert.equal(ownHoldPath(env, '/'), '/');
  assert.deepEqual(roomLabelsFor(env, { gatherings: 'Meetups' }), {
    home: 'Home',
    gatherings: 'Meetups',
    shelf: 'Shelf',
    wall: 'Read together',
  });
  // stoareads.app's masthead row keeps its shape, and now its rooms take the club's labels too.
  const hosted = clubNavHold('X', { labels: { shelf: 'Stacks' } });
  assert.ok(hosted.includes('club-mast-kick') && hosted.includes('>Stacks<') && !hosted.includes('club-nav-own'));
  // The read names the home club, so a session open on another club holds nothing by name.
  const now = 1_800_000_000_000;
  const row = { created_at: now - 1000, last_seen_at: now - 1000, club_id: 'c2', name: 'Other', logo: 0, labels: null };
  const req = new Request('https://cltbb.test/', { headers: { cookie: `${SESSION_COOKIE}=abc` } });
  assert.deepEqual(await clubHoldAt({ first: async () => row }, req, '/club', now, 'c1'), {
    name: '',
    logo: false,
    club: 'c2',
    labels: {},
  });
  const mine = { ...row, club_id: 'c1', name: 'B&B', labels: '{"shelf":"Stacks"}' };
  assert.deepEqual(await clubHoldAt({ first: async () => mine }, req, '/club', now, 'c1'), {
    name: 'B&B',
    logo: false,
    club: 'c1',
    labels: { shelf: 'Stacks' },
  });
});

test('the held own-address row needs no masthead room (R3-19b)', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.club-nav-hold\.club-nav-own \{\s*min-height: 0;\s*\}/);
  const club = readFileSync(new URL('../public/styles-club.css', import.meta.url), 'utf8');
  assert.match(club, /\.club-nav-hold\.club-nav-own/);
});

test('a club’s own address marks its page from the first paint, and its brand name stays on the narrowest phones (Vera A, #535)', async () => {
  const { markOwnClub } = await import('../src/share.js');
  const own = withShare(shell, card, { ...env, HOME_CLUB: 'x' }, { signedIn: true, clubMember: true, path: '/' });
  assert.ok(own.includes('<html lang="en" class="own-club">'));
  assert.ok(!withShare(shell, card, env, { signedIn: true, clubMember: true, path: '/club' }).includes('own-club'));
  assert.equal(markOwnClub('<html lang="en">', {}), '<html lang="en">');
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 360px\) \{\n {2}:root:not\(\.own-club\) \.brand span \{\n {4}display: none;/);
  assert.match(css, /\.own-club \.brand span \{\n {4}overflow: hidden;\n {4}text-overflow: ellipsis;\n {4}white-space: nowrap;/);
  const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(worker, /markOwnClub\(holdSerif\(await shell\.clone\(\)\.text\(\), siteEnv\), siteEnv\)/);
});
