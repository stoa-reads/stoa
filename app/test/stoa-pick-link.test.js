import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

// W2-3: an organizer links a club book to the same book among Stoa's picks, one book at a time.
async function clubWithMember() {
  const { person, db } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  return { org, ana, db };
}
const add = async (who, book) => (await who('POST', '/api/books', book)).body.book;

test('an organizer is offered the matching pick, and confirming brings its questions', async () => {
  const { org, ana } = await clubWithMember();
  // Typed by hand, in another case and without the article's capital: still the same book.
  const book = await add(ana, { title: 'the remains of the day', authors: ['Kazuo  Ishiguro'] });
  assert.equal(book.pickId, null);
  assert.deepEqual(book.stoaQuestions, []);

  const seen = (await org('GET', `/api/books/${book.id}`)).body;
  const { questions, ...pick } = seen.stoaPick;
  assert.deepEqual(pick, {
    id: 'the-remains-of-the-day',
    title: 'The Remains of the Day',
    authors: ['Kazuo Ishiguro'],
  });
  // The organizer can read the questions before deciding.
  assert.equal(questions.length, 3);
  // Never linked just by looking.
  assert.equal(seen.book.pickId, null);
  // Members never get the offer, and can't link.
  assert.equal('stoaPick' in (await ana('GET', `/api/books/${book.id}`)).body, false);
  assert.equal((await ana('POST', `/api/books/${book.id}/stoa-pick`, { pickId: 'the-remains-of-the-day' })).status, 403);

  const linked = await org('POST', `/api/books/${book.id}/stoa-pick`, { pickId: 'the-remains-of-the-day' });
  assert.equal(linked.status, 200);
  assert.equal(linked.body.book.pickId, 'the-remains-of-the-day');
  assert.ok(linked.body.book.stoaQuestions.length > 0);
  // Once linked, no more offer, and a second link is refused.
  assert.equal('stoaPick' in (await org('GET', `/api/books/${book.id}`)).body, false);
  assert.equal((await org('POST', `/api/books/${book.id}/stoa-pick`, { pickId: 'the-remains-of-the-day' })).status, 409);
});

test('a different author, or a different pick id, gets no offer and no link', async () => {
  const { org } = await clubWithMember();
  const other = await add(org, { title: 'The Remains of the Day', authors: ['Someone Else'] });
  assert.equal('stoaPick' in (await org('GET', `/api/books/${other.id}`)).body, false);
  assert.equal((await org('POST', `/api/books/${other.id}/stoa-pick`, { pickId: 'the-remains-of-the-day' })).status, 409);

  const stoner = await add(org, { title: 'Stoner', authors: ['John Williams'] });
  assert.equal((await org('POST', `/api/books/${stoner.id}/stoa-pick`, { pickId: 'the-remains-of-the-day' })).status, 409);
  assert.equal((await org('POST', `/api/books/${stoner.id}/stoa-pick`, { pickId: 'stoner' })).status, 200);
});

test("another club's organizer can't see or link a club's book", async () => {
  const SITE = 'https://stoareads.com';
  const { person } = setup({ env: { SITE_URL: SITE, APP_URL: 'https://stoareads.app' } });
  const organizer = async (name, email, clubName) => {
    const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
      name,
      email,
      password: 'a long password',
    });
    const browser = person();
    await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
    await browser('POST', '/api/me/clubs', { clubName, timezone: 'UTC' });
    return browser;
  };
  const one = await organizer('Ana', 'ana@x.org', 'Night Owls');
  const two = await organizer('Ben', 'ben@x.org', 'Early Birds');
  const book = await add(one, { title: 'Stoner', authors: ['John Williams'] });
  assert.equal((await two('GET', `/api/books/${book.id}`)).status, 404);
  assert.equal((await two('POST', `/api/books/${book.id}/stoa-pick`, { pickId: 'stoner' })).status, 404);
  assert.equal((await two('POST', `/api/books/${book.id}/stoa-pick/decline`, { pickId: 'stoner' })).status, 404);
  assert.equal((await one('GET', `/api/books/${book.id}`)).body.stoaPick.id, 'stoner');
});

test('the offer says how many questions, shows them first, and has "Not this book"', async () => {
  const { readFileSync } = await import('node:fs');
  const shelf = readFileSync(new URL('../public/shelf.js', import.meta.url), 'utf8');
  assert.match(shelf, /`Stoa has \$\{count\} questions for `/);
  assert.match(shelf, /'See the questions'/);
  assert.match(shelf, /'Not this book'/);
  assert.match(shelf, /stoa-pick\/decline/);
  assert.match(shelf, /'Undo'/);
  assert.doesNotMatch(shelf, /localStorage/);
});

test('"Not this book" is one organizer tap, saved for the club, and the offer stays gone', async () => {
  const { org, ana } = await clubWithMember();
  const book = await add(ana, { title: 'Stoner', authors: ['John Williams'] });
  assert.equal((await org('GET', `/api/books/${book.id}`)).body.stoaPick.id, 'stoner');
  // Members can't decline for the club.
  assert.equal((await ana('POST', `/api/books/${book.id}/stoa-pick/decline`, { pickId: 'stoner' })).status, 403);
  assert.equal((await org('POST', `/api/books/${book.id}/stoa-pick/decline`, {})).status, 409);
  assert.equal((await org('POST', `/api/books/${book.id}/stoa-pick/decline`, { pickId: 'meditations' })).status, 409);
  const res = await org('POST', `/api/books/${book.id}/stoa-pick/decline`, { pickId: 'stoner' });
  assert.equal(res.status, 200, res.text);
  // Gone on reload, for this organizer and any other (it's on the book, not the device).
  assert.equal('stoaPick' in (await org('GET', `/api/books/${book.id}`)).body, false);
  // Doing it twice is fine; the book is unchanged otherwise.
  assert.equal((await org('POST', `/api/books/${book.id}/stoa-pick/decline`, { pickId: 'stoner' })).status, 200);
  const after = (await org('GET', `/api/books/${book.id}`)).body.book;
  assert.equal(after.pickId, null);
  assert.equal(after.title, 'Stoner');
  // Undo brings the offer back, and the book can still be linked.
  assert.equal((await ana('DELETE', `/api/books/${book.id}/stoa-pick/decline`)).status, 403);
  assert.equal((await org('DELETE', `/api/books/${book.id}/stoa-pick/decline`)).status, 200);
  assert.equal((await org('GET', `/api/books/${book.id}`)).body.stoaPick.id, 'stoner');
  assert.equal((await org('POST', `/api/books/${book.id}/stoa-pick`, { pickId: 'stoner' })).status, 200);
});

test("a linked book can't be declined", async () => {
  const { org, ana } = await clubWithMember();
  const book = await add(ana, { title: 'Stoner', authors: ['John Williams'] });
  assert.equal((await org('POST', `/api/books/${book.id}/stoa-pick`, { pickId: 'stoner' })).status, 200);
  assert.equal((await org('POST', `/api/books/${book.id}/stoa-pick/decline`, { pickId: 'stoner' })).status, 409);
});

test('linking a declined book is allowed, and it clears the decline', async () => {
  const { org, ana, db } = await clubWithMember();
  const book = await add(ana, { title: 'Stoner', authors: ['John Williams'] });
  assert.equal((await org('POST', `/api/books/${book.id}/stoa-pick/decline`, { pickId: 'stoner' })).status, 200);
  assert.equal((await db.first('SELECT pick_declined FROM books WHERE id = ?', [book.id])).pick_declined, 'stoner');
  // An organizer who changes their mind (another tab, or the API) can still link it on purpose.
  const res = await org('POST', `/api/books/${book.id}/stoa-pick`, { pickId: 'stoner' });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.book.pickId, 'stoner');
  assert.equal(res.body.book.stoaQuestions.length, 3);
  assert.equal((await org('GET', `/api/books/${book.id}`)).body.book.pickId, 'stoner');
  assert.equal((await db.first('SELECT pick_declined FROM books WHERE id = ?', [book.id])).pick_declined, null);
});
