// App UX sprint, PR 4: Did not finish and Favourites in My books. The column is additive (no data
// deleted), favourites are for read books only, and Did not finish stays off public pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { MIGRATIONS } from '../src/db.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;

async function signUp(person, body) {
  const res = await person({ origin: SITE })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

test('the migration only adds a column', () => {
  assert.ok(MIGRATIONS.includes('ALTER TABLE reader_books ADD COLUMN favourite INTEGER'));
  assert.ok(!MIGRATIONS.some((m) => /DROP|DELETE/i.test(m)));
});

test('Did not finish is a shelf; a favourite is a read book, and leaving Read takes it off', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana Test', email: 'ana@example.test' });
  const one = (await ana('POST', '/api/me/books', { title: 'Test Book One', authors: ['Test Author'], shelf: 'dnf' })).body.book;
  assert.equal(one.shelf, 'dnf');
  assert.equal(one.favourite, false);
  assert.equal((await ana('PATCH', `/api/me/books/${one.id}`, { favourite: true })).status, 400, 'not read: no favourite');

  const two = (await ana('POST', '/api/me/books', { title: 'Test Book Two', authors: ['Test Author'], shelf: 'reading' })).body
    .book;
  const faved = await ana('PATCH', `/api/me/books/${two.id}`, { shelf: 'read', favourite: true });
  assert.equal(faved.status, 200, faved.text);
  assert.equal(faved.body.book.favourite, true);
  assert.equal(faved.body.book.shelf, 'read');
  const putDown = await ana('PATCH', `/api/me/books/${two.id}`, { shelf: 'dnf' });
  assert.equal(putDown.body.book.favourite, false, 'moving off Read clears it');
  assert.equal(putDown.body.book.finishedOn, null);
  const back = await ana('PATCH', `/api/me/books/${two.id}`, { shelf: 'read', favourite: true });
  assert.equal((await ana('PATCH', `/api/me/books/${two.id}`, { rating: 4 })).body.book.favourite, true, 'other edits keep it');
  assert.equal(back.body.book.favourite, true);
  assert.equal((await ana('PATCH', `/api/me/books/${two.id}`, { favourite: false })).body.book.favourite, false);
  assert.equal((await ana('PATCH', `/api/me/books/${two.id}`, { shelf: 'shelved' })).status, 400);

  // Order: reading, want, read, then Did not finish.
  const { books } = (await ana('GET', '/api/me/books')).body;
  assert.equal(books.at(-1).shelf, 'dnf');
});

test('Did not finish stays off a public reader page', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana Test', email: 'ana@example.test' });
  await ana('POST', '/api/me/books', { title: 'Test Book One', authors: ['Test Author'], shelf: 'dnf' });
  await ana('POST', '/api/me/books', { title: 'Test Book Two', authors: ['Test Author'], shelf: 'read' });
  const { reader } = (await ana('PATCH', '/api/me/reader', { public: true })).body;
  const own = (await ana('GET', `/api/readers/${reader.handle}`)).body.books.map((b) => b.shelf);
  assert.deepEqual(own.sort(), ['dnf', 'read'], 'you see your own');
  const stranger = person();
  const seen = (await stranger('GET', `/api/readers/${reader.handle}`)).body.books.map((b) => b.shelf);
  assert.deepEqual(seen, ['read']);
});

test('Did not finish is not a signal yet: no engine change this sprint', () => {
  const signals = readFileSync(new URL('../src/signals.js', import.meta.url), 'utf8');
  assert.match(signals, /exclude\.add\(ref\);[\s\S]{0,200}if \(b\.shelf === 'dnf'\) continue;/);
});

test('a book you put down keeps the stars you gave it (personal sweep F4, SPEC-EASY-RATING)', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana Test', email: 'ana@example.test' });
  const book = (await ana('POST', '/api/me/books', { title: 'Test Book Three', authors: ['Test Author'], shelf: 'reading' })).body
    .book;
  const rated = await ana('PATCH', `/api/me/books/${book.id}`, { shelf: 'dnf', rating: 2.5 });
  assert.equal(rated.status, 200, rated.text);
  assert.equal(rated.body.book.shelf, 'dnf');
  assert.equal(rated.body.book.rating, 2.5);
  assert.equal(rated.body.book.finishedOn, null, 'no finished date on a dropped book');
});
