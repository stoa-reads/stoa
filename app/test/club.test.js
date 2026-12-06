import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.js';
import { setup, newClub } from './helpers.js';

test('setup creates the club and its first organizer, once', async () => {
  const { person } = setup();
  const anon = person();
  assert.deepEqual((await anon('GET', '/api/setup')).body, { needsSetup: true, needsToken: false });
  const { org, club, me } = await newClub(person);
  assert.equal(club.name, 'Porch Readers');
  assert.match(club.inviteCode, /^[A-Za-z0-9]{12}$/);
  assert.equal(me.role, 'organizer');
  assert.equal(me.email, 'rowan@example.com');
  assert.equal((await org('GET', '/api/me')).body.member.name, 'Rowan');
  assert.equal((await anon('GET', '/api/setup')).body.needsSetup, false);
  assert.equal((await anon('POST', '/api/setup', { clubName: 'Again', timezone: 'UTC', name: 'X' })).status, 409);
});

test('session cookies are HttpOnly, SameSite=Lax and Secure on https', async () => {
  const { person } = setup();
  const org = person();
  const res = await org('POST', '/api/setup', { clubName: 'C', timezone: 'UTC', name: 'A' });
  assert.match(res.setCookie, /^stoa_session=[A-Za-z0-9]{32}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
});

test('a setup code is required when SETUP_TOKEN is set', async () => {
  const { person } = setup({ env: { SETUP_TOKEN: 'open-sesame' } });
  const p = person();
  const body = { clubName: 'C', timezone: 'UTC', name: 'A' };
  assert.equal((await p('POST', '/api/setup', body)).status, 403);
  assert.equal((await p('POST', '/api/setup', { ...body, setupToken: 'open-sesame' })).status, 201);
});

test('setup checks its input', async () => {
  const { person } = setup();
  const p = person();
  assert.equal((await p('POST', '/api/setup', { clubName: '', timezone: 'UTC', name: 'A' })).body.error, 'Club name is required');
  assert.equal(
    (await p('POST', '/api/setup', { clubName: 'C', timezone: 'Mars/Olympus', name: 'A' })).body.error,
    'Unknown time zone',
  );
  assert.equal((await p('POST', '/api/setup', { clubName: 'C', timezone: 'UTC', name: 'A', email: 'nope' })).status, 400);
});

test('writes must be JSON', async () => {
  const { db } = setup();
  const res = await handleApi(
    new Request('https://stoa.test/api/join', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'code=x',
    }),
    db,
  );
  assert.equal(res.status, 415);
});

test('people join with the invite link, and a new link retires the old one', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  assert.deepEqual((await ana('GET', `/api/invite/${club.inviteCode}`)).body, {
    club: { name: 'Porch Readers', tagline: null, image: null },
    members: 1,
    organizer: 'Rowan', // C2 (Juno's audit): who runs it, what it reads and when it next meets
    reading: null,
    next: null,
    startedBy: 'Rowan', // F13 (club-e2e): a club of one says who started it
  });
  const joined = await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  assert.equal(joined.status, 201);
  assert.equal(joined.body.member.role, 'member');
  assert.equal(joined.body.club.inviteCode, undefined, 'members do not see the invite code in their club');

  const rotated = await org('POST', '/api/club/invite');
  assert.notEqual(rotated.body.club.inviteCode, club.inviteCode);
  assert.equal((await person()('POST', '/api/join', { code: club.inviteCode, name: 'Late' })).status, 404);
  assert.equal((await person()('GET', `/api/invite/${club.inviteCode}`)).status, 404);
  assert.equal((await ana('POST', '/api/club/invite')).status, 403);
});

test('an email can only belong to one member', async () => {
  const { person } = setup();
  const { club } = await newClub(person);
  const res = await person()('POST', '/api/join', { code: club.inviteCode, name: 'Copy', email: 'rowan@example.com' });
  assert.equal(res.status, 409);
});

test('members see each other, but only organizers and the member see emails', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' });
  const asAna = (await ana('GET', '/api/club')).body.members;
  assert.deepEqual(
    asAna.map((m) => [m.name, m.role, m.email]),
    [
      ['Rowan', 'organizer', undefined],
      ['Ana', 'member', 'ana@example.com'],
    ],
  );
  const asOrg = (await org('GET', '/api/club')).body.members;
  assert.equal(asOrg.find((m) => m.name === 'Ana').email, 'ana@example.com');
  assert.equal((await person()('GET', '/api/club')).status, 401);
});

test('members edit their own profile', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  const photo = 'data:image/png;base64,iVBORw0KGgo=';
  const res = await org('PATCH', '/api/me', {
    bio: 'Reads history on the porch.',
    currentlyReading: 'Meditations',
    topics: ['History', 'Philosophy', 'History', ' '],
    photo,
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.member.currentlyReading, 'Meditations');
  assert.deepEqual(res.body.member.topics, ['History', 'Philosophy']);
  assert.equal(res.body.member.photo, photo);
  assert.equal(res.body.member.name, 'Rowan', 'fields left out are kept');
  assert.equal((await org('PATCH', '/api/me', { photo: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400);
  assert.equal((await org('PATCH', '/api/me', { name: '' })).status, 400);
});

test('organizers manage roles, and the club always keeps an organizer', async () => {
  const { person } = setup();
  const { org, club, me } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;

  assert.equal((await ana('PATCH', `/api/members/${me.id}`, { role: 'member' })).status, 403);
  assert.equal((await org('PATCH', `/api/members/${me.id}`, { role: 'member' })).status, 409);
  assert.equal((await org('DELETE', `/api/members/${me.id}`)).status, 409);
  assert.equal((await org('PATCH', `/api/members/${anaId}`, { role: 'admin' })).status, 400);
  assert.equal((await org('PATCH', `/api/members/${anaId}`, { role: 'organizer' })).body.member.role, 'organizer');
  assert.equal((await ana('POST', '/api/club/invite')).status, 200, 'co-organizers can do organizer things');
  assert.equal((await org('PATCH', `/api/members/${me.id}`, { role: 'member' })).body.member.role, 'member');
});

test('removing a member signs them out', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;
  assert.equal((await org('DELETE', `/api/members/${anaId}`)).status, 200);
  assert.equal((await ana('GET', '/api/me')).status, 401);
});

test('members can leave', async () => {
  const { person } = setup();
  const { club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;
  const res = await ana('DELETE', `/api/members/${anaId}`);
  assert.equal(res.status, 200);
  assert.match(res.setCookie, /Max-Age=0/);
});

test('leaving keeps your reviews and posts; deleting your account erases them', async () => {
  // Erased in the request: the grace path is test/account-delete.test.js.
  const { person, db } = setup({ env: { DELETE_GRACE_DAYS: '0' } });
  const { org, club } = await newClub(person);
  const join = async (name) => {
    const p = person();
    const id = (await p('POST', '/api/join', { code: club.inviteCode, name, email: `${name}@example.com` })).body.member.id;
    return { p, id };
  };
  const ana = await join('ana');
  const ben = await join('ben');
  const book = (await ana.p('POST', '/api/books', { title: 'Meditations', pitch: 'Short and calm' })).body.book;
  const other = (await org('POST', '/api/books', { title: 'Sapiens' })).body.book;
  const write = async ({ p }) => {
    await p('PUT', `/api/books/${book.id}/review`, { rating: 4, body: 'Loved it' });
    const post = (await p('POST', '/api/posts', { on: 'club', body: 'Hello all' })).body.post;
    await org('POST', '/api/posts', { on: 'club', body: 'Welcome!', parentId: post.id });
    await org('PUT', `/api/posts/${post.id}/reactions`, { emoji: '👍' });
    return post;
  };
  await write(ana);
  await write(ben);
  const g = (await org('POST', '/api/gatherings', { title: 'Spring', startsAt: 1_800_000_000_000 + 864e5, hostMemberId: ben.id }))
    .body.gathering;
  await ben.p('PUT', `/api/gatherings/${g.id}/rsvp`, { answer: 'going' });
  const vote = (await org('POST', '/api/votes', { title: 'Next', bookIds: [book.id, other.id] })).body.vote;
  await ben.p('PUT', `/api/votes/${vote.id}/ballot`, { ranking: [book.id, other.id] });
  const count = async (sql, id) => (await db.first(sql, [id])).n;

  // Ana leaves: what she wrote stays.
  assert.equal((await ana.p('DELETE', `/api/members/${ana.id}`)).status, 200);
  assert.equal(await count('SELECT COUNT(*) AS n FROM reviews WHERE member_id = ?', ana.id), 1);
  assert.equal(await count('SELECT COUNT(*) AS n FROM posts WHERE member_id = ?', ana.id), 1);

  // Ben deletes his account: it has to be meant, then it's all gone.
  assert.equal((await ben.p('DELETE', '/api/me', {})).status, 400);
  const res = await ben.p('DELETE', '/api/me', { confirm: 'delete' });
  assert.equal(res.status, 200);
  assert.match(res.setCookie, /Max-Age=0/);
  assert.equal((await ben.p('GET', '/api/me')).status, 401);
  for (const table of [
    'members WHERE id',
    'reviews WHERE member_id',
    'posts WHERE member_id',
    'rsvps WHERE member_id',
    'ballots WHERE member_id',
    'sessions WHERE member_id',
  ])
    assert.equal(await count(`SELECT COUNT(*) AS n FROM ${table} = ?`, ben.id), 0, table);
  assert.equal(await count('SELECT COUNT(*) AS n FROM gatherings WHERE host_member_id = ?', ben.id), 0, 'no longer the host');
  // The replies under his post go with it; Ana's conversation is untouched.
  const posts = (await org('GET', '/api/posts?on=club')).body.posts;
  assert.equal(posts.length, 1);
  assert.equal(posts[0].body, 'Hello all');
  // The club keeps the book Ana nominated, and the gathering.
  assert.equal((await org('GET', `/api/books/${book.id}`)).status, 200);
  assert.equal((await org('GET', `/api/gatherings/${g.id}`)).status, 200);
});

test('the last organizer cannot delete their account', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  assert.equal((await org('DELETE', '/api/me', { confirm: 'delete' })).status, 409);
  assert.equal((await org('GET', '/api/me')).status, 200);
});

test('sign-in links work once and expire after a week', async () => {
  let t = 1_800_000_000_000;
  const { person } = setup({ now: () => t });
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' })).body.member.id;

  const link = (await org('POST', `/api/members/${anaId}/login-link`)).body.url;
  assert.match(link, /^https:\/\/stoa\.test\/login#[A-Za-z0-9]{32}$/);
  const token = link.split('#')[1];
  const phone = person();
  const signedIn = await phone('POST', '/api/login', { token });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.member.name, 'Ana');
  assert.equal((await phone('GET', '/api/me')).body.member.id, anaId);
  assert.equal((await person()('POST', '/api/login', { token })).status, 400, 'used once');

  const old = (await ana('POST', `/api/members/${anaId}/login-link`)).body.url.split('#')[1];
  t += 8 * 24 * 60 * 60 * 1000;
  assert.equal((await person()('POST', '/api/login', { token: old })).status, 400, 'expired');

  const ben = person();
  await ben('POST', '/api/join', { code: club.inviteCode, name: 'Ben' });
  assert.equal((await ben('POST', `/api/members/${anaId}/login-link`)).status, 403, "members can't make links for others");
});

test('logging out ends the session', async () => {
  const { person } = setup();
  const { org } = await newClub(person);
  await org('POST', '/api/logout');
  assert.equal((await org('GET', '/api/me')).status, 401);
});

test('email sign-in sends a link only to members, and answers the same either way', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response('{}', { status: 200 });
  };
  const { person } = setup({ env: { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' }, fetchImpl });
  await newClub(person);
  const p = person();
  assert.deepEqual((await p('POST', '/api/login/email', { email: 'ROWAN@example.com' })).body, { ok: true });
  assert.deepEqual((await p('POST', '/api/login/email', { email: 'stranger@example.com' })).body, { ok: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.resend.com/emails');
  assert.deepEqual(sent[0].body.to, ['rowan@example.com']);
  const token = sent[0].body.text.match(/login#([A-Za-z0-9]{32})/)[1];
  assert.equal((await person()('POST', '/api/login', { token })).status, 200);
});

test('email sign-in is a 404 when email is not set up', async () => {
  const { person } = setup();
  await newClub(person);
  assert.equal((await person()('POST', '/api/login/email', { email: 'rowan@example.com' })).status, 404);
});

test('organizers edit the club and its welcome note', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  assert.equal((await ana('PATCH', '/api/club', { welcome: 'Hi' })).status, 403);
  const res = await org('PATCH', '/api/club', { name: 'Books & Bourbon', welcome: 'We meet quarterly. Bring a question.' });
  assert.equal(res.body.club.name, 'Books & Bourbon');
  assert.equal((await ana('GET', '/api/club')).body.club.welcome, 'We meet quarterly. Bring a question.');
  assert.equal((await org('PATCH', '/api/club', { welcome: '' })).body.club.welcome, null);
  // Markdown is kept as written, with room for a longer note (up to 2000 characters).
  const md = `# When we meet\n\n- **Quarterly**, Sundays\n- Bring a question\n\n${'x'.repeat(1900)}`;
  assert.equal((await org('PATCH', '/api/club', { welcome: md })).body.club.welcome, md);
  assert.equal((await org('PATCH', '/api/club', { welcome: 'x'.repeat(2001) })).status, 400);
});

test('a removed member can be kept out, and the invite looks expired to them', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  const anaId = (await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' })).body.member.id;
  const bo = person();
  const boId = (await bo('POST', '/api/join', { code: club.inviteCode, name: 'Bo', email: 'bo@example.com' })).body.member.id;

  assert.equal((await org('DELETE', `/api/members/${anaId}`, { block: true })).status, 200);
  const again = await person()('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ANA@example.com' });
  assert.equal(again.status, 404);
  assert.match(again.body.error, /doesn’t work/);

  // Without block, removing someone doesn't stop them coming back.
  await org('DELETE', `/api/members/${boId}`);
  assert.equal((await person()('POST', '/api/join', { code: club.inviteCode, name: 'Bo', email: 'bo@example.com' })).status, 201);
});

test('organizers export the club as JSON, without secrets', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  const ana = person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana', email: 'ana@example.com' });
  assert.equal((await ana('GET', '/api/club/export')).status, 403);
  const res = await org('GET', '/api/club/export');
  assert.equal(res.status, 200);
  const data = JSON.parse(res.text);
  assert.equal(data.club.name, 'Porch Readers');
  assert.deepEqual(
    data.members.map((m) => m.name),
    ['Rowan', 'Ana'],
  );
  assert.ok(Array.isArray(data.books) && Array.isArray(data.gatherings) && Array.isArray(data.posts));
  assert.doesNotMatch(res.text, /password|token|invite/i);
});

// UX-028: a member opening the invite again is told they're in, not asked to join.
test('the invite says when the person signed in is already a member', async () => {
  const { person } = setup();
  const { org, club } = await newClub(person);
  assert.equal((await org('GET', `/api/invite/${club.inviteCode}`)).body.you, 'here');
  const ana = person();
  assert.equal((await ana('GET', `/api/invite/${club.inviteCode}`)).body.you, undefined, 'signed out');
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  assert.equal((await ana('GET', `/api/invite/${club.inviteCode}`)).body.you, 'here');
});
