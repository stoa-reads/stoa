// "Tap books you loved" (M4): the picker's covers and the loved tap (src/picker.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';
import { POOL, nextCovers, PICKER_MAX } from '../src/picker.js';
import { siteAllowed } from '../src/site-session.js';
import { titleRef } from '../src/signals.js';

const noFetch = async () => {
  throw new Error('The picker must not fetch');
};

async function reader() {
  const t = setup({ fetchImpl: noFetch });
  const { org } = await newClub(t.person);
  return { ...t, nora: org };
}

test('the pool is the rate step’s books with real covers, in the file’s order: shelf first, then fill', () => {
  assert.ok(POOL.length >= 100);
  assert.ok(POOL.every((b) => b.cover && b.subjects.length === 1));
  const RATE = JSON.parse(readFileSync(new URL('../public/onboarding/rate-books.json', import.meta.url), 'utf8'));
  assert.deepEqual(
    POOL.map((b) => b.id),
    RATE.books.filter((b) => b.cover).map((b) => b.id),
  );
  for (let i = 1; i < POOL.length; i += 1) {
    assert.ok(POOL[i - 1].rank < POOL[i].rank);
    assert.ok(!(POOL[i - 1].fill && !POOL[i].fill), 'no shelf book after a fill book');
  }
});

test('the first cover is the file’s first, and a page never carries rank or a fill mark to the screen', () => {
  const page = nextCovers({ count: 24 });
  assert.equal(page[0].id, POOL[0].id);
  assert.ok(page.every((b) => !('fill' in b) && !('rank' in b)));
});

test('a page of covers: no repeats, no author twice, picked subjects first', () => {
  const page = nextCovers({ count: 12, subjects: ['history'] });
  assert.equal(page.length, 12);
  assert.equal(new Set(page.map((b) => b.id)).size, 12);
  const authors = page.flatMap((b) => b.authors.map((a) => a.toLowerCase()));
  assert.equal(new Set(authors).size, authors.length);
  assert.ok(page.every((b) => b.subject === 'history'));
  // The next page never repeats what was shown, and fills from other subjects once one runs out.
  // All but three nature books already shown, so the page has to fill (the pool grows with each sync).
  const seenNature = POOL.filter((b) => b.subjects[0] === 'nature')
    .slice(3)
    .map((b) => b.id);
  const more = nextCovers({ count: 12, shown: [...page.map((b) => b.id), ...seenNature], subjects: ['nature'] });
  assert.ok(more.every((b) => !page.some((x) => x.id === b.id) && !seenNature.includes(b.id)));
  assert.ok(more.some((b) => b.subject !== 'nature'));
});

test('books already on the reader’s lists are never offered', () => {
  const first = nextCovers({ count: 1 })[0];
  const shelf = new Set([titleRef(first.title, first.authors)]);
  assert.ok(!nextCovers({ count: 24, shelf }).some((b) => b.id === first.id));
});

test('GET /api/me/picker: private, signed in, validated and capped', async () => {
  const { nora, person } = await reader();
  assert.equal((await person()('GET', '/api/me/picker')).status, 401);
  const res = await nora.raw('GET', '/api/me/picker?count=999&shown=bad%20id,../x&subjects=history,nope', undefined, {
    cookie: nora.cookie(),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const { books } = await res.json();
  assert.equal(books.length, PICKER_MAX);
  assert.ok(books.every((b) => b.id && b.title && Array.isArray(b.authors) && b.cover));
  assert.equal((await nora('POST', '/api/me/picker')).status, 405);
});

test('a book on the reader’s Read shelf drops out of their covers', async () => {
  const { nora } = await reader();
  const [first] = (await nora('GET', '/api/me/picker?count=1')).body.books;
  assert.equal(
    (await nora('POST', '/api/me/books', { title: first.title, authors: first.authors, shelf: 'read', finishedOn: null })).status,
    201,
  );
  const again = (await nora('GET', '/api/me/picker?count=24')).body.books;
  assert.ok(!again.some((b) => b.id === first.id));
});

test('loved: a like on the reader’s own copy, taken back to what it replaced; only pool books', async () => {
  const { nora } = await reader();
  const book = POOL[0];
  const ref = encodeURIComponent(titleRef(book.title, book.authors));
  assert.deepEqual((await nora('PUT', `/api/me/picker/loved/${book.id}`)).body, { prior: null });
  let taste = (await nora('GET', '/api/me/taste')).body;
  assert.deepEqual(
    taste.opinions.map((o) => [o.book, o.opinion]),
    [[titleRef(book.title, book.authors), 'like']],
  );
  assert.equal((await nora('DELETE', `/api/me/picker/loved/${book.id}`)).status, 200);
  assert.equal((await nora('GET', '/api/me/taste')).body.opinions.length, 0);
  // A dislike it replaced comes back on Undo.
  assert.equal((await nora('PUT', `/api/me/opinions/${ref}`, { opinion: 'dislike' })).status, 200);
  assert.deepEqual((await nora('PUT', `/api/me/picker/loved/${book.id}`)).body, { prior: 'dislike' });
  assert.equal((await nora('DELETE', `/api/me/picker/loved/${book.id}?prior=dislike`)).status, 200);
  taste = (await nora('GET', '/api/me/taste')).body;
  assert.deepEqual(
    taste.opinions.map((o) => o.opinion),
    ['dislike'],
  );
  assert.equal((await nora('PUT', '/api/me/picker/loved/not-a-pool-book')).status, 400);
  assert.equal((await nora('DELETE', `/api/me/picker/loved/${book.id}?prior=meh`)).status, 400);
});

test('none of it crosses stoareads.com’s binding, and nothing here calls a model', () => {
  for (const [m, p] of [
    ['GET', '/api/me/picker'],
    ['PUT', '/api/me/picker/loved/spqr'],
    ['DELETE', '/api/me/picker/loved/spqr'],
  ])
    assert.equal(siteAllowed(m, p), false, `${m} ${p}`);
  const src = readFileSync(new URL('../src/picker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /fetch\(|ai\.js|jev|grok|rerank|anthropic/i);
});

test('the app wires the loved step: Continue goes there, and the route draws it', () => {
  const welcome = readFileSync(new URL('../public/welcome.js', import.meta.url), 'utf8');
  assert.match(welcome, /next: '\/welcome\/loved',/);
  assert.match(welcome, /export function welcomeLovedPage/);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(path === '\/welcome\/loved'\) return \(await welcomeMod\(\)\)\.welcomeLovedPage\(me, pages\);/);
  // WS-57: the old step stays until the new one is verified live.
  assert.match(app, /if \(path === '\/welcome\/rate'\) return \(await welcomeMod\(\)\)\.welcomeRatePage\(me, pages\);/);
});

test('G4: chosen genres go first, by each book’s genre; unknown genres are dropped', async () => {
  const page = nextCovers({ count: 12, genres: ['startups'] });
  const startups = POOL.filter((b) => b.genre === 'startups').length;
  assert.ok(startups > 0);
  for (const b of page.slice(0, Math.min(12, startups))) assert.equal(b.genre, 'startups', b.id);
  assert.ok(page.every((b) => 'genre' in b));
  // Genres win over subjects when both are sent.
  const both = nextCovers({ count: 1, genres: ['health'], subjects: ['history'] })[0];
  assert.equal(both.genre, 'health');
});

test('GET /api/me/picker?genres=: known genre ids lead, anything else is ignored', async () => {
  const { nora } = await reader();
  const { books } = (await nora('GET', '/api/me/picker?count=3&genres=health,romance,%3Cb%3E')).body;
  assert.equal(books.length, 3);
  assert.ok(
    books.every((b) => b.genre === 'health'),
    JSON.stringify(books.map((b) => b.genre)),
  );
  const junk = (await nora('GET', '/api/me/picker?count=3&genres=romance')).body.books;
  assert.equal(junk.length, 3, 'only unknown genres: any book, as with none');
});
