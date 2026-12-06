import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setup } from './helpers.js';
import { SUGGEST_WRITES } from '../src/my-clubs.js';

// P1 #2 (SPEC-MY-SHELF-AND-CLUBS §3a, §3b, §3e): the caller's clubs from Discover and a book page. Every route acts
// on one of the caller's own memberships, never switches the club they have open, and says nothing about anyone else.

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;

async function signUp(person, body) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

/** Org runs Porch. Ben runs "Ben’s club" and is a member of Porch (open now). Ana is only in Porch. */
async function world() {
  const s = setup({ env: HOSTED, now });
  const org = await signUp(s.person, { name: 'Org', email: 'org@x.org' });
  const code = (await org('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC' })).body.club.inviteCode;
  const ben = await signUp(s.person, { name: 'Ben Okafor', email: 'ben@x.org' });
  await ben('POST', '/api/me/clubs', { clubName: 'Ben’s club', timezone: 'UTC' });
  assert.equal((await ben('POST', '/api/join', { code })).status, 201);
  const ana = await signUp(s.person, { name: 'Ana Lee', email: 'ana@x.org' });
  assert.equal((await ana('POST', '/api/join', { code })).status, 201);
  const clubs = async (p) => (await p('GET', '/api/me/clubs-reading')).body.clubs;
  const of = async (p, name) => (await clubs(p)).find((c) => c.club === name);
  return { ...s, org, ben, ana, clubs, of };
}

const openClub = async (p) => (await p('GET', '/api/me')).body.club.name;

test('clubs-reading lists each of the caller’s clubs by name, private, with nothing about anyone else', async () => {
  const { ben, ana, org, clubs, person } = await world();
  // Something about other members exists to leak: Ana nominates in Porch, Org starts a round and Ana picks in it.
  await ana('POST', '/api/books', { title: 'Ana’s secret pick', authors: ['A. Writer'] });
  const round = (await org('POST', '/api/club/rounds', { theme: 'A biography' })).body.round;
  await ana('PUT', `/api/club/rounds/${round.id}/pick`, { book: { title: 'Ana’s round book', authors: ['B'] } });

  const res = await ben('GET', '/api/me/clubs-reading');
  assert.equal(res.status, 200);
  const list = res.body.clubs;
  assert.deepEqual(
    list.map((c) => c.club),
    ['Ben’s club', 'Porch'],
  );
  const porch = list[1];
  assert.deepEqual(Object.keys(porch).sort(), [
    'choosing',
    'club',
    'clubId',
    'image',
    'memberId',
    'next',
    'reading',
    'round',
    'voteId',
  ]);
  assert.deepEqual(porch.round, { id: round.id, theme: 'A biography', picked: false });
  assert.equal(porch.reading, null);
  assert.equal(porch.choosing, true);
  const text = JSON.stringify(list);
  for (const leak of ['Ana', 'secret', 'round book', 'Org', 'count', 'members']) assert.ok(!text.includes(leak), leak);

  const raw = await ben.raw('GET', '/api/me/clubs-reading', undefined, { cookie: ben.cookie() });
  assert.equal(raw.headers.get('cache-control'), 'private, no-store');
  assert.equal((await person()('GET', '/api/me/clubs-reading')).status, 401);
  assert.equal((await ben('POST', '/api/me/clubs-reading', {})).status, 405);
  assert.deepEqual(
    (await clubs(ana)).map((c) => c.club),
    ['Porch'],
  );
});

test('suggest puts the book on another club’s shelf without switching clubs; a repeat is a 409 naming the club', async () => {
  const { ben, of, db } = await world();
  const mine = await of(ben, 'Ben’s club');
  const res = await ben('POST', '/api/me/suggest', {
    memberId: mine.memberId,
    book: { title: 'The Beginning of Infinity', authors: ['David Deutsch'] },
  });
  assert.equal(res.status, 201, res.text);
  assert.deepEqual(Object.keys(res.body).sort(), ['bookId', 'club', 'verb']);
  assert.equal(res.body.club, 'Ben’s club');
  assert.equal(res.body.verb, 'suggested');
  const row = await db.first('SELECT club_id, status, nominated_by FROM books WHERE id = ?', [res.body.bookId]);
  assert.deepEqual({ ...row }, { club_id: mine.clubId, status: 'nominated', nominated_by: mine.memberId });
  assert.equal(await openClub(ben), 'Porch', 'the open club never changes');

  const again = await ben('POST', '/api/me/suggest', { memberId: mine.memberId, book: { title: 'the beginning of infinity ' } });
  assert.equal(again.status, 409);
  assert.deepEqual(again.body, { error: 'That book is already on the shelf.', club: 'Ben’s club' });
  assert.equal((await ben('POST', '/api/me/suggest', { memberId: mine.memberId })).status, 400);
  assert.equal((await ben('GET', '/api/me/suggest')).status, 405);
});

test('another person’s membership id, or none, is never accepted', async () => {
  const { ben, ana, of } = await world();
  const anas = await of(ana, 'Porch');
  const bens = await of(ben, 'Ben’s club');
  const book = { title: 'Seeing Like a State', authors: ['James C. Scott'] };
  for (const memberId of [anas.memberId, bens.clubId, 'nope']) {
    const res = await ben('POST', '/api/me/suggest', { memberId, book });
    assert.equal(res.status, 404, memberId);
    assert.equal(res.body.error, 'That club isn’t one of yours');
  }
  assert.equal((await ana('POST', '/api/me/suggest', { memberId: bens.memberId, book })).status, 404);
  assert.equal((await ben('POST', '/api/me/suggest', { book })).status, 400);
  assert.equal((await ana('PUT', '/api/me/rounds/pick', { memberId: bens.memberId, book })).status, 404);
  assert.equal((await ana('DELETE', '/api/me/suggest/abc', { memberId: bens.memberId })).status, 404);
});

test('Undo takes back only the caller’s own suggestion, and only before the club takes it up', async () => {
  const { ben, ana, of, db } = await world();
  const porchBen = await of(ben, 'Porch');
  const porchAna = await of(ana, 'Porch');
  const suggest = async (title) =>
    (await ben('POST', '/api/me/suggest', { memberId: porchBen.memberId, book: { title, authors: ['X'] } })).body.bookId;

  const first = await suggest('The Structure of Scientific Revolutions');
  assert.equal((await ana('DELETE', `/api/me/suggest/${first}`, { memberId: porchAna.memberId })).status, 404, 'not Ana’s');
  const undo = await ben('DELETE', `/api/me/suggest/${first}`, { memberId: porchBen.memberId });
  assert.equal(undo.status, 200);
  assert.equal(await db.first('SELECT 1 FROM books WHERE id = ?', [first]), null);
  assert.equal((await ben('DELETE', `/api/me/suggest/${first}`, { memberId: porchBen.memberId })).status, 404);

  // On a vote's ballot: the club has it now.
  const a = await suggest('Gödel, Escher, Bach');
  const b = await suggest('The Selfish Gene');
  await db.run("INSERT INTO votes (id, club_id, title, book_ids, status, created_at) VALUES ('v1', ?, 'Next', ?, 'closed', 1)", [
    porchBen.clubId,
    JSON.stringify([a, b]),
  ]);
  const taken = await ben('DELETE', `/api/me/suggest/${a}`, { memberId: porchBen.memberId });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error, 'The club has already taken this one up');
  // Moved on from a nomination: the same.
  const c = await suggest('Thinking, Fast and Slow');
  await db.run("UPDATE books SET status = 'up_next' WHERE id = ?", [c]);
  assert.equal((await ben('DELETE', `/api/me/suggest/${c}`, { memberId: porchBen.memberId })).status, 409);
});

test('suggestions are capped per account per hour, across clubs', async () => {
  const { ben, of } = await world();
  const ids = [(await of(ben, 'Porch')).memberId, (await of(ben, 'Ben’s club')).memberId];
  for (let i = 0; i < SUGGEST_WRITES; i++) {
    const res = await ben('POST', '/api/me/suggest', { memberId: ids[i % 2], book: { title: `Book ${i}` } });
    assert.equal(res.status, 201, res.text);
  }
  assert.equal((await ben('POST', '/api/me/suggest', { memberId: ids[0], book: { title: 'One more' } })).status, 429);
});

test('"Make this my pick" sets the caller’s pick in another club’s open round, without switching', async () => {
  const { ben, org, of } = await world();
  const porch = await of(ben, 'Porch');
  const book = { title: 'The Power Broker', authors: ['Robert A. Caro'] };
  // Ben has his own club open; Porch has no round yet.
  await ben('POST', '/api/me/switch', { memberId: (await of(ben, 'Ben’s club')).memberId });
  const none = await ben('PUT', '/api/me/rounds/pick', { memberId: porch.memberId, book });
  assert.equal(none.status, 409);
  assert.equal(none.body.error, 'That club has no round open now');

  const round = (await org('POST', '/api/club/rounds', { theme: 'A biography' })).body.round;
  const res = await ben('PUT', '/api/me/rounds/pick', { memberId: porch.memberId, book });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.round.id, round.id);
  assert.equal(res.body.round.mine.book.title, 'The Power Broker');
  assert.equal(await openClub(ben), 'Ben’s club', 'the open club never changes');
  assert.deepEqual((await of(ben, 'Porch')).round, { id: round.id, theme: 'A biography', picked: true });
  assert.equal((await org('GET', '/api/club/round')).body.round.count.picked, 1);
  assert.equal((await ben('POST', '/api/me/rounds/pick', { memberId: porch.memberId, book })).status, 405);
});

test('nothing here posts, emails, logs a body or calls a model', async () => {
  const { ben, of, db } = await world();
  const porch = await of(ben, 'Porch');
  await ben('POST', '/api/me/suggest', { memberId: porch.memberId, book: { title: 'Antifragile' } });
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM posts')).n, 0);
  const src = await readFile(new URL('../src/my-clubs.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /console\.|fetch\(|sendEmail|env\.AI|OPENROUTER|XAI/);
});

test('where says which of the caller’s own clubs already have a title up for a pick, and nothing else', async () => {
  const { ben, ana, of, person } = await world();
  const mine = await of(ben, 'Ben’s club');
  const porch = await of(ben, 'Porch');
  const where = async (p, title) => p('GET', `/api/me/suggest/where?title=${encodeURIComponent(title)}`);
  assert.deepEqual((await where(ben, 'Seeing Like a State')).body, { memberIds: [] });
  await ana('POST', '/api/books', { title: 'Seeing Like a State', authors: ['James C. Scott'] });
  await ben('POST', '/api/me/suggest', { memberId: mine.memberId, book: { title: 'Seeing like a state' } });
  const res = await where(ben, '  seeing like a STATE ');
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body), ['memberIds']);
  assert.deepEqual(res.body.memberIds.sort(), [mine.memberId, porch.memberId].sort());
  // Ana is only in Porch: her answer names her own membership only.
  assert.deepEqual((await where(ana, 'Seeing Like a State')).body, { memberIds: [(await of(ana, 'Porch')).memberId] });
  assert.equal((await where(ben, ' ')).status, 400);
  assert.equal((await where(ben, 'x'.repeat(201))).status, 400);
  assert.equal((await person()('GET', '/api/me/suggest/where?title=x')).status, 401);
  assert.equal((await ben('POST', '/api/me/suggest/where', {})).status, 405);
});

test('a Stoa book suggested with the cover its search row draws is stored, cover and all (Vera, live pass on #712)', async () => {
  const { coverSrc } = await import('../public/discover/cover-box.js');
  const { storedCoverUrl } = await import('../src/covers.js');
  const { ben, of } = await world();
  const porch = await of(ben, 'Porch');
  for (const [title, token, stored] of [
    ['Atomic Habits', '12345678', 'https://covers.openlibrary.org/b/id/12345678-M.jpg'],
    ['Deep Work', 'g2:AbCdEfGh12', 'https://books.google.com/books/content?id=AbCdEfGh12&printsec=frontcover&img=1&zoom=1'],
  ]) {
    const res = await ben('POST', '/api/me/suggest', { memberId: porch.memberId, book: { title, coverUrl: coverSrc(token) } });
    assert.equal(res.status, 201, title);
    assert.equal(storedCoverUrl(coverSrc(token)), stored, title);
  }
  // Anything else is still refused.
  const bad = await ben('POST', '/api/me/suggest', {
    memberId: porch.memberId,
    book: { title: 'Elsewhere', coverUrl: 'https://example.com/cover.jpg' },
  });
  assert.equal(bad.status, 400);
});

test('a curly title and a straight one are the same book: where marks it and a second suggestion is a 409 (Vera, #721)', async () => {
  const { ben, of } = await world();
  const porch = await of(ben, 'Porch');
  const where = async (title) => ben('GET', `/api/me/suggest/where?title=${encodeURIComponent(title)}`);
  const first = await ben('POST', '/api/me/suggest', {
    memberId: porch.memberId,
    book: { title: "23 Things They Don't Tell You About Capitalism", openLibraryKey: '/works/OL1W' },
  });
  assert.equal(first.status, 201);
  assert.deepEqual((await where('23 Things They Don’t Tell You About Capitalism')).body, { memberIds: [porch.memberId] });
  // Curly, with no Open Library key (or another one): still the same book on this club's shelf.
  const again = await ben('POST', '/api/me/suggest', {
    memberId: porch.memberId,
    book: { title: '23 Things They Don’t Tell You About Capitalism' },
  });
  assert.equal(again.status, 409);
  const quoted = await ben('POST', '/api/me/suggest', { memberId: porch.memberId, book: { title: '“Surely You’re Joking”' } });
  assert.equal(quoted.status, 201);
  assert.deepEqual((await where('"Surely You\'re Joking"')).body, { memberIds: [porch.memberId] });
  // Two spaces inside are the same title as one (Vera, #712).
  const spaced = await ben('POST', '/api/me/suggest', { memberId: porch.memberId, book: { title: 'Don’t  Panic' } });
  assert.equal(spaced.status, 201);
  assert.equal((await ben('POST', '/api/me/suggest', { memberId: porch.memberId, book: { title: "Don't Panic" } })).status, 409);
  assert.deepEqual((await where('Don’t   Panic')).body, { memberIds: [porch.memberId] });
});
