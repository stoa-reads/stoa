// The daily account-erase job (schedule.js JOBS, account-delete.js runAccountErasure): it erases accounts whose 7 days
// are up, records counts only in job_runs, runs once a day from 03:00 UTC, and ACCOUNT_ERASE=off stops it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { JOBS } from '../src/schedule.js';
import { runJobs } from '../src/jobs.js';

const job = JOBS.find((j) => j.name === 'account-erase');

async function pendingAccount() {
  const { db } = setup();
  await db.run("INSERT INTO clubs (id, name, timezone, invite_code, created_at) VALUES ('c1', 'Porch', 'UTC', 'code1', 1)");
  await db.run(
    "INSERT INTO members (id, club_id, name, email, role, reader_id, joined_at) VALUES ('ana', 'c1', 'Ana Marker', 'ana@x.org', 'member', 'ana', 1), ('ben', 'c1', 'Ben', 'ben@x.org', 'organizer', 'ben', 1)",
  );
  await db.run("INSERT INTO account_deletions (reader_id, requested_at, due_at, delete_clubs) VALUES ('ana', 0, ?, '[]')", [
    Date.UTC(2027, 0, 10),
  ]);
  return db;
}

test('the job is registered, daily from 03:00 UTC, and ACCOUNT_ERASE=off stops it', () => {
  assert.ok(job);
  assert.equal(job.every, 'day');
  assert.equal(job.fromHour, 3);
  assert.equal(job.enabled({}), true);
  assert.equal(job.enabled({ ACCOUNT_ERASE: 'off' }), false);
});

test('an unattended run erases what is due and writes counts only to job_runs', async () => {
  const db = await pendingAccount();
  const before3 = Date.UTC(2027, 0, 11, 2, 45);
  await runJobs(db, [job], { now: before3 });
  assert.equal(await db.first("SELECT 1 FROM job_runs WHERE job = 'account-erase'"), null, 'not before 03:00');
  const at3 = Date.UTC(2027, 0, 11, 3, 0);
  await runJobs(db, [job], { now: at3 });
  const row = await db.first("SELECT status, detail FROM job_runs WHERE job = 'account-erase'");
  assert.equal(row.status, 'ok');
  assert.deepEqual(JSON.parse(row.detail), {
    status: 'ok',
    erased: 1,
    blocked: 0,
    blocked_over_30d: 0,
    failed: 0,
    deferred: 0,
    pending: 0,
  });
  assert.equal(row.detail.includes('Ana'), false);
  assert.equal(await db.first("SELECT 1 FROM members WHERE id = 'ana'"), null);
  assert.ok(await db.first("SELECT 1 FROM members WHERE id = 'ben'"));
  // Once a day: a second timer run the same day does nothing.
  await runJobs(db, [job], { now: at3 + 15 * 60 * 1000 });
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM job_runs WHERE job = 'account-erase'")).n, 1);
});

test('nothing due: the run is ok and erases nothing', async () => {
  const db = await pendingAccount();
  await runJobs(db, [job], { now: Date.UTC(2027, 0, 5, 3) });
  const row = await db.first("SELECT detail FROM job_runs WHERE job = 'account-erase'");
  assert.equal(JSON.parse(row.detail).pending, 1);
  assert.ok(await db.first("SELECT 1 FROM members WHERE id = 'ana'"));
});

test('at most 25 erases a run, oldest due first; the rest are deferred to tomorrow, and a blocked one never holds the queue (Forge)', async () => {
  const { db } = setup();
  const { runAccountErasure, ERASE_PER_RUN } = await import('../src/account-delete.js');
  assert.equal(ERASE_PER_RUN, 25);
  await db.run("INSERT INTO clubs (id, name, timezone, invite_code, created_at) VALUES ('c1', 'Porch', 'UTC', 'code1', 1)");
  // The oldest due is blocked: the only organizer of a club with another member.
  await db.run(
    "INSERT INTO members (id, club_id, name, email, role, reader_id, joined_at) VALUES ('org', 'c1', 'Org', 'org@x.org', 'organizer', 'org', 1), ('mem', 'c1', 'Mem', 'mem@x.org', 'member', 'mem', 1)",
  );
  await db.run("INSERT INTO account_deletions (reader_id, requested_at, due_at, delete_clubs) VALUES ('org', 0, 1, '[]')");
  for (let i = 0; i < 4; i++) {
    await db.run(
      "INSERT INTO members (id, club_id, name, email, role, reader_id, joined_at) VALUES (?, '', ?, ?, 'member', ?, 1)",
      [`r${i}`, `R${i}`, `r${i}@x.org`, `r${i}`],
    );
    await db.run('INSERT INTO account_deletions (reader_id, requested_at, due_at, delete_clubs) VALUES (?, 0, ?, ?)', [
      `r${i}`,
      10 + i,
      '[]',
    ]);
  }
  const first = await runAccountErasure(db, { now: 100, limit: 3 });
  assert.equal(first.blocked, 1);
  assert.equal(first.erased, 3);
  assert.equal(first.deferred, 1);
  assert.equal(first.pending, 2);
  // Oldest first: r3, the newest, waited.
  assert.ok(await db.first("SELECT 1 FROM account_deletions WHERE reader_id = 'r3'"));
  const second = await runAccountErasure(db, { now: 200, limit: 3 });
  assert.equal(second.erased, 1);
  assert.equal(second.deferred, 0);
  assert.equal(second.pending, 1, 'only the blocked one stays');
});

test('at most 200 rows are looked at a run, blocked ones included; the rest are deferred (Forge, read bound)', async () => {
  const { db } = setup();
  const { runAccountErasure, EXAMINE_PER_RUN } = await import('../src/account-delete.js');
  assert.equal(EXAMINE_PER_RUN, 200);
  await db.run("INSERT INTO clubs (id, name, timezone, invite_code, created_at) VALUES ('c1', 'Porch', 'UTC', 'code1', 1)");
  await db.run(
    "INSERT INTO members (id, club_id, name, email, role, reader_id, joined_at) VALUES ('org', 'c1', 'Org', 'org@x.org', 'organizer', 'org', 1), ('mem', 'c1', 'Mem', 'mem@x.org', 'member', 'mem', 1), ('r0', '', 'R0', 'r0@x.org', 'member', 'r0', 1)",
  );
  await db.run(
    "INSERT INTO account_deletions (reader_id, requested_at, due_at, delete_clubs) VALUES ('org', 0, 1, '[]'), ('r0', 0, 2, '[]')",
  );
  const run = await runAccountErasure(db, { now: 100, examine: 1 });
  assert.deepEqual([run.blocked, run.erased, run.deferred, run.pending], [1, 0, 1, 2]);
});

test('only the cron trigger runs jobs: no route runs the erase on request (Forge, runbook C)', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('../src/', import.meta.url);
  // Every file under src/, subfolders included.
  const callers = readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith('.js') && f !== 'jobs.js' && f !== 'account-delete.js' && f !== 'schedule.js')
    .filter((f) => /\brunJobs\(|\brunAccountErasure\(/.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(callers, ['worker.js']);
  const worker = readFileSync(new URL('worker.js', dir), 'utf8');
  const scheduled = worker.slice(worker.indexOf('async scheduled('));
  assert.equal((worker.match(/\brunJobs\(/g) || []).length, 1, 'one call');
  assert.match(scheduled.slice(0, 600), /runJobs\(db, JOBS, \{ env, now: event\.scheduledTime \}\)/);
  assert.doesNotMatch(worker, /\brunAccountErasure\(/);
});
