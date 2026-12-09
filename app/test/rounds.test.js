import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { rebuiltCover } from '../src/rounds.js';
import { pickById } from '../src/picks.js';

// "Your own pick" (SPEC-CLUBS Part B), PR 1: rounds, picks, who sees what, and every delete path.
// Forge's must-haves are numbered as in stoa-research/reports/sprint-6/PART-B-DATA-MODEL-FORGE.md.

const DAY = 864e5;
const T0 = 1_800_000_000_000;

async function club({ env, members = ['Ana Lee', 'Ben Okafor'] } = {}) {
  let t = T0;
  const clock = () => t;
  const s = setup({ env, now: clock });
  const { org, club } = await newClub(s.person);
  const people = {};
  for (const name of members) {
    const p = s.person();
    const res = await p('POST', '/api/join', { code: club.inviteCode, name });
    assert.equal(res.status, 201, res.text);
    people[name.split(' ')[0]] = p;
  }
  return { ...s, org, club, ...people, tick: (ms) => (t += ms), clock };
}

const start = async (org, body = {}) => {
  const res = await org('POST', '/api/club/rounds', body);
  assert.equal(res.status, 201, res.text);
  return res.body.round;
};
const pick = (p, id, book) => p('PUT', `/api/club/rounds/${id}/pick`, { book });
const view = async (p) => (await p('GET', '/api/club/round')).body.round;

test('an organiser starts a round; members see it; nothing is posted or sent', async () => {
  const { org, Ana, db } = await club();
  assert.equal(await view(Ana), null);
  assert.equal((await Ana('POST', '/api/club/rounds', {})).status, 403, 'organisers only');
  const round = await start(org, { theme: '  A biography ' });
  assert.equal(round.theme, 'A biography');
  const seen = await view(Ana);
  assert.equal(seen.id, round.id);
  assert.deepEqual(seen.count, { picked: 0, members: 3 });
  assert.equal(seen.mine, null);
  assert.deepEqual(seen.picks, []);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM posts')).n, 0);
  const res = await Ana('GET', '/api/club/round');
  assert.equal(res.status, 200);
});

test('GET round is never cached', async () => {
  const { org, Ana, person } = await club();
  await start(org);
  const raw = await Ana.raw('GET', '/api/club/round', undefined, { cookie: Ana.cookie() });
  assert.equal(raw.headers.get('cache-control'), 'private, no-store');
  assert.equal((await person()('GET', '/api/club/round')).status, 401);
});

test('theme and title caps count code points and refuse, never cut (Forge note)', async () => {
  const { org, Ana } = await club();
  assert.equal((await org('POST', '/api/club/rounds', { theme: 'x'.repeat(61) })).status, 400);
  const round = await start(org, { theme: '📚'.repeat(60) });
  assert.equal([...round.theme].length, 60);
  assert.equal((await pick(Ana, round.id, { title: 'é'.repeat(201) })).status, 400);
  assert.equal((await pick(Ana, round.id, { title: 'é'.repeat(200) })).status, 200);
  assert.equal((await pick(Ana, round.id, { title: 'Ok', authors: ['a'.repeat(201)] })).status, 400);
  assert.equal((await pick(Ana, round.id, { title: '   ' })).status, 400);
});

test('must-have 1: another club’s round is a 404 on every route, and nothing is written', async () => {
  const a = await club();
  const s = a;
  const round = await start(a.org);
  // A second club in the same database (a hosted Stoa); its round is the one Ana (club A) probes.
  await s.db.run("INSERT INTO clubs (id, name, invite_code, timezone, created_at) VALUES ('club-b', 'B', 'codeb', 'UTC', 1)");
  const before = await s.db.first('SELECT COUNT(*) AS n FROM round_picks');
  await s.db.run("UPDATE club_rounds SET club_id = 'club-b' WHERE id = ?", [round.id]);
  for (const [method, body] of [
    ['PUT', { book: { title: 'Probe' } }],
    ['PATCH', { shown: true }],
    ['DELETE', undefined],
  ]) {
    const res = await a.Ana(method, `/api/club/rounds/${round.id}/pick`, body);
    assert.equal(res.status, 404, `${method} ${res.text}`);
  }
  assert.equal((await a.org('POST', `/api/club/rounds/${round.id}/end`, {})).status, 404);
  assert.equal((await a.Ana('PUT', '/api/club/rounds/no-such-round/pick', { book: { title: 'x' } })).status, 404);
  assert.equal((await s.db.first('SELECT COUNT(*) AS n FROM round_picks')).n, before.n);
  assert.equal((await s.db.first('SELECT ended_at FROM club_rounds WHERE id = ?', [round.id])).ended_at, null);
});

test('must-have 1: writes need an open round, inside the 7 days after its gathering', async () => {
  const { org, Ana, tick, clock } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'Round night', startsAt: clock() + DAY })).body.gathering;
  const round = await start(org, { gatheringId: g.id });
  assert.equal(round.gathering.id, g.id);
  assert.equal((await pick(Ana, round.id, { title: 'Meditations' })).status, 200);
  tick(DAY + 7 * DAY + 1);
  assert.equal(await view(Ana), null, 'the round ended on its own');
  assert.equal((await pick(Ana, round.id, { title: 'Other' })).status, 409);
  // An ended round takes no writes either.
  const next = await start(org);
  assert.equal((await org('POST', `/api/club/rounds/${next.id}/end`, {})).status, 200);
  assert.equal((await pick(Ana, next.id, { title: 'x' })).status, 409);
  assert.equal(await view(Ana), null);
});

test('must-have 1: club_id on a pick comes from the round, not the request', async () => {
  const { org, Ana, db, club: c } = await club();
  const round = await start(org);
  await Ana('PUT', `/api/club/rounds/${round.id}/pick`, { book: { title: 'Dune' }, clubId: 'club-z', club_id: 'club-z' });
  assert.equal((await db.first('SELECT club_id FROM round_picks')).club_id, c.id);
});

test('must-have 2: one open round per club, enforced by the database', async () => {
  const { org, db, club: c } = await club();
  const first = await start(org);
  const second = await start(org, { theme: 'Money' });
  const open = await db.all('SELECT id FROM club_rounds WHERE club_id = ? AND ended_at IS NULL', [c.id]);
  assert.deepEqual(
    open.map((r) => r.id),
    [second.id],
  );
  assert.ok((await db.first('SELECT ended_at FROM club_rounds WHERE id = ?', [first.id])).ended_at);
  await assert.rejects(
    db.run("INSERT INTO club_rounds (id, club_id, started_at) VALUES ('dup', ?, 1)", [c.id]),
    /UNIQUE/,
    'the partial unique index refuses a second open round',
  );
});

test('must-have 3: covers are rebuilt from an id, never passed through', async () => {
  assert.equal(rebuiltCover('https://evil.example/x.png'), null);
  assert.equal(rebuiltCover({ openLibrary: '8231856' }), 'https://covers.openlibrary.org/b/id/8231856-M.jpg');
  assert.equal(rebuiltCover({ openLibrary: '1/../../x' }), null);
  assert.equal(
    rebuiltCover({ google: 'abcDEF123_-x' }),
    'https://books.google.com/books/content?id=abcDEF123_-x&printsec=frontcover&img=1&zoom=1',
  );
  assert.equal(rebuiltCover({ google: 'short' }), null);
  assert.equal(rebuiltCover({ url: 'https://covers.openlibrary.org/b/id/1-M.jpg' }), null);

  const { org, Ana, db } = await club();
  const round = await start(org);
  await pick(Ana, round.id, { title: 'Dune', cover: 'https://evil.example/x.png' });
  assert.equal((await db.first('SELECT cover_url FROM round_picks')).cover_url, null);
  await pick(Ana, round.id, { title: 'Dune', cover: { openLibrary: '8231856', url: 'https://evil.example/x.png' } });
  assert.equal(
    (await db.first('SELECT cover_url FROM round_picks')).cover_url,
    'https://covers.openlibrary.org/b/id/8231856-M.jpg',
  );
});

test('must-have 4: a workId must be Stoa’s, and its facts come from Stoa', async () => {
  const { org, Ana, db } = await club();
  const round = await start(org);
  assert.equal((await pick(Ana, round.id, { workId: 'no-such-work', title: 'Fake' })).status, 400);
  const [id, real] = [...pickById.entries()][0];
  const res = await pick(Ana, round.id, { workId: id, title: 'A title I typed', authors: ['Me'], cover: { openLibrary: '1' } });
  assert.equal(res.status, 200, res.text);
  const row = await db.first('SELECT work_id, title, authors, cover_url FROM round_picks');
  assert.equal(row.work_id, id);
  assert.equal(row.title, real.title);
  assert.deepEqual(JSON.parse(row.authors), real.authors);
  assert.equal(row.cover_url, null, 'the catalog’s cover, never the one sent');
  assert.equal(res.body.round.mine.book.title, real.title);
  assert.match(res.body.round.mine.book.cover, new RegExp(`^/api/covers/pick/${id}\\?`));
});

test('who sees what: a pick is off until switched on; hidden is absent and only raises the count', async () => {
  const { org, Ana, Ben } = await club();
  const round = await start(org);
  const mine = (await pick(Ana, round.id, { title: 'Meditations', authors: ['Marcus Aurelius'] })).body.round.mine;
  assert.equal(mine.shown, false, 'off by default');
  assert.equal(mine.book.title, 'Meditations');
  const ben = await view(Ben);
  assert.equal(ben.mine, null);
  assert.deepEqual(ben.picks, []);
  assert.deepEqual(ben.count, { picked: 1, members: 3 });
  assert.ok(!JSON.stringify(ben).includes('Meditations'));
  assert.ok(!JSON.stringify(ben).includes('Ana'));
  assert.ok(!/updated|created|At"/.test(JSON.stringify(ben.picks)), 'no timing with the picks');

  assert.equal((await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true })).status, 200);
  const shown = await view(Ben);
  assert.deepEqual(shown.picks, [{ book: { title: 'Meditations', authors: ['Marcus Aurelius'] }, names: ['Ana'] }]);
  // Switched off again: gone on Ben's next request.
  await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: false });
  assert.deepEqual((await view(Ben)).picks, []);
});

test('sitting out is seen by the member alone and isn’t counted', async () => {
  const { org, Ana, Ben } = await club();
  const round = await start(org);
  const res = await Ana('PUT', `/api/club/rounds/${round.id}/pick`, { skip: true });
  assert.deepEqual(res.body.round.mine, { skipped: true });
  assert.deepEqual((await view(Ben)).count, { picked: 0, members: 3 });
  assert.equal((await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true })).status, 409);
});

test('the same book is one tile with both names; tiles sort by title, never by when', async () => {
  const { org, Ana, Ben, Cy } = await club({ members: ['Ana Lee', 'Ben Okafor', 'Cy Park'] });
  const round = await start(org);
  for (const [p, title] of [
    [Cy, 'Zero to One'],
    [Ben, 'meditations '],
    [Ana, 'Meditations'],
    [org, 'Antifragile'],
  ]) {
    await pick(p, round.id, { title, authors: ['Someone'] });
    await p('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true });
  }
  const picks = (await view(Cy)).picks;
  assert.deepEqual(
    picks.map((t) => t.names),
    [['Rowan'], ['Ana', 'Ben'], ['Cy']],
  );
  assert.equal(picks[0].book.title, 'Antifragile');
  assert.match(picks[1].book.title, /^meditations$/i);
  assert.equal(picks[2].book.title, 'Zero to One');
});

test('a new book is hidden again until switched on; deleting the pick deletes the share-back', async () => {
  const { org, Ana, Ben, db } = await club();
  const round = await start(org);
  await pick(Ana, round.id, { title: 'Dune' });
  await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true });
  // The same book again keeps the switch; a different one is hidden until switched on again (Forge, #416).
  assert.equal((await pick(Ana, round.id, { title: 'Dune' })).body.round.mine.shown, true);
  const changed = (await pick(Ana, round.id, { title: 'Sapiens' })).body.round.mine;
  assert.equal(changed.shown, false);
  assert.equal(changed.book.title, 'Sapiens');
  assert.deepEqual((await view(Ben)).picks, [], 'the club doesn’t see the new book');
  const anaId = (await db.first('SELECT member_id FROM round_picks')).member_id;
  await db.run(
    'INSERT INTO round_sharebacks (round_id, club_id, member_id, body, created_at) SELECT round_id, club_id, member_id, ?, 1 FROM round_picks',
    ['Loved it'],
  );
  const res = await Ana('DELETE', `/api/club/rounds/${round.id}/pick`);
  assert.equal(res.status, 200);
  assert.equal(res.body.round.mine, null);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM round_picks WHERE member_id = ?', [anaId])).n, 0);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM round_sharebacks WHERE member_id = ?', [anaId])).n, 0);
});

test('a member can pick from their own list: their own row only, its cover rebuilt', async () => {
  const { org, Ana, Ben, db } = await club();
  const round = await start(org);
  const mine = (await Ana('POST', '/api/me/books', { title: 'The Gene', authors: ['Siddhartha Mukherjee'], shelf: 'want' })).body
    .book;
  assert.ok(mine?.id, 'Ana has a book on her list');
  await db.run("UPDATE reader_books SET cover_url = 'https://covers.openlibrary.org/b/id/123-M.jpg' WHERE id = ?", [mine.id]);
  assert.equal((await pick(Ben, round.id, { mineId: mine.id })).status, 400, 'not Ben’s list');
  const res = await pick(Ana, round.id, { mineId: mine.id });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.round.mine.book.title, 'The Gene');
  assert.equal(res.body.round.mine.book.coverUrl, 'https://covers.openlibrary.org/b/id/123-M.jpg');
});

test('rate limit: 30 writes an hour per member, the switch included', async () => {
  const { org, Ana } = await club();
  const round = await start(org);
  await pick(Ana, round.id, { title: 'Dune' });
  for (let i = 0; i < 29; i++) await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: i % 2 === 0 });
  assert.equal((await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true })).status, 429);
});

test('must-have 5: leaving, removal, gathering delete and club delete reach the rows', async () => {
  const { org, Ana, Ben, db, club: c, clock } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'Night', startsAt: clock() + DAY })).body.gathering;
  const round = await start(org, { gatheringId: g.id });
  for (const p of [Ana, Ben, org]) await pick(p, round.id, { title: 'Dune' });
  const ids = Object.fromEntries((await db.all('SELECT id, name FROM members')).map((m) => [m.name.split(' ')[0], m.id]));
  await db.run(
    'INSERT INTO round_sharebacks (round_id, club_id, member_id, body, created_at) SELECT round_id, club_id, member_id, ?, 1 FROM round_picks',
    ['Words'],
  );
  const count = async (table, member) => (await db.first(`SELECT COUNT(*) AS n FROM ${table} WHERE member_id = ?`, [member])).n;

  // Ana leaves.
  assert.ok((await Ana('DELETE', `/api/members/${ids.Ana}`)).status < 300);
  assert.equal(await count('round_picks', ids.Ana), 0);
  assert.equal(await count('round_sharebacks', ids.Ana), 0);
  // An organiser removes Ben.
  assert.ok((await org('DELETE', `/api/members/${ids.Ben}`)).status < 300);
  assert.equal(await count('round_picks', ids.Ben), 0);
  assert.equal(await count('round_sharebacks', ids.Ben), 0);
  // The gathering goes: the round stays, with no date.
  assert.equal((await org('DELETE', `/api/gatherings/${g.id}`)).status, 200);
  assert.equal((await db.first('SELECT gathering_id FROM club_rounds WHERE id = ?', [round.id])).gathering_id, null);
  assert.equal(await count('round_picks', ids.Rowan), 1);
  // The club goes: all three tables.
  const del = await org('DELETE', '/api/club', { confirm: c.name });
  assert.equal(del.status, 200, del.text);
  for (const table of ['club_rounds', 'round_picks', 'round_sharebacks'])
    assert.equal((await db.first(`SELECT COUNT(*) AS n FROM ${table}`)).n, 0, table);
});

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };

async function signUp(person, name, email) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name,
    email,
    password: 'a long password',
  });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('account deletion removes picks and share-backs in every club, and takes the account out of every club', async () => {
  const { db, person } = setup({ env: { ...HOSTED, DELETE_GRACE_DAYS: '0' }, now: () => T0 });
  // Ana starts club B (Night Owls), and joins Ben's club A (Atlas Readers), which opens it.
  const ana = await signUp(person, 'Ana', 'ana@x.org');
  await ana('POST', '/api/me/clubs', { clubName: 'Night Owls', timezone: 'UTC' });
  const roundB = await start(ana, {});
  assert.equal((await pick(ana, roundB.id, { title: 'In B' })).status, 200);
  assert.equal((await ana('POST', '/api/posts', { on: 'club', body: 'Hello B' })).status, 201);
  const ben = await signUp(person, 'Ben', 'ben@x.org');
  await ben('POST', '/api/me/clubs', { clubName: 'Atlas Readers', timezone: 'UTC' });
  const code = (await ben('GET', '/api/club')).body.club.inviteCode;
  const roundA = await start(ben, {});
  assert.equal((await ana('POST', '/api/join', { code })).status, 201);
  assert.equal((await ana('GET', '/api/me')).body.club.name, 'Atlas Readers');
  assert.equal((await pick(ana, roundA.id, { title: 'In A' })).status, 200);
  assert.equal((await pick(ben, roundA.id, { title: 'Ben’s' })).status, 200);
  await db.run(
    'INSERT INTO round_sharebacks (round_id, club_id, member_id, body, created_at) SELECT round_id, club_id, member_id, ?, 1 FROM round_picks',
    ['Words'],
  );
  const anaIds = (await db.all("SELECT id, club_id FROM members WHERE name = 'Ana'")).map((m) => m.id);
  assert.equal(anaIds.length, 2);

  // Ana is Night Owls' only member: it closes with her account only once she has seen it named.
  const nightOwls = (await db.first("SELECT id FROM clubs WHERE name = 'Night Owls'")).id;
  const blocked = await ana('DELETE', '/api/me', { confirm: 'delete' });
  assert.equal(blocked.status, 409);
  assert.deepEqual(
    blocked.body.blockers.map((b) => [b.name, b.blocker]),
    [['Night Owls', 'only-member']],
  );
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM round_picks')).n, 3, 'nothing changed');
  assert.equal((await ana('DELETE', '/api/me', { confirm: 'delete', deleteClubs: [nightOwls] })).status, 200);
  const left = await db.all('SELECT member_id FROM round_picks');
  assert.equal(left.length, 1, 'only Ben’s pick is left');
  assert.ok(!anaIds.includes(left[0].member_id));
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM round_sharebacks')).n, 1);
  // Every membership goes, and the club only she was in closes with it.
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM members WHERE name = 'Ana'")).n, 0);
  assert.equal(await db.first('SELECT 1 FROM clubs WHERE id = ?', [nightOwls]), null);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM posts WHERE body = 'Hello B'")).n, 0);
});

test('§5: a marker sent through every route, error paths included, reaches no log, email or model call', async () => {
  const MARK = 'zq-marker-7731';
  const seen = [];
  const fetchImpl = async (input, init) => {
    seen.push(`fetch ${String(input?.url || input)} ${init?.body ?? ''}`);
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const original = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(original))
    console[k] = (...args) =>
      seen.push(
        `${k} ${args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`,
      );
  try {
    const s = setup({ now: () => T0, fetchImpl, env: { RESEND_API_KEY: 'test', ANTHROPIC_API_KEY: 'test' } });
    const { org, club: c } = await newClub(s.person);
    const ana = s.person();
    await ana('POST', '/api/join', { code: c.inviteCode, name: 'Ana' });
    const round = (await org('POST', '/api/club/rounds', { theme: MARK.slice(0, 20) })).body.round;
    await org('POST', '/api/club/rounds', { theme: `${MARK}${'x'.repeat(80)}` });
    const again = (await org('POST', '/api/club/rounds', { theme: MARK })).body.round;
    assert.ok(again && round);
    const id = again.id;
    await ana('PUT', `/api/club/rounds/${id}/pick`, { book: { title: MARK, authors: [MARK], cover: MARK } });
    await ana('PUT', `/api/club/rounds/${id}/pick`, { book: { title: `${MARK}${'x'.repeat(300)}` } });
    await ana('PUT', `/api/club/rounds/${id}/pick`, { book: { workId: MARK } });
    await ana('PATCH', `/api/club/rounds/${id}/pick`, { shown: true });
    await ana('PATCH', `/api/club/rounds/${id}/pick`, { [MARK]: MARK });
    await ana('GET', '/api/club/round');
    await org('GET', '/api/club/round');
    await ana('GET', `/api/club/round?gathering=${MARK}`);
    // A thrown database error, carrying the marker in its text: logged by route and class only.
    const batch = s.db.batch;
    s.db.batch = async () => {
      throw new Error(`D1_ERROR: constraint failed near ${MARK}`);
    };
    const failed = await ana('PUT', `/api/club/rounds/${id}/pick`, { book: { title: MARK } });
    s.db.batch = batch;
    assert.equal(failed.status, 500);
    assert.ok(!failed.text.includes(MARK));
    await ana('PUT', `/api/club/rounds/${id}/shareback`, { body: MARK });
    await org('POST', `/api/club/rounds/${id}/end`, {});
    await ana('PUT', `/api/club/rounds/${id}/shareback`, { body: MARK });
    await ana('PUT', `/api/club/rounds/${id}/shareback`, { body: `${MARK}${'x'.repeat(700)}` });
    await ana('PUT', `/api/club/rounds/${id}/rating`, { rating: MARK });
    await ana('PUT', `/api/club/rounds/${id}/rating`, { rating: 4, [MARK]: MARK });
    await ana('DELETE', `/api/club/rounds/${id}/rating`);
    await ana('GET', '/api/club/round?gathering=x');
    await ana('DELETE', `/api/club/rounds/${id}/shareback`);
    await ana('DELETE', `/api/club/rounds/${id}/pick`);
    assert.ok(
      seen.some((line) => /^error rounds PUT pick: Error$/.test(line)),
      seen.join('\n'),
    );
  } finally {
    Object.assign(console, original);
  }
  const leaks = seen.filter((line) => line.includes(MARK));
  assert.deepEqual(leaks, []);
  assert.ok(!seen.some((line) => line.startsWith('fetch')), 'no email or model call at all');
});

test('a round started counts as "Pick the first book" done (Juno)', async () => {
  const { org } = await club();
  const before = (await org('GET', '/api/club')).body.setup;
  if (before) assert.equal(before.steps.book, false);
  await start(org);
  const after = (await org('GET', '/api/club')).body.setup;
  assert.ok(after, 'the setup steps are there for a new club');
  assert.equal(after.steps.book, true);
});

// Part B PR 3: share-backs (B6). Data model §2 and §4; Forge's answer to question 1.

// The gathering ends two hours after it starts; share-backs open once it has ended (Juno, #425).
const MET = DAY + 2 * 36e5 + 1;

const share = (p, id, body) => p('PUT', `/api/club/rounds/${id}/shareback`, { body });

async function metRound() {
  const c = await club({ members: ['Ana Lee', 'Ben Okafor', 'Cy Park'] });
  const g = (await c.org('POST', '/api/gatherings', { title: 'Own pick night', startsAt: c.clock() + DAY })).body.gathering;
  const round = await start(c.org, { gatheringId: g.id });
  await pick(c.Ana, round.id, { title: 'SPQR' });
  await c.Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true });
  return { ...c, g, round };
}

test('share-backs open once the club has met, and only beside a pick that is shown', async () => {
  const { Ana, Ben, Cy, round, tick, db } = await metRound();
  assert.equal((await share(Ana, round.id, 'Rome was messier than I thought.')).status, 409, 'not before the date');
  assert.equal((await view(Ana)).shareOpen, false);
  tick(DAY + 36e5);
  assert.equal((await share(Ana, round.id, 'Mid-meeting')).status, 409, 'not while the club is still meeting');
  tick(MET - DAY - 36e5);
  assert.equal((await view(Ana)).shareOpen, true);
  assert.equal((await share(Ben, round.id, 'Hi')).status, 409, 'no pick, no share-back');
  await Cy('PUT', `/api/club/rounds/${round.id}/pick`, { skip: true });
  assert.equal((await share(Cy, round.id, 'Hi')).status, 409, 'sitting out, no share-back');
  await pick(Ben, round.id, { title: 'Dune' });
  assert.equal((await share(Ben, round.id, 'Hi')).status, 409, 'a hidden pick takes no share-back (Forge)');
  assert.equal((await share(Ana, round.id, '   ')).status, 400);
  assert.equal((await share(Ana, round.id, 'é'.repeat(601))).status, 400, 'too long is refused, never cut');
  const res = await share(Ana, round.id, '  Rome was messier than I thought.  ');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.round.mine.shareback, 'Rome was messier than I thought.');
  assert.equal(res.body.round.mine.promptDone, true, 'sharing answers the prompt');
  const seen = await view(Ben);
  assert.deepEqual(
    seen.sharebacks.map(({ name, body, mine, edited, book }) => ({ name, body, mine, edited, title: book.title })),
    [{ name: 'Ana', body: 'Rome was messier than I thought.', mine: false, edited: false, title: 'SPQR' }],
  );
  assert.equal(seen.mine.shareback, null);
  assert.equal((await share(Ana, round.id, 'é'.repeat(600))).status, 200);
  assert.equal((await view(Ben)).sharebacks[0].edited, true);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM posts')).n, 0, 'nothing is posted');
});

test('hiding the pick hides the share-back from the club, checked on every request; the member still sees theirs', async () => {
  const { Ana, Ben, round, tick } = await metRound();
  tick(MET);
  await share(Ana, round.id, 'Worth it');
  await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: false });
  const ben = await Ben('GET', '/api/club/round');
  assert.deepEqual(ben.body.round.sharebacks, []);
  assert.ok(!ben.text.includes('Worth it'), 'absent from the response, not just hidden');
  assert.equal((await view(Ana)).mine.shareback, 'Worth it');
  assert.equal((await share(Ana, round.id, 'Edit while hidden')).status, 409);
  await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true });
  assert.equal((await view(Ben)).sharebacks[0].body, 'Worth it', 'switching back on shows it again');
});

test('a member deletes their share-back for real; a new book takes it away', async () => {
  const { Ana, Ben, round, tick, db } = await metRound();
  tick(MET);
  await share(Ana, round.id, 'Gone soon');
  const res = await Ana('DELETE', `/api/club/rounds/${round.id}/shareback`);
  assert.equal(res.status, 200);
  assert.equal(res.body.round.mine.shareback, null);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM round_sharebacks')).n, 0);
  assert.deepEqual((await view(Ben)).sharebacks, []);
  await share(Ana, round.id, 'Back again');
  await pick(Ana, round.id, { title: 'Another book' });
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM round_sharebacks')).n, 0);
});

test('with no date, share-backs open when the organiser ends the round, and stay editable after', async () => {
  const { org, Ana, Ben, tick } = await club();
  const round = await start(org);
  await pick(Ana, round.id, { title: 'Meditations' });
  await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true });
  assert.equal((await share(Ana, round.id, 'Short and sharp')).status, 409);
  await org('POST', `/api/club/rounds/${round.id}/end`, {});
  tick(30 * DAY);
  assert.equal((await share(Ana, round.id, 'Short and sharp')).status, 200, 'edit or add at any time (B6)');
  assert.equal((await Ana('DELETE', `/api/club/rounds/${round.id}/shareback`)).status, 200);
  assert.equal((await pick(Ana, round.id, { title: 'x' })).status, 409, 'the pick itself is closed');
  assert.equal(await view(Ben), null);
});

test('a gathering’s page finds its round, open or ended, in the member’s own club only', async () => {
  const { org, Ana, Ben, g, round, tick, db, person } = await metRound();
  tick(MET);
  await share(Ana, round.id, 'Read it twice');
  tick(8 * DAY);
  assert.equal(await view(Ben), null, 'off Home after the 7 days');
  const found = (await Ben('GET', `/api/club/round?gathering=${g.id}`)).body.round;
  assert.equal(found.id, round.id);
  assert.equal(found.sharebacks[0].body, 'Read it twice');
  assert.equal(found.picks[0].book.title, 'SPQR');
  assert.equal((await Ben('GET', '/api/club/round?gathering=nope')).body.round, null);
  const raw = await Ben.raw('GET', `/api/club/round?gathering=${g.id}`, undefined, { cookie: Ben.cookie() });
  assert.equal(raw.headers.get('cache-control'), 'private, no-store');
  assert.equal((await person()('GET', `/api/club/round?gathering=${g.id}`)).status, 401);
  // Another club's gathering: the round moves to club B, and club A finds nothing.
  await db.run("INSERT INTO clubs (id, name, invite_code, timezone, created_at) VALUES ('club-b', 'B', 'codeb', 'UTC', 1)");
  await db.run("UPDATE club_rounds SET club_id = 'club-b' WHERE id = ?", [round.id]);
  assert.equal((await org('GET', `/api/club/round?gathering=${g.id}`)).body.round, null);
  for (const method of ['PUT', 'DELETE']) {
    const res = await Ana(method, `/api/club/rounds/${round.id}/shareback`, method === 'PUT' ? { body: 'Probe' } : undefined);
    assert.equal(res.status, 404, `${method} ${res.text}`);
  }
  assert.equal((await db.first('SELECT body FROM round_sharebacks')).body, 'Read it twice', 'nothing written');
});

test('share-back writes count toward the 30 an hour', async () => {
  const { Ana, round, tick } = await metRound();
  tick(MET);
  let last;
  for (let i = 0; i < 31; i++) last = await share(Ana, round.id, `Take ${i}`);
  assert.equal(last.status, 429);
});

// Part B PR 4: the picks on "Our shelf" (B7).

const shelf = async (p) => {
  const res = await p('GET', '/api/club/rounds');
  assert.equal(res.status, 200, res.text);
  return res.body.rounds;
};

test('Our shelf lists the rounds the club has met for, with shown picks only, newest first', async () => {
  const { org, Ana, Ben, Cy, g, round, tick } = await metRound();
  await pick(Ben, round.id, { title: 'Dune' }); // hidden
  await Cy('PUT', `/api/club/rounds/${round.id}/pick`, { skip: true });
  assert.deepEqual(await shelf(Ana), [], 'not before the club meets');
  tick(MET);
  const [first] = await shelf(Ben);
  assert.equal(first.id, round.id);
  assert.equal(first.gathering.id, g.id);
  assert.equal(first.date, g.startsAt);
  assert.deepEqual(
    first.picks.map((t) => [t.book.title, t.names]),
    [['SPQR', ['Ana']]],
  );
  const res = await Ben('GET', '/api/club/rounds');
  assert.ok(!res.text.includes('Dune'), 'a hidden pick is absent from the response');
  // Switching a pick off takes it off the shelf on the next request.
  await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: false });
  assert.deepEqual(await shelf(Ben), []);
  await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true });
  // A later round with no date joins the shelf once it's ended, above the first.
  const next = await start(org);
  await pick(Ben, next.id, { title: 'Meditations' });
  await Ben('PATCH', `/api/club/rounds/${next.id}/pick`, { shown: true });
  assert.equal((await shelf(Ana)).length, 1, 'an open round with no date isn’t on the shelf');
  await org('POST', `/api/club/rounds/${next.id}/end`, {});
  const both = await shelf(Ana);
  assert.deepEqual(
    both.map((r) => r.picks[0].book.title),
    ['Meditations', 'SPQR'],
  );
  assert.equal(both[0].gathering, null);
});

test('Our shelf is for members of the club only', async () => {
  const { Ana, round, tick, db, person } = await metRound();
  tick(MET);
  assert.equal((await person()('GET', '/api/club/rounds')).status, 401);
  await db.run("INSERT INTO clubs (id, name, invite_code, timezone, created_at) VALUES ('club-b', 'B', 'codeb', 'UTC', 1)");
  await db.run("UPDATE club_rounds SET club_id = 'club-b' WHERE id = ?", [round.id]);
  assert.deepEqual(await shelf(Ana), []);
});

test('a round started with no date is linked to the gathering planned after it, and names it (lifecycle 12)', async () => {
  const { org, Ana, tick, clock, db } = await club();
  const round = await start(org, { theme: 'A book that changed your mind' });
  assert.equal(round.gathering, null);
  const res = await org('POST', '/api/gatherings', { startsAt: clock() + DAY });
  assert.equal(res.status, 201, res.text);
  const g = res.body.gathering;
  assert.equal(g.title, 'A book that changed your mind', 'the round’s theme, not "Our next gathering"');
  assert.equal((await db.first('SELECT gathering_id FROM club_rounds WHERE id = ?', [round.id])).gathering_id, g.id);
  await pick(Ana, round.id, { title: 'SPQR' });
  await Ana('PATCH', `/api/club/rounds/${round.id}/pick`, { shown: true });
  tick(MET);
  assert.equal((await share(Ana, round.id, 'Changed how I read history')).status, 200, 'share-backs open once it has met');
  assert.equal((await Ana('GET', `/api/club/round?gathering=${g.id}`)).body.round.id, round.id);
  // A second gathering doesn't take the round over, and a titled or book gathering keeps its own title.
  const g2 = (await org('POST', '/api/gatherings', { title: 'Social', startsAt: clock() + DAY })).body.gathering;
  assert.equal(g2.title, 'Social');
  assert.equal((await db.first('SELECT gathering_id FROM club_rounds WHERE id = ?', [round.id])).gathering_id, g.id);
});

test('with no open round, a book-less gathering is still "Our next gathering"', async () => {
  const { org, clock, db } = await club();
  const ended = await start(org, { theme: 'Old theme' });
  assert.equal((await org('POST', `/api/club/rounds/${ended.id}/end`, {})).status, 200);
  const g = (await org('POST', '/api/gatherings', { startsAt: clock() + DAY })).body.gathering;
  assert.equal(g.title, 'Our next gathering');
  assert.equal((await db.first('SELECT gathering_id FROM club_rounds WHERE id = ?', [ended.id])).gathering_id, null);
});
