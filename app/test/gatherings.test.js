import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestOption, icsCalendar } from '../src/gatherings.js';
import { signVennPayload } from '../src/venn.js';
import { setup, newClub } from './helpers.js';

const T0 = 1_800_000_000_000; // the tests' "now"
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const options = [
  { start: T0 + 7 * DAY, end: T0 + 7 * DAY + 2 * HOUR },
  { start: T0 + 8 * DAY, end: T0 + 8 * DAY + 2 * HOUR },
];

// A small stand-in for Venn's API: just enough of POST/GET/PUT/DELETE /api/events, and brand
// templates. Like venn.day (sign-in set up), it makes templates only for an app key.
function fakeVenn({ appKey = 'stoa-key' } = {}) {
  const polls = new Map();
  const brands = new Map();
  const calls = [];
  let n = 0;
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({
      method: init.method,
      path: url.pathname,
      body,
      admin: init.headers?.['x-admin-token'],
      auth: init.headers?.authorization,
    });
    const b = url.pathname.match(/^\/api\/brands(?:\/(\w+))?(\/logo)?$/);
    if (b) {
      if (!b[1] && init.method === 'POST') {
        if (init.headers?.authorization !== `Bearer ${appKey}`) return reply({ error: 'Sign in to save your template' }, 401);
        const id = `brand${++n}`;
        brands.set(id, { ...body, adminToken: `badmin${n}` });
        return reply({ id, adminToken: `badmin${n}` }, 201);
      }
      const brand = brands.get(b[1]);
      if (!brand) return reply({ error: 'This brand template does not exist or was deleted' }, 404);
      if (init.headers?.['x-admin-token'] !== brand.adminToken) return reply({ error: 'no' }, 403);
      if (b[2]) return reply({ logo: body ? `/api/brands/${b[1]}/logo?v=1` : null });
      if (init.method === 'PUT') brands.set(b[1], { ...body, adminToken: brand.adminToken });
      return reply({ id: b[1], ...body });
    }
    const m = url.pathname.match(/^\/api\/events(?:\/(\w+))?(\/notifications|\/finalize)?$/);
    if (!m) return reply({ error: 'Not found' }, 404);
    if (!m[1] && init.method === 'POST') {
      if (body.brand && !brands.has(body.brand))
        return reply({ error: 'This brand template does not exist or was deleted' }, 400);
      const id = `poll${++n}`;
      polls.set(id, { id, ...body, participants: [], finalStart: null, adminToken: `admin${n}` });
      return reply({ id, adminToken: `admin${n}` });
    }
    const poll = polls.get(m[1]);
    if (!poll) return reply({ error: 'This poll does not exist or was deleted' }, 404);
    const admin = init.headers?.['x-admin-token'] === poll.adminToken;
    if (m[2] === '/notifications')
      return admin ? reply({ webhookUrl: body.webhookUrl, webhookSecret: 'whsec_test' }) : reply({ error: 'no' }, 403);
    if (m[2] === '/finalize') {
      if (!admin) return reply({ error: 'no' }, 403);
      if (body.start !== null && !poll.options.some((o) => o.start === body.start))
        return reply({ error: 'Pick one of the proposed times' }, 400);
      poll.finalStart = body.start;
      return reply({ ok: true, finalStart: body.start });
    }
    if (init.method === 'DELETE') {
      polls.delete(poll.id);
      return reply({ ok: true });
    }
    const { adminToken: _a, ...pub } = poll;
    return reply(pub);
  };
  return {
    fetchImpl,
    polls,
    brands,
    calls,
    answer: (id, name, availability) => polls.get(id).participants.push({ name, availability }),
  };
}

async function club({ venn = fakeVenn(), now = () => T0, env = {} } = {}) {
  const { person, db } = setup({ fetchImpl: venn.fetchImpl, now, env: { VENN_URL: 'https://venn.test', ...env } });
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;
  return { venn, person, org, ana, anaId, club, db };
}

test('bestOption prefers most yes, then most if-needed, then the earliest', () => {
  const [a, b] = options;
  assert.equal(bestOption(options, []), null);
  const people = [
    { availability: { [a.start]: 1, [b.start]: 2 } },
    { availability: { [a.start]: 2, [b.start]: 2 } },
    { availability: { [a.start]: 2 } },
  ];
  assert.deepEqual(bestOption(options, people), { ...a, yes: 2, ifNeeded: 1 });
  assert.deepEqual(bestOption(options, people.slice(0, 2)), { ...b, yes: 2, ifNeeded: 0 });
});

test('proposing times creates a Venn poll and keeps its admin token on the server', async () => {
  const { venn, org, ana } = await club();
  const book = (await org('POST', '/api/books', { title: 'Sapiens' })).body.book;
  const res = await org('POST', '/api/gatherings', { bookId: book.id, place: 'The Porch Café', options });
  assert.equal(res.status, 201);
  const g = res.body.gathering;
  assert.equal(g.title, 'Sapiens');
  assert.equal(g.status, 'proposing');
  assert.equal(g.venn.pollUrl, 'https://venn.test/e/poll1');
  assert.equal(g.venn.organizerUrl, 'https://venn.test/e/poll1#admin=admin1');
  assert.equal(g.venn.webhook, true);

  const created = venn.calls.find((c) => c.method === 'POST' && c.path === '/api/events');
  assert.deepEqual(created.body.options, options);
  assert.equal(created.body.mode, 'options');
  assert.equal(created.body.timezone, 'America/New_York');
  assert.equal(created.body.title, 'Porch Readers: Sapiens');
  assert.equal(created.body.location, 'The Porch Café');
  const hook = venn.calls.find((c) => c.path.endsWith('/notifications'));
  assert.equal(hook.body.webhookUrl, `https://stoa.test/api/venn/webhook/${g.id}`);

  const asAna = (await ana('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(asAna.venn.organizerUrl, undefined, 'members never see the organizer link');
  assert.equal(JSON.stringify(asAna).includes('admin1'), false);
  assert.equal((await ana('POST', '/api/gatherings', { options })).status, 403);
});

test('with an app key, the poll is made from the club’s template and shown on the gathering’s page', async () => {
  const { venn, org, ana } = await club({ env: { VENN_APP_KEY: 'stoa-key' } });
  const g = (await org('POST', '/api/gatherings', { title: 'Winter gathering', options })).body.gathering;
  // One template for the club: its look in light and dark, no Venn, and this site may frame it.
  const made = venn.calls.find((c) => c.method === 'POST' && c.path === '/api/brands');
  assert.equal(made.auth, 'Bearer stoa-key');
  assert.equal(made.body.name, 'Porch Readers');
  assert.equal(made.body.accent, '#24429b');
  assert.equal(made.body.darkBg, '#0d111a');
  assert.equal(made.body.font, 'serif');
  assert.equal(made.body.bodyFont, 'sans');
  assert.equal(made.body.buttons, 'corners');
  assert.equal(made.body.hideVenn, true);
  assert.deepEqual(made.body.embedSites, ['https://stoa.test']);
  const poll = venn.calls.find((c) => c.method === 'POST' && c.path === '/api/events');
  assert.equal(poll.body.brand, 'brand1');
  assert.equal(poll.body.title, 'Winter gathering', 'the template carries the club’s name');
  assert.equal(g.venn.embedUrl, 'https://venn.test/embed/poll2#name=Rowan&head=off&share=off');
  // Each member sees it with their own name; the token never leaves the server.
  const asAna = (await ana('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(asAna.venn.embedUrl, 'https://venn.test/embed/poll2#name=Ana&head=off&share=off');
  assert.equal(JSON.stringify(asAna).includes('badmin'), false);
  // A second gathering uses the same template, and nothing is sent when nothing changed.
  const before = venn.calls.length;
  await org('POST', '/api/gatherings', { options });
  assert.equal(venn.calls.filter((c) => c.path.startsWith('/api/brands')).length, 1);
  assert.equal(venn.calls.length - before, 2, 'just the poll and its webhook');
});

test('a club’s new look reaches its template the next time a poll is shown', async () => {
  const { venn, org } = await club({ env: { VENN_APP_KEY: 'stoa-key' } });
  const g = (await org('POST', '/api/gatherings', { options })).body.gathering;
  const overrides = { colors: { light: { primary: '#6E2A1C' } }, type: { display: 'Marcellus' }, shape: { radius: 4 } };
  assert.equal((await org('PUT', '/api/brand', { overrides })).status, 200);
  const seen = (await org('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.ok(seen.venn.embedUrl);
  const put = venn.calls.find((c) => c.method === 'PUT' && c.path === '/api/brands/brand1');
  assert.equal(put.admin, 'badmin1');
  assert.equal(put.body.accent, '#6e2a1c');
  assert.equal(put.body.font, 'elegant');
  assert.equal(put.body.corners, 'square');
  assert.equal(venn.brands.get('brand1').accent, '#6e2a1c');
});

test('without an app key, polls are made in Venn’s look and answered on Venn', async () => {
  const { venn, org } = await club();
  const g = (await org('POST', '/api/gatherings', { options })).body.gathering;
  assert.equal(venn.brands.size, 0);
  assert.equal(g.venn.embedUrl, undefined);
  assert.equal(g.venn.pollUrl, 'https://venn.test/e/poll1');
  const poll = venn.calls.find((c) => c.method === 'POST' && c.path === '/api/events');
  assert.equal(poll.body.brand, undefined);
  assert.equal(poll.body.title, 'Porch Readers: Our next gathering');
});

test('a template deleted on Venn is made again, and the poll still gets made', async () => {
  const { venn, org } = await club({ env: { VENN_APP_KEY: 'stoa-key' } });
  await org('POST', '/api/gatherings', { options });
  venn.brands.clear();
  const g = (await org('POST', '/api/gatherings', { options })).body.gathering;
  assert.equal(g.status, 'proposing');
  assert.equal(g.venn.embedUrl, undefined, 'made in Venn’s look this once');
  // Forgotten, so the next poll gets a new template.
  const next = (await org('POST', '/api/gatherings', { options })).body.gathering;
  assert.ok(next.venn.embedUrl);
  assert.equal(venn.brands.size, 1);
});

test('proposed times are checked before Venn is called', async () => {
  const { venn, org } = await club();
  assert.equal((await org('POST', '/api/gatherings', { options: [] })).status, 400);
  assert.equal((await org('POST', '/api/gatherings', { options: [{ start: T0 - HOUR, end: T0 }] })).status, 400);
  assert.equal((await org('POST', '/api/gatherings', { options: [{ start: T0 + 1234, end: T0 + HOUR }] })).status, 400);
  assert.equal(venn.calls.length, 0);
});

test('a Venn failure is a 502 and leaves nothing behind', async () => {
  const { org } = await club({ venn: { fetchImpl: async () => new Response('{"error":"down"}', { status: 500 }) } });
  const res = await org('POST', '/api/gatherings', { options });
  assert.equal(res.status, 502);
  assert.match(res.body.error, /Venn/);
  // F2: the error names the way out the form already has.
  assert.match(res.body.error, /I already know the date/);
  assert.equal((await org('GET', '/api/gatherings')).body.upcoming.length, 0);
});

test('when Venn cannot be reached at all, the error also offers setting the date yourself', async () => {
  const { org } = await club({
    venn: {
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    },
  });
  const res = await org('POST', '/api/gatherings', { options });
  assert.equal(res.status, 502);
  assert.match(res.body.error, /isn't answering[\s\S]*I already know the date/);
});

test('a timeout or other odd error while making the template still ends in the way-out message, not a 500', async () => {
  const { org } = await club({
    venn: {
      fetchImpl: async () => {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      },
    },
  });
  const res = await org('POST', '/api/gatherings', { options });
  assert.equal(res.status, 502);
  assert.match(res.body.error, /isn't answering[\s\S]*I already know the date/);
});

test("if only the template call fails oddly, the poll is made in Venn's own look and its page still loads", async () => {
  const venn = fakeVenn();
  let brandsBroken = true;
  const real = venn.fetchImpl;
  venn.fetchImpl = async (input, init) => {
    if (brandsBroken && new URL(typeof input === 'string' ? input : input.url).pathname.startsWith('/api/brands'))
      throw new Error('socket hang up');
    return real(input, init);
  };
  const { org } = await club({ venn });
  const res = await org('POST', '/api/gatherings', { options });
  assert.equal(res.status, 201);
  const made = venn.calls.find((c) => c.method === 'POST' && c.path === '/api/events');
  assert.equal(made.body.brand, undefined, "no template, so Venn's own look");
  assert.equal((await org('GET', `/api/gatherings/${res.body.gathering.id}`)).status, 200);

  // A gathering made with a template still loads when the template check fails oddly later.
  brandsBroken = false;
  venn.brands.clear();
  const branded = (await org('POST', '/api/gatherings', { options })).body.gathering;
  brandsBroken = true;
  assert.equal((await org('GET', `/api/gatherings/${branded.id}`)).status, 200);
});

test('Stoa follows the poll: best time so far, then the date Venn picked', async () => {
  let t = T0;
  const { venn, org, ana } = await club({ now: () => t });
  const book = (await org('POST', '/api/books', { title: 'Sapiens' })).body.book;
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, options })).body.gathering;
  venn.answer('poll1', 'Ana', { [options[0].start]: 1, [options[1].start]: 2 });
  venn.answer('poll1', 'Ben', { [options[1].start]: 2 });

  // Within a minute of the last sync, the page shows what Stoa already knows...
  assert.equal((await ana('GET', `/api/gatherings/${g.id}`)).body.gathering.venn.responses, 0);
  // ...then fetches the poll again.
  t += 61_000;
  const synced = (await ana('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(synced.venn.responses, 2);
  assert.deepEqual(synced.venn.bestTime, { ...options[1], yes: 2, ifNeeded: 0 });

  // The organizer picks the date in Venn itself; the next look picks it up.
  venn.polls.get('poll1').finalStart = options[1].start;
  t += 61_000;
  const set = (await ana('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(set.status, 'set');
  assert.equal(set.startsAt, options[1].start);
  assert.equal(set.endsAt, options[1].end);
  assert.equal((await ana('GET', `/api/books/${book.id}`)).body.book.status, 'up_next');
});

test('the organizer picks the date in Stoa, which tells Venn', async () => {
  const { venn, org, ana } = await club();
  const g = (await org('POST', '/api/gatherings', { options })).body.gathering;
  assert.equal((await ana('POST', `/api/gatherings/${g.id}/finalize`, { start: options[0].start })).status, 403);
  assert.equal((await org('POST', `/api/gatherings/${g.id}/finalize`, { start: options[0].start + 1 })).status, 400);
  const res = await org('POST', `/api/gatherings/${g.id}/finalize`, { start: options[0].start });
  assert.equal(res.status, 200);
  assert.equal(res.body.gathering.status, 'set');
  assert.equal(res.body.gathering.startsAt, options[0].start);
  assert.equal(venn.polls.get('poll1').finalStart, options[0].start);
  assert.equal(venn.calls.find((c) => c.path.endsWith('/finalize')).admin, 'admin1');
});

test('signed Venn webhooks update the gathering; unsigned ones are refused', async () => {
  const { venn, org, ana } = await club();
  const g = (await org('POST', '/api/gatherings', { options })).body.gathering;
  venn.answer('poll1', 'Ana', { [options[0].start]: 2 });
  const body = JSON.stringify({ event: 'response.created', poll: { id: 'poll1' }, response: { name: 'Ana' } });
  const ts = String(T0 / 1000);
  const send = (headers) => ana.raw('POST', `/api/venn/webhook/${g.id}`, body, headers);

  assert.equal((await send({})).status, 401);
  assert.equal((await send({ 'x-venn-timestamp': ts, 'x-venn-signature': 'sha256=00' })).status, 401);
  const good = await send({ 'x-venn-timestamp': ts, 'x-venn-signature': await signVennPayload('whsec_test', ts, body) });
  assert.equal(good.status, 200);
  const after = (await org('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(after.venn.responses, 1);
  assert.equal(after.venn.bestTime.start, options[0].start);
});

test('a fixed date skips Venn, and RSVPs open once a date is set', async () => {
  const { venn, org, ana } = await club();
  const proposing = (await org('POST', '/api/gatherings', { options })).body.gathering;
  assert.equal((await ana('PUT', `/api/gatherings/${proposing.id}/rsvp`, { answer: 'going' })).status, 409);

  const g = (await org('POST', '/api/gatherings', { title: 'Winter gathering', startsAt: T0 + 10 * DAY, durationMinutes: 90 }))
    .body.gathering;
  assert.equal(g.status, 'set');
  assert.equal(g.endsAt - g.startsAt, 90 * 60_000);
  assert.equal(g.venn, undefined);
  assert.equal(
    venn.calls.filter((c) => c.method === 'POST' && c.path === '/api/events').length,
    1,
    'only the first one used Venn',
  );

  assert.equal((await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'sure' })).status, 400);
  await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'maybe' });
  const res = await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'going' });
  assert.equal(res.body.gathering.myRsvp, 'going');
  assert.deepEqual(
    res.body.gathering.rsvps.map((r) => [r.member.name, r.answer]),
    [['Ana', 'going']],
  );
  const list = (await org('GET', '/api/gatherings')).body;
  assert.equal(list.upcoming.find((x) => x.id === g.id).going, 1);
  // The list carries each person's own answer, so the porch card can show it (S-M01).
  assert.equal(list.upcoming.find((x) => x.id === g.id).myRsvp, null, "the organizer hasn't answered");
  const mine = (await ana('GET', '/api/gatherings')).body;
  assert.equal(mine.upcoming.find((x) => x.id === g.id).myRsvp, 'going');
});

test('gatherings that have passed are held, and their book joins the Painted Wall', async () => {
  let t = T0;
  const { org } = await club({ now: () => t });
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, startsAt: T0 + DAY })).body.gathering;
  assert.equal((await org('GET', `/api/books/${book.id}`)).body.book.status, 'up_next');
  t += 2 * DAY;
  const list = (await org('GET', '/api/gatherings')).body;
  assert.equal(list.upcoming.length, 0);
  assert.equal(list.past[0].id, g.id);
  assert.equal(list.past[0].status, 'held');
  assert.equal((await org('GET', `/api/books/${book.id}`)).body.book.status, 'read');
});

test('the RSVP list stays on a past gathering, with who never replied and who came', async () => {
  let t = T0;
  const { org, ana, anaId, club: c, person } = await club({ now: () => t });
  const g = (await org('POST', '/api/gatherings', { title: 'Winter gathering', startsAt: T0 + DAY })).body.gathering;
  await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'maybe' });
  const upcoming = (await ana('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.deepEqual(
    upcoming.noReply.map((m) => m.name),
    ['Rowan'],
    'invited members who have not answered',
  );
  assert.equal((await ana('PUT', `/api/gatherings/${g.id}/attendance`, { memberIds: [] })).status, 403);
  assert.equal((await org('PUT', `/api/gatherings/${g.id}/attendance`, { memberIds: [anaId] })).status, 409);

  t += 2 * DAY;
  // Someone who joins after the gathering wasn't invited to it.
  await person()('POST', '/api/join', { code: c.inviteCode, name: 'Bo' });
  const held = (await ana('GET', `/api/gatherings/${g.id}`)).body.gathering;
  assert.equal(held.status, 'held');
  assert.deepEqual(
    held.rsvps.map((r) => [r.member.name, r.answer]),
    [['Ana', 'maybe']],
  );
  assert.deepEqual(
    held.noReply.map((m) => m.name),
    ['Rowan'],
  );
  assert.deepEqual(held.attended, []);
  assert.equal(held.headcount, null);

  const bad = await org('PUT', `/api/gatherings/${g.id}/attendance`, { memberIds: [anaId], headcount: 0 });
  assert.equal(bad.status, 400);
  assert.equal((await org('PUT', `/api/gatherings/${g.id}/attendance`, { memberIds: ['nope'] })).status, 400);
  const saved = (await org('PUT', `/api/gatherings/${g.id}/attendance`, { memberIds: [anaId, anaId], headcount: 9 })).body
    .gathering;
  assert.deepEqual(
    saved.attended.map((m) => m.name),
    ['Ana'],
  );
  assert.equal(saved.headcount, 9);
  assert.equal((await ana('GET', '/api/gatherings')).body.past[0].came, 9);

  // Only a count, as for meetings from before the club was on Stoa.
  await org('PUT', `/api/gatherings/${g.id}/attendance`, { memberIds: [], headcount: 7 });
  assert.equal((await ana('GET', '/api/gatherings')).body.past[0].came, 7);
  const exported = (await org('GET', '/api/club/export')).body;
  assert.equal(exported.gatherings[0].headcount, 7);
});

test('calendar files: one gathering, and a feed anyone with the secret link can subscribe to', async () => {
  const { org, ana } = await club();
  const g = (
    await org('POST', '/api/gatherings', { title: 'Spring, at last; finally', place: 'Ana’s porch', startsAt: T0 + DAY })
  ).body.gathering;
  const ics = await ana('GET', `/api/gatherings/${g.id}/event.ics`);
  assert.equal(ics.status, 200);
  assert.match(ics.text, /BEGIN:VEVENT/);
  assert.match(ics.text, /SUMMARY:Porch Readers: Spring\\, at last\\; finally/);
  assert.match(ics.text, /LOCATION:Ana’s porch/);
  assert.match(ics.text, new RegExp(`DTSTART:${new Date(T0 + DAY).toISOString().slice(0, 10).replace(/-/g, '')}T`));

  const { calendarUrl } = (await ana('GET', '/api/gatherings')).body;
  assert.match(calendarUrl, /^https:\/\/stoa\.test\/api\/calendar\/[A-Za-z0-9]{24}\.ics$/);
  const feedPath = new URL(calendarUrl).pathname;
  const feed = await org('GET', feedPath);
  assert.match(feed.text, /X-WR-CALNAME:Porch Readers/);
  assert.equal((await ana('GET', '/api/gatherings')).body.calendarUrl, calendarUrl, 'the same link each time');
  assert.notEqual((await org('GET', '/api/gatherings')).body.calendarUrl, calendarUrl, 'one link per member');
  assert.equal((await org('GET', '/api/calendar/nottherighttokenatall.ics')).status, 404);
});

test('a member who leaves or is removed stops seeing the club’s dates and places in their calendar', async () => {
  const { org, ana, anaId, db } = await club();
  await org('POST', '/api/gatherings', { title: 'Spring', place: 'Ana’s porch', startsAt: T0 + DAY });
  const anaFeed = new URL((await ana('GET', '/api/gatherings')).body.calendarUrl).pathname;
  const orgFeed = new URL((await org('GET', '/api/gatherings')).body.calendarUrl).pathname;
  // An older link the whole club shared, from before each member had their own.
  await db.run('INSERT INTO calendar_feeds (token, club_id) VALUES (?, ?)', [
    'oldclubwidelinkoldclubwi',
    (await db.first('SELECT club_id FROM members WHERE id = ?', [anaId])).club_id,
  ]);
  assert.equal((await ana('GET', anaFeed)).status, 200);
  assert.equal((await ana('GET', '/api/calendar/oldclubwidelinkoldclubwi.ics')).status, 200);

  assert.equal((await org('DELETE', `/api/members/${anaId}`)).status, 200);
  const after = await org('GET', anaFeed);
  assert.equal(after.status, 404);
  assert.doesNotMatch(after.text, /Ana’s porch/);
  // The shared link is retired, not broken: a valid calendar with one notice and nothing else.
  const old = await org('GET', '/api/calendar/oldclubwidelinkoldclubwi.ics');
  assert.equal(old.status, 200);
  assert.match(old.text, /SUMMARY:Porch Readers: your calendar link changed/);
  assert.equal(old.text.match(/BEGIN:VEVENT/g).length, 1);
  assert.doesNotMatch(old.text, /Ana’s porch|Spring|LOCATION:/);
  assert.match(old.text, /Open Gatherings on https:\/\/stoa\.test/);
  assert.match(old.text, /URL:https:\/\/stoa\.test\/gatherings/);
  // An all-day notice for three days, not a three-day timed block.
  assert.match(old.text, /DTSTART;VALUE=DATE:\d{8}\r\nDTEND;VALUE=DATE:\d{8}/);
  assert.match((await org('GET', orgFeed)).text, /LOCATION:Ana’s porch/, 'everyone else’s own link keeps working');
});

test('icsCalendar escapes text and folds long lines', () => {
  const out = icsCalendar(
    'Club',
    [{ id: 'x', starts_at: T0, ends_at: T0 + HOUR, summary: 'a'.repeat(200), notes: 'line one\nline two' }],
    T0,
  );
  assert.ok(out.split('\r\n').every((l) => l.length <= 75));
  assert.match(out, /line one\\nline two/);
});

test('organizers edit and cancel gatherings; cancelling deletes the Venn poll', async () => {
  const { venn, org, ana, anaId } = await club();
  const g = (await org('POST', '/api/gatherings', { options })).body.gathering;
  assert.equal((await ana('PATCH', `/api/gatherings/${g.id}`, { place: 'x' })).status, 403);
  const edited = await org('PATCH', `/api/gatherings/${g.id}`, {
    place: 'Library, room 2',
    hostMemberId: anaId,
    questions: ['What surprised you?', ' ', 'Would you recommend it?'],
    videoUrl: 'https://meet.example.com/abc',
  });
  assert.equal(edited.body.gathering.host.name, 'Ana');
  assert.deepEqual(edited.body.gathering.questions, ['What surprised you?', 'Would you recommend it?']);
  assert.equal((await org('PATCH', `/api/gatherings/${g.id}`, { videoUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal((await org('DELETE', `/api/gatherings/${g.id}`)).status, 200);
  assert.equal(venn.polls.size, 0);
  assert.equal((await org('GET', `/api/gatherings/${g.id}`)).status, 404);
});

test('organizers move a date, write a recap, and cancel without losing the gathering', async () => {
  const { org, ana } = await club();
  const g = (await org('POST', '/api/gatherings', { title: 'Winter gathering', startsAt: T0 + 10 * DAY, durationMinutes: 90 }))
    .body.gathering;
  await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'going' });

  const moved = (await org('PATCH', `/api/gatherings/${g.id}`, { startsAt: T0 + 12 * DAY })).body.gathering;
  assert.equal(moved.startsAt, T0 + 12 * DAY);
  assert.equal(moved.endsAt - moved.startsAt, 90 * 60_000, 'keeps its length');
  assert.equal((await org('PATCH', `/api/gatherings/${g.id}`, { startsAt: T0 + 12 * DAY, endsAt: T0 + 11 * DAY })).status, 400);
  assert.equal((await ana('PATCH', `/api/gatherings/${g.id}`, { recap: 'x' })).status, 403);
  const recap = (await org('PATCH', `/api/gatherings/${g.id}`, { recap: 'We argued about the ending.' })).body.gathering;
  assert.equal(recap.recap, 'We argued about the ending.');

  assert.equal((await ana('POST', `/api/gatherings/${g.id}/cancel`)).status, 403);
  const cancelled = (await org('POST', `/api/gatherings/${g.id}/cancel`)).body.gathering;
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.rsvps.length, 1, 'RSVPs and the thread stay');
  assert.equal((await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'maybe' })).status, 409);
  assert.equal((await org('PATCH', `/api/gatherings/${g.id}`, { startsAt: T0 + 13 * DAY })).status, 400);
  const list = (await ana('GET', '/api/gatherings')).body;
  assert.ok([...list.upcoming, ...(list.past || [])].some((x) => x.id === g.id && x.status === 'cancelled'));

  const restored = (await org('POST', `/api/gatherings/${g.id}/restore`)).body.gathering;
  assert.equal(restored.status, 'set');
  assert.equal(restored.cancelledAt, null);
});

test('allDays counts whole days in the club’s time zone, with an exclusive end', async () => {
  const { allDays } = await import('../src/gatherings.js');
  // 11pm on Dec 30 in New York is already Dec 31 in UTC.
  const late = Date.UTC(2026, 11, 31, 4, 0);
  assert.deepEqual(allDays(late, 'America/New_York', 3), { start: '20261230', end: '20270102' });
  assert.deepEqual(allDays(late, 'UTC', 1), { start: '20261231', end: '20270101' });
  assert.deepEqual(allDays(late, 'Not/AZone', 1), { start: '20261231', end: '20270101' });
});
