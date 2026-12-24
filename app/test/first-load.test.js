// First-visit weight (sprint-6/speed-app, "first-visit weight"): the code every app page loads before it draws is
// app.js and its static imports. Code only some pages need is imported when the page opens, not on every first visit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { collectionAddress, knownPath } from '../public/routes.js';
import * as page from '../public/collections-page.js';
import {
  CLUB_PRELOADS,
  EXPLORE_PRELOADS,
  ROUTE_PRELOADS,
  SIGNED_OUT_PRELOADS,
  readAhead,
  signedOutPreload,
  withShare,
} from '../src/share.js';
import { oneSiteShell } from '../src/one-site.js';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url));

/** app.js and every module it imports statically, as index.html preloads them. */
function firstLoad(from = 'app.js') {
  const seen = new Set();
  const walk = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of pub(f)
      .toString('utf8')
      .matchAll(/^(?:import|export)[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/gms))
      walk(posix.normalize(posix.join(posix.dirname(f), m[1])));
  };
  walk(from);
  return seen;
}

test('collection, onboarding, Taste, club and Explore code is not on the first load', () => {
  const load = firstLoad();
  for (const f of [
    'collections-page.js',
    'collections/collections.mjs',
    'onboarding/onboarding.js',
    'onboarding/stars.js',
    // Step 2: a club's pages, and Explore.
    'club-pages.js',
    'gatherings.js',
    'shelf.js',
    'rounds.js',
    'talk.js',
    'wall.js',
    'explore.js',
    // Step 10: the signed-out pages and the ways in.
    'signed-out.js',
    'invite.js',
  ])
    assert.ok(!load.has(f), `${f} is loaded before every page`);
});

test('the first load stays under its brotli budget', () => {
  let bytes = 0;
  for (const f of firstLoad()) bytes += brotliCompressSync(pub(f)).length;
  // 184 KB before step 1 (Nov 14), 155 KB after it, 104 KB after step 2, 76 KB after step 10, 80 KB by #496, 76.5 KB
  // once Settings' card and the device shelf left it. Lower this as each step
  // lands; never raise it without a measured reason. 80.25 KB with .com's bottom bar: mobile.js marks its
  // current place on router moves, +115 B brotli over a first load that sat 12 B under 80 KB. 80.31 KB when Your clubs
  // to a club stopped leaving the old page under the club's row (R3-107, Dec 3): setHeader clears it, +66 B. 80.34 KB
  // for "Each reads their own" (owner, Dec 9): Club settings' lazy loader and Home's "Next round" card check, +21 B; the
  // section and the card themselves load later (read-format.js, rounds.js).
  assert.ok(bytes < 80.34 * 1024, `first load is ${Math.round(bytes / 1024)} KB brotli`);
});

test('collectionAddress lives in routes.js, and collections-page.js still offers it', () => {
  assert.equal(page.collectionAddress, collectionAddress);
  assert.deepEqual(collectionAddress('/collection/the-stoics/'), { kind: 'collection', slug: 'the-stoics', page: 1 });
  // The page list keeps its rule: page numbers on collections only.
  assert.ok(knownPath('/collection/the-stoics'));
  assert.ok(knownPath('/collection/picks/page/2'));
  assert.ok(knownPath('/collection/the-stoics/'));
  assert.ok(!knownPath('/best/2026/page/2'));
  assert.ok(!knownPath('/collection/long-reads'));
});

test('a club page preloads exactly the club code the first load leaves out', () => {
  const base = firstLoad();
  const club = [...firstLoad('club-pages.js')].filter((f) => !base.has(f));
  assert.deepEqual([...CLUB_PRELOADS].sort(), club.sort());
  for (const f of CLUB_PRELOADS) assert.match(pub('sw.js').toString('utf8'), new RegExp(`'/${f.replace('.', '\\.')}'`), f);
});

test('the signed-out pages preload exactly the code the first load leaves out', () => {
  const base = firstLoad();
  const out = [...firstLoad('signed-out.js')].filter((f) => !base.has(f));
  assert.deepEqual([...SIGNED_OUT_PRELOADS].sort(), out.sort());
  for (const f of SIGNED_OUT_PRELOADS) assert.match(pub('sw.js').toString('utf8'), new RegExp(`'/${f.replace('.', '\\.')}'`), f);
});

test('the shell preloads the signed-out pages with no session, and signed in only on a way-in page', () => {
  assert.equal(signedOutPreload({ signedIn: false, path: '/clubs/abc' }), true);
  assert.equal(signedOutPreload({ signedIn: false, path: '/' }), true);
  for (const path of [
    '/join/abc',
    '/unsubscribe',
    '/unsubscribe/abc',
    '/login/link',
    '/save/meditations',
    '/save',
    '/read/x',
    '/finished/x',
    '/clubs/new',
    '/auth',
  ])
    assert.equal(signedOutPreload({ signedIn: true, path }), true, path);
  for (const path of ['/clubs/abc', '/clubs/abc/gatherings', '/settings', '/club', '/taste', '/saved', '/reader'])
    assert.equal(signedOutPreload({ signedIn: true, path }), false, path);
  const shell = pub('index.html').toString('utf8');
  const card = { title: 't', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 's' };
  const tag = '<link rel="modulepreload" href="/signed-out.js" />';
  assert.ok(withShare(shell, card, {}, { signedIn: false, path: '/' }).includes(tag));
  assert.ok(!withShare(shell, card, {}, { signedIn: true, clubMember: true, path: '/club' }).includes(tag));
  // The module loads through outMod, once, with the shell's parts handed over as it does.
  const app = pub('app.js').toString('utf8');
  assert.match(
    app,
    /const outMod = once\(\(\) => import\('\.\/signed-out\.js'\)\.then\(\(m\) => \(m\.wire\(outShell\(\)\), m\)\)\);/,
  );
  assert.doesNotMatch(app, /from '\.\/signed-out\.js'/);
  // A member's page never loads it on the way: Explore asks for it beside explore.js, only on its own pages.
  assert.doesNotMatch(app, /const pages = \{[^}]*outMod/);
  assert.match(app, /const \[\{ signInForms \}, explore\] = await Promise\.all\(\[outMod\(\), exploreMod\(\)\]\);/);
});

test('the shell preloads the club code for a member on a club page only', () => {
  const shell = pub('index.html').toString('utf8');
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const has = (html) => html.includes('<link rel="modulepreload" href="/club-pages.js" />');
  const app = { SITE_URL: 'https://stoareads.com' };
  assert.ok(has(withShare(shell, card, app, { signedIn: true, clubMember: true, clubName: 'Elm', path: '/club' })));
  assert.ok(!has(withShare(shell, card, app, { signedIn: true, clubMember: false, path: '/settings' })), 'not on Settings');
  assert.ok(!has(withShare(shell, card, app, { signedIn: false, path: '/club' })), 'not signed out');
  // A club's own address opens on its Porch; a self-hosted Stoa is one club.
  const door = { SITE_URL: 'https://stoareads.com', HOME_CLUB: 'x' };
  assert.ok(has(withShare(shell, card, door, { signedIn: true, path: '/' })));
  assert.ok(!has(withShare(shell, card, door, { signedIn: false, path: '/' })));
  assert.ok(has(withShare(shell, card, {}, { signedIn: true, path: '/' })));
  // Once, in the head, after the shell's own preloads.
  const html = withShare(shell, card, door, { signedIn: true, path: '/' });
  assert.equal(html.split('href="/club-pages.js"').length, 2);
  assert.ok(html.indexOf('href="/club-pages.js"') < html.indexOf('</head>'));
});

test('pages outside a club draw covers from cover.js, never through the club shelf', () => {
  const base = firstLoad();
  for (const f of ['lobby.js', 'discover.js', 'reading.js', 'taste.js', 'welcome.js', 'society.js', 'rankings.js']) {
    const extra = [...firstLoad(f)].filter((m) => !base.has(m));
    assert.ok(!extra.includes('shelf.js'), `${f} loads the club shelf`);
  }
  assert.match(pub('taste.js').toString('utf8'), /import\('\.\/cover\.js'\)/);
});

test('the shell asks for /api/config, and /api/me when signed in, before app.js runs', () => {
  const shell = pub('index.html').toString('utf8');
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const env = { SITE_URL: 'https://stoareads.com' };
  const asks = (html) =>
    html
      .match(/<script src="[^"]*\/early\.js" async fetchpriority="high" data-ask="([^"]*)"><\/script>/)?.[1]
      .replaceAll('&amp;', '&')
      .split(' ');
  const inn = withShare(shell, card, env, { signedIn: true, clubMember: true, clubName: 'Elm', path: '/club' });
  assert.deepEqual(asks(inn), ['/api/config', '/api/brand?lite=1', '/api/brand?scope=club&lite=1', '/api/me']);
  // Real fetches from a script, not link preloads: WebKit never uses a fetch preload and asks again (Vera B, site #539).
  assert.doesNotMatch(inn, /as="fetch"/);
  // Ahead of the stylesheets, async, so it never waits for them; once.
  assert.ok(inn.indexOf('/early.js') < inn.indexOf('<link rel="stylesheet"'));
  assert.equal(inn.split('/early.js').length, 2);
  const out = withShare(shell, card, env, { signedIn: false, path: '/' });
  assert.deepEqual(asks(out), ['/api/config', '/api/brand?lite=1', '/api/brand?scope=club&lite=1'], 'signed out: no /api/me');
  // One site: the tag is filled in whichever way round the shell is rewritten (src/worker.js).
  assert.ok(asks(withShare(oneSiteShell(shell, 'v1'), card, env, { signedIn: true, path: '/settings' })).includes('/api/me'));
  assert.match(
    oneSiteShell(withShare(shell, card, env, { signedIn: true, path: '/settings' }), 'v1'),
    /src="\/_app\/v1\/early\.js" async fetchpriority="high" data-ask="/,
  );
  // The pages that sign in first never read /api/me, so it isn't asked for there.
  const looks = ['/api/config', '/api/brand?lite=1', '/api/brand?scope=club&lite=1'];
  assert.deepEqual(readAhead({ signedIn: true, path: '/login' }), looks);
  assert.deepEqual(readAhead({ signedIn: true, path: '/join/AbC' }), looks);
  assert.deepEqual(readAhead({ signedIn: true, path: '/settings' }), [...looks, '/api/me']);
  // The brand reads are the ones loadBrand() makes.
  assert.match(pub('brand.js').toString('utf8'), /: \['\/api\/brand\?lite=1', '\/api\/brand\?scope=club&lite=1'\]/);
  // The same list as the app's own (public/app.js SIGNS_IN).
  const app = pub('app.js')
    .toString('utf8')
    .match(/const SIGNS_IN = (\/.*\/);/)[1];
  assert.equal(
    pub('../src/share.js')
      .toString('utf8')
      .match(/const SIGNS_IN = (\/.*\/);/)[1],
    app,
  );
  assert.match(pub('sw.js').toString('utf8'), /'\/early\.js'/);
});

test('early.js asks only for what its tag lists, once, and api() takes each answer once, by path and club header', async () => {
  const src = pub('early.js').toString('utf8');
  const asked = [];
  const w = {};
  const run = (ask, win = w) =>
    new Function('document', 'window', 'fetch', src)(
      { currentScript: { dataset: { ask } } },
      win,
      (u, init) => (asked.push([u, init.credentials]), Promise.resolve({ ok: true, u })),
    );
  run('/api/config /api/me https://evil.example/x //evil.example/y');
  assert.deepEqual(asked, [
    ['/api/config', 'same-origin'],
    ['/api/me', 'same-origin'],
  ]);
  // Every read the shell lists is one early.js asks for, the club's brand (?scope=club&lite=1) included.
  const every = [];
  new Function('document', 'window', 'fetch', src)(
    { currentScript: { dataset: { ask: readAhead({ signedIn: true, path: '/settings' }).join(' ') } } },
    {},
    (u) => (every.push(u), Promise.resolve({})),
  );
  assert.deepEqual(every, readAhead({ signedIn: true, path: '/settings' }));
  run('/api/config', w); // a second run never asks again
  assert.equal(asked.length, 2);
  const late = {};
  late.__stoaEarly = {}; // app.js asked first
  run('/api/config', late);
  assert.equal(asked.length, 2);

  const { early } = await import('../public/ui.js');
  assert.equal((await early('/api/config', w)).u, '/api/config');
  assert.equal(early('/api/config', w), null, 'taken once');
  assert.equal(early('/api/brand', w), null);
  const ui = pub('ui.js').toString('utf8');
  // A read with a club header takes only an answer kept under that header (test/club-reads-ahead.test.js).
  assert.match(
    ui,
    /method === 'GET' && body === undefined \? early\(headers\[CLUB_HEADER\] \? `\$\{headers\[CLUB_HEADER\]\} \$\{path\}` : path\) : null;/,
  );
  // The deadline still holds: an early answer that stalls is let go, and the aborted fetch says it took too long.
  assert.match(
    ui,
    /Promise\.race\(\[ahead, new Promise\(\(ok\) => abort\?\.signal\.addEventListener\('abort', \(\) => ok\(null\)\)\)\]\)/,
  );
  assert.match(ui, /credentials: 'same-origin'/);
});

test('Your taste preloads its code with the shell, signed in, and its read starts with it', () => {
  const base = firstLoad();
  const want = [...new Set([...firstLoad('taste.js'), ...firstLoad('welcome.js')])].filter((f) => !base.has(f));
  assert.deepEqual([...ROUTE_PRELOADS['/taste']].sort(), want.sort());
  for (const f of ROUTE_PRELOADS['/taste'])
    assert.match(pub('sw.js').toString('utf8'), new RegExp(`'/${f.replace(/\./g, '\\.')}'`), f);
  const shell = pub('index.html').toString('utf8');
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const env = { SITE_URL: 'https://stoareads.com' };
  const tag = '<link rel="modulepreload" href="/taste/taste.js" />';
  const html = withShare(shell, card, env, { signedIn: true, path: '/taste' });
  assert.equal(html.split(tag).length, 2);
  assert.ok(html.indexOf(tag) < html.indexOf('</head>'));
  assert.ok(withShare(shell, card, env, { signedIn: true, path: '/taste/' }).includes(tag));
  assert.ok(!withShare(shell, card, env, { signedIn: false, path: '/taste' }).includes(tag), 'not signed out');
  assert.ok(!withShare(shell, card, env, { signedIn: true, path: '/settings' }).includes(tag), 'not elsewhere');
  // The page takes the router's read, and asks for welcome.js at the same time.
  assert.match(
    pub('taste.js').toString('utf8'),
    /await Promise\.all\(\[ahead \|\| api\('GET', '\/api\/me\/taste'\), import\('\.\/welcome\.js'\)\]\)/,
  );
});

test("Explore's module and its list come with the shell on a hosted Stoa, signed in or out (goal 6)", () => {
  const shell = pub('index.html').toString('utf8');
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const hosted = { SITE_URL: 'https://stoareads.com' };
  const tag = (f) => `<link rel="modulepreload" href="/${f}" />`;
  const asks = (html) =>
    html
      .match(/data-ask="([^"]*)"/)[1]
      .replaceAll('&amp;', '&')
      .split(' ');
  for (const signedIn of [false, true]) {
    const page = withShare(shell, card, hosted, { signedIn, path: '/explore' });
    for (const f of ['explore.js', 'invite.js', 'signed-out.js']) assert.equal(page.split(tag(f)).length, 2, `${f} once`);
    assert.ok(asks(page).includes('/api/explore'));
    const one = withShare(shell, card, hosted, { signedIn, path: '/explore/AbC123' });
    assert.ok(one.includes(tag('explore.js')));
    assert.ok(!asks(one).includes('/api/explore'), 'one club reads its own address');
  }
  // Not on a club's own address or a self-hosted Stoa (app.js draws Explore only with config.site && !config.home).
  for (const env of [{ ...hosted, HOME_CLUB: 'x' }, {}]) {
    const page = withShare(shell, card, env, { signedIn: false, path: '/explore' });
    assert.ok(!page.includes(tag('explore.js')) && !asks(page).includes('/api/explore'));
  }
  // explore.js imports past app.js's own are in the list.
  const src = pub('explore.js').toString('utf8');
  for (const m of src.matchAll(/^import .* from '\.\/([^']+)';$/gm))
    if (['invite.js'].includes(m[1])) assert.ok(EXPLORE_PRELOADS.includes(m[1]), m[1]);
  assert.equal(new URL('/api/explore', 'https://x').pathname, '/api/explore');
  assert.match(src, /api\('GET', `\/api\/explore\$\{q \?/);
});

test('the early reads are asked for at high priority, and Explore signed out leaves the page sheets for later (goal 6)', async () => {
  const shell = pub('index.html').toString('utf8');
  const card = { title: 'Stoa', description: 'd', image: 'i', imageAlt: 'a', url: 'u', siteName: 'Stoa' };
  const hosted = { SITE_URL: 'https://stoareads.com' };
  const { LATER_CSS } = await import('../src/share.js');
  const sheet = (f) => `<link rel="stylesheet" href="/${f}" />`;
  // Every page's early.js, wherever it is served.
  for (const [env, o] of [
    [hosted, { signedIn: false, path: '/explore' }],
    [hosted, { signedIn: true, path: '/' }],
    [
      { ...hosted, HOME_CLUB: 'x' },
      { signedIn: false, path: '/' },
    ],
    [{}, { signedIn: false, path: '/' }],
  ])
    assert.match(withShare(shell, card, env, o), /<script src="[^"]*\/early\.js" async fetchpriority="high" data-ask=/);
  const out = withShare(shell, card, hosted, { signedIn: false, path: '/explore' });
  for (const f of LATER_CSS) assert.ok(!out.includes(sheet(f)), f);
  assert.ok(out.includes(sheet('styles.css')), 'styles.css stays');
  // app.js puts them back once the page is drawn (pageCss), for every sheet LATER_CSS names.
  const app = pub('app.js').toString('utf8');
  for (const f of LATER_CSS) assert.ok(app.includes(`'${f}'`), f);
  // Signed in, another page, a club's own address: the sheets stay as they were.
  for (const [env, o] of [
    [hosted, { signedIn: true, path: '/explore' }],
    [hosted, { signedIn: false, path: '/explore/AbC123' }],
    [hosted, { signedIn: false, path: '/discover' }],
    [
      { ...hosted, HOME_CLUB: 'x' },
      { signedIn: false, path: '/explore' },
    ],
  ]) {
    const html = withShare(shell, card, env, o);
    for (const f of LATER_CSS) assert.ok(html.includes(sheet(f)), `${f} ${JSON.stringify(o)}`);
  }
});

test('the device shelf and the reading-page card come only when needed, not with every first load', () => {
  const load = firstLoad();
  for (const f of ['device-shelf.js', 'reading-page.js']) assert.ok(!load.has(f), `${f} is loaded before every page`);
  const html = pub('index.html').toString('utf8');
  assert.doesNotMatch(html, /modulepreload" href="\/(?:device-shelf|reading-page)\.js"/);
  const app = pub('app.js').toString('utf8');
  // Fetched only when this browser holds something for it, under device-shelf.js's own names.
  assert.match(
    app,
    /!shelfAsked && deviceShelfHere\(\)\) \{\s*shelfAsked = true;\s*const \{ deviceShelfStep \} = await import\('\.\/device-shelf\.js'\);/,
  );
  const shelf = pub('device-shelf.js').toString('utf8');
  assert.match(shelf, /export const KEY = 'stoa:kept';/);
  assert.match(shelf, /export const CHOSE = 'stoa:keep-shelf';/);
  assert.match(app, /localStorage\.getItem\('stoa:kept'\) \|\| sessionStorage\.getItem\('stoa:keep-shelf'\)/);
});

test("the club sheet still styles Settings' card, now that reading-page.js is a lazy import (Forge, #501)", () => {
  const club = pub('styles-club.css').toString('utf8');
  for (const sel of ['.page-card .segmented', '.prefixed', '.handle-form .hint']) assert.ok(club.includes(sel), sel);
});
