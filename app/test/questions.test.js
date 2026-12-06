import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, newClub } from './helpers.js';
import { clearQuestionsCache, goodQuestions, LITTLE_KNOWN } from '../src/questions.js';

const HOSTED = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoa.test', ANTHROPIC_API_KEY: 'test-key-not-real' };
const T0 = 1_800_000_000_000;

const SIX = [
  'Which of Marcus’s habits would you actually try this week, and why that one?',
  'How does writing to himself change the way he sounds compared with a speech?',
  'What does he seem most afraid of, judging by what he keeps repeating?',
  'Where did you disagree with him, and what would you tell him instead?',
  'Which short entry stayed with you after you closed the book?',
  'How would these notes read if a modern manager had written them?',
];

// A stand-in for the Claude API that answers with `answer` as structured output.
function fakeClaude(answer = { known: 'well', questions: SIX }, { status = 200, stop = 'end_turn' } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
    if (status !== 200)
      return new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'boom' } }), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    return new Response(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-5-5',
        content: [{ type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }],
        stop_reason: stop,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  return { calls, fetchImpl };
}

async function signUp(person, body) {
  const res = await person({ origin: 'https://stoareads.com', 'cf-connecting-ip': '203.0.113.9' })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) })).status, 200);
  return browser;
}

// A club with an organizer, a member (Ana), and a gathering about `book`.
async function club({
  env = HOSTED,
  fake = fakeClaude(),
  book = { title: 'Meditations', authors: ['Marcus Aurelius'], year: 180 },
} = {}) {
  const { person, db } = setup({ env, fetchImpl: fake.fetchImpl, now: () => T0 });
  let org;
  let code;
  if (env.SITE_URL) {
    org = await signUp(person, { name: 'Rowan', email: 'rowan@example.com' });
    code = (await org('POST', '/api/me/clubs', { clubName: 'Porch Readers', timezone: 'UTC' })).body.club.inviteCode;
  } else {
    const made = await newClub(person);
    org = made.org;
    code = made.club.inviteCode;
  }
  const ana = env.SITE_URL ? await signUp(person, { name: 'Ana', email: 'ana@example.com' }) : person();
  const joined = await ana('POST', '/api/join', { code, name: 'Ana', email: 'ana@example.com' });
  assert.ok(joined.status < 300, joined.text);
  const b = book ? (await org('POST', '/api/books', book)).body.book : null;
  const g = (await org('POST', '/api/gatherings', { title: 'Spring', startsAt: T0 + 864e5, bookId: b?.id })).body.gathering;
  return { org, ana, g, db, calls: fake.calls };
}

beforeEach(() => clearQuestionsCache());

test('only open, short questions that end in a question mark are kept, six at most', () => {
  const out = goodQuestions([
    '1. What did you make of the ending?',
    'Did you like it?',
    'Discuss the role of fate in the book?',
    'Is Marcus a hypocrite?',
    'What would you tell the author if you met them over dinner tonight, given everything you have read so far, and also why?',
    'Which chapter felt longest',
    'What did you make of the ending?',
    ...SIX,
    'One more open question that should not fit here?',
  ]);
  assert.equal(out[0], 'What did you make of the ending?', 'numbering is taken off');
  assert.equal(out.length, 6);
  assert.ok(out.every((q) => q.endsWith('?') && q.split(' ').length <= 25));
  assert.ok(!out.some((q) => /^(did|is|discuss)\b/i.test(q)));
  assert.deepEqual(goodQuestions(null), []);
});

test('hidden unless this is a hosted Stoa with a key', async () => {
  for (const env of [{}, { SITE_URL: 'https://stoareads.com' }, { ANTHROPIC_API_KEY: 'k' }]) {
    const fake = fakeClaude();
    const { org, g } = await club({ env, fake });
    assert.equal((await org('GET', '/api/config')).body.questions, false);
    assert.equal((await org('POST', `/api/gatherings/${g.id}/questions/draft`, {})).status, 404);
    assert.equal(fake.calls.length, 0);
  }
  const { org } = await club();
  assert.equal((await org('GET', '/api/config')).body.questions, true);
});

test('organizers only, and the gathering needs a book', async () => {
  const { ana, g, calls } = await club();
  assert.equal((await ana('POST', `/api/gatherings/${g.id}/questions/draft`, {})).status, 403);
  const bare = await club({ book: null });
  const res = await bare.org('POST', `/api/gatherings/${bare.g.id}/questions/draft`, {});
  assert.equal(res.status, 400);
  assert.match(res.body.error, /Pick the book/);
  assert.equal(calls.length + bare.calls.length, 0);
});

test('drafts six questions from the book and the note, and shares nothing', async () => {
  const { org, ana, g, calls } = await club();
  const res = await org('POST', `/api/gatherings/${g.id}/questions/draft`, { note: 'We’re at book 4. Keep it light.' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.questions, SIX);
  assert.equal(res.body.note, null);

  assert.equal(calls.length, 1);
  const call = calls[0].body;
  assert.equal(call.model, 'claude-sonnet-5-5');
  assert.equal(call.output_config.format.type, 'json_schema');
  const prompt = call.messages[0].content;
  assert.match(prompt, /Title: Meditations\nAuthor: Marcus Aurelius\nPublished: 180/);
  assert.match(prompt, /The organizer's note: We’re at book 4\. Keep it light\./);
  assert.ok(!/Rowan|Ana|example\.com|Porch Readers|Spring/.test(JSON.stringify(call)), 'no names, emails or club details');
  assert.match(call.system[0].text, /never start with is, are, do/);

  // Nothing was saved or posted: the gathering and its talk are as they were.
  assert.deepEqual((await ana('GET', `/api/gatherings/${g.id}`)).body.gathering.questions, []);
  assert.deepEqual((await ana('GET', `/api/posts?on=gathering:${g.id}`)).body.posts, []);
});

test('a book Claude barely knows gets general questions and an honest note', async () => {
  const fake = fakeClaude({ known: 'little', questions: SIX.slice(0, 3) });
  const { org, g } = await club({ fake, book: { title: 'The Ledger of Small Hours', authors: ['A. Nobody'] } });
  const res = await org('POST', `/api/gatherings/${g.id}/questions/draft`, {});
  assert.equal(res.status, 200);
  assert.equal(res.body.note, LITTLE_KNOWN);
  assert.equal(res.body.questions.length, 3);
});

test('an error, a refusal or nothing usable says so plainly', async () => {
  for (const fake of [
    fakeClaude({}, { status: 500 }),
    fakeClaude({ known: 'well', questions: [] }, { stop: 'refusal' }),
    fakeClaude('not json'),
    fakeClaude({ known: 'well', questions: ['Did you like it?', 'Discuss.'] }),
  ]) {
    clearQuestionsCache();
    const { org, g } = await club({ fake });
    const res = await org('POST', `/api/gatherings/${g.id}/questions/draft`, {});
    assert.equal(res.status, 503);
    assert.match(res.body.error, /couldn’t draft questions/);
  }
});

test('five drafts per gathering a day; the same draft again comes from the cache', async () => {
  const { org, g, calls } = await club();
  const first = await org('POST', `/api/gatherings/${g.id}/questions/draft`, {});
  const same = await org('POST', `/api/gatherings/${g.id}/questions/draft`, {});
  assert.deepEqual(same.body, first.body);
  assert.equal(calls.length, 1, 'the same book and note are answered once');
  for (let i = 0; i < 4; i++)
    assert.equal((await org('POST', `/api/gatherings/${g.id}/questions/draft`, { again: true })).status, 200);
  const res = await org('POST', `/api/gatherings/${g.id}/questions/draft`, { again: true });
  assert.equal(res.status, 429);
  assert.match(res.body.error, /5 drafts for this gathering today/);
  assert.equal(calls.length, 5);
});

test('the gathering page offers drafts to organizers only, and posting is the organizer’s step', () => {
  const src = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(src, /Draft discussion questions/);
  assert.match(src, /organizer && g\.book && config\.questions/);
  assert.match(
    src,
    /Sent to Claude with the book’s title and author to draft questions\. Don’t include personal details\. Nothing is shared until you post it\./,
  );
  assert.ok(!/AI-powered|✨/i.test(src));
});

// SP-09: without a note saying the club has finished, drafts leave out the ending, and a posted draft says Claude wrote it.
test('question drafts stay spoiler-safe by default and say where they came from (SP-09)', () => {
  const src = readFileSync(new URL('../src/questions.js', import.meta.url), 'utf8');
  assert.match(src, /doesn't say the club has finished, assume some members haven't: leave out the ending/);
  const ui = readFileSync(new URL('../public/gatherings.js', import.meta.url), 'utf8');
  assert.match(ui, /Until you say everyone’s finished, the ending stays out\./);
  assert.match(ui, /Drafted with Claude from the book’s title and author, then picked by the organizer\./);
});
