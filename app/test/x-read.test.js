import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.js';
import { used } from '../src/usage.js';
import { bookLines, postIdOf, readLookupUrl, readPost, repliesUrl, storedRead, xReadSettings } from '../src/x-read.js';

const TOKEN = 'test-token-0123456789abcdefghijklmnopqrstuv';
const POST = '2135465868285157445';
const AUTHOR = '1234567890';
const ENV = {
  X_BEARER_TOKEN: 'x-test-token-not-real',
  X_API_MONTHLY_USD_CAP: '50',
  X_READ: 'on',
  X_READ_SHA256: createHash('sha256').update(TOKEN).digest('hex'),
};
const NOW = Date.parse('2026-12-23T04:00:00Z');
const SECRET_TEXT = 'my secret words';

const LOOKUP = {
  data: [
    {
      id: POST,
      text: `Books I loved this year: Algorithms to Live By, and more. ${SECRET_TEXT}`,
      author_id: AUTHOR,
      conversation_id: POST,
      created_at: '2026-12-22T23:00:00.000Z',
      public_metrics: {
        like_count: 1200,
        retweet_count: 80,
        reply_count: 3,
        quote_count: 9,
        bookmark_count: 400,
        impression_count: 90000,
      },
      attachments: { media_keys: ['3_1'] },
    },
  ],
  includes: { users: [{ id: AUTHOR, username: 'ReadsWithRavi' }], media: [{ media_key: '3_1', type: 'photo' }] },
};
const REPLIES = {
  data: [
    { id: '2135465868285157500', text: `Add The Almanack of Naval Ravikant! ${SECRET_TEXT}`, author_id: '555' },
    { id: '2135465868285157501', text: 'Great list! Also:\n1. The Quiet Engine by Mara Lindqvist\n2. Sapiens', author_id: '556' },
    { id: '2135465868285157502', text: 'Algorithms to Live By is the best', author_id: '557' },
  ],
};

function fake({ lookup = LOOKUP, replies = REPLIES, lookupStatus = 200, repliesStatus = 200 } = {}) {
  const sent = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(String(url));
    assert.equal(u.hostname, 'api.x.com', 'only X is called');
    assert.equal(init.headers.Authorization, `Bearer ${ENV.X_BEARER_TOKEN}`);
    sent.push(u);
    if (u.pathname === '/2/tweets') return new Response(JSON.stringify(lookup), { status: lookupStatus });
    if (u.pathname === '/2/tweets/search/recent') return new Response(JSON.stringify(replies), { status: repliesStatus });
    throw new Error(`unexpected ${u}`);
  };
  return { sent, fetchImpl };
}

test('settings: on only with the switch, the X token, the monthly cap and a token hash; limits in range', () => {
  const s = xReadSettings(ENV);
  assert.equal(s.maxReplies, 50);
  assert.equal(s.dailyMax, 40);
  assert.ok(Math.abs(s.worstUsd - (0.005 + 0.01 + 50 * 0.005)) < 1e-9);
  assert.equal(xReadSettings({ ...ENV, X_READ: 'off' }), null);
  assert.equal(xReadSettings({ ...ENV, X_BEARER_TOKEN: '' }), null);
  assert.equal(xReadSettings({ ...ENV, X_API_MONTHLY_USD_CAP: '' }), null);
  assert.equal(xReadSettings({ ...ENV, X_READ_SHA256: 'abc' }), null);
  assert.equal(xReadSettings({ ...ENV, X_POST_BOOKS_READ_SHA256: ENV.X_READ_SHA256.toUpperCase() }), null, 'its own token');
  assert.equal(xReadSettings({ ...ENV, X_READ_MAX_REPLIES: '101' }), null);
  assert.equal(xReadSettings({ ...ENV, X_READ_MAX_REPLIES: '5' }), null);
  assert.equal(xReadSettings({ ...ENV, X_READ_DAILY_MAX: '0' }), null);
  assert.equal(xReadSettings({ ...ENV, X_API_MONTHLY_USD_CAP: '500' }).monthlyCap, 50, 'never above $50');
});

test('post refs: an id, or an https x.com / twitter.com status link; anything else is refused', () => {
  assert.equal(postIdOf(POST), POST);
  assert.equal(postIdOf(`https://x.com/readswithravi/status/${POST}?a=CjcL&s=46`), POST);
  assert.equal(postIdOf(`https://twitter.com/i/web/status/${POST}`), POST);
  assert.equal(postIdOf(`https://mobile.x.com/lennysan/status/${POST}/`), POST);
  for (const bad of [
    '',
    'abc',
    `http://x.com/a/status/${POST}`,
    `https://evil.com/a/status/${POST}`,
    `https://x.com/a/likes/${POST}`,
    null,
  ])
    assert.equal(postIdOf(bad), null, String(bad));
});

test('the calls: lookup asks for metrics, conversation, long text, media and the author; replies by conversation', () => {
  const l = new URL(readLookupUrl(POST));
  assert.equal(l.searchParams.get('ids'), POST);
  for (const f of ['public_metrics', 'conversation_id', 'note_tweet', 'entities', 'created_at', 'author_id'])
    assert.ok(l.searchParams.get('tweet.fields').split(',').includes(f), f);
  assert.equal(l.searchParams.get('expansions'), 'author_id,attachments.media_keys');
  const r = new URL(repliesUrl(POST, 50));
  assert.equal(r.searchParams.get('query'), `conversation_id:${POST} -is:retweet`);
  assert.equal(r.searchParams.get('max_results'), '50');
});

test('a read: metrics, books from the post and its replies, settled cost; no text kept anywhere', async () => {
  const { db } = setup();
  const f = fake();
  const out = await readPost(db, POST, { env: ENV, now: NOW, fetchImpl: f.fetchImpl });
  assert.equal(out.status, 'ok');
  assert.equal(f.sent.length, 2);
  // post $0.005 + author $0.01 + 3 replies at $0.005
  assert.equal(out.cost_usd, 0.03);
  assert.equal((await used(db, 'xapi', NOW)).usdThisMonth, 0.03);
  const r = out.read;
  assert.equal(r.url, `https://x.com/readswithravi/status/${POST}`);
  assert.deepEqual(r.metrics, { likes: 1200, reposts: 80, replies: 3, quotes: 9, bookmarks: 400, impressions: 90000 });
  assert.equal(r.images, 1);
  assert.equal(r.needs_image_read, false, 'the post names a book in its text');
  assert.equal(r.replies_read, 3);
  assert.equal(r.replies_partial, false);
  assert.deepEqual(
    r.books.map((b) => [b.book_id, b.in_post, b.replies]),
    [
      ['algorithms-to-live-by-christian', true, ['2135465868285157502']],
      ['almanack-of-naval-ravikant-jorgenson', false, ['2135465868285157500']],
    ],
  );
  // Nothing of the text is stored.
  assert.deepEqual(r.unmatched, [
    { title: 'The Quiet Engine', author: 'Mara Lindqvist', in_post: false, post_id: '2135465868285157501' },
  ]);
  for (const t of ['x_reads', 'x_read_books', 'x_read_calls', 'x_read_leads'])
    assert.doesNotMatch(JSON.stringify(await db.all(`SELECT * FROM ${t}`)), /secret|loved|Great list/i, t);
  // A second ask within the hour is answered from D1.
  const again = await readPost(db, POST, { env: ENV, now: NOW + 60_000, fetchImpl: f.fetchImpl });
  assert.equal(again.status, 'cached');
  assert.equal(f.sent.length, 2);
});

test('an older post: replies are partial (recent search covers 7 days); an image-only post needs Grok', async () => {
  const { db } = setup();
  const lookup = structuredClone(LOOKUP);
  lookup.data[0].created_at = '2026-11-30T12:00:00.000Z';
  lookup.data[0].text = 'My favourite reads of the year 👇';
  const out = await readPost(db, POST, { env: ENV, now: NOW, fetchImpl: fake({ lookup, replies: {} }).fetchImpl });
  assert.equal(out.status, 'ok');
  assert.equal(out.read.replies_partial, true);
  assert.equal(out.read.needs_image_read, true);
  assert.deepEqual(out.read.books, []);
});

test('failures: refused costs nothing; gone deletes what we kept; replies failing after send keep their worst case', async () => {
  const { db } = setup();
  const refused = await readPost(db, POST, { env: ENV, now: NOW, fetchImpl: fake({ lookupStatus: 401 }).fetchImpl });
  assert.equal(refused.status, 'refused');
  assert.equal(refused.cost_usd, 0);
  await readPost(db, POST, { env: ENV, now: NOW + 1, fetchImpl: fake().fetchImpl });
  assert.ok(await storedRead(db, POST));
  const gone = await readPost(db, POST, {
    env: ENV,
    now: NOW + 2 * 3_600_000,
    fetchImpl: fake({ lookup: { errors: [{ title: 'Not Found Error' }] } }).fetchImpl,
  });
  assert.equal(gone.status, 'not_found');
  assert.equal(await storedRead(db, POST), null);
  assert.equal((await db.all('SELECT * FROM x_read_books')).length, 0);
  const bad = await readPost(db, POST, { env: ENV, now: NOW + 4 * 3_600_000, fetchImpl: fake({ repliesStatus: 500 }).fetchImpl });
  assert.equal(bad.status, 'replies_error');
  assert.equal(bad.cost_usd, 0.015 + 0.25);
  assert.equal(bad.read.replies_partial, true);
});

test('caps: the monthly cap refuses before any call; the daily limit holds', async () => {
  const { db } = setup();
  const f = fake();
  const full = await readPost(db, POST, { env: { ...ENV, X_API_MONTHLY_USD_CAP: '0.2' }, now: NOW, fetchImpl: f.fetchImpl });
  assert.equal(full.status, 'month_cap');
  assert.equal(f.sent.length, 0);
  const env = { ...ENV, X_READ_DAILY_MAX: '2' };
  assert.equal(
    (await readPost(db, '1', { env, now: NOW, fetchImpl: fake({ lookup: { data: [] } }).fetchImpl })).status,
    'not_found',
  );
  assert.equal(
    (await readPost(db, '2', { env, now: NOW + 1, fetchImpl: fake({ lookup: { data: [] } }).fetchImpl })).status,
    'not_found',
  );
  assert.equal((await readPost(db, POST, { env, now: NOW + 2, fetchImpl: f.fetchImpl })).status, 'daily_cap');
  assert.equal(f.sent.length, 0);
});

test('the route: 404 without the right token; POST reads, GET returns stored reads; never cached', async () => {
  const f = fake();
  const { person } = setup({ env: ENV, fetchImpl: f.fetchImpl, now: () => NOW });
  const p = person();
  const auth = { authorization: `Bearer ${TOKEN}` };
  for (const h of [{}, { authorization: 'Bearer wrong-token-0123456789abcdefghijklmnop' }, { authorization: `Basic ${TOKEN}` }]) {
    const r = await p.raw('POST', '/api/x-read', JSON.stringify({ post: POST }), h);
    assert.equal(r.status, 404);
  }
  assert.equal(f.sent.length, 0);
  assert.equal((await p.raw('DELETE', '/api/x-read', undefined, auth)).status, 404);
  assert.equal((await p.raw('POST', '/api/x-read', JSON.stringify({ post: 'https://evil.com/x' }), auth)).status, 400);
  const r = await p.raw('POST', '/api/x-read', JSON.stringify({ post: `https://x.com/readswithravi/status/${POST}` }), auth);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const body = await r.json();
  assert.equal(body.read.books[0].title, 'Algorithms to Live By');
  assert.doesNotMatch(JSON.stringify(body), /secret/);
  const one = await (await p.raw('GET', `/api/x-read?post=${POST}`, undefined, auth)).json();
  assert.equal(one.read.post_id, POST);
  const list = await (await p.raw('GET', '/api/x-read', undefined, auth)).json();
  assert.equal(list.reads.length, 1);
  const { person: off } = setup({ env: { ...ENV, X_READ: 'off' }, fetchImpl: f.fetchImpl });
  assert.equal((await off().raw('GET', '/api/x-read', undefined, auth)).status, 404);
});

test('wrangler.toml turns reads on inside the $50 monthly cap, and the deletion runbook covers the new tables', () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const v = (k) => new RegExp(`^${k} = "([^"]*)"`, 'm').exec(toml)?.[1];
  assert.equal(v('X_READ'), 'on');
  assert.match(v('X_READ_SHA256'), /^[0-9a-f]{64}$/);
  assert.notEqual(v('X_READ_SHA256'), v('X_POST_BOOKS_READ_SHA256'), 'not the x-post-books token');
  assert.ok(Number(v('X_API_MONTHLY_USD_CAP')) <= 50);
  assert.doesNotMatch(toml, /X_BEARER_TOKEN = /, 'the token is a secret, never a var');
  const doc = readFileSync(new URL('../docs/X-DELETION.md', import.meta.url), 'utf8');
  for (const t of ['x_reads', 'x_read_books', 'x_read_calls', 'x_read_leads'])
    assert.match(doc, new RegExp(`DELETE FROM ${t} WHERE`), t);
});

test('book-shaped lines: list lines and quoted titles with an author; never a bare quote, a sentence or an over-long title (Forge)', () => {
  const text = [
    'My top reads this year:',
    '1. The Quiet Engine by Mara Lindqvist',
    '• Working Backwards – Colin Bryar',
    '- some lowercase thing by nobody',
    'Loved "Seeing Like a State" by James C. Scott, and "a phrase with no author" too.',
    'I was moved by Jane Doe at the conference',
    'Elegant Puzzle by Will Larson',
    `2. ${'Word '.repeat(17).trim()} by Long Title`,
    `3. A Fine Title by ${'Name '.repeat(7).trim()}`,
    `4. ${'x'.repeat(121)} by Short Name`,
  ].join('\n');
  assert.deepEqual(bookLines(text), [
    { title: 'The Quiet Engine', author: 'Mara Lindqvist', line: 1 },
    { title: 'Working Backwards', author: 'Colin Bryar', line: 2 },
    { title: 'Seeing Like a State', author: 'James C. Scott', line: 4 },
    { title: 'Elegant Puzzle', author: 'Will Larson', line: 6 },
  ]);
  assert.deepEqual(bookLines('"Just a quoted phrase" was great'), [], 'a bare quoted phrase is not a book');
  for (const line of [
    '- I honestly hate this new update by Elon Musk',
    '• call me at five by Jane Doe',
    '2) my startup failed because of bad hiring – Sam Altman',
    '- DM me your email by Friday',
  ])
    assert.deepEqual(bookLines(line), [], line);
  assert.deepEqual(bookLines('- Build – Tony Fadell'), [{ title: 'Build', author: 'Tony Fadell', line: 0 }]);
});

test('unmatched leads: at most 20 a read, and none for a book already in the catalog', async () => {
  const { db } = setup();
  const lookup = structuredClone(LOOKUP);
  lookup.data[0].text = Array.from({ length: 30 }, (_, i) => `${i + 1}. Made Up Volume ${i + 1} by Ann Author`)
    .concat(['31. Algorithms to Live By by Brian Christian'])
    .join('\n');
  const out = await readPost(db, POST, { env: ENV, now: NOW, fetchImpl: fake({ lookup, replies: {} }).fetchImpl });
  assert.equal(out.read.unmatched.length, 20);
  assert.ok(!out.read.unmatched.some((u) => /Algorithms/.test(u.title)));
  assert.equal(out.read.books[0].book_id, 'algorithms-to-live-by-christian');
});

test('a catalog title with a subtitle matches by its main part (Theo, Dec 24)', async () => {
  const { subtitleAwareMatcher, mainTitle } = await import('../src/x-read.js');
  assert.equal(mainTitle('How Innovation Works: And Why It Flourishes in Freedom'), 'How Innovation Works');
  assert.equal(mainTitle('Build – The Unorthodox Guide'), 'Build');
  assert.equal(mainTitle('Range (Why Generalists Triumph)'), 'Range');
  const m = subtitleAwareMatcher([
    ['hiw', 'How Innovation Works: And Why It Flourishes in Freedom', ['Matt Ridley']],
    ['run', 'What I Talk About When I Talk About Running: A Memoir', ['村上春樹']],
    ['ym', 'Young Money', ['Kevin Roose']],
  ]);
  assert.deepEqual(m('How Innovation Works by Matt Ridley'), ['hiw'], 'a short main part with the surname');
  assert.deepEqual(m('love how innovation works here'), [], 'a short main part without the surname is not a match');
  assert.deepEqual(m('What I Talk About When I Talk About Running, Murakami'), ['run'], 'a long main part alone');
  assert.deepEqual(m('Young Money by Jack Raines'), [], 'a two-word title still needs its own author');
  // Long main parts that are ordinary phrases need the surname (Vera on #50).
  const p = subtitleAwareMatcher([
    ['odell', 'How to Do Nothing: Resisting the Attention Economy', ['Jenny Odell']],
    ['porter', 'And On That Bombshell: Inside the Madness and Genius of Top Gear', ['Richard Porter']],
    ['hendren', 'What Can a Body Do?: How We Meet the Built World', ['Sara Hendren']],
    ['jahren', 'The Story of More: How We Got to Climate Change', ['Hope Jahren']],
    ['long', 'The Molecule of More: How a Single Chemical in Your Brain Drives Love', ['Daniel Z. Lieberman', 'Michael E. Long']],
  ]);
  for (const t of [
    'learning how to do nothing',
    'and on that bombshell',
    'what can a body do?',
    'the story of more people moving',
    'the molecule of more is dopamine',
  ])
    assert.deepEqual(p(t), [], `"${t}" is a phrase, not a book`);
  assert.deepEqual(p('How to Do Nothing by Jenny Odell'), ['odell'], 'with the surname it still matches');
});
