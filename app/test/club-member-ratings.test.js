import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const talk = read('../public/talk.js');
const sheet = read('../public/club-shelf3.js');
const rankings = read('../public/rankings.js');

// the owner, Nov 21: on a club book, each member who rated it and what they gave it, for fellow members only.
test('the book page and the shelf sheet list each member’s club rating, and say the club sees yours', () => {
  assert.match(talk, /export function memberRatings\(/);
  assert.match(talk, /How we rated it/);
  assert.match(talk, /memberRatings\(data, me\),\n\s+yours,/);
  assert.match(talk, /Your club sees your rating\./);
  // Juno (#632): stars only in that list, so the review rows below don't repeat them.
  assert.match(talk, /h\('p', \{ class: 'review-head' \}, h\('strong', \{\}, r\.member\.name\)\)/);
  assert.match(sheet, /api\('GET', `\/api\/books\/\$\{book\.id\}\/reviews`\)/);
  assert.match(sheet, /memberRatings\(data, me\)/);
});

test('the rankings page shows where the club stands, without the organizers-only peek', () => {
  assert.match(rankings, /Where the club stands/);
  assert.doesNotMatch(rankings, /Peek at the club ranking/);
});

test('club ratings reach only members of that club, never someone outside it', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  const { book } = (await org('POST', '/api/books', { title: 'Sapiens' })).body;
  await org('PATCH', `/api/books/${book.id}`, { status: 'read' });
  await ana('PUT', `/api/books/${book.id}/review`, { rating: 4 });
  const seen = (await org('GET', `/api/books/${book.id}/reviews`)).body;
  assert.deepEqual(
    seen.reviews.map((r) => [r.member.name, r.rating]),
    [['Ana', 4]],
  );

  // Someone who never joined the club.
  const outsider = person();
  const refused = await outsider('GET', `/api/books/${book.id}/reviews`);
  assert.notEqual(refused.status, 200);
  assert.equal(JSON.stringify(refused.body).includes('Ana'), false);
});
