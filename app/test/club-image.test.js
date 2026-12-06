import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';

/** An organizer and their new club on hosted Stoa, as on stoareads.com. */
async function newClub(person) {
  const made = await person({ origin: 'https://stoareads.com' })('POST', '/api/accounts', { name: 'Dana', email: 'dana@x.org' });
  assert.equal(made.status, 201, made.text);
  const org = person();
  await org('POST', '/api/login', { token: new URL(made.body.signInUrl).hash.slice(1) });
  const res = await org('POST', '/api/me/clubs', { clubName: 'Elm Street Readers', timezone: 'UTC' });
  assert.equal(res.status, 201, res.text);
  return { org, club: res.body.club };
}

// Juno's audit C1: a club's photo or logo, settable on stoareads.com too.
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const HOSTED = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app' };

test('an organizer sets the club image alone, and the colours and fonts stay as they were', async () => {
  const { person } = setup({ env: HOSTED });
  const { org, club } = await newClub(person);
  // A look set on the club's own address earlier.
  await org('PUT', '/api/brand', { overrides: { shape: { radius: 4 }, colors: { light: { primary: '#123456' } } } });

  const put = await org('PUT', '/api/brand/image', { image: PNG });
  assert.equal(put.status, 200, put.text);
  assert.match(put.body.image, new RegExp(`^/api/brand/club/${club.id}\\.png\\?v=[0-9a-z]+$`));
  const { overrides } = (await org('GET', '/api/brand?scope=club')).body;
  assert.equal(overrides.logo.image, PNG);
  assert.equal(overrides.shape.radius, 4, 'the rest of the look is kept');
  assert.equal(overrides.colors.light.primary, '#123456');

  // Every list of the club carries the same address.
  assert.equal((await org('GET', '/api/club')).body.club.image, put.body.image);
  assert.equal((await org('GET', '/api/me/clubs')).body.clubs[0].image, put.body.image);
  assert.equal((await person()('GET', `/api/invite/${club.inviteCode}`)).body.club.image, put.body.image);

  // Public at that address only, and kept by any cache.
  const anyone = person();
  const res = await anyone.raw('GET', put.body.image);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.match(res.headers.get('cache-control'), /public, max-age=31536000, immutable/);
  assert.equal((await anyone('GET', `/api/brand/club/${club.id}.png?v=nope`)).status, 404);
  assert.equal((await anyone('GET', `/api/brand/club/${club.id}.png`)).status, 404);

  // Remove: the image goes, the look stays.
  const off = await org('PUT', '/api/brand/image', { image: null });
  assert.equal(off.body.image, null);
  const after = (await org('GET', '/api/brand?scope=club')).body.overrides;
  assert.equal(after.logo, undefined);
  assert.equal(after.shape.radius, 4);
  assert.equal((await anyone('GET', put.body.image)).status, 404);
});

test('only an organizer sets it, and only an image the server accepts', async () => {
  const { person } = setup({ env: HOSTED });
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  assert.equal((await ana('PUT', '/api/brand/image', { image: PNG })).status, 403);
  assert.equal((await person()('PUT', '/api/brand/image', { image: PNG })).status, 401);
  assert.equal((await org('PUT', '/api/brand/image', { image: 'data:image/gif;base64,R0lGOD' })).status, 400);
  assert.equal((await org('PUT', '/api/brand/image', { image: `data:image/png;base64,${'A'.repeat(200_001)}` })).status, 400);
  assert.equal((await org('PUT', '/api/brand/image', {})).status, 400);
});

test('stoareads.com Club settings offers the image, never colours or fonts', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /hosted\(\) \? null : clubLookSection\(navigate\)/, 'the full look editor stays own-address only');
  assert.match(app, /clubImageSection\(/);
});

test('an organizer of a club with its own address is told what a change there does (Juno on #701)', async () => {
  const { person } = setup({ env: HOSTED });
  const { org } = await newClub(person);
  assert.equal((await org('GET', '/api/club')).body.club.ownAddress, undefined, 'no own address, no hint');

  const env = { ...HOSTED };
  const two = await newClub(setup({ env }).person);
  const sites = { 'elm.example': { club: two.club.id, logo: 'cltbb-owl' } };
  // The address is set after the club exists, as in wrangler.toml.
  env.CLUB_SITES = JSON.stringify(sites);
  assert.deepEqual((await two.org('GET', '/api/club')).body.club.ownAddress, { host: 'elm.example', keepsLogo: true });
  sites['elm.example'].logo = undefined;
  env.CLUB_SITES = JSON.stringify(sites);
  assert.deepEqual((await two.org('GET', '/api/club')).body.club.ownAddress, { host: 'elm.example', keepsLogo: false });

  const src = readFileSync(new URL('../public/club-image.js', import.meta.url), 'utf8');
  assert.match(src, /keeps its own logo/);
  assert.match(src, /This also changes the logo on/);
});
