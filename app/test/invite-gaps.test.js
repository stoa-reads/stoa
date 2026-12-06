import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

// SP-11: a block matches an email, so blocking can retire the invite link in the same step.
// SP-12: the join page says "you're in this club" only for your own memberships, never by email.

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };

test('kept out with a new link: the old link stops working for anyone, the new one works', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' })).body.member.id;

  const res = await org('DELETE', `/api/members/${anaId}`, { block: true, newLink: true });
  assert.equal(res.status, 200, res.text);
  assert.ok(res.body.inviteCode && res.body.inviteCode !== club.inviteCode);
  assert.equal((await org('GET', '/api/club')).body.club.inviteCode, res.body.inviteCode);

  // Ana under a different name and no email, with the old link: no way in.
  const again = person();
  assert.equal((await again('GET', `/api/invite/${club.inviteCode}`)).status, 404);
  assert.notEqual((await again('POST', '/api/join', { code: club.inviteCode, name: 'Not Ana' })).status, 201);
  // Someone the organizer sends the new link to gets in.
  assert.equal((await person()('POST', '/api/join', { code: res.body.inviteCode, name: 'Bo' })).status, 201);
});

test('a block without a new link keeps the link, and only organizers can retire it this way', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' })).body.member.id;
  const bo = person();
  const boId = (await bo('POST', '/api/join', { code: club.inviteCode, name: 'Bo', email: 'bo@example.com' })).body.member.id;

  const res = await org('DELETE', `/api/members/${anaId}`, { block: true });
  assert.equal(res.body.inviteCode, undefined);
  assert.equal((await org('GET', '/api/club')).body.club.inviteCode, club.inviteCode);
  // A member leaving with newLink set changes nothing about the link.
  await bo('DELETE', `/api/members/${boId}`, { block: true, newLink: true });
  assert.equal((await org('GET', '/api/club')).body.club.inviteCode, club.inviteCode);
});

test('the remove sheet offers the new link only alongside keeping them out, checked by default', () => {
  assert.match(app, /name: 'newLink', checked: true/);
  assert.match(app, /' Make a new invite link too'/);
  assert.match(app, /so they can’t rejoin under another email\./);
  assert.match(app, /const newLink = block && Boolean\(data\.newLink\)/);
  assert.match(app, /linkRow\.hidden = !blockBox\.checked/);
});

async function signUp(person, name, email, n) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${n}` })('POST', '/api/accounts', {
    name,
    email,
    password: 'correct horse battery',
  });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('an unproven email that matches a member doesn’t reveal that they are in the club', async () => {
  const { person, db } = setup({ env: HOSTED });
  const vic = await signUp(person, 'Vic', 'vic@x.org', 1);
  const club = (await vic('POST', '/api/me/clubs', { clubName: 'Quiet club', timezone: 'UTC' })).body.club;
  // Mallory holds the invite link and, in a club of her own, typed Vic's address (never proven).
  const mallory = await signUp(person, 'Mallory', 'mallory@x.org', 2);
  await mallory('POST', '/api/me/clubs', { clubName: 'Decoy', timezone: 'UTC' });
  await db.run("UPDATE members SET email = 'vic@x.org', email_unconfirmed = 1 WHERE email = 'mallory@x.org'");
  const seen = await mallory('GET', `/api/invite/${club.inviteCode}`);
  assert.equal(seen.status, 200, seen.text);
  assert.equal(seen.body.you, undefined, 'no hint that vic@x.org is a member');
  assert.equal(seen.body.switchTo, undefined);

  // Vic's own membership is still recognised, by reader.
  assert.equal((await vic('GET', `/api/invite/${club.inviteCode}`)).body.you, 'here');
});
