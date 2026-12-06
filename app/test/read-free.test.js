import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';

// W2-2: a public-domain pick's free copy (Project Gutenberg, from data/BOOKS.md) shows inside the
// club: on the club's book page and in Before we meet. Only for books added from a pick.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const T0 = 1_800_000_000_000;
const DAY = 24 * 3_600_000;
const gatherings = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');

async function club() {
  const world = setup({ env: HOSTED, now: () => T0 });
  const res = await world.person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name: 'Ana',
    email: 'ana@x.org',
    password: 'a long password',
  });
  const org = world.person();
  await org('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  assert.equal((await org('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC' })).status, 201);
  return { ...world, org };
}

test('a public-domain pick carries its free copy to the club book and its gathering', async () => {
  const { org } = await club();
  const added = await org('POST', '/api/books', { pickId: 'meditations' });
  assert.equal(added.status, 201, added.text);
  assert.match(added.body.book.freeUrl, /^https:\/\/www\.gutenberg\.org\/ebooks\/\d+$/);
  const made = await org('POST', '/api/gatherings', { bookId: added.body.book.id, startsAt: T0 + 7 * DAY });
  assert.equal(made.status, 201, made.text);
  const g = (await org('GET', `/api/gatherings/${made.body.gathering.id}`)).body.gathering;
  assert.equal(g.book.freeUrl, added.body.book.freeUrl);
});

test('no free copy for a pick still in copyright, or for a book typed in with the same title', async () => {
  const { org } = await club();
  const spqr = await org('POST', '/api/books', { pickId: 'spqr' });
  assert.equal(spqr.body.book.freeUrl, null);
  const typed = await org('POST', '/api/books', { title: 'Meditations', authors: ['Marcus Aurelius'] });
  assert.equal(typed.body.book.freeUrl, null);
});

test('the book page and Before we meet link it, with no new outside service', () => {
  assert.match(shelf, /book\.freeUrl\s*\?/);
  assert.match(gatherings, /g\.book\.freeUrl\s*\?/);
  for (const src of [shelf, gatherings]) assert.match(src, /'Read it free'/);
  assert.doesNotMatch(gatherings + shelf, /fetch\([^)]*gutenberg/i);
});
