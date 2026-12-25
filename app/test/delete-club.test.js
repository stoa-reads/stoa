import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;

// With a mailbox, they sign in from the welcome email, which proves the address; without one, from
// the link shown on screen, which doesn't.
async function signUp(person, body, sent) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const welcome = sent?.findLast((m) => [].concat(m.to).includes(body.email) && m.subject === 'Welcome to StoaReads');
  const url = welcome ? welcome.text.match(/https:\/\/\S+\/login\S*#\S+/)[0] : res.body.signInUrl;
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(url).hash.slice(1) })).status, 200);
  return browser;
}

// UX-042: someone who started a club alone deletes the club first, then can delete their account.
test('a club with only its organizer can be deleted, and the account stays with its own books', async () => {
  const { db, person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  await ana('POST', '/api/me/books', { title: 'Dune', authors: ['Frank Herbert'] });
  assert.equal((await ana('POST', '/api/me/clubs', { clubName: 'Club of One', timezone: 'UTC' })).status, 201);
  const clubId = (await ana('GET', '/api/me')).body.club.id;
  const book = (await ana('POST', '/api/books', { title: 'Sapiens' })).body.book;
  assert.ok((await ana('PUT', `/api/books/${book.id}/review`, { rating: 4, body: 'Good' })).status < 300);
  assert.equal((await ana('POST', '/api/posts', { on: 'club', body: 'Hello me' })).status, 201);

  // Still blocked from deleting the account while the club exists.
  assert.equal((await ana('DELETE', '/api/me', { confirm: 'delete' })).status, 409);

  const wrong = await ana('DELETE', '/api/club', { confirm: 'Club of Two' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error, /type its name/);

  const res = await ana('DELETE', '/api/club', { confirm: ' club of one ' });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.account, true);

  const me = (await ana('GET', '/api/me')).body;
  assert.equal(me.club, null, 'still signed in, to an account with no club');
  assert.equal(me.member.email, 'ana@x.org');
  assert.deepEqual(
    (await ana('GET', '/api/me/books')).body.books.map((b) => b.title),
    ['Dune'],
  );
  for (const table of ['clubs', 'books', 'posts', 'reviews'])
    assert.equal(
      (
        await db.first(
          `SELECT COUNT(*) AS n FROM ${table} WHERE ${table === 'clubs' ? 'id' : table === 'reviews' ? 'book_id' : 'club_id'} = ?`,
          [table === 'reviews' ? book.id : clubId],
        )
      ).n,
      0,
      table,
    );

  // And now the account itself can go.
  assert.equal((await ana('DELETE', '/api/me', { confirm: 'delete' })).status, 200);
});

const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' };

function mailbox() {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  return { sent, fetchImpl };
}

// the owner: organizers can delete a club that has other members too.
test('an organizer deletes a club with members: everyone keeps their account and is told', async () => {
  const { sent, fetchImpl } = mailbox();
  const { db, person } = setup({ env: { ...HOSTED, ...EMAIL }, now, fetchImpl });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  assert.equal((await ana('POST', '/api/me/clubs', { clubName: 'Porch Readers', timezone: 'UTC' })).status, 201);
  const club = (await ana('GET', '/api/club')).body.club;

  // Ben has no other club and his own books.
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' }, sent);
  await ben('POST', '/api/me/books', { title: 'Middlemarch', authors: ['George Eliot'] });
  assert.ok((await ben('POST', '/api/join', { code: club.inviteCode })).status < 300);
  // Cy is in another club too.
  const cy = await signUp(person, { name: 'Cy', email: 'cy@x.org' }, sent);
  // Dee signed up but never opened the welcome email, so that address is unproven and isn't told.
  const dee = await signUp(person, { name: 'Dee', email: 'dee@x.org' });
  assert.ok((await dee('POST', '/api/join', { code: club.inviteCode })).status < 300);
  assert.equal((await cy('POST', '/api/me/clubs', { clubName: 'Night Owls', timezone: 'UTC' })).status, 201);
  assert.ok((await cy('POST', '/api/join', { code: club.inviteCode })).status < 300);
  assert.equal((await cy('GET', '/api/me')).body.club.name, 'Porch Readers');

  const book = (await ben('POST', '/api/books', { title: 'Sapiens' })).body.book;
  assert.ok((await ben('PUT', `/api/books/${book.id}/review`, { rating: 4, body: 'Good' })).status < 300);
  assert.equal((await cy('POST', '/api/posts', { on: 'club', body: 'Hi all' })).status, 201);
  sent.length = 0;

  // Members can't delete it, and a wrong name is refused.
  assert.equal((await ben('DELETE', '/api/club', { confirm: 'Porch Readers' })).status, 403);
  assert.equal((await ana('DELETE', '/api/club', { confirm: 'Porch' })).status, 400);
  assert.equal((await ana('GET', '/api/club')).status, 200);

  const res = await ana('DELETE', '/api/club', { confirm: 'porch readers' });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.account, true);
  assert.equal(res.body.told, 2);

  assert.equal((await ana('GET', '/api/me')).body.club, null, 'Ana is signed in with no club');
  const benNow = (await ben('GET', '/api/me')).body;
  assert.equal(benNow.club, null, 'Ben is still signed in, with no club');
  assert.equal(benNow.member.email, 'ben@x.org');
  assert.deepEqual(
    (await ben('GET', '/api/me/books')).body.books.map((b) => b.title),
    ['Middlemarch'],
  );
  assert.equal((await cy('GET', '/api/me')).body.club.name, 'Night Owls', 'Cy lands in his other club');

  assert.equal((await db.first('SELECT COUNT(*) AS n FROM clubs WHERE id = ?', [club.id])).n, 0);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM members WHERE club_id = ?', [club.id])).n, 0);
  for (const table of ['books', 'posts'])
    assert.equal((await db.first(`SELECT COUNT(*) AS n FROM ${table} WHERE club_id = ?`, [club.id])).n, 0, table);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM reviews WHERE book_id = ?', [book.id])).n, 0);
  assert.equal((await person()('GET', `/api/invite/${club.inviteCode}`)).status, 404, 'the invite link is gone');

  assert.deepEqual(sent.map((m) => m.to[0] ?? m.to).sort(), ['ben@x.org', 'cy@x.org']);
  assert.match(sent[0].subject, /Porch Readers was deleted/);
  assert.match(sent[0].text, /Ana, an organizer, deleted Porch Readers on StoaReads\./);
  assert.match(sent[0].text, /account and your own books are still here/);
  assert.doesNotMatch(sent[0].text, /Reply to/, 'members’ addresses are never shared');
});

test('on a self-hosted Stoa, deleting the club signs everyone out', async () => {
  const { db, person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@x.org' });
  const res = await org('DELETE', '/api/club', { confirm: 'Porch Readers' });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.account, false);
  assert.equal(res.body.told, 0, 'no email set up, so no one is emailed');
  assert.equal((await ana('GET', '/api/me')).status, 401);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM members')).n, 0);
  assert.equal((await person()('GET', '/api/setup')).body.needsSetup, true, 'the Stoa can start a new club');
});

test('Club settings offers Delete the club to organizers, and Settings points a club of one there', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /deleteClub\(club\.club, club\.members\.length - 1\)/);
  assert.match(app, /Members who have signed in with a confirmed email are told you deleted it\./);
  assert.match(app, /'Type the club’s name to confirm'/);
  assert.match(app, /api\('DELETE', '\/api\/club', \{ confirm: name \}\)/);
  assert.match(app, /delete the club first, in `/);
  assert.match(app, /href: '\/club\/settings#delete-club'/);
  // Leave the club is hidden for a club of one, since it would only be refused.
  assert.match(app, /!lastOrganizer &&\s+!alone &&/);
});

// Follow-up to the PM review: a delete that fails part way changes nothing, not half the club.
test('deleting a club is all-or-nothing', async () => {
  const { db, person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana', email: 'ana@x.org' });
  assert.equal((await ana('POST', '/api/me/clubs', { clubName: 'Porch Readers', timezone: 'UTC' })).status, 201);
  const club = (await ana('GET', '/api/club')).body.club;
  const ben = await signUp(person, { name: 'Ben', email: 'ben@x.org' });
  assert.ok((await ben('POST', '/api/join', { code: club.inviteCode })).status < 300);
  await ana('POST', '/api/books', { title: 'Sapiens' });

  // The last statement of the delete fails, as a timeout or database error would.
  const batch = db.batch;
  db.batch = (writes) => batch([...writes, ['INSERT INTO no_such_table VALUES (1)', []]]);
  assert.equal((await ana('DELETE', '/api/club', { confirm: 'Porch Readers' })).status, 500);
  db.batch = batch;

  assert.equal((await ana('GET', '/api/club')).body.club.name, 'Porch Readers', 'the club is all still there');
  assert.equal((await ben('GET', '/api/me')).body.club.name, 'Porch Readers', 'Ben is still in it');
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM books WHERE club_id = ?', [club.id])).n, 1);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM members WHERE club_id = ''")).n, 0, 'no stray no-club copies');

  // And trying again works.
  assert.equal((await ana('DELETE', '/api/club', { confirm: 'Porch Readers' })).status, 200);
  assert.equal((await ben('GET', '/api/me')).body.club, null);
});
