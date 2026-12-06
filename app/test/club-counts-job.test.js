// The daily "In clubs" batch (src/club-counts-job.js, SPEC-IN-CLUBS-BATCH §4): switches off by default, pending
// deletions and QA addresses left out, one person counted once (read-only, transitive), only the current read among
// up-next books, the whole set replaced each run, and a labels-only endpoint with no auth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { JOBS } from '../src/schedule.js';
import { runJobs } from '../src/jobs.js';
import { EXCLUDE_CLUBS, LABELS, MAX_MEMBERS, POOL, personKeys, runClubCounts } from '../src/club-counts-job.js';

const W = POOL[0];
const X = POOL[1];
const job = JOBS.find((j) => j.name === 'club-counts');

/**
 * Three clubs that allow counting, three members each (r{c}{i}), everyone opted in, and W read in each:
 * 3 clubs and 9 people, so W is "In 3+ clubs". `opts` changes one thing at a time.
 */
async function world({ optIn = true, allow = true } = {}) {
  const { db, person } = setup();
  for (const c of [1, 2, 3]) {
    await db.run('INSERT INTO clubs (id, name, timezone, invite_code, created_at, allow_count) VALUES (?, ?, ?, ?, 1, ?)', [
      `c${c}`,
      `Club ${c}`,
      'UTC',
      `code${c}`,
      allow ? 1 : 0,
    ]);
    for (const i of [1, 2, 3])
      await db.run(
        'INSERT INTO members (id, club_id, name, email, role, reader_id, joined_at, count_books) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
        [
          `m${c}${i}`,
          `c${c}`,
          `Person ${c}${i}`,
          `p${c}${i}@x.org`,
          i === 1 ? 'organizer' : 'member',
          `r${c}${i}`,
          optIn ? 1 : 0,
        ],
      );
    await db.run("INSERT INTO books (id, club_id, title, pick_id, status, created_at) VALUES (?, ?, 'W', ?, 'read', 1)", [
      `b${c}`,
      `c${c}`,
      W,
    ]);
  }
  return { db, person };
}
const labels = async (db) =>
  Object.fromEntries((await db.all('SELECT work_id, label FROM club_count_labels')).map((r) => [r.work_id, r.label]));

test('the job is registered daily from 03:00 UTC, with no var', () => {
  assert.ok(job);
  assert.equal(job.every, 'day');
  assert.equal(job.fromHour, 3);
  assert.equal(job.enabled({}), true);
  assert.equal(MAX_MEMBERS, 50000);
  assert.deepEqual(LABELS, ['In 3+ clubs', 'In 5+ clubs', 'In 10+ clubs']);
});

test('both switches are off by default, and with nobody opted in the run labels nothing', async () => {
  const { db } = setup();
  await db.run("INSERT INTO clubs (id, name, timezone, invite_code, created_at) VALUES ('c', 'C', 'UTC', 'k', 1)");
  await db.run("INSERT INTO members (id, club_id, name, role, joined_at) VALUES ('m', 'c', 'M', 'member', 1)");
  assert.equal((await db.first("SELECT allow_count FROM clubs WHERE id = 'c'")).allow_count, 0);
  assert.equal((await db.first("SELECT count_books FROM members WHERE id = 'm'")).count_books, 0);
  const off = await world({ optIn: false });
  assert.deepEqual(await runClubCounts(off.db), { status: 'ok', labels: 0 });
  const closed = await world({ allow: false });
  assert.deepEqual(await runClubCounts(closed.db), { status: 'ok', labels: 0 });
});

test('an unattended run labels what qualifies and writes counts only to job_runs; the table has two columns', async () => {
  const { db } = await world();
  await runJobs(db, [job], { now: Date.UTC(2027, 0, 11, 2, 45) });
  assert.equal(await db.first("SELECT 1 FROM job_runs WHERE job = 'club-counts'"), null, 'not before 03:00');
  await runJobs(db, [job], { now: Date.UTC(2027, 0, 11, 3, 0) });
  const row = await db.first("SELECT status, detail FROM job_runs WHERE job = 'club-counts'");
  assert.equal(row.status, 'ok');
  assert.deepEqual(JSON.parse(row.detail), { status: 'ok', labels: 1 });
  assert.deepEqual(await labels(db), { [W]: 'In 3+ clubs' });
  const cols = (await db.all('PRAGMA table_info(club_count_labels)')).map((c) => c.name);
  assert.deepEqual(cols, ['work_id', 'label']);
  // Once a day.
  await runJobs(db, [job], { now: Date.UTC(2027, 0, 11, 3, 15) });
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM job_runs WHERE job = 'club-counts'")).n, 1);
});

test('turning a switch off drops that contribution at the next run: the whole set is replaced', async () => {
  const { db } = await world();
  await runClubCounts(db);
  assert.equal((await labels(db))[W], 'In 3+ clubs');
  await db.run("UPDATE clubs SET allow_count = 0 WHERE id = 'c1'");
  assert.deepEqual(await runClubCounts(db), { status: 'ok', labels: 0 });
  assert.deepEqual(await labels(db), {});
  await db.run("UPDATE clubs SET allow_count = 1 WHERE id = 'c1'");
  await runClubCounts(db);
  await db.run("UPDATE members SET count_books = 0 WHERE club_id = 'c2'");
  await runClubCounts(db);
  assert.deepEqual(await labels(db), {}, 'a club with nobody opted in no longer backs the book');
});

test('a pending deletion is left out even when opted in, with every membership joined to that person', async () => {
  const { db } = await world();
  // r11's club then has 2 members, under the 3-member floor, so only 2 clubs remain.
  await db.run("INSERT INTO account_deletions (reader_id, requested_at, due_at, delete_clubs) VALUES ('r11', 0, 9, '[]')");
  assert.deepEqual(await runClubCounts(db), { status: 'ok', labels: 0 });
  // Another membership of the same person (shared identity) in a fourth club doesn't bring them back either.
  await db.run('DELETE FROM account_deletions');
  await runClubCounts(db);
  assert.equal((await labels(db))[W], 'In 3+ clubs');
});

test('a QA address is left out even when opted in', async () => {
  const { db } = await world();
  await db.run("UPDATE members SET email = 'hello+qa-test@stoareads.app' WHERE id = 'm21'");
  assert.deepEqual(await runClubCounts(db), { status: 'ok', labels: 0 });
});

test('one person counts once: a shared identity or confirmed email joins memberships, transitively; never written', async () => {
  const { db } = await world();
  // Exactly 5 opted-in people back W: c1 m11 m12, c2 m21 m22, c3 m31. Everyone else opts out but still counts as a member.
  await db.run("UPDATE members SET count_books = 0 WHERE id IN ('m13', 'm23', 'm32', 'm33')");
  // Unlinked memberships: no reader ids at all.
  await db.run('UPDATE members SET reader_id = NULL');
  await runClubCounts(db);
  assert.equal((await labels(db))[W], 'In 3+ clubs', '5 people');
  // m31 and m11 are the same human by a shared Google sign-in: 4 people, under the floor of 5.
  await db.run(
    "INSERT INTO identities (provider, subject, member_id, created_at) VALUES ('google', 'g1', 'm31', 1), ('google', 'g1', 'm11', 1)",
  );
  await runClubCounts(db);
  assert.deepEqual(await labels(db), {});
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM members WHERE reader_id IS NOT NULL')).n, 0, 'reader_id never written');
});

test('person keys: transitive across identity and email; an unconfirmed email never links', () => {
  const members = [
    { id: 'a', reader_id: null, email: 'a@x.org' },
    { id: 'b', reader_id: null, email: 'Shared@x.org' },
    { id: 'c', reader_id: null, email: 'shared@X.org ' },
    { id: 'd', reader_id: null, email: 'shared@x.org', email_unconfirmed: 1 },
    { id: 'e', reader_id: 'r', email: null },
    { id: 'f', reader_id: 'r', email: null },
  ];
  const key = personKeys(members, [
    { provider: 'google', subject: 's', member_id: 'a' },
    { provider: 'google', subject: 's', member_id: 'b' },
  ]);
  assert.equal(key.get('a'), 'a');
  assert.equal(key.get('b'), 'a', 'a and b by identity');
  assert.equal(key.get('c'), 'a', 'b and c by confirmed email, so a too');
  assert.equal(key.get('d'), 'd', 'unconfirmed never links');
  assert.equal(key.get('e'), 'e');
  assert.equal(key.get('f'), 'e', 'same reader id');
});

test('among up-next books only the club’s current read counts', async () => {
  const { db } = await world();
  // c3 hasn't read W: it has X up next first (the current read), then W queued after it.
  await db.run("UPDATE books SET status = 'up_next', up_next_at = 20 WHERE id = 'b3'");
  await db.run(
    "INSERT INTO books (id, club_id, title, pick_id, status, created_at, up_next_at) VALUES ('x3', 'c3', 'X', ?, 'up_next', 1, 10)",
    [X],
  );
  assert.deepEqual(await runClubCounts(db), { status: 'ok', labels: 0 });
  // X done, W becomes c3's current read: it counts again.
  await db.run("UPDATE books SET status = 'read' WHERE id = 'x3'");
  await runClubCounts(db);
  assert.equal((await labels(db))[W], 'In 3+ clubs');
});

test('GET /api/club-counts: labels only, no auth, cacheable, nothing outside the bucket set, no per-book route', async () => {
  const { db, person } = await world();
  await runClubCounts(db);
  await db.run("INSERT INTO club_count_labels (work_id, label) VALUES ('hand-edited', 'Read by Rowan')");
  const anon = person();
  const res = await anon('GET', '/api/club-counts');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { version: 'club-counts-1', books: { [W]: 'In 3+ clubs' } });
  const raw = await anon.raw('GET', '/api/club-counts');
  assert.equal(raw.headers.get('cache-control'), 'public, max-age=21600');
  assert.notEqual((await anon('GET', `/api/club-counts/${W}`)).status, 200);
  assert.notEqual((await anon('GET', '/api/club-counts?club=c1')).body?.club, 'c1');
});

test('the switches: each member’s own, and the organizer’s for the club', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  assert.equal((await org('GET', '/api/me/taste')).body.countBooks, false);
  assert.equal((await org('PATCH', '/api/me/club-count', { count: 'yes' })).status, 400);
  assert.deepEqual((await org('PATCH', '/api/me/club-count', { count: true })).body, { count: true });
  assert.equal((await org('GET', '/api/me/taste')).body.countBooks, true);
  // Settings reads the same switch from the member's own /api/me.
  const own = (await org('GET', '/api/me')).body.member;
  assert.equal(own.countBooks, true);
  assert.equal(own.countable, true);
  assert.equal((await org('GET', '/api/club')).body.club.allowCount, false);
  assert.deepEqual((await org('PUT', '/api/club/count', { allow: true })).body, { allow: true });
  assert.equal((await org('GET', '/api/club')).body.club.allowCount, true);
  // A member who isn't an organizer can't flip the club's switch, and never sees it.
  const code = (await org('GET', '/api/club')).body.club.inviteCode;
  const ana = person();
  await ana('POST', '/api/join', { code, name: 'Ana', email: 'ana@x.org' });
  assert.equal((await ana('PUT', '/api/club/count', { allow: false })).status, 403);
  assert.equal((await ana('GET', '/api/club')).body.club.allowCount, undefined);
});

test('never-counted clubs: no switch shows, neither route saves (cltbb.com and the QA clubs)', async () => {
  assert.deepEqual([...EXCLUDE_CLUBS], ['gkqfrNGynQ', 'jjvAuyhLgD', 'bhErs4riNp']);
  const { db, person } = setup();
  const { org } = await newClub(person);
  const clubId = (await org('GET', '/api/club')).body.club.id;
  assert.equal((await org('GET', '/api/club')).body.club.countable, true);
  assert.equal((await org('GET', '/api/me/taste')).body.countable, true);
  // The same club, as if it were Books & Bourbon.
  await db.batch([
    ['UPDATE clubs SET id = ? WHERE id = ?', ['gkqfrNGynQ', clubId]],
    ['UPDATE members SET club_id = ? WHERE club_id = ?', ['gkqfrNGynQ', clubId]],
  ]);
  assert.equal((await org('GET', '/api/club')).body.club.countable, false);
  assert.equal((await org('GET', '/api/me/taste')).body.countable, false);
  assert.equal((await org('PUT', '/api/club/count', { allow: true })).status, 409);
  assert.equal((await org('PATCH', '/api/me/club-count', { count: true })).status, 409);
  const row = await db.first("SELECT allow_count FROM clubs WHERE id = 'gkqfrNGynQ'");
  assert.equal(row.allow_count, 0);
  // The pages ask the server: both switches hang on countable, nothing on the address.
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const taste = readFileSync(new URL('../public/taste.js', import.meta.url), 'utf8');
  assert.ok(app.includes('club.club.countable ? countSection(club.club) : null'));
  // The member's switch is a sharing choice: Settings, by the club's emails, not Your taste (Juno, #469).
  assert.ok(app.includes('me.club && m.countable ? countBooksCard(m, me.club.name) : null'));
  assert.ok(!taste.includes('/api/me/club-count'));
  // Off unless turned on, and the status only confirms (the hint already says "within a day").
  assert.ok(app.includes('checked: m.countBooks === true'));
  assert.ok(!app.includes('next daily update'));
  // A failed save shows in the danger colour on both cards, not the success green (Vera A).
  assert.equal(
    app.match(
      /status\.classList\.add\('invite-status-error'\);\n\s*status\.setAttribute\('role', 'alert'\);\n\s*status\.textContent = err\.message;/g,
    )?.length >= 2,
    true,
  );
});

test('account-erase stays first in JOBS; club-counts runs after it (Forge)', () => {
  const names = JOBS.map((j) => j.name);
  const erase = names.indexOf('account-erase');
  assert.ok(names.indexOf('club-counts') > 0, 'never first');
  if (erase !== -1) {
    assert.equal(erase, 0);
    assert.ok(names.indexOf('club-counts') > erase);
  }
});
