// Links already in people's inboxes point at stoareads.app (notify.js APP_URL, and the request's own address for
// sign-in and invite emails). With one site on, every one of them must still land on its own page on stoareads.com,
// with its token, query and item kept, for good: those emails never change (Atlas, 12:27 UTC Nov 14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { clubOfItem, oneRescue } from '../src/one-rescue.js';
import { oneSitePage } from '../public/routes.js';

const ENV = { APP_URL: 'https://stoareads.app', SITE_URL: 'https://stoareads.com', ONE_SITE: 'on' };
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';

async function world() {
  const { db, person } = setup({ env: {} });
  const { org, club } = await newClub(person);
  const book = (await org('POST', '/api/books', { title: 'Meditations' })).body.book;
  const other = (await org('POST', '/api/books', { title: 'Letters from a Stoic' })).body.book;
  const v = (await org('POST', '/api/votes', { title: 'Spring pick', bookIds: [book.id, other.id] })).body.vote;
  const g = (await org('POST', '/api/gatherings', { bookId: book.id, place: 'Porch', startsAt: 1_800_100_000_000 })).body
    .gathering;
  // No session on stoareads.app: since one site, people sign in on stoareads.com.
  const go = async (path) => {
    const req = new Request(new URL(path, 'https://stoareads.app'));
    const res = await oneRescue(req, ENV, new URL(req.url), { owner: clubOfItem(db) });
    assert.equal(res?.status, 302, path);
    return res.headers.get('location');
  };
  return { db, club, book, g, v, go };
}

test('an emailed gathering, vote or book link lands on that item on stoareads.com, with no session on .app', async () => {
  const { club, book, g, v, go } = await world();
  assert.ok(v?.id, 'the vote opened');
  assert.equal(await go(`/gatherings/${g.id}`), `https://stoareads.com/clubs/${club.id}/gatherings/${g.id}`);
  // The reminder's #before is the browser's to keep: it never reaches the Worker, and a Location without one keeps it.
  assert.equal(await go(`/votes/${v.id}`), `https://stoareads.com/clubs/${club.id}/votes/${v.id}`);
  assert.equal(await go(`/books/${book.id}`), `https://stoareads.com/clubs/${club.id}/books/${book.id}`);
  assert.equal(
    await go(`/gatherings/${g.id}?from=email`),
    `https://stoareads.com/clubs/${club.id}/gatherings/${g.id}?from=email`,
  );
  // An id that names nothing still goes to the reader's clubs, never a 404 or someone else's club.
  assert.equal(await go('/gatherings/Nope123456'), 'https://stoareads.com/clubs');
  assert.equal(await go('/votes/Nope123456'), 'https://stoareads.com/clubs');
});

test('every other address an email carries keeps its path, query and token on stoareads.com', async () => {
  const { club, go } = await world();
  for (const path of [
    `/unsubscribe/${TOKEN}?kind=gatherings`,
    `/unsubscribe/${TOKEN}?kind=rsvp`,
    `/unsubscribe/${TOKEN}?kind=announcements`,
    `/unsubscribe/${TOKEN}?kind=votes`,
    '/settings',
    '/login',
    '/login?to=%2Fclubs',
    '/login/link',
    '/reset-password',
    '/confirm-email',
    `/join/${club.inviteCode}`,
  ]) {
    assert.equal(await go(path), `https://stoareads.com${path}`, path);
    assert.ok(oneSitePage(new URL(path, 'https://x').pathname), `${path} is a page stoareads.com shows`);
  }
  // The announcement's link is the app's home, which is stoareads.com's home.
  assert.equal(await go('/'), 'https://stoareads.com/');
});

test('the item lookup reads only the three emailed kinds, by exact id', async () => {
  const { db, club, g } = await world();
  const owner = clubOfItem(db);
  assert.equal(await owner(`/gatherings/${g.id}`), club.id);
  for (const p of ['/members/x', '/club', '/gatherings/new', `/gatherings/${g.id}/x`, "/gatherings/x' OR 1=1", '/shelf'])
    assert.equal(await owner(p), null, p);
});
