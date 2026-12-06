import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { suggestHandle } from '../src/reading.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const PUB = { ...HOSTED, PUBLIC_SHELVES: 'on' }; // shelves public by default (Rowan, Nov 23 2026)
const now = () => 1_800_000_000_000; // 2027-01-15

async function signUp(person, body) {
  const res = await person({ origin: SITE })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

const DUNE = { title: 'Dune', authors: ['Frank Herbert'], year: 1965, openLibraryKey: '/works/OL893415W' };

test('an account with no club keeps its own books: want, reading and a log', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana Lima', email: 'ana@x.org' });

  const empty = (await ana('GET', '/api/me/books?page=1')).body;
  assert.deepEqual(empty.books, []);
  assert.equal(empty.reader.public, true, 'public by default (Rowan, Nov 23 2026); the switch is PUBLIC_DEFAULT');
  assert.equal(empty.reader.notice, true, 'with the one-time notice on stoareads.com');
  assert.equal(empty.reader.shareNotes, false, 'what you wrote stays yours until you show it');
  assert.equal(empty.reader.handle, 'ana-lima', 'a handle is suggested from the name');

  const dune = await ana('POST', '/api/me/books', DUNE);
  assert.equal(dune.status, 201, dune.text);
  assert.equal(dune.body.book.shelf, 'want');
  assert.match(dune.body.book.amazonUrl, /amazon/);
  const again = await ana('POST', '/api/me/books', { ...DUNE, shelf: 'reading' });
  assert.equal(again.status, 200, 'the same book moves instead of doubling');
  assert.equal(again.body.book.id, dune.body.book.id);
  assert.equal(again.body.book.shelf, 'reading');

  const a = (await ana('POST', '/api/me/books', { title: 'Middlemarch', authors: ['George Eliot'] })).body.book;
  const b = (await ana('POST', '/api/me/books', { title: 'The Wager', authors: ['David Grann'] })).body.book;
  const ordered = await ana('PUT', '/api/me/books/order', { ids: [b.id, a.id] });
  assert.deepEqual(
    ordered.body.books.filter((x) => x.shelf === 'want').map((x) => x.title),
    ['The Wager', 'Middlemarch'],
  );

  // Finishing a book puts it in the log, dated today unless you say when.
  const done = await ana('PATCH', `/api/me/books/${dune.body.book.id}`, {
    shelf: 'read',
    rating: 4.5,
    note: 'The spice must flow.\n\nSecond paragraph.',
  });
  assert.equal(done.status, 200, done.text);
  assert.equal(done.body.book.finishedOn, '2027-01-15');
  assert.equal(done.body.book.rating, 4.5);
  const dated = await ana('PATCH', `/api/me/books/${dune.body.book.id}`, { finishedOn: '2026-12-24' });
  assert.equal(dated.body.book.finishedOn, '2026-12-24');
  assert.equal((await ana('PATCH', `/api/me/books/${a.id}`, { rating: 7 })).status, 400);
  assert.equal((await ana('PATCH', `/api/me/books/${a.id}`, { shelf: 'read', finishedOn: '2030-01-01' })).status, 400);
  assert.equal((await ana('POST', '/api/me/books', { title: '' })).status, 400);

  // Added straight to the log.
  const old = await ana('POST', '/api/me/books', { title: 'Meditations', shelf: 'read', finishedOn: '2025-03-01' });
  assert.equal(old.body.book.finishedOn, '2025-03-01');

  const all = (await ana('GET', '/api/me/books')).body.books;
  assert.deepEqual(
    all.map((x) => [x.shelf, x.title]),
    [
      ['want', 'The Wager'],
      ['want', 'Middlemarch'],
      ['read', 'Dune'],
      ['read', 'Meditations'],
    ],
  );
  assert.equal((await ana('DELETE', `/api/me/books/${a.id}`)).status, 200);
  assert.equal((await ana('GET', '/api/me/books')).body.books.length, 3);
});

test('your page is public by default; notes and ratings stay yours unless you choose', async () => {
  const { person } = setup({ env: PUB, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  await ana('PATCH', '/api/me', { bio: 'Mostly history' });
  await ana('POST', '/api/me/books', { title: 'SPQR', shelf: 'read', rating: 5, note: 'Loved it' });
  const stranger = person();

  // Opening My Shelf makes the page: public, at a handle from the name, with the one-time notice owed.
  const mine = (await ana('GET', '/api/me/books?page=1')).body.reader;
  assert.equal(mine.notice, true);
  assert.equal((await ana('GET', '/api/me/reader')).body.reader.notice, true, 'until seen');
  assert.equal((await ana('PATCH', '/api/me/reader', { noticeSeen: true })).body.reader.notice, false);
  assert.equal((await ana('GET', '/api/me/books?page=1')).body.reader.notice, false, 'once only');
  assert.equal((await ana('GET', '/api/me/reader')).body.reader.public, true, 'seeing it changes nothing else');
  assert.equal(mine.handle, 'ana');
  assert.equal(mine.public, true);
  assert.equal(mine.url, 'https://stoa.test/@ana');
  const page = await stranger('GET', '/api/readers/ana');
  assert.equal(page.status, 200, page.text);
  assert.equal(page.body.reader.name, 'Ana');
  assert.equal(page.body.reader.bio, 'Mostly history');
  assert.equal(page.body.reader.own, false);
  assert.equal(page.body.reader.seenAs, 'public');
  assert.equal(page.body.books[0].title, 'SPQR');
  assert.equal(page.body.books[0].note, null, 'notes stay yours by default');
  // Your rating is yours alone (WS-36): your own view of the page has it, nobody else's does.
  assert.equal(page.body.books[0].rating, null);
  assert.ok(!/"rating":\d/.test(page.text), 'no rating anywhere on the page');
  const own = (await ana('GET', '/api/readers/ana')).body;
  assert.equal(own.books[0].rating, 5);
  assert.equal(own.books[0].note, 'Loved it');
  assert.ok(!JSON.stringify(page.body).includes('ana@x.org'), 'never the email');

  // Showing notes is a choice.
  const shown = await ana('PATCH', '/api/me/reader', { shareNotes: true });
  assert.equal(shown.body.reader.shareNotes, true);
  assert.equal((await stranger('GET', '/api/readers/ana')).body.books[0].note, 'Loved it');

  // A new handle keeps the page public.
  const saved = await ana('PATCH', '/api/me/reader', { handle: 'Ana-Lima' });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.reader.handle, 'ana-lima');
  assert.equal(saved.body.reader.public, true);
  assert.equal((await stranger('GET', '/api/readers/ana-lima')).status, 200);

  // Handles are unique and checked.
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' });
  assert.equal((await ben('PATCH', '/api/me/reader', { handle: 'ana-lima' })).status, 409);
  assert.equal((await ben('PATCH', '/api/me/reader', { handle: 'a!' })).status, 400);
  // Someone else can't touch Ana's books.
  const id = page.body.books[0].id;
  assert.equal((await ben('PATCH', `/api/me/books/${id}`, { note: 'mine now' })).status, 404);
  assert.equal((await ben('DELETE', `/api/me/books/${id}`)).status, 404);

  // Private: gone for strangers and for people outside her clubs; still hers to see.
  const priv = await ana('PATCH', '/api/me/reader', { public: false });
  assert.equal(priv.body.reader.public, false);
  assert.equal((await stranger('GET', '/api/readers/ana-lima')).status, 404);
  assert.equal((await ben('GET', '/api/readers/ana-lima')).status, 404);
  assert.equal((await ana('GET', '/api/readers/ana-lima')).body.reader.own, true);
});

test('a private shelf is still open to people who share a club', async () => {
  const { person, db } = setup({ env: PUB, now });
  const org = await signUp(person, { name: 'Org', email: 'org@x.org' });
  const code = (await org('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC' })).body.club.inviteCode;
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  await ana('POST', '/api/me/books', { title: 'SPQR', shelf: 'read', rating: 4, note: 'Dense' });
  await ana('POST', '/api/me/books', { title: 'Quit', shelf: 'dnf' });
  await ana('POST', '/api/join', { code });
  await ana('PATCH', '/api/me/reader', { handle: 'ana', public: false });
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' });

  const mate = await org('GET', '/api/readers/ana');
  assert.equal(mate.status, 200, mate.text);
  assert.equal(mate.body.reader.seenAs, 'club');
  assert.deepEqual(
    mate.body.books.map((b) => b.title),
    ['SPQR'],
    'did-not-finish stays hers',
  );
  assert.equal(mate.body.books[0].rating, null, 'never the rating');
  assert.equal(mate.body.books[0].note, null, 'never the note unless she shows it');
  assert.ok(!mate.text.includes('ana@x.org'));
  assert.equal((await ben('GET', '/api/readers/ana')).status, 404, 'not in her club');
  assert.equal((await person()('GET', '/api/readers/ana')).status, 404, 'not signed in');

  // The club's member page links to it.
  const anaId = (await ana('GET', '/api/me')).body.member.id;
  assert.equal((await org('GET', `/api/members/${anaId}`)).body.member.readerHandle, 'ana');

  assert.equal(mate.body.books[0].addedAt, null, 'what she read, not when she added it');

  // An account waiting to be erased has no page, for club mates too (Forge on #699).
  const anaReader = (await db.first("SELECT reader_id FROM members WHERE name = 'Ana' LIMIT 1")).reader_id;
  await db.run('INSERT INTO account_deletions (reader_id, requested_at, due_at, delete_clubs) VALUES (?, ?, ?, ?)', [
    anaReader,
    now(),
    now() + 1e9,
    '[]',
  ]);
  assert.equal((await org('GET', '/api/readers/ana')).status, 404);
  await db.run('DELETE FROM account_deletions WHERE reader_id = ?', [anaReader]);
  assert.equal((await org('GET', '/api/readers/ana')).status, 200);

  // Leaving the club closes it again.
  assert.equal((await ana('DELETE', `/api/members/${anaId}`)).status, 200);
  assert.equal((await org('GET', '/api/readers/ana')).status, 404);
});

test('two accounts with no club don’t share one: a private shelf stays theirs (Forge on #699)', async () => {
  const { person, db } = setup({ env: PUB, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' });
  await ana('PATCH', '/api/me/reader', { handle: 'ana', public: false });
  await ben('GET', '/api/me/books');
  const noClub = await db.all("SELECT 1 FROM members WHERE club_id = '' AND reader_id IS NOT NULL");
  assert.equal(noClub.length, 2, 'both are no-club accounts');
  assert.equal((await ben('GET', '/api/readers/ana')).status, 404);
});

test('only My Shelf and Settings make the page: Discover, imports and the delete-account page read without writing (Forge on #704)', async () => {
  const { person, db } = setup({ env: PUB, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  await ana('POST', '/api/me/books', { title: 'SPQR', shelf: 'read' });
  const plain = (await ana('GET', '/api/me/books')).body.reader;
  assert.equal(plain.saved, false, 'a plain read of the list makes nothing');
  assert.equal(plain.notice, false);
  assert.equal((await db.all('SELECT 1 FROM readers')).length, 0, 'no readers row from a background read');
  assert.equal((await person()('GET', `/api/readers/${plain.handle}`)).status, 404, 'so nobody can see a shelf yet');
  const shelf = (await ana('GET', '/api/me/books?page=1')).body.reader;
  assert.equal(shelf.saved, true);
  assert.equal(shelf.notice, true, 'made where the notice is drawn');
  assert.equal((await person()('GET', `/api/readers/${shelf.handle}`)).status, 200);

  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' });
  const settings = (await ben('GET', '/api/me/reader')).body.reader;
  assert.equal(settings.saved, true, 'Settings says who can see it, so it makes the page too');
  assert.equal(settings.public, true);
});

test('with the switch off, nothing is made public: a page is private until its member chooses', async () => {
  const { person, db } = setup({ env: { ...HOSTED, PUBLIC_SHELVES: 'off' }, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  const r = (await ana('GET', '/api/me/books?page=1')).body.reader;
  assert.equal(r.public, false);
  assert.equal(r.notice, false);
  assert.equal((await db.all('SELECT 1 FROM readers')).length, 0, 'no page made by a visit');
  assert.equal((await person()('GET', `/api/readers/${r.handle}`)).status, 404);
});

test('a private Stoa shows public pages only to people signed in to it', async () => {
  const { person } = setup({ env: { ...HOSTED, PRIVATE: 'true' }, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  await ana('PATCH', '/api/me/reader', { handle: 'ana', public: true });
  assert.equal((await person()('GET', '/api/readers/ana')).status, 404);
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' });
  assert.equal((await ben('GET', '/api/readers/ana')).status, 200);
});

test('your books follow you into clubs, and out of your last one', async () => {
  const { person, db } = setup({ env: { ...HOSTED, DELETE_GRACE_DAYS: '0' }, now });
  const org = await signUp(person, { name: 'Org', email: 'org@x.org' });
  const code = (await org('POST', '/api/me/clubs', { clubName: 'Porch', timezone: 'UTC' })).body.club.inviteCode;
  const other = (await person({ origin: SITE })('POST', '/api/accounts', { name: 'X', email: 'x@x.org' })).status;
  assert.equal(other, 201);

  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  await ana('POST', '/api/me/books', DUNE);
  await ana('POST', '/api/me/clubs', { clubName: 'Ana’s club', timezone: 'UTC' });
  assert.equal((await ana('GET', '/api/me/books')).body.books.length, 1, 'moving into a club keeps them');
  await ana('POST', '/api/join', { code });
  assert.equal((await ana('GET', '/api/me')).body.club.name, 'Porch');
  assert.equal((await ana('GET', '/api/me/books')).body.books.length, 1, 'a second membership shares them');
  // Search works for anyone signed in, club or not (here, Open Library is never reached).
  assert.equal((await ana('GET', '/api/books/search?q=a')).status, 400);

  // Club members see a public page from the member list.
  await ana('PATCH', '/api/me/reader', { handle: 'ana', public: true });
  const anaId = (await ana('GET', '/api/me')).body.member.id;
  assert.equal((await org('GET', `/api/members/${anaId}`)).body.member.readerHandle, 'ana');

  // Leaving one club of two: still in the other, books intact.
  assert.equal((await ana('DELETE', `/api/members/${anaId}`)).body.account, false);
  const bob = await signUp(person, { name: 'Bob', email: 'bob@x.org' });
  await bob('POST', '/api/me/books', { title: 'Beloved' });
  await bob('POST', '/api/join', { code });
  const bobId = (await bob('GET', '/api/me')).body.member.id;

  // Leaving your only club keeps you signed in to an account with no club, with your books.
  const left = await bob('DELETE', `/api/members/${bobId}`);
  assert.equal(left.status, 200, left.text);
  assert.equal(left.body.account, true);
  const after = (await bob('GET', '/api/me')).body;
  assert.equal(after.club, null);
  assert.equal(after.member.name, 'Bob');
  assert.deepEqual(
    (await bob('GET', '/api/me/books')).body.books.map((b) => b.title),
    ['Beloved'],
  );

  // Deleting the account erases the books with it.
  assert.equal((await bob('DELETE', '/api/me', { confirm: 'delete' })).status, 200);
  assert.equal((await db.all("SELECT 1 FROM reader_books WHERE title = 'Beloved'")).length, 0);
});

test('on a self-hosted Stoa, leaving still signs you out', async () => {
  const { person } = setup({ now });
  const { org, club } = await newClub(person);
  const code = (await org('GET', '/api/club')).body.club.inviteCode ?? club.inviteCode;
  const ana = person();
  const joined = await ana('POST', '/api/join', { code, name: 'Ana', email: 'ana@x.org' });
  assert.equal(joined.status, 201, joined.text);
  await ana('POST', '/api/me/books', { title: 'Beloved' });
  const res = await ana('DELETE', `/api/members/${joined.body.member.id}`);
  assert.equal(res.body.account, false);
  assert.equal((await ana('GET', '/api/me')).status, 401);
});

test('handles come from names', async () => {
  const { db } = setup({ now });
  assert.equal(await suggestHandle(db, 'Zoë Ó Briain', 'r1'), 'zoe-o-briain');
  assert.equal(await suggestHandle(db, 'Al', 'r1'), 'al-reads');
  assert.equal(await suggestHandle(db, '名前', 'r1'), 'reader');
});
