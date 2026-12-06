// My books' read row (SPEC-PRE-SPRINT §G): the date edited in place, with "Not sure" saving the year alone, and the
// "⋯" menu built on the Popover API, one component for every row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000; // 2027-01-15

async function signUp(person) {
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana Lima', email: 'ana@x.org' });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('a finish date can be just a year, and a full date afterwards makes it a day again', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person);
  const book = (
    await ana('POST', '/api/me/books', { title: 'SPQR', authors: ['Mary Beard'], shelf: 'read', finishedOn: '2024-08-02' })
  ).body.book;
  assert.equal(book.finishedYearOnly, false);

  const year = await ana('PATCH', `/api/me/books/${book.id}`, { finishedOn: '2019' });
  assert.equal(year.status, 200, year.text);
  assert.equal(year.body.book.finishedOn, '2019-01-01', 'kept as that year, so the log still sorts by it');
  assert.equal(year.body.book.finishedYearOnly, true);

  const month = await ana('PATCH', `/api/me/books/${book.id}`, { finishedOn: '2019-05-01' });
  assert.equal(month.body.book.finishedOn, '2019-05-01');
  assert.equal(month.body.book.finishedYearOnly, false);

  // Next year hasn't happened, nor has 1899 been chosen on purpose.
  assert.equal((await ana('PATCH', `/api/me/books/${book.id}`, { finishedOn: '2029' })).status, 400);
  assert.equal((await ana('PATCH', `/api/me/books/${book.id}`, { finishedOn: '1850' })).status, 400);
  assert.equal((await ana('PATCH', `/api/me/books/${book.id}`, { finishedOn: '19' })).status, 400);
});

test('leaving Read drops a year-only date, and Undo can bring it back with the move', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person);
  const book = (await ana('POST', '/api/me/books', { title: 'SPQR', shelf: 'read' })).body.book;
  await ana('PATCH', `/api/me/books/${book.id}`, { finishedOn: '2019' });
  const again = await ana('PATCH', `/api/me/books/${book.id}`, { shelf: 'want' });
  assert.equal(again.body.book.finishedOn, null);
  assert.equal(again.body.book.finishedYearOnly, false);
  const back = await ana('PATCH', `/api/me/books/${book.id}`, { shelf: 'read', finishedOn: '2019' });
  assert.equal(back.body.book.finishedOn, '2019-01-01');
  assert.equal(back.body.book.finishedYearOnly, true);
});
