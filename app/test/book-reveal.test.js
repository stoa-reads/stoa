// the owner, 23:14 UTC Nov 21: a newly read book's ratings and its place in the club ranking come out at once, as a
// surprise. The seal holds on the server (Forge): before an organizer's reveal a member gets no one else's rating, no
// average, no standing place and no wall average for that book; after it, all of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';

async function club() {
  const { person } = setup();
  const { org, club: c } = await newClub(person);
  const join = async (name) => {
    const p = person();
    assert.equal((await p('POST', '/api/join', { code: c.inviteCode, name })).status, 201);
    return p;
  };
  const [ana, ben, cleo] = [await join('Ana'), await join('Ben'), await join('Cleo')];
  const add = async (title) => (await org('POST', '/api/books', { title })).body.book;
  // Two past reads, added straight to the shelf: never sealed.
  const past = [await add('Sapiens'), await add('Thinking, Fast and Slow')];
  for (const b of past) await org('PATCH', `/api/books/${b.id}`, { status: 'read' });
  // The club's new pick: up next, then read.
  const fresh = await add('The Beginning of Infinity');
  await org('PATCH', `/api/books/${fresh.id}`, { status: 'up_next' });
  await org('PATCH', `/api/books/${fresh.id}`, { status: 'read' });
  for (const [p, stars] of [
    [ana, 5],
    [ben, 4],
    [cleo, 3],
  ]) {
    assert.equal((await p('PUT', `/api/books/${fresh.id}/review`, { rating: stars })).status, 200);
    await p('PUT', `/api/books/${past[0].id}/review`, { rating: 4 });
    await p('PUT', '/api/rankings/mine', { ranking: [fresh.id, past[0].id, past[1].id] });
  }
  return { org, ana, ben, cleo, fresh, past };
}

test('a book the club picks is sealed; a past read added straight to the shelf is not', async () => {
  const { ana, fresh, past } = await club();
  const wall = (await ana('GET', '/api/wall')).body.books;
  assert.equal(wall.find((b) => b.id === fresh.id).ratingsSealed, true);
  assert.equal(wall.find((b) => b.id === past[0].id).ratingsSealed, false);
  assert.equal(wall.find((b) => b.id === past[0].id).average, 4);
});

test('before the reveal a member gets no one else’s rating, no average, no place and no wall average', async () => {
  const { ana, fresh } = await club();
  const reviews = (await ana('GET', `/api/books/${fresh.id}/reviews`)).body;
  assert.equal(reviews.sealed, true);
  assert.equal(reviews.average, null);
  assert.equal(reviews.ratings, 3);
  assert.equal(reviews.mine.rating, 5);
  assert.deepEqual(
    reviews.reviews.filter((r) => r.member.name !== 'Ana').map((r) => r.rating),
    [],
  );
  assert.equal(JSON.stringify(reviews).includes('"rating":4'), false);
  assert.equal(JSON.stringify(reviews).includes('"rating":3'), false);

  const wall = (await ana('GET', '/api/wall')).body.books.find((b) => b.id === fresh.id);
  assert.equal(wall.average, null);

  const standing = (await ana('GET', '/api/rankings')).body;
  assert.ok(standing.results.length, 'three lists: the standing shows');
  assert.equal(
    standing.results.some((r) => r.bookId === fresh.id),
    false,
  );
});

test('organizers don’t see it early either, and only an organizer can reveal', async () => {
  const { org, ben, fresh } = await club();
  const asOrg = (await org('GET', `/api/books/${fresh.id}/reviews`)).body;
  assert.equal(asOrg.average, null);
  assert.equal(
    asOrg.reviews.some((r) => r.rating !== null),
    false,
  );
  const preview = (await org('GET', '/api/rankings')).body;
  assert.equal(
    preview.results.some((r) => r.bookId === fresh.id),
    false,
  );
  assert.equal((await ben('POST', `/api/books/${fresh.id}/reveal`)).status, 403);
  assert.equal((await ben('GET', `/api/books/${fresh.id}/reviews`)).body.sealed, true);
});

test('the reveal brings out every rating, the average and its place, all at once', async () => {
  const { org, ana, fresh } = await club();
  const revealed = await org('POST', `/api/books/${fresh.id}/reveal`);
  assert.equal(revealed.status, 200);
  assert.equal(revealed.body.sealed, false);
  assert.ok(revealed.body.revealedAt);
  assert.equal((await org('POST', `/api/books/${fresh.id}/reveal`)).status, 409);

  const reviews = (await ana('GET', `/api/books/${fresh.id}/reviews`)).body;
  assert.equal(reviews.sealed, false);
  assert.equal(reviews.average, 4);
  assert.deepEqual(reviews.reviews.map((r) => r.rating).sort(), [3, 4, 5]);
  assert.equal((await ana('GET', '/api/wall')).body.books.find((b) => b.id === fresh.id).average, 4);
  const standing = (await ana('GET', '/api/rankings')).body;
  assert.deepEqual(standing.results.find((r) => r.bookId === fresh.id).place, 1);
  assert.equal(standing.results.find((r) => r.bookId === fresh.id).average, 4);
});

test('the club export keeps a sealed book’s ratings sealed until the reveal, but for your own', async () => {
  const { org, fresh, past } = await club();
  await org('PUT', `/api/books/${fresh.id}/review`, { rating: 2 });
  const sealed = (await org('GET', '/api/club/export')).body.reviews.filter((r) => r.bookId === fresh.id);
  assert.equal(sealed.length, 4);
  const mine = sealed.filter((r) => r.rating !== null);
  assert.deepEqual(
    mine.map((r) => r.rating),
    [2],
  );
  assert.equal(sealed.filter((r) => r.ratingSealed).length, 3);
  const before = (await org('GET', '/api/club/export')).body.reviews.filter((r) => r.bookId === past[0].id);
  assert.equal(
    before.every((r) => r.rating === 4 && !r.ratingSealed),
    true,
  );
  await org('POST', `/api/books/${fresh.id}/reveal`);
  const after = (await org('GET', '/api/club/export')).body.reviews.filter((r) => r.bookId === fresh.id);
  assert.deepEqual(after.map((r) => r.rating).sort(), [2, 3, 4, 5]);
  assert.equal(
    after.some((r) => r.ratingSealed),
    false,
  );
});

test('a revealed ranking leaves a still-sealed book out of everyone else’s list', async () => {
  const { org, ana, fresh } = await club();
  await org('POST', '/api/rankings/release');
  const data = (await ana('GET', '/api/rankings')).body;
  for (const l of data.lists) {
    if (l.mine) assert.ok(l.ranking.includes(fresh.id), 'your own list keeps it');
    else assert.equal(l.ranking.includes(fresh.id), false);
  }
  assert.equal(
    data.results.some((r) => r.bookId === fresh.id),
    false,
  );
});

test('the book page and the shelf say the ratings are sealed, and organizers get the reveal', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const talk = read('../public/talk.js');
  assert.match(talk, /Sealed until the reveal/);
  assert.match(talk, /Reveal ratings and ranking/);
  assert.match(talk, /Members see it the moment you reveal it\./);
  assert.match(talk, /\$\{ordinal\(r\.place\)\} of \$\{results\.length\} in the club ranking/);
  assert.match(talk, /api\('POST', `\/api\/books\/\$\{book\.id\}\/reveal`\)/);
  assert.match(talk, /Your club sees your rating at the reveal\./);
  assert.match(read('../public/club-shelf3.js'), /book\.ratingsSealed/);
  assert.match(read('../public/rankings.js'), /joins' : 'join'\} the ranking when its ratings are revealed/);
});
