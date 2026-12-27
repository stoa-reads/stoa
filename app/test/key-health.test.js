import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, alertText, checkProvider, keyHealthEnabled, lastKeyHealth, lowUsd, runKeyHealth } from '../src/key-health.js';
import { JOBS } from '../src/schedule.js';

const HOSTED = { SITE_URL: 'https://stoareads.com' };
const KEY = 'sk-test-secret-value-123';
const spec = (name) => PROVIDERS.find((p) => p.provider === name);
const reply = (status, body = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('an absent key makes no call', async () => {
  let calls = 0;
  const out = await checkProvider(spec('jev'), {}, async () => (calls++, reply(200)));
  assert.deepEqual(out, { provider: 'jev', status: 'absent' });
  assert.equal(calls, 0);
});

test('OpenRouter: GET /api/v1/key with the Bearer key, ok with dollars left', async () => {
  let seen;
  const fetchImpl = async (url, init) => (
    (seen = { url, init }),
    reply(200, { data: { label: 'sk-or-v1-abc', limit_remaining: 154.237 } })
  );
  const out = await checkProvider(spec('jev'), { JEV_API_KEY_OPENROUTER: KEY }, fetchImpl);
  assert.equal(seen.url, 'https://openrouter.ai/api/v1/key');
  assert.equal(seen.init.method, 'GET');
  assert.equal(seen.init.headers.authorization, `Bearer ${KEY}`);
  assert.deepEqual(out, { provider: 'jev', status: 'ok', http: 200, remainingUsd: 154.24 });
  assert.ok(!JSON.stringify(out).includes('sk-or'), 'no key label kept');
});

test('OpenRouter: low under the floor, unlimited stays ok', async () => {
  const low = await checkProvider(spec('jev'), { JEV_API_KEY_OPENROUTER: KEY }, async () =>
    reply(200, { data: { limit_remaining: 4.5 } }),
  );
  assert.equal(low.status, 'low');
  const none = await checkProvider(spec('jev'), { JEV_API_KEY_OPENROUTER: KEY }, async () =>
    reply(200, { data: { limit_remaining: null } }),
  );
  assert.equal(none.status, 'ok');
  assert.equal(none.remainingUsd, null);
  assert.equal(lowUsd({ KEY_HEALTH_LOW_USD: '25' }), 25);
  assert.equal(lowUsd({ KEY_HEALTH_LOW_USD: 'x' }), 10);
  assert.equal(lowUsd({}), 10);
});

test('refused, out of credit, errors and network failures', async () => {
  const env = { JEV_API_KEY_OPENROUTER: KEY };
  assert.equal((await checkProvider(spec('jev'), env, async () => reply(401))).status, 'invalid');
  assert.equal((await checkProvider(spec('jev'), env, async () => reply(403))).status, 'invalid');
  assert.equal((await checkProvider(spec('jev'), env, async () => reply(402))).status, 'no_credit');
  assert.equal((await checkProvider(spec('jev'), env, async () => reply(503))).status, 'error');
  const down = await checkProvider(spec('jev'), env, async () => {
    throw new TypeError('fetch failed');
  });
  assert.deepEqual(down, { provider: 'jev', status: 'unreachable' });
});

test('Anthropic: models list with x-api-key, no model call', async () => {
  let seen;
  const out = await checkProvider(
    spec('anthropic'),
    { ANTHROPIC_API_KEY: KEY },
    async (url, init) => ((seen = { url, init }), reply(200, { data: [] })),
  );
  assert.equal(seen.url, 'https://api.anthropic.com/v1/models?limit=1');
  assert.equal(seen.init.headers['x-api-key'], KEY);
  assert.equal(out.status, 'ok');
});

test('xAI: a blocked key or team counts as blocked', async () => {
  const env = { XAI_API_KEY: KEY };
  assert.equal(
    (await checkProvider(spec('xai'), env, async () => reply(200, { api_key_blocked: false, team_blocked: false }))).status,
    'ok',
  );
  assert.equal((await checkProvider(spec('xai'), env, async () => reply(200, { team_blocked: true }))).status, 'blocked');
  assert.equal((await checkProvider(spec('xai'), env, async () => reply(200, { api_key_disabled: true }))).status, 'blocked');
});

test('X: the app’s usage endpoint with the bearer token; refused and no credit count as trouble', async () => {
  let seen;
  const env = { X_BEARER_TOKEN: KEY };
  const ok = await checkProvider(spec('x'), env, async (url, init) => ((seen = { url, init }), reply(200, { data: {} })));
  assert.equal(seen.url, 'https://api.x.com/2/usage/tweets');
  assert.equal(seen.init.headers.authorization, `Bearer ${KEY}`);
  assert.equal(ok.status, 'ok');
  assert.equal((await checkProvider(spec('x'), env, async () => reply(401))).status, 'invalid');
  assert.equal((await checkProvider(spec('x'), env, async () => reply(402))).status, 'no_credit');
  assert.equal(
    alertText([{ provider: 'x', status: 'no_credit', http: 402 }], 't').includes('X API: the account is out of credit'),
    true,
  );
});

test('runKeyHealth emails once on trouble, never the key', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    if (url === 'https://api.resend.com/emails') return (sent.push(JSON.parse(init.body)), reply(200, { id: 'e1' }));
    if (url.startsWith('https://openrouter.ai')) return reply(401);
    return reply(200, {});
  };
  const env = {
    ...HOSTED,
    JEV_API_KEY_OPENROUTER: KEY,
    ANTHROPIC_API_KEY: KEY,
    KEY_HEALTH_EMAIL: 'hello@stoareads.app',
    EMAIL_FROM: 'Stoa <hello@stoareads.app>',
    RESEND_API_KEY: 're_x',
  };
  const out = await runKeyHealth(null, { env, now: Date.UTC(2026, 11, 22, 21), fetchImpl });
  assert.equal(out.status, 'trouble');
  assert.equal(out.emailed, true);
  assert.equal(sent[0].from, '"StoaReads" <hello@stoareads.app>', 'the sender reads StoaReads, whatever EMAIL_FROM calls itself');
  assert.deepEqual(
    out.results.map((r) => [r.provider, r.status]),
    [
      ['jev', 'invalid'],
      ['anthropic', 'ok'],
      ['xai', 'absent'],
      ['x', 'absent'],
    ],
  );
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ['hello@stoareads.app']);
  assert.match(sent[0].text, /Jev \(OpenRouter\): the key was refused/);
  assert.ok(!JSON.stringify(out).includes(KEY) && !sent[0].text.includes(KEY));
});

test('runKeyHealth sends nothing when every key is fine', async () => {
  let emails = 0;
  const fetchImpl = async (url) =>
    url.includes('resend') ? (emails++, reply(200)) : reply(200, { data: { limit_remaining: 100 } });
  const env = {
    ...HOSTED,
    JEV_API_KEY_OPENROUTER: KEY,
    KEY_HEALTH_EMAIL: 'hello@stoareads.app',
    EMAIL_FROM: 'a@stoareads.app',
    RESEND_API_KEY: 'r',
  };
  const out = await runKeyHealth(null, { env, fetchImpl });
  assert.equal(out.status, 'ok');
  assert.equal(emails, 0);
});

test('alert text names the trouble and dollars left', () => {
  const text = alertText(
    [
      { provider: 'jev', status: 'low', http: 200, remainingUsd: 3.2 },
      { provider: 'xai', status: 'ok' },
    ],
    '2026-12-22T21:00:00.000Z',
  );
  assert.match(text, /on Tue, Dec 22, 9\u00a0PM UTC found a problem/);
  assert.match(text, /close to its spending limit\. \(HTTP 200\) About \$3\.20 left\./);
  assert.ok(!text.includes('Grok'));
});

test('the job is scheduled daily and only on hosted Stoa', () => {
  const job = JOBS.find((j) => j.name === 'key-health');
  assert.ok(job);
  assert.equal(job.every, 'day');
  assert.equal(keyHealthEnabled(HOSTED), true);
  assert.equal(keyHealthEnabled({ ...HOSTED, KEY_HEALTH: 'off' }), false);
  assert.equal(keyHealthEnabled({}), false);
});

test('lastKeyHealth gives statuses only, no amounts', async () => {
  const detail = {
    checkedAt: '2026-12-22T21:00:00.000Z',
    results: [{ provider: 'jev', status: 'ok', http: 200, remainingUsd: 150 }],
  };
  const db = { first: async () => ({ finished_at: 1, status: 'ok', detail: JSON.stringify(detail) }) };
  const out = await lastKeyHealth(db);
  assert.deepEqual(out, { checkedAt: '2026-12-22T21:00:00.000Z', finishedAt: 1, status: 'ok', keys: { jev: 'ok' } });
  assert.equal(await lastKeyHealth({ first: async () => null }), null);
});

test('KEY_HEALTH_RUN names an extra slot for a same-day re-check', () => {
  const job = JOBS.find((j) => j.name === 'key-health');
  assert.equal(job.slotKey({}), '');
  assert.equal(job.slotKey({ KEY_HEALTH_RUN: ' jev-new-key ' }), 'jev-new-key');
});
