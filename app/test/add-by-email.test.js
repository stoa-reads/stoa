import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_test' };

/** A fake Resend that keeps what it was asked to send. */
function outbox({ fail = false } = {}) {
  const sent = [];
  const fetchImpl = async (url, init) => {
    if (url !== 'https://api.resend.com/emails') return new Response('{}');
    if (fail) return new Response('nope', { status: 500 });
    sent.push(JSON.parse(init.body));
    return Response.json({ id: 'e1' });
  };
  return { sent, fetchImpl };
}

const linkToken = (url) => url.split('#')[1];

test('an organizer adds someone by email and gets a sign-in link for them, without email set up', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  const res = await org('POST', '/api/club/members', { email: ' Ann@Example.com ', name: 'Ann Lee' });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.emailed, false);
  assert.equal(res.body.member.name, 'Ann Lee');
  assert.equal(res.body.member.email, 'ann@example.com');
  assert.equal(res.body.member.invited, true);
  assert.match(res.body.url, /^https:\/\/stoa\.test\/login#\w{32}$/);

  // The club lists them, waiting to sign in.
  const { members } = (await org('GET', '/api/club')).body;
  assert.equal(members.find((m) => m.name === 'Ann Lee').invited, true);

  // The link signs them in as that member, and then they're no longer waiting.
  const ann = person();
  const signedIn = await ann('POST', '/api/login', { token: linkToken(res.body.url) });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.member.email, 'ann@example.com');
  assert.equal(signedIn.body.club.name, 'Porch Readers');
  const after = (await org('GET', '/api/club')).body.members.find((m) => m.name === 'Ann Lee');
  assert.equal(after.invited, undefined);
});

test('the name is optional, and members never see who is still waiting', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const res = await org('POST', '/api/club/members', { email: 'bo.reader@example.com' });
  assert.equal(res.body.member.name, 'bo.reader');

  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  const seen = (await ben('GET', '/api/club')).body.members.find((m) => m.name === 'bo.reader');
  assert.equal(seen.invited, undefined);
  assert.equal(seen.email, undefined);
});

test('only organizers can add people, with a real address, once', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  assert.equal((await ben('POST', '/api/club/members', { email: 'x@example.com' })).status, 403);
  assert.equal((await person()('POST', '/api/club/members', { email: 'x@example.com' })).status, 401);
  assert.equal((await org('POST', '/api/club/members', {})).status, 400);
  assert.equal((await org('POST', '/api/club/members', { email: 'not-an-email' })).status, 400);
  assert.equal((await org('POST', '/api/club/members', { email: 'x@example.com' })).status, 201);
  const again = await org('POST', '/api/club/members', { email: 'X@example.com' });
  assert.equal(again.status, 409);
  // The organizer's own address is taken too.
  assert.equal((await org('POST', '/api/club/members', { email: 'rowan@example.com' })).status, 409);
});

test('with email set up, Stoa emails them the link, and they can also ask for one at sign-in', async () => {
  const { sent, fetchImpl } = outbox();
  const { person } = setup({ env: EMAIL, fetchImpl });
  const { org } = await newClub(person);
  const res = await org('POST', '/api/club/members', { email: 'cy@example.com', name: 'Cy' });
  assert.equal(res.body.emailed, true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ['cy@example.com']);
  assert.equal(sent[0].subject, 'You’re in Porch Readers');
  assert.match(sent[0].text, /Rowan added you to Porch Readers/);
  assert.match(sent[0].text, /https:\/\/stoa\.test\/login#\w{32}/);
  // Sent to them, so the organizer never sees their sign-in link.
  assert.equal(res.body.url, undefined);

  // Later, on another device: the ordinary "email me a link" finds them by that address.
  assert.equal((await person()('POST', '/api/login/email', { email: 'cy@example.com' })).status, 200);
  assert.equal(sent.length, 2);
  assert.match(sent[1].subject, /Sign in to Porch Readers/);
});

test('if the email fails to send, the organizer still gets the link', async () => {
  const { fetchImpl } = outbox({ fail: true });
  const { person } = setup({ env: EMAIL, fetchImpl });
  const { org } = await newClub(person);
  const res = await org('POST', '/api/club/members', { email: 'dee@example.com' });
  assert.equal(res.status, 201);
  assert.equal(res.body.emailed, false);
  assert.match(res.body.url, /\/login#/);
});

test('adding someone an organizer had kept out lets them back in', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const eve = person();
  const joined = await eve('POST', '/api/join', { code: club.inviteCode, name: 'Eve', email: 'eve@example.com' });
  await org('DELETE', `/api/members/${joined.body.member.id}`, { block: true });
  assert.equal(
    (await person()('POST', '/api/join', { code: club.inviteCode, name: 'Eve', email: 'eve@example.com' })).status,
    404,
  );
  assert.equal((await org('POST', '/api/club/members', { email: 'eve@example.com' })).status, 201);
});

const SITE = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoa.test' };

/** A hosted Stoa with Fay (an account, no club, with her own books), Gus (in another club) and an organizer. */
async function hosted(env = {}, fetchImpl) {
  const { person, db } = setup({ env: { ...SITE, ...env }, fetchImpl });
  const account = async (name, email) => {
    const p = person();
    const made = await p('POST', '/api/accounts', { name, email, password: 'a long password 1' });
    assert.equal(made.status, 201, made.text);
    await p('POST', '/api/login', { token: new URL(made.body.signInUrl).hash.slice(1) });
    return p;
  };
  const fay = await account('Fay Reads', 'fay@example.com');
  await fay('POST', '/api/me/books', { title: 'A private book', shelf: 'want' });
  const gus = await account('Gus', 'gus@example.com');
  assert.equal((await gus('POST', '/api/me/clubs', { clubName: 'Elsewhere', timezone: 'UTC' })).status, 201);
  const org = await account('Org', 'org@example.com');
  assert.equal((await org('POST', '/api/me/clubs', { clubName: 'First', timezone: 'UTC' })).status, 201);
  return { person, db, fay, gus, org };
}

test('on a hosted Stoa, an existing account is never moved, copied or handed to the organizer', async () => {
  const { db, fay, org } = await hosted();
  for (const email of ['fay@example.com', 'gus@example.com']) {
    const before = await db.all('SELECT id, club_id FROM members WHERE email = ? ORDER BY id', [email]);
    const res = await org('POST', '/api/club/members', { email, name: 'Someone else' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.existing, true);
    assert.equal(res.body.emailed, false);
    assert.equal(res.body.member, undefined);
    assert.equal(res.body.url, undefined, 'no sign-in link for someone else’s account');
    assert.doesNotMatch(JSON.stringify(res.body), /\/login#/);
    assert.match(res.body.inviteUrl, /^https:\/\/stoa\.test\/join\/\w+$/);
    assert.deepEqual(await db.all('SELECT id, club_id FROM members WHERE email = ? ORDER BY id', [email]), before);
  }
  // Fay is still in no club, her books are still hers alone, and the club didn't grow.
  assert.equal((await fay('GET', '/api/me')).body.club, null);
  assert.equal((await org('GET', '/api/club')).body.members.length, 1);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM login_links')).n, 0);
});

test('with email set up, an existing account gets the club’s invite link to accept, not a sign-in link', async () => {
  const { sent, fetchImpl } = outbox();
  const { org } = await hosted(EMAIL, fetchImpl);
  const before = sent.length;
  const res = await org('POST', '/api/club/members', { email: 'fay@example.com' });
  assert.equal(res.body.emailed, true);
  const mail = sent.slice(before);
  assert.equal(mail.length, 1);
  assert.equal(mail[0].subject, 'Org invited you to First');
  assert.ok(mail[0].text.includes(`/join/${res.body.inviteUrl.split('/join/')[1]}`));
  assert.doesNotMatch(mail[0].text, /\/login#/);
});

test('on a hosted Stoa, a brand-new address gets a membership only when Stoa emails them (V-006)', async () => {
  // Emailed: they're in, and the organizer never sees their sign-in link.
  const { sent, fetchImpl } = outbox();
  const { org } = await hosted(EMAIL, fetchImpl);
  const res = await org('POST', '/api/club/members', { email: 'new@example.com', name: 'New' });
  assert.equal(res.status, 201);
  assert.equal(res.body.emailed, true);
  assert.equal(res.body.url, undefined);
  assert.match(sent.at(-1).text, /\/login#/);

  // Not emailed (no email set up, or the send failed): nobody is added, no sign-in link anywhere,
  // and the organizer gets the invite link to pass on instead.
  for (const make of [() => hosted(), () => hosted(EMAIL, outbox({ fail: true }).fetchImpl)]) {
    const { org: o, db } = await make();
    const links = (await db.first('SELECT COUNT(*) AS n FROM login_links')).n;
    const r = await o('POST', '/api/club/members', { email: 'new@example.com', name: 'New' });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.invited, true);
    assert.equal(r.body.emailed, false);
    assert.equal(r.body.member, undefined);
    assert.equal(r.body.url, undefined);
    assert.doesNotMatch(JSON.stringify(r.body), /\/login#/);
    assert.match(r.body.inviteUrl, /^https:\/\/stoa\.test\/join\/\w+$/);
    assert.equal((await db.first('SELECT COUNT(*) AS n FROM members WHERE email = ?', ['new@example.com'])).n, 0);
    assert.equal((await db.first('SELECT COUNT(*) AS n FROM login_links')).n, links);
  }
});

test('on a hosted Stoa, organizers can’t make sign-in links for other members, only their own (V-006)', async () => {
  const { org, fay } = await hosted();
  const { club } = (await org('GET', '/api/club')).body;
  const joined = await fay('POST', '/api/join', { code: club.inviteCode, name: 'Fay' });
  assert.equal(joined.status, 201, joined.text);
  const fayId = joined.body.member.id;
  const orgId = (await org('GET', '/api/me')).body.member.id;

  const denied = await org('POST', `/api/members/${fayId}/login-link`);
  assert.equal(denied.status, 403);
  assert.doesNotMatch(denied.text, /\/login#/);
  assert.equal((await org('POST', `/api/members/${orgId}/login-link`)).status, 201, 'your own still works');
  assert.equal((await fay('POST', `/api/members/${fayId}/login-link`)).status, 201);
});

test('Manage offers Copy a sign-in link only on a self-hosted Stoa (V-006)', () => {
  const sheet = app.slice(app.indexOf('function manageSheet('), app.indexOf('function removeSheet('));
  const at = sheet.indexOf("'Copy a sign-in link'");
  assert.ok(at > 0);
  assert.match(sheet.slice(0, at), /config\.site\s*\?\s*null/);
  // Nowhere else offers organizers a sign-in link for someone else.
  assert.equal(app.split("'Copy a sign-in link'").length, 2);
  // The roster's hint and the invite card fit a hosted Stoa too.
  assert.match(app, /config\.site\s*\?\s*'Added by email\. Send them your invite link/);
  assert.match(app, /config\.site && !config\.email\s*\?\s*null/);
});

test('adding by email is capped per club and per address', async () => {
  const { org } = await hosted(EMAIL, outbox().fetchImpl);
  for (let i = 0; i < 20; i++) assert.equal((await org('POST', '/api/club/members', { email: `r${i}@example.com` })).status, 201);
  assert.equal((await org('POST', '/api/club/members', { email: 'r20@example.com' })).status, 429);

  const { person } = setup();
  const { org: self } = await newClub(person);
  for (let i = 0; i < 3; i++) {
    const added = await self('POST', '/api/club/members', { email: 'twice@example.com' });
    assert.equal(added.status, 201);
    await self('DELETE', `/api/members/${added.body.member.id}`);
  }
  assert.equal((await self('POST', '/api/club/members', { email: 'twice@example.com' })).status, 429);
});

test('the porch offers Add by email next to the invite link', () => {
  const panel = app.slice(app.indexOf('function invitePanel('), app.indexOf('function addByEmailSheet('));
  assert.match(panel, /add someone by email/);
  const sheet = app.slice(app.indexOf('function addByEmailSheet('), app.indexOf('function welcomeNote('));
  assert.match(sheet, /'\/api\/club\/members'/);
  assert.match(sheet, /added\.emailed/);
  assert.match(sheet, /added\.existing/);
  assert.match(sheet, /already has a Stoa account/);
  assert.match(sheet, /Copy link/);
  const card = app.slice(app.indexOf('function memberCard('), app.indexOf('function invitePanel('));
  assert.match(card, /m\.invited\s*\?\s*h\('span', \{ class: 'badge waiting' \}, 'Not signed in yet'\)/);
});
