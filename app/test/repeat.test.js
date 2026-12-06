import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextStart, nextStartAfter, cleanRepeat, repeatLabel, settleRepeat } from '../src/repeat.js';
import { setup, newClub } from './helpers.js';

const NY = 'America/New_York';
const at = (iso) => Date.parse(iso);
const local = (ms) => new Date(ms).toLocaleString('en-US', { timeZone: NY, weekday: 'short', dateStyle: undefined });

test('weekly and biweekly keep the local time across a daylight-saving change', () => {
  const tue = at('2026-10-27T23:00:00Z'); // Tuesday 7 pm EDT
  const next = nextStart(tue, 'weekly', NY); // Tuesday Nov 3, after clocks go back
  assert.equal(next, at('2026-11-04T00:00:00Z'));
  assert.equal(new Date(next).toLocaleString('en-US', { timeZone: NY, hour: 'numeric' }), '7 PM');
  assert.equal(nextStart(tue, 'biweekly', NY), at('2026-11-11T00:00:00Z'));
});

test('monthly keeps the same weekday of the month, and the last one stays last', () => {
  const second = at('2026-10-13T23:00:00Z'); // second Tuesday
  assert.equal(nextStart(second, 'monthly', NY), at('2026-11-11T00:00:00Z')); // Nov 10, 7 pm EST
  assert.equal(repeatLabel('monthly', second, NY), 'Repeats monthly on the second Tuesday');
  const fifth = at('2026-10-29T23:00:00Z'); // fifth Thursday
  assert.equal(repeatLabel('monthly', fifth, NY), 'Repeats monthly on the last Thursday');
  assert.equal(nextStart(fifth, 'monthly', NY), at('2026-11-27T00:00:00Z')); // Nov 26, the last Thursday
  // December rolls over to January.
  // The first Monday of December (Dec 7, 7 pm) to the first Monday of January.
  assert.equal(nextStart(at('2026-12-08T00:00:00Z'), 'monthly', NY), at('2027-01-05T00:00:00Z'));
});

test('a series nobody opened for a while catches up to the next one ahead', () => {
  const start = at('2026-10-13T23:00:00Z');
  const next = nextStartAfter(start, 'weekly', NY, at('2026-11-30T00:00:00Z'));
  assert.ok(next > at('2026-11-30T00:00:00Z') && next < at('2026-12-08T00:00:00Z'));
  assert.ok(local(next));
});

test('repeat values are checked', () => {
  assert.equal(cleanRepeat(''), null);
  assert.equal(cleanRepeat('none'), null);
  assert.equal(cleanRepeat('monthly'), 'monthly');
  assert.throws(() => cleanRepeat('daily'), RangeError);
});

test('when a repeating gathering is held, the next one is set up once, about the up-next book', async () => {
  let now = at('2027-01-05T12:00:00Z');
  const { person } = setup({ now: () => now });
  const { org } = await newClub(person);
  const read = (await org('POST', '/api/books', { title: 'Middlemarch', authors: ['George Eliot'] })).body.book;
  const start = at('2027-01-12T00:00:00Z'); // Monday Jan 11, 7 pm in New York
  const made = await org('POST', '/api/gatherings', {
    title: 'Middlemarch night',
    bookId: read.id,
    place: 'The library',
    startsAt: start,
    durationMinutes: 90,
    notes: 'Read to book 4',
    repeat: 'monthly',
  });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.gathering.repeat, 'monthly');
  assert.equal((await org('POST', '/api/gatherings', { title: 'x', startsAt: start, repeat: 'daily' })).status, 400);

  const next = (await org('POST', '/api/books', { title: 'Piranesi', authors: ['Susanna Clarke'] })).body.book;
  await org('PATCH', `/api/books/${next.id}`, { status: 'up_next' });

  now = start + 2 * 60 * 60 * 1000; // after it ends
  const [a, b] = await Promise.all([org('GET', '/api/gatherings'), org('GET', '/api/gatherings')]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const { upcoming, past } = (await org('GET', '/api/gatherings')).body;
  assert.equal(past.length, 1);
  assert.equal(upcoming.length, 1, 'exactly one next gathering');
  const g = upcoming[0];
  assert.equal(g.startsAt, at('2027-02-09T00:00:00Z')); // second Monday of February, 7 pm
  assert.equal(g.endsAt - g.startsAt, 90 * 60 * 1000);
  assert.equal(g.repeat, 'monthly');
  assert.equal(g.place, 'The library');
  assert.equal(g.notes, null, 'notes about the last one are not copied');
  assert.equal(g.book?.id, next.id);
  assert.equal(g.title, 'Piranesi');

  // Stopping the series: the next one doesn't repeat.
  const stopped = await org('PATCH', `/api/gatherings/${g.id}`, { repeat: null });
  assert.equal(stopped.body.gathering.repeat, null);
  now = g.endsAt + 1;
  const after = (await org('GET', '/api/gatherings')).body;
  assert.equal(after.upcoming.length, 0);
});

test('cancelling one gathering in a series skips it and keeps the series going', async () => {
  let now = at('2027-01-05T12:00:00Z');
  const { person } = setup({ now: () => now });
  const { org } = await newClub(person);
  const start = at('2027-01-12T00:00:00Z');
  const { gathering } = (await org('POST', '/api/gatherings', { title: 'Social', startsAt: start, repeat: 'weekly' })).body;
  const cancelled = await org('POST', `/api/gatherings/${gathering.id}/cancel`);
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.equal(cancelled.body.gathering.repeat, null);
  const { upcoming } = (await org('GET', '/api/gatherings')).body;
  const live = upcoming.filter((g) => g.status === 'set');
  assert.equal(live.length, 1);
  assert.equal(live[0].startsAt, start + 7 * 24 * 60 * 60 * 1000);
  assert.equal(live[0].title, 'Social');
  assert.equal(live[0].repeat, 'weekly');
});

test('a monthly series from a fifth weekday stays on the last one, through months with four', async () => {
  const fifth = at('2026-12-30T00:00:00Z'); // Tuesday Dec 29, 7 pm: the fifth Tuesday
  assert.equal(settleRepeat('monthly', fifth, NY), 'monthly_last');
  assert.equal(settleRepeat('monthly', at('2026-10-13T23:00:00Z'), NY), 'monthly');
  assert.equal(cleanRepeat('monthly_last'), 'monthly', 'the client only ever sends monthly');

  let now = at('2026-12-20T12:00:00Z');
  const { person } = setup({ now: () => now });
  const { org } = await newClub(person);
  const made = await org('POST', '/api/gatherings', { title: 'Last Tuesday', startsAt: fifth, repeat: 'monthly' });
  assert.equal(made.status, 201, made.text);
  const seen = [];
  let current = made.body.gathering;
  for (let i = 0; i < 3; i++) {
    now = current.endsAt ? current.endsAt + 1 : current.startsAt + 3 * 60 * 60 * 1000;
    const live = (await org('GET', '/api/gatherings')).body.upcoming.filter((g) => g.status === 'set');
    assert.equal(live.length, 1);
    current = live[0];
    seen.push(current.startsAt);
    // Saving the edit form (which sends "monthly") keeps the series on the last Tuesday.
    const saved = await org('PATCH', `/api/gatherings/${current.id}`, { repeat: 'monthly' });
    assert.equal(saved.body.gathering.repeat, 'monthly_last');
  }
  assert.deepEqual(seen, [
    at('2027-01-27T00:00:00Z'), // Jan 26, the last (fourth) Tuesday
    at('2027-02-24T00:00:00Z'), // Feb 23
    at('2027-03-30T23:00:00Z'), // Mar 30, the fifth Tuesday, 7 pm EDT
  ]);
});

test('cancelling a repeating gathering twice sets up the next one only once', async () => {
  const now = at('2027-01-05T12:00:00Z');
  const { person } = setup({ now: () => now });
  const { org } = await newClub(person);
  const start = at('2027-01-12T00:00:00Z');
  const { gathering } = (await org('POST', '/api/gatherings', { title: 'Social', startsAt: start, repeat: 'weekly' })).body;
  await Promise.all([
    org('POST', `/api/gatherings/${gathering.id}/cancel`),
    org('POST', `/api/gatherings/${gathering.id}/cancel`),
  ]);
  await org('POST', `/api/gatherings/${gathering.id}/cancel`);
  const live = (await org('GET', '/api/gatherings')).body.upcoming.filter((g) => g.status === 'set');
  assert.equal(live.length, 1);
});

test('quarterly keeps the same weekday of the month three months on, across the year', () => {
  const second = at('2026-10-08T23:00:00Z'); // Thursday Oct 8, 7 pm EDT: the second Thursday
  assert.equal(nextStart(second, 'quarterly', NY), at('2027-01-15T00:00:00Z')); // Jan 14, 7 pm EST
  assert.equal(repeatLabel('quarterly', second, NY), 'Repeats every three months on the second Thursday');
  assert.equal(nextStart(at('2026-11-11T00:00:00Z'), 'quarterly', NY), at('2027-02-10T00:00:00Z')); // Nov 10 to Feb 9
  const fifth = at('2026-10-29T23:00:00Z'); // the fifth Thursday
  assert.equal(settleRepeat('quarterly', fifth, NY), 'quarterly_last');
  assert.equal(nextStart(fifth, 'quarterly_last', NY), at('2027-01-29T00:00:00Z')); // Jan 28, the last Thursday
  assert.equal(repeatLabel('quarterly_last', fifth, NY), 'Repeats every three months on the last Thursday');
  assert.equal(cleanRepeat('quarterly'), 'quarterly');
  assert.equal(cleanRepeat('quarterly_last'), 'quarterly', 'the client only ever sends quarterly');
});

test('a quarterly gathering sets up the next one three months on, and saving keeps it on the last weekday', async () => {
  let now = at('2026-10-20T12:00:00Z');
  const { person } = setup({ now: () => now });
  const { org } = await newClub(person);
  const fifth = at('2026-10-29T23:00:00Z');
  const made = await org('POST', '/api/gatherings', { title: 'Books night', startsAt: fifth, repeat: 'quarterly' });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.gathering.repeat, 'quarterly');
  now = fifth + 3 * 60 * 60 * 1000;
  const { upcoming } = (await org('GET', '/api/gatherings')).body;
  assert.equal(upcoming.length, 1);
  assert.equal(upcoming[0].startsAt, at('2027-01-29T00:00:00Z'));
  assert.equal(upcoming[0].repeat, 'quarterly_last');
  const saved = await org('PATCH', `/api/gatherings/${upcoming[0].id}`, { repeat: 'quarterly', place: 'Upstairs' });
  assert.equal(saved.body.gathering.repeat, 'quarterly_last');
  assert.equal(saved.body.gathering.place, 'Upstairs');
});
