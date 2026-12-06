import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { appSource } from './app-source.js';

// S-A12: what people see when they leave, are kept out, or open a mangled invite link.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

async function signUp(person, name, email, n) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${n}` })('POST', '/api/accounts', {
    name,
    email,
    password: 'a long password',
  });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('someone kept out sees a dead invite link before trying, and a plain refusal at a public door', async () => {
  const { person } = setup({ env: HOSTED });
  const ana = await signUp(person, 'Ana', 'ana@x.org', 1);
  const made = await ana('POST', '/api/me/clubs', { clubName: 'Open Porch', timezone: 'UTC', visibility: 'public' });
  const { id, inviteCode } = made.body.club;
  const rae = await signUp(person, 'Rae', 'rae@x.org', 2);
  assert.equal((await rae('POST', `/api/explore/${id}/join`)).status, 201);
  const raeId = (await rae('GET', '/api/me')).body.member.id;
  assert.equal((await ana('DELETE', `/api/members/${raeId}`, { block: true })).status, 200);

  // Removal signs Rae out; her account stays, so she signs in again.
  const browser = person();
  const signIn = await browser('POST', '/api/login/password', { email: 'rae@x.org', password: 'a long password' });
  assert.equal(signIn.status, 200, signIn.text);
  const gone = await browser('GET', `/api/invite/${inviteCode}`);
  assert.equal(gone.status, 404);
  assert.match(gone.body.error, /invite link doesn’t work/);
  const door = await browser('POST', `/api/explore/${id}/join`);
  assert.equal(door.status, 403);
  assert.equal(door.body.error, 'You can’t join this club.');

  // Anyone else still sees the invite.
  assert.equal((await person()('GET', `/api/invite/${inviteCode}`)).status, 200);
  // And the organizer opening their own link is not kept out.
  assert.equal((await ana('GET', `/api/invite/${inviteCode}`)).status, 200);
});

test('leaving says so, the copy matches how people come back, and mangled /join links get the dead-link page', () => {
  const app = appSource();
  assert.match(app, /tellNext\(`You left \$\{me\.club\.name\}\.`\)/);
  assert.doesNotMatch(app, /need a new invite/);
  assert.doesNotMatch(read('help.js'), /need a new invite/);
  assert.match(app, /path\.match\(\/\^\\\/join\(\?:\\\/\(\.\*\)\)\?\$\/\)/);
  assert.match(app, /if \(!\/\^\[A-Za-z0-9\]\+\$\/\.test\(code\)\) throw/);
  // Signed-out Explore offers a way in.
  const explore = read('explore.js');
  assert.match(explore, /'create a free account'/);
  assert.match(explore, /href: '\/login', 'data-link': true \}, 'Sign in'\)/);
  // Invite-only drops the create-account link from the foot line.
  assert.match(explore, /config\.inviteOnly\s*\?\s*\[' to join one\.'\]/);
});
