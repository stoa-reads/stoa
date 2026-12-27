// SPEC-CLUB-EMAILS §7 tests: subjects, first names, From, links and the calendar invite. Fixtures only; nothing is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runNotifications } from '../src/notify.js';
import {
  subjectLine,
  firstName,
  greeting,
  fromHeader,
  fromAddress,
  cleanDisplay,
  foldLine,
  firstWords,
  renderEmail,
} from '../src/mail.js';
import { knownPath } from '../public/routes.js';
import {
  signInMail,
  addedMail,
  invitedMail,
  resetMail,
  passwordChangedMail,
  confirmMail,
  emailChangingMail,
  clubDeletedMail,
} from '../src/request-mail.js';
import { setup, newClub } from './helpers.js';
import { clubButton } from '../src/mail.js';
import { ONE_SITE_HEADER, isOneSite, markOneSite } from '../src/one-site.js';
import { markFromSite } from '../src/site-session.js';

const DAY = 864e5;
const T0 = Date.UTC(2027, 2, 1, 15, 0);
const env = { EMAIL_FROM: 'StoadReads <club@stoareads.app>', RESEND_API_KEY: 're_test', APP_URL: 'https://stoareads.app/' };
const runEnv = { ...env, SITE_URL: 'https://stoareads.com' };

test('subjects stay at 60 characters or fewer by dropping the date, and never cut a title', () => {
  assert.equal(subjectLine('Date set', 'Meditations', 'Tue, Nov 17'), 'Date set: Meditations, Tue, Nov 17');
  const long = 'The Structure of Scientific Revolutions, part two';
  assert.equal(subjectLine('Date set', long, 'Tue, Nov 17'), `Date set: ${long}`);
  assert.ok(subjectLine('Date set', long, 'Tue, Nov 17').length <= 60);
  const huge = 'A'.repeat(80);
  assert.equal(subjectLine('Tomorrow', huge, 'Tue, Nov 17'), `Tomorrow: ${huge}`, 'the title is whole');
  assert.equal(
    firstWords('Bring a favourite passage from book two, and a friend if you like, we start at seven'),
    'Bring a favourite passage from book two, and a.',
  );
  // A sentence that ends within 50 characters is the cut, never a word of the next sentence (Juno, #459).
  assert.equal(
    firstWords('Bring a favourite passage from books 1 to 4. We start at seven sharp, and there will be coffee.'),
    'Bring a favourite passage from books 1 to 4.',
  );
  assert.equal(firstWords('Who has read it? Bring your copy and a question for the group tonight.'), 'Who has read it?');
});

test('greetings use the first name only, and an address is never a name', () => {
  assert.equal(firstName('Rowan Hale'), 'Rowan');
  assert.equal(greeting('  Ana Lopez  '), 'Hi Ana,');
  assert.equal(greeting('ana@example.com'), 'Hi,');
  assert.equal(greeting(''), 'Hi,');
});

test('From takes only the address from EMAIL_FROM, so its display name never shows', () => {
  assert.equal(fromAddress(env), 'club@stoareads.app');
  assert.equal(fromHeader(env, 'Porch Readers via StoaReads'), '"Porch Readers via StoaReads" <club@stoareads.app>');
  assert.equal(fromHeader({ EMAIL_FROM: 'hello@stoareads.com' }, ''), '"StoaReads" <hello@stoareads.com>');
  assert.equal(fromHeader({ EMAIL_FROM: 'x@elsewhere.example' }, 'Stoa'), null, 'another domain is refused');
  assert.equal(fromHeader({}, 'Stoa'), null);
  assert.equal(cleanDisplay('Evil"\r\nBcc: <x@y>'), 'Evil Bcc: x@y');
});

test('the plain-text twin has the same words in the same order as the HTML', () => {
  const { html, text } = renderEmail({
    brand: 'Porch Readers',
    headline: 'Next week',
    hi: 'Hi Ana,',
    blocks: [{ strong: 'Meditations' }, { p: 'Come even if you haven’t finished.' }],
    button: { label: 'Before we meet', href: 'https://stoareads.com/clubs/x/gatherings/y#before' },
    footer: ['You get this because you’re in Porch Readers.'],
  });
  const words = ['Next week', 'Hi Ana,', 'Meditations', 'Come even if you haven’t finished.', 'Before we meet', 'You get this'];
  const order = (s) => words.map((w) => s.indexOf(w));
  for (const at of [order(text), order(html.replace(/&#39;|&rsquo;/g, '’'))]) {
    assert.ok(
      at.every((i) => i >= 0),
      String(at),
    );
    assert.deepEqual(
      [...at].sort((a, b) => a - b),
      at,
    );
  }
  assert.match(html, /^<!DOCTYPE html>/i);
});

test('long calendar lines fold at 75 octets', () => {
  const line = `SUMMARY:${'é'.repeat(60)}`;
  for (const part of foldLine(line).split('\r\n')) assert.ok(Buffer.byteLength(part) <= 75, part);
});

async function club() {
  let t = T0;
  const sent = [];
  const fetchImpl = async (u, init) => (sent.push(JSON.parse(init.body)), new Response('{"id":"x"}'));
  const { db, person } = setup({ env, now: () => t, fetchImpl });
  const { org } = await newClub(person);
  sent.length = 0;
  const run = () => runNotifications(db, { env: runEnv, now: t, fetchImpl });
  return { org, run, sent, at: (ms) => (t = ms) };
}

const ics = (m) => Buffer.from(m.attachments.find((a) => a.filename === 'event.ics').content, 'base64').toString('utf8');
const field = (s, k) => new RegExp(`^${k}:(.*)$`, 'm').exec(s)?.[1].trim();

test('the invite keeps one UID; a new time raises SEQUENCE; a cancel uses the same UID', async () => {
  const { org, run, sent, at } = await club();
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, place: 'Library', startsAt: T0 + 10 * DAY })).body.gathering;
  await run();
  const first = ics(sent.at(-1));
  assert.equal(field(first, 'METHOD'), 'PUBLISH');
  assert.equal(field(first, 'UID'), `${g.id}@stoareads.app`);
  assert.equal(field(first, 'SEQUENCE'), '0');
  assert.match(sent.at(-1).attachments[0].content_type, /^text\/calendar; charset=utf-8; method=PUBLISH$/);

  await org('POST', `/api/gatherings/${g.id}/finalize`, { start: T0 + 12 * DAY });
  await run();
  assert.match(sent.at(-1).subject, /^New time: Meditations/);
  const moved = ics(sent.at(-1));
  assert.equal(field(moved, 'UID'), `${g.id}@stoareads.app`);
  assert.equal(field(moved, 'SEQUENCE'), '1');

  at(T0 + DAY);
  await org('POST', `/api/gatherings/${g.id}/cancel`, {});
  await run();
  const off = sent.at(-1);
  assert.match(off.subject, /^Cancelled: Meditations/);
  const cancel = ics(off);
  assert.equal(field(cancel, 'METHOD'), 'CANCEL');
  assert.equal(field(cancel, 'STATUS'), 'CANCELLED');
  assert.equal(field(cancel, 'UID'), `${g.id}@stoareads.app`);
  assert.ok(Number(field(cancel, 'SEQUENCE')) >= 1);
});

test('no club email says StoadReads, links to stoareads.app, or links a page that does not exist', async () => {
  const { org, run, sent } = await club();
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const other = (await org('POST', '/api/books', { title: 'Letters' })).body.book;
  await org('POST', '/api/votes', { title: 'Spring pick', bookIds: [book.id, other.id], closesAt: T0 + 3 * DAY });
  await org('POST', '/api/gatherings', { bookId: book.id, place: 'Library', startsAt: T0 + 9 * DAY });
  await org('POST', '/api/posts', { on: 'club', kind: 'announcement', body: 'Bring a favourite passage.' });
  await run();
  assert.deepEqual(
    sent.map((m) => m.subject.split(':')[0]).sort(),
    ['Date set', 'Vote open'],
    'the author gets no copy of their announcement',
  );
  for (const m of sent) {
    const all = `${m.from} ${m.subject} ${m.text} ${m.html} ${JSON.stringify(m.headers)}`;
    assert.doesNotMatch(all, /StoadReads/, m.subject);
    assert.doesNotMatch(all, /stoareads\.app\//, m.subject);
    assert.ok(m.subject.length <= 60, m.subject);
    assert.match(m.text, /^.+\n\nHi Rowan,\n/);
    for (const [, href] of m.html.matchAll(/href="(https:\/\/stoareads\.com[^"]*)"/g)) {
      const u = new URL(href.replace(/&amp;/g, '&'));
      if (u.pathname.startsWith('/clubs/') || u.pathname.startsWith('/api/')) continue; // the .com club pages and the one-click API
      assert.ok(knownPath(u.pathname), href);
    }
  }
});

test('a club sign-in names the club in its subject, unless that runs past 60; the code sits on its own line', () => {
  const env = { EMAIL_FROM: 'hi@stoareads.app', SITE_URL: 'https://stoareads.com' };
  const m = signInMail(env, { to: 'a@x.org', name: 'Ana Lopez', club: 'Porch Readers', token: 'T'.repeat(32), code: '482913' });
  assert.equal(m.subject, 'Sign in to Porch Readers');
  assert.equal(m.from, '"Porch Readers via StoaReads" <hi@stoareads.app>');
  assert.match(m.text, /type this code\. It works for 10 minutes\.\n\n482913\n/);
  assert.match(m.html, /letter-spacing:0\.1em;[^>]*>482913</);
  const long = 'The Extremely Long Named Society of Readers of Old Books';
  assert.equal(signInMail(env, { to: 'a', name: 'A', club: long, token: 't', code: '1' }).subject, 'Your link to sign in');
  const stoa = signInMail(env, { to: 'a', name: 'A', token: 't', code: '1' });
  assert.equal(stoa.subject, 'Your link to sign in');
  assert.equal(stoa.from, '"StoaReads" <hi@stoareads.app>');
  assert.match(stoa.html, />StoaReads</);
});

test('a club name outside ASCII goes in From as an RFC 2047 encoded word', () => {
  const from = fromHeader({ EMAIL_FROM: 'hi@stoareads.app' }, 'Café Lectores via StoaReads');
  assert.equal(from, `=?UTF-8?B?${Buffer.from('Café Lectores via StoaReads').toString('base64')}?= <hi@stoareads.app>`);
  assert.equal(
    fromHeader({ EMAIL_FROM: 'hi@stoareads.app' }, 'Porch Readers via StoaReads'),
    '"Porch Readers via StoaReads" <hi@stoareads.app>',
  );
});

test('an own-address club’s button takes its accent only when white text on it passes AA', () => {
  assert.equal(clubButton('#24429B'), '#24429B');
  assert.equal(clubButton('#E9826C'), '#13234F', 'too light for white text');
  assert.equal(clubButton('nope'), '#13234F');
});

test('one-click unsubscribe works through stoareads.com with no cookie and no Origin, as a mail provider posts it', async () => {
  const env = { EMAIL_FROM: 'hi@stoareads.app', RESEND_API_KEY: 're_test', APP_URL: 'https://stoareads.app/' };
  const sent = [];
  const fetchImpl = async (u, init) => (sent.push(JSON.parse(init.body)), new Response('{"id":"x"}'));
  let marked = 0;
  const mark = (request) => {
    if (!request.headers.get(ONE_SITE_HEADER)) return; // the club's own setup, on stoareads.app
    markFromSite(request); // as worker.js siteGateway does for every request the site Worker passes on
    if (markOneSite(request, { ONE_SITE: 'on' })) marked += 1;
  };
  const { db, person } = setup({ env, now: () => T0, fetchImpl, mark });
  const { org } = await newClub(person);
  await org('POST', '/api/gatherings', { title: 'Spring', startsAt: T0 + 9 * DAY });
  await runNotifications(db, { env: { ...env, SITE_URL: 'https://stoareads.com' }, now: T0, fetchImpl });
  const header = sent.at(-1).headers['List-Unsubscribe'];
  const url = new URL(header.slice(1, -1));
  assert.equal(url.origin, 'https://stoareads.com');
  const before = marked;
  const res = await org.raw('POST', `${url.pathname}${url.search}`, 'List-Unsubscribe=One-Click', {
    'content-type': 'application/x-www-form-urlencoded',
    [ONE_SITE_HEADER]: '1',
  });
  assert.equal(marked, before + 1, 'the request went through the one-site gateway path');
  assert.ok(res.status >= 200 && res.status < 300, String(res.status));
  const prefs = (await org('GET', '/api/me')).body.member.emailPrefs;
  assert.equal(prefs.gatherings, false, 'the preference is actually cleared');
  assert.equal(typeof isOneSite, 'function');
});

test('an announcement links to the club talk; added and invited carry the StoaReads footer line (Juno 5 and 6, C13)', async () => {
  let t = T0;
  const sent = [];
  const fetchImpl = async (u, init) => (sent.push(JSON.parse(init.body)), new Response('{"id":"x"}'));
  const { db, person } = setup({ env, now: () => t, fetchImpl });
  const { org, club: c } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: c.inviteCode, name: 'Ana Lopez', email: 'ana@example.com' });
  const confirm = sent.findLast((m) => /Confirm/.test(m.subject));
  await ana('POST', '/api/email/confirm', { token: confirm.text.match(/confirm-email#([\w-]+)/)[1] });
  await org('POST', '/api/posts', { on: 'club', kind: 'announcement', body: 'Bring a favourite passage.' });
  sent.length = 0;
  await runNotifications(db, { env: runEnv, now: t, fetchImpl });
  const m = sent.find((x) => x.to[0] === 'ana@example.com');
  assert.ok(m, 'Ana gets the announcement');
  assert.match(m.html, new RegExp(`href="https://stoareads\\.com/clubs/${c.id}#talk"`));
  assert.match(m.text, new RegExp(`https://stoareads\\.com/clubs/${c.id}#talk`));

  const added = addedMail(runEnv, { to: 'a@example.com', name: 'Ana', club: 'Books', by: 'Rowan', token: 't' });
  const invited = invitedMail(runEnv, { to: 'a@example.com', club: 'Books', by: 'Rowan', link: 'https://stoareads.com/join/x' });
  for (const mail of [added, invited]) {
    assert.match(mail.text, /StoaReads, stoareads\.com/, mail.subject);
    assert.match(mail.html, /StoaReads, stoareads\.com/, mail.subject);
  }
});

test('a club with its own address gets account emails that link to stoareads.com in Stoa’s look (the owner, Dec 25)', async () => {
  const { db, person } = setup({ env, now: () => T0 });
  const { club: c } = await newClub(person);
  const siteEnv = { ...runEnv, CLUB_SITES: JSON.stringify({ 'books.example': { club: c.id } }) };
  // Even with a logo uploaded, these emails carry no club logo or own-address link.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await db.run('INSERT INTO brand_settings (club_id, overrides, updated_at) VALUES (?, ?, ?)', [
    c.id,
    JSON.stringify({ logo: { image: `data:image/png;base64,${png}` } }),
    0,
  ]);
  const club = 'Books & Bourbon';
  const mails = [
    signInMail(siteEnv, { to: 'a@example.com', name: 'Ana', club, token: 't', code: '123456', clubId: c.id }),
    addedMail(siteEnv, { to: 'a@example.com', name: 'Ana', club, by: 'Rowan', token: 't', clubId: c.id }),
    confirmMail(siteEnv, { to: 'a@example.com', name: 'Ana', token: 't', clubId: c.id }),
    emailChangingMail(siteEnv, { to: 'a@example.com', name: 'Ana', address: 'b@example.com', clubId: c.id }),
    resetMail(siteEnv, { to: 'a@example.com', name: 'Ana', token: 't', clubId: c.id }),
    passwordChangedMail(siteEnv, { to: 'a@example.com', name: 'Ana', inAClub: true, clubId: c.id }),
  ];
  for (const m of mails) {
    assert.doesNotMatch(m.html + m.text, /books\.example/, m.subject);
    assert.match(m.text, /https:\/\/stoareads\.com\//, m.subject);
    assert.doesNotMatch(m.html, /<img/, m.subject);
    assert.match(m.text, /StoaReads, stoareads\.com/, m.subject);
  }
  // The club emails say "{club} on StoaReads", like the reminders; the button is Stoa's navy.
  assert.match(mails[0].html, /Books &amp; Bourbon <span class="em-mut"[^>]*>on StoaReads<\/span>/);
  assert.match(mails[0].html, /bgcolor="#13234F"/);
});

test('the versioned logo address may be cached by a mail proxy; a stale or missing version stays private', async () => {
  const { handleBrand, logoImagePath, loadBrand } = await import('../src/brand.js');
  const { db, person } = setup({ env, now: () => T0 });
  const { club: c } = await newClub(person);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await db.run('INSERT INTO brand_settings (club_id, overrides, updated_at) VALUES (?, ?, ?)', [
    c.id,
    JSON.stringify({ logo: { image: `data:image/png;base64,${png}` } }),
    0,
  ]);
  const homeEnv = { ...env, HOME_CLUB: c.id };
  const path = logoImagePath((await loadBrand(db, homeEnv, c.id)).brand);
  const json = (b, init) => Response.json(b, init);
  const get = (url) => handleBrand(new Request(`https://books.example${url}`), db, { json, env: homeEnv, now: () => T0 });
  const fresh = await get(path);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.headers.get('content-type'), 'image/png');
  assert.equal(fresh.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal((await get('/api/brand/logo.png?v=old')).headers.get('cache-control'), 'private, no-cache');
  assert.equal((await get('/api/brand/logo.png')).headers.get('cache-control'), 'private, no-cache');
  // A hosted address (no HOME_CLUB) reads the brand from the session with ?scope=club: never public, even with the
  // matching v (Forge: a 32-bit hash could collide between two clubs at the edge cache).
  const hosted = await handleBrand(new Request(`https://stoareads.com${path}&scope=club`), db, { json, env, now: () => T0 });
  assert.equal(hosted.headers.get('cache-control'), 'private, no-cache');
});

test('an own-address button keeps the club colour in dark mode, with white text; Stoa buttons still go pale', () => {
  const own = renderEmail({
    brand: 'Books',
    headline: 'H',
    hi: 'Hi,',
    button: { label: 'Go', href: 'https://x.example/' },
    buttonBg: '#A65A16',
  });
  assert.match(own.html, /<td class="em-btn-own" align="center" bgcolor="#A65A16"/);
  assert.match(own.html, /\.em-card \.em-btn-own a\{color:#FFFFFF!important\}/);
  const stoa = renderEmail({
    brand: 'Books',
    onStoa: true,
    headline: 'H',
    hi: 'Hi,',
    button: { label: 'Go', href: 'https://x.example/' },
  });
  assert.match(stoa.html, /<td class="em-btn" align="center"/);
});

test('a club with its own address gets the new look, since the owner’s yes (15:57 UTC Nov 14)', async () => {
  const { CLUB_SITE_EMAILS, requestLook } = await import('../src/mail.js');
  assert.equal(CLUB_SITE_EMAILS, true);
  const own = () => 'https://books.example';
  assert.equal(requestLook({ SITE_URL: 'https://stoareads.com' }, { clubId: 'c1', clubSiteUrl: own }), true);
  assert.equal(requestLook({}, { clubId: 'c1', clubSiteUrl: own }), false, 'a local run stays plain');
});

test('an invite’s club card stays readable in dark mode and gives its date like every other email (audit, Dec 25)', () => {
  const card = {
    name: 'Porch Readers',
    reading: { title: 'Walden', authors: ['Henry David Thoreau'] },
    next: { startsAt: Date.UTC(2027, 0, 15, 0, 0), timezone: 'America/New_York' },
  };
  const m = invitedMail(runEnv, {
    to: 'a@example.com',
    club: 'Porch Readers',
    by: 'Rowan',
    link: 'https://stoareads.com/join/x',
    card,
  });
  // Text outside a <p> (the title, the date, the club name) carries em-ink, which the dark rules turn light.
  assert.match(m.html, /\.em-card \.em-ink\{color:#EDEDEA!important\}/);
  assert.match(m.html, /<span class="em-ink"[^>]*>Walden<\/span>/);
  assert.match(m.html, /<td class="em-ink" valign="top"[^>]*>.*Thu, Jan 14, 7\u00a0PM/);
  assert.doesNotMatch(m.html, /7:00 PM/);
  assert.match(m.text, /Next gathering: Thu, Jan 14, 7\u00a0PM/);
});

test('account emails say what they are about, and only a club member is told to tell an organizer (audit, Dec 25)', () => {
  const confirm = confirmMail(runEnv, { to: 'a@example.com', name: 'Ana', token: 't' });
  assert.match(confirm.text, /You asked to use this address for your StoaReads account/);
  const solo = emailChangingMail(runEnv, { to: 'a@example.com', name: 'Ana', address: 'b@example.com' });
  assert.doesNotMatch(solo.text, /organizer/);
  const member = emailChangingMail(runEnv, { to: 'a@example.com', name: 'Ana', address: 'b@example.com', inAClub: true });
  assert.match(member.text, /and tell your organizer\./);
  const gone = clubDeletedMail(runEnv, { to: 'a@example.com', name: 'Ana', club: 'Porch Readers', by: 'Rowan', hosted: true });
  assert.match(gone.text, /deleted Porch Readers on StoaReads\./);
});
