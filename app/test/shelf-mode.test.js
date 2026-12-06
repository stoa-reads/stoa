import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { readerEraseWrites } from '../src/account-delete.js';

// Per-account list mode (SPEC-MY-SHELF-AND-CLUBS §2): "Show as a list" / "Show as a shelf" in My Shelf's ⋯ is kept
// on the account, so the choice follows the reader to every device. Owner-only.
const SITE = 'https://stoareads.com';
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const now = () => 1_800_000_000_000;

async function signUp(person, body) {
  const res = await person({ origin: SITE })('POST', '/api/accounts', body);
  assert.equal(res.status, 201, res.text);
  const token = new URL(res.body.signInUrl).hash.slice(1);
  const browser = person();
  assert.equal((await browser('POST', '/api/login', { token })).status, 200);
  return browser;
}

test('list mode is null until chosen, then kept on the account and read back by GET /api/me/books', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana Lima', email: 'ana@x.org' });
  const bo = await signUp(person, { name: 'Bo Chen', email: 'bo@x.org' });

  assert.equal((await ana('GET', '/api/me/books')).body.shelfMode, null, 'no choice yet: the page keeps its device choice');

  const put = await ana('PUT', '/api/me/books/mode', { mode: 'list' });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual(put.body, { shelfMode: 'list' });
  assert.equal((await ana('GET', '/api/me/books')).body.shelfMode, 'list');
  assert.equal((await bo('GET', '/api/me/books')).body.shelfMode, null, "one reader's choice is theirs alone");

  assert.equal((await ana('PUT', '/api/me/books/mode', { mode: 'shelf' })).status, 200);
  assert.equal((await ana('GET', '/api/me/books')).body.shelfMode, 'shelf', 'choosing again replaces it');
});

test('list mode takes only list or shelf, and needs an account', async () => {
  const { person } = setup({ env: HOSTED, now });
  const ana = await signUp(person, { name: 'Ana Lima', email: 'ana@x.org' });
  for (const mode of ['covers', '', null, 1, 'LIST', undefined])
    assert.equal((await ana('PUT', '/api/me/books/mode', { mode })).status, 400, String(mode));
  assert.equal((await ana('GET', '/api/me/books')).body.shelfMode, null);
  const stranger = person();
  assert.equal((await stranger('PUT', '/api/me/books/mode', { mode: 'list' })).status, 401);
});

test('account erasure takes the list-mode row with the reader', () => {
  const sql = readerEraseWrites('R').map(([s]) => s);
  assert.ok(sql.includes('DELETE FROM reader_prefs WHERE reader_id = ?'));
});

test("the app's own My Shelf saves list mode to the account too", async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/reading.js', import.meta.url), 'utf8');
  assert.match(src, /saveMode: \(mode\) => api\('PUT', '\/api\/me\/books\/mode', \{ mode \}\),/);
  const lib = readFileSync(new URL('../public/library/library.js', import.meta.url), 'utf8');
  assert.match(lib, /Promise\.resolve\(site\.saveMode\?\.\(asList \? 'list' : 'shelf'\)\)\.catch\(\(\) => \{\}\);/);
});
