// M0 (Nov 10): no member data goes to any model. The only model-calling modules are the ones listed here, and none of
// them reads a reader's own books, ratings, events or taste. "Show me picks" (src/nextread.js), which sent a reader's
// titles and authors to Claude, is gone, and its route answers 404.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { setup } from './helpers.js';

const src = new URL('../src/', import.meta.url);
const MODEL_CALLERS =
  /from '\.\/(ai|jev|grok|rerank|search-rerank|interpret|jev-eval|meaning|diagnostics|schedule|x-[a-z-]+)\.js'|\bfetch\(/;
const MEMBER_DATA = /reader_books|reader_events|reader_taste|reader_next|readerProfile|\btune\b|rating/;

test('no model-calling module reads member data, and the next-read call is gone', () => {
  assert.ok(!existsSync(new URL('nextread.js', src)));
  for (const f of readdirSync(src).filter((f) => f.endsWith('.js') && f !== 'api.js')) {
    const text = readFileSync(new URL(f, src), 'utf8');
    if (!MODEL_CALLERS.test(text)) continue;
    assert.doesNotMatch(text, MEMBER_DATA, `${f} calls a model and reads member data`);
  }
});

test('/api/me/books/next is gone, and config no longer offers it', async () => {
  const env = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoareads.app', ANTHROPIC_API_KEY: 'k' };
  const { person } = setup({ env });
  const anon = person();
  assert.equal((await anon('GET', '/api/config')).body.next, undefined);
  assert.equal((await anon('POST', '/api/me/books/next')).status, 404);
});

test('Ask and question drafts send only what was typed and the club book: no account data, ids or shelves', async () => {
  const { clearQuestionsCache } = await import('../src/questions.js');
  clearQuestionsCache();
  const bodies = [];
  const answer = {
    picks: [
      { id: 'spqr', reason: 'Rome.', fit: 'full', missing: '' },
      { id: 'not-a-stoa-pick', reason: 'Made up.', fit: 'full', missing: '' },
    ],
    topics: [],
    known: 'well',
    questions: ['What did you make of the ending of the book?'],
  };
  const fetchImpl = async (url, init) => {
    bodies.push(String(init.body));
    return new Response(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-test',
        content: [{ type: 'text', text: JSON.stringify(answer) }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const env = { SITE_URL: 'https://stoareads.com', APP_URL: 'https://stoa.test', ANTHROPIC_API_KEY: 'test-key-not-real' };
  const { person } = setup({ env, fetchImpl, now: () => 1_800_000_000_000 });
  const signUp = async (name, email) => {
    const res = await person({ origin: env.SITE_URL, 'cf-connecting-ip': '203.0.113.7' })('POST', '/api/accounts', {
      name,
      email,
    });
    assert.equal(res.status, 201, res.text);
    const b = person();
    await b('POST', '/api/login', { token: new URL(res.body.signInUrl).hash.slice(1) });
    return b;
  };
  const rowan = await signUp('Quillon Varga', 'quillon@example.com');
  const mine = await rowan('POST', '/api/me/books', {
    title: 'Zyxwv Private Shelf Book',
    authors: ['Ottoline Qbert'],
    shelf: 'reading',
  });
  assert.ok(mine.status < 300, mine.text);
  const me = (await rowan('GET', '/api/me')).body;
  const club = (await rowan('POST', '/api/me/clubs', { clubName: 'Porch Readers', timezone: 'UTC' })).body.club;
  const book = (await rowan('POST', '/api/books', { title: 'Meditations', authors: ['Marcus Aurelius'] })).body.book;
  const g = (await rowan('POST', '/api/gatherings', { title: 'Spring', startsAt: 1_800_000_000_000 + 864e5, bookId: book.id }))
    .body.gathering;

  const asked = await rowan('POST', '/api/picks/ask', { q: 'something on ancient Rome' });
  assert.equal(asked.status, 200, asked.text);
  assert.deepEqual(
    asked.body.picks.map((p) => p.id),
    ['spqr'],
    'only Stoa picks come back',
  );
  const drafted = await rowan('POST', `/api/gatherings/${g.id}/questions/draft`, { note: 'We are at chapter 8.' });
  assert.equal(drafted.status, 200, drafted.text);

  assert.equal(bodies.length, 2);
  const sent = bodies.join('\n');
  for (const secret of [
    'Quillon',
    'Varga',
    'quillon@example.com',
    'Zyxwv',
    'Ottoline',
    'Porch Readers',
    mine.body.book.id,
    club.id,
    g.id,
    book.id,
    me.account?.id,
    me.member?.id,
  ].filter(Boolean))
    assert.ok(!sent.includes(String(secret)), `${secret} reached a prompt`);
  assert.doesNotMatch(sent, /\((want|reading|read|dnf)\)|"shelf"|rating/i);
});
