// SP08-08: on a Stoa without email, an email alone is no way back in, so joining or setting up
// with an email asks for a password too. With email on (stoareads.app), nothing changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { appSource } from './app-source.js';

const app = appSource();
const between = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));

test('without email, join and setup refuse an email with no password, and say why', () => {
  const guard = between('function passwordWithEmail(', '/** Where the "reset your password" email lands. */');
  assert.match(guard, /if \(!config\.email && data\.email\?\.trim\(\) && !data\.password\)/);
  // Starts with the field's label, so the form focuses the password field (invalidField).
  assert.match(
    guard,
    /throw new Error\(\s*'Password needed with an email\. This Stoa can’t send email, so your email and password/,
  );
  assert.match(app, /async \(data\) => \{\n\s+passwordWithEmail\(data\);\n\s+await api\('POST', '\/api\/setup'/);
  // The join form checks a required email first (same join, test/same-join.test.js), then this guard.
  assert.match(
    app,
    /async \(data\) => \{\n(?:\s+\/\/.*\n\s+if \(sameJoin\(\).*\n(?:\s+throw .*\n)?)?\s+passwordWithEmail\(data\);\n\s+try \{\n\s+await api\('POST', '\/api\/join'/,
  );
});

test('the hints say what an email and a password do in each mode; with email on they are as before', () => {
  const field = between('function newPasswordField(', ') {');
  assert.match(
    field,
    /config\.email \? 'Optional\. Sign in with your email and this password\. At least 8 characters\.' : 'At least 8 characters\.'/,
  );
  assert.match(
    app,
    /config\.email\n\s+\? 'Optional\. Lets you sign in on another device and get reminders\.'\n\s+: 'Optional\. With a password, lets you sign in on another device\.'/,
  );
  assert.match(
    app,
    /config\.email\n\s+\? 'Optional\. Used only to send you sign-in links and reminders\.'\n\s+: 'Optional\. With a password, lets you sign in on another device\.'/,
  );
});

test('the app tells the page whether email is on', async () => {
  const off = setup({ env: {} });
  assert.equal((await off.person()('GET', '/api/config')).body.email, false);
  const on = setup({ env: { EMAIL_FROM: 'Stoa <hi@stoa.test>', RESEND_API_KEY: 're_x' } });
  assert.equal((await on.person()('GET', '/api/config')).body.email, true);
});

test('the server owner can sign a stuck member (not only an organizer) back in by email at /recover', async () => {
  const { person } = setup({ env: { RECOVERY_TOKEN: 'a long recovery phrase' } });
  const { club } = await newClub(person);
  const code = club.inviteCode;
  // Joined with an email and no password before this change: nothing to sign in with.
  assert.equal((await person()('POST', '/api/join', { code, name: 'Bo', email: 'bo@x.test' })).status, 201);
  const res = await person()('POST', '/api/recover', { recoveryToken: 'a long recovery phrase', email: 'bo@x.test' });
  assert.equal(res.status, 201);
  assert.equal(res.body.links.length, 1);
  assert.equal(res.body.links[0].name, 'Bo');
  assert.match(res.body.links[0].url, /\/login#[A-Za-z0-9]{32}$/);
});
