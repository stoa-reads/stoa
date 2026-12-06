import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

// I-07 (QA2-05): the porch card's reply line agrees with the gathering page.

const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
const fn = src.match(/export function repliesLine\(going = 0, replied = 0\) \{([\s\S]*?)\n\}/)[1];
const repliesLine = new Function('going = 0', 'replied = 0', fn);

test('the line says going first, then everyone else who replied', () => {
  assert.equal(repliesLine(0, 0), 'No one has replied yet');
  assert.equal(repliesLine(0, 1), 'No one going yet, 1 replied');
  assert.equal(repliesLine(0, 3), 'No one going yet, 3 replied');
  assert.equal(repliesLine(3, 3), '3 going');
  assert.equal(repliesLine(3, 4), '3 going, 1 other replied');
  assert.equal(repliesLine(3, 5), '3 going, 2 others replied');
  assert.match(src, /h\('p', \{ class: 'going' \}, repliesLine\(g\.going, g\.replied\)\)/);
});

test('the gathering list counts everyone who replied, not only who is going', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const join = async (name) => {
    const p = person();
    await p('POST', '/api/join', { code: club.inviteCode, name });
    return p;
  };
  const [ana, ben] = [await join('Ana'), await join('Ben')];
  const g = (await org('POST', '/api/gatherings', { title: 'Next', startsAt: 1_800_000_000_000 + 86_400_000 })).body.gathering;
  await ana('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'maybe' });
  await ben('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'no' });
  let row = (await org('GET', '/api/gatherings')).body.upcoming[0];
  assert.deepEqual([row.going, row.replied], [0, 2]);
  await org('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'going' });
  row = (await org('GET', '/api/gatherings')).body.upcoming[0];
  assert.deepEqual([row.going, row.replied], [1, 3]);
});
