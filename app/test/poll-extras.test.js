// SPEC-SCHEDULING-VENN S6–S8: the organizer's own answer sent with the poll (hostAnswers), changing a poll's times
// until someone else answers (Venn's PUT), and "Plan the next one" linking its poll to the last one (seriesOf).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const T0 = Date.UTC(2026, 10, 14, 17); // Sat Nov 14 2026, noon in New York
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const opts = (n, first = Date.UTC(2026, 10, 18, 0)) =>
  Array.from({ length: n }, (_, i) => ({ start: first + i * DAY, end: first + i * DAY + 2 * HOUR }));

function venn() {
  const polls = new Map();
  const calls = [];
  let n = 0;
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const m = url.pathname.match(/^\/api\/events(?:\/(\w+))?(\/notifications|\/finalize)?$/);
    if (!m) return reply({ error: 'Not found' }, 404);
    const body = init.body ? JSON.parse(init.body) : null;
    const method = init.method || 'GET';
    calls.push({ method, path: url.pathname, body });
    if (!m[1]) {
      const id = `poll${++n}`;
      const participants = body.hostAnswers ? [{ availability: body.hostAvailability }] : [];
      polls.set(id, { id, ...body, participants, finalStart: null });
      return reply({ id, adminToken: `admin${n}` });
    }
    const p = polls.get(m[1]);
    if (m[2] === '/notifications') return reply({ webhookSecret: 'whsec_test' });
    if (method === 'PUT' && !m[2]) {
      // Venn: only while nobody but the organizer has answered.
      if (p.participants.length > (p.hostAnswers ? 1 : 0)) return reply({ error: 'Someone has answered' }, 409);
      Object.assign(p, body);
      return reply(p);
    }
    return reply(p);
  };
  return { fetchImpl, calls, polls };
}
async function club() {
  const w = venn();
  const { db, person } = setup({ env: { VENN_URL: 'https://venn.test' }, now: () => T0, fetchImpl: w.fetchImpl });
  const { org, club: c } = await newClub(person);
  await db.run("UPDATE clubs SET timezone = 'America/New_York'");
  return { db, org, club: c, w };
}

test('S6: the organizer’s own answer goes to Venn with the poll, and they count as answered', async () => {
  const { db, org, w } = await club();
  const options = opts(3);
  const hostAvailability = { [options[0].start]: 2, [options[2].start]: 1 };
  const res = await org('POST', '/api/gatherings', { title: 'November', options, hostAvailability });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const made = w.calls.find((c) => c.path === '/api/events').body;
  assert.equal(made.hostAnswers, true);
  assert.deepEqual(made.hostAvailability, { [options[0].start]: 2, [options[2].start]: 1 });
  const g = res.body.gathering;
  assert.equal(g.venn.responses, 1);
  const row = await db.first('SELECT how FROM poll_answers WHERE gathering_id = ?', [g.id]);
  assert.equal(row.how, 'host');

  // Marked nothing: no hostAnswers, so Venn doesn't record a yes to every time.
  const none = await org('POST', '/api/gatherings', { title: 'December', options, hostAvailability: {} });
  assert.equal(none.status, 201);
  assert.equal(w.calls.filter((c) => c.path === '/api/events').at(-1).body.hostAnswers, undefined);
  // A start that isn't one of the times, or another value, is refused.
  for (const bad of [{ [options[0].start + 1]: 2 }, { [options[0].start]: 3 }, [2]]) {
    const r = await org('POST', '/api/gatherings', { title: 'x', options, hostAvailability: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});

test('S7: the times change through Venn until someone else answers, then Stoa says why not', async () => {
  const { db, org, w } = await club();
  const options = opts(3);
  const res = await org('POST', '/api/gatherings', {
    title: 'November',
    options,
    hostAvailability: { [options[0].start]: 2 },
  });
  const g = res.body.gathering;
  const got = await org('GET', `/api/gatherings/${g.id}`);
  assert.equal(got.body.gathering.venn.canChangeTimes, true);
  assert.deepEqual(got.body.gathering.venn.options, options);

  const next = [options[0], ...opts(2, Date.UTC(2026, 10, 25, 0))];
  const ok = await org('PATCH', `/api/gatherings/${g.id}`, { title: 'November', options: next });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const put = w.calls.find((c) => c.method === 'PUT' && c.path === `/api/events/poll1`);
  assert.deepEqual(put.body.options, next);
  assert.equal(put.body.mode, 'options');
  const stored = await db.first('SELECT options FROM venn_polls WHERE gathering_id = ?', [g.id]);
  assert.deepEqual(JSON.parse(stored.options), next);

  // Someone answers: Venn says 409, Stoa keeps its times and says so.
  w.polls.get('poll1').participants.push({ availability: { [next[1].start]: 2 } });
  await org('POST', `/api/gatherings/${g.id}/sync`);
  const after = await org('GET', `/api/gatherings/${g.id}`);
  assert.equal(after.body.gathering.venn.canChangeTimes, undefined);
  const no = await org('PATCH', `/api/gatherings/${g.id}`, { options: opts(1, Date.UTC(2026, 11, 2, 0)) });
  assert.equal(no.status, 409);
  assert.equal(no.body.error, 'People have answered, so the times can’t change. Cancel and plan again if you need to.');
  assert.deepEqual(JSON.parse((await db.first('SELECT options FROM venn_polls WHERE gathering_id = ?', [g.id])).options), next);
});

test('S8: Plan the next one links its poll to the last one, and only a poll of the same club', async () => {
  const { org, w } = await club();
  const first = await org('POST', '/api/gatherings', { title: 'November', options: opts(2) });
  const res = await org('POST', '/api/gatherings', {
    title: 'December',
    options: opts(2, Date.UTC(2026, 11, 16, 0)),
    nextOf: first.body.gathering.id,
  });
  assert.equal(res.status, 201);
  assert.equal(w.calls.filter((c) => c.path === '/api/events').at(-1).body.seriesOf, 'poll1');
  await org('POST', '/api/gatherings', { title: 'January', options: opts(2, Date.UTC(2027, 0, 13, 0)), nextOf: 'nope' });
  assert.equal(w.calls.filter((c) => c.path === '/api/events').at(-1).body.seriesOf, undefined);
});
