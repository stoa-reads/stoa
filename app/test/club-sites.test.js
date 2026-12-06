import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createLoginLink } from '../src/auth.js';
import { clubSiteUrl, clubSites } from '../src/club-sites.js';
import { CLUB_LOGOS } from '../src/club-logos.js';
import { loadBrand, logoImagePath } from '../src/brand.js';

const SITE = 'https://stoareads.com';
const CLUB_HOST = 'https://club.test';
const now = () => 1_800_000_000_000;

async function signUp(person, name, email) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', { name, email });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

/** A hosted Stoa with Ana organizing "Books & Bourbon" (at club.test) and "Night Owls" (no address). */
async function world() {
  const env = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
  const { db, person } = setup({ env, now });
  const ana = await signUp(person, 'Ana', 'ana@x.org');
  const bb = (await ana('POST', '/api/me/clubs', { clubName: 'Books & Bourbon', timezone: 'America/New_York' })).body;
  assert.equal((await ana('PUT', '/api/brand', { overrides: { name: 'Books & Bourbon' } })).status, 200);
  const bbInvite = (await ana('GET', '/api/club')).body.club.inviteCode;
  await ana('POST', '/api/me/clubs', { clubName: 'Night Owls', timezone: 'UTC' });
  const owlsInvite = (await ana('GET', '/api/club')).body.club.inviteCode;
  const clubId = bb.club.id;
  env.CLUB_SITES = JSON.stringify({ 'club.test': { club: clubId, about: 'We read and we pour.' } });
  // Sign in on the club's address as a given membership, the way an emailed link would.
  const signInThere = async (memberId) => {
    const browser = person({}, CLUB_HOST);
    const token = await createLoginLink(db, memberId, now());
    assert.equal((await browser('POST', '/api/login', { token })).status, 200);
    return browser;
  };
  return { env, db, person, ana, clubId, bbInvite, owlsInvite, signInThere };
}

test('the club address is a private door in the club look, pointing back at the main app', async () => {
  const { person, db, env } = await world();
  const visitor = person({}, CLUB_HOST);
  const config = (await visitor('GET', '/api/config')).body;
  assert.equal(config.private, true);
  assert.equal(config.about, 'We read and we pour.');
  assert.deepEqual(config.home, { app: 'https://stoareads.app' });
  assert.equal((await visitor('GET', '/api/brand')).body.brand.name, 'Books & Bourbon');
  // Its whole app wears the club's look, whatever the scope (SPEC-APP-IDENTITY.md: cltbb.com unchanged).
  assert.equal((await visitor('GET', '/api/brand?scope=club')).body.brand.name, 'Books & Bourbon');
  assert.match((await visitor('GET', '/api/brand.css?scope=club')).text, /^:root \{/m);
  // The club's own address keeps its stylesheet private (cltbb.com unchanged; only Stoa's own is public).
  const { handleApi } = await import('../src/api.js');
  for (const path of ['/api/brand.css', '/api/brand.css?scope=club']) {
    const raw = await handleApi(new Request(`${CLUB_HOST}${path}`), db, { env, now });
    assert.equal(raw.headers.get('cache-control'), 'private, no-cache', path);
    assert.equal(raw.headers.get('vary'), 'cookie', path);
  }
  // The main address is unchanged.
  const main = person();
  assert.equal((await main('GET', '/api/config')).body.home, null);
  assert.equal((await main('GET', '/api/config')).body.private, false);
  assert.equal((await main('GET', '/api/brand')).body.brand.name, 'Stoa');
});

test('signing in on the club address opens that club, whichever club was open last', async () => {
  const { db, ana, signInThere } = await world();
  // Ana has Night Owls open on the main address.
  assert.equal((await ana('GET', '/api/me')).body.club.name, 'Night Owls');
  const owls = (await ana('GET', '/api/me')).body.member.id;
  const there = await signInThere(owls);
  const me = (await there('GET', '/api/me')).body;
  assert.equal(me.club.name, 'Books & Bourbon');
  assert.equal((await there('GET', '/api/club')).status, 200);
  // The main address keeps its own session where it was.
  assert.equal((await ana('GET', '/api/me')).body.club.name, 'Night Owls');
  // One person, one account: the same reader behind both memberships.
  const rows = await db.all('SELECT DISTINCT reader_id FROM members WHERE name = ?', ['Ana']);
  assert.equal(rows.length, 1);
});

test('an account outside the club sees no club on its address, and can join with the invite', async () => {
  const { person, signInThere, bbInvite, owlsInvite } = await world();
  const ben = await signUp(person, 'Ben', 'ben@x.org');
  await ben('POST', '/api/join', { code: owlsInvite });
  const benId = (await ben('GET', '/api/me')).body.member.id;

  const there = await signInThere(benId);
  const me = (await there('GET', '/api/me')).body;
  assert.equal(me.club, null, 'Night Owls is not shown on the Books & Bourbon address');
  assert.equal(me.member.name, 'Ben');
  assert.equal((await there('GET', '/api/club')).status, 409);
  assert.equal((await there('GET', '/api/books')).status, 409);
  // Only this club's invite works here.
  assert.equal((await there('GET', `/api/invite/${owlsInvite}`)).status, 404);
  assert.equal((await there('POST', '/api/join', { code: owlsInvite })).status, 404);
  // New clubs start on the main address.
  assert.equal((await there('POST', '/api/me/clubs', { clubName: 'Ben Club', timezone: 'UTC' })).status, 409);

  assert.equal((await there('GET', `/api/invite/${bbInvite}`)).status, 200);
  const joined = await there('POST', '/api/join', { code: bbInvite });
  assert.equal(joined.status, 201, joined.text);
  assert.equal((await there('GET', '/api/me')).body.club.name, 'Books & Bourbon');
  // And on the main address Ben now has both clubs to switch between.
  const clubs = (await ben('GET', '/api/me/clubs')).body.clubs.map((c) => c.club);
  assert.deepEqual(clubs, ['Books & Bourbon', 'Night Owls']);
});

test('club sites are read from a table or JSON, and give a club its own address', () => {
  const env = { CLUB_SITES: { 'CltBB.com': { club: 'abc', about: 'Hi' } } };
  assert.deepEqual(clubSites(env), { 'cltbb.com': { host: 'cltbb.com', club: 'abc', about: 'Hi', logo: null } });
  assert.equal(clubSiteUrl(env, 'abc'), 'https://cltbb.com');
  assert.equal(clubSiteUrl(env, 'other'), null);
  assert.deepEqual(clubSites({}), {});
  assert.throws(() => clubSites({ CLUB_SITES: { 'x.com': {} } }), /needs the club's id/);
});

test('a club address without a named look still wears the club name and tagline, not "Stoa"', async () => {
  const { env, person, ana } = await world();
  // Night Owls gets an address too, with no brand overrides at all.
  const owls = (await ana('GET', '/api/me')).body.club;
  assert.equal((await ana('PATCH', '/api/club', { tagline: 'We read late.' })).status, 200);
  env.CLUB_SITES = JSON.stringify({ 'owls.test': { club: owls.id } });
  const visitor = person({}, 'https://owls.test');
  const { brand } = (await visitor('GET', '/api/brand')).body;
  assert.equal(brand.name, 'Night Owls');
  assert.equal(brand.tagline, 'We read late.');
  // The main address keeps Stoa's own name.
  assert.equal((await person()('GET', '/api/brand')).body.brand.name, 'Stoa');
});

test('link previews on a club address name the club once, never "X on X"', async () => {
  const { env, db, clubId, bbInvite } = await world();
  const { shareFor } = await import('../src/share.js');
  const { clubSiteFor, envForSite } = await import('../src/club-sites.js');
  const at = (url) => shareFor(db, url, envForSite(env, clubSiteFor(env, url)));
  const home = await at(`${CLUB_HOST}/`);
  assert.equal(home.title, 'Books & Bourbon');
  assert.equal(home.siteName, 'Books & Bourbon');
  const invite = await at(`${CLUB_HOST}/join/${bbInvite}`);
  assert.equal(invite.title, 'Join Books & Bourbon');
  assert.doesNotMatch(invite.description, /on Books & Bourbon/);
  assert.match(invite.description, /You're invited to Books & Bourbon, a book club\./);
  assert.ok(clubId);
});

test("a logo shipped for a club's address wins over the uploaded one there, and only there", async () => {
  const { env, db, person, clubId } = await world();
  const uploaded = 'data:image/png;base64,iVBORw0KGgo=';
  const overrides = JSON.stringify({ name: 'Books & Bourbon', logo: { image: uploaded } });
  await db.run('UPDATE brand_settings SET overrides = ? WHERE club_id = ?', [overrides, clubId]);
  env.CLUB_SITES = JSON.stringify({ 'club.test': { club: clubId, logo: 'cltbb-owl' } });
  const visitor = person({}, CLUB_HOST);
  const owl = CLUB_LOGOS['cltbb-owl'];
  const b64 = async (path) => Buffer.from(await (await visitor.raw('GET', path)).arrayBuffer()).toString('base64');
  // The cut-out wherever the page or an email draws the logo (logo.png, logo.svg, the header's
  // logoImagePath); the opaque tile only for previews, the home screen and the manifest (tile.png).
  assert.equal(await b64('/api/brand/logo.png'), owl.image.split(',')[1]);
  assert.equal(await b64('/api/brand/logo.svg'), owl.image.split(',')[1]);
  assert.equal(await b64('/api/brand/tile.png'), owl.tile.split(',')[1]);
  const { brand } = await loadBrand(db, { HOME_CLUB: clubId, HOME_LOGO: 'cltbb-owl' });
  assert.match(logoImagePath(brand), /^\/api\/brand\/logo\.png\?v=/);
  const tilePath = logoImagePath(brand, { tile: true });
  assert.match(tilePath, /^\/api\/brand\/tile\.png\?v=/);
  assert.equal((await visitor.raw('GET', tilePath)).headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(
    (await visitor.raw('GET', logoImagePath(brand))).headers.get('cache-control'),
    'public, max-age=31536000, immutable',
  );
  // A page's first read names the logo by its address and carries no image bytes (Vera, #313).
  for (const q of ['?lite=1', '?scope=club&lite=1']) {
    const lite = await (await visitor.raw('GET', `/api/brand${q}`)).text();
    assert.doesNotMatch(lite, /data:image/, q);
    assert.ok(lite.length < 8000, `${q}: ${lite.length}`);
  }
  const manifest = JSON.parse(await (await visitor.raw('GET', '/api/manifest.webmanifest')).text());
  assert.equal(manifest.icons[0].src, tilePath);
  const icon = await (await visitor.raw('GET', '/api/brand/icon.svg')).text();
  assert.ok(icon.includes(owl.image));
  // No tile under it: icon.svg is also the sign-in mark, where the cut-out must stand on the card.
  assert.doesNotMatch(icon, /<\/clipPath><rect/);
  // Away from its address the club keeps the uploaded logo, and the stored setting is untouched.
  const away = await loadBrand(db, {}, clubId);
  assert.equal(away.brand.logo.image, uploaded);
  assert.equal(away.overrides.logo.image, uploaded);
  // An unknown name falls back to the upload.
  env.CLUB_SITES = JSON.stringify({ 'club.test': { club: clubId, logo: 'nope' } });
  assert.equal((await person({}, CLUB_HOST)('GET', '/api/brand')).body.brand.logo.image, uploaded);
});

test('every shipped club logo is a PNG small enough to be an upload', () => {
  for (const [name, logo] of Object.entries(CLUB_LOGOS))
    for (const image of [logo.image, logo.tile]) {
      assert.match(image, /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/, name);
      assert.ok(image.length <= 200_000, name);
    }
});

test('tile.png is a shipped tile only, and an upload keeps one address for everything', async () => {
  const { env, db, person, clubId } = await world();
  const uploaded = 'data:image/png;base64,iVBORw0KGgo=';
  const overrides = JSON.stringify({ name: 'Books & Bourbon', logo: { image: uploaded } });
  await db.run('UPDATE brand_settings SET overrides = ? WHERE club_id = ?', [overrides, clubId]);
  env.CLUB_SITES = JSON.stringify({ 'club.test': { club: clubId } });
  const visitor = person({}, CLUB_HOST);
  assert.equal((await visitor.raw('GET', '/api/brand/tile.png')).status, 404);
  const { brand } = await loadBrand(db, { HOME_CLUB: clubId });
  assert.equal(logoImagePath(brand, { tile: true }), logoImagePath(brand));
});
