// Phone notifications (Web Push) for club news: the same things club emails say (notify.js), on a member's phone or
// computer, for members who turn it on in Settings. On only when the server has a VAPID key pair (VAPID_PUBLIC_KEY and
// VAPID_PRIVATE_KEY Worker secrets); without them nothing here runs and Settings shows nothing.
//
// The encryption (RFC 8291, aes128gcm) and signing (RFC 8292, VAPID) below are Venn's, copied from
// Venn's src/push.js at 714aa6e (MIT, the owner's own project; only the default VAPID subject differs): WebCrypto only, no dependencies. Fix bugs there
// first and copy them back. The rest of this file is Stoa's: devices belong to a reader (the account), not to one club
// membership, so one switch covers every club, and the per-kind switches in Settings apply to phone and email alike.
// Nothing here goes to Venn or any other service but the browser's own push service (Apple, Google, Mozilla or
// Microsoft), and what it carries is encrypted for the device.
//
//   GET  /api/me/push   signed in: { on, devices }: whether this server can push, and how many devices you have
//   PUT  /api/me/push   signed in: { push: subscription } adds this device (and sends a first notification),
//                                  { pushRemove: endpoint } drops it

import { requireAccount } from './club.js';
import { sessionAlive } from './auth.js';
import { readerIdFor } from './reading.js';
import { HttpError, ValidationError, readJson } from './validate.js';

const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;

export const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const fromB64url = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
};

export const pushEnabled = (env) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

// The push services browsers use. A subscription's endpoint must be one of them, so the server never
// posts to an address someone made up.
const PUSH_HOSTS = ['push.apple.com', 'fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com'];

/** A browser's push subscription ({ endpoint, keys: { p256dh, auth } }), checked; throws if it isn't one. */
export function checkSubscription(sub) {
  let url;
  try {
    url = new URL(sub?.endpoint);
  } catch {
    throw new TypeError('Not a push subscription');
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || !PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) || sub.endpoint.length > 1024)
    throw new TypeError('Not a push service this server knows');
  let p256dh, auth;
  try {
    p256dh = fromB64url(sub.keys?.p256dh);
    auth = fromB64url(sub.keys?.auth);
  } catch {
    throw new TypeError('Not a push subscription');
  }
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) throw new TypeError('Not a push subscription');
  return { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
}

/** A new VAPID key pair, as base64url: the public key (65 bytes, uncompressed) and the private one (32). */
export async function vapidKeys() {
  const pair = await subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await subtle().exportKey('jwk', pair.privateKey);
  return { publicKey: b64url(await subtle().exportKey('raw', pair.publicKey)), privateKey: jwk.d };
}

async function hkdf(salt, ikm, info, bytes) {
  const key = await subtle().importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** The payload encrypted for one subscription (RFC 8291): one aes128gcm record, with its header. */
export async function encrypt(payload, { p256dh, auth }) {
  const uaPublic = fromB64url(p256dh);
  const local = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await subtle().exportKey('raw', local.publicKey));
  const uaKey = await subtle().importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(fromB64url(auth), shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await subtle().importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // The payload, then 0x02: this is the last (and only) record.
  const data = concat(enc.encode(payload), Uint8Array.of(2));
  const sealed = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonce }, key, data));
  const header = new Uint8Array(21);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, 4096); // record size
  header[20] = asPublic.length;
  return concat(header, asPublic, sealed);
}

/** The VAPID Authorization header for a push service (RFC 8292): a signed token good for 12 hours. */
export async function vapidAuth(endpoint, env, now) {
  const pub = fromB64url(env.VAPID_PUBLIC_KEY);
  const jwk = { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY, x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33)) };
  const key = await subtle().importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o) => b64url(enc.encode(JSON.stringify(o)));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: env.VAPID_SUBJECT || 'https://stoareads.com', // Venn's default is its own address
  })}`;
  const sig = await subtle().sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(body));
  return `vapid t=${body}.${b64url(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

/**
 * Send one notification ({ title, body, url }) to one subscription. Resolves to { ok, status, gone }:
 * gone means the device has unsubscribed (404 or 410), so the subscription can be forgotten.
 */
export async function sendPush(sub, message, env, { fetchImpl = fetch, now = Date.now() } = {}) {
  const res = await fetchImpl(sub.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapidAuth(sub.endpoint, env, now),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '86400',
      urgency: 'normal',
    },
    body: await encrypt(JSON.stringify(message), sub.keys),
    signal: AbortSignal.timeout(5000),
  });
  return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
}

// ---- Stoa's part ----

/** Most devices one reader can be notified on: a phone, a laptop and a few more. The oldest goes first. */
export const MAX_DEVICES = 5;
const PRIVATE = { 'cache-control': 'private, no-store', vary: 'Cookie' };

/**
 * The devices of these readers whose sign-in is still live: [{ reader_id, endpoint, keys }]. A device turned on in a
 * session that has ended (signed out on any page, signed out from another device, or expired) is forgotten here, so it
 * never gets the account's news after the person left that browser.
 */
export async function devicesFor(db, readerIds, now = Date.now()) {
  const ids = [...new Set(readerIds.filter(Boolean))];
  if (!ids.length) return [];
  const rows = await db.all(
    `SELECT d.reader_id, d.endpoint, d.p256dh, d.auth, s.created_at, s.last_seen_at
       FROM push_devices d LEFT JOIN sessions s ON substr(s.token_hash, 1, 16) = d.session_id
      WHERE d.reader_id IN (${ids.map(() => '?').join(', ')})`,
    ids,
  );
  const live = [];
  for (const r of rows) {
    if (r.created_at != null && sessionAlive(r, now)) live.push(r);
    else await db.run('DELETE FROM push_devices WHERE endpoint = ?', [r.endpoint]);
  }
  return live.map((r) => ({ reader_id: r.reader_id, endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }));
}

/**
 * Sends one message ({ title, body, url, tag }) to each of these devices. A device the push service says is gone is
 * forgotten; any other failure is logged and skipped. Resolves to how many devices took it.
 */
export async function pushToDevices(db, env, devices, message, { fetchImpl = fetch, now = Date.now() } = {}) {
  if (!pushEnabled(env) || !devices.length) return 0;
  const took = [];
  for (const d of devices) {
    try {
      const res = await sendPush(d, message, env, { fetchImpl, now });
      if (res.ok) took.push(d.endpoint);
      else if (res.gone) await db.run('DELETE FROM push_devices WHERE endpoint = ?', [d.endpoint]);
      else console.error(`Push refused (${res.status})`);
    } catch (e) {
      console.error('Could not push:', e?.message || e);
    }
  }
  if (took.length)
    await db.run(`UPDATE push_devices SET used_at = ? WHERE endpoint IN (${took.map(() => '?').join(', ')})`, [now, ...took]);
  return took.length;
}

/** Handles /api/me/push, or returns null for any other path. */
export async function handlePush(request, db, { json, env = {}, now: clock = Date.now, fetchImpl = fetch }) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path !== '/api/me/push') return null;
  const now = clock();
  const me = await requireAccount(db, request, now);
  const readerId = await readerIdFor(db, me);
  const count = async () => (await db.first('SELECT COUNT(*) AS n FROM push_devices WHERE reader_id = ?', [readerId]))?.n || 0;
  if (request.method === 'GET') return json({ on: pushEnabled(env), devices: await count() }, 200, PRIVATE);
  if (request.method !== 'PUT') throw new HttpError(405, 'Use GET or PUT');
  if (!pushEnabled(env)) throw new HttpError(404, 'Phone notifications aren’t on for this Stoa');
  const body = await readJson(request);
  if (body?.pushRemove !== undefined) {
    if (typeof body.pushRemove !== 'string') throw new ValidationError('pushRemove must be an endpoint');
    // Only your own device: someone else's endpoint is left alone.
    await db.run('DELETE FROM push_devices WHERE endpoint = ? AND reader_id = ?', [body.pushRemove, readerId]);
    return json({ on: true, devices: await count() }, 200, PRIVATE);
  }
  let sub;
  try {
    sub = checkSubscription(body?.push);
  } catch (e) {
    throw new ValidationError(e.message);
  }
  // A device belongs to whoever turned it on last, so a shared computer never notifies someone who signed out of it.
  await db.run(
    `INSERT INTO push_devices (endpoint, reader_id, p256dh, auth, created_at, session_id) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET reader_id = excluded.reader_id, p256dh = excluded.p256dh, auth = excluded.auth,
         created_at = excluded.created_at, session_id = excluded.session_id`,
    [sub.endpoint, readerId, sub.keys.p256dh, sub.keys.auth, now, me.session_id],
  );
  const extra = (await count()) - MAX_DEVICES;
  if (extra > 0)
    await db.run(
      'DELETE FROM push_devices WHERE endpoint IN (SELECT endpoint FROM push_devices WHERE reader_id = ? ORDER BY created_at ASC LIMIT ?)',
      [readerId, extra],
    );
  // A first one straight away, so it's plain it works.
  await pushToDevices(
    db,
    env,
    [sub],
    {
      title: 'Stoa',
      body: 'Notifications are on. Club dates, reminders and votes will show up here.',
      url: '/clubs',
      tag: 'stoa-on',
    },
    { fetchImpl, now },
  );
  return json({ on: true, devices: await count() }, 200, PRIVATE);
}
