import { test } from 'node:test';
import { runAccountErasure } from '../src/account-delete.js';
import assert from 'node:assert/strict';
import { newClub, setup } from './helpers.js';
import { GROUP_REASON_CODES, MIN_SHARING, clubProfile, groupSafe, readerProfile, titleRef } from '../src/signals.js';

// Fixtures only: made-up readers and books, never real members.
const NOW = 1_800_000_000_000;
const DAY = 864e5;
// The engine's subject lookup, for the books in these tests.
const TOPIC = {
  'w:1491': 'history',
  'w:the-gene': 'science',
  'w:guns-germs': 'history',
  'w:the-road-to-serfdom': 'economics',
  [titleRef('Meditations', ['Marcus Aurelius'])]: 'philosophy',
  [titleRef('The Body', ['Bill Bryson'])]: 'science',
  [titleRef('SPQR', ['Mary Beard'])]: 'history',
  [titleRef('Seeing Like a State', ['James C. Scott'])]: 'politics',
};
const topicOf = (ref) => TOPIC[ref] || null;

async function club() {
  let t = NOW;
  const s = setup({ now: () => t });
  const { org } = await newClub(s.person);
  const code = (await org('GET', '/api/club')).body.club.inviteCode;
  const join = async (name) => {
    const p = s.person();
    const res = await p('POST', '/api/join', { code, name, email: `${name.toLowerCase()}@example.com` });
    assert.equal(res.status, 201, res.text);
    return p;
  };
  const readerOf = async (p) => {
    await p('GET', '/api/me/books');
    const me = (await p('GET', '/api/me')).body;
    const row = await s.db.first('SELECT reader_id, club_id FROM members WHERE id = ?', [me.member?.id ?? me.id]);
    return row;
  };
  return { ...s, org, join, readerOf, later: (ms) => (t += ms) };
}

const count = async (db, table, readerId) =>
  (await db.first(`SELECT COUNT(*) AS n FROM ${table} WHERE reader_id = ?`, [readerId])).n;

test('shown and opened are kept as their own kinds and never raise a topic or a book', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  const res = await org('POST', '/api/me/signals', {
    events: [
      { kind: 'shown', book: 'w:1491', surface: 'for-you', recId: 'rec1' },
      { kind: 'shown', book: 'w:1491', surface: 'for-you' },
      { kind: 'opened', book: 'w:1491', surface: 'for-you' },
    ],
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.recorded, 3);
  const p = await readerProfile(db, r, { now: NOW, topicOf });
  assert.deepEqual(p.topics, {});
  assert.deepEqual(p.books, {});
  assert.deepEqual(p.exposure['w:1491'], { shown: 2, opened: 1, lastShown: NOW });
  assert.equal((await org('GET', '/api/me/taste')).body.events.shown, 2);
});

test('bad events are refused: unknown kind, made-up book key, too many at once', async () => {
  const { org } = await club();
  for (const events of [
    [{ kind: 'liked', book: 'w:1491' }],
    [{ kind: 'shown', book: 'https://evil.example/' }],
    [{ kind: 'shown', book: 'w:1491', surface: '<script>' }],
    Array.from({ length: 51 }, () => ({ kind: 'shown', book: 'w:1491' })),
    [],
  ])
    assert.equal((await org('POST', '/api/me/signals', { events })).status, 400);
  assert.equal((await org('POST', '/api/me/signals', { events: [{ kind: 'shown', book: 'w:1491' }] })).status, 200);
});

test('a finished book with no opinion counts for less than a liked one; an opinion wins over stars', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  await org('POST', '/api/me/books', { title: 'Meditations', authors: ['Marcus Aurelius'], shelf: 'read' });
  await org('POST', '/api/me/books', { title: 'The Body', authors: ['Bill Bryson'], shelf: 'read', rating: 5 });
  const body = titleRef('The Body', ['Bill Bryson']);
  let p = await readerProfile(db, r, { now: NOW, topicOf });
  assert.ok(p.topics.science > p.topics.philosophy, JSON.stringify(p.topics));
  assert.ok(p.exclude.includes(body));
  // Five stars, but the reader says they disliked it: the opinion decides.
  assert.equal(
    (await org('PUT', `/api/me/opinions/${encodeURIComponent(body)}`, { opinion: 'dislike', reasons: ['too_light'] })).status,
    200,
  );
  p = await readerProfile(db, r, { now: NOW, topicOf });
  assert.ok(p.topics.science < 0, JSON.stringify(p.topics));
  assert.equal(p.style.too_light, 1);
});

test('changing an opinion replaces it and clearing one deletes the row', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  await org('PUT', '/api/me/opinions/w:1491', { opinion: 'like', reasons: ['research'] });
  await org('PUT', '/api/me/opinions/w:1491', { opinion: 'dislike' });
  const rows = await db.all('SELECT opinion FROM reader_opinions WHERE reader_id = ?', [r]);
  assert.deepEqual(
    rows.map((x) => x.opinion),
    ['dislike'],
  );
  assert.equal((await org('DELETE', '/api/me/opinions/w:1491')).status, 200);
  assert.equal(await count(db, 'reader_opinions', r), 0);
  assert.equal((await org('PUT', '/api/me/opinions/w:1491', { opinion: 'love' })).status, 400);
  assert.equal((await org('PUT', '/api/me/opinions/w:1491', { opinion: 'like', reasons: ['vibes'] })).status, 400);
});

test('each dismiss reason means something different', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  await org('PUT', '/api/me/dismissals/w:1491', { reason: 'not_now' });
  await org('PUT', '/api/me/dismissals/w:the-gene', { reason: 'not_interested_topic', topic: 'science' });
  await org('PUT', '/api/me/dismissals/w:guns-germs', { reason: 'read_already' });
  await org('PUT', '/api/me/dismissals/w:the-road-to-serfdom', { reason: 'too_academic' });
  assert.equal((await org('PUT', '/api/me/dismissals/w:x', { reason: 'not_interested_topic', topic: 'fiction' })).status, 400);
  assert.equal((await org('PUT', '/api/me/dismissals/w:x', { reason: 'meh' })).status, 400);
  const p = await readerProfile(db, r, { now: NOW, topicOf });
  assert.deepEqual(p.snoozed, [{ book: 'w:1491', until: NOW + 30 * DAY }]);
  assert.ok(!p.exclude.includes('w:1491'), 'not now only snoozes');
  assert.ok(p.exclude.includes('w:guns-germs'));
  assert.equal(p.topics.history, undefined, 'read already is no topic penalty');
  assert.equal(p.topics.science, -0.5);
  assert.equal(p.topics.economics, undefined, 'a style reason never touches a topic');
  assert.ok(!p.exclude.includes('w:the-road-to-serfdom'));
  assert.equal(p.style.too_academic, 1);
  // After 30 days the snooze is over.
  assert.deepEqual((await readerProfile(db, r, { now: NOW + 31 * DAY, topicOf })).snoozed, []);
  await org('DELETE', '/api/me/dismissals/w:the-gene');
  assert.equal((await readerProfile(db, r, { now: NOW, topicOf })).topics.science, undefined);
});

test('topic settings: more and less are subjects only, never both, and explore and personalize are switches', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  const res = await org('PATCH', '/api/me/taste', { more: ['history', 'science'], less: ['science', 'religion'], explore: true });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.body, {
    more: ['history'],
    less: ['science', 'religion'],
    moreGenres: ['history'],
    lessGenres: ['science', 'religion'],
    explore: true,
    personalize: true,
    tune: { era: 0, depth: 0, length: 0 },
  });
  assert.equal((await org('PATCH', '/api/me/taste', { more: ['romance'] })).status, 400);
  assert.equal((await org('PATCH', '/api/me/taste', { explore: 'yes' })).status, 400);
  const p = await readerProfile(db, r, { now: NOW, topicOf });
  assert.deepEqual(p.topics, { history: 1, science: -1, religion: -1 });
  assert.equal(p.explore, true);
});

test('with personalisation off, no new events are kept', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  await org('PATCH', '/api/me/taste', { personalize: false });
  const res = await org('POST', '/api/me/signals', { events: [{ kind: 'shown', book: 'w:1491' }] });
  assert.equal(res.body.recorded, 0);
  assert.equal(await count(db, 'reader_events', r), 0);
  assert.equal((await readerProfile(db, r, { now: NOW, topicOf })).personalize, false);
});

test('reset deletes this reader’s events, opinions, dismissals and topic settings, and nobody else’s; books stay', async () => {
  const { org, join, db, readerOf } = await club();
  const ana = await join('Ana');
  const mine = (await readerOf(org)).reader_id;
  const hers = (await readerOf(ana)).reader_id;
  for (const p of [org, ana]) {
    await p('POST', '/api/me/signals', { events: [{ kind: 'opened', book: 'w:1491' }] });
    await p('PUT', '/api/me/opinions/w:1491', { opinion: 'like' });
    await p('PUT', '/api/me/dismissals/w:the-gene', { reason: 'not_now' });
    await p('PATCH', '/api/me/taste', { more: ['history'] });
    await p('POST', '/api/me/books', { title: 'SPQR', authors: ['Mary Beard'], shelf: 'read' });
  }
  assert.equal((await org('POST', '/api/me/taste/reset')).status, 200);
  for (const t of ['reader_events', 'reader_opinions', 'reader_dismissals']) {
    assert.equal(await count(db, t, mine), 0, t);
    assert.equal(await count(db, t, hers), 1, t);
  }
  // Topic settings are emptied, not the switches (next test); hers are untouched.
  const more = async (r) => (await db.first('SELECT more FROM reader_taste WHERE reader_id = ?', [r])).more;
  assert.equal(await more(mine), '[]');
  assert.equal(await more(hers), '["history"]');
  assert.equal(await count(db, 'reader_books', mine), 1);
});

test('signed out, every signal path asks you to sign in', async () => {
  const { person } = await club();
  const anon = person();
  for (const [m, p, b] of [
    ['POST', '/api/me/signals', { events: [{ kind: 'shown', book: 'w:1491' }] }],
    ['GET', '/api/me/taste'],
    ['POST', '/api/me/taste/reset', {}],
    ['PUT', '/api/me/opinions/w:1491', { opinion: 'like' }],
    ['PATCH', '/api/me/club-taste', { share: true }],
  ])
    assert.equal((await anon(m, p, b)).status, 401, p);
});

test('club profile: what the club can see always counts; members’ leanings only once three share', async () => {
  const s = await club();
  const { org, join, db, readerOf } = s;
  const { club_id: clubId } = await readerOf(org);
  const people = [org, await join('Ana'), await join('Ben'), await join('Cy')];
  // The club read SPQR together, and someone has pitched Seeing Like a State.
  const insert = (title, authors, status) =>
    db.run('INSERT INTO books (id, club_id, title, authors, status, nominated_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      title,
      clubId,
      title,
      JSON.stringify(authors),
      status,
      'someone',
      NOW,
    ]);
  await insert('SPQR', ['Mary Beard'], 'read');
  await insert('Seeing Like a State', ['James C. Scott'], 'nominated');
  for (const p of people) await p('PATCH', '/api/me/taste', { more: ['science'] });

  let c = await clubProfile(db, clubId, { now: NOW, topicOf });
  assert.equal(c.topics.history, 0.5);
  assert.equal(c.topics.politics, 0.2);
  assert.equal(c.topics.science, undefined, 'nobody has shared yet');
  assert.ok(c.exclude.includes(titleRef('SPQR', ['Mary Beard'])));
  assert.equal(c.sharedMembers, `fewer than ${MIN_SHARING}`);
  assert.ok(!c.reasonCodes.includes('members_lean_topic'));

  for (const p of people.slice(0, 2)) assert.equal((await p('PATCH', '/api/me/club-taste', { share: true })).status, 200);
  c = await clubProfile(db, clubId, { now: NOW, topicOf });
  assert.equal(c.topics.science, undefined, 'two sharing is not enough');

  await people[2]('PATCH', '/api/me/club-taste', { share: true });
  c = await clubProfile(db, clubId, { now: NOW, topicOf });
  assert.equal(c.sharedMembers, 3);
  assert.ok(c.topics.science > 0);
  assert.ok(c.reasonCodes.includes('members_lean_topic'));
  assert.ok(c.reasonCodes.every((r) => GROUP_REASON_CODES.includes(r)));
});

test('one very busy member can’t outweigh the others in the club profile', async () => {
  const { org, join, db, readerOf } = await club();
  const { club_id: clubId } = await readerOf(org);
  const quiet = [await join('Ana'), await join('Ben')];
  // The organizer logs 40 history books and likes them all; the other two each want a bit more science.
  for (let i = 0; i < 40; i++) {
    const ref = `w:history-${i}`;
    TOPIC[ref] = 'history';
    await org('PUT', `/api/me/opinions/${ref}`, { opinion: 'like' });
  }
  for (const p of quiet) await p('PATCH', '/api/me/taste', { more: ['science'] });
  for (const p of [org, ...quiet]) await p('PATCH', '/api/me/club-taste', { share: true });
  const c = await clubProfile(db, clubId, { now: NOW, topicOf });
  assert.ok(c.topics.history <= 1 / 3 + 1e-9, `history ${c.topics.history}`);
  assert.ok(c.topics.science >= c.topics.history, JSON.stringify(c.topics));
});

test('a club profile carries nothing about any one member', async () => {
  const { org, join, db, readerOf } = await club();
  const { club_id: clubId } = await readerOf(org);
  const people = [org, await join('Ana'), await join('Ben')];
  for (const p of people) {
    await p('PATCH', '/api/me/club-taste', { share: true });
    await p('PUT', '/api/me/opinions/w:1491', { opinion: 'dislike', reasons: ['biased'] });
    await p('PUT', '/api/me/dismissals/w:the-gene', { reason: 'not_interested_topic', topic: 'science' });
    await p('POST', '/api/me/books', { title: 'Meditations', authors: ['Marcus Aurelius'], shelf: 'read', note: 'PRIVATE-NOTE' });
  }
  const c = await clubProfile(db, clubId, { now: NOW, topicOf });
  const ids = (await db.all('SELECT id, reader_id, name, email FROM members WHERE club_id = ?', [clubId])).flatMap((m) => [
    m.id,
    m.reader_id,
    m.name,
    m.email,
  ]);
  const flat = JSON.stringify(c);
  for (const secret of [...ids, 'PRIVATE-NOTE', 'biased', 'not_interested_topic', 'w:1491', 'w:the-gene'])
    assert.ok(!flat.includes(secret), `club profile leaks ${secret}`);
});

test('group explanations may use only group-safe reasons', () => {
  assert.equal(groupSafe(['club_read_similar', { code: 'public_evidence' }]), true);
  assert.equal(groupSafe(['matches_request', 'stoa_pick']), true);
  assert.equal(groupSafe(['members_lean_topic', 'member_disliked']), false);
  assert.equal(groupSafe('club_read_similar'), false);
});

test('closing an account’s last membership erases its signals too', async () => {
  const { org, join, db, readerOf } = await club();
  const ana = await join('Ana');
  const { reader_id: r } = await readerOf(ana);
  await ana('PUT', '/api/me/opinions/w:1491', { opinion: 'like' });
  await ana('POST', '/api/me/signals', { events: [{ kind: 'shown', book: 'w:1491' }] });
  const del = await ana('DELETE', '/api/me', { confirm: 'delete' });
  assert.ok([200, 204].includes(del.status), del.text);
  // Kept through the 7-day grace, then erased by the daily job (account-delete.js).
  assert.equal(await count(db, 'reader_opinions', r), 1);
  await runAccountErasure(db, { now: NOW + 8 * 864e5 });
  for (const t of ['reader_events', 'reader_opinions']) assert.equal(await count(db, t, r), 0, t);
  assert.ok(org);
});

test('reset keeps the personalise and explore switches the reader set', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  await org('PATCH', '/api/me/taste', { more: ['history'], less: ['science'], explore: true, personalize: false });
  await org('PATCH', '/api/me/club-taste', { share: true });
  assert.equal((await org('POST', '/api/me/taste/reset')).status, 200);
  const t = (await org('GET', '/api/me/taste')).body;
  assert.deepEqual([t.more, t.less, t.explore, t.personalize, t.shareWithClub], [[], [], true, false, true]);
  const p = await readerProfile(db, r, { now: NOW, topicOf });
  assert.equal(p.personalize, false);
  assert.deepEqual(p.topics, {});
});

test('a save from a Discover row is recorded as "saved", with its surface, and none when learning is off', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  for (const surface of ['discover', 'discover-ask', 'next-for-you', 'home', 'pick-sheet']) {
    const res = await org('POST', '/api/me/signals', { events: [{ kind: 'saved', book: 'p:sapiens', surface }] });
    assert.equal(res.status, 200, res.text);
  }
  const rows = await db.all('SELECT kind, surface FROM reader_events WHERE reader_id = ? ORDER BY surface', [r]);
  assert.deepEqual(
    rows.map((x) => `${x.kind}:${x.surface}`),
    ['saved:discover', 'saved:discover-ask', 'saved:home', 'saved:next-for-you', 'saved:pick-sheet'],
  );
  assert.equal((await org('PATCH', '/api/me/taste', { personalize: false })).status, 200);
  await org('POST', '/api/me/signals', { events: [{ kind: 'saved', book: 'p:sapiens', surface: 'discover' }] });
  assert.equal(await count(db, 'reader_events', r), 5);
});

test('the preferences page gets real titles: a pick by its BOOKS.md title, a book of yours by its own; a catalog id gets none', async () => {
  const { org } = await club();
  await org('POST', '/api/me/books', { title: 'The Body', authors: ['Bill Bryson'], shelf: 'read' });
  await org('PUT', `/api/me/opinions/${encodeURIComponent('t:the-body|bill-bryson')}`, { opinion: 'like' });
  await org('PUT', '/api/me/opinions/p:meditations', { opinion: 'like' });
  await org('PUT', '/api/me/dismissals/w:the-road-to-serfdom-hayek', { reason: 'read_already' });
  const t = (await org('GET', '/api/me/taste')).body;
  const name = Object.fromEntries([...t.opinions, ...t.dismissals].map((x) => [x.book, x.name]));
  assert.deepEqual(name, {
    't:the-body|bill-bryson': 'The Body, Bill Bryson',
    'p:meditations': 'Meditations, Marcus Aurelius',
    'w:the-road-to-serfdom-hayek': null,
  });
});

test('Undo takes back only the newest save of that book, and only for that reader', async () => {
  const { org, db, readerOf } = await club();
  const { reader_id: r } = await readerOf(org);
  const save = () => org('POST', '/api/me/signals', { events: [{ kind: 'saved', book: 'p:sapiens', surface: 'discover' }] });
  await save();
  await save();
  await org('POST', '/api/me/signals', { events: [{ kind: 'shown', book: 'p:sapiens' }] });
  assert.equal((await org('DELETE', '/api/me/signals/saved/p%3Asapiens')).status, 200);
  const kinds = (await db.all('SELECT kind FROM reader_events WHERE reader_id = ? ORDER BY kind', [r])).map((x) => x.kind);
  assert.deepEqual(kinds, ['saved', 'shown']);
  assert.equal((await org('DELETE', '/api/me/signals/saved/not-a-key')).status, 400);
});

test('a malformed escape in a book key is a 400 on all three DELETE routes, not a 500 (Sage, #170)', async () => {
  const { org } = await club();
  for (const path of ['/api/me/signals/saved/p%E0%A4%A', '/api/me/opinions/p%E0%A4%A', '/api/me/dismissals/%zz']) {
    const res = await org('DELETE', path);
    assert.equal(res.status, 400, path);
  }
});

test('a mangled cookie or a malformed path escape never turns into a server error', async () => {
  const { readCookie } = await import('../src/auth.js');
  const req = (cookie) => new Request('https://x.test/', { headers: { cookie } });
  assert.equal(readCookie(req('stoa_session=%E0%A4%A'), 'stoa_session'), null);
  assert.equal(readCookie(req('stoa_session=abc%20d'), 'stoa_session'), 'abc d');
  assert.equal(
    readCookie(req('stoa_session=%E0%A4%A; stoa_session=good'), 'stoa_session'),
    'good',
    'a later valid one still counts',
  );
  const { shareFor } = await import('../src/share.js');
  const { db } = setup();
  const card = await shareFor(db, 'https://x.test/club/%E0%A4%A');
  assert.ok(card.title);
});
