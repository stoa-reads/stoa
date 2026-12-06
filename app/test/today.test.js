// App UX sprint, PR 5: Home, today across your clubs. /api/me/today lists open votes you haven't
// cast and gatherings in the next two weeks you haven't answered, only from clubs you're in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';

const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;
const DAY = 864e5;

async function signUp(person, name, email) {
  const res = await person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', {
    name,
    email,
    password: 'a long password',
  });
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

async function clubs() {
  const t = setup({ env: HOSTED, now });
  const ana = await signUp(t.person, 'Ana', 'ana@example.test');
  await ana('POST', '/api/me/clubs', { clubName: 'Test Club', timezone: 'UTC' });
  const ben = await signUp(t.person, 'Ben', 'ben@example.test');
  await ben('POST', '/api/me/clubs', { clubName: 'Second Test Club', timezone: 'UTC' });
  const cat = await signUp(t.person, 'Cat', 'cat@example.test');
  await cat('POST', '/api/me/clubs', { clubName: 'Third Test Club', timezone: 'UTC' });
  // Ana joins Ben's club too; Cat's club is not hers.
  await ana('POST', '/api/join', { code: (await ben('GET', '/api/club')).body.club.inviteCode });
  return { ...t, ana, ben, cat };
}

const book = async (who, title) => (await who('POST', '/api/books', { title })).body.book;

test('To do: votes not yet cast and gatherings not yet answered, across your clubs and only yours', async () => {
  const { ana, ben, cat } = await clubs();
  // Ben's club: an open vote and a gathering in five days.
  const a = await book(ben, 'Test Book One');
  const b = await book(ben, 'Test Book Two');
  const vote = (await ben('POST', '/api/votes', { bookIds: [a.id, b.id] })).body.vote;
  const soon = (await ben('POST', '/api/gatherings', { title: 'Soon meeting', startsAt: now() + 5 * DAY })).body.gathering;
  await ben('POST', '/api/gatherings', { title: 'Far meeting', startsAt: now() + 40 * DAY });
  // Cat's club, which Ana isn't in: nothing of it may show.
  const c1 = await book(cat, 'Test Book Three');
  const c2 = await book(cat, 'Test Book Four');
  await cat('POST', '/api/votes', { bookIds: [c1.id, c2.id] });
  await cat('POST', '/api/gatherings', { title: 'Private meeting', startsAt: now() + 2 * DAY });

  const { items, reading } = (await ana('GET', '/api/me/today')).body;
  assert.deepEqual(reading, []);
  assert.deepEqual(
    items.map((i) => [i.kind, i.title, i.club]),
    [
      ['rsvp', 'Soon meeting', 'Second Test Club'],
      ['vote', 'What should we read next?', 'Second Test Club'],
    ],
  );
  const rsvp = items.find((i) => i.kind === 'rsvp');
  assert.equal(rsvp.path, `/gatherings/${soon.id}`);
  assert.equal(rsvp.current, true, 'Ana joined it last, so it is her open club');
  assert.ok(rsvp.memberId);
  assert.ok(!JSON.stringify(items).includes('Private meeting') && !JSON.stringify(items).includes('Third Test Club'));

  // Answering and voting take them off the list.
  await ana('PUT', `/api/gatherings/${soon.id}/rsvp`, { answer: 'going' });
  await ana('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [a.id, b.id] });
  assert.deepEqual((await ana('GET', '/api/me/today')).body.items, []);
});

test('reading now comes from your own books; signed out gets nothing', async () => {
  const { ana, person } = await clubs();
  await ana('POST', '/api/me/books', { title: 'Test Book Five', authors: ['Test Author'], shelf: 'reading' });
  assert.deepEqual(
    (await ana('GET', '/api/me/today')).body.reading.map((b) => b.title),
    ['Test Book Five'],
  );
  assert.equal((await person()('GET', '/api/me/today')).status, 401);
});

test('Home shows To do with one tap in, switching club when needed, and an empty state', () => {
  const lobby = readFileSync(new URL('../public/lobby.js', import.meta.url), 'utf8');
  const card = lobby.slice(lobby.indexOf('export function todayCard('), lobby.indexOf('export function memberHome('));
  assert.match(card, /api\('GET', '\/api\/me\/today'\)/);
  assert.match(card, /if \(item\.current\) return navigate\(item\.path\);/);
  assert.match(card, /api\('POST', '\/api\/me\/switch', \{ memberId: item\.memberId \}\);\s*location\.assign\(item\.path\);/);
  assert.match(card, /'Nothing to do\. You’re up to date\.'/);
  // Empty: the card goes on stoareads.app and the one site; only a club's own site keeps the line.
  assert.match(card, /if \(!shown\.length && !config\.home\) return box\.remove\(\);\s*list\.replaceChildren/);
  assert.match(card, /hidden: true/, 'the card starts hidden, so removing it moves nothing');
  assert.match(card, /config\.home \? items\.filter\(\(i\) => i\.current\) : items/, 'a club’s own address lists only that club');
  const home = lobby.slice(lobby.indexOf('export function memberHome('));
  // Your next book leads under the hero (SPEC-HOME §1), then your clubs and To do, before the rating strip.
  assert.ok(home.indexOf('homeBooks(navigate)') < home.indexOf('clubsCard(me'));
  assert.ok(home.indexOf('clubsCard(me') < home.indexOf('todayCard(me'));
  assert.ok(home.indexOf('todayCard(me') < home.indexOf('homeNudge(m'));
});
