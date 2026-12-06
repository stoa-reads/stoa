import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

// V-008: a member suggests one of Stoa's picked books to their club's Shelf from Discover.
test('a picked book goes on the Shelf once, with the pick’s own details and the member as pitcher', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;

  // The details come from Stoa's list, not from what the browser sends.
  const res = await ana('POST', '/api/books', { pickId: 'meditations', title: 'Something else', pitch: 'Short and calm' });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.book.title, 'Meditations');
  assert.deepEqual(res.body.book.authors, ['Marcus Aurelius']);
  assert.equal(res.body.book.pitch, 'Short and calm');
  assert.equal(res.body.book.status, 'nominated');
  assert.equal(res.body.book.nominatedBy?.id ?? res.body.book.nominatedBy, anaId);

  // Already there: not added twice, by anyone.
  const again = await org('POST', '/api/books', { pickId: 'meditations' });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /already on the shelf/);
  const shelf = (await org('GET', '/api/books')).body.books.filter((b) => b.title === 'Meditations');
  assert.equal(shelf.length, 1);

  assert.equal((await ana('POST', '/api/books', { pickId: 'not-a-pick' })).status, 400);
});

test('a reader with no club can’t suggest', async () => {
  const { person } = setup();
  await newClub(person);
  assert.equal((await person()('POST', '/api/books', { pickId: 'meditations' })).status, 401);
});

test('the panel offers “Suggest to {Club}” only to club members, and says when it’s already there', () => {
  const src = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  assert.match(src, /club \? suggestLine\(book, club, navigate\) : null/);
  // WS-13 (Juno): a quiet text link. Since Nov 24 it names the club, as every Suggest does (never "your club").
  assert.match(src, /`Suggest to \$\{club\.name\}`/);
  assert.match(src, /`✓ On \$\{clubShelf\(club\)\}`/);
  assert.match(src, /if \(!me\?\.club\) return null;/);
  assert.match(src, /\/shelf\/nominate\?pick=/);
  const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
  assert.match(shelf, /get\('pick'\)/);
  assert.match(shelf, /pickId: book\.id/);
});
