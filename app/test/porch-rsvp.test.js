import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// S-M01: members answer the next gathering right on the porch, and can still open its page.
test("the porch's next-gathering card takes an RSVP in place", () => {
  const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  const card = src.slice(src.indexOf('export function nextGatheringCard'), src.indexOf('export async function gatheringsPage'));
  assert.match(card, /rsvpButtons\(g,/, 'the card renders the RSVP buttons');
  assert.match(card, /card\.replaceWith\(fresh\)/, 'a tap refreshes the card in place');
  assert.match(card, /'Details'/, 'a Details link still opens the gathering');
  assert.doesNotMatch(card, /RSVP and details/);
});

// S-M03: a cancelled gathering never reads as "Finding a date with Venn" on the porch.
test('the porch card skips a cancelled gathering and says it is off', () => {
  const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  const card = src.slice(src.indexOf('export function nextGatheringCard'), src.indexOf('export async function gatheringsPage'));
  assert.match(card, /const g = upcoming\.find\(\(x\) => x\.status !== 'cancelled'\)/);
  assert.match(card, /'badge cancelled' \}, 'Cancelled'\)/);
  assert.doesNotMatch(card, /const g = upcoming\[0\]/);
});
