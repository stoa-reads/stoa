// Juno's nit 2 (#449 review): a time such as "1:45 PM" never splits across two lines. The space before AM or PM is a
// no-break one wherever Stoa formats a time, except on the club door (a club's own address), which waits for the owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hold = await import('../public/door-hold.js');
const { closesText } = await import('../public/times.js');
// gatherings.js draws on the DOM when it loads, so its two formatters are lifted out of the source with keepTime.
const src = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const gsrc = src('gatherings.js');
const lift = (name, next) =>
  gsrc.slice(gsrc.indexOf(`export function ${name}(`), gsrc.indexOf(next)).replace('export function', 'function');
const { when, whenRange } = new Function(
  'keepTime',
  `${lift('whenRange', '\nexport function when(')}\n${lift('when', '\n// A function, so')}\nreturn { when, whenRange };`,
)(hold.keepTime);

const NB = ' ';
const breaksBeforeMeridiem = (s) => /[ \u2009](?:AM|PM|am|pm|a\.m\.|p\.m\.)/.test(s);

test('keepTime puts a no-break space before AM and PM, and leaves other words alone', () => {
  hold.holdDoor({});
  assert.equal(hold.keepTime('Thu, Nov 5, 1:45 PM'), `Thu, Nov 5, 1:45${NB}PM`);
  assert.equal(hold.keepTime('7:00 AM – 9:30 PM'), `7:00${NB}AM – 9:30${NB}PM`);
  assert.equal(hold.keepTime('1:45 p.m.'), `1:45${NB}p.m.`);
  assert.equal(hold.keepTime('9:30 PM'), '9:30 PM', 'a narrow no-break space is already safe');
  assert.equal(hold.keepTime('Meet Amanda at Pm Bar'), 'Meet Amanda at Pm Bar');
  assert.equal(hold.keepTime('Meet at 7 AMC'), 'Meet at 7 AMC');
});

test('the time formatters keep the time together off the club door', () => {
  hold.holdDoor({});
  const ms = Date.UTC(2026, 10, 10, 19, 45);
  for (const s of [
    closesText(ms, ms),
    when(ms, 'UTC'),
    whenRange(ms, null, 'UTC'),
    whenRange(ms, ms + 2 * 3_600_000, 'UTC'),
    whenRange(ms - 9 * 3_600_000, ms, 'UTC'),
  ]) {
    assert.equal(breaksBeforeMeridiem(s), false, JSON.stringify(s));
  }
});

test('explore.js keeps its club times together too', () => {
  assert.match(src('explore.js'), /const day = \(ms, timeZone, withTime = false\) =>\n\s+keepTime\(/);
});

test('the club door keeps times together too, since the owner’s yes on cltbb card 2', () => {
  assert.equal(hold.DOOR_TIME_NBSP, true);
  hold.holdDoor({ home: { app: 'https://stoareads.com' } });
  assert.equal(hold.keepTime('1:45 PM'), `1:45${NB}PM`);
  hold.holdDoor({});
  assert.equal(hold.keepTime('1:45 PM'), `1:45${NB}PM`);
});
