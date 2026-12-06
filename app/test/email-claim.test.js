import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

// SP-08 P0: anyone can type someone else's email into the website's sign-up form with a password of
// their own. When the real owner later proves the address (an emailed link, a reset, Google), what
// the typist set up must stop working.

const SITE = 'https://stoareads.com';
const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' };
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const PASSWORD = 'a long squatter password';

function world(hosted = HOSTED) {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  const { db, person } = setup({ env: { ...hosted, ...EMAIL }, fetchImpl });
  let ip = 0;
  const site = () => person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${++ip}` });
  const lastLink = (to) => {
    const mail = sent.filter((m) => [].concat(m.to).includes(to)).at(-1);
    return mail.text.match(/login(?:\?[^#\s]*)?#([A-Za-z0-9]{32})/)[1];
  };
  return { db, person, site, sent, lastLink };
}

async function squat({ person, site }, email) {
  const res = await site()('POST', '/api/accounts', { name: 'Squatter', email, password: PASSWORD });
  assert.equal(res.status, 201, res.text);
  const squatter = person();
  assert.equal((await squatter('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return squatter;
}

const passwordWorks = async (person, email, password = PASSWORD) =>
  (await person()('POST', '/api/login/password', { email, password })).status === 200;

test('the owner opening an emailed sign-in link ends the squatter’s password and session', async () => {
  const w = world();
  const squatter = await squat(w, 'vic@x.org');
  assert.equal(await passwordWorks(w.person, 'vic@x.org'), true, 'before: the typed password works');

  const owner = w.person();
  assert.equal((await owner('POST', '/api/login/email', { email: 'vic@x.org' })).status, 200);
  assert.equal((await owner('POST', '/api/login', { token: w.lastLink('vic@x.org') })).status, 200);

  assert.equal((await owner('GET', '/api/me')).status, 200, 'the owner is in');
  assert.equal((await squatter('GET', '/api/me')).status, 401, 'the squatter’s session is gone');
  assert.equal(await passwordWorks(w.person, 'vic@x.org'), false, 'the squatter’s password is gone');
  // The owner can set their own password afterwards.
  assert.equal((await owner('POST', '/api/me/password', { password: 'the owner’s own one' })).status, 200);
  assert.equal(await passwordWorks(w.person, 'vic@x.org', 'the owner’s own one'), true);
});

test('someone who signed up and opens their own welcome email in the same browser keeps their password', async () => {
  const w = world();
  const me = await squat(w, 'ana@x.org'); // signed up themselves, so "squat" is just sign-up here
  assert.equal((await me('POST', '/api/login', { token: w.lastLink('ana@x.org') })).status, 200);
  assert.equal(await passwordWorks(w.person, 'ana@x.org'), true);
  assert.equal((await me('GET', '/api/me')).body.member.emailConfirmed, true);
});

test('a password reset by the owner also ends the squatter’s other sessions and pending links', async () => {
  const w = world();
  const squatter = await squat(w, 'bo@x.org');
  // The squatter keeps a spare sign-in link around.
  const spare = await w.db.first(
    "SELECT member_id FROM login_links WHERE member_id IN (SELECT id FROM members WHERE email = 'bo@x.org')",
  );
  assert.ok(spare);

  const owner = w.person();
  assert.equal((await owner('POST', '/api/password/forgot', { email: 'bo@x.org' })).status, 200);
  const mail = w.sent.filter((m) => [].concat(m.to).includes('bo@x.org')).at(-1);
  const token = mail.text.match(/#([A-Za-z0-9]{32})/)[1];
  assert.equal((await owner('POST', '/api/password/reset', { token, password: 'bo’s real password' })).status, 200);

  assert.equal((await squatter('GET', '/api/me')).status, 401);
  assert.equal(await passwordWorks(w.person, 'bo@x.org'), false);
  assert.equal(await passwordWorks(w.person, 'bo@x.org', 'bo’s real password'), true);
  const left = await w.db.all(
    "SELECT token_hash FROM login_links WHERE member_id IN (SELECT id FROM members WHERE email = 'bo@x.org')",
  );
  assert.equal(left.length, 0, 'no sign-in link the squatter held still works');
});

test('a confirmed account is never reset by a later emailed link', async () => {
  const w = world();
  const me = await squat(w, 'cy@x.org');
  assert.equal((await me('POST', '/api/login', { token: w.lastLink('cy@x.org') })).status, 200); // confirms
  const laptop = w.person();
  assert.equal((await laptop('POST', '/api/login/email', { email: 'cy@x.org' })).status, 200);
  assert.equal((await laptop('POST', '/api/login', { token: w.lastLink('cy@x.org') })).status, 200);
  assert.equal((await me('GET', '/api/me')).status, 200, 'the first device stays signed in');
  assert.equal(await passwordWorks(w.person, 'cy@x.org'), true);
});

test('joining a club with someone else’s email: when they confirm it, the joiner’s password and session end', async () => {
  const w = world({ APP_URL: 'https://stoa.test' }); // a self-hosted Stoa, so the test can set up its club
  const { club } = await newClub(w.person);
  const squatter = w.person();
  const joined = await squatter('POST', '/api/join', {
    code: club.inviteCode,
    name: 'Squatter',
    email: 'dee@x.org',
    password: PASSWORD,
  });
  assert.equal(joined.status, 201, joined.text);
  const mail = w.sent.filter((m) => [].concat(m.to).includes('dee@x.org')).at(-1);
  const token = mail.text.match(/confirm-email#([A-Za-z0-9]{32})/)[1];

  assert.equal((await w.person()('POST', '/api/email/confirm', { token })).status, 200);
  assert.equal((await squatter('GET', '/api/me')).status, 401);
  assert.equal(await passwordWorks(w.person, 'dee@x.org'), false);
});

test('a confirmed account can’t move to someone else’s address by having them click the link', async () => {
  const w = world();
  const me = await squat(w, 'eve@x.org');
  assert.equal((await me('POST', '/api/login', { token: w.lastLink('eve@x.org') })).status, 200); // proven
  assert.equal((await me('PATCH', '/api/me', { email: 'fay@x.org' })).status, 200);
  const mail = w.sent.filter((m) => [].concat(m.to).includes('fay@x.org')).at(-1);
  const token = mail.text.match(/confirm-email#([A-Za-z0-9]{32})/)[1];

  const fay = await w.person()('POST', '/api/email/confirm', { token });
  assert.equal(fay.status, 401, 'Fay, not signed in as Eve, can’t finish Eve’s move');
  assert.equal((await me('GET', '/api/me')).body.member.email, 'eve@x.org');
});
