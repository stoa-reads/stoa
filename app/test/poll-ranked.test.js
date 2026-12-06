// SPEC-SCHEDULING-VENN S4: every proposed time ranked on the gathering's page, and the organizer sets any of them there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAY, HOUR } from '../src/poll-deadline.js';
import { everyTime } from '../src/gatherings.js';
import { countLine, shownAtFirst } from '../public/poll-close.js';
import { setup, newClub } from './helpers.js';

const T0 = Date.UTC(2027, 2, 1, 15, 0); // Monday, March 1 2027, 10 AM in New York
const at = (d, h = 0) => T0 + d * DAY + h * HOUR;
const seven = Array.from({ length: 7 }, (_, i) => ({ start: at(9 + i), end: at(9 + i, 2) }));

function venn() {
  const polls = new Map();
  let n = 0;
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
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
  return { fetchImpl, answer: (id, name, availability) => polls.get(id).participants.push({ name, availability }) };
}

async function club(env = {}) {
  const w = venn();
  Object.assign(env, { VENN_URL: 'https://venn.test' });
  const { db, person } = setup({ env, now: () => T0, fetchImpl: w.fetchImpl });
  const { org, club: c } = await newClub(person);
  const p = person();
  await p('POST', '/api/join', { code: c.inviteCode, name: 'Ana Lopez', email: 'ana@example.com' });
  return { db, org, member: p, club: c, w, env };
}

test('a time’s answers read naturally, and long lists start with the top five', () => {
  assert.equal(countLine({ yes: 3, ifNeeded: 1 }), '3 can, 1 if needed');
  assert.equal(countLine({ yes: 3, ifNeeded: 0 }), '3 can');
  assert.equal(countLine({ yes: 0, ifNeeded: 2 }), '2 if needed');
  assert.equal(countLine({ yes: 0, ifNeeded: 0 }), 'No one yet');
  assert.equal(shownAtFirst(6), 6);
  assert.equal(shownAtFirst(7), 5);
  assert.equal(shownAtFirst(40), 5);
});

test('everyTime ranks by the answers, then lists unpicked times earliest first, and drops times that have started', () => {
  const g = {
    poll_options: JSON.stringify(seven),
    ranked: JSON.stringify([
      { ...seven[4], yes: 3, ifNeeded: 0 },
      { ...seven[1], yes: 1, ifNeeded: 2 },
      { ...seven[0], yes: 1, ifNeeded: 0 },
    ]),
  };
  const list = everyTime(g, T0);
  assert.deepEqual(
    list.map((o) => o.start),
    [seven[4], seven[1], seven[0], seven[2], seven[3], seven[5], seven[6]].map((o) => o.start),
  );
  assert.deepEqual(
    list.slice(3).map((o) => o.yes + o.ifNeeded),
    [0, 0, 0, 0],
  );
  assert.equal(
    everyTime(g, seven[0].start).some((o) => o.start === seven[0].start),
    false,
    'started',
  );
});

test('everyone sees every time ranked; the organizer sets one that isn’t the best without leaving Stoa', async () => {
  const { db, org, member, w } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: seven })).body.gathering;
  // Six times have answers, so the stored ranking keeps more than the old top five.
  const marks = {
    [seven[0].start]: 2,
    [seven[1].start]: 2,
    [seven[2].start]: 1,
    [seven[3].start]: 2,
    [seven[4].start]: 1,
    [seven[5].start]: 2,
  };
  w.answer('poll1', 'Ana Lopez', marks);
  w.answer('poll1', 'Guest', { [seven[3].start]: 2 });
  await org('POST', `/api/gatherings/${g.id}/sync`);
  const stored = JSON.parse((await db.first('SELECT ranked FROM venn_polls')).ranked);
  assert.equal(stored.length, 6);

  const page = (await member('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(page.pollRanked.length, 7);
  // The count reads the same as the rows: Venn's 2 answers, though Stoa matched only Ana by name.
  assert.equal(page.pollAnswers.answered, 2);
  assert.equal(page.pollRanked[0].start, seven[3].start);
  assert.deepEqual({ yes: page.pollRanked[0].yes, ifNeeded: page.pollRanked[0].ifNeeded }, { yes: 2, ifNeeded: 0 });
  assert.equal(page.pollRanked[6].start, seven[6].start, 'nobody picked it, so it is last');
  assert.equal(page.venn.organizerUrl, undefined, 'members get no organizer link');

  const pick = seven[5].start;
  const res = await org('POST', `/api/gatherings/${g.id}/finalize`, { start: pick });
  assert.equal(res.status, 200);
  assert.equal(res.body.gathering.status, 'set');
  assert.equal(res.body.gathering.startsAt, pick);
  assert.equal(res.body.gathering.pollRanked, undefined, 'the list goes once the date is set');
});

test('a club’s own address gets the ranked list too', async () => {
  const env = {};
  const { org, club: c } = await club(env);
  env.CLUB_SITES = JSON.stringify({ 'club.test': { club: c.id } });
  const g = (await org('POST', '/api/gatherings', { title: 'March', options: seven })).body.gathering;
  assert.notEqual((await org('GET', `/api/gatherings/${g.id}`)).body.gathering.pollRanked, undefined);
});

test('the page sets a date in place, with no confirm(), and keeps the organizer link in Manage', () => {
  const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  // The ranked list's own code asks no confirm(); the old one stays only for a club's own address (held).
  const ranked = src.slice(src.indexOf('const rankedTimes'), src.indexOf('let summary = progress'));
  assert.ok(ranked.length > 1000);
  assert.doesNotMatch(ranked, /confirm\(/);
  // A failed finalize must still say why: the handler keeps its button before the await (Vera, #486).
  const go = ranked.slice(ranked.indexOf("class: 'ranked-go'"), ranked.indexOf("'Set the date'"));
  assert.match(go, /const button = e\.currentTarget;[\s\S]*await api/);
  assert.doesNotMatch(go.slice(go.indexOf('await api')), /e\.currentTarget/);
  assert.match(src, /organizer && best && !g\.pollRanked/);
  assert.match(src, /This tells everyone\./);
  assert.match(src, /'Open the poll on Venn'/);
});
