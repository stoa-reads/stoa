// SPEC-SCHEDULING-VENN S2 (draft 1.1): every date poll ends. A deadline, past times that never count, "No date found",
// the organizers' two emails, and auto-pick 48 hours after the deadline (the owner’s yes, 16:27 UTC Nov 14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_PICK,
  DEADLINE_ON_CLUB_SITES,
  DAY,
  HOUR,
  allStarted,
  cleanClose,
  defaultClose,
  rankOptions,
  runPollDeadlines,
  tiedAtTop,
} from '../src/poll-deadline.js';
import { runGatheringPolls } from '../src/gatherings.js';
import { runNotifications } from '../src/notify.js';
import { setup, newClub } from './helpers.js';

const T0 = Date.UTC(2027, 2, 1, 15, 0); // Monday, March 1 2027, 10 AM in New York
const at = (d, h = 0) => T0 + d * DAY + h * HOUR;
const opts = [
  { start: at(7), end: at(7, 2) },
  { start: at(8), end: at(8, 2) },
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
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.resend.com') {
      mail.push(JSON.parse(init.body));
      return reply({ id: 'x' });
    }
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path: url.pathname, body, auth: init.headers?.authorization });
    const m = url.pathname.match(/^\/api\/events(?:\/(\w+))?(\/notifications|\/finalize)?$/);
    if (!m) return reply({ error: 'Not found' }, 404);
    if (!m[1]) {
      const id = `poll${++n}`;
      polls.set(id, { id, ...body, participants: [], finalStart: null });
      return reply({ id, adminToken: `admin${n}` });
    }
    const poll = polls.get(m[1]);
    if (m[2] === '/notifications') return reply({ webhookSecret: 'whsec_test' });
    if (m[2] === '/finalize') {
      poll.finalStart = body.start;
      return reply({ ok: true });
    }
    return reply(poll);
  };
  return { fetchImpl, polls, calls, mail, answer: (id, availability) => polls.get(id).participants.push({ availability }) };
}

async function club({ env = {}, base } = {}) {
  let t = T0;
  const w = world();
  const fullEnv = Object.assign(env, { VENN_URL: 'https://venn.test', ...env });
  const { db, person } = setup({ env: fullEnv, now: () => t, fetchImpl: w.fetchImpl });
  const { org, club } = await newClub(base ? (extra) => person(extra, base) : person);
  return {
    db,
    org,
    club,
    w,
    at: (ms) => (t = ms),
    tick: async () => {
      await runGatheringPolls(db, { env: { ...fullEnv, ...mailEnv }, now: t, fetchImpl: w.fetchImpl });
      return runNotifications(db, { env: { ...fullEnv, ...mailEnv }, now: t, fetchImpl: w.fetchImpl });
    },
  };
}

test('the owner said yes to auto-pick, and to the deadline and its emails on the club door (cltbb card 2)', () => {
  assert.equal(AUTO_PICK, true);
  assert.equal(DEADLINE_ON_CLUB_SITES, true);
});

test('the default close is 5 days, or 2 days before the earliest time if sooner, never under an hour', () => {
  assert.equal(defaultClose(opts, T0), at(5));
  assert.equal(defaultClose([{ start: at(4), end: at(4, 2) }], T0), at(2));
  assert.equal(defaultClose([{ start: at(0, 5), end: at(0, 7) }], T0), at(0, 1));
  assert.equal(cleanClose(undefined, opts, T0), at(5));
  assert.equal(cleanClose(at(3), opts, T0), at(3));
  assert.ok(cleanClose(at(0, 0.5), opts, T0).error);
  assert.ok(cleanClose(at(31), opts, T0).error);
  assert.ok(cleanClose('soon', opts, T0).error);
});

test('a time that has started never counts, and a level top two is a tie', () => {
  const people = [{ availability: { [opts[0].start]: 2, [opts[1].start]: 2 } }];
  assert.deepEqual(
    rankOptions(opts, people, T0).map((o) => o.start),
    [opts[0].start, opts[1].start],
  );
  assert.ok(tiedAtTop(rankOptions(opts, people, T0)));
  assert.deepEqual(
    rankOptions(opts, people, opts[0].start).map((o) => o.start),
    [opts[1].start],
  );
  assert.equal(allStarted({ options: JSON.stringify(opts) }, at(8)), true);
  assert.equal(allStarted({ options: JSON.stringify(opts) }, at(7, 1)), false);
  assert.equal(allStarted({ options: null }, at(30)), false, 'unknown times never end a poll');
});

test('a new poll closes by default in 5 days; with an app key Venn closes it too', async () => {
  const { org, w } = await club({ env: { VENN_APP_KEY: 'stoa-key' } });
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts })).body.gathering;
  assert.equal(g.venn.answersCloseAt, at(5));
  const made = w.calls.find((c) => c.method === 'POST' && c.path === '/api/events');
  assert.equal(made.body.deadline, at(5));
  assert.equal(made.auth, 'Bearer stoa-key');
  const later = (await org('POST', '/api/gatherings', { title: 'April', options: opts, answersCloseAt: at(3) })).body;
  assert.equal(later.gathering.venn.answersCloseAt, at(3));
  assert.equal((await org('POST', '/api/gatherings', { options: opts, answersCloseAt: at(40) })).status, 400);
});

test('without an app key Stoa keeps the deadline itself, and Venn is not told', async () => {
  const { org, w } = await club();
  const g = (await org('POST', '/api/gatherings', { options: opts })).body.gathering;
  assert.equal(g.venn.answersCloseAt, at(5));
  const made = w.calls.find((c) => c.method === 'POST' && c.path === '/api/events');
  assert.equal(made.body.deadline, undefined);
});

test('the organizer can’t set a date that has passed', async () => {
  const { org, at: go } = await club();
  const g = (await org('POST', '/api/gatherings', { options: opts })).body.gathering;
  go(at(7, 1));
  const res = await org('POST', `/api/gatherings/${g.id}/finalize`, { start: opts[0].start });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'That time has passed. Pick another.');
  assert.equal((await org('POST', `/api/gatherings/${g.id}/finalize`, { start: opts[1].start })).status, 200);
});

test('Best so far drops a time once it has started', async () => {
  const { org, w, at: go } = await club();
  const g = (await org('POST', '/api/gatherings', { options: opts })).body.gathering;
  w.answer('poll1', { [opts[0].start]: 2, [opts[1].start]: 1 });
  await org('POST', `/api/gatherings/${g.id}/sync`);
  assert.equal((await org('GET', `/api/gatherings/${g.id}`)).body.gathering.venn.bestTime.start, opts[0].start);
  go(at(7, 1));
  // No new read of the poll yet: the stored best has started, so it's dropped, and the next stored one shows.
  assert.equal((await org('GET', `/api/gatherings/${g.id}`)).body.gathering.venn.bestTime.start, opts[1].start);
});

test('once every time has started, the gathering is “No date found”, off Home and the book’s Up next', async () => {
  const { org, db, tick, at: go, w } = await club();
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, options: opts, answersCloseAt: at(9) })).body.gathering;
  go(at(8, 1));
  await tick();
  const row = await db.first('SELECT status, undated_at FROM gatherings WHERE id = ?', [g.id]);
  assert.equal(row.status, 'undated');
  assert.equal(row.undated_at, at(8, 1));
  const list = (await org('GET', '/api/gatherings')).body;
  assert.equal(
    list.upcoming.some((x) => x.id === g.id),
    false,
  );
  // The organizer hears once: "No date found", with Plan again.
  const sent = w.mail.filter((m) => m.subject === 'No date found: Meditations');
  assert.equal(sent.length, 1);
  assert.deepEqual([].concat(sent[0].to), ['rowan@example.com']);
  assert.match(sent[0].html, /The poll for Meditations closed without a date\./);
  assert.match(sent[0].html, new RegExp(`/gatherings/new\\?from=${g.id}`));
  await tick();
  assert.equal(w.mail.filter((m) => m.subject === 'No date found: Meditations').length, 1);
});

test('at the deadline the poll is read again and the organizer gets “Pick the date” with the best times', async () => {
  const { org, club: c, db, tick, at: go, w } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts })).body.gathering;
  go(at(5, 1));
  w.answer('poll1', { [opts[0].start]: 2, [opts[1].start]: 2 });
  await tick();
  const reads = w.calls.filter((x) => x.method === 'GET' && x.path === '/api/events/poll1').length;
  assert.ok(reads >= 1);
  const pick = w.mail.filter((m) => m.subject === 'Pick the date: March');
  assert.equal(pick.length, 1);
  assert.deepEqual([].concat(pick[0].to), ['rowan@example.com']);
  // Club time, each time a link that preselects its UTC start, and the tie said.
  assert.match(pick[0].html, new RegExp(`\\?pick=${opts[0].start}`));
  assert.match(pick[0].html, new RegExp(`\\?pick=${opts[1].start}`));
  assert.match(pick[0].text, /Mon, Mar 8, 10\u00a0AM \(1 can\)/);
  assert.match(pick[0].text, /Tied with Tue, Mar 9, 10\u00a0AM\./);
  assert.match(pick[0].text, /Pick by Sun, Mar 7, 10\u00a0AM, or Stoa sets the best time for you\./);
  assert.match(pick[0].text, new RegExp(`/clubs/${c.id}/gatherings/${g.id}\\?pick=`));
  await tick();
  assert.equal(w.mail.filter((m) => m.subject === 'Pick the date: March').length, 1, 'once');
  assert.equal((await db.first('SELECT status FROM gatherings WHERE id = ?', [g.id])).status, 'proposing');
});

test('48 hours after the deadline with nobody answered, the poll ends without a date', async () => {
  const { org, db, tick, at: go } = await club();
  const g = (await org('POST', '/api/gatherings', { options: opts, answersCloseAt: at(2) })).body.gathering;
  go(at(3));
  await tick();
  assert.equal((await db.first('SELECT status FROM gatherings WHERE id = ?', [g.id])).status, 'proposing');
  go(at(4, 1));
  await tick();
  assert.equal((await db.first('SELECT status FROM gatherings WHERE id = ?', [g.id])).status, 'undated');
});

test('with answers, 48 hours after the deadline Stoa sets the best time through Venn, and says so', async () => {
  const { org, db, tick, at: go, w } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts, answersCloseAt: at(2) })).body.gathering;
  w.answer('poll1', { [opts[0].start]: 1, [opts[1].start]: 2 });
  go(at(3));
  await tick();
  assert.equal((await db.first('SELECT status FROM gatherings WHERE id = ?', [g.id])).status, 'proposing', 'not before 48 hours');
  go(at(4, 1));
  await tick();
  const row = await db.first('SELECT status, starts_at, auto_set_at FROM gatherings WHERE id = ?', [g.id]);
  assert.equal(row.status, 'set');
  assert.equal(row.starts_at, opts[1].start, 'most yes wins over an earlier if-needed');
  assert.equal(row.auto_set_at, at(4, 1));
  const fin = w.calls.filter((x) => x.path.endsWith('/finalize'));
  assert.deepEqual(
    fin.map((x) => x.body.start),
    [opts[1].start],
    'Venn is told, once',
  );
  const set = w.mail.find((m) => /^Date set/.test(m.subject));
  assert.ok(set, 'the date-set email goes out');
  assert.match(set.text, /Set automatically from the poll\. The organizer can change it\./);
  assert.match(set.html, /Set automatically from the poll/);
  await tick();
  assert.equal(w.calls.filter((x) => x.path.endsWith('/finalize')).length, 1);
  // The page says so, and once the organizer changes the date it no longer does.
  const page = (await org('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(page.autoSetAt, at(4, 1));
  await org('PATCH', `/api/gatherings/${g.id}`, { startsAt: opts[0].start, endsAt: opts[0].end });
  assert.equal((await org('GET', `/api/gatherings/${g.id}`)).body.gathering.autoSetAt, null);
});

test('with answers but no time anyone said yes to, the poll ends without a date', async () => {
  const { org, db, tick, at: go, w } = await club();
  const g = (await org('POST', '/api/gatherings', { options: opts, answersCloseAt: at(2) })).body.gathering;
  w.answer('poll1', { [opts[0].start]: 1 });
  go(at(4, 1));
  await tick();
  assert.equal((await db.first('SELECT status FROM gatherings WHERE id = ?', [g.id])).status, 'undated');
  assert.equal(w.calls.filter((x) => x.path.endsWith('/finalize')).length, 0);
});

test('if Venn is down at the 48-hour mark, the pick is tried again on the next run', async () => {
  const picked = [];
  const sent = new Set();
  let fail = true;
  const rows = [
    {
      id: 'g1',
      status: 'proposing',
      options: JSON.stringify(opts),
      deadline: at(2),
      responses: 1,
      ranked: JSON.stringify([{ ...opts[1], yes: 1, ifNeeded: 0 }]),
    },
  ];
  const db = {
    all: async () => rows,
    first: async (sql) => (/SELECT status/.test(sql) ? { status: 'proposing' } : rows[0]),
    run: async (sql, [key]) => {
      if (/^INSERT INTO notifications_sent/.test(sql)) {
        if (sent.has(key)) throw new Error('UNIQUE constraint failed');
        sent.add(key);
      } else if (/^DELETE FROM notifications_sent/.test(sql)) sent.delete(key);
    },
  };
  const run = () =>
    runPollDeadlines(db, {
      now: at(4, 1),
      syncPoll: async () => {},
      pick: async (g, best) => {
        if (fail) throw new Error('Venn is down');
        picked.push(best.start);
      },
    });
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.ok(!(await run()).some((d) => d.step === 'auto-picked'));
  } finally {
    console.error = quiet;
  }
  fail = false;
  assert.ok((await run()).some((d) => d.step === 'auto-picked'));
  assert.deepEqual(picked, [opts[1].start]);
  assert.ok(!(await run()).some((d) => d.step === 'auto-picked'), 'once picked, never again');
});

test('on a club’s own address a poll gets its deadline too', async () => {
  const env = {};
  const { org, club: c } = await club({ env });
  // Point an own address at this club, as production's CLUB_SITES does for cltbb.com.
  env.CLUB_SITES = JSON.stringify({ 'club.test': { club: c.id } });
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: opts })).body.gathering;
  assert.equal(g.venn.answersCloseAt, at(5));
});
