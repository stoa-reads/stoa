// Text messages (SMS) for club news, through Twilio, for members who said yes by text.
//
// A number gets texts only after its owner replies YES to one confirmation text. Organizers may add a
// member's number, and members their own, but either way the number gets a single "Reply YES" text and
// nothing else until it answers. STOP (or any carrier stop word) turns texts off for that number in every
// club, and Stoa keeps the stop so the number is never asked again unless its owner texts START or YES.
//
//   GET    /api/me/phone            { on, phone, status } for the signed-in member in their current club
//   PUT    /api/me/phone            { phone } adds or changes your number -> one confirmation text
//   DELETE /api/me/phone            no more texts to you in this club
//   PUT    /api/members/:id/phone   organizer: { phone } adds a member's number -> one confirmation text
//   DELETE /api/members/:id/phone   organizer, or yourself
//   POST   /api/sms/inbound         Twilio's webhook for replies (signed with the auth token)
//
// Off until the Worker has TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM (a +1 number, or a
// Messaging Service id starting MG). US and Canadian numbers only, for now.

import { requireMember } from './club.js';
import { HttpError, ValidationError, readJson } from './validate.js';

export const smsEnabled = (env) => !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM);

const PRIVATE = { 'cache-control': 'private, no-store' };
const DAY = 24 * 60 * 60 * 1000;
/** How long before an unanswered number may be asked again. */
/** Saving the same unanswered number again re-sends the ask after this long (the caps still apply), for a text
 * that never arrived, as when a carrier held it before the number's registration was approved. */
export const RESEND_AFTER = 10 * 60 * 1000;
const STOP_WORDS = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'REVOKE']);
const YES_WORDS = new Set(['YES', 'START', 'UNSTOP']);
const HELP_WORDS = new Set(['HELP', 'INFO']);
/** The opt-in reply registered with carriers (A2P 10DLC campaign): keep it word for word. */
export const OPTED_IN =
  "StoaReads: You're now opted in to your book club's texts (meeting dates, reminders, votes). Msg frequency varies. Msg & data rates may apply. For help, reply HELP. To opt out, reply STOP.";

/** A US or Canadian number as +1XXXXXXXXXX, or a ValidationError. */
export function normalizePhone(raw) {
  if (typeof raw !== 'string') throw new ValidationError('Phone must be text');
  let digits = raw.replace(/[\s().-]/g, '');
  if (digits.startsWith('+')) {
    if (!digits.startsWith('+1')) throw new ValidationError('Texts go to US and Canadian numbers only for now');
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) throw new ValidationError('That doesn’t look like a US phone number');
  return `+1${digits}`;
}

/** "(555) 123-4567" for showing a stored number. */
export const showPhone = (p) => (p && /^\+1\d{10}$/.test(p) ? `(${p.slice(2, 5)}) ${p.slice(5, 8)}-${p.slice(8)}` : p || null);

/** Curly quotes, dashes and ellipses as plain characters: one of them would make the whole text UCS-2 (70 a segment). */
export const plain = (t) =>
  String(t)
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—·•]/g, '-')
    .replace(/…/g, '...')
    .replace(/[\u00a0\u2009\u202f]/g, ' ');

/** Sends one text. Returns true when Twilio took it. */
export async function sendSms(env, to, body, { fetchImpl = fetch } = {}) {
  const form = new URLSearchParams({ To: to, Body: plain(body) });
  if (String(env.TWILIO_FROM).startsWith('MG')) form.set('MessagingServiceSid', env.TWILIO_FROM);
  else form.set('From', env.TWILIO_FROM);
  try {
    const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    if (!res.ok) {
      // Twilio's error code and reason, for the Worker's logs. Some reasons quote the number, so digits that look like
      // one are taken out first (Vera on #33): a member's phone never lands in the logs.
      const err = await res.json().catch(() => ({}));
      const why = String(err.message || '').replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]');
      console.error(`Text not sent (${res.status} ${err.code || ''} ${why})`.trim());
    }
    return res.ok;
  } catch (e) {
    console.error('Text not sent:', e.message);
    return false;
  }
}

/** Whether Twilio signed this webhook: base64 HMAC-SHA1 of the URL and the sorted form fields. */
export async function twilioSignatureOk(authToken, url, params, signature) {
  if (!signature || !authToken) return false;
  const data =
    url +
    [...params.keys()]
      .sort()
      .map((k) => k + params.get(k))
      .join('');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(authToken), { name: 'HMAC', hash: 'SHA-1' }, false, [
    'sign',
  ]);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  const expected = btoa(String.fromCharCode(...mac));
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

/** The confirmation text a newly added number gets, once. */
/**
 * A club name as it may appear in a text: anything that looks like a link, a domain or an email address is
 * taken out, and it is cut to 40 characters. An organizer types the name, and the ask goes to a number that
 * hasn't agreed to anything yet, so Stoa's registered number must not carry their link or pitch (Vera on #31).
 */
export function smsName(name) {
  const clean = plain(String(name || ''))
    .replace(/\b(?:https?:\/\/|www\.)\S*/gi, ' ')
    .replace(/\S+@\S+/g, ' ')
    .replace(/\S*[a-z0-9]\.[a-z]{2,}\S*/gi, ' ')
    .replace(/[^\w '&,!?()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
  return clean || 'your';
}

/** The one confirmation text. Only the club's name is the organizer's, and smsName cleans it. */
export function askText(club) {
  return `StoaReads: This number was added for ${smsName(club.name)} book club texts (meeting dates, reminders, votes). Reply YES to opt in. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.`;
}

/** Caps on "Reply YES" texts in any 24 hours, so a club can't make Stoa's number text strangers (Vera on #31). */
export const ASK_CAPS = { member: 2, phone: 2, club: 10, all: 300 };

async function askAllowed(db, member, phone, now) {
  const since = now - DAY;
  await db.run('DELETE FROM sms_asks WHERE at <= ?', [since]);
  const count = async (where, args) =>
    (await db.first(`SELECT COUNT(*) AS n FROM sms_asks WHERE at > ?${where}`, [since, ...args])).n;
  return (
    (await count(' AND member_id = ?', [member.id])) < ASK_CAPS.member &&
    (await count(' AND phone = ?', [phone])) < ASK_CAPS.phone &&
    (await count(' AND club_id = ?', [member.club_id])) < ASK_CAPS.club &&
    (await count('', [])) < ASK_CAPS.all
  );
}

const stopped = async (db, phone) => !!(await db.first('SELECT 1 FROM sms_stops WHERE phone = ?', [phone]));

/**
 * Saves a number for a member and sends the one confirmation text when it should: a new number, or an
 * unanswered one last asked over RESEND_AFTER ago (within askAllowed's caps), and never a number that texted STOP.
 */
export async function setPhone(db, env, member, club, phone, { now, fetchImpl }) {
  const old = await db.first('SELECT * FROM sms_numbers WHERE member_id = ?', [member.id]);
  if (old && old.phone === phone && (old.status === 'on' || old.status === 'stopped' || now - (old.asked_at || 0) < RESEND_AFTER))
    return { phone, status: old.status };
  // A number already confirmed in another club by the same person needs no second YES.
  const confirmed =
    member.reader_id &&
    (await db.first(
      `SELECT 1 FROM sms_numbers s JOIN members o ON o.id = s.member_id
        WHERE s.phone = ? AND s.status = 'on' AND o.reader_id = ?`,
      [phone, member.reader_id],
    ));
  const isStopped = await stopped(db, phone);
  const status = isStopped ? 'stopped' : confirmed ? 'on' : 'pending';
  const ask = status === 'pending';
  if (ask && !(await askAllowed(db, member, phone, now)))
    throw new HttpError(429, 'Too many numbers added today. Try again tomorrow.');
  await db.run(
    `INSERT INTO sms_numbers (member_id, club_id, phone, status, asked_at, confirmed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(member_id) DO UPDATE SET phone = excluded.phone, status = excluded.status,
         asked_at = excluded.asked_at, confirmed_at = excluded.confirmed_at`,
    [member.id, member.club_id, phone, status, ask ? now : null, status === 'on' ? now : null, now],
  );
  if (ask) {
    await db.run('INSERT INTO sms_asks (club_id, member_id, phone, at) VALUES (?, ?, ?, ?)', [
      member.club_id,
      member.id,
      phone,
      now,
    ]);
    await sendSms(env, phone, askText(club), { fetchImpl });
  }
  return { phone, status };
}

/** Members' numbers that said yes, by member id, for the notify loop. */
export async function numbersFor(db, clubId) {
  const rows = await db.all("SELECT member_id, phone FROM sms_numbers WHERE club_id = ? AND status = 'on'", [clubId]);
  return new Map(rows.map((r) => [r.member_id, r.phone]));
}

/** One club text: "StoaReads: {club} - {title}. {first line} {link} Reply STOP to opt out.", in plain GSM characters (so 160 a segment, not 70) and two segments at most. */
export function smsText(club, message) {
  const head = `StoaReads: ${smsName(club.name)} - ${message.title}`;
  // The first body line that adds something: the book title is usually in the title already.
  let line = (message.body || '')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && l !== club.name && !message.title.includes(l));
  // "Saturday, March 6, 10 AM–12 PM" under "Date set: Meditations, Sat, Mar 6" needs only its time.
  const day = line?.match(/^(\w+), (\w+) (\d+), (.+)$/);
  if (day && message.title.includes(`${day[1].slice(0, 3)}, ${day[2].slice(0, 3)} ${day[3]}`)) line = day[4];
  const link = message.url && /^https?:/.test(message.url) ? ` ${message.url}` : '';
  const tail = `${link} Reply STOP to opt out.`;
  let text = line ? `${head}. ${/[.!?]$/.test(line) ? line : `${line}.`}` : head;
  const room = 300 - tail.length;
  text = plain(text);
  if (!/[.!?]$/.test(text)) text += '.';
  if (text.length > room) text = `${text.slice(0, room - 3)}...`;
  return text + tail;
}

const statusOf = (row) => (row ? { phone: showPhone(row.phone), status: row.status } : { phone: null, status: null });

export async function handleSms(request, db, { json, env = {}, now: clock = Date.now, fetchImpl = fetch }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (path === '/api/sms/inbound') return inbound(request, db, env, url, clock());
  const own = path === '/api/me/phone';
  const theirs = path.match(/^\/api\/members\/([^/]+)\/phone$/);
  if (!own && !theirs) return null;
  const now = clock();
  const me = await requireMember(db, request, now);
  const target = own ? me : await db.first('SELECT * FROM members WHERE id = ? AND club_id = ?', [theirs[1], me.club_id]);
  if (!target) throw new HttpError(404, 'No such member');
  const self = target.id === me.id;
  if (!self && me.role !== 'organizer') throw new HttpError(403, 'Only organizers can do that');
  const row = () => db.first('SELECT * FROM sms_numbers WHERE member_id = ?', [target.id]);

  if (request.method === 'GET') return json({ on: smsEnabled(env), ...statusOf(await row()) }, 200, PRIVATE);
  if (request.method === 'DELETE') {
    await db.run('DELETE FROM sms_numbers WHERE member_id = ?', [target.id]);
    return json({ on: smsEnabled(env), phone: null, status: null }, 200, PRIVATE);
  }
  if (request.method !== 'PUT') throw new HttpError(405, 'Use GET, PUT or DELETE');
  if (!smsEnabled(env)) throw new HttpError(404, 'Texts aren’t on for this Stoa');
  const body = await readJson(request);
  const phone = normalizePhone(body?.phone);
  const club = await db.first('SELECT id, name FROM clubs WHERE id = ?', [target.club_id]);
  if (!club) throw new HttpError(409, 'Start a club or join one first');
  // An organizer may add a number for a member who hasn't signed in yet (the owner, Dec 20: "I can add the
  // members' phone number for my club"). That's safe because the number gets only the one ask, which carries no
  // organizer-typed link (askText), and askAllowed caps the asks; nothing else is sent until it replies YES.
  await setPhone(db, env, target, club, phone, { now, fetchImpl });
  return json({ on: true, ...statusOf(await row()) }, 200, PRIVATE);
}

const twiml = (text) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Response>${
      text ? `<Message>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</Message>` : ''
    }</Response>`,
    { headers: { 'content-type': 'text/xml' } },
  );

/** Twilio's webhook: YES (or START) turns that number's clubs on, STOP turns every club off and is remembered. */
async function inbound(request, db, env, url, now) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST');
  if (!smsEnabled(env)) throw new HttpError(404, 'Texts aren’t on for this Stoa');
  const params = new URLSearchParams(await request.text());
  // Twilio signs the address it was given; behind the site's gateway that's TWILIO_WEBHOOK_URL.
  const signedUrl = env.TWILIO_WEBHOOK_URL || url.href;
  if (!(await twilioSignatureOk(env.TWILIO_AUTH_TOKEN, signedUrl, params, request.headers.get('x-twilio-signature'))))
    throw new HttpError(403, 'Bad signature');
  let phone;
  try {
    phone = normalizePhone(params.get('From') || '');
  } catch {
    return twiml('');
  }
  const word = (params.get('Body') || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  if (STOP_WORDS.has(word)) {
    await db.batch([
      ['INSERT INTO sms_stops (phone, at) VALUES (?, ?) ON CONFLICT(phone) DO UPDATE SET at = excluded.at', [phone, now]],
      ["UPDATE sms_numbers SET status = 'stopped' WHERE phone = ?", [phone]],
    ]);
    return twiml(''); // the carrier and Twilio send the stop reply themselves
  }
  if (YES_WORDS.has(word)) {
    await db.batch([
      ['DELETE FROM sms_stops WHERE phone = ?', [phone]],
      ["UPDATE sms_numbers SET status = 'on', confirmed_at = ? WHERE phone = ? AND status != 'on'", [now, phone]],
    ]);
    const clubs = await db.all(
      "SELECT c.name FROM sms_numbers s JOIN clubs c ON c.id = s.club_id WHERE s.phone = ? AND s.status = 'on' ORDER BY c.name",
      [phone],
    );
    if (!clubs.length)
      return twiml('StoaReads: no book club has asked to text this number. For help, reply HELP. To opt out, reply STOP.');
    return twiml(OPTED_IN);
  }
  if (HELP_WORDS.has(word)) return twiml('StoaReads: Questions: hello@stoareads.app. Reply STOP to opt out.');
  return twiml('');
}
