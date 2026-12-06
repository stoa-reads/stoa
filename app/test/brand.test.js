import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';
import { brandCss, cleanOverrides, logoSvg, mergeBrand } from '../src/brand.js';
import defaults from '../brand/brand.json' with { type: 'json' };

test('the brand is served from brand/brand.json before a club exists', async () => {
  const { person } = setup();
  const anyone = person();
  const res = await anyone('GET', '/api/brand');
  assert.equal(res.status, 200);
  assert.equal(res.body.brand.name, defaults.name);
  assert.equal(res.body.brand.colors.light.primary, defaults.colors.light.primary);
  const css = await anyone('GET', '/api/brand.css');
  // Stoa's own primary names the one-site fill first (U3), with the brand.json value wherever that is unset.
  assert.match(css.text, new RegExp(`--color-primary: var\\(--one-fill, ${defaults.colors.light.primary}\\)`));
  assert.match(css.text, /prefers-color-scheme: dark/);
  const logo = await anyone('GET', '/api/brand/logo.svg');
  assert.match(logo.text, /^<svg/);
  const manifest = await anyone('GET', '/api/manifest.webmanifest');
  assert.equal(JSON.parse(manifest.text).theme_color, defaults.colors.light.primary);
});

test('organizers change the brand; members cannot', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  const { club } = (await org('GET', '/api/club')).body;
  const member = person();
  assert.equal((await member('POST', '/api/join', { name: 'Ana', code: club.inviteCode })).status, 201);
  const overrides = {
    name: 'Porch Readers',
    colors: { light: { primary: '#2c6359' } },
    type: { display: 'Marcellus' },
    labels: { home: 'Home' },
  };
  assert.equal((await member('PUT', '/api/brand', { overrides })).status, 403);
  const res = await org('PUT', '/api/brand', { overrides });
  assert.equal(res.status, 200);
  assert.equal(res.body.brand.colors.light.primary, '#2C6359');
  assert.equal(res.body.brand.colors.light.accent, defaults.colors.light.accent, 'unchanged values come from the defaults');
  const css = (await member('GET', '/api/brand.css')).text;
  assert.match(css, /--color-primary: #2C6359/);
  assert.match(css, /'Marcellus'/);
  assert.equal((await member('GET', '/api/brand')).body.brand.labels.home, 'Home');
  assert.equal((await org('DELETE', '/api/brand')).status, 200);
  assert.equal((await member('GET', '/api/brand')).body.brand.name, defaults.name);
});

test('overrides cannot inject CSS or markup', () => {
  assert.throws(() => cleanOverrides({ colors: { light: { primary: 'red;} body{display:none' } } }), /color like/);
  assert.throws(() => cleanOverrides({ colors: { light: { nope: '#000000' } } }), /Unknown color/);
  assert.throws(() => cleanOverrides({ type: { display: 'Comic Sans"; }' } }), /Pick a display font/);
  assert.throws(() => cleanOverrides({ shape: { radius: '3px; }' } }), /number/);
  assert.throws(() => cleanOverrides({ logo: { image: 'data:image/svg+xml;base64,PHN2Zz4=' } }), /PNG, JPEG or WebP/);
  const svg = logoSvg(mergeBrand({ name: '<script>alert(1)</script>' }));
  assert.ok(!svg.includes('<script>'));
});

test('an uploaded logo image is served as the logo', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal((await org('PUT', '/api/brand', { overrides: { logo: { image: png } } })).status, 200);
  const res = await org.raw('GET', '/api/brand/logo.svg');
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal((await org.raw('GET', '/api/brand/logo.png')).headers.get('content-type'), 'image/png');
});

test('logo.png is only ever an uploaded logo', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  assert.equal((await org.raw('GET', '/api/brand/logo.png')).status, 404);
});

test('brand.css covers every color role in both modes', () => {
  const css = brandCss(mergeBrand());
  for (const role of Object.keys(defaults.colors.light)) {
    const name = role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    assert.equal(css.split(`--color-${name}:`).length - 1, 2, role);
  }
});

test('an uploaded logo gets a large door mark with no tile around it and a framed header mark', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const withLogo = brandCss(mergeBrand({ logo: { image: png } }));
  assert.match(withLogo, /\.auth-mark \{ width: 9rem; height: 9rem;[^}]*box-shadow: none/);
  assert.match(withLogo, /\.brand img \{[^}]*object-fit: contain/);
  assert.doesNotMatch(withLogo.match(/\.auth-mark \{[^}]*\}/)[0], /outline/);
  assert.doesNotMatch(brandCss(mergeBrand()), /\.auth-mark/);
});

test('a deployment sets its own defaults with BRAND, and organizers still override them', async () => {
  const BRAND = JSON.stringify({
    name: 'Books & Bourbon',
    colors: { light: { primary: '#6e2a1c' } },
    labels: { wall: 'The Rickhouse' },
  });
  const { person } = setup({ env: { BRAND } });
  const anyone = person();
  const before = (await anyone('GET', '/api/brand')).body;
  assert.equal(before.brand.name, 'Books & Bourbon');
  assert.equal(before.defaults.name, 'Books & Bourbon', 'the brand guide resets to the deployment, not to Stoa');
  assert.equal(before.brand.colors.light.primary, '#6E2A1C');
  assert.equal(before.brand.colors.light.accent, defaults.colors.light.accent);
  assert.equal(before.brand.labels.wall, 'The Rickhouse');
  assert.match((await anyone('GET', '/api/brand.css')).text, /--color-primary: #6E2A1C/);

  const { org } = await newClub(person);
  const changed = await org('PUT', '/api/brand', { overrides: { labels: { home: 'Tasting Room' } } });
  assert.equal(changed.body.brand.name, 'Books & Bourbon');
  assert.equal(changed.body.brand.labels.home, 'Tasting Room');
  assert.equal(changed.body.brand.labels.wall, 'The Rickhouse');
  const reset = await org('DELETE', '/api/brand');
  assert.equal(reset.body.brand.name, 'Books & Bourbon');
  assert.equal(reset.body.brand.labels.home, defaults.labels.home);
});

test('a BRAND table from wrangler.toml arrives as an object and is checked like overrides', async () => {
  const ok = setup({ env: { BRAND: { name: 'Porch Two', type: { display: 'Marcellus' } } } }).person();
  assert.equal((await ok('GET', '/api/brand')).body.brand.type.display, 'Marcellus');
  const bad = setup({ env: { BRAND: { colors: { light: { primary: 'red' } } } } }).person();
  assert.equal((await bad('GET', '/api/brand')).status, 500);
});

test('PRIVATE tells the app to show a members-only door', async () => {
  assert.equal((await setup().person()('GET', '/api/config')).body.private, false);
  assert.equal((await setup({ env: { PRIVATE: 'true' } }).person()('GET', '/api/config')).body.private, true);
});

test('ABOUT is the club blurb for the signed-out page, trimmed', async () => {
  const config = (await setup({ env: { ABOUT: '\n  We read.\n\nWe meet.\n' } }).person()('GET', '/api/config')).body;
  assert.equal(config.about, 'We read.\n\nWe meet.');
  assert.equal((await setup({ env: { ABOUT: '   ' } }).person()('GET', '/api/config')).body.about, null);
});

test('the icon uses an uploaded logo, cropped to the tile, and the Stoa mark otherwise', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const withLogo = logoSvg(mergeBrand({ logo: { image: png } }), { icon: true });
  assert.match(withLogo, /<image [^>]*href="data:image\/png;base64,iVBORw0KGgo="/);
  assert.match(withLogo, /clip-path="url\(#t\)"/);
  const plain = logoSvg(mergeBrand({}), { icon: true });
  assert.doesNotMatch(plain, /<image/);
  const odd = logoSvg(mergeBrand({ logo: { image: 'data:image/svg+xml;base64,PHN2Zz4="/><script>' } }), { icon: true });
  assert.doesNotMatch(odd, /<image|<script/);
});

test("each page's first brand read leaves out the logo's bytes and names it by address (goal 6, cltbb.com door)", async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  const png = `data:image/png;base64,${'iVBORw0KGgo'.repeat(2000)}=`;
  assert.equal((await org('PUT', '/api/brand', { overrides: { logo: { image: png } } })).status, 200);
  for (const q of ['?lite=1', '?scope=club&lite=1']) {
    const lite = await org('GET', `/api/brand${q}`);
    assert.equal(lite.status, 200);
    assert.match(lite.body.brand.logo.image, /^\/api\/brand\/logo\.png\?v=[0-9a-z]+$/);
    assert.ok(!lite.text.includes('base64'), 'no logo bytes');
    assert.equal(lite.body.overrides, undefined, 'only the editor reads overrides');
  }
  // The editor still reads all of it, and its address serves the bytes.
  const full = await org('GET', '/api/brand');
  assert.equal(full.body.brand.logo.image, png);
  assert.equal(full.body.overrides.logo.image, png);
  const lite = (await org('GET', '/api/brand?lite=1')).body.brand;
  assert.equal(lite.name, full.body.brand.name);
  assert.deepEqual(lite.colors, full.body.brand.colors);
  assert.deepEqual(lite.labels, full.body.brand.labels);
});

test('the browser reads the lite brand at start, the full one only in the Club look editor', () => {
  const src = readFileSync(new URL('../public/brand.js', import.meta.url), 'utf8');
  assert.match(src, /export async function loadBrand\(\{ full = false \} = \{\}\)/);
  assert.match(src, /clubLookSection[\s\S]*?loadBrand\(\{ full: true \}\)/);
  // A lite read's logo is its address: the header still shows the club's own logo.
  assert.ok(src.includes('\\/api\\/brand\\/logo\\.png\\?(scope=club&)?v='));
});

test("on a hosted Stoa the club look's lite logo address reads the club's own logo (Forge, #484)", async () => {
  const SITE = 'https://stoareads.com';
  const { db, person } = setup({ env: { SITE_URL: SITE } });
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name: 'Ana',
    email: 'ana@x.org',
  });
  assert.equal(res.status, 201, res.text);
  const org = person();
  assert.equal((await org('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  assert.equal((await org('POST', '/api/me/clubs', { clubName: 'Elm', timezone: 'UTC' })).status, 201);
  void db;
  const png = `data:image/png;base64,${Buffer.alloc(300, 7).toString('base64')}`;
  assert.equal((await org('PUT', '/api/brand', { overrides: { logo: { image: png } } })).status, 200);
  const { brand } = (await org('GET', '/api/brand?scope=club&lite=1')).body;
  assert.match(brand.logo.image, /^\/api\/brand\/logo\.png\?scope=club&v=[0-9a-z]+$/);
  const img = await org('GET', brand.logo.image);
  assert.equal(img.status, 200);
  assert.ok(img.text.length > 0, 'the club logo, not Stoa’s missing one');
  // Stoa's own look on the same site has no uploaded logo.
  assert.equal((await org('GET', '/api/brand?lite=1')).body.brand.logo.image ?? null, null);
});

test("Stoa's own primary names the one-site fill; a club's own primary never does (U3)", () => {
  const stoa = brandCss(mergeBrand());
  assert.match(stoa, /--color-primary: var\(--one-fill, #24429B\);/);
  assert.match(stoa, /--color-brand: var\(--one-fill, #24429B\);/);
  assert.match(stoa, /--color-primary: var\(--one-fill-dark, #9DB2F5\);/);
  assert.match(stoa, /--color-on-primary: var\(--one-on-fill-dark, #10151F\);/);
  // In the dark, solid fills fall back to the light primary, as before, wherever the one-site value is unset.
  assert.match(stoa, /--color-brand: var\(--one-fill-dark, #24429B\);/);
  assert.match(stoa, /--color-on-brand: var\(--one-on-fill-dark, #FFFFFF\);/);
  const club = brandCss(mergeBrand({ colors: { light: { primary: '#6e2a1c' } } }));
  assert.doesNotMatch(club, /--one-/);
  assert.match(club, /--color-primary: #6e2a1c;/i);
  // styles.css sets the values only under <html data-one>.
  const styles = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(styles, /:root\[data-one\] \{\s*--one-fill: #2f44b5;\s*\}/);
  assert.match(
    styles,
    /:root\[data-one\] \{\s*--one-fill-dark: #a8bbf0;\s*--one-fill-deep-dark: #c4d1f5;\s*--one-on-fill-dark: #0f1a3a;\s*\}/,
  );
  for (const v of ['--one-fill', '--one-fill-dark', '--one-on-fill-dark'])
    assert.ok(!styles.split('\n').some((l) => l.trim().startsWith(`${v}:`) && !/^\s{2,4}--one/.test(l)), v);
});
