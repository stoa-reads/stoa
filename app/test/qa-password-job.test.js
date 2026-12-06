// The QA password job (src/qa-password.js): off unless the deploy sets QA_EMAIL, QA_PASSWORD_HASH and QA_RUN; exactly
// one account; only from the cleared state; once per run name, even on a later day; a status word only in job_runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { JOBS } from '../src/schedule.js';
import { runJobs } from '../src/jobs.js';
import { qaPasswordEnabled, qaSettings, validHash } from '../src/qa-password.js';

const HASH = 'pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA==$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=';
const EMAIL = 'qa@x.org';
const ENV = { QA_EMAIL: EMAIL, QA_PASSWORD_HASH: HASH, QA_RUN: 'qa-password-1' };
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 6, 12);
const jobs = JOBS.filter((j) => j.name === 'qa-password');

async function world(emails = [EMAIL, 'other@x.org']) {
  const { db } = setup();
  await db.run("INSERT INTO clubs (id, name, timezone, invite_code, created_at) VALUES ('c1', 'Club', 'UTC', 'code1', 1)");
  let i = 0;
  for (const e of emails)
    await db.run("INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES (?, 'c1', 'P', ?, 'member', 1)", [
      `m${i++}`,
      e,
    ]);
  return db;
}
const pw = async (db, email = EMAIL) =>
  (await db.all('SELECT password_hash, password_set_at FROM members WHERE email = ?', [email])).map((r) => ({ ...r }));
const rows = (db) => db.all("SELECT slot, status, detail FROM job_runs WHERE job = 'qa-password'");

test('off unless all three vars are set and well formed', () => {
  assert.equal(qaPasswordEnabled({}), false);
  assert.equal(qaPasswordEnabled({ ...ENV, QA_EMAIL: '' }), false);
  assert.equal(qaPasswordEnabled({ ...ENV, QA_RUN: '' }), false);
  assert.equal(qaPasswordEnabled({ ...ENV, QA_RUN: 'bad name;' }), false);
  assert.equal(qaPasswordEnabled({ ...ENV, QA_PASSWORD_HASH: 'hunter2' }), false);
  assert.equal(validHash(HASH.replace('100000', '1000')), false); // too few rounds
  assert.equal(validHash(HASH.replace('100000', '200000')), false); // more than Workers allows
  assert.deepEqual(qaSettings(ENV), { email: EMAIL, hash: HASH, run: 'qa-password-1' });
});

test('no vars: the job never runs and nothing changes', async () => {
  const db = await world();
  await runJobs(db, jobs, { env: {}, now: T0 });
  assert.deepEqual(await rows(db), []);
  assert.equal((await pw(db))[0].password_hash, null);
});

test('sets only the QA account, from the cleared state, and logs a status word only', async () => {
  const db = await world();
  await runJobs(db, jobs, { env: ENV, now: T0 });
  assert.deepEqual(await pw(db), [{ password_hash: HASH, password_set_at: T0 }]);
  assert.deepEqual(await pw(db, 'other@x.org'), [{ password_hash: null, password_set_at: null }]);
  const log = JSON.stringify(await rows(db));
  assert.match(log, /"status":"set"/);
  assert.ok(!log.includes(EMAIL) && !log.includes(HASH), 'job_runs holds neither the email nor the hash');
});

test('once per run name: cleared afterwards, the same name never sets it again, even a day later', async () => {
  const db = await world();
  await runJobs(db, jobs, { env: ENV, now: T0 });
  await db.run('UPDATE members SET password_hash = NULL, password_set_at = NULL WHERE email = ?', [EMAIL]);
  await runJobs(db, jobs, { env: ENV, now: T0 + DAY });
  assert.equal((await pw(db))[0].password_hash, null);
  assert.equal((await rows(db)).at(-1).status, 'done-before');
  // A new run name acts again, from the cleared state.
  await runJobs(db, jobs, { env: { ...ENV, QA_RUN: 'qa-password-2' }, now: T0 + 2 * DAY });
  assert.equal((await pw(db))[0].password_hash, HASH);
});

test('never overwrites an existing password, and a missing account changes nothing', async () => {
  const db = await world();
  await db.run("UPDATE members SET password_hash = 'old', password_set_at = 5 WHERE email = ?", [EMAIL]);
  await runJobs(db, jobs, { env: ENV, now: T0 });
  assert.deepEqual(await pw(db), [{ password_hash: 'old', password_set_at: 5 }]);
  assert.equal((await rows(db))[0].status, 'exists');
  const empty = await world(['other@x.org']);
  await runJobs(empty, jobs, { env: ENV, now: T0 });
  assert.equal((await rows(empty))[0].status, 'no-account');
  assert.equal((await pw(empty, 'other@x.org'))[0].password_hash, null);
});
