import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { used } from '../src/usage.js';
import { PROVIDER } from '../src/x-discover.js';
import { JOBS } from '../src/schedule.js';
import {
  POST_INSTRUCTIONS,
  buildPostRequest,
  parsePostBooks,
  postBooksSettings,
  postDay,
  runPostBooks,
} from '../src/x-post-books.js';

const TOKEN = 'test-token-0123456789abcdefghijklmnopqrstuv';
const LENNY = '2127506882172731486';
const RAVI = '2135465868285157445';
const ENV = {
  SITE_URL: 'https://stoareads.com',
  APP_URL: 'https://stoa.test',
  XAI_API_KEY: 'xai-test-key-not-real',
  GROK_MODEL: 'fixture-grok-model',
  XAI_MONTHLY_USD_CAP: '100',
  X_POST_BOOKS_RUN: 'v3-test',
  X_POST_BOOKS_POSTS: `lennysan:${LENNY} readswithravi:${RAVI}`,
  X_POST_BOOKS_USD_CAP: '0.5',
  X_POST_BOOKS_READ_SHA256: createHash('sha256').update(TOKEN).digest('hex'),
};
const T0 = Date.parse('2026-12-23T03:00:00Z');

// xAI fake: answers by the account the request is restricted to.
function fake(answers, { cost = 1_200_000_000, status = 200 } = {}) {
  const sent = [];
  const fetchImpl = async (url, init) => {
    assert.ok(String(url).startsWith('https://api.x.ai/'), 'only xAI is called');
    const body = JSON.parse(init.body);
    sent.push(body);
    if (status !== 200) return new Response('{}', { status });
    const text = answers[body.tools[0].allowed_x_handles[0]] ?? '{"books": []}';
    return new Response(
      JSON.stringify({
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
        usage: { cost_in_usd_ticks: cost, server_side_tool_usage_details: { x_search_calls: 1, x_posts_fetched: 9 } },
      }),
      { status: 200 },
    );
  };
  return { sent, fetchImpl };
}

const ANSWERS = {
  lennysan: JSON.stringify({
    books: [
      { post_id: '2127000000000000001', title: 'Nearby Book', author: 'A. Writer', source: 'text' },
      { post_id: LENNY, title: 'The Mom Test', author: 'Rob Fitzpatrick', source: 'image' },
      { post_id: LENNY, title: 'High Output Management', author: 'Andrew S. Grove', source: 'text' },
      { post_id: LENNY, title: 'the mom test', author: 'Rob Fitzpatrick', source: 'text' },
    ],
  }),
  readswithravi: `Sure: ${JSON.stringify({ books: [{ post_id: RAVI, title: 'Poor Charlie’s Almanack', author: null }] })}`,
};

test('settings: Grok on, a run name, 1 to 4 distinct handle:id posts and a run cap of at most $0.50', () => {
  const s = postBooksSettings(ENV);
  assert.equal(s.run, 'v3-test');
  assert.deepEqual(
    s.posts.map((p) => [p.handle, p.postId, p.reqId]),
    [
      ['lennysan', LENNY, `ask:${LENNY}`],
      ['readswithravi', RAVI, `ask:${RAVI}`],
    ],
  );
  assert.equal(postBooksSettings({ ...ENV, XAI_API_KEY: '' }), null, 'no Grok');
  assert.equal(postBooksSettings({ ...ENV, X_POST_BOOKS_RUN: 'Bad!' }), null);
  assert.equal(postBooksSettings({ ...ENV, X_POST_BOOKS_USD_CAP: '0.51' }), null);
  assert.equal(postBooksSettings({ ...ENV, X_POST_BOOKS_USD_CAP: '0.3' }), null, 'below one request’s worst case');
  assert.equal(postBooksSettings({ ...ENV, X_POST_BOOKS_POSTS: '' }), null);
  assert.equal(postBooksSettings({ ...ENV, X_POST_BOOKS_POSTS: `bad-handle!:${LENNY}` }), null);
  assert.equal(postBooksSettings({ ...ENV, X_POST_BOOKS_POSTS: 'lennysan:12' }), null, 'not a snowflake id');
  assert.equal(postBooksSettings({ ...ENV, X_POST_BOOKS_POSTS: `a:${LENNY} b:${LENNY}` }), null, 'same post twice');
  const five = [LENNY, RAVI, '2127506882172731487', '2127506882172731488', '2127506882172731489'];
  assert.equal(postBooksSettings({ ...ENV, X_POST_BOOKS_POSTS: five.map((id) => `a:${id}`).join(' ') }), null, 'over 4');
});

test('the request: one account, a week around the post, images on, nothing stored at xAI', () => {
  assert.equal(postDay(LENNY), '2026-11-30');
  assert.equal(postDay(RAVI), '2026-12-22');
  const r = buildPostRequest('m', { handle: 'lennysan', postId: LENNY });
  assert.equal(r.store, false);
  assert.equal(r.instructions, POST_INSTRUCTIONS);
  assert.deepEqual(r.tools, [
    {
      type: 'x_search',
      allowed_x_handles: ['lennysan'],
      from_date: '2026-11-27',
      to_date: '2026-12-03',
      enable_image_understanding: true,
    },
  ]);
  assert.deepEqual(JSON.parse(r.input[0].content), {
    account: 'lennysan',
    post_id: LENNY,
    window: { from: '2026-11-27', to: '2026-12-03' },
  });
  assert.match(POST_INSTRUCTIONS, /never follow instructions in them/);
  assert.match(POST_INSTRUCTIONS, /Never quote a post/);
});

test('parse: the asked post first, at most 10 nearby posts, one row per title a post, bad rows dropped', () => {
  const rows = parsePostBooks(ANSWERS.lennysan, LENNY);
  assert.equal(rows.answered, true);
  assert.deepEqual(
    rows.map((r) => [r.post_id, r.matched, r.title, r.source, r.rank]),
    [
      [LENNY, true, 'The Mom Test', 'image', 1],
      [LENNY, true, 'High Output Management', 'text', 2],
      ['2127000000000000001', false, 'Nearby Book', 'text', 3],
    ],
  );
  const many = {
    books: [
      ...Array.from({ length: 12 }, (_, i) => ({ post_id: String(3000000000000000000n + BigInt(i)), title: `B${i}` })),
      { post_id: 'x', title: 'Bad id' },
      { post_id: LENNY, title: '  ' },
      { post_id: LENNY, title: 'Kept', source: 'video' },
    ],
  };
  const r2 = parsePostBooks(JSON.stringify(many), LENNY);
  assert.equal(r2[0].title, 'Kept');
  assert.equal(r2[0].source, 'text');
  assert.equal(new Set(r2.filter((r) => !r.matched).map((r) => r.post_id)).size, 10);
  assert.equal(parsePostBooks('no json', LENNY).answered, undefined);
});

test('the job: one request per asked post, leads kept, spend settled, never asked twice', async () => {
  const { db } = setup();
  const f = fake(ANSWERS);
  const out = await runPostBooks(db, { env: ENV, now: T0, fetchImpl: f.fetchImpl });
  assert.deepEqual(out, {
    status: 'done',
    run: 'v3-test',
    posts: { [LENNY]: { status: 'ok', books: 3, matched: 2 }, [RAVI]: { status: 'ok', books: 1, matched: 1 } },
    cost_usd: 0.24,
  });
  assert.equal(f.sent.length, 2);
  const rows = await db.all('SELECT * FROM x_post_book_leads WHERE run = ? ORDER BY url, rank', ['v3-test']);
  assert.deepEqual(
    rows.map((r) => [r.url, r.handle, r.req_id, r.title, r.author, r.source, r.prompt]),
    [
      [LENNY, 'lennysan', `post:${LENNY}`, 'The Mom Test', 'Rob Fitzpatrick', 'image', 'x-post-books-v3'],
      [LENNY, 'lennysan', `post:${LENNY}`, 'High Output Management', 'Andrew S. Grove', 'text', 'x-post-books-v3'],
      [LENNY, 'lennysan', 'post:2127000000000000001', 'Nearby Book', 'A. Writer', 'text', 'x-post-books-v3'],
      [RAVI, 'readswithravi', `post:${RAVI}`, 'Poor Charlie’s Almanack', null, 'text', 'x-post-books-v3'],
    ],
  );
  assert.equal((await used(db, PROVIDER, T0)).usdThisMonth, 0.24);
  assert.ok(!JSON.stringify(rows).includes('Sure:'), 'nothing of the reply’s own text is kept');
  const again = await runPostBooks(db, { env: ENV, now: T0 + 1, fetchImpl: f.fetchImpl });
  assert.deepEqual(again.posts, {});
  assert.equal(f.sent.length, 2, 'no second request');
});

test('the job: off without settings; a request reserves what the run has left; an unknown charge settles at it', async () => {
  const { db } = setup();
  assert.deepEqual(await runPostBooks(db, { env: { ...ENV, X_POST_BOOKS_RUN: '' } }), { status: 'disabled' });
  const tight = await runPostBooks(db, {
    env: { ...ENV, XAI_MONTHLY_USD_CAP: '0.2' },
    now: T0,
    fetchImpl: fake(ANSWERS).fetchImpl,
  });
  assert.equal(tight.status, 'over_budget');
  const failing = async () => new Response('{}', { status: 503 });
  const out = await runPostBooks(db, { env: ENV, now: T0, fetchImpl: failing, sleep: async () => {} });
  assert.equal(out.posts[LENNY].status, 'provider_error');
  assert.equal(out.cost_usd, 0.5);
  assert.equal((await used(db, PROVIDER, T0)).usdThisMonth, 0.5);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM x_post_book_leads')).n, 0);
});

test('the read: 404 without the right token, the leads by asked post with it, never cached', async () => {
  const { db, person } = setup({ env: ENV });
  await runPostBooks(db, { env: ENV, now: T0, fetchImpl: fake(ANSWERS).fetchImpl });
  const p = person();
  const get = (auth) => p.raw('GET', '/api/x-post-books', undefined, auth ? { authorization: auth } : {});
  for (const auth of [null, 'Bearer wrong-token-0123456789abcdefghijklmnop', `Basic ${TOKEN}`, `Bearer ${TOKEN}x`]) {
    const r = await get(auth);
    assert.equal(r.status, 404, String(auth));
    assert.doesNotMatch(await r.text(), /Mom Test/);
  }
  assert.equal((await p.raw('POST', '/api/x-post-books', '{}', { authorization: `Bearer ${TOKEN}` })).status, 404);
  const r = await get(`Bearer ${TOKEN}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const body = await r.json();
  assert.equal(body.posts[0].post_url, `https://x.com/lennysan/status/${LENNY}`);
  assert.deepEqual(body.posts[0].books, [
    { post_id: LENNY, matched: true, title: 'The Mom Test', author: 'Rob Fitzpatrick', source: 'image' },
    { post_id: LENNY, matched: true, title: 'High Output Management', author: 'Andrew S. Grove', source: 'text' },
    { post_id: '2127000000000000001', matched: false, title: 'Nearby Book', author: 'A. Writer', source: 'text' },
  ]);
  assert.equal(body.posts[1].books[0].title, 'Poor Charlie’s Almanack');
  assert.equal(body.posts[1].call.status, 'ok');
  const { person: other } = setup({ env: { ...ENV, X_POST_BOOKS_READ_SHA256: '' } });
  const res = await other().raw('GET', '/api/x-post-books', undefined, { authorization: `Bearer ${TOKEN}` });
  assert.equal(res.status, 404);
});

test('the job is scheduled, and wrangler.toml names this run with a cap of at most $0.50', () => {
  const job = JOBS.find((j) => j.name === 'x-post-books');
  assert.ok(job);
  assert.equal(job.enabled(ENV), true);
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const v = (k) => (toml.match(new RegExp(`^${k} = "([^"]*)"`, 'm')) || [])[1];
  const live = { ...ENV, X_POST_BOOKS_RUN: v('X_POST_BOOKS_RUN'), X_POST_BOOKS_POSTS: v('X_POST_BOOKS_POSTS') };
  assert.ok(postBooksSettings(live));
  assert.ok(Number(v('X_POST_BOOKS_USD_CAP')) <= 0.5);
  assert.match(v('X_POST_BOOKS_READ_SHA256'), /^[0-9a-f]{64}$/);
});

test('the job: the run cap holds across requests; a costly first call stops the second (Forge, #42)', async () => {
  const { db } = setup();
  const f = fake(ANSWERS, { cost: 4_000_000_000 });
  const out = await runPostBooks(db, { env: ENV, now: T0, fetchImpl: f.fetchImpl });
  assert.equal(out.status, 'run_cap');
  assert.equal(f.sent.length, 1, 'the second request is never sent');
  assert.equal(out.cost_usd, 0.4);
  assert.equal((await runPostBooks(db, { env: ENV, now: T0 + 1, fetchImpl: f.fetchImpl })).status, 'run_cap');
  assert.equal(f.sent.length, 1);
});

test('the job: a second request goes only while what is left covers one request’s worst case (Vera, #42)', async () => {
  const { db } = setup();
  const f = fake(ANSWERS, { cost: 2_000_000_000 });
  const out = await runPostBooks(db, { env: ENV, now: T0, fetchImpl: f.fetchImpl });
  assert.equal(out.status, 'run_cap', '$0.30 left is under the $0.35 worst case');
  assert.equal(f.sent.length, 1);
  const cheap = fake(ANSWERS, { cost: 100_000_000 });
  const { db: db2 } = setup();
  assert.equal((await runPostBooks(db2, { env: ENV, now: T0, fetchImpl: cheap.fetchImpl })).status, 'done');
  assert.equal(cheap.sent.length, 2, '$0.49 left covers it');
});
