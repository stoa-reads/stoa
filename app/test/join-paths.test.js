import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { shareFor } from '../src/share.js';
import { appSource } from './app-source.js';

// Squad loop, J2/J3: the ways into a club and back into an account.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' };
const app = appSource();
const explore = readFileSync(new URL('../public/explore.js', import.meta.url), 'utf8');
let ip = 1;

async function signUp(person, name, email, extra = {}) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${ip++}` })('POST', '/api/accounts', {
    name,
    email,
    password: 'a long password',
    ...extra,
  });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return { browser, signInUrl: res.body.signInUrl };
}

test('S-A07: signing up from a public club page comes back to that club, not "Name your club"', async () => {
  const { person } = setup({ env: HOSTED });
  const { browser: ana } = await signUp(person, 'Ana', 'ana@x.org');
  const open = await ana('POST', '/api/me/clubs', { clubName: 'Lantern', timezone: 'UTC', visibility: 'public' });
  const id = open.body.club.id;
  const { signInUrl } = await signUp(person, 'Vi', 'vi@x.org', { club: id, intent: 'start' });
  assert.match(signInUrl, new RegExp(`/login\\?club=${id}#`));
  assert.doesNotMatch(signInUrl, /next=start/);
  const taken = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.200' })('POST', '/api/accounts', {
    name: 'Vi',
    email: 'vi@x.org',
    club: id,
  });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.signIn, `https://stoareads.app/explore/${id}`);
  // Only a club id goes into the link.
  const odd = await signUp(person, 'Od', 'od@x.org', { club: '../../evil' });
  assert.match(odd.signInUrl, /\/login#/);
  // The page: the door links there, and the login page goes back to the club first.
  assert.match(explore, /href: `\$\{config\.site\}\/start\?club=\$\{club\.id\}`/);
  const login = app.slice(app.indexOf('async function loginPage('), app.indexOf('async function confirmEmailPage('));
  assert.match(login, /const club = joining \|\|/);
});

test('S-A08: joining a public club clears the club to come back to', () => {
  const join = explore.slice(explore.indexOf('`/api/explore/${club.id}/join`'));
  assert.ok(join.indexOf('pendingClub()') < join.indexOf("location.assign(BASE ? '/clubs?joined' : '/me?welcome')"));
});

test('S-A09: an invite to another of your own clubs offers to open it', async () => {
  const { person } = setup({ env: HOSTED });
  const { browser: ana } = await signUp(person, 'Ana', 'ana@x.org');
  const first = await ana('POST', '/api/me/clubs', { clubName: 'First', timezone: 'UTC' });
  const code = first.body.club.inviteCode;
  await ana('POST', '/api/me/clubs', { clubName: 'Second', timezone: 'UTC' });
  const invite = await ana('GET', `/api/invite/${code}`);
  assert.equal(invite.body.you, 'elsewhere');
  assert.ok(invite.body.switchTo);
  assert.equal((await ana('POST', '/api/me/switch', { memberId: invite.body.switchTo })).status, 200);
  assert.equal((await ana('GET', '/api/me')).body.club.name, 'First');
  // Someone else never gets a member id to switch to.
  const { browser: ben } = await signUp(person, 'Ben', 'ben@x.org');
  assert.equal((await ben('GET', `/api/invite/${code}`)).body.switchTo, undefined);
});

test('S-A10: a public club link previews the club; a private one does not', async () => {
  const { db, person } = setup({ env: HOSTED });
  const { browser: ana } = await signUp(person, 'Ana', 'ana@x.org');
  const open = await ana('POST', '/api/me/clubs', {
    clubName: 'Lantern',
    tagline: 'Big ideas, slowly',
    timezone: 'UTC',
    visibility: 'public',
  });
  const closed = await ana('POST', '/api/me/clubs', { clubName: 'Secret Shelf', timezone: 'UTC' });
  const card = await shareFor(db, `https://stoareads.app/explore/${open.body.club.id}`, HOSTED);
  assert.equal(card.title, 'Lantern on Stoa');
  assert.match(card.description, /^Big ideas, slowly\. A book club open to anyone/);
  const hidden = await shareFor(db, `https://stoareads.app/explore/${closed.body.club.id}`, HOSTED);
  assert.equal(hidden.title, 'Stoa: pick books, plan gatherings and keep what your club has read');
  assert.doesNotMatch(JSON.stringify(hidden), /Secret Shelf/);
});

test('S-A05: a reset link can be checked without using it up, and dead ones say so', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  const { person } = setup({ env: { ...HOSTED, ...EMAIL }, fetchImpl });
  await signUp(person, 'Rae', 'rae@x.org');
  const visitor = person();
  await visitor('POST', '/api/password/forgot', { email: 'rae@x.org' });
  const token = sent.find((m) => m.subject === 'Reset your password').text.match(/reset-password#(\S+)/)[1];
  assert.equal((await visitor('POST', '/api/password/reset/check', { token })).status, 200);
  assert.equal((await visitor('POST', '/api/password/reset/check', { token })).status, 200, 'checking does not use it');
  assert.equal((await visitor('POST', '/api/password/reset', { token, password: 'another long one' })).status, 200);
  const used = await visitor('POST', '/api/password/reset/check', { token });
  assert.equal(used.status, 400);
  assert.match(used.body.error, /expired or was already used/);
  assert.equal((await visitor('POST', '/api/password/reset/check', {})).status, 400);
  // No club: the "password changed" email doesn't send them to an organizer.
  const notice = sent.find((m) => m.subject === 'Your password changed');
  assert.doesNotMatch(notice.text, /organizer/);
});

test('S-A04: app addresses a newcomer might type go to the website sign-up', () => {
  assert.match(app, /\/\^\\\/\(signup\|sign-up\|register\|start\)\$\/\.test\(path\)/);
  assert.match(app, /location\.replace\(onSite\('\/start'\)\)/);
  assert.doesNotMatch(app, /'Welcome back'/);
});
