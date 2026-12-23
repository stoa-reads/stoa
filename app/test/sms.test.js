import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { askText, normalizePhone, plain, smsName, smsText, twilioSignatureOk } from '../src/sms.js';
import { runNotifications } from '../src/notify.js';
import { vapidKeys } from '../src/push.js';
import { setup, newClub } from './helpers.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2027, 2, 1, 15, 0);
const TWILIO = { TWILIO_ACCOUNT_SID: 'AC_test', TWILIO_AUTH_TOKEN: 'tok_test', TWILIO_FROM: '+18885550100' };
const HOOK = 'https://stoa.test/api/sms/inbound';

/** Twilio's API as a fake: every text Stoa sends, by number. */
function twilio() {
  const texts = [];
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://api.twilio.com/')) {
      assert.equal(init.headers.authorization, `Basic ${btoa('AC_test:tok_test')}`);
      const form = new URLSearchParams(init.body);
      texts.push({ to: form.get('To'), from: form.get('From'), body: form.get('Body') });
      return new Response('{}', { status: 201 });
    }
    return new Response('{}', { status: 200 });
  };
  return { texts, fetchImpl };
}

/** A reply as Twilio posts it, signed the way Twilio signs it. */
function reply(person, from, body, { token = 'tok_test' } = {}) {
  const params = new URLSearchParams({ From: from, Body: body, To: '+18885550100', MessageSid: 'SM1' });
  const data =
    HOOK +
    [...params.keys()]
      .sort()
      .map((k) => k + params.get(k))
      .join('');
  const sig = createHmac('sha1', token).update(data).digest('base64');
  return person().raw('POST', '/api/sms/inbound', params.toString(), {
    'content-type': 'application/x-www-form-urlencoded',
    'x-twilio-signature': sig,
  });
}

async function club(env, opts = {}) {
  const net = twilio();
  let t = opts.t ?? T0;
  const { db, person } = setup({ env, now: () => t, fetchImpl: net.fetchImpl });
  const { org } = await newClub(person);
  const inviteCode = (await org('GET', '/api/me')).body.club.inviteCode;
  const ana = person();
  await ana('POST', '/api/join', { code: inviteCode, name: 'Ana', email: 'ana@example.com' });
  const anaId = (await ana('GET', '/api/me')).body.member.id;
  return { db, person, org, ana, anaId, net, at: (v) => (t = v) };
}

test('sms: phone numbers are US/Canada only and stored as +1', () => {
  assert.equal(normalizePhone('(415) 555-0142'), '+14155550142');
  assert.equal(normalizePhone('1-415-555-0142'), '+14155550142');
  assert.equal(normalizePhone('+1 415 555 0142'), '+14155550142');
  for (const bad of ['555-0142', '+44 20 7946 0958', '(015) 555-0142', 12345]) assert.throws(() => normalizePhone(bad));
});

test('sms: off without Twilio keys', async () => {
  const { org, anaId } = await club({});
  assert.equal((await org('GET', '/api/config')).body.sms, false);
  assert.equal((await org('PUT', `/api/members/${anaId}/phone`, { phone: '4155550142' })).status, 404);
  assert.equal((await org('GET', '/api/me/phone')).body.on, false);
});

test('sms: an organizer adds a number; it gets one ask and nothing more until it says YES', async () => {
  const { db, person, org, ana, anaId, net } = await club(TWILIO);
  assert.equal((await org('GET', '/api/config')).body.sms, true);
  // Members can't add numbers for each other.
  assert.equal(
    (await ana('PUT', `/api/members/${(await org('GET', '/api/me')).body.member.id}/phone`, { phone: '4155550199' })).status,
    403,
  );

  const put = await org('PUT', `/api/members/${anaId}/phone`, { phone: '415 555 0142' });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body, { on: true, phone: '(415) 555-0142', status: 'pending' });
  assert.equal(net.texts.length, 1);
  assert.equal(net.texts[0].to, '+14155550142');
  assert.equal(net.texts[0].from, '+18885550100');
  assert.match(
    net.texts[0].body,
    /^StoaReads: This number was added for Porch Readers book club texts .* Reply YES to opt in\. .*STOP to opt out\.$/,
  );
  // Adding it again doesn't text again.
  await org('PUT', `/api/members/${anaId}/phone`, { phone: '4155550142' });
  assert.equal(net.texts.length, 1);
  // Ana sees it in her own Settings.
  assert.deepEqual((await ana('GET', '/api/me/phone')).body, { on: true, phone: '(415) 555-0142', status: 'pending' });

  // A forged reply is refused.
  assert.equal((await reply(person, '+14155550142', 'YES', { token: 'wrong' })).status, 403);
  // YES turns it on, and says so.
  const yes = await reply(person, '+14155550142', ' yes! ');
  assert.equal(yes.status, 200);
  assert.match(await yes.text(), /<Message>StoaReads: You're now opted in to your book club's texts/);
  assert.equal((await ana('GET', '/api/me/phone')).body.status, 'on');
  assert.equal((await db.first('SELECT status FROM sms_numbers WHERE member_id = ?', [anaId])).status, 'on');
});

test('sms: STOP turns texts off everywhere and the number is never asked again', async () => {
  const { db, person, org, ana, anaId, net } = await club(TWILIO);
  await org('PUT', `/api/members/${anaId}/phone`, { phone: '4155550142' });
  await reply(person, '+14155550142', 'YES');
  const stop = await reply(person, '+14155550142', 'STOP');
  assert.equal(stop.status, 200);
  assert.equal((await ana('GET', '/api/me/phone')).body.status, 'stopped');
  // Removing and re-adding doesn't ask a stopped number again.
  await org('DELETE', `/api/members/${anaId}/phone`);
  net.texts.length = 0;
  assert.equal((await org('PUT', `/api/members/${anaId}/phone`, { phone: '4155550142' })).body.status, 'stopped');
  assert.equal(net.texts.length, 0);
  // START from the number itself turns it back on.
  await reply(person, '+14155550142', 'START');
  assert.equal((await ana('GET', '/api/me/phone')).body.status, 'on');
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM sms_stops')).n, 0);
  // Ana can remove her own number.
  assert.equal((await ana('DELETE', '/api/me/phone')).body.phone, null);
});

test('sms: club news is texted to numbers that said yes, under the kind switches, phone push or not', async () => {
  const env = { ...TWILIO, APP_URL: 'https://stoareads.app/', SITE_URL: 'https://stoareads.com' };
  const { db, person, org, ana, anaId, net, at } = await club(TWILIO);
  await org('PUT', `/api/members/${anaId}/phone`, { phone: '4155550142' });
  const rowanId = (await org('GET', '/api/me')).body.member.id;
  await org('PUT', `/api/members/${rowanId}/phone`, { phone: '4155550111' });
  await reply(person, '+14155550142', 'YES'); // Rowan's never answers
  await db.run('UPDATE members SET email_unconfirmed = NULL'); // club news goes to confirmed members
  net.texts.length = 0;
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  await org('POST', '/api/gatherings', { bookId: book.id, place: 'Ana’s porch', startsAt: T0 + 5 * DAY });
  const run = (t) => runNotifications(db, { env, now: t, fetchImpl: net.fetchImpl });
  const sent = await run(T0);
  assert.equal(net.texts.length, 1, 'only the number that said yes');
  assert.equal(net.texts[0].to, '+14155550142');
  assert.match(
    net.texts[0].body,
    /^StoaReads: Porch Readers - Date set: Meditations, Sat, Mar 6\. 10 AM-12 PM\. https:\/\/stoareads\.com\/clubs\/\S+ Reply STOP to opt out\.$/,
  );
  assert.ok(net.texts[0].body.length <= 300);
  assert.ok(sent.some((s) => s.sms === anaId));
  // Ana turns gathering emails off: no text for the reminder either.
  await ana('PATCH', '/api/me', { emailPrefs: { gatherings: false } });
  at(T0 + 4 * DAY + HOUR);
  await run(T0 + 4 * DAY + HOUR);
  assert.equal(net.texts.length, 1);

  // With phone push on too, the text still goes.
  const keys = await vapidKeys();
  const both = { ...env, VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey };
  await ana('PATCH', '/api/me', { emailPrefs: { gatherings: true } });
  await db.run("UPDATE members SET reader_id = 'r-ana' WHERE id = ?", [anaId]);
  const sid = (await db.first('SELECT substr(token_hash, 1, 16) AS id FROM sessions WHERE member_id = ?', [anaId])).id;
  await db.run(
    "INSERT INTO push_devices (endpoint, reader_id, p256dh, auth, created_at, session_id) VALUES ('https://web.push.apple.com/x', 'r-ana', 'k', 'a', 0, ?)",
    [sid],
  );
  await reply(person, '+14155550111', 'YES'); // Rowan, with no push, is texted
  net.texts.length = 0;
  const book2 = (await org('POST', '/api/books', { title: 'Walden' })).body.book;
  await org('POST', '/api/gatherings', { bookId: book2.id, place: 'Library', startsAt: T0 + 20 * DAY });
  const pushed = await runNotifications(db, {
    env: { ...both, APP_URL: env.APP_URL, SITE_URL: env.SITE_URL },
    now: T0 + 4 * DAY + 2 * HOUR,
    fetchImpl: net.fetchImpl,
  });
  assert.deepEqual(
    net.texts.map((x) => x.to).sort(),
    ['+14155550111', '+14155550142'],
    'email and text both (the owner): Ana has phone push and still gets the text',
  );
  assert.ok(pushed.some((x) => x.sms && /Walden/.test(x.subject)));
});

test('sms: a member who leaves, or a deleted club, takes its numbers with it', async () => {
  const { db, org, anaId } = await club(TWILIO);
  await org('PUT', `/api/members/${anaId}/phone`, { phone: '4155550142' });
  assert.equal((await org('DELETE', `/api/members/${anaId}`)).status < 300, true);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM sms_numbers')).n, 0);
});

test('sms: texts stay within two segments and keep the link whole', () => {
  const long = smsText({ name: 'Porch Readers' }, { title: 'x'.repeat(400), body: 'y', url: 'https://stoareads.com/clubs/abc' });
  assert.ok(long.length <= 300);
  assert.ok(long.endsWith(' https://stoareads.com/clubs/abc Reply STOP to opt out.'));
  assert.equal(smsText({ name: 'C' }, { title: 'T', body: 'C', url: '/clubs' }), 'StoaReads: C - T. Reply STOP to opt out.');
  // Plain characters only, so a text stays 160 a segment.
  assert.match(smsText({ name: 'Ana’s club' }, { title: 'Date set — “Walden”…', body: '' }), /^[\x20-\x7e]+$/);
});

test('sms: the webhook signature check takes only the exact signature', async () => {
  const params = new URLSearchParams({ From: '+14155550142', Body: 'YES' });
  const url = 'https://stoareads.com/api/sms/inbound';
  const good = createHmac('sha1', 'tok').update(`${url}BodyYESFrom+14155550142`).digest('base64');
  assert.equal(await twilioSignatureOk('tok', url, params, good), true);
  assert.equal(await twilioSignatureOk('tok', `${url}?x=1`, params, good), false);
  assert.equal(await twilioSignatureOk('tok', url, params, null), false);
  assert.equal(await twilioSignatureOk('tok', url, params, good.slice(1)), false);
});

test('sms: a reveal goes out as a text with the club average, never who gave what', async () => {
  const env = { ...TWILIO, APP_URL: 'https://stoareads.app/', SITE_URL: 'https://stoareads.com' };
  const { db, person, org, anaId, net } = await club(TWILIO);
  await org('PUT', `/api/members/${anaId}/phone`, { phone: '4155550142' });
  await reply(person, '+14155550142', 'YES');
  await db.run('UPDATE members SET email_unconfirmed = NULL');
  const book = (await org('POST', '/api/books', { title: 'Walden' })).body.book;
  const rowanId = (await org('GET', '/api/me')).body.member.id;
  for (const [id, halves] of [
    [rowanId, 8],
    [anaId, 9],
  ])
    await db.run(
      'INSERT INTO reviews (id, book_id, member_id, rating_halves, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)',
      [`r${id}`, book.id, id, halves],
    );
  await db.run('UPDATE books SET ratings_sealed = 0, ratings_revealed_at = ? WHERE id = ?', [T0, book.id]);
  net.texts.length = 0;
  await runNotifications(db, { env, now: T0 + HOUR, fetchImpl: net.fetchImpl });
  assert.equal(net.texts.length, 1);
  assert.match(
    net.texts[0].body,
    /^StoaReads: Porch Readers - Ratings revealed: Walden\. The club's average for Walden is 4\.3 of 5, from 2 ratings\./,
  );
  await runNotifications(db, { env, now: T0 + 2 * HOUR, fetchImpl: net.fetchImpl });
  assert.equal(net.texts.length, 1, 'once');
});

test('sms: plain() keeps texts to GSM characters (dates use narrow spaces, dashes and dots)', () => {
  assert.equal(plain('10\u202fAM–12\u00a0PM · Ana’s “porch”…'), '10 AM-12 PM - Ana\'s "porch"...');
});

test('sms: "Reply YES" texts are capped per member, per number and per club in any day', async () => {
  const { org, person, ana, anaId, net, at } = await club(TWILIO);
  const add = (n) => org('PUT', `/api/members/${anaId}/phone`, { phone: `415555${String(n).padStart(4, '0')}` });
  assert.equal((await add(1)).status, 200);
  assert.equal((await add(2)).status, 200);
  const over = await add(3);
  assert.equal(over.status, 429);
  assert.equal(net.texts.length, 2);
  // The refused number isn't saved either.
  assert.equal((await ana('GET', '/api/me/phone')).body.phone, '(415) 555-0002');
  // Ana changing her own number counts against the same cap.
  assert.equal((await ana('PUT', '/api/me/phone', { phone: '4155550009' })).status, 429);
  // A day later the cap is clear again.
  at(T0 + DAY + 1);
  assert.equal((await add(3)).status, 200);
  assert.equal(net.texts.length, 3);
  // One number gets at most two asks a day, whoever adds it.
  const inviteCode = (await org('GET', '/api/me')).body.club.inviteCode;
  const join = async (name) => {
    const p = person();
    await p('POST', '/api/join', { code: inviteCode, name, email: `${name}@example.com` });
    return p;
  };
  assert.equal((await (await join('bo'))('PUT', '/api/me/phone', { phone: '4155550003' })).status, 200);
  assert.equal((await (await join('cy'))('PUT', '/api/me/phone', { phone: '4155550003' })).status, 429);
  assert.equal(net.texts.length, 4);
});

test('sms: a club can ask at most ten numbers a day', async () => {
  const { org, person, net } = await club(TWILIO);
  const inviteCode = (await org('GET', '/api/me')).body.club.inviteCode;
  const statuses = [];
  for (let i = 0; i < 11; i++) {
    const p = person();
    await p('POST', '/api/join', { code: inviteCode, name: `M${i}`, email: `m${i}@example.com` });
    statuses.push((await p('PUT', '/api/me/phone', { phone: `41555501${String(i).padStart(2, '0')}` })).status);
  }
  assert.deepEqual(statuses, [...Array(10).fill(200), 429]);
  assert.equal(net.texts.length, 10);
});

test('sms: an organizer can add a number for someone who has not signed in yet, who gets texts after YES', async () => {
  const { db, person, org, net } = await club(TWILIO);
  const added = await org('POST', '/api/club/members', { email: 'cy@example.com', name: 'Cy' });
  assert.equal(added.status, 201);
  const put = await org('PUT', `/api/members/${added.body.member.id}/phone`, { phone: '4155550177' });
  assert.equal(put.status, 200);
  assert.equal(net.texts.length, 1);
  assert.match(net.texts[0].body, /^StoaReads: This number was added for Porch Readers/);
  // Nothing more until YES.
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  await org('POST', '/api/gatherings', { bookId: book.id, place: 'Porch', startsAt: T0 + 5 * DAY });
  await runNotifications(db, { env: TWILIO, now: T0, fetchImpl: net.fetchImpl });
  assert.equal(net.texts.filter((t) => t.to === '+14155550177').length, 1);
  await reply(person, '+14155550177', 'YES');
  // The next club news reaches Cy by text, though Stoa won't email an address nobody has confirmed.
  const book2 = (await org('POST', '/api/books', { title: 'Walden' })).body.book;
  await org('POST', '/api/gatherings', { bookId: book2.id, place: 'Porch', startsAt: T0 + 20 * DAY });
  const sent = await runNotifications(db, { env: TWILIO, now: T0 + HOUR, fetchImpl: net.fetchImpl });
  const cy = net.texts.filter((t) => t.to === '+14155550177');
  assert.equal(cy.length, 2);
  assert.match(cy[1].body, /^StoaReads: Porch Readers - .*Walden\. .*Reply STOP to opt out\.$/);
  assert.ok(!sent.some((x) => x.to === 'cy@example.com'));
});

test('sms: the organizer-typed club name never carries a link, a domain or an address', () => {
  assert.equal(smsName('Porch Readers'), 'Porch Readers');
  assert.equal(smsName('Win a free iPhone at evil.example'), 'Win a free iPhone at');
  assert.equal(smsName('Go to https://x.co/a now'), 'Go to now');
  assert.equal(smsName('www.evil.test'), 'your');
  assert.equal(smsName('Mail me@evil.test'), 'Mail');
  assert.ok(smsName('x'.repeat(80)).length <= 40);
  assert.doesNotMatch(askText({ name: 'Win a free iPhone at evil.example' }), /evil|example/);
});

test('sms: saving the same unanswered number again re-sends the ask after ten minutes, within the caps', async () => {
  const { ana, net, at } = await club(TWILIO);
  assert.equal((await ana('PUT', '/api/me/phone', { phone: '4155550142' })).status, 200);
  assert.equal(net.texts.length, 1);
  at(T0 + 5 * 60 * 1000);
  await ana('PUT', '/api/me/phone', { phone: '4155550142' });
  assert.equal(net.texts.length, 1, 'not again within ten minutes');
  at(T0 + 11 * 60 * 1000);
  assert.equal((await ana('PUT', '/api/me/phone', { phone: '4155550142' })).status, 200);
  assert.equal(net.texts.length, 2);
  // A third ask the same day is over the cap.
  at(T0 + 30 * 60 * 1000);
  assert.equal((await ana('PUT', '/api/me/phone', { phone: '4155550142' })).status, 429);
  assert.equal(net.texts.length, 2);
});

test("sms: a failed send logs Twilio's code and reason, never the number", async () => {
  const { sendSms } = await import('../src/sms.js');
  const logged = [];
  const was = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  try {
    const ok = await sendSms(TWILIO, '+14155550142', 'hi', {
      fetchImpl: async () =>
        new Response(JSON.stringify({ code: 21211, message: "The 'To' number +1 (415) 555-0142 is not a valid phone number." }), {
          status: 400,
        }),
    });
    assert.equal(ok, false);
  } finally {
    console.error = was;
  }
  assert.equal(logged.length, 1);
  assert.match(logged[0], /21211/);
  assert.doesNotMatch(logged[0], /555|0142|415/);
});
