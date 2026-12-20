import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64url, checkSubscription, devicesFor, encrypt, fromB64url, MAX_DEVICES, vapidAuth, vapidKeys } from '../src/push.js';
import { runNotifications } from '../src/notify.js';
import { readerEraseWrites } from '../src/account-delete.js';
import { setup, newClub } from './helpers.js';

const { subtle } = globalThis.crypto;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2027, 2, 1, 15, 0);

async function browserKeys() {
  const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { pair, keys: { p256dh: b64url(await subtle.exportKey('raw', pair.publicKey)), auth: b64url(auth) } };
}

async function hkdf(salt, ikm, info, bytes) {
  const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** What the browser does with a pushed message (RFC 8291), written from the RFC, as in Venn's test. */
async function decrypt(body, { pair, keys }) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const sealed = body.slice(21 + idlen);
  const asKey = await subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, pair.privateKey, 256));
  const info = new Uint8Array([...new TextEncoder().encode('WebPush: info\0'), ...fromB64url(keys.p256dh), ...asPublic]);
  const ikm = await hkdf(fromB64url(keys.auth), shared, info, 32);
  const cek = await hkdf(salt, ikm, new TextEncoder().encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, new TextEncoder().encode('Content-Encoding: nonce\0'), 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, sealed));
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
}

async function vapidEnv() {
  const k = await vapidKeys();
  return { VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey };
}

/** A fake browser: its subscription, and every message pushed to it, decrypted. */
async function device(n = 1) {
  const b = await browserKeys();
  return {
    ...b,
    sub: { endpoint: `https://web.push.apple.com/dev${n}${Math.random().toString(36).slice(2)}`, keys: b.keys },
    got: [],
  };
}

/** One fetch for the tests: push services (to known devices, or a status) and the email provider. */
function network(devices, { status = 201 } = {}) {
  const mails = [];
  const fetchImpl = async (url, init) => {
    if (String(url) === 'https://api.resend.com/emails') {
      mails.push(JSON.parse(init.body));
      return new Response('{"id":"x"}', { status: 200 });
    }
    const d = devices.find((x) => x.sub.endpoint === String(url));
    assert.ok(d, `push to an unknown endpoint ${url}`);
    assert.match(init.headers.authorization, /^vapid t=/);
    d.got.push(await decrypt(new Uint8Array(init.body), d));
    return new Response(null, { status: typeof status === 'function' ? status(d) : status });
  };
  return { fetchImpl, mails };
}

test('push: Venn’s encryption round-trips, and its VAPID subject is Stoa’s', async () => {
  const b = await browserKeys();
  const body = await encrypt(JSON.stringify({ title: 'Tomorrow: Meditations' }), b.keys);
  assert.deepEqual(await decrypt(body, b), { title: 'Tomorrow: Meditations' });
  const env = await vapidEnv();
  const t = (await vapidAuth('https://web.push.apple.com/x', env, T0)).match(/t=([^,]+)/)[1];
  assert.equal(JSON.parse(new TextDecoder().decode(fromB64url(t.split('.')[1]))).sub, 'https://stoareads.com');
  assert.throws(() => checkSubscription({ endpoint: 'https://evil.example/x', keys: b.keys }), /push service/);
});

test('push: off without keys — config says false and the route refuses to save', async () => {
  const { person } = setup({ env: {} });
  const { org } = await newClub(person);
  assert.equal((await org('GET', '/api/config')).body.push, false);
  assert.deepEqual((await org('GET', '/api/me/push')).body, { on: false, devices: 0 });
  const d = await device();
  assert.equal((await org('PUT', '/api/me/push', { push: d.sub })).status, 404);
  assert.equal((await person()('GET', '/api/me/push')).status, 401, 'signed out');
});

test('push: a device is saved for the account, gets a first notification, and can be removed', async () => {
  const env = await vapidEnv();
  const d = await device();
  const net = network([d]);
  const { db, person } = setup({ env, fetchImpl: net.fetchImpl });
  const { org } = await newClub(person);
  assert.equal((await org('GET', '/api/config')).body.push, env.VAPID_PUBLIC_KEY);
  const on = await org('PUT', '/api/me/push', { push: d.sub });
  assert.equal(on.status, 200);
  assert.deepEqual(on.body, { on: true, devices: 1 });
  assert.equal(d.got.length, 1);
  assert.match(d.got[0].body, /Notifications are on/);
  assert.equal(d.got[0].url, '/clubs');
  // Saving it again changes nothing.
  assert.equal((await org('PUT', '/api/me/push', { push: d.sub })).body.devices, 1);
  // Someone else can't remove it: only your own device goes.
  const club = (await org('GET', '/api/me')).body.club;
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' });
  assert.equal((await ana('PUT', '/api/me/push', { pushRemove: d.sub.endpoint })).status, 200);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM push_devices')).n, 1);
  assert.equal((await org('PUT', '/api/me/push', { pushRemove: d.sub.endpoint })).body.devices, 0);
  assert.equal((await org('PUT', '/api/me/push', { push: { endpoint: 'https://evil.example/x', keys: d.keys } })).status, 400);
});

test(`push: at most ${MAX_DEVICES} devices; the oldest goes`, async () => {
  const env = await vapidEnv();
  const ds = await Promise.all([...Array(MAX_DEVICES + 1)].map((_, i) => device(i)));
  let t = T0;
  const { db, person } = setup({ env, now: () => t, fetchImpl: network(ds).fetchImpl });
  const { org } = await newClub(person);
  for (const d of ds) {
    t += 1000;
    await org('PUT', '/api/me/push', { push: d.sub });
  }
  const rows = await db.all('SELECT endpoint FROM push_devices');
  assert.equal(rows.length, MAX_DEVICES);
  assert.ok(!rows.some((r) => r.endpoint === ds[0].sub.endpoint), 'the first device went');
});

test('push: club news reaches devices under the kind switches, even with email updates off', async () => {
  const env = { ...(await vapidEnv()), EMAIL_FROM: 'Stoa <club@stoareads.app>', RESEND_API_KEY: 're_test' };
  const runEnv = { ...env, APP_URL: 'https://stoareads.app/', SITE_URL: 'https://stoareads.com' };
  const d = await device();
  const net = network([d]);
  let t = T0;
  const { db, person } = setup({ env, now: () => t, fetchImpl: net.fetchImpl });
  const { org } = await newClub(person);
  await org('PUT', '/api/me/push', { push: d.sub });
  d.got.length = 0;
  // Rowan switches club emails off: the phone still hears.
  await org('PATCH', '/api/me', { emailUpdates: false });
  net.mails.length = 0;
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, place: 'Ana’s porch', startsAt: T0 + 5 * DAY })).body
    .gathering;
  const run = () => runNotifications(db, { env: runEnv, now: t, fetchImpl: net.fetchImpl });
  const sent = await run();
  assert.equal(net.mails.filter((m) => /Date set/.test(m.subject)).length, 0, 'no email: Rowan switched them off');
  assert.equal(d.got.length, 1);
  assert.equal(d.got[0].title, 'Date set: Meditations, Sat, Mar 6');
  assert.match(d.got[0].body, /^Meditations/);
  assert.match(d.got[0].url, new RegExp(`^https://stoareads.com/clubs/[A-Za-z0-9]+/gatherings/${g.id}`));
  assert.equal(d.got[0].tag, `set:${g.id}`);
  assert.ok(sent.some((s) => s.push && s.subject === d.got[0].title));
  assert.deepEqual(await run(), [], 'once');

  // The gatherings switch off: no push for the day-before reminder either.
  await org('PATCH', '/api/me', { emailUpdates: true, emailPrefs: { gatherings: false } });
  t = T0 + 4 * DAY + HOUR;
  await run();
  assert.equal(d.got.length, 1);
});

test('push: a device its push service says is gone is forgotten', async () => {
  const env = { ...(await vapidEnv()), EMAIL_FROM: 'Stoa <club@stoareads.app>', RESEND_API_KEY: 're_test' };
  const d = await device();
  let gone = false;
  const net = network([d], { status: () => (gone ? 410 : 201) });
  const { db, person } = setup({ env, now: () => T0, fetchImpl: net.fetchImpl });
  const { org } = await newClub(person);
  await org('PUT', '/api/me/push', { push: d.sub });
  gone = true;
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  await org('POST', '/api/gatherings', { bookId: book.id, place: 'Porch', startsAt: T0 + 5 * DAY });
  await runNotifications(db, { env: { ...env, SITE_URL: 'https://stoareads.com' }, now: T0, fetchImpl: net.fetchImpl });
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM push_devices')).n, 0);
});

test('push: erasing an account erases its devices', () => {
  assert.ok(readerEraseWrites('r1').some(([sql, p]) => sql === 'DELETE FROM push_devices WHERE reader_id = ?' && p[0] === 'r1'));
});

test('push: once the sign-in a device was turned on in ends, the device gets nothing and is forgotten', async () => {
  const env = { ...(await vapidEnv()), EMAIL_FROM: 'Stoa <club@stoareads.app>', RESEND_API_KEY: 're_test' };
  const runEnv = { ...env, APP_URL: 'https://stoareads.app/', SITE_URL: 'https://stoareads.com' };
  const [a, b] = [await device(1), await device(2)];
  const net = network([a, b]);
  let t = T0;
  const { db, person } = setup({ env, now: () => t, fetchImpl: net.fetchImpl });
  const { org } = await newClub(person);
  const login = (await org('POST', '/api/me/login-code')).body;
  // A second browser for the same account (a shared family computer), signed in with a one-time code.
  const other = person();
  if (login?.code) await other('POST', '/api/login', { token: login.code });
  await org('PUT', '/api/me/push', { push: a.sub });
  const second = await other('PUT', '/api/me/push', { push: b.sub });
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const run = () => runNotifications(db, { env: runEnv, now: t, fetchImpl: net.fetchImpl });
  a.got.length = 0;
  b.got.length = 0;
  // Signing out in the first browser (from any page: the server ends the session) stops its device.
  await org('POST', '/api/logout');
  await other('POST', '/api/gatherings', { bookId: book.id, place: 'Ana’s porch', startsAt: T0 + 5 * DAY });
  await run();
  assert.equal(a.got.length, 0, 'signed out: nothing reaches the first browser');
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM push_devices WHERE endpoint = ?', [a.sub.endpoint])).n, 0);
  assert.equal(second.status, 200);
  assert.equal(b.got.length, 1, 'the browser still signed in hears');
  // A session that simply expires ends its device too.
  const reader = (await db.first('SELECT reader_id FROM push_devices')).reader_id;
  assert.deepEqual(await devicesFor(db, [reader], T0 + 400 * DAY), []);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM push_devices')).n, 0);
});
