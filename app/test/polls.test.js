import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;

async function club() {
  let now = 1_800_000_000_000;
  const env = setup({ now: () => now });
  const { org, club } = await newClub(env.person);
  const ana = env.person();
  await ana('POST', '/api/join', { code: club.inviteCode, name: 'Ana' });
  return { ...env, org, ana, club, at: () => now, later: (ms) => (now += ms) };
}

test('anyone can ask the porch a quick poll, with two to six different options', async () => {
  const { ana, at } = await club();
  const bad = [
    { options: ['Only one'] },
    { options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
    { options: ['Pizza', 'pizza'] },
    { options: ['a', 'b'], closesAt: at() - 1 },
    { options: ['a', 'b'], closesAt: at() + 61 * DAY },
  ];
  for (const extra of bad) {
    const res = await ana('POST', '/api/posts', { on: 'club', kind: 'poll', body: 'Snacks?', ...extra });
    assert.equal(res.status, 400, JSON.stringify(extra));
  }
  const made = await ana('POST', '/api/posts', {
    on: 'club',
    kind: 'poll',
    body: 'Where should we meet in December?',
    options: ['The library', 'Ada’s place', ''],
    closesAt: at() + 3 * DAY,
  });
  assert.equal(made.status, 201, made.text);
  const { poll } = made.body.post;
  assert.deepEqual(
    poll.options.map((o) => o.text),
    ['The library', 'Ada’s place'],
    'blank options are dropped',
  );
  assert.equal(poll.options[0].count, null, 'no counts before you answer');
  assert.equal(poll.answered, 0);
  assert.equal(poll.closed, false);
});

test('counts show once you answer; you can change or take back your answer until it closes', async () => {
  const { org, ana, later } = await club();
  const { post } = (
    await org('POST', '/api/posts', {
      on: 'club',
      kind: 'poll',
      body: 'Read the sequel next?',
      options: ['Yes', 'No'],
      closesAt: 1_800_000_000_000 + DAY,
    })
  ).body;
  const voted = await ana('PUT', `/api/posts/${post.id}/vote`, { choice: 0 });
  assert.equal(voted.status, 200, voted.text);
  assert.equal(voted.body.post.poll.myChoice, 0);
  assert.deepEqual(
    voted.body.post.poll.options.map((o) => o.count),
    [1, 0],
  );

  // The organizer hasn't answered, so still sees no counts, only how many answered.
  const seen = (await org('GET', '/api/posts?on=club')).body.posts.find((p) => p.id === post.id).poll;
  assert.equal(seen.options[0].count, null);
  assert.equal(seen.answered, 1);

  assert.deepEqual(
    (await ana('PUT', `/api/posts/${post.id}/vote`, { choice: 1 })).body.post.poll.options.map((o) => o.count),
    [0, 1],
  );
  assert.equal((await ana('PUT', `/api/posts/${post.id}/vote`, { choice: 5 })).status, 400);
  const back = (await ana('PUT', `/api/posts/${post.id}/vote`, { choice: null })).body.post.poll;
  assert.equal(back.myChoice, null);
  assert.equal(back.answered, 0);

  await ana('PUT', `/api/posts/${post.id}/vote`, { choice: 0 });
  later(DAY + 1);
  const closed = (await org('GET', '/api/posts?on=club')).body.posts.find((p) => p.id === post.id).poll;
  assert.equal(closed.closed, true);
  assert.deepEqual(
    closed.options.map((o) => o.count),
    [1, 0],
    'everyone sees the result once it closes',
  );
  assert.equal((await org('PUT', `/api/posts/${post.id}/vote`, { choice: 1 })).status, 409);
});

test('a poll is not a reply, only polls take votes, and removing a poll removes its answers', async () => {
  const { org, ana, db } = await club();
  const { post: talk } = (await org('POST', '/api/posts', { on: 'club', body: 'Hello' })).body;
  assert.equal(
    (await ana('POST', '/api/posts', { parentId: talk.id, kind: 'poll', body: 'x', options: ['a', 'b'] })).status,
    400,
  );
  assert.equal((await ana('PUT', `/api/posts/${talk.id}/vote`, { choice: 0 })).status, 400);

  const { post } = (
    await ana('POST', '/api/posts', { on: 'club', kind: 'poll', body: 'Tea or coffee?', options: ['Tea', 'Coffee'] })
  ).body;
  assert.equal(post.poll.closesAt, null, 'no end date unless one is set');
  await org('PUT', `/api/posts/${post.id}/vote`, { choice: 1 });
  assert.equal((await org('DELETE', `/api/posts/${post.id}`)).status, 200);
  assert.equal((await db.all('SELECT * FROM poll_votes WHERE post_id = ?', [post.id])).length, 0);
});
