import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { setup } from './helpers.js';
import {
  clearAskCache,
  cleanAsk,
  validPicks,
  lengthWish,
  fictionWish,
  NOTHING_FITS,
  PARTLY_FITS,
  FICTION_NONE,
  FICTION_CLOSEST,
  ASK_TIMEOUT_MS,
  ASK_PROVIDER,
  ASK_CEILING_USD,
  askUsdCap,
  askWorstUsd,
} from '../src/ask.js';

const HOSTED = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoa.test', ANTHROPIC_API_KEY: 'test-key-not-real' };

// A stand-in for the Claude API: records each request and answers with `picks` as structured output.
function fakeClaude(answer = { picks: [] }, { status = 200, stop = 'end_turn' } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
    if (status !== 200)
      return new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'boom' } }), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const text = typeof answer === 'string' ? answer : JSON.stringify(answer);
    return new Response(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-5-5',
        content: [{ type: 'text', text }],
        stop_reason: stop,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  return { calls, fetchImpl };
}

beforeEach(() => clearAskCache());

test('the request is tidied and cut to 300 characters', () => {
  assert.equal(cleanAsk('  something   short\n on grief '), 'something short on grief');
  assert.equal(cleanAsk('x'.repeat(400)).length, 300);
  assert.equal(cleanAsk(undefined), '');
});

test('only books on our list come back, once each, at most three', () => {
  const out = validPicks({
    picks: [
      { id: 'made-up-book', reason: 'Invented.' },
      { id: 'meditations', reason: 'A calm start.' },
      { id: 'meditations', reason: 'Again.' },
      { id: 'spqr', reason: '' },
      { id: 'spqr', reason: 'Rome, told well.' },
      { id: 'enchiridion', reason: 'Short.' },
      { id: 'letters-from-a-stoic', reason: 'One too many.' },
    ],
  });
  assert.deepEqual(
    out.map((p) => p.id),
    ['meditations', 'spqr', 'enchiridion'],
  );
  assert.deepEqual(validPicks(null), []);
  assert.deepEqual(validPicks({ picks: 'nope' }), []);
});

test('hidden unless this is a hosted Stoa with a key', async () => {
  for (const env of [{}, { SITE_URL: 'https://stoareads.com' }, { ANTHROPIC_API_KEY: 'k' }]) {
    const { calls, fetchImpl } = fakeClaude();
    const { person } = setup({ env, fetchImpl });
    const p = person();
    assert.equal((await p('GET', '/api/config')).body.ask, false);
    assert.equal((await p('POST', '/api/picks/ask', { q: 'something short on grief' })).status, 404);
    assert.equal(calls.length, 0);
  }
  const { person } = setup({ env: HOSTED, fetchImpl: fakeClaude().fetchImpl });
  const config = (await person()('GET', '/api/config')).body;
  assert.equal(config.ask, true);
  assert.ok(!JSON.stringify(config).includes('test-key-not-real'));
});

test('asks Claude with our list and returns up to three of our books with reasons', async () => {
  const { calls, fetchImpl } = fakeClaude({
    picks: [
      { id: 'not-on-our-list', reason: 'A book Claude made up.' },
      { id: 'meditations', reason: 'Short entries you can read one at a time when grief makes long reading hard.' },
    ],
  });
  const { person } = setup({ env: HOSTED, fetchImpl });
  const res = await person()('POST', '/api/picks/ask', { q: `something short on grief ${'and more '.repeat(60)}` });
  assert.equal(res.status, 200);
  assert.equal(res.body.picks.length, 1, 'the made-up id is dropped');
  const [pick] = res.body.picks;
  assert.equal(pick.id, 'meditations');
  assert.equal(pick.title, 'Meditations');
  assert.match(pick.reason, /grief/);
  assert.equal(pick.topic.id, 'stoics');
  assert.equal(pick.cover, '/api/covers/pick/meditations?v=1');
  assert.ok(!res.text.includes('test-key-not-real'));

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.match(call.url, /\/v1\/messages$/);
  assert.equal(call.headers.get('authorization'), 'Bearer test-key-not-real');
  assert.equal(call.body.model, 'claude-haiku-5-5');
  assert.equal(call.body.output_config.format.type, 'json_schema');
  assert.ok(call.body.output_config.format.schema.properties.picks.items.properties.id.enum.includes('meditations'));
  assert.match(call.body.system[0].text, /meditations \| Meditations \| Marcus Aurelius/);
  // Reasons restate our verified list fields only: nothing invites outside knowledge about a book.
  assert.match(call.body.system[0].text, /Use only the facts in the list line/);
  assert.doesNotMatch(call.body.system[0].text, /widely known|general knowledge|what you know/i);
  // A standing rule: no reason claims or implies that a model read the book.
  assert.match(call.body.system[0].text, /Never say or imply that you have read the book/);
  const prompt = call.body.messages[0].content;
  assert.ok(prompt.length <= 300 + 'What the reader is after: '.length, 'the request is trimmed to 300 characters');
  assert.ok(!/@|example\.com/.test(JSON.stringify(call.body)), 'no email or name is sent');
});

test('nothing usable says so plainly', async () => {
  const { person } = setup({ env: HOSTED, fetchImpl: fakeClaude({ picks: [{ id: 'nope', reason: 'x' }] }).fetchImpl });
  const res = await person()('POST', '/api/picks/ask', { q: 'a cookbook for octopus' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.picks, []);
  assert.equal(res.body.note, NOTHING_FITS);
});

test('an error, a refusal or a bad answer falls back to the topics', async () => {
  for (const fake of [
    fakeClaude({}, { status: 500 }),
    fakeClaude({ picks: [] }, { stop: 'refusal' }),
    fakeClaude('not json at all'),
    { fetchImpl: async () => Promise.reject(new Error('network down')) },
  ]) {
    clearAskCache();
    const { person } = setup({ env: HOSTED, fetchImpl: fake.fetchImpl });
    const res = await person()('POST', '/api/picks/ask', { q: 'history that reads like a novel' });
    assert.equal(res.status, 503);
    assert.equal(res.body.fallback, true);
    assert.match(res.body.error, /Try a topic/);
  }
});

test('a request that is too short is refused before asking', async () => {
  const { calls, fetchImpl } = fakeClaude();
  const { person } = setup({ env: HOSTED, fetchImpl });
  assert.equal((await person()('POST', '/api/picks/ask', { q: ' a ' })).status, 400);
  assert.equal(calls.length, 0);
});

test('the same ask twice is answered once', async () => {
  const { calls, fetchImpl } = fakeClaude({ picks: [{ id: 'spqr', reason: 'Rome, told like a story.' }] });
  const { person } = setup({ env: HOSTED, fetchImpl });
  const p = person();
  const first = await p('POST', '/api/picks/ask', { q: 'History that reads like a novel' });
  const again = await p('POST', '/api/picks/ask', { q: 'history that reads like a novel!' });
  assert.deepEqual(again.body, first.body);
  assert.equal(calls.length, 1);
});

test('ten asks per address an hour, then a plain message', async () => {
  const { calls, fetchImpl } = fakeClaude({ picks: [{ id: 'spqr', reason: 'Rome.' }] });
  const { person } = setup({ env: HOSTED, fetchImpl });
  const p = person({ 'cf-connecting-ip': '203.0.113.9' });
  for (let i = 0; i < 10; i++) assert.equal((await p('POST', '/api/picks/ask', { q: `ask number ${i}` })).status, 200);
  const res = await p('POST', '/api/picks/ask', { q: 'ask number eleven' });
  assert.equal(res.status, 429);
  assert.match(res.body.error, /lot of asks/);
  assert.equal(calls.length, 10);
  // Someone else still gets an answer.
  assert.equal(
    (await person({ 'cf-connecting-ip': '203.0.113.10' })('POST', '/api/picks/ask', { q: 'another ask' })).status,
    200,
  );
});

test('a daily total across everyone', async () => {
  const { calls, fetchImpl } = fakeClaude({ picks: [{ id: 'spqr', reason: 'Rome.' }] });
  const { person } = setup({ env: { ...HOSTED, AI_DAILY_CAP: '2' }, fetchImpl });
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await person({ 'cf-connecting-ip': `198.51.100.${i}` })('POST', '/api/picks/ask', { q: `ask ${i}` })).status,
      200,
    );
  const res = await person({ 'cf-connecting-ip': '198.51.100.7' })('POST', '/api/picks/ask', { q: 'one more ask' });
  assert.equal(res.status, 429);
  assert.match(res.body.error, /ask again tomorrow/);
  assert.equal(calls.length, 2);
});

test('stoareads.com can ask; other sites cannot', async () => {
  const { fetchImpl } = fakeClaude({ picks: [{ id: 'spqr', reason: 'Rome.' }] });
  const { person } = setup({ env: HOSTED, fetchImpl });
  const site = person({ origin: 'https://stoareads.com' });
  const pre = await site.raw('OPTIONS', '/api/picks/ask', undefined, { origin: 'https://stoareads.com' });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://stoareads.com');
  const res = await site.raw('POST', '/api/picks/ask', JSON.stringify({ q: 'Rome' }), {
    origin: 'https://stoareads.com',
    'content-type': 'application/json',
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://stoareads.com');

  const evil = person();
  assert.equal((await evil.raw('OPTIONS', '/api/picks/ask', undefined, { origin: 'https://evil.example' })).status, 403);
  const bad = await evil.raw('POST', '/api/picks/ask', JSON.stringify({ q: 'Rome' }), {
    origin: 'https://evil.example',
    'content-type': 'application/json',
  });
  assert.equal(bad.status, 403);
});

test('the key is never in anything sent to a browser', () => {
  const files = readdirSync(new URL('../public/', import.meta.url), { recursive: true }).filter((f) =>
    /\.(js|html|css)$/.test(f),
  );
  for (const f of files) {
    const text = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
    assert.ok(!/ANTHROPIC_API_KEY|sk-ant-/.test(text), `${f} mentions the key`);
  }
});

test('Discover shows the ask field only when this Stoa can ask, with the plain fine print', () => {
  const src = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  // Signed out (an open Discover on stoareads.app) there's no ask: asking needs an account.
  assert.match(src, /config\.ask && me\s*\?\s*askBox\(/);
  assert.match(src, /Tell us what you’re after/);
  assert.match(src, /Sent to Claude to find books\. Don’t include personal details\. Picks come only from Stoa’s list\./);
  assert.ok(!/AI-powered|✨/i.test(src));
});

test('the app’s privacy answer names Anthropic when asking or drafting is on', () => {
  const src = readFileSync(new URL('../public/help.js', import.meta.url), 'utf8');
  assert.match(
    src,
    /config\.ask \|\| config\.questions\s*\?\s*' If you use “Tell us what you’re after” or an organizer drafts discussion questions/,
  );
  assert.match(src, /goes to Anthropic \(Claude\)\./);
  assert.match(src, /Never your name, email or anything your club wrote\./);
});

// ---- S-004: honest answers --------------------------------------------------------------------------

test('S-004: a length we know that clashes with the request is always said, whatever Claude wrote', () => {
  assert.equal(lengthWish('something short about Rome'), 'short');
  assert.equal(lengthWish('a long sweeping history'), 'long');
  assert.equal(lengthWish('history of Rome'), null);
  const out = validPicks(
    {
      picks: [
        { id: 'spqr', reason: 'Rome, told well.', fit: 'full', missing: '' },
        { id: 'enchiridion', reason: 'Tiny.', fit: 'full', missing: '' },
        { id: 'rubicon', reason: 'The Republic falls.', fit: 'partial', missing: '' },
      ],
    },
    'something short about Rome',
  );
  assert.deepEqual(
    out.map((p) => [p.id, p.fit, p.missing]),
    [
      ['spqr', 'partial', 'Longer than you asked: about 608 pages'],
      ['enchiridion', 'full', null],
      ['rubicon', 'partial', 'Only part of what you asked for'],
    ],
  );
});

test('S-004: answers carry fit, missing and the closest topics; a set with no full fit says so', async () => {
  const { calls, fetchImpl } = fakeClaude({
    picks: [{ id: 'spqr', reason: 'Rome by Mary Beard.', fit: 'partial', missing: 'Not short' }],
    topics: ['history', 'made-up', 'history', 'stoics', 'science'],
  });
  const { person } = setup({ env: HOSTED, fetchImpl });
  const res = await person()('POST', '/api/picks/ask', { q: 'something short about Rome' });
  assert.equal(res.status, 200);
  assert.equal(res.body.picks[0].fit, 'partial');
  assert.equal(res.body.picks[0].missing, 'Longer than you asked: about 608 pages');
  assert.equal(res.body.picks[0].lengthLabel, 'Long read, about 608 pages');
  assert.equal(res.body.note, PARTLY_FITS);
  assert.deepEqual(res.body.topics, [
    { id: 'history', label: 'History' },
    { id: 'stoics', label: 'The Stoics' },
  ]);
  // Claude sees each book's length (or that it isn't known) and the topics.
  const system = calls[0].body.system[0].text;
  assert.match(system, /spqr \| SPQR \| Mary Beard \| 2015 \| History \| Long read, about 608 pages \|/);
  assert.match(system, /meditations \| Meditations \| Marcus Aurelius \| c\. 180 \| The Stoics \| length not known \|/);
  assert.match(system, /\nhistory \| History \| /);
  // N-021 (D-N5 b): reasons stick to the list line's facts, so Ask can't invent book facts.
  assert.ok(
    system.includes("Use only the facts in the list line; don't add anything about the book's content, quotes, prizes or dates."),
  );
});

test('S-004: nothing fits still names the closest topics', async () => {
  const { person } = setup({ env: HOSTED, fetchImpl: fakeClaude({ picks: [], topics: ['nature'] }).fetchImpl });
  const res = await person()('POST', '/api/picks/ask', { q: 'a field guide to mushrooms of Oregon' });
  assert.deepEqual(res.body.picks, []);
  assert.equal(res.body.note, NOTHING_FITS);
  assert.deepEqual(res.body.topics, [{ id: 'nature', label: 'Nature and travel' }]);
});

test('Discover shows a partial fit and the closest topics from an ask (V-024)', () => {
  const discover = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  assert.match(discover, /book\.fit === 'partial'/, 'a partial pick says so');
  assert.match(discover, /partlyFits\(book\.missing\)/, 'with what it misses');
  assert.match(discover, /answer\.topics/, 'the closest topics come from the answer');
  assert.match(discover, /Closest on our list:/);
});

test('MISSION: an ask for a novel says plainly that Stoa only recommends nonfiction', async () => {
  for (const q of [
    'a novel about Rome',
    'a good novel',
    'a thriller for the beach',
    'short stories by Chekhov',
    'some poetry',
    'sci-fi like Dune',
  ]) {
    assert.ok(fictionWish(q), q);
  }
  for (const q of [
    'good nonfiction on Rome',
    'a non-fiction book about ships',
    'stoic philosophy',
    'history of science fiction',
    'books on poetry as a craft',
    'a book about novels and how they changed reading',
  ]) {
    assert.equal(fictionWish(q), false, q);
  }
  const none = setup({ env: HOSTED, fetchImpl: fakeClaude({ picks: [], topics: ['history'] }).fetchImpl });
  const res = await none.person()('POST', '/api/picks/ask', { q: 'a great mystery novel' });
  assert.deepEqual(res.body.picks, []);
  assert.equal(res.body.note, FICTION_NONE);
  assert.match(FICTION_NONE, /^Stoa only recommends nonfiction/);
  clearAskCache();
  const some = setup({
    env: HOSTED,
    fetchImpl: fakeClaude({
      picks: [
        { id: 'meditations', reason: 'Ancient Rome, from the inside.', fit: 'partial', missing: 'Nonfiction, not a novel' },
      ],
      topics: [],
    }).fetchImpl,
  });
  const res2 = await some.person()('POST', '/api/picks/ask', { q: 'a novel set in ancient Rome' });
  assert.equal(res2.body.picks.length, 1);
  assert.equal(res2.body.note, FICTION_CLOSEST);
  // A plain ask keeps the usual notes.
  clearAskCache();
  const plain = setup({ env: HOSTED, fetchImpl: fakeClaude({ picks: [], topics: [] }).fetchImpl });
  assert.equal((await plain.person()('POST', '/api/picks/ask', { q: 'octopus cookbooks' })).body.note, NOTHING_FITS);
});

test('a slow answer past five seconds still comes back (one call, no retry)', async () => {
  assert.equal(ASK_TIMEOUT_MS, 9000);
  const fake = fakeClaude({ picks: [{ id: 'meditations', reason: 'Short entries.' }] });
  const slow = async (url, init) => {
    await new Promise((r) => setTimeout(r, 5400));
    return fake.fetchImpl(url, init);
  };
  const { person } = setup({ env: HOSTED, fetchImpl: slow });
  const res = await person()('POST', '/api/picks/ask', { q: 'something short on grief, slowly' });
  assert.equal(res.status, 200);
  assert.equal(res.body.picks[0].id, 'meditations');
  assert.equal(fake.calls.length, 1);
});

// Ask's spend in dollars (Forge, Nov 21): reserved before the call, settled after, refused past the month's cap.
const usageRows = (db) => db.all('SELECT provider, month, usd, state FROM provider_usage WHERE provider = ?', [ASK_PROVIDER]);

test('the monthly cap is ASK_USD_MONTH within bounds, else $20, never above the ceiling', () => {
  assert.equal(askUsdCap({}), 20);
  assert.equal(askUsdCap({ ASK_USD_MONTH: '5' }), 5);
  assert.equal(askUsdCap({ ASK_USD_MONTH: '0' }), 20);
  assert.equal(askUsdCap({ ASK_USD_MONTH: 'lots' }), 20);
  assert.equal(askUsdCap({ ASK_USD_MONTH: String(ASK_CEILING_USD + 1) }), 20);
  assert.ok(ASK_CEILING_USD < 100, 'inside the $100 a month for Claude');
  // An unpriced model is reserved at the dearest listed price, so it is never cheaper than Haiku's worst case.
  assert.ok(askWorstUsd('some-new-model', 'x'.repeat(4000), 'q') > askWorstUsd('claude-haiku-5-5', 'x'.repeat(4000), 'q'));
  // One token per byte, at the cache-write price: never below what the text could cost, whatever its script.
  assert.ok(Math.abs(askWorstUsd('claude-haiku-5-5', 'x'.repeat(4000), '') - (4000 * 0.1e-6 * 1.25 + 1024 * 0.5e-6)) < 1e-12);
});

test('each ask is metered: settled to the reported cost, with no text, name or address in the row', async () => {
  const fake = fakeClaude({ picks: [{ id: 'meditations', reason: 'Short entries.' }] });
  const { db, person } = setup({ env: HOSTED, fetchImpl: fake.fetchImpl });
  const res = await person()('POST', '/api/picks/ask', { q: 'something short on grief, metered' });
  assert.equal(res.status, 200);
  const rows = await usageRows(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, 'settled');
  // 10 input and 10 output tokens on Haiku, as the stand-in reports.
  assert.ok(Math.abs(rows[0].usd - (10 * 0.1e-6 + 10 * 0.5e-6)) < 1e-12);
  const all = JSON.stringify(await db.all('SELECT * FROM provider_usage'));
  assert.doesNotMatch(all, /grief|@|example/);
  // The same ask again comes from the day's cache: no call, no new row.
  await person()('POST', '/api/picks/ask', { q: 'something short on grief, metered' });
  assert.equal((await usageRows(db)).length, 1);
  assert.equal(fake.calls.length, 1);
});

test('a failed call keeps its worst case reserved', async () => {
  const { db, person } = setup({ env: HOSTED, fetchImpl: fakeClaude({}, { status: 500 }).fetchImpl });
  const res = await person()('POST', '/api/picks/ask', { q: 'something short on grief, failing' });
  assert.equal(res.status, 503);
  const [row] = await usageRows(db);
  assert.equal(row.state, 'settled');
  assert.ok(row.usd > 0.0005, `worst case kept (${row.usd})`);
});

test('past the month’s cap, Ask sends nothing and says so', async () => {
  const fake = fakeClaude({ picks: [{ id: 'meditations', reason: 'Short entries.' }] });
  const { db, person } = setup({ env: { ...HOSTED, ASK_USD_MONTH: '1' }, fetchImpl: fake.fetchImpl });
  const month = new Date(1_800_000_000_000).toISOString().slice(0, 7);
  await db.run(
    `INSERT INTO provider_usage (id, provider, day, month, units, usd, state, at) VALUES ('x', ?, ?, ?, 0, 0.9999, 'settled', 0)`,
    [ASK_PROVIDER, `${month}-01`, month],
  );
  const res = await person()('POST', '/api/picks/ask', { q: 'something short on grief, capped' });
  assert.equal(res.status, 429);
  assert.match(res.body.error, /a lot of asks/);
  assert.equal(fake.calls.length, 0, 'no call past the cap');
  assert.equal((await usageRows(db)).length, 1);
});
