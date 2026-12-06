import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { appSource } from './app-source.js';

const app = appSource();

// UX-027: an existing member who opens the invite on a new device can sign in from it.
test('the signed-out invite page offers sign-in, and opens it when the email is taken', () => {
  const page = app.slice(
    app.indexOf('async function joinPage('),
    app.indexOf('async function', app.indexOf('async function joinPage(') + 10),
  );
  assert.match(page, /'Already in this club\? Sign in'/);
  assert.match(page, /'Already have a Stoa account\? Sign in'/);
  assert.match(page, /signInForms\(\{ after: `\/join\/\$\{code\}` \}\)/);
  assert.match(page, /e\.code === 'sign-in'/);
  assert.match(page, /e\.status !== 409/);
  assert.match(page, /signIn\.open = true/);
});

test('joining with an email already in the club answers 409, which the page turns into sign-in', async () => {
  const { person } = setup();
  const org = person();
  await org('POST', '/api/setup', { clubName: 'Porch', timezone: 'UTC', name: 'Org', email: 'org@x.org' });
  const { club } = (await org('GET', '/api/club')).body;
  const code = club.inviteCode;
  assert.equal((await person()('POST', '/api/join', { code, name: 'Ben', email: 'ben@x.org' })).status, 201);
  const again = await person()('POST', '/api/join', { code, name: 'Ben', email: 'ben@x.org' });
  assert.equal(again.status, 409);
});
