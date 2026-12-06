// SPEC-SCHEDULING-VENN S5: polls by days and parts of the day (Venn's layout "parts": each option one morning,
// afternoon or evening in the club's zone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DAYS, gridDays, monthLabel, partHint, partOf, partOptions, pickedLine, usualStart } from '../public/day-parts.js';
import { runGatheringPolls } from '../src/gatherings.js';
import { DAY, HOUR } from '../src/poll-deadline.js';
import { setup, newClub } from './helpers.js';

const NY = 'America/New_York';

test('an evening is 6–10 PM club time, across a daylight-saving change too', () => {
  const [a, b] = partOptions(['2026-10-31', '2026-11-02'], 'evening', NY);
  assert.equal(a.start, Date.UTC(2026, 9, 31, 22)); // EDT, UTC-4
  assert.equal(b.start, Date.UTC(2026, 10, 2, 23)); // EST, UTC-5
  assert.equal(b.end - b.start, 4 * HOUR);
  assert.equal(partOf(a, NY), 'evening');
  assert.equal(partOf(partOptions(['2026-11-02'], 'morning', NY)[0], NY), 'morning');
  assert.equal(partOf({ start: a.start, end: a.end - HOUR }, NY), null);
  assert.equal(usualStart(b, 'evening', NY), '2026-11-02T19:00');
  assert.equal(usualStart(partOptions(['2026-11-02'], 'afternoon', NY)[0], 'afternoon', NY), '2026-11-02T14:00');
});

test('the grid starts on Monday, pages by two weeks, and names its months', () => {
  const days = gridDays('2026-11-19'); // a Thursday
  assert.equal(days.length, 14);
  assert.equal(days[0], '2026-11-16');
  assert.equal(monthLabel(days), 'November');
  const next = gridDays('2026-11-19', 1);
  assert.equal(next[0], '2026-11-30');
  assert.equal(monthLabel(next), 'November–December');
});

test('the words: hint per part, and the count up to the cap', () => {
  assert.equal(partHint('evening'), 'Members mark the evenings they’re free (6–10 PM, club time).');
  assert.equal(partHint('afternoon'), 'Members mark the afternoons they’re free (12–5 PM, club time).');
  assert.equal(partHint('morning'), 'Members mark the mornings they’re free (9 AM–12 PM, club time).');
  assert.equal(pickedLine(0), '0 days picked');
  assert.equal(pickedLine(1), '1 day picked');
  assert.equal(pickedLine(MAX_DAYS), '14 days picked, the most a poll can hold.');
});

const T0 = Date.UTC(2026, 10, 14, 17); // Sat Nov 14 2026, noon in New York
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
    calls.push({ path: url.pathname, body });
    if (!m[1]) {
      const id = `poll${++n}`;
      polls.set(id, { id, ...body, participants: [], finalStart: null });
      return reply({ id, adminToken: `admin${n}` });
    }
    if (m[2] === '/notifications') return reply({ webhookSecret: 'whsec_test' });
    if (m[2] === '/finalize') polls.get(m[1]).finalStart = body.start;
    return reply(polls.get(m[1]));
  };
  return { fetchImpl, calls, polls };
}
async function club() {
  let t = T0;
  const w = venn();
  const env = { VENN_URL: 'https://venn.test' };
  const { db, person } = setup({ env, now: () => t, fetchImpl: w.fetchImpl });
  const { org, club: c } = await newClub(person);
  await db.run("UPDATE clubs SET timezone = 'America/New_York'");
  return { db, org, club: c, w, env, at: (ms) => (t = ms) };
}
const evenings = partOptions(['2026-11-17', '2026-11-18', '2026-11-19'], 'evening', NY);

test('a parts poll goes to Venn as layout "parts"; the organizer sets 7:30 PM inside the evening and a sync keeps it', async () => {
  const { db, org, w } = await club();
  const res = await org('POST', '/api/gatherings', {
    title: 'November',
    options: evenings,
    layout: 'parts',
    durationMinutes: 150,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const made = w.calls.find((c) => c.path === '/api/events').body;
  assert.equal(made.layout, 'parts');
  assert.deepEqual(made.options, evenings);
  const g = res.body.gathering;
  assert.deepEqual({ ...g.venn, pollUrl: undefined, syncedAt: undefined }.layout, 'parts');
  assert.equal(g.venn.lengthMinutes, 150);

  // Forge: a time on another club day is refused, before Venn is told anything.
  const calls = w.calls.length;
  const nextDay = Date.UTC(2026, 10, 20, 0, 30); // Thu Nov 19, 7:30 PM: not the Wed evening picked
  const wrong = await org('POST', `/api/gatherings/${g.id}/finalize`, { start: evenings[1].start, at: nextDay });
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error, /on that day/);
  assert.equal(w.calls.length, calls, 'Venn is not finalized');

  const at = Date.UTC(2026, 10, 19, 0, 30); // Wed Nov 18, 7:30 PM in New York
  const set = await org('POST', `/api/gatherings/${g.id}/finalize`, { start: evenings[1].start, at });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.gathering.startsAt, at);
  assert.equal(set.body.gathering.endsAt, at + 150 * 60_000);
  assert.equal(w.calls.at(-2).body.start, evenings[1].start, 'Venn is told the evening, not 7:30');
  await org('POST', `/api/gatherings/${g.id}/sync`);
  assert.equal((await db.first('SELECT starts_at FROM gatherings WHERE id = ?', [g.id])).starts_at, at);
});

test('mixed parts, a day twice, or more than 14 days are refused', async () => {
  const { org } = await club();
  const mixed = [...partOptions(['2026-11-17'], 'evening', NY), ...partOptions(['2026-11-18'], 'morning', NY)];
  assert.equal((await org('POST', '/api/gatherings', { title: 'x', options: mixed, layout: 'parts' })).status, 400);
  const twice = [...partOptions(['2026-11-17'], 'evening', NY), ...partOptions(['2026-11-17'], 'morning', NY)];
  assert.equal((await org('POST', '/api/gatherings', { title: 'x', options: twice, layout: 'parts' })).status, 400);
  const days = Array.from({ length: 15 }, (_, i) => `2026-11-${String(16 + i).padStart(2, '0')}`);
  const many = partOptions(days, 'evening', NY);
  assert.equal((await org('POST', '/api/gatherings', { title: 'x', options: many, layout: 'parts' })).status, 400);
});

test('auto-pick on a parts poll sets the evening’s usual 7 PM for the gathering’s length', async () => {
  const { db, org, w, env, at } = await club();
  const g = (
    await org('POST', '/api/gatherings', { title: 'November', options: evenings, layout: 'parts', durationMinutes: 120 })
  ).body.gathering;
  w.polls.get('poll1').participants.push({ name: 'Guest', availability: { [evenings[2].start]: 2 } });
  await org('POST', `/api/gatherings/${g.id}/sync`);
  // Past the deadline and the 48 hours (or a day's notice before the first time still to come).
  const later = evenings[1].start - DAY + HOUR;
  at(later);
  await runGatheringPolls(db, { env, now: later, fetchImpl: w.fetchImpl });
  const row = await db.first('SELECT status, starts_at, ends_at, auto_set_at FROM gatherings WHERE id = ?', [g.id]);
  assert.equal(row.status, 'set');
  assert.equal(row.starts_at, Date.UTC(2026, 10, 20, 0)); // Thu Nov 19, 7 PM in New York
  assert.equal(row.ends_at - row.starts_at, 2 * HOUR);
  assert.ok(row.auto_set_at);
});

test('the Gatherings list counts answers as the page does: Stoa’s own record when Venn’s is behind', async () => {
  const { org } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'November', options: evenings, layout: 'parts' })).body.gathering;
  await org('POST', `/api/gatherings/${g.id}/answered`);
  const listed = (await org('GET', '/api/gatherings')).body.upcoming.find((x) => x.id === g.id);
  assert.equal(listed.venn.responses, 1);
  assert.equal((await org('GET', `/api/gatherings/${g.id}`)).body.gathering.pollAnswers.answered, 1);
});
