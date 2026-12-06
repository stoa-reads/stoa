import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { goalYears } from '../src/reading.js';

// The yearly reading goal: only the number is kept, it follows
// the shelf's visibility, and it is erased with the account.
const SITE = 'https://stoareads.com';
const PUB = { SITE_URL: SITE, APP_URL: 'https://stoareads.app', PUBLIC_SHELVES: 'on' };
const now = () => 1_800_000_000_000; // 2027-01-15

async function signUp(person, body) {
  const res = await person({ origin: SITE })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('the years a goal may be for: last, this and next (UTC)', () => {
  assert.deepEqual(goalYears(now()), [2026, 2027, 2028]);
});

test('a reader sets, changes and removes a goal; My Shelf and the public page both carry it', async () => {
  const { person } = setup({ env: PUB, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  assert.deepEqual((await ana('GET', '/api/me/books?page=1')).body.goals, [], 'no goal until one is set');

  const set = await ana('PUT', '/api/me/goal', { year: 2027, target: 24 });
  assert.equal(set.status, 200, set.text);
  assert.deepEqual(set.body.goal, { year: 2027, target: 24 });
  assert.deepEqual((await ana('PUT', '/api/me/goal', { year: 2027, target: 30 })).body.goals, [{ year: 2027, target: 30 }]);
  await ana('PUT', '/api/me/goal', { year: 2026, target: 12 });
  assert.deepEqual((await ana('GET', '/api/me/books')).body.goals, [
    { year: 2027, target: 30 },
    { year: 2026, target: 12 },
  ]);

  // Public with the shelf: a stranger sees the number (never anything else new).
  const page = await person()('GET', '/api/readers/ana');
  assert.equal(page.status, 200, page.text);
  assert.deepEqual(page.body.goals[0], { year: 2027, target: 30 });

  // Checked.
  for (const bad of [
    { year: 2027, target: 0 },
    { year: 2027, target: 366 },
    { year: 2027, target: 2.5 },
    { year: 2027, target: 'ten' },
    { year: 2020, target: 10 },
    { target: 10 },
  ])
    assert.equal((await ana('PUT', '/api/me/goal', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await person()('PUT', '/api/me/goal', { year: 2027, target: 5 })).status, 401, 'signed in only');

  const removed = await ana('PUT', '/api/me/goal', { year: 2027, target: null });
  assert.equal(removed.body.goal, null);
  assert.deepEqual(removed.body.goals, [{ year: 2026, target: 12 }]);
});

test('a private shelf keeps its goal private too', async () => {
  const { person } = setup({ env: PUB, now });
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' });
  await ben('GET', '/api/me/books?page=1');
  await ben('PUT', '/api/me/goal', { year: 2027, target: 10 });
  await ben('PATCH', '/api/me/reader', { public: false });
  const page = await person()('GET', '/api/readers/ben');
  assert.equal(page.status, 404);
  assert.ok(!page.text.includes('"target"'));
});

test('deleting an account erases its goals with its books', async () => {
  const { readerEraseWrites } = await import('../src/account-delete.js');
  assert.ok(
    readerEraseWrites('r1').some(([sql, p]) => /DELETE FROM reader_goals WHERE reader_id = \?/.test(sql) && p[0] === 'r1'),
  );
});

test('the public goal card shows count and marks only, and covers are the shared typeset box (Juno, #721)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');
  const card = src.slice(src.indexOf('function goalCard('), src.indexOf('export async function readerPage('));
  assert.doesNotMatch(card, /goalStatus|goal-line|status\.line/);
  assert.match(card, /pubCover\(b, 72\)/);
  assert.match(src, /coverBox\(\{ src: src \|\| '', title: b\.title/);
  // Reading now on the reader's page uses My Shelf's 3/4/6/8 cover rows.
  assert.match(src, /\{ class: 'pub-cr', role: 'list' \}/);
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const n of [3, 4, 6, 8]) assert.match(css, new RegExp(`\\.pub-cr \\{[^}]*repeat\\(${n}, minmax\\(0, 1fr\\)\\)`));
});
