import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, newClub } from './helpers.js';
import { appSource } from './app-source.js';

// SP08-05: the emailed sign-in link brings someone back to the page they asked from, even when it
// opens in another browser (a phone's mail app), where the page they were on isn't remembered.

const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoa.test>', RESEND_API_KEY: 're_x' };
const app = appSource();

function world() {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  return { sent, ...setup({ env: EMAIL, fetchImpl }) };
}

test('the emailed link carries the page it was asked from', async () => {
  const w = world();
  await newClub(w.person);
  const ask = async (to) => {
    w.sent.length = 0;
    await w.db.run('DELETE FROM rate_limits'); // only the limit on asking, which has its own tests
    assert.equal((await w.person()('POST', '/api/login/email', { email: 'rowan@example.com', to })).status, 200);
    return w.sent[0].text.match(/(https?:\/\/\S*\/login\S*#[A-Za-z0-9]{32})/)[1];
  };
  assert.match(await ask('/gatherings/abc123'), /\/login\?to=%2Fgatherings%2Fabc123#/);
  assert.match(await ask('/shelf?tab=wall'), /\/login\?to=%2Fshelf%3Ftab%3Dwall#/);
  // Never somewhere else: another site, a protocol-relative address, or junk.
  for (const bad of [
    'https://evil.example/x',
    '//evil.example',
    '/\\evil.example',
    'javascript:alert(1)',
    '/a b',
    42,
    '/%2F%2Fevil.example',
    '/%5Cevil.example',
  ])
    assert.match(await ask(bad), /\/login#[A-Za-z0-9]{32}$/, String(bad));
  // Without one, the link is as before.
  w.sent.length = 0;
  await w.db.run('DELETE FROM rate_limits');
  await w.person()('POST', '/api/login/email', { email: 'rowan@example.com' });
  assert.match(w.sent[0].text, /\/login#[A-Za-z0-9]{32}/);
});

test('the sign-in page follows ?to= only to a path on this site, after the stronger intents', () => {
  assert.match(app, /const back = safePath\(to\) && to !== '\/' \? to : null;/);
  assert.match(app, /: back\s*\? \(pendingPath\.take\(\), back\)\s*: '\/'/);
  // The form sends the page it was opened for.
  assert.match(app, /api\('POST', '\/api\/login\/email', to \? \{ email, to \} : \{ email \}\)/);
});
