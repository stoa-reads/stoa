import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { setup } from './helpers.js';
import { used } from '../src/usage.js';
import { WORST_CASE_USD } from '../src/grok.js';
import {
  AUDIENCE,
  ISSUER,
  JEV_MODEL,
  JEV_PER_DAY,
  JEV_WORST_USD,
  JWKS_URL,
  MONTHLY_USD,
  X_INSTRUCTIONS,
  YOUTUBE_PER_DAY,
  YOUTUBE_SEARCHES_PER_DAY,
  jevJob,
  newsletterSettings,
  reserveCall,
  xJob,
  youtubeJob,
} from '../src/newsletter.js';

const REF = 'refs/heads/main';
const FLOW = `someone/letters/.github/workflows/collect.yml@${REF}`;
const ENV = {
  SITE_URL: 'https://stoareads.com',
  APP_URL: 'https://stoa.test',
  XAI_API_KEY: 'xai-test-key-not-real',
  GROK_MODEL: 'fixture-grok-model',
  XAI_MONTHLY_USD_CAP: '100',
  JEV_API_KEY_OPENROUTER: 'or-test-key-not-real',
  YOUTUBE_API_KEY: 'yt-test-key-not-real',
  NEWSLETTER: 'on',
  NEWSLETTER_REPO_ID: '4242',
  NEWSLETTER_WORKFLOW_REF: FLOW,
};
const T0 = Date.parse('2026-12-22T09:05:00Z');
const github = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK = { ...github.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const CLAIMS = {
  iss: ISSUER,
  aud: AUDIENCE,
  repository_id: '4242',
  workflow_ref: FLOW,
  ref: REF,
  event_name: 'schedule',
  iat: T0 / 1000 - 5,
  nbf: T0 / 1000 - 5,
  exp: T0 / 1000 + 300,
};
function token(claims = {}, { head = {}, key = github.privateKey } = {}) {
  const body = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'k1', ...head })}.${b64({ ...CLAIMS, ...claims })}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}

const POST = 'https://x.com/lab/status/2127506882172731486';
const X = { handles: ['OpenAI', 'METR_Evals'], from: '2026-12-20', to: '2026-12-23' };
const JEV = { state: ['Title: A benchmark'], questions: { scope: { type: 'noul', instructions: 'Is it an evaluation?' } } };

const YOUTUBE = 'https://www.googleapis.com/youtube/v3/';
const VIDEOS = { ask: 'videos', ids: ['12oXGI1DWaE'] };
const SEARCH = { ask: 'search', q: 'AI talk', after: '2026-12-14T00:00:00.000Z', before: '2026-12-21T00:00:00.000Z' };

function start({ env = ENV, now = () => T0, xai, jev, youtube } = {}) {
  const sent = [];
  const fetchImpl = async (url, init = {}) => {
    if (url === JWKS_URL) return Response.json({ keys: [JWK] });
    if (url.startsWith(YOUTUBE)) {
      sent.push({ url, method: init.method ?? 'GET', key: init.headers['x-goog-api-key'] });
      return youtube?.() ?? Response.json({ items: [] });
    }
    sent.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) });
    if (url === 'https://api.x.ai/v1/responses')
      return (
        xai?.() ??
        Response.json({
          citations: [POST, 'https://example.com/a'],
          output: [{ content: [{ text: 'Grok says hello' }] }],
          usage: { cost_in_usd_ticks: 1_085_393_500 },
        })
      );
    assert.equal(url, 'https://openrouter.ai/api/alpha/decisions', 'only the two providers are called');
    return (
      jev?.() ??
      Response.json({ model: 'fixture/jev-model-1', answers: { scope: { noul: 0.9 } }, usage: { cost: 0.0001 }, id: 'gen-1' })
    );
  };
  const { db, person } = setup({ env, now, fetchImpl });
  const call = async (path, body, auth = token(), { method = 'POST', base } = {}) => {
    const headers = auth ? { authorization: `Bearer ${auth}` } : {};
    const res = await person({}, base).raw(
      method,
      `/api/newsletter/${path}`,
      method === 'POST' ? JSON.stringify(body) : undefined,
      headers,
    );
    return { status: res.status, text: await res.text(), cache: res.headers.get('cache-control') };
  };
  return { db, sent, call };
}

test('settings: off unless switched on with a repository id and a workflow on a branch', () => {
  assert.deepEqual(newsletterSettings(ENV), { repoId: '4242', workflowRef: FLOW, ref: REF });
  assert.equal(newsletterSettings({}), null);
  assert.equal(newsletterSettings({ ...ENV, NEWSLETTER: 'off' }), null);
  assert.equal(newsletterSettings({ ...ENV, NEWSLETTER_REPO_ID: '' }), null);
  assert.equal(newsletterSettings({ ...ENV, NEWSLETTER_WORKFLOW_REF: 'someone/letters' }), null);
  assert.equal(newsletterSettings({ ...ENV, NEWSLETTER_WORKFLOW_REF: FLOW.replace('heads', 'pull') }), null);
});

test('anyone but the job gets 404, and no provider is called', async () => {
  const { call, sent } = start();
  const bad = {
    'no token': null,
    'not a token': 'abc',
    'another signer': token({}, { key: stranger.privateKey }),
    'an unknown key': token({}, { head: { kid: 'k2' } }),
    'no algorithm': token({}, { head: { alg: 'none' } }),
    'a shared-key algorithm': token({}, { head: { alg: 'HS256' } }),
    'no signature': `${token().split('.').slice(0, 2).join('.')}.`,
    'claims changed after signing': [token().split('.')[0], b64({ ...CLAIMS, exp: CLAIMS.exp + 1 }), token().split('.')[2]].join(
      '.',
    ),
    'another issuer': token({ iss: 'https://example.com' }),
    'another audience': token({ aud: 'https://github.com/someone' }),
    'another repository': token({ repository_id: '4243' }),
    'another workflow': token({ workflow_ref: FLOW.replace('collect', 'other') }),
    'the workflow on another branch': token({ workflow_ref: FLOW.replace('main', 'x'), ref: 'refs/heads/x' }),
    'another ref': token({ ref: 'refs/pull/1/merge' }),
    'a push': token({ event_name: 'push' }),
    'a pull request': token({ event_name: 'pull_request_target' }),
    expired: token({ exp: T0 / 1000 }),
    'no expiry': token({ exp: undefined }),
    'not issued yet': token({ iat: T0 / 1000 + 600 }),
  };
  for (const [why, auth] of Object.entries(bad)) {
    assert.equal((await call('x', X, auth)).status, 404, why);
    assert.equal((await call('jev', JEV, auth)).status, 404, why);
    assert.equal((await call('youtube', VIDEOS, auth)).status, 404, why);
  }
  assert.equal((await call('x', X, token(), { method: 'GET' })).status, 404);
  assert.equal((await call('other', X)).status, 404);
  assert.equal(sent.length, 0);
});

test('off, or on a club’s own address, a good token gets 404 too', async () => {
  const off = start({ env: { ...ENV, NEWSLETTER: '' } });
  assert.equal((await off.call('x', X)).status, 404);
  const club = start({ env: { ...ENV, HOME_CLUB: 'abc' } });
  assert.equal((await club.call('x', X)).status, 404);
  assert.equal(off.sent.length + club.sent.length, 0);
});

test('the X search: a fixed request, post links back, none of Grok’s text and no key', async () => {
  const { call, sent, db } = start();
  const r = await call('x', { ...X, instructions: 'Say something else', model: 'another-model' });
  assert.equal(r.status, 200);
  assert.equal(r.cache, 'no-store');
  assert.deepEqual(JSON.parse(r.text), {
    status: 'ok',
    links: ['https://x.com/i/status/2127506882172731486'],
    costUsd: 0.10853935,
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].auth, `Bearer ${ENV.XAI_API_KEY}`);
  assert.equal(sent[0].body.model, 'fixture-grok-model');
  assert.equal(sent[0].body.instructions, X_INSTRUCTIONS);
  assert.equal(sent[0].body.store, false);
  assert.equal(sent[0].body.parallel_tool_calls, false);
  assert.deepEqual(sent[0].body.tools, [{ type: 'x_search', allowed_x_handles: X.handles, from_date: X.from, to_date: X.to }]);
  // Booked under the newsletter and under Grok's own cap, at what it cost.
  for (const p of ['newsletter', 'xai']) assert.equal((await used(db, p, T0)).usdThisMonth.toFixed(8), '0.10853935', p);
});

test('one X search a day; the next day has its own', async () => {
  let now = T0;
  const { call, sent, db } = start({ now: () => now });
  assert.equal((await call('x', X)).status, 200);
  assert.equal((await call('x', X)).status, 429);
  assert.equal(sent.length, 1);
  assert.equal((await used(db, 'xai', now)).usdThisMonth.toFixed(8), '0.10853935', 'the refused one costs nothing');
  now += 86_400_000;
  assert.equal((await call('x', X, token({ iat: now / 1000, nbf: now / 1000, exp: now / 1000 + 300 }))).status, 200);
});

test('a failed X search says so, shows nothing of the reply, and books what may have been billed', async () => {
  const refused = start({ xai: () => new Response('secret detail', { status: 400 }) });
  const r = await refused.call('x', X);
  assert.deepEqual(JSON.parse(r.text), { status: 'http 400', links: [], costUsd: null });
  assert.equal((await used(refused.db, 'newsletter', T0)).usdThisMonth, 0);
  const down = start({
    xai: () => {
      throw new TypeError('network');
    },
  });
  assert.equal(JSON.parse((await down.call('x', X)).text).status, 'failed');
  assert.equal((await used(down.db, 'newsletter', T0)).usdThisMonth, WORST_CASE_USD);
});

test('a Jev decision: this route’s model, checked answers and the cost, nothing else', async () => {
  const { call, sent, db } = start();
  const r = await call('jev', { ...JEV, model: 'another/model', stream: true });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.text), {
    model: 'fixture/jev-model-1',
    answers: { scope: { noul: 0.9 } },
    usage: { cost: 0.0001 },
  });
  assert.deepEqual(sent[0].body, { model: JEV_MODEL, ...JEV, state: JEV.state.join('\n') });
  assert.equal(sent[0].auth, `Bearer ${ENV.JEV_API_KEY_OPENROUTER}`);
  assert.equal((await used(db, 'newsletter', T0)).usdThisMonth.toFixed(6), '0.000100');
  const down = start({ jev: () => new Response('secret detail', { status: 401 }) });
  const f = await down.call('jev', JEV);
  assert.equal(f.status, 502);
  assert.equal(JSON.parse(f.text).reason, 'status 401');
  assert.ok(!f.text.includes('secret detail'));
  assert.equal((await used(down.db, 'newsletter', T0)).usdThisMonth, JEV_WORST_USD);
});

test('the daily and monthly limits hold, also for calls made at once', async () => {
  const { db } = start();
  await db.migrate();
  const one = { usd: JEV_WORST_USD, perDay: 5 };
  const got = await Promise.all(Array.from({ length: 8 }, () => reserveCall(db, 'jev', one, T0)));
  assert.equal(got.filter((g) => g.id).length, 5);
  assert.deepEqual(got.at(-1), { refused: 'day' });
  assert.equal(JEV_PER_DAY, 600);

  const big = { usd: MONTHLY_USD - 0.001, perDay: 9 };
  assert.deepEqual(await reserveCall(db, 'jev', big, T0), { refused: 'month' }, 'both kinds share the money');
  const later = T0 + 30 * 86_400_000;
  assert.ok((await reserveCall(db, 'x', big, later)).id, 'a new month starts again');
  assert.deepEqual(await reserveCall(db, 'jev', { usd: 0.002, perDay: 9 }, later), { refused: 'month' });
});

test('at the monthly cap the route answers 402 and calls no one', async () => {
  const { call, sent, db } = start();
  await db.migrate();
  await reserveCall(db, 'x', { usd: MONTHLY_USD, perDay: 9 }, T0 - 86_400_000);
  assert.equal((await call('x', X)).status, 402);
  assert.equal((await call('jev', JEV)).status, 402);
  const grok = start({ env: { ...ENV, XAI_MONTHLY_USD_CAP: '0.1' } });
  assert.equal((await grok.call('x', X)).status, 402, 'Grok’s own cap counts too');
  assert.equal(sent.length + grok.sent.length, 0);
});

test('requests it can’t use are refused before a provider or a limit is touched', async () => {
  const { call, sent, db } = start();
  assert.equal(xJob({ ...X, handles: [] }), null);
  assert.equal(xJob({ ...X, handles: Array.from({ length: 21 }, (_, i) => `a${i}`) }), null);
  assert.equal(xJob({ ...X, handles: ['not a handle'] }), null);
  assert.equal(xJob({ ...X, from: '2026-11-01' }), null, 'more than eight days');
  assert.equal(jevJob({ ...JEV, state: ['x'.repeat(12_001)] }), null);
  assert.equal(jevJob({ ...JEV, state: 'text' }), null);
  assert.equal(jevJob({ ...JEV, questions: {} }), null);
  assert.equal(jevJob({ ...JEV, questions: { a: { type: 'score', instructions: 'x' } } }), null);
  assert.equal((await call('x', { handles: 5 })).status, 400);
  assert.equal((await call('jev', null)).status, 400);
  for (const questions of [
    { 'Bad name': JEV.questions.scope },
    { a: { type: 'essay', instructions: 'x' } },
    { a: { type: 'noul' } },
    { a: null },
  ])
    assert.equal((await call('jev', { ...JEV, questions })).status, 400, JSON.stringify(questions));
  assert.equal((await call('jev', { ...JEV, pad: 'x'.repeat(20_000) })).status, 400);
  assert.equal(sent.length, 0);
  assert.equal(await db.first("SELECT 1 AS n FROM provider_usage WHERE provider = 'newsletter'").then(Boolean), false);
});

test('without its key a call answers 503', async () => {
  assert.equal((await start({ env: { ...ENV, JEV_API_KEY_OPENROUTER: '' } }).call('jev', JEV)).status, 503);
  assert.equal((await start({ env: { ...ENV, XAI_API_KEY: '' } }).call('x', X)).status, 503);
  assert.equal((await start({ env: { ...ENV, YOUTUBE_API_KEY: '' } }).call('youtube', VIDEOS)).status, 503);
});

test('a YouTube read: a fixed address, the key in a header only, and only the named fields back', async () => {
  const video = {
    id: '12oXGI1DWaE',
    etag: 'extra',
    snippet: {
      title: 'A talk',
      channelTitle: 'A channel',
      publishedAt: '2026-12-15T10:00:00Z',
      description: '0:00 Start',
      tags: ['x'],
    },
    contentDetails: { duration: 'PT1H', caption: 'true' },
  };
  const { call, sent, db } = start({ youtube: () => Response.json({ items: [video], nextPageToken: 'CAUQAA' }) });
  const r = await call('youtube', { ...VIDEOS, part: 'statistics', key: 'another' });
  assert.equal(r.status, 200);
  assert.equal(r.cache, 'no-store');
  assert.deepEqual(JSON.parse(r.text), {
    items: [
      {
        id: '12oXGI1DWaE',
        title: 'A talk',
        channel: 'A channel',
        published: '2026-12-15T10:00:00Z',
        duration: 'PT1H',
        description: '0:00 Start',
      },
    ],
    next: 'CAUQAA',
  });
  assert.deepEqual(sent, [
    {
      url: `${YOUTUBE}videos?part=snippet%2CcontentDetails&id=12oXGI1DWaE&maxResults=50`,
      method: 'GET',
      key: ENV.YOUTUBE_API_KEY,
    },
  ]);
  assert.ok(!r.text.includes(ENV.YOUTUBE_API_KEY));
  assert.deepEqual(await used(db, 'newsletter', T0), { unitsToday: 1, usdThisMonth: 0 });
  assert.equal((await used(db, 'youtube', T0)).unitsToday, 0, 'Stoa’s own YouTube budget is untouched');
});

test('only four YouTube reads can be asked for, each within its bounds', async () => {
  const method = (body) => youtubeJob(body)?.method ?? null;
  assert.equal(method({ ask: 'channel', handle: '@ycombinator' }), 'channels');
  assert.equal(method({ ask: 'uploads', playlist: 'UUcefcZRL2oaA_uBNeo5UOWg' }), 'playlistItems');
  assert.equal(method({ ask: 'uploads', playlist: 'UUcefcZRL2oaA_uBNeo5UOWg', page: 'CAUQAA' }), 'playlistItems');
  assert.equal(method(VIDEOS), 'videos');
  assert.equal(method(SEARCH), 'search');
  for (const bad of [
    null,
    {},
    { ask: 'captions', id: 'x' },
    { ask: 'channel', handle: 'https://example.com' },
    { ask: 'channel' },
    { ask: 'uploads', playlist: '../videos' },
    { ask: 'uploads', playlist: 'UUcefcZRL2oaA_uBNeo5UOWg', page: 'a&key=b' },
    { ask: 'videos', ids: [] },
    { ask: 'videos', ids: Array(51).fill('12oXGI1DWaE') },
    { ask: 'videos', ids: ['12oXGI1DWaE,x'] },
    { ...SEARCH, q: ' ' },
    { ...SEARCH, q: 'x'.repeat(101) },
    { ...SEARCH, after: '2026-12-01T00:00:00Z' },
    { ...SEARCH, after: SEARCH.before, before: SEARCH.after },
    { ...SEARCH, after: 'yesterday' },
    { ...SEARCH, after: [SEARCH.after] },
    { ask: 'channel', handle: ['@ycombinator'] },
    { ask: 'channel', handle: { toString: 'x' } },
    { ask: 'uploads', playlist: 12345678901 },
    { ask: 'uploads', playlist: 'UUcefcZRL2oaA_uBNeo5UOWg', page: null },
    { ask: 'videos', ids: [['12oXGI1DWaE']] },
  ])
    assert.equal(method(bad), null, JSON.stringify(bad));
  const { call, sent, db } = start();
  assert.equal((await call('youtube', { ask: 'captions' })).status, 400);
  assert.equal(sent.length, 0);
  assert.equal((await used(db, 'newsletter', T0)).unitsToday, 0);
});

test('YouTube reads and searches each stop at their daily limit, and leave the paid calls theirs', async () => {
  const { call, sent, db } = start();
  await db.migrate();
  for (let i = 0; i < YOUTUBE_SEARCHES_PER_DAY; i++)
    await reserveCall(db, 'youtube-search', { usd: 0, perDay: YOUTUBE_SEARCHES_PER_DAY }, T0);
  assert.equal((await call('youtube', SEARCH)).status, 429);
  const read = await call('youtube', VIDEOS);
  assert.deepEqual([read.status, JSON.parse(read.text)], [200, { items: [], next: null }], 'reads have their own limit');
  for (let i = 1; i < YOUTUBE_PER_DAY; i++) await reserveCall(db, 'youtube', { usd: 0, perDay: YOUTUBE_PER_DAY }, T0);
  assert.equal((await call('youtube', VIDEOS)).status, 429);
  assert.equal(sent.length, 1);
  assert.equal((await call('jev', JEV)).status, 200);
});

test('a YouTube failure gives a short reason, never YouTube’s own words', async () => {
  const refused = await start({ youtube: () => new Response('secret detail', { status: 403 }) }).call('youtube', VIDEOS);
  assert.equal(refused.status, 502);
  assert.deepEqual(JSON.parse(refused.text), { error: 'YouTube did not answer', reason: 'status 403' });
  const down = start({
    youtube: () => {
      throw new TypeError('secret detail');
    },
  });
  assert.equal(JSON.parse((await down.call('youtube', VIDEOS)).text).reason, 'call failed');
});
