import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localInput, startingTime, nextTime, clubMinute, fromClubMinute, clubHour, zoneCity } from '../public/times.js';

const now = new Date(2026, 10, 2, 3, 17).getTime(); // 3:17 a.m., when the researcher found it

test('the first suggestions are a week out at 7 PM, a day apart', () => {
  assert.deepEqual(
    [0, 1, 2].map((i) => startingTime(now, i)),
    ['2026-11-09T19:00', '2026-11-10T19:00', '2026-11-11T19:00'],
  );
});

// UX-047: "+ Add another time" used to add the first day again at the current hour.
test('another time is the day after the last one, at its time', () => {
  assert.equal(nextTime('2026-11-11T19:00', now), '2026-11-12T19:00');
  assert.equal(nextTime('2026-11-30T18:30', now), '2026-12-01T18:30');
  assert.equal(nextTime('2026-12-31T20:00', now), '2027-01-01T20:00');
});

test('with no times left, another time starts afresh a week out at 7 PM', () => {
  assert.equal(nextTime(undefined, now), '2026-11-09T19:00');
  assert.equal(nextTime('', now), '2026-11-09T19:00');
});

test('copied times keep their hour, on the hour', () => {
  assert.equal(localInput(new Date(2026, 10, 14, 18, 45).getTime()), '2026-11-14T18:00');
});

// I-01 (QA2-01): what an organizer types is on the club's clock, whatever the device's zone.
test('a typed time means that time on the club clock', () => {
  const ny = fromClubMinute('2026-11-20T19:00', 'America/New_York');
  assert.equal(new Date(ny).toISOString(), '2026-11-21T00:00:00.000Z'); // 7 PM EST
  assert.equal(clubMinute(ny, 'America/New_York'), '2026-11-20T19:00');
  const la = fromClubMinute('2026-11-20T19:00', 'America/Los_Angeles');
  assert.equal(new Date(la).toISOString(), '2026-11-21T03:00:00.000Z');
  assert.equal(new Date(fromClubMinute('2026-07-01T09:30', 'Asia/Kolkata')).toISOString(), '2026-07-01T04:00:00.000Z');
});

test('club time holds across a daylight-saving change', () => {
  // New York leaves daylight time on Nov 1, 2026: the same 7 PM is an hour later in UTC.
  assert.equal(new Date(fromClubMinute('2026-10-31T19:00', 'America/New_York')).toISOString(), '2026-10-31T23:00:00.000Z');
  assert.equal(new Date(fromClubMinute('2026-11-01T19:00', 'America/New_York')).toISOString(), '2026-11-02T00:00:00.000Z');
  // And in spring, on the day of the change, after the jump.
  assert.equal(new Date(fromClubMinute('2026-03-08T19:00', 'America/New_York')).toISOString(), '2026-03-08T23:00:00.000Z');
  assert.equal(new Date(fromClubMinute('2026-03-29T20:00', 'Europe/London')).toISOString(), '2026-03-29T19:00:00.000Z');
  for (const v of ['2026-10-31T19:00', '2026-11-01T01:30', '2026-11-01T19:00', '2026-03-08T19:00']) {
    assert.equal(clubMinute(fromClubMinute(v, 'America/New_York'), 'America/New_York'), v);
  }
});

test('copied times show on the club clock, on the hour, and the zone reads as a city', () => {
  assert.equal(clubHour(Date.UTC(2026, 10, 21, 0, 45), 'America/New_York'), '2026-11-20T19:00');
  assert.equal(zoneCity('America/New_York'), 'New York');
  assert.equal(zoneCity('UTC'), 'UTC');
});
