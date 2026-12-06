import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runNotifications, formatWhen } from '../src/notify.js';
import { setup, newClub } from './helpers.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2027, 2, 1, 15, 0); // Monday, March 1 2027, 10 AM in New York
const env = { EMAIL_FROM: 'Stoa <club@stoareads.app>', RESEND_API_KEY: 're_test', APP_URL: 'https://stoareads.app/' };
// Production sets SITE_URL (wrangler.toml); the timer's emails link there. Club setup in the tests runs without it.
const runEnv = { ...env, SITE_URL: 'https://stoareads.com' };

function mailbox() {
  const sent = [];
  const fetchImpl = async (url, init) => {
    assert.equal(String(url), 'https://api.resend.com/emails');
    sent.push(JSON.parse(init.body));
    return new Response('{"id":"x"}', { status: 200 });
  };
  return { sent, fetchImpl };
}

/** Opens the confirmation link that joining sent to this address, as its owner would. */
async function confirmFromMail(person, sent, to) {
  const mail = sent.findLast((m) => [].concat(m.to).includes(to) && /Confirm your email/.test(m.subject));
  assert.ok(mail, `no confirmation sent to ${to}`);
  const token = mail.text.match(/confirm-email#([\w-]+)/)[1];
  assert.equal((await person('POST', '/api/email/confirm', { token })).status, 200);
}

async function club({ confirmed = true } = {}) {
  let t = T0;
  const mail = mailbox();
  const { db, person } = setup({ env, now: () => t, fetchImpl: mail.fetchImpl });
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' });
  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' }); // no email, so no updates
  if (confirmed) await confirmFromMail(ana, mail.sent, 'ana@example.com');
  mail.sent.length = 0; // forget anything sent while joining
  const run = () => runNotifications(db, { env: runEnv, now: t, fetchImpl: mail.fetchImpl });
  return { db, org, ana, club, person, mail, run, at: (ms) => (t = ms) };
}

test('formatWhen reads naturally in the club’s time zone', () => {
  assert.equal(formatWhen(T0, 'America/New_York'), 'Monday, March 1 at 10 AM');
  assert.equal(formatWhen(T0 + 30 * 60 * 1000, 'America/New_York'), 'Monday, March 1 at 10:30 AM');
});

test('nothing is sent when email is not set up', async () => {
  const { db } = await club();
  assert.deepEqual(await runNotifications(db, { env: {}, now: T0 }), []);
});

test('a set date is announced once, then a reminder goes out the day before', async () => {
  const { org, run, at, mail } = await club();
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, place: 'Ana’s porch', startsAt: T0 + 5 * DAY })).body
    .gathering;

  let sent = await run();
  assert.deepEqual(sent.map((s) => s.to).sort(), ['ana@example.com', 'rowan@example.com']);
  assert.equal(sent[0].subject, 'Date set: Meditations, Sat, Mar 6');
  assert.equal(mail.sent[0].from, '"Porch Readers via StoaReads" <club@stoareads.app>');
  const body = mail.sent[0].text;
  assert.match(body, /^The date is set\n\nHi (Ana|Rowan),\n\nMeditations\n/);
  assert.doesNotMatch(body, /Reading: Meditations/, 'the title already names the book');
  assert.match(body, /Ana’s porch/);
  assert.match(body, new RegExp(`https://stoareads.com/clubs/[A-Za-z0-9]+/gatherings/${g.id}`));
  assert.match(body, /Hosted by Rowan/);
  assert.match(body, /Choose your emails: https:\/\/stoareads.com\/settings/);
  assert.match(body, /Stop gathering emails: https:\/\/stoareads.com\/unsubscribe#[A-Za-z0-9]{32}&kind=gatherings/);
  assert.doesNotMatch(body, /stoareads\.app/);
  assert.match(mail.sent[0].html, /<a [^>]*href="https:\/\/stoareads.com\/clubs\/[A-Za-z0-9]+\/gatherings\//);
  assert.equal(mail.sent[0].attachments[0].filename, 'event.ics');
  assert.match(
    mail.sent[0].headers['List-Unsubscribe'],
    /^<https:\/\/stoareads.com\/api\/unsubscribe\/[A-Za-z0-9]{32}\?kind=gatherings>$/,
  );
  assert.equal(mail.sent[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  assert.deepEqual(await run(), [], 'each email goes out once');

  at(T0 + 4 * DAY + HOUR); // 23 hours before
  sent = await run();
  assert.equal(sent.length, 2);
  assert.match(sent[0].subject, /^Tomorrow: /);
  assert.deepEqual(await run(), []);

  // Moving the date announces the new one.
  at(T0);
  await org('POST', `/api/gatherings/${g.id}/finalize`, { start: T0 + 10 * DAY });
  sent = await run();
  assert.equal(sent.length, 2);
  assert.equal(sent[0].subject, 'New time: Meditations, Thu, Mar 11');

  // Past gatherings are left alone.
  at(T0 + 20 * DAY);
  assert.deepEqual(await run(), []);
});

test('announcements reach everyone but their author; old ones are not news', async () => {
  const { org, run, at } = await club();
  await org('POST', '/api/posts', { on: 'club', kind: 'announcement', body: 'Bring a favourite passage.' });
  const sent = await run();
  assert.deepEqual(
    sent.map((s) => s.to),
    ['ana@example.com'],
  );
  assert.equal(sent[0].subject, 'Rowan: Bring a favourite passage.');

  at(T0 + 3 * DAY);
  await org('POST', '/api/posts', { on: 'club', body: 'Just a comment, no email.' });
  assert.deepEqual(await run(), []);
});

test('an open vote is announced once', async () => {
  const { org, run } = await club();
  const a = (await org('POST', '/api/books', { title: 'A' })).body.book;
  const b = (await org('POST', '/api/books', { title: 'B' })).body.book;
  await org('POST', '/api/votes', { title: 'Spring pick', bookIds: [a.id, b.id], closesAt: T0 + 3 * DAY });
  const sent = await run();
  assert.equal(sent.length, 2);
  assert.equal(sent[0].subject, 'Vote open: Spring pick');
  assert.deepEqual(await run(), []);
});

test('members can switch email updates off on their profile', async () => {
  const { ana, org, run } = await club();
  const me = (await ana('PATCH', '/api/me', { emailUpdates: false })).body.member;
  assert.equal(me.emailUpdates, false);
  assert.equal((await org('GET', '/api/club')).body.members.find((m) => m.name === 'Ana').emailUpdates, undefined);
  await org('POST', '/api/posts', { on: 'club', kind: 'announcement', body: 'Hello' });
  assert.deepEqual(await run(), []);
  assert.equal((await ana('PATCH', '/api/me', { emailUpdates: true })).body.member.emailUpdates, true);
});

test('a week before, then an RSVP nudge to those who haven’t answered, never two at once', async () => {
  const { org, ana, run, at, mail } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'Spring gathering', place: 'Library', startsAt: T0 + 14 * DAY })).body
    .gathering;
  assert.equal((await run()).length, 2, 'the date is announced');

  at(T0 + 7 * DAY + HOUR);
  let sent = await run();
  assert.equal(sent.length, 2);
  assert.match(sent[0].subject, /^Next week: Spring gathering/);
  assert.deepEqual(await run(), []);

  await org('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'going' });
  at(T0 + 11 * DAY + HOUR);
  sent = await run();
  assert.deepEqual(
    sent.map((s) => s.to),
    ['ana@example.com'],
    'only Ana has not answered',
  );
  assert.equal(sent[0].subject, 'Are you coming to Spring gathering?');
  assert.match(mail.sent.at(-1).text, /1 going so far/);
  assert.match(mail.sent.at(-1).text, /kind=rsvp/);
  assert.deepEqual(await run(), []);

  await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'maybe' });
  at(T0 + 13 * DAY + HOUR);
  assert.equal((await run()).length, 2, 'everyone gets the day-before reminder');
});

// I-07 (QA2-06): "Next week" and "Tomorrow" skip whoever answered Can't go; maybe and no answer still get them.
test('reminders skip members who can’t come', async () => {
  const { org, ana, run, at } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'Spring gathering', startsAt: T0 + 14 * DAY })).body.gathering;
  await run();
  await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'no' });
  at(T0 + 7 * DAY + HOUR);
  let sent = await run();
  assert.deepEqual(
    sent.map((s) => [s.to, s.subject.split(':')[0]]),
    [['rowan@example.com', 'Next week']],
  );
  at(T0 + 13 * DAY + HOUR);
  sent = await run();
  assert.deepEqual(
    sent.map((s) => [s.to, s.subject.split(':')[0]]),
    [['rowan@example.com', 'Tomorrow']],
  );
  // Changing their mind brings them back for anything still to come.
  const h = (await org('POST', '/api/gatherings', { title: 'Summer gathering', startsAt: T0 + 20 * DAY })).body.gathering;
  await ana('PUT', `/api/gatherings/${h.id}/rsvp`, { answer: 'no' });
  await ana('PUT', `/api/gatherings/${h.id}/rsvp`, { answer: 'maybe' });
  at(T0 + 19 * DAY + HOUR);
  assert.ok((await run()).some((s) => s.to === 'ana@example.com' && /^Tomorrow: Summer/.test(s.subject)));
});

test('a gathering set three days ahead gets its announcement, not a pile of reminders', async () => {
  const { org, run, at } = await club();
  await org('POST', '/api/gatherings', { title: 'Soon', startsAt: T0 + 3 * DAY });
  let sent = await run();
  assert.equal(sent.length, 2);
  assert.match(sent[0].subject, /^Date set: Soon, /);
  at(T0 + HOUR);
  assert.deepEqual(await run(), [], 'no RSVP nudge the same day the date went out');
  at(T0 + 2 * DAY + 2 * HOUR);
  sent = await run();
  assert.match(sent[0].subject, /^Tomorrow: Soon/);
});

test('members choose which kinds of email they get', async () => {
  const { ana, org, run } = await club();
  const me = (await ana('PATCH', '/api/me', { emailPrefs: { announcements: false } })).body.member;
  assert.deepEqual(me.emailPrefs, { gatherings: true, rsvp: true, announcements: false, votes: true });
  assert.equal((await ana('PATCH', '/api/me', { emailPrefs: { nope: true } })).status, 400);
  assert.equal((await ana('PATCH', '/api/me', { emailPrefs: 'off' })).status, 400);

  await org('POST', '/api/posts', { on: 'club', kind: 'announcement', body: 'Hello' });
  const a = (await org('POST', '/api/books', { title: 'A' })).body.book;
  const b = (await org('POST', '/api/books', { title: 'B' })).body.book;
  await org('POST', '/api/votes', { title: 'Pick', bookIds: [a.id, b.id] });
  const sent = await run();
  assert.deepEqual(
    sent.filter((s) => s.to === 'ana@example.com').map((s) => s.subject),
    ['Vote open: Pick'],
  );
});

test('the unsubscribe link works without signing in, for one kind or all, and can be undone', async () => {
  const { ana, org, run, mail, db } = await club();
  await org('POST', '/api/posts', { on: 'club', kind: 'announcement', body: 'Hello' });
  await run();
  const token = mail.sent.find((m) => m.to[0] === 'ana@example.com').text.match(/unsubscribe#([A-Za-z0-9]{32})/)[1];
  const { token: stored } = await db.first("SELECT unsubscribe_token AS token FROM members WHERE name = 'Ana'");
  assert.equal(token, stored);

  const raw = org.raw;
  const call = async (method, path) => {
    const res = await raw(method, path, method === 'POST' ? 'List-Unsubscribe=One-Click' : undefined, {
      'content-type': 'application/x-www-form-urlencoded',
    });
    return { status: res.status, body: await res.json() };
  };
  let res = await call('GET', `/api/unsubscribe/${token}?kind=announcements`);
  assert.equal(res.status, 200);
  assert.equal(res.body.name, 'Ana');
  assert.equal(res.body.club, 'Porch Readers');
  assert.equal(res.body.prefs.announcements, true, 'looking does not unsubscribe');

  res = await call('POST', `/api/unsubscribe/${token}?kind=announcements`);
  assert.equal(res.body.prefs.announcements, false);
  assert.equal((await ana('GET', '/api/me')).body.member.emailPrefs.announcements, false);

  res = await call('POST', `/api/unsubscribe/${token}/undo?kind=announcements`);
  assert.equal(res.body.prefs.announcements, true);

  res = await call('POST', `/api/unsubscribe/${token}`);
  assert.equal(res.body.emailUpdates, false);
  assert.equal((await ana('GET', '/api/me')).body.member.emailUpdates, false);

  assert.equal((await call('POST', `/api/unsubscribe/${token}?kind=bogus`)).status, 400);
  assert.equal((await call('GET', `/api/unsubscribe/${'x'.repeat(32)}`)).status, 404);
});

test('one club’s error or a failed sweep doesn’t stop other clubs’ emails', async () => {
  const { db, org, at, mail } = await club();
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  await org('POST', '/api/gatherings', { bookId: book.id, place: 'Ana’s porch', startsAt: T0 + 5 * DAY });
  // A club made earlier whose data can't be read, and a sweep that fails.
  await db.run('INSERT INTO clubs (id, name, timezone, created_at) VALUES (?, ?, ?, ?)', ['broken', 'Broken', 'UTC', 0]);
  const flaky = {
    ...db,
    run: (sql, params) => (/DELETE FROM rate_limits/.test(sql) ? Promise.reject(new Error('D1 busy')) : db.run(sql, params)),
    all: (sql, params) => (params?.[0] === 'broken' ? Promise.reject(new Error('bad row')) : db.all(sql, params)),
  };
  const errors = console.error;
  console.error = () => {};
  try {
    at(T0);
    const sent = await runNotifications(flaky, { env, now: T0, fetchImpl: mail.fetchImpl });
    assert.deepEqual(sent.map((s) => s.to).sort(), ['ana@example.com', 'rowan@example.com']);
  } finally {
    console.error = errors;
  }
});

test('someone who typed their email when joining gets club email only after opening the link sent there', async () => {
  const { org, ana, mail, run } = await club({ confirmed: false });
  assert.equal((await ana('GET', '/api/me')).body.member.emailConfirmed, false);
  const a = (await org('POST', '/api/books', { title: 'A' })).body.book;
  const b = (await org('POST', '/api/books', { title: 'B' })).body.book;
  await org('POST', '/api/votes', { title: 'Spring pick', bookIds: [a.id, b.id], closesAt: T0 + 3 * DAY });
  const before = await run();
  assert.deepEqual(before.map((m) => m.to).flat(), ['rowan@example.com']);

  // Asking again from Settings re-sends the link to the same address, with no "your email is changing" notice.
  mail.sent.length = 0;
  const again = await ana('POST', '/api/me/email', { email: 'ana@example.com' });
  assert.equal(again.body.pendingEmail, 'ana@example.com');
  assert.equal(mail.sent.length, 1);
  assert.match(mail.sent[0].text, /so reminders from Porch Readers on Stoa reach you/);
  await confirmFromMail(ana, mail.sent, 'ana@example.com');
  const me = (await ana('GET', '/api/me')).body.member;
  assert.equal(me.emailConfirmed, true);
  assert.equal(me.email, 'ana@example.com');

  const c = (await org('POST', '/api/books', { title: 'C' })).body.book;
  await org('POST', '/api/votes', { title: 'Summer pick', bookIds: [a.id, c.id], closesAt: T0 + 3 * DAY });
  assert.ok((await run()).some((m) => [].concat(m.to).includes('ana@example.com')));
});

test('someone an organizer added by email gets club email only once they have signed in', async () => {
  const { org, person, mail, run } = await club();
  const res = await org('POST', '/api/club/members', { email: 'dan@example.com', name: 'Dan' });
  assert.equal(res.status, 201);
  const added = mail.sent.find((m) => [].concat(m.to).includes('dan@example.com'));
  assert.ok(added, 'the "you were added" email itself still goes');

  const a = (await org('POST', '/api/books', { title: 'A' })).body.book;
  const b = (await org('POST', '/api/books', { title: 'B' })).body.book;
  await org('POST', '/api/votes', { title: 'Spring pick', bookIds: [a.id, b.id], closesAt: T0 + 3 * DAY });
  mail.sent.length = 0;
  const before = (await run()).flatMap((m) => [].concat(m.to));
  assert.ok(before.includes('ana@example.com'));
  assert.ok(!before.includes('dan@example.com'), 'no club email before Dan has opened his link');

  const dan = person();
  const token = added.text.match(/login#([A-Za-z0-9]{32})/)[1];
  assert.equal((await dan('POST', '/api/login', { token })).status, 200);
  const c = (await org('POST', '/api/books', { title: 'C' })).body.book;
  await org('POST', '/api/votes', { title: 'Summer pick', bookIds: [a.id, c.id], closesAt: T0 + 3 * DAY });
  assert.ok((await run()).some((m) => [].concat(m.to).includes('dan@example.com')));
});

test('a quiet club costs the timer nothing beyond one query, so busy clubs never run out of room', async () => {
  const { db, org, run, at } = await club();
  const b = (await org('POST', '/api/books', { title: 'Far off' })).body.book;
  await org('POST', '/api/gatherings', { title: 'Autumn', startsAt: T0 + 30 * DAY, bookId: b.id });
  assert.equal((await run()).length > 0, true, 'the date-set email goes out');
  at(T0 + 3 * DAY); // announced, still weeks away, no news: nothing to look at
  const asked = [];
  for (const k of ['run', 'all', 'first']) {
    const f = db[k];
    db[k] = (sql, ...args) => (asked.push(sql), f(sql, ...args));
  }
  assert.deepEqual(await run(), []);
  assert.deepEqual(
    asked.filter((sql) => /FROM (members|gatherings|votes) WHERE club_id/.test(sql)),
    [],
    'no club looked at closely',
  );
  at(T0 + 23 * DAY + HOUR); // a week to go: the club is back in the running
  assert.ok((await run()).some((m) => /^Next week/.test(m.subject)));
});

// W2-1: the reminders prepare people (notes, questions, the Before we meet steps) instead of
// pressing them to finish, the same as the gathering page (SP-05) and the /guide.
test('the week-before and day-before emails carry the notes, the question count and #before', async () => {
  const { org, run, at, mail } = await club();
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, place: 'Library', startsAt: T0 + 14 * DAY })).body.gathering;
  await org('PATCH', `/api/gatherings/${g.id}`, {
    notes: 'Read books 1 to 4.',
    questions: ['What stuck with you?', 'Would you keep a journal like his?'],
  });
  await run(); // the date is announced

  at(T0 + 7 * DAY + HOUR);
  await run();
  const week = mail.sent.find((m) => /^Next week/.test(m.subject));
  assert.doesNotMatch(week.text, /finish the book/i);
  assert.match(week.text, /^Next week\n\nHi (Ana|Rowan),\n\nMeditations\n/);
  assert.match(week.text, /From Rowan:\n {2}Read books 1 to 4\./);
  assert.match(week.text, /2 questions to think about\. Come even if you haven’t finished\./);
  assert.match(week.text, new RegExp(`Before we meet:\nhttps://stoareads\\.com/clubs/[A-Za-z0-9]+/gatherings/${g.id}#before`));

  at(T0 + 13 * DAY + HOUR);
  await run();
  const tomorrow = mail.sent.find((m) => /^Tomorrow/.test(m.subject));
  assert.match(tomorrow.text, /^Tomorrow\n/);
  assert.match(tomorrow.text, /Come even if you haven’t finished\./);
  assert.match(tomorrow.text, /From Rowan:\n {2}Read books 1 to 4\./);
  assert.match(tomorrow.text, /2 questions to think about/);
  assert.match(tomorrow.text, /#before/);
});

test('a Stoa pick counts its own questions; no book, notes or questions adds nothing', async () => {
  const { org, run, at, mail } = await club();
  const pick = (await org('POST', '/api/books', { pickId: 'meditations' })).body.book;
  const g = (await org('POST', '/api/gatherings', { bookId: pick.id, startsAt: T0 + 14 * DAY })).body.gathering;
  await org('POST', '/api/gatherings', { title: 'Social', startsAt: T0 + 15 * DAY });
  await run();
  at(T0 + 8 * DAY + HOUR);
  await run();
  const withPick = mail.sent.find((m) => m.subject.includes(g.title) && /^Next week/.test(m.subject));
  assert.match(withPick.text, new RegExp(`${pick.stoaQuestions.length} questions to think about`));
  assert.doesNotMatch(withPick.text, /From Rowan:/);
  const social = mail.sent.find((m) => /^Next week: Social/.test(m.subject));
  assert.doesNotMatch(social.text, /Come even if|questions to think about|From Rowan:/);
});
