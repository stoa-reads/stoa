// the owner’s yes (20:05 UTC Nov 14): scheduling S5–S7 run on a club's own address too, so nothing is held there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOOR_PARTS, DOOR_POLL_EXTRAS, holdDoor, partsHeld, pollExtrasHeld } from '../public/door-hold.js';

test('on a club address the day grid, own answer and times editor are no longer held', () => {
  assert.equal(DOOR_PARTS, true);
  assert.equal(DOOR_POLL_EXTRAS, true);
  holdDoor({ home: true });
  assert.equal(partsHeld(), false);
  assert.equal(pollExtrasHeld(), false);
  holdDoor({});
});
