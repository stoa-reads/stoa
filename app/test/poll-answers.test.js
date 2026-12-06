// SPEC-SCHEDULING-VENN S1 and S3: members hear a date poll is open, one reminder goes to those who haven't answered,
// and Stoa knows who answered without telling Venn who anyone is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR } from '../src/poll-deadline.js';
import { runGatheringPolls } from '../src/gatherings.js';
import { runNotifications } from '../src/notify.js';
import { answeredLine } from '../public/poll-close.js';
import { deleteClubWrites } from '../src/club.js';
import { setup, newClub } from './helpers.js';

const T0 = Date.UTC(2027, 2, 1, 15, 0); // Monday, March 1 2027, 10 AM in New York
const at = (d, h = 0) => T0 + d * DAY + h * HOUR;
const opts = [
  { start: at(9), end: at(9, 2) },
  { start: at(10), end: at(10, 2) },
];
const mailEnv = {
  EMAIL_FROM: 'Stoa <club@stoareads.app>',
  RESEND_API_KEY: 're_test',
  APP_URL: 'https://stoareads.app/',
  SITE_URL: 'https://stoareads.com',
};

// Venn's poll API, just enough of it, and Resend's, in one fetch.
function world() {
  const polls = new Map();
  const calls = [];
  const mail = [];
  let n = 0;
  let down = false;
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.resend.com') {
      mail.push(JSON.parse(init.body));
      return reply({ id: 'x' });
    }
    calls.push({ method: init.method, path: url.pathname, body: init.body ?? '' });
    if (down) throw new Error('Network connection lost.');
    const m = url.pathname.match(/^\/api\/events(?:\/(\w+))?(\/notifications|\/finalize)?$/);
    if (!m) return reply({ error: 'Not found' }, 404);
    if (!m[1]) {
      const id = `poll${++n}`;
      polls.set(id, { id, ...JSON.parse(init.body), participants: [], finalStart: null });
      return reply({ id, adminToken: `admin${n}` });
    }
    if (m[2] === '/notifications') return reply({ webhookSecret: 'whsec_test' });
    return reply(polls.get(m[1]));
  };
  return {
    fetchImpl,
    calls,
    mail,
    goDown: () => (down = true),
    answer: (id, name, availability) => polls.get(id).participants.push({ name, availability }),
  };
}

async function club({ env = {} } = {}) {
  let t = T0;
  const w = world();
  const fullEnv = Object.assign(env, { VENN_URL: 'https://venn.test', ...env });
  const { db, person } = setup({ env: fullEnv, now: () => t, fetchImpl: w.fetchImpl });
  const { org, club: c } = await newClub(person);
  const join = async (name, email) => {
    const p = person();
    const id = (await p('POST', '/api/join', { code: c.inviteCode, name, email })).body.member.id;
    await db.run('UPDATE members SET email_unconfirmed = NULL WHERE id = ?', [id]);
    return { p, id };
  };
  await db.run('UPDATE members SET email_unconfirmed = NULL');
  return {
    db,
    org,
    club: c,
    w,
    join,
    at: (ms) => (t = ms),
    tick: async () => {
      await runGatheringPolls(db, { env: { ...fullEnv, ...mailEnv }, now: t, fetchImpl: w.fetchImpl });
      return runNotifications(db, { env: { ...fullEnv, ...mailEnv }, now: t, fetchImpl: w.fetchImpl });
    },
  };
}

test('the answered line reads naturally for none, one and many', () => {
  assert.equal(answeredLine(0, 6), 'No one has answered yet.');
  assert.equal(answeredLine(1, 6), '1 of 6 has answered.');
  assert.equal(answeredLine(3, 12), '3 of 12 have answered.');
});

test('a member who answers in the frame is recorded by id only; organizers see who hasn’t answered', async () => {
  const { db, org, join, w } = await club();
  const ana = await join('Ana Lopez', 'ana@example.com');
  const ben = await join('Ben', 'ben@example.com');
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts })).body.gathering;
  let page = (await ana.p('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.deepEqual({ ...page.pollAnswers }, { answered: 0, matched: 0, members: 3, mine: false });

  const res = await ana.p('POST', `/api/gatherings/${g.id}/answered`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.gathering.pollAnswers, { answered: 1, matched: 1, members: 3, mine: true });
  await ana.p('POST', `/api/gatherings/${g.id}/answered`);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM poll_answers')).n, 1, 'once');

  page = (await org('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.deepEqual(
    page.pollAnswers.waiting.map((m) => m.name),
    ['Ben', 'Rowan'],
  );
  assert.equal((await ben.p('GET', `/api/gatherings/${g.id}`)).body.gathering.pollAnswers.waiting, undefined);
  // Nothing about a member went to Venn: no email, no member id.
  const sentToVenn = w.calls.map((c) => c.body).join('\n');
  assert.doesNotMatch(sentToVenn, /@example\.com/);
  assert.doesNotMatch(sentToVenn, new RegExp(ana.id));
});

test('an answer on Venn by link counts only when the name is unique in the club', async () => {
  const { db, org, join, w } = await club();
  const ana = await join('Ana Lopez', 'ana@example.com');
  await join('Sam', 'sam1@example.com');
  await join('Sam', 'sam2@example.com');
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts })).body.gathering;
  w.answer('poll1', 'Ana Lopez', { [opts[0].start]: 2 });
  w.answer('poll1', 'Sam', { [opts[1].start]: 2 });
  w.answer('poll1', 'Someone else', { [opts[1].start]: 1 });
  await org('POST', `/api/gatherings/${g.id}/sync`);
  const rows = (await db.all('SELECT member_id, how FROM poll_answers')).map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ member_id: ana.id, how: 'name' }]);
  // F2 (club-e2e): the page's count is the members matched; the rest are said once, never counted against the list.
  const page = (await org('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(page.pollAnswers.matched, 1);
  assert.equal(page.pollAnswers.waiting.length, page.pollAnswers.members - page.pollAnswers.matched);
  const list = (await org('GET', '/api/gatherings')).body.upcoming.find((x) => x.id === g.id);
  assert.equal(list.venn.matched, 1);
});

test('“Pick your dates” goes once to everyone but the planner, then one reminder to those who haven’t answered', async () => {
  const { org, join, tick, at: go, w } = await club();
  const ana = await join('Ana Lopez', 'ana@example.com');
  await join('Ben', 'ben@example.com');
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts, answersCloseAt: at(5) })).body.gathering;
  await tick();
  const open = w.mail.filter((m) => m.subject === 'Pick your dates: March');
  // One message per member: nobody sees who else in the club got it.
  for (const m of w.mail) assert.equal([].concat(m.to).length, 1, m.subject);
  assert.deepEqual(open.map((m) => [].concat(m.to)[0]).sort(), ['ana@example.com', 'ben@example.com']);
  assert.match(open[0].text, /When can you make it\?/);
  assert.match(open[0].text, /Rowan is finding a date for March\. Tap the times that work for you\./);
  assert.match(open[0].text, /Answers close Sat, Mar 6, 10\u00a0AM\./);
  assert.match(open[0].text, new RegExp(`/gatherings/${g.id}`));
  assert.match(open[0].html, /Rowan is finding a date\. It takes a minute\./);
  await tick();
  assert.equal(w.mail.filter((m) => m.subject === 'Pick your dates: March').length, 2, 'once each');

  await ana.p('POST', `/api/gatherings/${g.id}/answered`);
  w.answer('poll1', 'Ana Lopez', { [opts[0].start]: 2 });
  go(at(2, 23));
  await tick();
  assert.equal(w.mail.filter((m) => /^Still to answer/.test(m.subject)).length, 0, 'not before 2 days out');
  go(at(3, 1));
  await tick();
  const remind = w.mail.filter((m) => m.subject === 'Still to answer: March');
  for (const m of remind) assert.equal([].concat(m.to).length, 1, 'one address per reminder');
  assert.deepEqual(
    remind.map((m) => [].concat(m.to)[0]).sort(),
    ['ben@example.com', 'rowan@example.com'],
    'not Ana, who answered',
  );
  assert.match(remind[0].text, /1 person has picked their times for March\. Answers close Sat, Mar 6, 10\u00a0AM\./);
  go(at(4));
  await tick();
  assert.equal(w.mail.filter((m) => /^Still to answer/.test(m.subject)).length, 2, 'never a second reminder');
});

test('a short poll is reminded a day before it closes; with nobody answered the reminder says so', async () => {
  const { org, join, tick, at: go, w } = await club();
  await join('Ben', 'ben@example.com');
  await org('POST', '/api/gatherings', { title: 'March', options: opts, answersCloseAt: at(3) });
  go(at(1, 23));
  await tick();
  assert.equal(w.mail.filter((m) => /^Still to answer/.test(m.subject)).length, 0);
  go(at(2, 1));
  await tick();
  const remind = w.mail.filter((m) => m.subject === 'Still to answer: March');
  assert.ok(remind.length);
  assert.match(remind[0].text, /Answers close Thu, Mar 4, 10\u00a0AM\. Be the first to pick\./);
});

test('a club’s own address gets the poll emails and the answered list too', async () => {
  const env = {};
  const { org, club: c, join, tick, w } = await club({ env });
  env.CLUB_SITES = JSON.stringify({ 'club.test': { club: c.id } });
  await join('Ben', 'ben@example.com');
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts })).body.gathering;
  await tick();
  assert.ok(w.mail.filter((m) => /Pick your dates/.test(m.subject)).length > 0);
  assert.notEqual((await org('GET', `/api/gatherings/${g.id}`)).body.gathering.pollAnswers, undefined);
});

test('Venn failing with a plain Error leaves the page up with what Stoa last knew', async () => {
  const { org, w, at: go } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts })).body.gathering;
  w.goDown();
  go(at(0, 1));
  const quiet = console.error;
  console.error = () => {};
  try {
    const res = await org('GET', `/api/gatherings/${g.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.gathering.status, 'proposing');
  } finally {
    console.error = quiet;
  }
});

test('deleting a gathering or the club leaves no poll answers behind', async () => {
  const { db, org, club: c, join } = await club();
  const ana = await join('Ana Lopez', 'ana@example.com');
  const a = (await org('POST', '/api/gatherings', { title: 'March', options: opts })).body.gathering;
  const b = (await org('POST', '/api/gatherings', { title: 'April', options: opts })).body.gathering;
  await ana.p('POST', `/api/gatherings/${a.id}/answered`);
  await ana.p('POST', `/api/gatherings/${b.id}/answered`);
  assert.equal((await org('DELETE', `/api/gatherings/${a.id}`)).status, 200);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM poll_answers WHERE gathering_id = ?', [a.id])).n, 0);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM poll_answers')).n, 1);
  await db.batch(await deleteClubWrites(db, await db.first('SELECT * FROM clubs WHERE id = ?', [c.id])));
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM poll_answers')).n, 0);
});

test('nobody pending deletion is named as the planner in a new poll email', async () => {
  const { db, org, join, tick, w } = await club();
  await join('Ben', 'ben@example.com');
  await org('POST', '/api/gatherings', { title: 'March', options: opts });
  // the owner asked to delete their account: hidden at once, erased after the grace (account-delete.js).
  // (A self-hosted club's organizer has no reader account, so give this one an id to point at.)
  await db.run("UPDATE members SET reader_id = COALESCE(reader_id, 'reader-rowan') WHERE role = 'organizer'");
  const { reader_id: reader } = await db.first("SELECT reader_id FROM members WHERE role = 'organizer'");
  await db.run('INSERT INTO account_deletions (reader_id, requested_at, due_at) VALUES (?, ?, ?)', [reader, T0, T0 + 7 * DAY]);
  await tick();
  const open = w.mail.find((m) => m.subject === 'Pick your dates: March');
  assert.ok(open);
  assert.match(open.text, /Your club is finding a date for March\./);
});
