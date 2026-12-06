import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';

// club-e2e batch 1 (sprint-6/club-e2e/FINDINGS.md, Juno's specs): F8 and F13. F1 is in signup.test.js, F2 in
// poll-answers and gatherings-date-line, F3 in current-read.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

async function signUp(person, name, email, n) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${n}` })('POST', '/api/accounts', {
    name,
    email,
    password: 'a long password',
  });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('F13: the invite says who started a club of one, and only then', async () => {
  const { person } = setup({ env: HOSTED });
  const noah = await signUp(person, 'Noah Reyes', 'noah@x.org', 1);
  const { inviteCode } = (await noah('POST', '/api/me/clubs', { clubName: 'Lantern', timezone: 'UTC' })).body.club;
  const first = (await person()('GET', `/api/invite/${inviteCode}`)).body;
  assert.equal(first.members, 1);
  assert.equal(first.startedBy, 'Noah Reyes');
  const liam = await signUp(person, 'Liam Ortiz', 'liam@x.org', 2);
  assert.equal((await liam('POST', '/api/join', { code: inviteCode })).status, 201);
  const later = (await person()('GET', `/api/invite/${inviteCode}`)).body;
  assert.equal(later.members, 2);
  assert.equal(later.startedBy, undefined, 'no names once others have joined');
});

test('F13: the join page line, held on club addresses', () => {
  const src = read('signed-out.js');
  assert.match(src, /audit3Held\(\)\s*\? `\$\{others\} joined\.`/);
  assert.match(src, /`Started by \$\{invite\.startedBy\}\.`/);
  assert.match(src, /`\$\{invite\.members\} \$\{invite\.members === 1 \? 'member' : 'members'\} so far\.`/);
  assert.equal(src.match(/h\('p', \{\}, joinedLine\)/g).length, 2);
});

test('F8: "1 of 2 has picked", held club addresses keep "have"', () => {
  const src = read('rounds.js');
  const def = src.slice(src.indexOf('export const pickedLine'), src.indexOf('/**', src.indexOf('export const pickedLine')));
  const pickedLine = new Function(`${def.replace('export const', 'const')}; return pickedLine;`)();
  assert.equal(pickedLine(1, 2, false), '1 of 2 has picked.');
  assert.equal(pickedLine(2, 2, false), '2 of 2 have picked.');
  assert.equal(pickedLine(0, 2, false), '0 of 2 have picked.');
  assert.equal(pickedLine(1, 2, true), '1 of 2 have picked.');
  assert.match(src, /h\('p', \{ class: 'round-count' \}, pickedLine\(picked, members\)\)/);
});
