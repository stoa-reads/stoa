import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  IMMUTABLE,
  ONE_SITE_HEADER,
  ONE_SITE_PREFIX,
  oneSiteAsset,
  oneSiteFile,
  oneSitePrivate,
  oneSiteShell,
} from '../src/one-site.js';
import { ASSET_VERSION } from '../src/asset-version.js';
import { assetVersion, moduleText } from '../scripts/asset-version.js';
import { knownPath, oneSitePage } from '../public/routes.js';
import worker, { siteGateway } from '../src/worker.js';

// One site, step 1, pages and files (sprint-4/ONE-SITE-PLAN.md, classes B and D). Ships with ONE_SITE "off": through
// the binding, anything outside /api/ is a 404 exactly as before, and stoareads.app never serves /_app/ at all.

const SITE = 'https://stoareads.com';
const APP = 'https://stoareads.app';
const pub = (f) => new URL(`../public${f}`, import.meta.url);
const shell = readFileSync(pub('/index.html'), 'utf8');

const TYPES = { js: 'text/javascript', css: 'text/css', json: 'application/json', woff2: 'font/woff2', html: 'text/html' };
/** public/ as the ASSETS binding: a file, or 404. */
const ASSETS = {
  asked: [],
  async fetch(input) {
    const path = new URL(typeof input === 'string' || input instanceof URL ? input : input.url).pathname;
    this.asked.push(path);
    const file = path === '/' ? '/index.html' : path;
    if (!existsSync(pub(file))) return new Response('Not found', { status: 404 });
    return new Response(readFileSync(pub(file)), {
      headers: { 'content-type': TYPES[file.split('.').pop()] || 'application/octet-stream', etag: '"x"' },
    });
  },
};
const sqlite = new DatabaseSync(':memory:');
const DB = {
  prepare(sql) {
    const run = (args) => {
      const st = sqlite.prepare(sql);
      return /^\s*(select|with|pragma)/i.test(sql) ? { results: st.all(...args) } : (st.run(...args), { results: [] });
    };
    const bound = (args) => ({
      all: async () => run(args),
      run: async () => run(args),
      first: async () => run(args).results[0] ?? null,
    });
    return { ...bound([]), bind: (...args) => bound(args) };
  },
  batch: async (list) => Promise.all(list.map((s) => s.run())),
  exec: async (sql) => sqlite.exec(sql),
};
const env = (flag, extra = {}) => ({ SITE_URL: SITE, APP_URL: APP, ONE_SITE: flag, ASSETS, DB, ...extra });
const ctx = { waitUntil() {} };
const one = (path, { flag = 'on', header = true, method = 'GET', headers = {}, extra = {} } = {}) =>
  siteGateway(
    new Request(`${SITE}${path}`, { method, headers: { ...headers, ...(header ? { [ONE_SITE_HEADER]: '1' } : {}) } }),
    env(flag, extra),
    ctx,
  );

test('the page list: the app’s own pages only, never an address the site draws itself', () => {
  for (const p of [
    '/login',
    '/login/link',
    '/signup',
    '/recover',
    '/reset-password',
    '/confirm-email',
    '/auth',
    '/help',
    '/settings',
  ])
    assert.equal(oneSitePage(p), true, p);
  for (const p of [
    '/settings/reading',
    '/welcome',
    '/welcome/loved',
    '/me/edit',
    '/me/import',
    '/@ana',
    '/save/the-scout-mindset',
  ])
    assert.equal(oneSitePage(p), true, p);
  for (const p of ['/join', '/join/AbC123', '/read/x', '/finished/x', '/explore', '/explore/abc', '/save', '/login/', '/for-you'])
    assert.equal(oneSitePage(p), true, p);
  assert.equal(oneSitePage(`/unsubscribe/${'a'.repeat(32)}`), true);
  assert.equal(oneSitePage('/unsubscribe'), true, 'the emailed link with the token after #');
  // A book of yours that isn't on Stoa's shelf, from .com's My books (Iris, 00:33 UTC Nov 13).
  assert.equal(oneSitePage('/me/books/AbC123'), true);
  // The site's own pages (class A), which the app also has an address for.
  for (const p of ['/', '/discover', '/society', '/taste', '/me', '/me/books', '/start', '/home'])
    assert.equal(oneSitePage(p), false, p);
  // A club's short addresses are never pages on stoareads.com: there they live under /clubs/<id> (one-site-clubs test).
  for (const p of ['/club', '/shelf', '/gatherings', '/books/abc', '/members', '/rankings', '/votes/abc'])
    assert.equal(oneSitePage(p), false, p);
  // Listed shape but no such page, and files.
  for (const p of [
    '/settings/nope',
    '/me/editor',
    '/welcome/x',
    '/unsubscribe/short',
    '/for-you/x',
    '/app.js',
    '/_app/app.js',
    '/api/me',
  ])
    assert.equal(oneSitePage(p), false, p);
  // Everything on the list is a page the app really has.
  for (const p of ['/login', '/settings', '/me/edit']) assert.equal(knownPath(p), true);
});

test('off, or no header: the binding answers 404 outside /api/ and never touches a file', async () => {
  ASSETS.asked.length = 0;
  for (const [flag, header] of [
    ['off', true],
    ['off', false],
    ['on', false],
    ['canary', false],
    ['nonsense', true],
  ])
    for (const path of ['/login', '/settings', '/_app/app.js', '/_app/styles.css', '/']) {
      const res = await one(path, { flag, header });
      assert.equal(res.status, 404, `${flag} ${header} ${path}`);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }
  assert.deepEqual(ASSETS.asked, []);
});

test('stoareads.app and a club’s own address never serve /_app/ files, whatever the header', async () => {
  const res = await worker.fetch(new Request(`${APP}/_app/app.js`, { headers: { [ONE_SITE_HEADER]: '1' } }), env('canary'), ctx);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type') || '', /text\/html/, 'the app’s own not-found page, not the script');
  // In "on" every page address on stoareads.app goes to stoareads.com (one-rescue.js): its home, never the script.
  const on = await worker.fetch(new Request(`${APP}/_app/app.js`, { headers: { [ONE_SITE_HEADER]: '1' } }), env('on'), ctx);
  assert.equal(on.status, 302);
  assert.equal(on.headers.get('location'), `${SITE}/`);
});

test('in the mode, one of the app’s pages is the shell with its files under /_app, never cached', async () => {
  for (const flag of ['on', 'canary']) {
    const res = await one('/settings', { flag, headers: { cookie: 'stoa_session=x' } });
    assert.equal(res.status, 200, flag);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('etag'), null);
    assert.match(res.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    const html = await res.text();
    const at = `/_app/${ASSET_VERSION}`;
    assert.ok(html.includes(`<meta name="stoa-base" content="${at}" />`));
    assert.ok(html.includes(`<script type="module" src="${at}/app.js"></script>`));
    assert.ok(html.includes(`<link rel="stylesheet" href="${at}/styles.css" />`));
    // Every modulepreload is at this build's address too.
    const preloads = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(preloads.length >= 20); // the first page's modules; the rest load when first opened (speed, Nov 13 and 14)
    for (const u of preloads) assert.ok(u.startsWith(`${at}/`), u);
    // The app's manifest gives way to stoareads.com's own (Home Screen, for phone notifications on iPhone).
    assert.deepEqual(
      [...html.matchAll(/rel="manifest" href="([^"]+)"/g)].map((m) => m[1]),
      ['/manifest.webmanifest'],
    );
    // No link to a file is left at the root, where it would be one of the site's own files or nothing.
    // Fonts are the exception: .com's own /fonts/ serves the same files (R3-109).
    const left = [...html.matchAll(/\b(?:href|src)="(\/[^"]*)"/g)]
      .map((m) => m[1])
      .filter((u) => !/^\/(_app|api|fonts)\//.test(u) && u !== '/manifest.webmanifest');
    assert.deepEqual(
      left.filter((u) => /\.[a-z0-9]+(\?|$)/.test(u)),
      [],
    );
  }
});

test('in the mode, any other address is 404 through the binding: the site answers its own pages', async () => {
  for (const path of [
    '/',
    '/discover',
    '/me/books',
    '/club',
    '/shelf',
    '/books/abc',
    '/nope',
    '/index.html',
    '/app.js',
    '/sw.js',
  ])
    assert.equal((await one(path)).status, 404, path);
  assert.equal((await one('/settings', { method: 'POST' })).status, 404);
});

test('in the mode, /for-you is the shell (canary run 2: it was a 404); without the mode it is still a 404', async () => {
  const res = await one('/for-you', { headers: { cookie: 'stoa_session=x' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.ok((await res.text()).includes(`<script type="module" src="/_app/${ASSET_VERSION}/app.js"></script>`));
  assert.equal((await one('/for-you', { flag: 'off' })).status, 404);
  assert.equal((await one('/for-you', { header: false })).status, 404);
  assert.equal((await one('/for-you/x')).status, 404);
});

test('/_app/<file> is that file from public/, with the security headers; the shell, the service worker and odd paths are refused', async () => {
  const js = await one('/_app/app.js');
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.equal(js.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await js.text(), readFileSync(pub('/app.js'), 'utf8'));
  assert.equal((await one('/_app/library/shelf/shelf.js')).status, 200);
  assert.equal((await one('/_app/fonts/inter.woff2')).status, 200);
  for (const path of [
    '/_app/',
    '/_app',
    '/_app/index.html',
    '/_app/sw.js',
    '/_app/nope.js',
    '/_app/api/me',
    '/_app/../src/worker.js',
    '/_app/%2e%2e/secret.js',
    '/_app//app.js',
    '/_app/_app/app.js',
    '/_app/.env',
    '/_app/app',
  ])
    assert.equal((await one(path)).status, 404, path);
  for (const f of ['/app.js', '/a/b.css', '/library/shelf/shelf.js']) assert.equal(oneSiteFile(`${ONE_SITE_PREFIX}${f}`), f);
  for (const f of ['/app.js', '/_appx/app.js']) assert.equal(oneSiteFile(f), null);
});

test('every file the shell and its scripts ask for by root path exists, so it resolves under /_app too', () => {
  const html = oneSiteShell(shell);
  const files = [...html.matchAll(/\b(?:href|src)="\/_app(\/[^"?#]+)/g)].map((m) => m[1]);
  assert.ok(files.length > 30);
  for (const f of files) assert.ok(existsSync(pub(f)), f);
});

test('the scripts and styles reach their own files through the base, never by a bare root path', () => {
  const css = readFileSync(pub('/styles.css'), 'utf8');
  // Fonts are relative to the stylesheet, so /_app/styles.css finds /_app/fonts/; only the one-site faces name .com's
  // own /fonts/ (R3-109), which holds the same files.
  const rooted = [...css.matchAll(/url\(\s*['"]?(\/[^'")]+)/g)].map((m) => m[1]);
  for (const u of rooted) assert.match(u, /^\/fonts\/(newsreader|public-sans)-latin-[0-9]+-(normal|italic)\.woff2$/, u);
  for (const [file, json] of [
    ['/discover-search.js', '/search/books.json'],
    ['/home-top.js', '/collections/home-rows.json'],
    ['/welcome.js', '/onboarding/rate-books.json'],
  ])
    assert.ok(readFileSync(pub(file), 'utf8').includes(`fetch(asset('${json}'))`), file);
  const app = readFileSync(pub('/app.js'), 'utf8');
  // No script names an image, icon or font of the app's by a bare root path.
  for (const f of ['app.js', 'welcome.js', 'home-top.js', 'discover-search.js', 'lobby.js', 'explore.js', 'help.js', 'me.js']) {
    const src = readFileSync(pub(`/${f}`), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(src, /(?<!asset\()[`'"]\/(img|icons|fonts)\//, f);
  }
  // No service worker from stoareads.com, and an address that isn't the shell's is a full page load.
  assert.match(app, /if \(!BASE && 'serviceWorker' in navigator/);
  assert.match(app, /if \(BASE && !oneSitePage\(address\)\) return location\.replace\(/);
  assert.match(
    app,
    /function leavesShell\(path\) \{\s*if \(!BASE\) return false;[\s\S]*?if \(oneSitePage\(to\.pathname\)\) return false;/,
  );
  assert.match(readFileSync(pub('/base.js'), 'utf8'), /meta\[name="stoa-base"\]/);
});

test('an answer that sets a cookie is private, no-store even when the route called it public (Forge, app #292)', () => {
  const pub1 = oneSitePrivate(new Response('x', { headers: { 'cache-control': 'public, max-age=60' } }));
  assert.equal(pub1.headers.get('cache-control'), 'public, max-age=60');
  const withCookie = oneSitePrivate(
    new Response('x', { headers: { 'cache-control': 'public, max-age=60', 'set-cookie': 'a=b; Path=/; HttpOnly' } }),
  );
  assert.equal(withCookie.headers.get('cache-control'), 'private, no-store');
  assert.equal(withCookie.headers.get('set-cookie'), 'a=b; Path=/; HttpOnly');
});

// Fix C, sprint-4/ONE-SITE-LAG.md: Stoa's own stylesheet blocks every first paint, and it is the same for everyone.
test('in the mode, Stoa\u2019s own brand.css is public and the same signed in or out; the club look stays private', async () => {
  const res = await one('/api/brand.css');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=3600');
  assert.equal(res.headers.get('vary'), null);
  assert.equal(res.headers.get('set-cookie'), null);
  const signedIn = await one('/api/brand.css', { headers: { cookie: 'stoa_session=whoever' } });
  assert.equal(await signedIn.text(), await res.text());
  for (const p of ['/api/brand.css?scope=club', '/api/brand', '/api/me', '/login'])
    assert.doesNotMatch((await one(p)).headers.get('cache-control') || '', /\bpublic\b/, p);
});

// Fix A, sprint-4/ONE-SITE-LAG.md: the shell's files at this deploy's address, cached for good; the shell never.
const DEPLOY = {};
const V = ASSET_VERSION;

test('the file version is the hash of public/ as it is now, so a stale one can\u2019t ship', () => {
  assert.match(ASSET_VERSION, /^[0-9a-f]{12}$/);
  assert.equal(ASSET_VERSION, assetVersion(), 'public/ changed: run npm run asset-version');
  assert.equal(readFileSync(new URL('../src/asset-version.js', import.meta.url), 'utf8'), moduleText(assetVersion()));
});

test('a versioned address is immutable at this build only; any other version is served, never kept', () => {
  assert.deepEqual(oneSiteAsset(`/_app/${V}/app.js`, V), { file: '/app.js', immutable: true });
  assert.deepEqual(oneSiteAsset(`/_app/${V}/search/rec-web/config.js`, V), {
    file: '/search/rec-web/config.js',
    immutable: true,
  });
  assert.deepEqual(oneSiteAsset('/_app/app.js', V), { file: '/app.js', immutable: false });
  assert.deepEqual(oneSiteAsset('/_app/search/books.json', V), { file: '/search/books.json', immutable: false });
  const stale = { file: '/app.js', immutable: false, stale: true };
  assert.deepEqual(oneSiteAsset('/_app/0123456789ab/app.js', V), stale, 'another deploy');
  assert.deepEqual(oneSiteAsset(`/_app/${V}/app.js`, null), stale, 'no version here at all');
  assert.equal(oneSiteAsset('/_app/0123456789ab/sw.js', V), null, 'still only a file the shell may have');
  for (const p of [
    `/_app/${V}/sw.js`,
    `/_app/${V}/index.html`,
    `/_app/${V}/../src/worker.js`,
    `/_app/${V}/api/me`,
    `/_app/${V}/`,
    `/_app/${V}`,
  ])
    assert.equal(oneSiteAsset(p, V), null, p);
});

test('the shell links every file at this deploy, and its scripts find the rest through the same base', async () => {
  const html = oneSiteShell(shell, V);
  assert.match(html, new RegExp(`<meta name="stoa-base" content="/_app/${V}" />`));
  assert.match(html, new RegExp(`src="/_app/${V}/app\\.js"`));
  assert.doesNotMatch(html, /(?:href|src)="\/_app\/(?![0-9a-f]{12}\/)/, 'no unversioned file link left');
  assert.match(html, /href="\/api\/brand\.css"/, '/api/ is left alone');
  const res = await one('/login', { extra: DEPLOY });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.ok((await res.text()).includes(`src="/_app/${V}/app.js"`));
});

test('this deploy’s files are public and immutable; another deploy’s are served but never kept; the old address still revalidates', async () => {
  for (const f of ['/app.js', '/styles.css', '/base.js']) {
    const res = await one(`/_app/${V}${f}`, { extra: DEPLOY });
    assert.equal(res.status, 200, f);
    assert.equal(res.headers.get('cache-control'), IMMUTABLE, f);
    assert.equal(res.headers.get('set-cookie'), null);
    assert.ok(res.headers.get('x-content-type-options'), 'still secured');
  }
  const head = await one(`/_app/${V}/app.js`, { extra: DEPLOY, method: 'HEAD' });
  assert.equal(head.status, 200);
  // A page left open across a deploy still lazy-imports search or the shelf: this deploy's file, never kept (Forge).
  for (const f of ['/discover/search.js', '/library/shelf3/shelf3.js', '/home-top.js']) {
    const other = await one(`/_app/0123456789ab${f}`, { extra: DEPLOY });
    assert.equal(other.status, 200, f);
    assert.equal(other.headers.get('cache-control'), 'private, no-store', f);
    assert.equal(other.headers.get('etag'), null, f);
    assert.equal(await other.text(), readFileSync(pub(f), 'utf8'), f);
  }
  const missing = await one(`/_app/${V}/nope.js`, { extra: DEPLOY });
  assert.equal(missing.status, 404);
  const plain = await one('/_app/app.js', { extra: DEPLOY });
  assert.equal(plain.status, 200);
  assert.doesNotMatch(plain.headers.get('cache-control') || '', /public|immutable/);
  // Without the mark, or with the flag off, there is still nothing under /_app/.
  assert.equal((await one(`/_app/${V}/app.js`, { extra: DEPLOY, header: false })).status, 404);
  assert.equal((await one(`/_app/${V}/app.js`, { extra: DEPLOY, flag: 'off' })).status, 404);
});

test('with the version on, no page or API answer in the mode becomes public', async () => {
  for (const p of [
    '/login',
    '/settings',
    '/for-you',
    '/api/me',
    '/api/setup',
    '/api/brand.css?scope=club',
    '/api/session/start',
  ]) {
    const res = await one(p, { extra: DEPLOY });
    assert.doesNotMatch(res.headers.get('cache-control') || '', /\bpublic\b|immutable/, p);
  }
});

// SPEC-LIGHT-SIGN-IN §1: a sign-in page that isn't the shell hands the emailed link (/login?…#token) on to /login/link.
test('/login/link is the emailed link\u2019s landing, on stoareads.app and in the mode, drawn by the same loginPage', async () => {
  assert.equal(knownPath('/login/link'), true);
  assert.equal(oneSitePage('/login/link'), true);
  assert.equal(knownPath('/login/link/x'), false);
  const res = await one('/login/link');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const app = readFileSync(pub('/app.js'), 'utf8');
  assert.match(app, /if \(path === '\/login\/link'\) return await \(await outMod\(\)\)\.loginPage\(\);/);
  // loginPage (signed-out.js) takes the token from the hash and clears it from the address before anything else.
  assert.match(
    readFileSync(pub('/signed-out.js'), 'utf8'),
    /const token = location\.hash\.slice\(1\);[\s\S]{0,900}history\.replaceState\(null, '', '\/login'\);/,
  );
});

test('one header (SPEC-ONE-HEADER Phase 1): in the mode the app’s pages wear .com’s header; stoareads.app keeps its own', async () => {
  const inMode = await (await one('/settings', { headers: { cookie: 'stoa_session=x' } })).text();
  assert.doesNotMatch(inMode, /<header class="site-header hd">/);
  assert.match(inMode, /<header class="hd">/);
  assert.match(inMode, /<html lang="en" data-one data-signed-in>/);
  assert.ok(inMode.includes(`<link rel="stylesheet" href="/_app/${ASSET_VERSION}/discover/site-header.css" />`));
  // One footer (UX-14): .com's, with its own rules.
  assert.match(inMode, /<footer class="ft">/);
  assert.doesNotMatch(inMode, /<footer class="site-footer">/);
  assert.ok(inMode.includes(`<link rel="stylesheet" href="/_app/${ASSET_VERSION}/discover/site-footer.css" />`));
  // The header's faces are preloaded from .com's own /fonts/, the same files as the app's copies (R3-109).
  for (const f of ['newsreader-latin-500-normal', 'public-sans-latin-400-normal', 'public-sans-latin-600-normal']) {
    assert.ok(inMode.includes(`<link rel="preload" href="/fonts/${f}.woff2" as="font"`), f);
    assert.ok(existsSync(pub(`/fonts/${f}.woff2`)), f);
  }
  assert.match(await (await one('/login')).text(), /<html lang="en" data-one>/);
  const app = await (await worker.fetch(new Request(`${APP}/settings`), env('canary'), ctx)).text();
  assert.match(app, /<header class="site-header hd">/);
  assert.match(app, /<footer class="site-footer">/);
  assert.doesNotMatch(app, /data-one|<footer class="ft">/);
});
