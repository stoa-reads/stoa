import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { appSource } from './app-source.js';

// WS-23: a save that started on stoareads.com offers the way back, and the welcome email fits a reading list.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' };
const app = appSource();
const reading = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');

test('a save from a stoareads.com page offers the way back to it, checked as a path on that site', () => {
  assert.match(
    app,
    /const saveFrom = \(\) => safePath\(new URLSearchParams\(location\.search\)\.get\('from'\) \|\| ''\) \|\| pendingFrom\.take\(\);/,
  );
  assert.match(
    app,
    /navigate\(`\$\{shelfPath\(\)\}\?saved=\$\{id\}\$\{from \? `&from=\$\{encodeURIComponent\(from\)\}` : ''\}`\)/,
  );
  // Signed out, the page it came from is kept across sign-in with the book, after a tap only.
  assert.match(app, /rememberOnChoice\(\(\) => \(pendingSave\.put\(id\), pendingFrom\.put\(from\)\)\);/);
  assert.match(reading, /const from = config\.site \? safePath\(params\.get\('from'\) \|\| ''\) : null;/);
  assert.match(reading, /h\('a', \{ href: `\$\{config\.site\}\$\{from\}` \}, 'Back to stoareads\.com'\)/);
});

test('the welcome email is the overview of Stoa, the same for every way in, one per sign-up', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  const { person } = setup({ env: { ...HOSTED, ...EMAIL }, fetchImpl });
  const welcome = async (email, body) => {
    const res = await person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${sent.length + 1}` })('POST', '/api/accounts', {
      name: 'A',
      email,
      ...body,
    });
    assert.equal(res.status, 201, res.text);
    return sent.at(-1);
  };
  for (const body of [{}, { save: 'meditations' }, { intent: 'start' }, { read: 'meditations' }]) {
    const mail = await welcome(`r${sent.length}@x.org`, body);
    assert.equal(mail.subject, 'Welcome to StoaReads');
    for (const part of [
      'Books worth your time',
      'A book a day, and one a month',
      'Your shelf',
      'Read with a club',
      'Your account, your settings',
    ])
      assert.ok(mail.text.includes(part), part);
    assert.ok(!mail.text.includes('invites to share'), 'with INVITE_ONLY off, no invites part');
    // The button signs them in once, carrying what they came to do.
    assert.match(mail.text, /Sign in to Stoa:\nhttps:\/\/\S+\/login\S*#[A-Za-z0-9]+/);
  }
  assert.match(sent[1].text, /\/login\?save=meditations#/);
  // One email per sign-up, as before.
  assert.equal(sent.length, 4);
});
