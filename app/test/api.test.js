import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { createDb, sqliteAdapter, SCHEMA } from '../src/db.js';
import { SECURITY_HEADERS } from '../src/security-headers.js';
import { createApp } from '../server.js';

const memoryDb = () => createDb(sqliteAdapter(new DatabaseSync(':memory:')));
const get = (db, path, env) => handleApi(new Request(`http://stoa.test${path}`), db, { env });

test('health check creates the schema and answers ok', async () => {
  const db = memoryDb();
  const res = await get(db, '/api/health');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  const tables = (await db.all("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
  for (const t of ['clubs', 'members', 'books', 'gatherings', 'venn_polls', 'reviews', 'posts']) assert.ok(tables.includes(t), t);
});

test('health says whether the Google Books key is set, never its value', async () => {
  const db = memoryDb();
  const off = await (await get(db, '/api/health')).json();
  assert.equal(off.googleBooksKey, false);
  const res = await get(db, '/api/health', { GOOGLE_BOOKS_API_KEY: 'k-SECRET-9' });
  const text = await res.text();
  assert.equal(JSON.parse(text).googleBooksKey, true);
  assert.ok(!text.includes('k-SECRET-9'));
});

test('health says when the timer last ran, and 503 when the database can’t answer', async () => {
  const db = memoryDb();
  assert.equal((await (await get(db, '/api/health')).json()).timerLastRanAt, null);
  const { runNotifications } = await import('../src/notify.js');
  await runNotifications(db, { now: 1_800_000_000_000 });
  assert.equal((await (await get(db, '/api/health')).json()).timerLastRanAt, 1_800_000_000_000);

  const down = { ...db, migrate: async () => {}, first: async () => Promise.reject(new Error('D1 unavailable')) };
  const errors = console.error;
  console.error = () => {};
  try {
    const res = await get(down, '/api/health');
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { ok: false, version: '0.1.0', database: false });
  } finally {
    console.error = errors;
  }
});

test('the schema can run twice', async () => {
  const raw = new DatabaseSync(':memory:');
  for (let i = 0; i < 2; i++) for (const sql of SCHEMA) raw.exec(sql);
});

test('ratings must be half stars between 0.5 and 5', async () => {
  const db = memoryDb();
  const insert = (halves) =>
    db.run('INSERT INTO reviews (id, book_id, member_id, rating_halves, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', [
      `r${halves}`,
      'b',
      `m${halves}`,
      halves,
    ]);
  await insert(1);
  await insert(10);
  await assert.rejects(insert(0));
  await assert.rejects(insert(11));
});

test('config reports the Venn server and whether email is on', async () => {
  const db = memoryDb();
  assert.deepEqual(await (await get(db, '/api/config', {})).json(), {
    name: 'Stoa',
    version: '0.1.0',
    venn: 'https://venn.day',
    email: false,
    push: false,
    sms: false,
    recovery: false,
    amazonAffiliate: false,
    amazonTag: null,
    private: false,
    about: null,
    site: null,
    inviteOnly: false,
    providers: [],
    ask: false,
    questions: false,
    shelf3: false,
    forYou: true,
    devApi: false,
    jev: false,
    yt: false,
    xai: false,
    home: null,
  });
  const custom = await (
    await get(db, '/api/config', { VENN_URL: 'https://venn.example.com/', EMAIL_FROM: 'a@b.c', RESEND_API_KEY: 'k' })
  ).json();
  assert.equal(custom.venn, 'https://venn.example.com');
  assert.equal(custom.email, true);
  const tagged = await (await get(db, '/api/config', { AMAZON_AFFILIATE_TAG: 'club-20' })).json();
  assert.equal(tagged.amazonAffiliate, true);
  assert.equal(tagged.amazonTag, 'club-20');
});

test("stoareads.app ships Stoa's Associates tag as a plain var, in production and previews", async () => {
  const { readFileSync } = await import('node:fs');
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const vars = (section) => toml.split(/^\[/m).find((b) => b.startsWith(section));
  for (const s of ['vars]', 'previews.vars]']) assert.match(vars(s), /^AMAZON_AFFILIATE_TAG = "stoareads-20"$/m, s);
  const ui = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /AFFILIATE_NOTE = 'As an Amazon Associate, Stoa earns from qualifying purchases\.'/);
  for (const f of ['shelf.js', 'talk.js', 'help.js', 'rankings.js', 'reading.js', 'discover.js']) {
    const js = readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(js, /club may earn|club’s Associates tag/, f);
  }
  const discover = readFileSync(new URL('../public/discover.js', import.meta.url), 'utf8');
  assert.match(discover, /\.\.\.\(panelTag \? \{ tag: panelTag \} : \{\}\)/, "Discover's Search Amazon carries the tag");
  assert.match(discover, /panelTag \? h\('p', \{ class: 'muted small bp-note' \}, AFFILIATE_NOTE\) : null/);
});

test('unknown API routes are JSON 404s with security headers', async () => {
  const res = await get(memoryDb(), '/api/nope');
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Not found' });
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
});

test('public/_headers matches SECURITY_HEADERS', () => {
  const lines = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').split('\n');
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    const line = lines.find((l) => l.trim().toLowerCase().startsWith(`${name}:`));
    assert.ok(line, `missing ${name}`);
    assert.equal(line.slice(line.indexOf(':') + 1).trim(), value);
  }
});

test('the Node server serves the API, static files and the app shell', async () => {
  const { server } = createApp();
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try {
    assert.equal((await (await fetch(`${base}/api/health`)).json()).ok, true);
    const home = await fetch(`${base}/`);
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.match(await home.text(), /A porch for your book club/);
    assert.ok((await fetch(`${base}/styles.css`)).headers.get('content-type').startsWith('text/css'));
    assert.match(await (await fetch(`${base}/club/anything`)).text(), /<html/);
    assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 403);
  } finally {
    server.close();
  }
});
