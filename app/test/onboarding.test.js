// Sign-up start and rate (SPEC-PRE-SPRINT §I) and the ratings nudge (§E): the subject map, the shared module's
// boundaries, the vendored books to rate, and the server's undated Read.
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { SUBJECTS } from '../src/signals.js';
import { TO_CATALOG, fromCatalog, toCatalog } from '../public/subject-map.js';
import { check } from '../scripts/rate-books.js';

test('the 13 subjects cover every catalog subject exactly once, and craft is Design and the arts as on .com', () => {
  assert.equal(Object.keys(TO_CATALOG).length, 13);
  const stored = Object.values(TO_CATALOG).flat();
  assert.deepEqual([...stored].sort(), [...new Set(SUBJECTS)].sort(), 'no catalog id unmapped, none twice');
  assert.deepEqual(TO_CATALOG.arts, ['arts', 'craft']);
  assert.deepEqual(TO_CATALOG.business, ['business']);
});

test('picks round-trip: a cell is on when any of its catalog ids is stored', () => {
  assert.deepEqual(toCatalog(['philosophy', 'nature']).sort(), ['nature', 'philosophy', 'religion', 'travel']);
  assert.deepEqual(fromCatalog(['religion', 'craft', 'nope']).sort(), ['arts', 'philosophy']);
  for (const id of Object.keys(TO_CATALOG)) assert.deepEqual(fromCatalog(toCatalog([id])), [id]);
});

test('the shared module imports nothing from the app, so .com can take it as is', () => {
  const dir = new URL('../public/onboarding/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const [, from] of src.matchAll(/from\s+'([^']+)'/g)) assert.match(from, /^\.\/[a-z-]+\.js$/, `${f} imports ${from}`);
  }
  const css = readFileSync(new URL('onboarding.css', dir), 'utf8');
  assert.doesNotMatch(css, /#[0-9a-f]{3,6}\b/i, 'colours come from --ob-* properties');
});

test('the books to rate are well formed, with real covers only', () => {
  const data = check(JSON.parse(readFileSync(new URL('../public/onboarding/rate-books.json', import.meta.url), 'utf8')));
  assert.ok(data.books.length >= 25, 'enough for "Show other books"');
});

test('a rating from the strip puts the book on Read with no finish date', async () => {
  const SITE = 'https://stoareads.com';
  const { person } = setup({ env: { SITE_URL: SITE, APP_URL: 'https://stoareads.app' } });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana Lima', email: 'ana@x.org' });
  const ana = person();
  await ana('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  const { body } = await ana('POST', '/api/me/books', {
    title: 'Bloodlands',
    authors: ['Timothy Snyder'],
    shelf: 'read',
    rating: 4,
    finishedOn: null,
  });
  assert.equal(body.book.shelf, 'read');
  assert.equal(body.book.rating, 4);
  assert.equal(body.book.finishedOn, null);
});

test('/api/me says how many books you have rated, so Home decides on the strip before it draws (Juno, §E CLS)', async () => {
  const SITE = 'https://stoareads.com';
  const { person } = setup({ env: { SITE_URL: SITE, APP_URL: 'https://stoareads.app' } });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana Lima', email: 'ana@x.org' });
  const ana = person();
  await ana('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  assert.equal((await ana('GET', '/api/me')).body.member.rated, 0);
  await ana('POST', '/api/me/books', { title: 'Bloodlands', authors: ['Timothy Snyder'], shelf: 'read', rating: 4 });
  await ana('POST', '/api/me/books', { title: 'SPQR', authors: ['Mary Beard'], shelf: 'want' });
  assert.equal((await ana('GET', '/api/me')).body.member.rated, 1);
  const lobby = readFileSync(new URL('../public/lobby.js', import.meta.url), 'utf8');
  assert.match(lobby, /Number\(m\.rated\) >= GOAL \? null : rateNudge\(pages\)/);
  assert.equal((lobby.match(/homeNudge\(m, \{ navigate, config \}\)/g) || []).length, 2);
});

// L0 (the owner 20:16, Vera's case 2): a book already on your shelves, rated again from a strip that loaded before it was
// saved, keeps the rating it was given, says the shelf it was on, and its Undo puts it back there instead of deleting it.
test('re-adding a saved book keeps the rating and says where it was, so Undo restores it (L0)', async () => {
  const SITE = 'https://stoareads.com';
  const { person } = setup({ env: { SITE_URL: SITE, APP_URL: 'https://stoareads.app' } });
  const res = await person({ origin: SITE })('POST', '/api/accounts', { name: 'Ana Lima', email: 'ana2@x.org' });
  const ana = person();
  await ana('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
  const book = { title: 'Iron Kingdom', authors: ['Christopher Clark'] };
  const { body: first } = await ana('POST', '/api/me/books', { ...book, shelf: 'want' });
  assert.equal(first.book.shelf, 'want');
  const { body: again } = await ana('POST', '/api/me/books', { ...book, shelf: 'read', rating: 2, finishedOn: null });
  assert.equal(again.existing, true);
  assert.equal(again.was, 'want');
  assert.equal(again.book.id, first.book.id);
  assert.equal(again.book.shelf, 'read');
  assert.equal(again.book.rating, 2, 'the rating is no longer dropped');
  // The strip's Undo for it: back to Next up with no rating, not deleted.
  const { body: undone } = await ana('PATCH', `/api/me/books/${first.book.id}`, { shelf: 'want', rating: null });
  assert.equal(undone.book.shelf, 'want');
  assert.equal(undone.book.rating, null);
  const { body: mine } = await ana('GET', '/api/me/books');
  assert.equal(mine.books.length, 1);
  assert.equal(mine.books.filter((b) => b.shelf === 'read').length, 0, 'nothing left on Read');
  assert.equal(again.wasRating, null);
  // A book already on Read with its own rating (Forge): rated again from a strip, then Undo, comes back as it was.
  const read = { title: 'Ordinary Men', authors: ['Christopher Browning'] };
  const { body: had } = await ana('POST', '/api/me/books', { ...read, shelf: 'read', rating: 5, finishedOn: '2024-06-01' });
  const { body: over } = await ana('POST', '/api/me/books', { ...read, shelf: 'read', rating: 1, finishedOn: null });
  assert.equal(over.existing, true);
  assert.equal(over.was, 'read');
  assert.equal(over.wasRating, 5);
  assert.equal(over.book.rating, 1);
  const { body: back } = await ana('PATCH', `/api/me/books/${had.book.id}`, { shelf: over.was, rating: over.wasRating });
  assert.equal(back.book.id, had.book.id, 'still there, not deleted');
  assert.equal(back.book.shelf, 'read');
  assert.equal(back.book.rating, 5);
  assert.equal(back.book.finishedOn, '2024-06-01', 'its date untouched');
  // A rating sent with no shelf never lands on a book that isn't on Read.
  const { body: noShelf } = await ana('POST', '/api/me/books', { ...book, rating: 5 });
  assert.equal(noShelf.book.shelf, 'want');
  assert.equal(noShelf.book.rating, null);
});

test('the app strip undoes a rating on a book you already had by putting it back as it was, never deleting it (L0)', () => {
  const src = readFileSync(new URL('../public/welcome.js', import.meta.url), 'utf8');
  assert.ok(
    src.includes("if (had.existing) await api('PATCH', `/api/me/books/${had.id}`, { shelf: had.was, rating: had.wasRating });"),
  );
  assert.ok(src.includes('existing ? { id: saved.id, existing: true, was, wasRating } : { id: saved.id, existing: false }'));
});
