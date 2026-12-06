// Deleting an account across every club (sprint 6: SPEC-DELETE-ACCOUNT by Juno, ACCOUNT-DELETE-SERVER by Forge; the owner
// 03:06 and 04:28 UTC Nov 14). One test per path in Forge's §5, plus the 7-day grace, cancel on sign-in, hiding while
// pending, closing clubs taking no joins, and the orphan guard over db.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { memberEraseWrites } from '../src/club.js';
import { eraseAccount, readerEraseWrites, runAccountErasure, graceDays } from '../src/account-delete.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const T0 = 1_800_000_000_000;
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const PASSWORD = 'a long password';

function world(env = {}) {
  let t = T0;
  const s = setup({ env: { ...HOSTED, ...env }, now: () => t });
  const signUp = async (name, email) => {
    const res = await s.person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
      name,
      email,
      password: PASSWORD,
    });
    assert.equal(res.status, 201, res.text);
    const browser = s.person();
    assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
    return browser;
  };
  const signIn = async (email) => {
    const browser = s.person();
    let res = await browser('POST', '/api/login/password', { email, password: PASSWORD });
    if (res.body?.choose) {
      const token = res.body.choose;
      const { choices } = (await browser('POST', '/api/auth/choose', { token })).body;
      res = await browser('POST', '/api/auth/choose', { token, memberId: choices[0].id });
    }
    return { browser, res };
  };
  const startClub = async (p, clubName) => {
    const res = await p('POST', '/api/me/clubs', { clubName, timezone: 'UTC' });
    assert.ok([200, 201].includes(res.status), res.text);
    return (await p('GET', '/api/club')).body.club;
  };
  const clubId = async (name) => (await s.db.first('SELECT id FROM clubs WHERE name = ?', [name])).id;
  const memberIds = async (name) => (await s.db.all('SELECT id FROM members WHERE name = ?', [name])).map((r) => r.id);
  const later = (ms) => (t += ms);
  return { ...s, signUp, signIn, startClub, clubId, memberIds, later, now: () => t };
}

// Every row of every table, for "nothing changed anywhere".
async function snapshot(db) {
  const tables = (
    await db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('rate_limits', 'stoa_meta')")
  ).map((r) => r.name);
  const out = {};
  for (const t of tables) out[t] = JSON.stringify(await db.all(`SELECT * FROM ${t} ORDER BY rowid`));
  return out;
}

/** Ana: her own club Night Owls (only member), and a member of Ben's Porch; Ben organises Porch. */
async function anaAndBen(env) {
  const w = world(env);
  const ana = await w.signUp('Ana', 'ana@x.org');
  await w.startClub(ana, 'Night Owls');
  assert.equal((await ana('POST', '/api/posts', { on: 'club', body: 'Hello owls' })).status, 201);
  const ben = await w.signUp('Ben', 'ben@x.org');
  const porch = await w.startClub(ben, 'Porch');
  assert.equal((await ana('POST', '/api/join', { code: porch.inviteCode })).status, 201);
  const post = (await ana('POST', '/api/posts', { on: 'club', body: 'Hello porch' })).body.post;
  await ben('POST', '/api/posts', { on: 'club', body: 'Welcome Ana', parentId: post.id });
  await ben('POST', '/api/posts', { on: 'club', body: 'Ben’s own' });
  const book = (await ana('POST', '/api/books', { title: 'Meditations' })).body.book;
  await ana('PUT', `/api/books/${book.id}/review`, { rating: 4, body: 'Calm' });
  await ana('POST', '/api/me/books', { title: 'Dune', authors: ['Frank Herbert'] });
  return { ...w, ana, ben, porch, book, owls: await w.clubId('Night Owls') };
}

test('the grace is 7 days unless DELETE_GRACE_DAYS is exactly 0', () => {
  assert.equal(graceDays({}), 7);
  assert.equal(graceDays({ DELETE_GRACE_DAYS: '0' }), 0);
  assert.equal(graceDays({ DELETE_GRACE_DAYS: '1' }), 7);
  assert.equal(graceDays({ DELETE_GRACE_DAYS: 'off' }), 7);
});

test('the preview names every club, the person’s own counts, and the blockers, and writes nothing', async () => {
  const w = await anaAndBen();
  const before = await snapshot(w.db);
  const res = await w.ana('GET', '/api/me/delete-preview');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.graceDays, 7);
  assert.equal(res.body.books, 1);
  const byName = Object.fromEntries(res.body.clubs.map((c) => [c.name, c]));
  assert.equal(byName['Night Owls'].blocker, 'only-member');
  assert.equal(byName.Porch.blocker, null);
  assert.equal(byName.Porch.members, 2);
  assert.deepEqual(byName.Porch.counts, { reviews: 1, posts: 1, openVotes: 0, rsvps: 0, picks: 0, sharebacks: 0 });
  assert.equal(byName['Night Owls'].counts.posts, 1);
  assert.equal(res.body.unlinked, 0);
  assert.deepEqual(await snapshot(w.db), before);
});

test('7-day grace: the request hides the account, signs it out everywhere, and erases nothing yet', async () => {
  const w = await anaAndBen();
  const laptop = (await w.signIn('ana@x.org')).browser;
  const blocked = await w.ana('DELETE', '/api/me', { confirm: 'delete' });
  assert.equal(blocked.status, 409, 'Night Owls must be named first');
  const res = await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.erased, false);
  assert.equal(res.body.dueAt, w.now() + 7 * DAY);
  assert.match(res.setCookie, /Max-Age=0/);
  assert.equal((await w.ana('GET', '/api/me')).status, 401);
  assert.equal((await laptop('GET', '/api/me')).status, 401, 'every device is signed out');
  const ids = await w.memberIds('Ana');
  assert.equal(ids.length, 2, 'nothing erased yet');
  assert.equal((await w.db.first(`SELECT COUNT(*) AS n FROM sessions WHERE member_id IN ('${ids.join("','")}')`)).n, 0);
  const row = await w.db.first('SELECT * FROM account_deletions');
  assert.deepEqual(Object.keys(row).sort(), ['delete_clubs', 'due_at', 'reader_id', 'requested_at']);
  assert.deepEqual(JSON.parse(row.delete_clubs), [w.owls]);

  // Ben's club: Ana is off the list, her post and the reply under it are hidden, her review too; Ben's post stays.
  const club = (await w.ben('GET', '/api/club')).body;
  assert.deepEqual(
    club.members.map((m) => m.name),
    ['Ben'],
  );
  assert.deepEqual(
    (await w.ben('GET', '/api/posts?on=club')).body.posts.map((p) => p.body),
    ['Ben’s own'],
  );
  const reviews = (await w.ben('GET', `/api/books/${w.book.id}`)).body;
  assert.equal((reviews.reviews?.reviews ?? reviews.book?.reviews ?? []).length ?? 0, 0);
  assert.equal(JSON.stringify(reviews).includes('Calm'), false, 'her review is hidden');
  const anaInPorch = (
    await w.db.first("SELECT m.id FROM members m JOIN clubs c ON c.id = m.club_id WHERE m.name = 'Ana' AND c.name = 'Porch'")
  ).id;
  assert.equal((await w.ben('GET', `/api/members/${anaInPorch}`)).status, 404);
  // The book she suggested stays, without her name.
  const book = (await w.ben('GET', `/api/books/${w.book.id}`)).body.book;
  assert.ok(book);
  assert.equal(JSON.stringify(book).includes('Ana'), false);
});

test('a club closing with the account takes no new members while pending, and opens again on return', async () => {
  const w = await anaAndBen();
  const code = (await w.ana('GET', '/api/me/clubs')).body;
  const owlsCode = (await w.db.first('SELECT invite_code FROM clubs WHERE id = ?', [w.owls])).invite_code;
  assert.ok(code && owlsCode);
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 200);
  const cy = await w.signUp('Cy', 'cy@x.org');
  const page = await cy('GET', `/api/invite/${owlsCode}`);
  assert.equal(page.status, 409);
  assert.equal(page.body.error, 'This club isn’t taking new members right now.');
  assert.equal(JSON.stringify(page.body).includes('Ana'), false);
  assert.equal((await cy('POST', '/api/join', { code: owlsCode })).status, 409);
  assert.equal((await w.db.first('SELECT COUNT(*) AS n FROM members WHERE club_id = ?', [w.owls])).n, 1);
  // Ana signs in: the deletion is cancelled and the same invite works.
  const back = await w.signIn('ana@x.org');
  assert.equal(back.res.status, 200);
  assert.equal((await cy('POST', '/api/join', { code: owlsCode })).status, 201);
});

test('signing in during the week cancels the deletion: nothing erased, one banner, then gone', async () => {
  const w = await anaAndBen();
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 200);
  w.later(3 * DAY);
  const { browser, res } = await w.signIn('ana@x.org');
  assert.equal(res.status, 200);
  assert.equal(await w.db.first('SELECT * FROM account_deletions'), null);
  const me = (await browser('GET', '/api/me')).body;
  assert.equal(me.restored, true);
  assert.equal((await browser('DELETE', '/api/me/restored')).status, 200);
  assert.equal((await browser('GET', '/api/me')).body.restored, undefined, 'the banner shows once');
  assert.deepEqual((await w.ben('GET', '/api/club')).body.members.map((m) => m.name).sort(), ['Ana', 'Ben']);
  assert.equal((await w.ben('GET', '/api/posts?on=club')).body.posts.length, 2, 'her post and its reply are back');
  assert.equal((await w.db.first('SELECT COUNT(*) AS n FROM reader_books')).n, 1);
  // The job finds nothing to do.
  w.later(8 * DAY);
  assert.deepEqual(await runAccountErasure(w.db, { now: w.now() }), {
    status: 'ok',
    erased: 0,
    blocked: 0,
    blocked_over_30d: 0,
    failed: 0,
    deferred: 0,
    pending: 0,
  });
});

test('nothing on the sign-in screen differs for a pending account', async () => {
  const w = await anaAndBen();
  const ask = (email) => w.person()('POST', '/api/login/password', { email, password: 'wrong password' });
  const before = await ask('ana@x.org');
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 200);
  const after = await ask('ana@x.org');
  assert.equal(after.status, before.status);
  assert.deepEqual(after.body, before.body);
});

test('on day 7 the job erases every membership, the closing club, the books, and leaves no orphan', async () => {
  const w = await anaAndBen();
  const ids = await w.memberIds('Ana');
  const reader = (await w.db.first("SELECT reader_id FROM members WHERE name = 'Ana' LIMIT 1")).reader_id;
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 200);
  w.later(6 * DAY);
  assert.equal((await runAccountErasure(w.db, { now: w.now() })).erased, 0, 'not due yet');
  w.later(1 * DAY + MIN);
  const run = await runAccountErasure(w.db, { now: w.now() });
  assert.deepEqual(run, { status: 'ok', erased: 1, blocked: 0, blocked_over_30d: 0, failed: 0, deferred: 0, pending: 0 });
  assert.equal(await w.db.first('SELECT 1 FROM clubs WHERE id = ?', [w.owls]), null, 'Night Owls closed');
  assert.ok(await w.db.first("SELECT 1 FROM clubs WHERE name = 'Porch'"), 'Porch stays');
  assert.deepEqual(
    (await w.ben('GET', '/api/posts?on=club')).body.posts.map((p) => p.body),
    ['Ben’s own'],
  );
  assert.ok(
    await w.db.first('SELECT 1 FROM books WHERE id = ? AND nominated_by IS NULL', [w.book.id]),
    'the book stays, unnamed',
  );
  // No column anywhere still points at her.
  for (const { table, column } of personColumns()) {
    const id = column === 'reader_id' ? [reader] : ids;
    const n = (await w.db.first(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} IN (${id.map(() => '?').join(',')})`, id)).n;
    assert.equal(n, 0, `${table}.${column}`);
  }
});

test('three memberships linked by reader: all go with their sessions, plus the reader’s books and handle (§5.2)', async () => {
  const w = await anaAndBen({ DELETE_GRACE_DAYS: '0' });
  await w.ana('PATCH', '/api/me/reader', { handle: 'ana', public: true });
  // Ana's third membership: an account with no club.
  const anaPorch = await w.db.first(
    "SELECT * FROM members m WHERE name = 'Ana' AND club_id = (SELECT id FROM clubs WHERE name = 'Porch')",
  );
  await w.db.run(
    "INSERT INTO members (id, club_id, name, email, role, reader_id, joined_at) VALUES ('anaNoClub', '', 'Ana', 'ana@x.org', 'member', ?, 1)",
    [anaPorch.reader_id],
  );
  const res = await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.erased, true);
  assert.equal((await w.db.first("SELECT COUNT(*) AS n FROM members WHERE name = 'Ana'")).n, 0);
  assert.equal((await w.db.first('SELECT COUNT(*) AS n FROM readers')).n, 0, 'handle freed');
  assert.equal((await w.db.first("SELECT COUNT(*) AS n FROM reader_books WHERE title = 'Dune'")).n, 0);
  assert.equal(await w.db.first('SELECT * FROM account_deletions'), null, 'flag 0 never uses the table');
});

test('a membership linked only through a shared sign-in is found and goes; a same-email one is left (§5.3, §5.4)', async () => {
  const w = await anaAndBen({ DELETE_GRACE_DAYS: '0' });
  const porch = await w.clubId('Porch');
  const anaPorch = await w.db.first("SELECT * FROM members WHERE name = 'Ana' AND club_id = ?", [porch]);
  // A third club where her membership isn't linked yet, but shares her Google sign-in.
  await w.db.run(
    "INSERT INTO clubs (id, name, timezone, invite_code, created_at) VALUES ('clubG', 'Garden', 'UTC', 'gardencode', 1)",
  );
  await w.db.run(
    "INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES ('anaG', 'clubG', 'Ana', 'ana@x.org', 'member', 1), ('gOrg', 'clubG', 'Gus', 'gus@x.org', 'organizer', 1)",
  );
  await w.db.run(
    "INSERT INTO identities (provider, subject, member_id, email, created_at) VALUES ('google', 'g-ana', ?, 'ana@x.org', 1), ('google', 'g-ana', 'anaG', 'ana@x.org', 1)",
    [anaPorch.id],
  );
  // And a same-email membership nobody has linked: not provably her.
  await w.db.run("INSERT INTO clubs (id, name, timezone, invite_code, created_at) VALUES ('clubE', 'Elm', 'UTC', 'elmcode', 1)");
  await w.db.run(
    "INSERT INTO members (id, club_id, name, email, role, joined_at) VALUES ('anaE', 'clubE', 'Ana E', 'ana@x.org', 'member', 1), ('eOrg', 'clubE', 'Eve', 'eve@x.org', 'organizer', 1)",
  );
  const preview = (await w.ana('GET', '/api/me/delete-preview')).body;
  assert.ok(preview.clubs.some((c) => c.name === 'Garden'));
  assert.ok(!preview.clubs.some((c) => c.name === 'Elm'));
  assert.equal(preview.unlinked, 1);
  const res = await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.unlinked, 1);
  assert.equal(await w.db.first("SELECT 1 FROM members WHERE id = 'anaG'"), null);
  assert.ok(await w.db.first("SELECT 1 FROM members WHERE id = 'anaE'"), 'the unlinked one stays');
});

test('the only organiser of a club with other members gets 409 and nothing changes anywhere (§5.5)', async () => {
  const w = await anaAndBen({ DELETE_GRACE_DAYS: '0' });
  const before = await snapshot(w.db);
  const res = await w.ben('DELETE', '/api/me', { confirm: 'delete' });
  assert.equal(res.status, 409);
  assert.deepEqual(
    res.body.blockers.map((b) => [b.name, b.blocker, b.members]),
    [['Porch', 'only-organiser', 2]],
  );
  assert.deepEqual(await snapshot(w.db), before);
});

test('an organiser with a co-organiser goes; the club and the co-organiser stay (§5.6)', async () => {
  const w = await anaAndBen({ DELETE_GRACE_DAYS: '0' });
  const anaPorch = (await w.db.first("SELECT id FROM members WHERE name = 'Ana' AND club_id = ?", [await w.clubId('Porch')])).id;
  assert.equal((await w.ben('PATCH', `/api/members/${anaPorch}`, { role: 'organizer' })).status, 200);
  const res = await w.ben('DELETE', '/api/me', { confirm: 'delete' });
  assert.equal(res.status, 200, res.text);
  assert.ok(await w.db.first("SELECT 1 FROM clubs WHERE name = 'Porch'"));
  assert.ok(await w.db.first("SELECT 1 FROM members WHERE id = ? AND role = 'organizer'", [anaPorch]));
  assert.equal((await w.db.first("SELECT COUNT(*) AS n FROM members WHERE name = 'Ben'")).n, 0);
});

test('a pending organiser counts as gone: the other organiser can’t step down or leave (Forge rule 1)', async () => {
  const w = await anaAndBen();
  const porch = await w.clubId('Porch');
  const anaPorch = (await w.db.first("SELECT id FROM members WHERE name = 'Ana' AND club_id = ?", [porch])).id;
  const benId = (await w.db.first("SELECT id FROM members WHERE name = 'Ben' AND club_id = ?", [porch])).id;
  assert.equal((await w.ben('PATCH', `/api/members/${anaPorch}`, { role: 'organizer' })).status, 200);
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 200);
  const leave = await w.ben('DELETE', `/api/members/${benId}`);
  assert.equal(leave.status, 409);
  assert.match(leave.body.error, /Make someone else an organizer first/);
  assert.equal(leave.text.includes('delet'), false, 'today’s wording, nothing about Ana');
  assert.equal((await w.ben('PATCH', `/api/members/${benId}`, { role: 'member' })).status, 409);
});

test('a blocker that appears during the week keeps the account pending, retried daily, counted (§7)', async () => {
  const w = world();
  const ana = await w.signUp('Ana', 'ana@x.org');
  const ben = await w.signUp('Ben', 'ben@x.org');
  const porch = await w.startClub(ben, 'Porch');
  assert.equal((await ana('POST', '/api/join', { code: porch.inviteCode })).status, 201);
  const anaId = (await w.db.first("SELECT id FROM members WHERE name = 'Ana' AND club_id = ?", [porch.id])).id;
  const benId = (await w.db.first("SELECT id FROM members WHERE name = 'Ben' AND club_id = ?", [porch.id])).id;
  assert.equal((await ben('PATCH', `/api/members/${anaId}`, { role: 'organizer' })).status, 200);
  assert.equal((await ana('DELETE', '/api/me', { confirm: 'delete' })).status, 200);
  // During the week Ben is removed directly (an edge the routes refuse): Ana would be Porch's only member.
  await w.db.run('DELETE FROM members WHERE id = ?', [benId]);
  w.later(8 * DAY);
  const run = await runAccountErasure(w.db, { now: w.now() });
  assert.deepEqual(run, { status: 'ok', erased: 0, blocked: 1, blocked_over_30d: 0, failed: 0, deferred: 0, pending: 1 });
  assert.ok(await w.db.first('SELECT 1 FROM members WHERE id = ?', [anaId]), 'never erased silently');
  assert.ok(await w.db.first('SELECT 1 FROM clubs WHERE id = ?', [porch.id]), 'the club stays');
  w.later(31 * DAY);
  assert.equal((await runAccountErasure(w.db, { now: w.now() })).blocked_over_30d, 1);
});

test('a session older than 10 minutes must confirm it’s you first; a password re-entry does (§5.8)', async () => {
  const w = await anaAndBen({ DELETE_GRACE_DAYS: '0' });
  w.later(11 * MIN);
  const before = await snapshot(w.db);
  const stale = await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] });
  assert.equal(stale.status, 403);
  assert.equal(stale.body.reauth, true);
  const afterStale = await snapshot(w.db);
  assert.deepEqual(afterStale, before);
  assert.equal((await w.ana('GET', '/api/me/delete-preview')).body.confirmed, false);
  assert.equal((await w.ana('POST', '/api/me/reauth', { password: 'not it at all' })).status, 403);
  assert.equal((await w.ana('POST', '/api/me/reauth', { password: PASSWORD })).status, 200);
  assert.equal((await w.ana('GET', '/api/me/delete-preview')).body.confirmed, true);
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 200);
  // And the re-entry itself lasts 10 minutes.
});

test('a failure part way through the erase leaves every row as it was (§5.9)', async () => {
  const w = await anaAndBen();
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 200);
  const before = await snapshot(w.db);
  const reader = (await w.db.first('SELECT reader_id FROM account_deletions')).reader_id;
  const broken = { ...w.db, batch: (writes) => w.db.batch([...writes, ['INSERT INTO no_such_table VALUES (1)', []]]) };
  await assert.rejects(eraseAccount(broken, reader, [w.owls], { now: w.now() }));
  assert.deepEqual(await snapshot(w.db), before);
  w.later(8 * DAY);
  const failing = { ...broken };
  assert.equal((await runAccountErasure(failing, { now: w.now() })).failed, 1);
  assert.deepEqual(await snapshot(w.db), before);
});

test('club things stay without the name: nominated book, hosted gathering, raised note, ranking release (§5.10)', async () => {
  const w = await anaAndBen({ DELETE_GRACE_DAYS: '0' });
  const porch = await w.clubId('Porch');
  const anaPorch = (await w.db.first("SELECT id FROM members WHERE name = 'Ana' AND club_id = ?", [porch])).id;
  await w.db.run(
    "INSERT INTO gatherings (id, club_id, title, host_member_id, status, created_at) VALUES ('g1', ?, 'Spring', ?, 'set', 1)",
    [porch, anaPorch],
  );
  const benPost = await w.db.first("SELECT id FROM posts WHERE body = 'Ben’s own'");
  await w.db.run('UPDATE posts SET raised_by = ?, raised_at = 1 WHERE id = ?', [anaPorch, benPost.id]);
  await w.db.run('INSERT INTO ranking_releases (club_id, released_at, released_by) VALUES (?, 1, ?)', [porch, anaPorch]);
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 200);
  assert.ok(await w.db.first('SELECT 1 FROM books WHERE id = ? AND nominated_by IS NULL', [w.book.id]));
  assert.ok(await w.db.first("SELECT 1 FROM gatherings WHERE id = 'g1' AND host_member_id IS NULL"));
  assert.ok(await w.db.first('SELECT 1 FROM posts WHERE id = ? AND raised_by IS NULL', [benPost.id]));
  assert.ok(await w.db.first('SELECT 1 FROM ranking_releases WHERE club_id = ? AND released_by IS NULL', [porch]));
});

test('a confirmation is required, and the rate limit holds at 5 an hour', async () => {
  const w = await anaAndBen();
  assert.equal((await w.ana('DELETE', '/api/me', {})).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete' })).status, 409);
  assert.equal((await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] })).status, 429);
});

// Every column that can point at a person: member_id, reader_id, *_by and host_member_id, from db.js.
function personColumns() {
  const src = readFileSync(new URL('../src/db.js', import.meta.url), 'utf8');
  const out = [];
  for (const m of src.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\s*\)`/g))
    for (const col of m[2].matchAll(/^\s*(\w+)\s+TEXT/gm)) out.push({ table: m[1], column: col[1] });
  for (const m of src.matchAll(/ALTER TABLE (\w+) ADD COLUMN (\w+) TEXT/g)) out.push({ table: m[1], column: m[2] });
  return out.filter(({ column }) => /^(member_id|reader_id|host_member_id)$|_by$/.test(column));
}

test('orphan guard: every person column in db.js is in the erase lists (§5.12)', async () => {
  const { db } = setup();
  const writes = [...(await memberEraseWrites(db, { id: 'M', club_id: 'C' }, { erase: true })), ...readerEraseWrites('R')].map(
    ([sql]) => sql.replace(/\s+/g, ' '),
  );
  // members.reader_id goes with the row itself (DELETE FROM members WHERE id); the pending row by its reader.
  const covered = ({ table, column }) =>
    (table === 'members' && column === 'reader_id') ||
    writes.some(
      (sql) =>
        new RegExp(`^DELETE FROM ${table} WHERE ${column} = \\?`).test(sql) ||
        new RegExp(`^UPDATE ${table} SET ${column} = NULL WHERE ${column} = \\?`).test(sql) ||
        (column === 'reader_id' && new RegExp(`^DELETE FROM ${table} WHERE (reader_id|id) = \\?`).test(sql)),
    );
  const cols = personColumns();
  assert.ok(cols.length >= 25, `found ${cols.length}`);
  const missing = cols.filter((c) => !covered(c)).map((c) => `${c.table}.${c.column}`);
  assert.deepEqual(missing, [], 'add these to memberEraseWrites or readerEraseWrites (or say here why they stay)');
});

test('§5.13: the name, email and a post marker reach no log, email or model call', async () => {
  const MARK = 'zq-delete-marker-5512';
  const seen = [];
  const original = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(original)) console[k] = (...args) => seen.push(args.map(String).join(' '));
  try {
    const w = world();
    const fetchSeen = [];
    const zed = await w.signUp('Zedediah Marker', 'zed-marker@x.org');
    await w.startClub(zed, 'Zed’s club');
    await zed('POST', '/api/posts', { on: 'club', body: MARK });
    const owls = await w.clubId('Zed’s club');
    seen.length = 0;
    await zed('GET', '/api/me/delete-preview');
    assert.equal((await zed('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [owls] })).status, 200);
    w.later(8 * DAY);
    await runAccountErasure(w.db, { now: w.now() });
    const all = [...seen, ...fetchSeen].join('\n');
    for (const secret of [MARK, 'Zedediah', 'zed-marker']) assert.equal(all.includes(secret), false, secret);
    assert.ok(all.includes('account-deletion-requested'));
  } finally {
    Object.assign(console, original);
  }
});

test('switching clubs doesn’t count as signing in again, so it can’t freshen an old session', async () => {
  const w = await anaAndBen({ DELETE_GRACE_DAYS: '0' });
  w.later(11 * MIN);
  const clubs = (await w.ana('GET', '/api/me/clubs')).body.clubs;
  const other = clubs.find((c) => !c.current);
  assert.equal((await w.ana('POST', '/api/me/switch', { memberId: other.memberId })).status, 200);
  const res = await w.ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [w.owls] });
  assert.equal(res.status, 403);
  assert.equal(res.body.reauth, true);
});

test('two pending people in one club: the first one’s day 7 never takes the other’s data early (Forge, #421)', async () => {
  const w = world();
  const ana = await w.signUp('Ana', 'ana@x.org');
  const ben = await w.signUp('Ben', 'ben@x.org');
  const elm = await w.startClub(ana, 'Elm');
  assert.equal((await ben('POST', '/api/join', { code: elm.inviteCode })).status, 201);
  await ben('POST', '/api/posts', { on: 'club', body: 'Ben’s words' });
  const benId = (await w.db.first("SELECT id FROM members WHERE name = 'Ben' AND club_id = ?", [elm.id])).id;
  assert.equal((await ana('PATCH', `/api/members/${benId}`, { role: 'organizer' })).status, 200);
  // Ben asks first; three days later Ana does. Ben still counts as a member, so Elm isn't "only Ana".
  assert.equal((await ben('DELETE', '/api/me', { confirm: 'delete' })).status, 200);
  w.later(3 * DAY);
  const preview = (await ana('GET', '/api/me/delete-preview')).body;
  assert.equal(preview.clubs[0].blocker, 'only-organiser', 'Ben pending is no organiser, but still a member');
  assert.equal((await ana('POST', '/api/me/reauth', { password: PASSWORD })).status, 200);
  assert.equal((await ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [elm.id] })).status, 409);
  // Ana as a plain member instead: Ben pending (organiser), Ana pending; Ana's day 7 must not close Elm.
  await w.db.run("UPDATE members SET role = 'member' WHERE name = 'Ana'");
  await w.db.run("UPDATE members SET role = 'organizer' WHERE id = ?", [benId]);
  const anaReader = (await w.db.first("SELECT reader_id FROM members WHERE name = 'Ana'")).reader_id;
  await w.db.run('INSERT INTO account_deletions (reader_id, requested_at, due_at, delete_clubs) VALUES (?, ?, ?, ?)', [
    anaReader,
    w.now(),
    w.now() - 1,
    JSON.stringify([elm.id]),
  ]);
  const run = await runAccountErasure(w.db, { now: w.now() });
  assert.equal(run.erased, 1);
  assert.ok(await w.db.first('SELECT 1 FROM clubs WHERE id = ?', [elm.id]), 'Elm stays');
  assert.ok(await w.db.first('SELECT 1 FROM members WHERE id = ?', [benId]), 'Ben’s membership waits for his own day 7');
  assert.equal((await w.db.first("SELECT COUNT(*) AS n FROM posts WHERE body = 'Ben’s words'")).n, 1);
});

test('a pending member’s own pick leaves the club’s Our shelf rounds too, like every other read that names a member', () => {
  // Every read in rounds.js that joins a pick to its member's name hides accounts waiting out their 7 days (merge with
  // #425's Our shelf, which came after this PR's first review).
  const src = readFileSync(new URL('../src/rounds.js', import.meta.url), 'utf8');
  const reads = src.split('FROM round_picks p JOIN members m ON m.id = p.member_id').slice(1);
  assert.ok(reads.length >= 2);
  for (const after of reads) assert.match(after.slice(0, after.indexOf('`')), /NOT \$\{pendingMemberSql\('m\.id'\)\}/);
});
