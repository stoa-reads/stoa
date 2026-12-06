import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { safePath } from '../public/safe-path.js';
import { appSource } from './app-source.js';

// I-06: what someone came to do survives signing in.

const SITE = 'https://stoareads.com';
const EMAIL = { EMAIL_FROM: 'Stoa <hi@stoareads.app>', RESEND_API_KEY: 're_x' };
const HOSTED = { SITE_URL: SITE, APP_URL: 'https://stoareads.app' };
const app = appSource();

test('AC6.1: the "Sign in" link for an email that has an account keeps the intent', async () => {
  const { person } = setup({ env: HOSTED });
  const site = () => person({ origin: SITE, 'cf-connecting-ip': '203.0.113.9' });
  assert.equal((await site()('POST', '/api/accounts', { name: 'A', email: 'a@x.org' })).status, 201);
  const taken = async (body) => {
    const res = await site()('POST', '/api/accounts', { name: 'A', email: 'A@x.org', ...body });
    assert.equal(res.status, 409);
    return res.body.signIn;
  };
  assert.equal(await taken({ save: 'meditations' }), 'https://stoareads.app/save/meditations');
  assert.equal(await taken({ read: 'meditations' }), 'https://stoareads.app/read/meditations');
  assert.equal(await taken({ intent: 'start' }), 'https://stoareads.app/clubs/new');
  assert.equal(await taken({}), 'https://stoareads.app');
  // Only books Stoa knows go into the link.
  assert.equal(await taken({ save: '../evil' }), 'https://stoareads.app');
  assert.equal(await taken({ read: 'https://evil.example', intent: 'start' }), 'https://stoareads.app/clubs/new');
});

test('AC6.3: the welcome email’s link keeps next=, save= or read=', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  };
  const { person } = setup({ env: { ...HOSTED, ...EMAIL }, fetchImpl });
  const signUp = async (email, body) => {
    const res = await person({ origin: SITE, 'cf-connecting-ip': `203.0.113.${sent.length + 1}` })('POST', '/api/accounts', {
      name: 'A',
      email,
      ...body,
    });
    assert.equal(res.status, 201, res.text);
    return sent.at(-1).text.match(/https:\/\/stoareads\.com\/login[^\s#]*#/)[0];
  };
  assert.equal(await signUp('s@x.org', { intent: 'start' }), 'https://stoareads.com/login?next=start#');
  assert.equal(await signUp('v@x.org', { save: 'meditations' }), 'https://stoareads.com/login?save=meditations#');
  assert.equal(await signUp('r@x.org', { read: 'meditations' }), 'https://stoareads.com/login?read=meditations#');
  assert.equal(await signUp('p@x.org', {}), 'https://stoareads.com/login#');
});

test('AC6.2: a page opened signed out is kept, and only a path on this site comes back', () => {
  for (const ok of ['/shelf', '/discover', '/clubs/new', '/me/books', '/gatherings/abc123', '/me/books?saved=x'])
    assert.equal(safePath(ok), ok);
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'evil', '/x"><script>', '/a b', 'javascript:x'])
    assert.equal(safePath(bad), null, bad);
  assert.match(app, /import \{ safePath \} from '\.\/safe-path\.js';/);

  const router = app.slice(app.indexOf('async function routeTo('), app.indexOf('/** The light through the colonnade'));
  // Signed out: remember the page, then show the welcome; signed in at "/": go back to it.
  assert.match(router, /pendingPath\.put\(path \+ location\.search\)/);
  assert.match(
    router,
    /const next = pendingPath\.take\(\);\n\s+if \(next\) \{\n\s+restoring = next\.split\('\?'\)\[0\];\n\s+return navigate\(next\);/,
  );
  const take = app.slice(app.indexOf('const pendingPath = {'), app.indexOf('async function readPage('));
  assert.match(take, /safePath\(v\.path\)/);
  assert.match(take, /Date\.now\(\) - v\.at < PENDING_FOR/);
});
